"""Scoped agent identity and durable, token-local generation receipts.

Only administrator sessions manage tokens. The sole plaintext return is the
creation response. Receipts deliberately outlive trash/purge, with no prompt,
credential or media content in this table.
"""
import hashlib
import json
import re
import secrets
from datetime import datetime, timedelta, timezone
from urllib.parse import urlsplit

from flask import Blueprint, g, jsonify, request, session

import tasks

admin = Blueprint('agent_admin', __name__, url_prefix='/api/agent-tokens')
SCOPES = frozenset({
    'tasks:read', 'results:download', 'assets:read', 'assets:upload',
    'generate:image', 'generate:video', 'generate:audio',
})
GENERATORS = {'generate': 'image', 'video_generate': 'video', 'generate_audio': 'audio'}
FIELDS = {
    'image': {'aspect_ratio', 'resolution', 'image_urls', 'background', 'custom_width', 'custom_height'},
    'video': {'model', 'resolution', 'ratio', 'duration', 'video_mode', 'fast', 'generate_audio',
              'return_last_frame', 'ref_image_urls', 'ref_audio_urls', 'ref_video_urls',
              'first_frame_url', 'last_frame_url', 'omni_reference_task_type'},
    'audio': {'model', 'sample_rate', 'reference_mode', 'reference_media_urls', 'speaker',
              'enable_subtitle', 'subtitle_format'},
}
SHARED = {'provider', 'profile_id', 'prompt', 'output_format', 'watermark'}
SINGLE_REFS = {'first_frame_url', 'last_frame_url'}
MULTI_REFS = {'ref_image_urls', 'ref_video_urls', 'ref_audio_urls', 'image_urls', 'reference_media_urls'}
TOKEN_RE = re.compile(r'ink_at_[A-Za-z0-9_-]{43}')
KEY_RE = re.compile(r'[a-zA-Z0-9_-][a-zA-Z0-9_.:-]{7,95}')


class AgentError(Exception):
    def __init__(self, code, status=400, task_id=None):
        super().__init__(code)
        self.code, self.status, self.task_id = code, status, task_id


def error_response(error):
    if error.code == 'replayed':
        return jsonify(success=True, task_id=error.task_id, replayed=True), 200
    return jsonify(success=False, code=error.code), error.status


def digest(value):
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def _details(row):
    result = {k: row[k] for k in ('id', 'name', 'created_at', 'expires_at', 'revoked_at',
                                   'last_used_at', 'max_tasks', 'submitted')}
    result['scopes'] = json.loads(row['scopes'])
    result['expired'] = bool(row['expires_at'] and row['expires_at'] <= tasks.utcnow())
    return result


_QUERY = '''SELECT t.*, (SELECT count(*) FROM agent_submissions s WHERE s.token_id=t.id) submitted
            FROM agent_tokens t'''


def _same_site():
    if request.headers.get('Sec-Fetch-Site') not in (None, 'same-origin', 'none'):
        return False
    origin = request.headers.get('Origin')
    if origin is None:
        return True
    try:
        parsed = urlsplit(origin)
        return (parsed.scheme == request.headers.get('X-Forwarded-Proto', request.scheme)
                and parsed.netloc == request.host and not parsed.path and not parsed.query and not parsed.fragment)
    except ValueError:
        return False


@admin.get('')
def tokens():
    rows = tasks.get_db().execute(_QUERY + ' ORDER BY t.created_at DESC')
    return jsonify(success=True, tokens=[_details(row) for row in rows])


