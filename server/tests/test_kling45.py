"""Kling 4.5 Preview: request, billing boundary, polling, pricing and configuration. Local fixtures only."""
import base64
import io
import sqlite3
import time

import pytest
import requests
from PIL import Image

import app as application
import canvas_group_submit
import canvas_submit
import cost_estimate
import cost_ledger
import kling_video
import provider_profiles
import task_duration_stats
import tasks as task_db
from billing_support import (  # noqa: F401  (fixtures)
    Response, assert_known_failure, assert_unknown, billing_env, local_server, maybe_sent_errors,
    nothing_claimable, only_video_task_id, posts, unsent_errors,
)

MODEL = 'kling-4.5-preview'
HOST = 'https://kling.invalid'
KEY = 'fixture-kling-key'
SIGNED = 'https://cdn.invalid/out.mp4?signature=private'
ACCEPTED = {'code': 0, 'message': 'SUCCEED', 'data': {'id': 'kt-1', 'status': 'submitted'}}


@pytest.fixture
def kling(billing_env, posts, monkeypatch):
    monkeypatch.setattr(application, 'KLING_VIDEO_CONFIG', {'endpoint': HOST, 'api_key': KEY})
    monkeypatch.setattr(application.HTTP, 'get', lambda *a, **k: pytest.fail('unexpected provider query'))
    return posts


def capture(posts, answer=ACCEPTED, status=200):
    bodies = []

    def post(url, kwargs):
        bodies.append((url, kwargs['headers'], kwargs['json']))
        return Response(answer, status_code=status)
    posts.install(post)
    return bodies


def picture(size=(400, 300), fmt='PNG'):
    buffer = io.BytesIO()
    Image.new('RGB', size, (20, 40, 60)).save(buffer, format=fmt)
    buffer.seek(0)
    return buffer


def submit(files=None, **extra):
    fields = {'provider': 'kling', 'model': MODEL, 'prompt': 'a quiet street', 'ratio': '16:9', 'duration': 5,
              'resolution': '480p', 'output_format': 'mp4', 'video_mode': 'keyframe', **extra}
    client = application.app.test_client()
    if files is None:
        return client.post('/api/video/generate', json=fields)
    return client.post('/api/video/generate', data={**{k: str(v) for k, v in fields.items()}, **files},
                       content_type='multipart/form-data')


# ---------------------------------------------------------------- request

@pytest.mark.parametrize('mode', ['keyframe', 'reference'])
def test_text_to_video_request(kling, mode):
    bodies = capture(kling)
    response = submit(video_mode=mode)
    assert response.status_code == 200, response.json
    (url, headers, body), = bodies
    assert url == f'{HOST}/text-to-video/{MODEL}'
    assert headers['Authorization'] == f'Bearer {KEY}'
    request_id = body['options'].pop('external_task_id')
    assert request_id.startswith('ink-') and len(request_id) == 36
    assert body == {'prompt': 'a quiet street', 'settings': {'resolution': '480p', 'duration': 5, 'aspect_ratio': '16:9'},
                    'options': {'watermark_info': {'enabled': False}}}
    task = task_db.get_task(response.json['db_task_id'])
    assert task['provider'] == 'kling' and task['external_task_id'] == 'kt-1' and task['status'] == 'processing'
    assert task['params']['model'] == MODEL and task['params']['video_mode'] == 'keyframe'
    assert KEY not in str(task)


def test_auto_duration_is_left_to_the_model_and_ids_differ(kling):
    bodies = capture(kling)
    submit(duration=-1), submit(duration=-1)
    assert all('duration' not in body['settings'] for _, _, body in bodies)
    assert bodies[0][2]['options']['external_task_id'] != bodies[1][2]['options']['external_task_id']


