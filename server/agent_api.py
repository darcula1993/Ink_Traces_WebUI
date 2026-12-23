"""Small, explicitly scoped views for coding assistants. No generic URL proxy."""
import os
from pathlib import Path

from flask import Blueprint, g, jsonify, request

import characters
import cost_estimate
import cupsy_video
import media_library as media
import profile_runtime
import provider_profiles
import seedream55
import task_media
import tasks
from agent_access import AgentError, require
from canvas_store import CanvasError
from task_public import public_stage

agent_api = Blueprint('agent_api', __name__, url_prefix='/api/agent/v1')


@agent_api.errorhandler(CanvasError)
@agent_api.errorhandler(provider_profiles.ProfileError)
def invalid_input(error):
    return jsonify(success=False, code='invalid_or_unavailable_resource'), error.status


@agent_api.get('/me')
def capabilities():
    return jsonify(success=True, version=1, agent=g.agent)


def _family(provider, settings):
    if provider == 'ark' and seedream55.enabled(settings.get('model'), settings.get('capability_model')):
        return cost_estimate.SEEDREAM_55
    return cost_estimate.SEEDREAM_50_PRO


# Kling is not offered to agents: what a token may spend on is extended only by the user's decision.
AGENT_PROVIDERS = ('ark', 'cupsy')


@agent_api.get('/models')
def models():
    import app
    audio = app.get_audio_provider_info().get_json()
    video = app.get_video_provider_info().get_json()['providers']
    image = app.get_provider().get_json()['providers']
    catalog = []
    for provider, info in image.items():
        family = _family(provider, app.API_PROVIDERS[provider])
        ratios = app.CUPSY_SEEDREAM_SIZE_MAP if provider == 'cupsy' else app.ARK_SEEDREAM_PRO_SIZE_MAP
        catalog.append(dict(kind='image', provider=provider, available=info['available'], model=family,
                            resolutions=['1K', '1.5K', '2K', '4K'] if family == cost_estimate.SEEDREAM_55 else ['1K', '2K'],
                            ratios=list(ratios['1K']), max_images=app.ARK_SEEDREAM_PRO_MAX_REFERENCES))
    for provider, info in video.items():
        if provider not in AGENT_PROVIDERS:
            continue
        for model, options in info['model_capabilities'].items():
            enabled = info['available'] and (provider != 'ark' or model != 'seedance-2.5'
                                              or info['seedance_2_5_configured'])
            catalog.append(dict(kind='video', provider=provider, model=model, available=enabled, **options))
    for model, options in audio['capabilities']['models'].items():
        catalog.append(dict(kind='audio', provider='cupsy', model=model,
                            available=audio['providers']['cupsy']['available'], **options))
    profiles = []
    for profile in provider_profiles.list_profiles():
        if not (profile['adapter'] in AGENT_PROVIDERS and profile['enabled'] and profile['has_api_key'] and 'generate:' + profile['kind'] in g.agent['scopes']):
            continue
        item = {k: profile[k] for k in ('id', 'kind', 'name', 'is_default')}
        item['provider'] = profile['adapter']
        if profile['kind'] == 'image':
            with profile_runtime.profile_scope(provider_profiles.load_profile(profile['id'])):
                item['model'] = _family(item['provider'], profile['settings'])
        elif profile['kind'] == 'video' and item['provider'] == 'cupsy':
            item['model'] = cupsy_video.normalize_model(profile['settings'].get('model') or cupsy_video.SEEDANCE_25)
        profiles.append(item)
    return jsonify(success=True, models=catalog, profiles=profiles)


def _image_estimate(data, provider):
    import app
    profile_id = data.get('profile_id')
    if profile_id:
        require('generate:image')
        if not isinstance(profile_id, str):
            raise AgentError('invalid_profile')
        profile = provider_profiles.load_profile(profile_id, kind='image', require_enabled=True)
        if profile['adapter'] != provider:
            raise AgentError('invalid_profile')
        with profile_runtime.profile_scope(profile):
            family = _family(provider, profile['settings'])
    else:
        family = _family(provider, app.API_PROVIDERS[provider])
    resolution = data.get('resolution', '1K')
    ratio = data.get('ratio', '1:1')
    count = data.get('reference_count', 0)
    if type(count) is not int or not 0 <= count <= app.ARK_SEEDREAM_PRO_MAX_REFERENCES:
        raise AgentError('invalid_reference_count')
    if not isinstance(ratio, str) or not ratio or not isinstance(resolution, str):
        raise AgentError('invalid_estimate')
    resolution = resolution.upper()
    if (resolution in ('1.5K', '4K') and family != cost_estimate.SEEDREAM_55) or (resolution == '4K' and ratio == 'auto'):
        raise AgentError('invalid_estimate')
    if ratio == 'auto' and provider == 'ark':
        ratio = '1:1'
    if provider == 'cupsy':
        size = app.CUPSY_SEEDREAM_SIZE_MAP[resolution][ratio]
    else:
        size = app.resolve_seedream_pro_size(ratio, resolution, seedream55=family == cost_estimate.SEEDREAM_55)
    width, height = map(int, size.split('x'))
    return cost_estimate.estimate_image_cost(family, width, height, count, data.get('ratio') == 'auto')