@admin.post('')
def issue():
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - {'name', 'scopes', 'expires_in_days', 'max_tasks'}:
        raise AgentError('invalid_token_options')
    name = data.get('name')
    scopes = data.get('scopes')
    days = data.get('expires_in_days', 30)
    limit = data.get('max_tasks')
    if not isinstance(name, str) or not 1 <= len(name.strip()) <= 48 or not name.isprintable():
        raise AgentError('invalid_name')
    if (not isinstance(scopes, list) or not scopes or len(scopes) > len(SCOPES)
            or any(not isinstance(s, str) or s not in SCOPES for s in scopes)):
        raise AgentError('invalid_scopes')
    if type(days) is not int or not 1 <= days <= 365:
        raise AgentError('invalid_expiry')
    if limit is not None and (type(limit) is not int or not 1 <= limit <= 100000):
        raise AgentError('invalid_limit')
    secret = 'ink_at_' + secrets.token_urlsafe(32)
    token_id = secrets.token_hex(16)
    now = datetime.now(timezone.utc)
    db = tasks.get_db()
    with db:
        db.execute('''INSERT INTO agent_tokens
                      (id,digest,name,scopes,created_at,expires_at,max_tasks) VALUES (?,?,?,?,?,?,?)''',
                   (token_id, digest(secret), name.strip(), json.dumps(sorted(set(scopes))),
                    now.isoformat(), (now + timedelta(days=days)).isoformat(), limit))
    item = _details(db.execute(_QUERY + ' WHERE t.id=?', (token_id,)).fetchone())
    return jsonify(success=True, token=item, secret=secret), 201


@admin.delete('/<token_id>')
def revoke(token_id):
    db = tasks.get_db()
    with db:
        row = db.execute('UPDATE agent_tokens SET revoked_at=COALESCE(revoked_at, ?) WHERE id=?',
                         (tasks.utcnow(), token_id))
        if not row.rowcount:
            raise AgentError('token_not_found', 404)
    return jsonify(success=True)


def require(scope):
    if scope not in g.agent['scopes']:
        raise AgentError('scope_denied', 403)


def _authenticate(header):
    scheme, _, token = header.partition(' ')
    if scheme.lower() != 'bearer' or not TOKEN_RE.fullmatch(token):
        raise AgentError('agent_token_required', 401)
    db = tasks.get_db()
    row = db.execute(_QUERY + ' WHERE t.digest=?', (digest(token),)).fetchone()
    now = datetime.now(timezone.utc)
    if not row or row['revoked_at'] or (row['expires_at'] and row['expires_at'] <= now.isoformat()):
        raise AgentError('invalid_agent_token', 401)
    g.agent = _details(row)
    if not row['last_used_at'] or row['last_used_at'] < (now - timedelta(minutes=1)).isoformat():
        with db:
            db.execute('UPDATE agent_tokens SET last_used_at=? WHERE id=?', (now.isoformat(), row['id']))


def authorize(enabled):
    """Called before profile selection. No session fallback for a bearer request."""
    header = request.headers.get('Authorization')
    if request.blueprint == admin.name:
        if not enabled:
            raise AgentError('login_disabled', 403)
        if header is not None or not session.get('logged_in'):
            raise AgentError('admin_login_required', 401)
        if not _same_site():
            raise AgentError('cross_site', 403)
        if request.method in ('POST', 'DELETE') and not request.is_json:
            raise AgentError('json_required', 415)
        return
    if not enabled:
        raise AgentError('login_disabled', 403)
    _authenticate(header or '')
    if request.blueprint == 'agent_api':
        return
    kind = GENERATORS.get(request.endpoint)
    if not kind or request.method != 'POST':
        raise AgentError('scope_denied', 403)
    require('generate:' + kind)
    if request.headers.get('X-Ink-Confirm') != 'billable':
        raise AgentError('confirmation_required', 400)
    key = request.headers.get('Idempotency-Key', '')
    if not KEY_RE.fullmatch(key):
        raise AgentError('invalid_request_id')
    if request.mimetype != 'application/json' or 'multipart' in request.content_type.lower():
        raise AgentError('json_required', 415)
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or set(data) - FIELDS[kind] - SHARED:
        raise AgentError('invalid_generation_fields')
    if (not isinstance(data.get('prompt'), str) or not data['prompt'].strip()
            or data.get('provider') not in ('cupsy', 'ark')
            or (kind == 'audio' and data['provider'] != 'cupsy')):
        raise AgentError('invalid_generation_fields')
    for field, value in data.items():
        if field in SINGLE_REFS | MULTI_REFS:
            refs = [value] if field in SINGLE_REFS else value
            if not isinstance(refs, list) or len(refs) > 32:
                raise AgentError('invalid_references')
            if refs:
                require('assets:read')
            if any(not isinstance(r, str) or not re.fullmatch(r'/api/canvas/media/[0-9a-f]{32}', r) for r in refs):
                raise AgentError('invalid_references')
        elif field in {'watermark', 'enable_subtitle', 'generate_audio', 'return_last_frame', 'fast'}:
            if type(value) is not bool:
                raise AgentError('invalid_generation_fields')
        elif field in {'custom_width', 'custom_height', 'duration', 'sample_rate'}:
            if type(value) is not int:
                raise AgentError('invalid_generation_fields')
        elif not isinstance(value, str) or not value.strip():
            raise AgentError('invalid_generation_fields')
    try:
        encoded = json.dumps(data, sort_keys=True, separators=(',', ':'), allow_nan=False, ensure_ascii=False)
        body_hash = digest(kind + '\n' + encoded)
    except ValueError:
        raise AgentError('invalid_generation_fields') from None
    g.agent_submission = (g.agent['id'], digest(key), body_hash)
    check_submission(tasks.get_db())