@pytest.mark.parametrize('last', [False, True])
def test_frames_are_raw_base64_in_order(kling, last):
    bodies = capture(kling)
    files = {'image': (picture((400, 300)), 'first.png')}
    if last:
        files['last_image'] = (picture((300, 400), 'JPEG'), 'last.jpg')
    response = submit(files, prompt='@图片1 turns into @图片2, not @图片12', ratio='adaptive', resolution='1080p')
    assert response.status_code == 200, response.json
    (url, _, body), = bodies
    assert url == f'{HOST}/image-to-video/{MODEL}'
    assert 'prompt' not in body and 'aspect_ratio' not in body['settings']
    prompt, *frames = body['contents']
    expected = '@image_1  turns into @image_2 , not @图片12' if last else '@image_1  turns into @图片2, not @图片12'
    assert prompt == {'type': 'prompt', 'text': expected}
    assert [(f['type'], f['id']) for f in frames] == [('first_frame', 'image_1'), ('last_frame', 'image_2')][:len(frames)]
    assert len(frames) == 1 + last
    sizes = [Image.open(io.BytesIO(base64.b64decode(f['url'], validate=True))).size for f in frames]
    assert sizes == [(400, 300), (300, 400)][:len(frames)]
    # The saved prompt keeps what the user typed.
    assert task_db.get_task(response.json['db_task_id'])['prompt'].startswith('@图片1 turns')