def _video_model(data, provider):
    default = cupsy_video.SEEDANCE_25 if provider == 'cupsy' else 'seedance-2.0'
    profile_id = data.get('profile_id')
    if profile_id:
        require('generate:video')
        if not isinstance(profile_id, str):
            raise AgentError('invalid_profile')
        profile = provider_profiles.load_profile(profile_id, kind='video', require_enabled=True)
        if profile['adapter'] != provider:
            raise AgentError('invalid_profile')
        if provider == 'cupsy':
            default = cupsy_video.normalize_model(profile['settings'].get('model') or default)
    return data.get('model', default)


@agent_api.post('/estimate')
def estimate():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or data.get('provider') not in AGENT_PROVIDERS:
        raise AgentError('invalid_estimate')
    kind, provider = data.get('kind'), data['provider']
    try:
        if kind == 'audio' and provider == 'cupsy':
            import app
            durations = data.get('reference_video_durations') or []
            model = data.get('model', app.SEED_AUDIO_10)
            if (model not in app.AUDIO_MODEL_SPECS or not isinstance(durations, list) or len(durations) > 1
                    or any(d is not None and (type(d) not in (int, float) or not 0 < d <= 3600) for d in durations)):
                raise AgentError('invalid_estimate')
            result = cost_estimate.estimate_audio_cost(model, bool(durations), durations[0] if durations else None)
        elif kind == 'image':
            result = _image_estimate(data, provider)
        elif kind == 'video':
            model = _video_model(data, provider)
            durations = data.get('reference_video_durations', [])
            is_26 = model == cupsy_video.SEEDANCE_26
            duration = data.get('duration', -1 if is_26 else 5)
            resolution = data.get('resolution', '720p')
            if (not isinstance(durations, list) or len(durations) > (3 if model == 'seedance-2.0' else 10)
                    or (provider == 'cupsy' and model not in cupsy_video.MODELS)
                    or (provider == 'ark' and model not in ('seedance-2.0', 'seedance-2.5'))
                    or (model == 'seedance-2.0' and type(duration) is int and duration > 15)
                    or (data.get('fast') and (model != 'seedance-2.0' or resolution == '1080p'))
                    or data.get('ratio', 'adaptive') not in cupsy_video.RATIOS
                    or (provider == 'cupsy' and resolution not in cupsy_video.RESOLUTIONS[model])
                    or (provider == 'ark' and resolution not in ('480p', '720p', '1080p'))
                    or any(d is not None and (type(d) not in (int, float) or not 0 < d <= 3600) for d in durations)
                    or (is_26 and sum(d for d in durations if d) > cupsy_video.MAX_SECONDS + 1e-6)
                    or type(duration) is not int or not (duration == -1 or 4 <= duration <= 30)
                    or type(data.get('fast', False)) is not bool):
                raise AgentError('invalid_estimate')
            result = cost_estimate.estimate_video_cost(model, provider, resolution,
                                                       data.get('ratio', 'adaptive'), duration,
                                                       data.get('fast', False), durations)
        else:
            raise AgentError('invalid_estimate')
    except (TypeError, ValueError, KeyError, AttributeError):
        raise AgentError('invalid_estimate') from None
    return jsonify(success=True, estimate=result)


def _pagination():
    try:
        page = int(request.args.get('page', '1'))
        limit = int(request.args.get('limit', '20'))
        if 1 <= page <= 1000000 and 1 <= limit <= 50:
            return page, limit
    except ValueError:
        pass
    raise AgentError('invalid_pagination')


def _owned(task_id):
    if task_id > 2**63 - 1 or not tasks.get_db().execute(
        '''SELECT 1 FROM agent_submissions s JOIN tasks t ON s.task_id=t.id
           WHERE s.token_id=? AND t.id=? AND t.deleted_at IS NULL''', (g.agent['id'], task_id)
    ).fetchone():
        raise AgentError('task_not_found', 404)
    item = tasks.get_task(task_id)
    if not item or item.get('deleted_at'):
        raise AgentError('task_not_found', 404)
    return item


def _outputs(task):
    if task['status'] != 'succeeded' or (task.get('result') or {}).get('result_unknown'):
        return []
    return [a for a in tasks.list_assets(task['id'])
            if a['kind'] in (*task_media.OUTPUT_KINDS, 'output_subtitle')]


def _summary(task):
    item = {key: task[key] for key in ('id', 'type', 'status', 'progress', 'provider', 'created_at', 'completed_at')}
    item.update(stage=public_stage(task), result_unknown=bool((task.get('result') or {}).get('result_unknown')))
    return item


