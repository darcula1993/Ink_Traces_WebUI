"""Agent permissions, local at-most-once creation and compatibility. No live providers."""
from concurrent.futures import ThreadPoolExecutor
import io
from pathlib import Path
import socket
import threading

from PIL import Image
import pytest

import agent_access
import app
import storage
import tasks
from test_generation import FakeResponse
from test_cupsy_audio_15 import _configure_cupsy
from test_cupsy_sd25_4k_mov import _configure_ark

API = '/api/agent/v1'
ADMIN = '/api/agent-tokens'
AUDIO = '/api/audio/generate'
BODY = {'provider': 'cupsy', 'prompt': 'test prompt', 'model': 'seed-audio-1.5', 'output_format': 'mp3'}
KEY = 'agent-request-001'


@pytest.fixture
def admin(monkeypatch):
    def blocked(*args, **kwargs):
        pytest.fail("Unexpected network connection")
    monkeypatch.setattr(socket.socket, 'connect', blocked)
    creds = {'username': 'fixture', 'password': 'test-only'}
    monkeypatch.setattr(app, 'AUTH_CONFIG', creds)
    _configure_cupsy(monkeypatch)
    _configure_ark(monkeypatch)
    monkeypatch.setitem(app.API_PROVIDERS, 'ark', {'api_key': 'test-key', 'model': 'seedream-5.0-pro'})
    c = app.app.test_client()
    assert c.post('/api/login', json=creds).status_code == 200
    return c


def issue(c, scopes=None, **kw):
    r = c.post(ADMIN, json={'name': 'Codex', 'scopes': scopes or sorted(agent_access.SCOPES), **kw})
    assert r.status_code == 201
    assert r.cache_control.no_store
    return r.json


def headers(token, key=KEY):
    return {'Authorization': 'Bearer ' + token['secret'], 'Idempotency-Key': key, 'X-Ink-Confirm': 'billable'}


def test_admin_contract_and_revoke(admin, monkeypatch):
    guest = app.app.test_client()
    assert guest.get(ADMIN).status_code == 401
    assert admin.post(ADMIN, json={}, headers={'Origin': 'https://other.invalid'}).status_code == 403
    assert admin.post(ADMIN, json={}, headers={'Sec-Fetch-Site': 'cross-site'}).status_code == 403
    assert admin.post(ADMIN, data={}).status_code == 415
    for kw in [dict(name=' '), dict(scopes=['admin']), dict(scopes=[{}]), dict(max_tasks=True),
               dict(expires_in_days=0), dict(max_tasks=0), dict(name='x' * 49)]:
        assert admin.post(ADMIN, json={'name': 'a', 'scopes': ['tasks:read'], **kw}).status_code == 400
    token = issue(admin)
    record = tasks.get_db().execute('SELECT * FROM agent_tokens').fetchone()
    assert record['digest'] == agent_access.digest(token['secret'])
    assert token['secret'] not in repr(dict(record))
    assert guest.get(API + '/me', headers=headers(token)).status_code == 200
    listing = admin.get(ADMIN)
    assert listing.json['tokens'][0]['last_used_at']
    assert record['digest'] not in listing.text and token['secret'] not in listing.text
    assert admin.get(API + '/me').status_code == 401
    assert admin.get(ADMIN, headers=headers(token)).status_code == 401
    assert admin.get('/api/tasks', headers={'Authorization': 'Bearer bad'}).status_code == 401
    assert admin.get('/api/tasks').status_code == 200
    for _ in range(2):
        assert admin.delete(ADMIN + '/' + token['token']['id'], json={}).status_code == 200
    assert admin.get(API + '/me', headers=headers(token)).status_code == 401
    t = issue(admin)
    with tasks.get_db() as db:
        db.execute("UPDATE agent_tokens SET expires_at='2001-01-01' WHERE id=?", (t['token']['id'],))
    assert guest.get(API + '/me', headers=headers(t)).status_code == 401
    monkeypatch.setattr(app, 'AUTH_CONFIG', {})
    assert guest.get('/api/tasks').status_code == 200
    assert guest.get(ADMIN).status_code == 403
    assert guest.post(ADMIN, json={}).status_code == 403
    assert guest.post(AUDIO, json=BODY, headers=headers(t)).status_code == 403