def test_oversized_png_is_reencoded(monkeypatch):
    monkeypatch.setattr(kling_video, 'MAX_IMAGE_BYTES', 3000)
    noisy = Image.effect_noise((300, 300), 5).convert('RGB')
    buffer = io.BytesIO()
    noisy.save(buffer, format='PNG')
    assert buffer.tell() > 3000
    monkeypatch.setattr(kling_video, 'MAX_IMAGE_BYTES', buffer.tell() - 1)
    encoded = kling_video._image_base64('data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode())
    assert Image.open(io.BytesIO(base64.b64decode(encoded))).format == 'JPEG'


@pytest.mark.parametrize(('extra', 'message'), [
    ({'prompt': '  '}, '提示词'), ({'resolution': '720p'}, '分辨率'), ({'resolution': '4k'}, '分辨率'),
    ({'duration': 2}, '时长'), ({'duration': 46}, '时长'), ({'duration': 'abc'}, '整数'), ({'ratio': '2:1'}, '比例'),
    ({'output_format': 'mov'}, '格式'), ({'model': 'seedance-2.5'}, '模型'), ({'video_mode': 'other'}, '模式'),
    ({'prompt': '字' * 22_001}, '提示词过长'), ({'prompt': 'a' * 26_001 + '字' * 11_000}, '提示词过长'),
    ({'video_mode': 'reference', 'ref_video_urls': ['https://cdn.invalid/a.mp4']}, '首帧和尾帧'),
    ({'cupsy_assets': [{'id': 1}]}, 'Cupsy'),
])
def test_invalid_input_sends_nothing(kling, extra, message):
    response = submit(**extra)
    assert response.status_code == 400 and message in response.json['error'], response.json
    assert kling.count == 0 and task_db.list_tasks(summary=True)[0] == []


def test_invalid_frames_send_nothing(kling):
    for files, extra, message in [
        ({'last_image': (picture(), 'l.png')}, {'ratio': 'adaptive'}, '首帧'),
        ({'image': (picture(), 'f.png')}, {'ratio': '16:9'}, '自动匹配'),
        ({'image': (picture((299, 400)), 'f.png')}, {'ratio': 'adaptive'}, '300'),
        ({'image': (picture((900, 300)), 'f.png')}, {'ratio': 'adaptive'}, '宽高比'),
    ]:
        response = submit(files, **extra)
        assert response.status_code == 400 and message in response.json['error'], response.json
    assert kling.count == 0


def test_prompt_limit_is_shared_between_languages():
    assert kling_video.prompt_error('a' * 26_000 + '字' * 11_000) == ''
    assert kling_video.prompt_error('字' * 22_000) == ''
    assert kling_video.prompt_error('a' * 52_001)


def test_missing_key_sends_nothing(kling, monkeypatch):
    monkeypatch.setattr(application, 'KLING_VIDEO_CONFIG', {'endpoint': HOST, 'api_key': ''})
    response = submit()
    assert response.status_code == 400 and '接口管理' in response.json['error'] and kling.count == 0


# ---------------------------------------------------------------- billing boundary

def lookup(monkeypatch, answer):
    calls = []

    def get(url, **kwargs):
        calls.append((url, kwargs['params']))
        if isinstance(answer, Exception):
            raise answer
        payload = answer(kwargs['params']) if callable(answer) else answer
        return Response(payload)
    monkeypatch.setattr(application.HTTP_ONCE, 'get', get)
    return calls


SENT = maybe_sent_errors() + [('runtime', RuntimeError('crashed'), 'request_error_unknown')]


@pytest.mark.parametrize(('case', 'error', 'error_type'), SENT, ids=[item[0] for item in SENT])
@pytest.mark.parametrize('answer', [{'code': 0, 'data': []}, requests.ConnectionError('down'),
                                    {'code': 0, 'data': [{'id': 'kt-other', 'external_id': 'ink-other'}]}],
                         ids=['none', 'down', 'other'])
def test_possibly_sent_is_unknown_and_never_resent(kling, monkeypatch, case, error, error_type, answer):
    kling.install(error)
    calls = lookup(monkeypatch, answer)
    response = submit()
    assert response.json['result_unknown'] is True and response.json['retryable'] is False
    assert kling.count == 1 and len(calls) == 1
    assert_unknown(response.json['db_task_id'], error_type)
    assert nothing_claimable()
    client = application.app.test_client()
    assert client.post(f"/api/tasks/{response.json['db_task_id']}/retry",
                       json={'confirm_duplicate_billing': True}).status_code == 409


def test_lookup_is_sent_once_and_does_not_wait(kling, monkeypatch, local_server):
    """A busy provider (503 + Retry-After) must not keep the submission open."""
    busy = local_server('busy')
    monkeypatch.setitem(application.KLING_VIDEO_CONFIG, 'endpoint', busy.url())
    kling.install(requests.exceptions.ReadTimeout('slow'))
    started = time.monotonic()
    response = submit()
    assert time.monotonic() - started < 3
    assert response.json['result_unknown'] is True and busy.connections == 1 and kling.count == 1


@pytest.mark.parametrize('failures', [1, 9])
def test_unsaved_outcome_is_reported_as_unknown(kling, monkeypatch, failures):
    """The database refuses the write after the POST: the user is told, and the task ends unknown if it can."""
    kling.install(requests.exceptions.ReadTimeout('slow'))
    lookup(monkeypatch, {'code': 0, 'data': []})
    save, calls = task_db.fail_task_result_unknown, []

    def locked(*args):
        calls.append(args)
        if len(calls) <= failures:
            raise sqlite3.OperationalError('database is locked')
        return save(*args)
    monkeypatch.setattr(task_db, 'fail_task_result_unknown', locked)
    response = submit()
    assert response.status_code == 502 and response.json['result_unknown'] is True
    assert response.json['retryable'] is False and response.json['db_task_id'] and kling.count == 1
    if failures == 1:
        assert_unknown(response.json['db_task_id'], 'request_error_unknown')
    else:
        assert len(calls) == 4


def test_possibly_sent_task_found_at_provider_is_polled(kling, monkeypatch):
    kling.install(requests.exceptions.ReadTimeout('slow'))
    calls = lookup(monkeypatch, lambda params: {
        'code': 0, 'data': [{'id': 'kt-found', 'external_id': params['external_task_ids'], 'status': 'submitted'}]})
    response = submit()
    assert response.status_code == 200 and response.json['task_id'] == 'kt-found'
    assert kling.count == 1 and calls[0][0] == f'{HOST}/tasks'
    task = task_db.get_task(response.json['db_task_id'])
    assert task['status'] == 'processing' and task['external_task_id'] == 'kt-found'


@pytest.mark.parametrize(('case', 'error'), unsent_errors(), ids=[item[0] for item in unsent_errors()])
def test_provably_unsent_is_a_known_failure(kling, case, error):
    kling.install(error)
    response = submit()
    assert not response.json.get('result_unknown') and kling.count == 1
    assert_known_failure(response.json['db_task_id'])


@pytest.mark.parametrize(('status', 'code', 'hint'), [
    (401, 1002, 'API Key'), (403, 1305, '白名单'), (429, 1101, '欠费'), (429, 1303, '上限'), (400, 1301, '安全策略'),
    (400, 1201, '参数'), (404, 1203, '不存在'), (503, 5001, '暂不可用'), (200, 1201, '参数'),
])
def test_provider_rejection_is_known(kling, status, code, hint):
    capture(kling, {'code': code, 'message': 'official text'}, status)
    response = submit()
    assert hint in response.json['error'] and 'official text' in response.json['error']
    assert response.status_code == (status if status >= 400 else 502)
    assert_known_failure(response.json['db_task_id'])


@pytest.mark.parametrize(('status', 'answer'), [
    (500, {'code': 5000, 'message': 'internal'}), (504, {'code': 5002, 'message': 'timeout'}), (502, {}),
    (200, {}), (200, {'code': 0, 'data': {}}), (200, {'code': 0, 'data': None}),
    (408, {}), (409, {}), (425, {}), (499, {}), (400, {'message': 'no code'}),
])
def test_ambiguous_answer_is_unknown(kling, monkeypatch, status, answer):
    capture(kling, answer, status)
    lookup(monkeypatch, {'code': 0, 'data': []})
    response = submit()
    assert response.json['result_unknown'] is True and kling.count == 1
    assert_unknown(response.json['db_task_id'], 'request_error_unknown')


def test_failure_before_post_is_known(kling, monkeypatch):
    monkeypatch.setattr(application.storage, 'task_output_dir', lambda *a: (_ for _ in ()).throw(OSError('disk full')))
    response = submit()
    assert response.status_code == 500 and kling.count == 0
    assert_known_failure(only_video_task_id())


# ---------------------------------------------------------------- polling

class Download:
    def __init__(self, status=200):
        self.status_code, self.headers = status, {}

    def __enter__(self):
        return self

    def __exit__(self, *_):
        return False

    def iter_content(self, chunk_size=0):
        yield b'fixture-video'


def polling(monkeypatch, entry=None, status=200, payload=None, download=None):
    calls = []

    def get(url, **kwargs):
        calls.append((url, kwargs))
        if url == f'{HOST}/tasks':
            return Response(payload if payload is not None else {'code': 0, 'data': [{'id': 'kt-1', **(entry or {})}]},
                            status_code=status)
        if isinstance(download, Exception):
            raise download
        return download or Download()
    monkeypatch.setattr(application.HTTP, 'get', get)
    return calls


@pytest.fixture
def running(kling):
    capture(kling)
    return submit().json['db_task_id']


def test_success_keeps_file_and_draft_but_no_signed_url(kling, running, monkeypatch):
    calls = polling(monkeypatch, {
        'status': 'succeeded', 'usage': {'output_duration': '5.04'},
        'outputs': [{'type': 'video', 'id': 'draft-1', 'url': SIGNED, 'duration': '5.04', 'expires_at': 1798000000000}],
        'billing': [{'charge_type': 'balance', 'amount': '0.33', 'currency': 'USD', 'secret': 'x'}],
    })
    outcome = application.poll_video_task_once(running)
    assert outcome['state'] == 'succeeded', outcome
    assert calls[0][1]['params'] == {'task_ids': 'kt-1'}
    assert calls[1][0] == SIGNED and 'headers' not in calls[1][1]
    task = task_db.get_task(running)
    assert task['status'] == 'succeeded'
    result = task['result']
    assert result['kling_draft'] == {'id': 'draft-1', 'expires_at': 1798000000000}
    assert result['kling_billed_seconds'] == '5.04'
    assert result['kling_billing'] == [{'charge_type': 'balance', 'amount': '0.33', 'currency': 'USD'}]
    assert 'cdn.invalid' not in str(task) and KEY not in str(task)
    assert application.app.test_client().get(result['local_video']).data == b'fixture-video'


@pytest.mark.parametrize('status', ['submitted', 'processing'])
def test_running_task_stays_pending(running, monkeypatch, status):
    polling(monkeypatch, {'status': status})
    assert application.poll_video_task_once(running)['state'] == 'pending'


def test_failed_task_keeps_reason(running, monkeypatch):
    polling(monkeypatch, {'status': 'failed', 'message': 'content policy'})
    assert application.poll_video_task_once(running) == {'state': 'failed', 'error': 'content policy'}
    assert task_db.get_task(running)['error'] == 'content policy'


@pytest.mark.parametrize(('status', 'payload'), [
    (429, {'code': 1302}), (500, {'code': 5000}), (503, {}), (200, {}), (200, {'code': 0, 'data': []}),
])
def test_temporary_query_problem_retries(running, monkeypatch, status, payload):
    polling(monkeypatch, status=status, payload=payload)
    assert application.poll_video_task_once(running)['state'] == 'retry'
    assert task_db.get_task(running)['status'] == 'processing'


def test_download_problem_retries_without_leaking_url(running, monkeypatch):
    entry = {'status': 'succeeded', 'outputs': [{'type': 'video', 'id': 'v', 'url': SIGNED}]}
    for download in (Download(403), requests.ConnectionError(f'failed {SIGNED}')):
        polling(monkeypatch, entry, download=download)
        outcome = application.poll_video_task_once(running)
        assert outcome['state'] == 'retry' and 'signature' not in outcome['error']
    polling(monkeypatch, entry)
    assert application.poll_video_task_once(running)['state'] == 'succeeded'
    assert 'kling_draft' not in task_db.get_task(running)['result']


# ---------------------------------------------------------------- price and ledger

@pytest.mark.parametrize(('resolution', 'duration', 'low', 'high'), [
    ('480p', 5, .33, .33), ('1080p', 10, 2.46, 2.46), ('480p', -1, .198, 2.97), ('1080p', -1, .738, 11.07),
])
def test_price_is_per_output_second(resolution, duration, low, high):
    result = cost_estimate.estimate_video_cost(MODEL, 'kling', resolution, 'adaptive', duration)
    assert result['known'] and result['billing_unit'] == 'second'
    assert result['minimum_cost'] == pytest.approx(low) and result['maximum_cost'] == pytest.approx(high)


@pytest.mark.parametrize(('model', 'provider', 'resolution'), [
    (MODEL, 'kling', '720p'), (MODEL, 'ark', '480p'), ('seedance-2.5', 'kling', '480p')])
def test_unpriced_combinations_are_unknown(model, provider, resolution):
    assert cost_estimate.estimate_video_cost(model, provider, resolution, 'adaptive', 5)['known'] is False


def test_task_estimate_and_ledger_labels(running):
    task = task_db.get_task(running)
    estimate = cost_estimate.compute_task_estimate(task, task_db.get_db())
    assert estimate['status'] == 'estimate' and estimate['maximum_cost'] == pytest.approx(.33)
    entries = application.app.test_client().get('/api/cost-ledger').get_json()
    assert 'Kling 4.5 Preview' in str(entries) and "'Kling'" in str(entries)
    assert cost_ledger.VIDEO_MODEL_LABELS[MODEL] == 'Kling 4.5 Preview'
    assert task_duration_stats.normalize_model_family('video', {'model': MODEL}, 'kling') == MODEL


# ---------------------------------------------------------------- configuration, catalog and canvas

def make_profile(**settings):
    return provider_profiles.save_profile({
        'name': 'Kling fixture', 'kind': 'video', 'adapter': 'kling', 'enabled': True, 'is_default': False,
        'api_key': KEY, 'settings': {'endpoint': HOST, **settings}})


def test_profile_submits_with_its_own_key(kling, monkeypatch):
    profile = make_profile(model=MODEL)
    monkeypatch.setattr(application, 'KLING_VIDEO_CONFIG', application.profile_runtime.ProfileConfig(
        {'endpoint': kling_video.DEFAULT_ENDPOINT, 'api_key': ''}, 'kling', kind='video'))
    bodies = capture(kling)
    response = submit(profile_id=profile['id'])
    assert response.status_code == 200, response.json
    assert bodies[0][0].startswith(HOST) and bodies[0][1]['Authorization'] == f'Bearer {KEY}'
    assert submit().status_code == 400  # no account without a profile
    assert task_db.get_task(response.json['db_task_id'])['params']['profile_id'] == profile['id']


def test_profile_validation():
    with pytest.raises(provider_profiles.ProfileError, match='Kling 视频适配器'):
        make_profile(model='kling-9')
    with pytest.raises(provider_profiles.ProfileError):
        make_profile(source_base_url='https://source.invalid')
    with pytest.raises(provider_profiles.ProfileError):
        provider_profiles.save_profile({'name': 'x', 'kind': 'image', 'adapter': 'kling', 'enabled': True,
                                          'is_default': False, 'api_key': KEY, 'settings': {'endpoint': HOST}})


def test_catalog_and_agent_scope(kling):
    info = application.app.test_client().get('/api/video/provider').json['providers']['kling']
    assert info['available'] and info['models'] == [MODEL]
    caps = info['model_capabilities'][MODEL]
    assert caps['resolutions'] == ['480p', '1080p'] and caps['durations_seconds'] == [-1, *range(3, 46)]
    assert caps['supports_generate_audio'] is False and caps['max_video_inputs'] == 0
    import agent_api
    assert 'kling' not in agent_api.AGENT_PROVIDERS


CAPS = {'video': [{'id': 'kling', 'provider': 'kling', 'model': MODEL, 'models': [{'id': MODEL}]}]}


def workflow(assets=(), text='a street', **params):
    node = {'id': 'v', 'type': 'video', 'text': text, 'providerSelection': {'provider': 'kling'},
            'referenceAssets': list(assets),
            'params': {'model': MODEL, 'video_mode': 'keyframe', 'resolution': '480p', 'duration': 45, **params}}
    return {'id': 'w', 'revision': 1, 'document': {'nodes': [node], 'edges': []}}


def build(flow):
    return canvas_submit.build_request(flow, 'v', CAPS, resolve_file=lambda asset: None)


def asset(asset_id, kind='image'):
    return {'id': asset_id, 'kind': kind, 'name': asset_id, 'url': f'/api/canvas/media/{asset_id}'}


def test_canvas_text_and_frames():
    fields = build(workflow(ratio='9:16', generate_audio=False))['fields']
    assert fields['provider'] == 'kling' and fields['ratio'] == '9:16' and fields['duration'] == 45
    assert 'generate_audio' not in fields and 'omni_reference_task_type' not in fields
    request = build(workflow([asset('a'), asset('b')], ratio='9:16'))
    assert request['fields']['ratio'] == 'adaptive'
    assert [(item['field'], item['asset_id']) for item in request['files']] == [('image', 'a'), ('last_image', 'b')]


@pytest.mark.parametrize('flow', [
    workflow([asset('a'), asset('b'), asset('c')]), workflow([asset('a', 'video')]), workflow(resolution='720p'),
    workflow(duration=46), workflow(output_format='mov'), workflow([asset('a')], video_mode='reference'),
    workflow(text=''), workflow(text='字' * 22_001),
])
def test_canvas_rejects_unsupported(flow):
    with pytest.raises(canvas_submit.CanvasSubmitError):
        build(flow)


def test_canvas_keyframe_without_image_still_blocks_other_models():
    node = workflow()['document']['nodes'][0]
    assert canvas_submit.resolve_keyframe_roles(node, [])['issues'] == []
    other = {**node, 'params': {**node['params'], 'model': 'seedance-2.5'}}
    assert canvas_submit.resolve_keyframe_roles(other, [])['issues']


def test_group_estimate_uses_longest_auto_duration():
    fields = build(workflow(duration=-1))['fields']
    assert canvas_group_submit._video_estimate(fields, [])['usd'] == pytest.approx(45 * .066)
    assert canvas_group_submit.AUTO_DURATION_MAX[MODEL] == 45