@agent_api.get('/tasks')
def list_tasks():
    require('tasks:read')
    page, limit = _pagination()
    where = ' FROM agent_submissions s JOIN tasks t ON t.id=s.task_id WHERE s.token_id=? AND t.deleted_at IS NULL'
    args = [g.agent['id']]
    for key, allowed in [('type', ('image', 'video', 'audio')),
                         ('status', tasks.ACTIVE_TASK_STATUSES + tasks.TERMINAL_TASK_STATUSES)]:
        if key in request.args:
            if request.args[key] not in allowed:
                raise AgentError('invalid_filter')
            where += ' AND t.' + key + '=?'
            args.append(request.args[key])
    db = tasks.get_db()
    total = db.execute('SELECT count(*)' + where, args).fetchone()[0]
    rows = db.execute('''SELECT t.id,t.type,t.status,t.stage,t.progress,t.provider,t.created_at,t.completed_at,
                          CASE WHEN json_valid(t.result) THEN json_extract(t.result,'$.result_unknown') END AS unknown'''
                      + where + ' ORDER BY t.id DESC LIMIT ? OFFSET ?', (*args, limit, (page-1)*limit))
    items = [_summary({**r, 'result': {'result_unknown': r['unknown']}}) for r in rows]
    return jsonify(success=True, items=items, total=total, page=page, limit=limit)


@agent_api.get('/tasks/<int:task_id>')
def detail(task_id):
    require('tasks:read')
    task = _owned(task_id)
    item = _summary(task)
    item['results'] = [
        dict(id=a['id'], kind=a['kind'].removeprefix('output_'), size_bytes=a['size_bytes'],
             extension=Path(a['path']).suffix.lower().lstrip('.'), media_id=a.get('media_id'))
        for a in _outputs(task)
    ]
    return jsonify(success=True, task=item)


@agent_api.get('/tasks/<int:task_id>/results/<int:result_id>')
def download(task_id, result_id):
    require('results:download')
    task = _owned(task_id)
    asset = next((a for a in _outputs(task) if a['id'] == result_id), None)
    if not asset:
        raise AgentError('output_not_found', 404)
    if asset['kind'] == 'output_subtitle':
        from task_api import api_task_subtitle
        return api_task_subtitle(task_id)
    try:
        name = os.path.basename(asset['path'])
        resolved = task_media._task_output_asset(task_id, name)
    except task_media.ResultDeleted:
        raise AgentError('output_deleted', 410)
    if not resolved or resolved['id'] != result_id:
        raise AgentError('output_not_found', 404)
    return task_media._task_asset_response(task, resolved, name, as_attachment=True, raw=True)


def _asset(row):
    return {key: row.get(key) for key in ('id', 'name', 'kind', 'mime_type', 'width', 'height', 'size_bytes',
                                          'duration_seconds', 'folder_id', 'created_at')}


@agent_api.get('/assets')
def assets():
    require('assets:read')
    page, limit = _pagination()
    result = media.list_media(page=page, limit=limit, q=request.args.get('q', '')[:160],
                              kind=request.args.get('kind'), folder_id=request.args.get('folder_id'))
    result['items'] = [_asset(row) for row in result['items']]
    return jsonify(success=True, **result)


@agent_api.get('/assets/<media_id>')
def get_asset(media_id):
    require('assets:read')
    return jsonify(success=True, asset=_asset(media.public(media.get_media(media_id))))


@agent_api.post('/assets')
def upload():
    require('assets:upload')
    file = request.files.get('file')
    if not file or not file.filename:
        raise AgentError('missing_file')
    item, duplicate = media.save_upload(file.stream, file.filename, origin='upload')
    return jsonify(success=True, media_id=item['id'], kind=item['kind'], deduplicated=duplicate), 200 if duplicate else 201


@agent_api.get('/characters')
def list_characters():
    require('assets:read')
    page, limit = _pagination()
    rows = characters.list_characters()
    items = [dict(id=row['id'], name=row['name'], kind=row['kind'],
                  image_ids=[item['media_id'] for item in row['images']],
                  voice_id=(row['voice'] or {}).get('media_id')) for row in rows[(page-1)*limit:page*limit]]
    return jsonify(success=True, items=items, page=page, limit=limit, total=len(rows))


@agent_api.get('/submissions')
def lookup_submission():
    """Recover a lost acknowledgement without repeating a generation POST."""
    from agent_access import KEY_RE, digest
    require('tasks:read')
    key = request.headers.get('Idempotency-Key', '')
    if not KEY_RE.fullmatch(key):
        raise AgentError('invalid_request_id')
    row = tasks.get_db().execute('SELECT task_id FROM agent_submissions WHERE token_id=? AND key_hash=?',
                                 (g.agent['id'], digest(key))).fetchone()
    if not row:
        raise AgentError('submission_not_found', 404)
    return detail(row['task_id'])