@pytest.mark.parametrize('method,url', [
    ('post', '/api/provider-profiles'), ('get', '/api/provider-profiles'),
    ('get', '/api/prompts'), ('get', '/api/tasks'), ('post', '/api/tasks/1/retry'),
    ('delete', '/api/tasks/1'), ('get', '/api/tasks/1/file/test.mp3'), ('post', '/api/login'),
    ('post', '/api/canvas/media/delete'), ('get', '/api/canvas/media'), ('get', '/api/characters'),
    ('post', '/api/video/generate'), ('post', '/api/generate'), ('post', AUDIO),
    ('get', API + '/assets'), ('post', API + '/assets'), ('get', API + '/characters'),
    ('get', API + '/tasks/1/results/1'),
])
def test_read_only_is_not_a_session(admin, method, url):
    h = headers(issue(admin, ['tasks:read']))
    assert admin.open(url, method=method.upper(), headers=h, json=BODY).status_code == 403
    assert tasks.get_db().execute('SELECT COUNT(*) FROM tasks').fetchone()[0] == 0


def test_strict_payload_and_session_compatibility(admin):
    h = headers(issue(admin, ['generate:audio']))
    for missing in ['Idempotency-Key', 'X-Ink-Confirm']:
        assert admin.post(AUDIO, headers={k:v for k,v in h.items() if k != missing}, json=BODY).status_code == 400
    for kw in [dict(canvas_workflow_id='id'), dict(group_run_id='a'), dict(cupsy_assets=[]),
               dict(prompt=' '), dict(enable_subtitle='false'), dict(reference_media_urls='bad')]:
        assert admin.post(AUDIO, json={**BODY, **kw}, headers=h).status_code == 400
    assert admin.post(AUDIO, data=BODY, headers=h).status_code == 415
    assert admin.post(AUDIO, json={**BODY, 'reference_media_urls':['/api/canvas/media/'+'a'*32]}, headers=h).status_code == 403
    h = headers(issue(admin))
    for ref in ['https://other.invalid', '/api/workspace/assets/foo', 'cupsy:1']:
        assert admin.post(AUDIO, headers=h, json={**BODY, 'reference_media_urls':[ref]}).status_code == 400
    for _ in range(2):
        legacy = admin.post(AUDIO, json=BODY)
        assert legacy.status_code == 202 and legacy.json['queued']
        assert 'agent_name' not in tasks.get_task(legacy.json['task_id'])['params']
    assert not admin.get(API + '/tasks', headers=h).json['items']


def test_replay_reopen_quota_trash_and_purge(admin):
    token = issue(admin, max_tasks=1)
    h = headers(token)
    first = admin.post(AUDIO, json=BODY, headers=h)
    assert first.status_code == 202
    tid = first.json['task_id']
    assert tasks.get_task(tid)['params']['agent_name'] == 'Codex'
    assert tasks.get_task(tid)['status'] == 'pending'
    tasks.close_db()
    tasks.init_db()
    replay = admin.post(AUDIO, json=dict(reversed(list(BODY.items()))), headers=h)
    assert replay.status_code == 200 and replay.json['replayed'] and replay.json['task_id'] == tid
    assert admin.get(API + '/submissions', headers=h).json['task']['id'] == tid
    assert admin.post(AUDIO, json={**BODY, 'prompt': 'different'}, headers=h).status_code == 409
    assert admin.post(AUDIO, json=BODY, headers=headers(token, 'another-01')).status_code == 429
    assert admin.get(API + '/tasks?type=audio&status=pending', headers=h).json['total'] == 1
    tasks.fail_task(tid, 'private path', result={'result_unknown': True, 'token': 'concealed'})
    r = admin.get(API + f'/tasks/{tid}', headers=h)
    assert r.json['task']['result_unknown'] and 'concealed' not in r.text and 'private path' not in r.text
    replayed_failure = admin.post(AUDIO, json=BODY, headers=h).json
    assert replayed_failure['replayed'] and replayed_failure['result_unknown']
    assert replayed_failure['status'] == 'failed'
    tasks.move_tasks_to_trash([tid])
    assert admin.get(API + f'/tasks/{tid}', headers=h).status_code == 404
    assert admin.post(AUDIO, json=BODY, headers=h).status_code == 410
    with tasks.get_db() as db:
        db.execute('DELETE FROM tasks WHERE id=?', (tid,))
    assert admin.post(AUDIO, json=BODY, headers=h).status_code == 410
    assert not tasks.get_db().execute('SELECT * FROM tasks').fetchall()