def check_submission(db):
    """Check cheaply before setup, then again under the task insert's write lock."""
    token_id, key, body_hash = g.agent_submission
    row = db.execute(_QUERY + ' WHERE t.id=?', (token_id,)).fetchone()
    if not row or row['revoked_at'] or (row['expires_at'] and row['expires_at'] <= tasks.utcnow()):
        raise AgentError('invalid_agent_token', 401)
    old = db.execute('''SELECT s.body_hash, t.id, t.deleted_at FROM agent_submissions s
                        LEFT JOIN tasks t ON t.id=s.task_id WHERE s.token_id=? AND s.key_hash=?''',
                     (token_id, key)).fetchone()
    if old:
        if old['body_hash'] != body_hash:
            raise AgentError('request_id_conflict', 409)
        if old['id'] is None or old['deleted_at']:
            raise AgentError('task_unavailable', 410)
        raise AgentError('replayed', 200, old['id'])
    if row['max_tasks'] is not None and row['submitted'] >= row['max_tasks']:
        raise AgentError('task_limit_reached', 429)


def create_task(db, insert, values):
    """Atomic receipt and task. No provider calls or file I/O inside this lock."""
    try:
        db.execute('BEGIN IMMEDIATE')
        check_submission(db)
        task_id = db.execute(insert, values).lastrowid
        db.execute('''INSERT INTO agent_submissions(token_id,key_hash,body_hash,task_id,created_at)
                      VALUES (?,?,?,?,?)''', (*g.agent_submission, task_id, tasks.utcnow()))
        db.commit()
    except Exception:
        db.rollback()
        raise
    g.agent_task_id = task_id
    return task_id


def finish(response):
    """Never expose a provider job ID, provider errors or a private path via the submit route."""
    if getattr(g, 'agent_submission', None):
        payload = response.get_json(silent=True) or {}
        task_id = getattr(g, 'agent_task_id', None)
        if payload.get('replayed') is True:
            task_id = payload.get('task_id')
        if task_id:
            failed = response.status_code >= 400
            if failed:
                db = tasks.get_db()
                with db:
                    db.execute("""UPDATE tasks SET status='failed', completed_at=?, updated_at=?,
                                   error='参考素材准备失败' WHERE id=? AND status='preparing'""",
                               (tasks.utcnow(), tasks.utcnow(), task_id))
            status = response.status_code if failed else (200 if payload.get('replayed') else 202)
            rows = tasks.get_task_statuses([task_id])
            current = rows[0] if rows else {}
            unknown = payload.get('result_unknown') or (current.get('result') or {}).get('result_unknown')
            response = jsonify(success=not failed, task_id=task_id, replayed=bool(payload.get('replayed')),
                               status=current.get('status'),
                               code='check_original_task' if failed else None,
                               result_unknown=bool(unknown))
            response.status_code = status
        else:
            status = response.status_code
            response = jsonify(success=False, code=payload.get('code') or 'generation_rejected')
            response.status_code = status if status >= 400 else 500
    if request.blueprint in (admin.name, 'agent_api') or getattr(g, 'agent', None):
        response.headers['Cache-Control'] = 'private, no-store'
        response.headers['X-Request-ID'] = getattr(g, 'request_id', '')
    return response


def references_ready(task_id):
    if getattr(g, 'agent_task_id', None) == task_id:
        tasks.references_ready(task_id)