def creation_counts():
    db = tasks.get_db()
    return (db.execute('SELECT count(*) FROM tasks').fetchone()[0],
            db.execute('SELECT count(*) FROM agent_submissions').fetchone()[0])


def synchronize_creation(monkeypatch, count):
    barrier = threading.Barrier(count)
    original = agent_access.create_task

    def sync(*args):
        barrier.wait(timeout=10)
        return original(*args)

    monkeypatch.setattr(agent_access, 'create_task', sync)


def test_parallel_submissions(admin, monkeypatch):
    h = headers(issue(admin))
    synchronize_creation(monkeypatch, 5)

    def submit(_):
        result = app.app.test_client().post(AUDIO, json=BODY, headers=h)
        return result.status_code, result.json['task_id']

    with ThreadPoolExecutor(max_workers=5) as pool:
        replies = list(pool.map(submit, range(5)))
    assert sorted(code for code, _ in replies) == [200, 200, 200, 200, 202]
    assert len({tid for _, tid in replies}) == 1
    assert creation_counts() == (1, 1)


def test_parallel_conflicting_submissions(admin, monkeypatch):
    auth = headers(issue(admin))
    synchronize_creation(monkeypatch, 2)

    def submit(text):
        response = app.app.test_client().post(AUDIO, json={**BODY, 'prompt': text}, headers=auth)
        return response.status_code, text

    with ThreadPoolExecutor(max_workers=2) as pool:
        accepted, rejected = sorted(pool.map(submit, ['first', 'second']))
    assert (accepted[0], rejected[0]) == (202, 409)
    assert creation_counts() == (1, 1)
    assert tasks.get_db().execute('SELECT prompt FROM tasks').fetchone()[0] == accepted[1]


def test_revoked_between_authentication_and_creation(admin, monkeypatch):
    token = issue(admin)
    original = agent_access.create_task

    def revoke_before_insert(db, *args):
        with db:
            db.execute('UPDATE agent_tokens SET revoked_at=? WHERE id=?', (tasks.utcnow(), token['token']['id']))
        return original(db, *args)

    monkeypatch.setattr(agent_access, 'create_task', revoke_before_insert)
    assert admin.post(AUDIO, json=BODY, headers=headers(token)).status_code == 401
    assert creation_counts() == (0, 0)


def test_generate_only_does_not_grant_read_or_admin(admin):
    auth = headers(issue(admin, ['generate:audio']))
    response = admin.post(AUDIO, headers=auth, json=BODY)
    assert response.status_code == 202
    for path in ['/tasks', f"/tasks/{response.json['task_id']}", '/submissions', '/assets']:
        assert admin.get(API + path, headers=auth).status_code == 403
    assert admin.get(ADMIN, headers=auth).status_code == 401
    assert creation_counts() == (1, 1)


def test_agent_results_bound_to_issuer(admin):
    token, other = issue(admin), issue(admin)
    h = headers(token)
    tid = admin.post(AUDIO, json=BODY, headers=h).json['task_id']
    tid2 = admin.post(AUDIO, json=BODY, headers=headers(other)).json['task_id']
    assert tid != tid2
    path = Path(tasks.get_task(tid)['output_dir']) / 'audio.mp3'
    path.write_bytes(b'ID3test')
    storage.register_file(tid, 'output_audio', str(path), 'audio/mpeg')
    storage.register_file(tid, 'input_image', str(path.parent/'input.png'), 'image/png')
    tasks.complete_task(tid, {'local_audio': str(path)})
    detail = API + f'/tasks/{tid}'
    result = admin.get(detail, headers=h)
    outputs = result.json['task']['results']
    assert len(outputs) == 1 and outputs[0]['kind'] == 'audio' and str(path) not in result.text
    url = detail + '/results/' + str(outputs[0]['id'])
    assert admin.get(url, headers=h).data == b'ID3test'
    assert admin.get(detail, headers=headers(other)).status_code == 404
    assert admin.get(url, headers=headers(other)).status_code == 404
    assert admin.get(API + '/tasks', headers=headers(other)).json['total'] == 1
    tasks.move_tasks_to_trash([tid])
    assert admin.get(url, headers=h).status_code == 404


def test_generation_contracts_and_estimates(admin, monkeypatch):
    h = headers(issue(admin))
    models = admin.get(API + '/models', headers=h)
    assert models.status_code == 200 and 'api_key' not in models.text and 'ep-mock' not in models.text
    for kind, provider in [('image','ark'), ('audio','cupsy'), ('video','cupsy')]:
        data = admin.post(API + '/estimate', json={'provider':provider,'kind':kind}, headers=h).json['estimate']
        assert data['known'] == (kind != 'audio')
        if kind == 'audio':
            assert 'maximum_cost' not in data
    assert not tasks.get_db().execute('SELECT id FROM tasks').fetchall()
    image = admin.post('/api/generate', headers=h, json={'provider':'ark','prompt':'text'})
    assert image.status_code == 202
    v = {'provider':'cupsy','model':'seedance-2.5','prompt':'example','resolution':'4k','output_format':'mov'}
    assert admin.post('/api/video/generate', headers=h, json=v).status_code == 409
    token = issue(admin)
    h = headers(token)
    video = admin.post('/api/video/generate', headers=h, json=v)
    assert video.status_code == 202
    assert tasks.get_task(video.json['task_id'])['params']['output_format'] == 'mov'
    assert tasks.get_task(video.json['task_id'])['status'] == 'pending'
    posted = []
    def accept(*args,**kw):
        posted.append(kw['json'])
        return FakeResponse(payload={'id':'remote-id'})
    monkeypatch.setattr(app.HTTP, 'post', accept)
    h = headers(token, 'ark-demo-01')
    v = {'provider':'ark','model':'seedance-2.0','prompt':'example'}
    first = admin.post('/api/video/generate', headers=h, json=v)
    assert first.status_code == 202 and isinstance(first.json['task_id'],int) and 'remote-id' not in first.text
    assert admin.post('/api/video/generate', headers=h, json=v).json['replayed']
    assert len(posted) == 1


def test_upload_list_and_references(admin):
    h = headers(issue(admin))
    buf = io.BytesIO()
    Image.new('RGB', (24, 24), 'red').save(buf, 'PNG')
    buf.seek(0)
    r = admin.post(API+'/assets', headers=h, data={'file':(buf, 'pic.png')})
    assert r.status_code == 201
    mid = r.json['media_id']
    info = admin.get(API+'/assets/'+mid, headers=h).json['asset']
    assert info['name'] == 'pic.png' and 'url' not in info
    assert admin.get(API+'/assets?kind=image&q=pic', headers=h).json['items'][0] == info
    assert admin.get(API+'/characters', headers=h).json['items'] == []
    r = admin.post('/api/generate', headers=h,
                   json={'provider':'ark','prompt':'test','image_urls':['/api/canvas/media/'+mid]})
    assert r.status_code == 202
    assert any(a['kind']=='input_image' for a in tasks.list_assets(r.json['task_id']))


def test_limit_applies_even_to_parallel_distinct_keys(admin, monkeypatch):
    token = issue(admin, max_tasks=1)
    synchronize_creation(monkeypatch, 3)

    def submit(i):
        h = headers(token, f'parallel-{i}')
        return app.app.test_client().post(AUDIO, json=BODY, headers=h).status_code

    with ThreadPoolExecutor(max_workers=3) as pool:
        assert sorted(pool.map(submit, range(3))) == [202, 429, 429]
    assert creation_counts() == (1, 1)


def test_invalid_media_settings_never_reserve_a_task(admin):
    auth = headers(issue(admin))
    audio = {**BODY, 'output_format': 'ogg_opus', 'sample_rate': 44100}
    video = dict(provider='ark', model='seedance-2.5', resolution='4k', prompt='test')
    assert admin.post(AUDIO, headers=auth, json=audio).status_code == 400
    assert admin.post('/api/video/generate', headers=auth, json=video).status_code == 400
    assert creation_counts() == (0, 0)


def test_video_estimate_and_unknown_audio_cost_do_not_queue(admin):
    auth = headers(issue(admin, ['tasks:read']))
    settings = dict(provider='cupsy', model='seedance-2.5', resolution='4k', kind='video', duration=5, ratio='16:9')
    for refs, rate, amount in [([], 4.70, 4.5684), ([10], 2.90, 8.4564)]:
        body = {**settings, 'reference_video_durations': refs}
        result = admin.post(API + '/estimate', headers=auth, json=body)
        assert result.status_code == 200
        estimate = result.json['estimate']
        assert estimate['known'] and estimate['unit_price'] == rate and estimate['currency'] == 'USD'
        assert estimate['maximum_cost'] == pytest.approx(amount, abs=1e-7)
    assert admin.post(API + '/estimate', headers=auth, json={**settings, 'provider': 'ark'}).status_code == 400
    fast = {**settings, 'provider': 'ark', 'model': 'seedance-2.0', 'fast': True}
    assert [admin.post(API + '/estimate', headers=auth, json={**fast, 'resolution': r}).status_code for r in ('720p', '1080p')] == [200, 400]
    audio = admin.post(API + '/estimate', headers=auth, json=dict(provider='cupsy', kind='audio'))
    assert audio.json['estimate'] == {'known': False, 'reason': 'no_price_data', 'currency': 'USD', 'model': 'seed-audio-1.0'}
    for videos, low, high in [([], 0.0025, 0.9), ([20], 0.3, 0.3), ([None], 0.015, 5.4)]:
        priced = admin.post(API + '/estimate', headers=auth, json=dict(
            provider='cupsy', kind='audio', model='seed-audio-1.5', reference_video_durations=videos)).json['estimate']
        assert priced['known'] and priced['minimum_cost'] == pytest.approx(low) and priced['maximum_cost'] == pytest.approx(high)
    for bad in [dict(model='seed-audio-9'), dict(model=['x']), dict(reference_video_durations=[1, 2]), dict(reference_video_durations=['5'])]:
        assert admin.post(API + '/estimate', headers=auth, json=dict(provider='cupsy', kind='audio', **bad)).status_code == 400
    assert creation_counts() == (0, 0)


def test_sd26_agent_capabilities_estimate_and_deduplication(admin, monkeypatch):
    import profile_runtime
    from test_provider_profiles import create
    monkeypatch.setattr(app, 'CUPSY_VIDEO_CONFIG', profile_runtime.ProfileConfig({}, 'cupsy', kind='video'))
    settings = {'endpoint': 'https://studio.invalid', 'model': 'seedance-2.6'}
    profile = create(admin, kind='video', adapter='cupsy', settings=settings)
    auth = headers(issue(admin, ['generate:video', 'tasks:read']))
    catalog = admin.get(API + '/models', headers=auth).json
    model, = [m for m in catalog['models'] if m['model'] == 'seedance-2.6']
    assert model['provider'] == 'cupsy' and model['resolutions'] == ['720p', '1080p', '4k']
    assert catalog['profiles'][0]['model'] == settings['model']
    body = dict(kind='video', provider='cupsy', model='seedance-2.6')
    for patch in [dict(resolution='480p'), dict(provider='ark'), dict(reference_video_durations=[15, 16])]:
        assert admin.post(API + '/estimate', headers=auth, json={**body, **patch}).status_code == 400
    estimate = admin.post(API + '/estimate', headers=auth, json=body).json['estimate']
    assert estimate['unit_price'] == 11.70 and estimate['maximum_output_seconds'] == 30
    named = dict(kind='video', provider='cupsy', profile_id=profile['id'])
    assert admin.post(API + '/estimate', headers=auth, json=named).json['estimate'] == estimate
    read_only = headers(issue(admin, ['tasks:read']))
    assert admin.post(API + '/estimate', headers=read_only, json=named).status_code == 403
    video = dict(provider='cupsy', profile_id=profile['id'], prompt='fixture')
    first = admin.post('/api/video/generate', headers=auth, json=video)
    assert first.status_code == 202, first.json
    task = tasks.get_task(first.json['task_id'])
    assert task['params']['model'] == 'seedance-2.6' and task['params']['duration'] == -1
    assert task['params']['cost_estimate']['maximum_cost'] == estimate['maximum_cost']
    again = admin.post('/api/video/generate', headers=auth, json=video)
    assert again.json['replayed'] and again.json['task_id'] == task['id']
    assert creation_counts() == (1, 1)


def test_named_profiles_are_scoped_and_bound_to_the_original_revision(admin, monkeypatch):
    import profile_runtime
    from test_provider_profiles import create
    monkeypatch.setitem(app.API_PROVIDERS, 'ark', profile_runtime.ProfileConfig({}, 'ark', kind='image'))
    settings = {'endpoint': 'https://studio.invalid', 'model': 'seedream-5.5'}
    profile = create(admin, settings=settings)
    auth = headers(issue(admin, ['generate:image', 'tasks:read']))
    read = headers(issue(admin, ['tasks:read']))
    assert not admin.get(API + '/models', headers=read).json['profiles']
    catalog = admin.get(API + '/models', headers=auth)
    item, = catalog.json['profiles']
    assert item['id'] == profile['id'] and item['model'] == 'seedream-5.5'
    assert all(key not in catalog.text for key in ['studio.invalid', 'private-test-secret', 'asset_scope'])
    estimate = dict(provider='ark', kind='image', profile_id=item['id'], resolution='1.5K')
    assert admin.post(API + '/estimate', headers=read, json=estimate).status_code == 403
    assert admin.post(API + '/estimate', headers=auth, json=estimate).json['estimate']['known']
    assert [admin.post(API + '/estimate', headers=auth, json={**estimate, 'resolution': size, 'ratio': ratio}).status_code
            for size, ratio in (('4k', '1:1'), ('4k', 'auto'), ('4K', 'auto'))] == [200, 400, 400]
    body = dict(provider='ark', profile_id=item['id'], prompt='fixture', resolution='1.5K')
    result = admin.post('/api/generate', headers=auth, json=body)
    assert result.status_code == 202
    task_id = result.json['task_id']
    deleted = admin.delete('/api/provider-profiles/' + item['id'], json={'revision': profile['revision']})
    assert deleted.status_code == 200
    assert not admin.get(API + '/models', headers=auth).json['profiles']
    assert admin.post('/api/generate', headers=auth, json=body).json['task_id'] == task_id
    another = {**auth, 'Idempotency-Key': 'new-image-id'}
    assert admin.post('/api/generate', headers=another, json=body).status_code == 409
    assert tasks.get_task(task_id)['params']['profile_revision'] == profile['revision']
    assert creation_counts() == (1, 1)


def test_unknown_ark_result_stays_unknown(admin, monkeypatch):
    import requests
    posts = []
    def timeout(*a, **kw):
        posts.append(1)
        raise requests.exceptions.ReadTimeout('upstream')
    monkeypatch.setattr(app.HTTP, 'post', timeout)
    h = headers(issue(admin))
    v = {'provider':'ark','model':'seedance-2.0','prompt':'example'}
    first = admin.post('/api/video/generate', headers=h, json=v)
    assert first.status_code >= 400 and first.json['task_id'] and first.json['result_unknown']
    assert admin.get(API+'/submissions', headers=h).json['task']['result_unknown']
    repeat = admin.post('/api/video/generate', headers=h, json=v).json
    assert repeat['replayed'] and repeat['result_unknown'] and repeat['status'] == 'failed'
    assert len(posts) == 1
