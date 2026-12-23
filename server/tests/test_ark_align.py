"""ARK-ALIGN-20261223: Ark size limit, model ID, 48 h task lifetime and upstream cancel."""
import time
from datetime import datetime, timedelta, timezone

import pytest
import requests

import app as application
import canvas_image_params
import canvas_submit
import cost_estimate
import seedream55
import tasks as task_db
import worker

MODEL_55 = 'dola-seedream-5-5-261028'
URL = 'https://provider.invalid/api/v3/contents/generations/tasks/cgt-1'
BILLED, DONE, UNSURE = 'BytePlus 已开始生成，无法撤回，仍会照常计费', 'BytePlus 已生成完成，仍会计费', '未能确认'


class Answer:
    def __init__(self, status=None, code=200):
        self.status_code, self.payload = code, {'id': 'cgt-1', 'status': status} if status else {}
        self.text = 'json'

    def json(self):
        return self.payload


@pytest.fixture
def ark(monkeypatch):
    """Scripted BytePlus task API; every call is recorded as (method, url)."""
    calls, script = [], {'GET': [], 'DELETE': []}

    def handler(method):
        def call(url, **kwargs):
            calls.append((method, url))
            assert kwargs['headers'] == {'Authorization': 'Bearer test-key'}
            answer = script[method].pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer
        return call

    def forbidden(*_args, **_kwargs):
        raise AssertionError('cancel must use the single-attempt client')

    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {'api_key': 'test-key', 'endpoint': 'https://provider.invalid', 'model': 'm'})
    monkeypatch.setattr(application.HTTP_ONCE, 'get', handler('GET'))
    monkeypatch.setattr(application.HTTP_ONCE, 'delete', handler('DELETE'))
    for name in ('get', 'post', 'delete'):
        monkeypatch.setattr(application.HTTP, name, forbidden)
    return calls, script


def video(provider='ark', status='processing', external='cgt-1', **fields):
    task_id = task_db.create_task('video', 'v', {'output_format': 'mp4'}, provider=provider, external_task_id=external, status=status)
    if fields:
        task_db.update_task(task_id, **fields)
    return task_id


def client():
    return application.app.test_client()


# ---- size limit

@pytest.mark.parametrize(('size', 'ok55', 'ok50'), [
    ((2144, 2144), True, True), ((2176, 2176), True, False), ((3840, 2160), True, False),
    ((2880, 2880), True, False), ((2896, 2880), False, False), ((11520, 720), True, False),
    ((1280, 704), False, False), ((3841, 2160), False, False),
])
def test_custom_size_limit_depends_on_the_model(size, ok55, ok50):
    params = {'ratio': 'custom', 'custom_width': size[0], 'custom_height': size[1]}
    for provider, model, ok in (('ark', MODEL_55, ok55), ('ark', 'seedream-5-0-pro', ok50), ('cupsy', 'seedream-5.0-pro', ok50)):
        assert (canvas_submit.image_parameter_issues(provider, params, [], model) == []) is ok
        modern = model == MODEL_55
        if ok:
            assert application.resolve_seedream_pro_size('custom', '1K', *size, seedream55=modern) == f'{size[0]}x{size[1]}'
            assert canvas_image_params.normalized_saved(params, provider, model)['custom_width'] == size[0]
        else:
            with pytest.raises(ValueError):
                application.resolve_seedream_pro_size('custom', '1K', *size, seedream55=modern)
            with pytest.raises(Exception, match='自定义'):
                canvas_image_params.normalized_saved(params, provider, model)
    assert canvas_image_params.capabilities(MODEL_55)['ark']['custom']['max_pixels'] == 8_294_400
    assert canvas_image_params.capabilities(MODEL_55)['cupsy']['custom']['max_pixels'] == 4_624_220
    assert canvas_image_params.capabilities('seedream-5-0-pro')['ark']['custom']['max_pixels'] == 4_624_220


@pytest.mark.parametrize(('model', 'accepted'), [(MODEL_55, True), ('', False)])
def test_image_api_accepts_4k_only_for_seedream_55(monkeypatch, model, accepted):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {'api_key': 'k', 'endpoint': 'https://provider.invalid', 'model': model})
    response = client().post('/api/generate', json={
        'prompt': 'p', 'provider': 'ark', 'aspect_ratio': 'custom', 'custom_width': 3840, 'custom_height': 2160})
    if not accepted:
        assert response.status_code == 400 and '4624220' in response.get_json()['error']
        return
    assert response.status_code == 202
    params = task_db.list_tasks(limit=1)[0][0]['params']
    assert params['size'] == '3840x2160'
    assert params['cost_estimate']['minimum_cost'] == params['cost_estimate']['maximum_cost'] == 0.079


# ---- 4K preset

RATIOS = ['1:1', '4:3', '3:4', '16:9', '9:16', '3:2', '2:3', '21:9']


@pytest.mark.parametrize('ratio', RATIOS)
def test_4k_preset_is_the_largest_size_of_its_ratio(ratio):
    width, height = cost_estimate.IMAGE_SIZE_MAP['ark']['4K'][ratio]
    assert application.resolve_seedream_pro_size(ratio, '4K', seedream55=True) == f'{width}x{height}'
    assert canvas_image_params.capabilities(MODEL_55)['ark']['size_map']['4K'][ratio] == f'{width}x{height}'
    assert application.resolve_seedream_pro_size('custom', '1K', width, height, seedream55=True)
    a, b = map(int, ratio.split(':'))
    assert width * b == height * a
    step_w, step_h = (112, 48) if ratio == '21:9' else (a * 16, b * 16)
    assert (width + step_w) * (height + step_h) > 8_294_400
    assert cost_estimate.estimate_image_cost(cost_estimate.SEEDREAM_55, width, height)['output_unit_price'] == 0.079


def test_4k_preset_is_only_for_seedream_55_with_a_fixed_ratio():
    fixed, auto = {'ratio': '16:9', 'resolution': '4K'}, {'ratio': 'auto', 'resolution': '4K'}
    assert canvas_submit.image_parameter_issues('ark', fixed, [], MODEL_55) == []
    assert canvas_image_params.normalized_saved(fixed, 'ark', MODEL_55)['resolution'] == '4K'
    assert canvas_submit.image_parameter_issues('ark', auto, [], MODEL_55) == [seedream55.AUTO_4K_ERROR]
    for provider, model in (('ark', 'seedream-5-0-pro'), ('cupsy', 'seedream-5.0-pro')):
        assert canvas_submit.image_parameter_issues(provider, fixed, [], model) == ['当前接口不支持分辨率 4K']
        with pytest.raises(Exception, match='不适用'):
            canvas_image_params.normalized_saved(fixed, provider, model)
    with pytest.raises(Exception, match='Auto 画幅'):
        canvas_image_params.normalized_saved(auto, 'ark', MODEL_55)
    for ratio, modern in (('auto', True), ('16:9', False)):
        with pytest.raises(ValueError):
            application.resolve_seedream_pro_size(ratio, '4K', seedream55=modern)


@pytest.mark.parametrize(('model', 'ratio', 'size'), [(MODEL_55, '21:9', '4368x1872'), (MODEL_55, 'auto', None), ('', '1:1', None)])
def test_image_api_4k_preset(monkeypatch, model, ratio, size):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {'api_key': 'k', 'endpoint': 'https://provider.invalid', 'model': model})
    response = client().post('/api/generate', json={'prompt': 'p', 'provider': 'ark', 'aspect_ratio': ratio, 'resolution': '4K'})
    if size is None:
        assert response.status_code == 400
        return
    assert response.status_code == 202
    params = task_db.list_tasks(limit=1)[0][0]['params']
    assert params['size'] == size and params['cost_estimate']['minimum_cost'] == 0.079
    sent = []

    def post(url, json=None, **_kwargs):
        sent.append(json['size'])
        raise requests.exceptions.ConnectTimeout('stop here')
    monkeypatch.setattr(application.HTTP, 'post', post)
    task = task_db.claim_next_task('w', task_types=('image',))
    with application.app.app_context():
        application.execute_image_task(task['id'])
    assert sent == [size]


# ---- model ID

@pytest.mark.parametrize(('configured', 'explicit', 'sent'), [
    ('', None, 'dola-seedream-5-0-pro-260628'),
    ('seedream-5-0-pro', None, 'dola-seedream-5-0-pro-260628'),
    ('', 'seedream-5-0-pro', 'dola-seedream-5-0-pro-260628'),  # tasks queued before the update
    ('ep-custom', None, 'ep-custom'),
    (MODEL_55, None, MODEL_55),
])
def test_only_official_ids_are_sent(monkeypatch, configured, explicit, sent):
    bodies = []

    def post(url, json=None, **_kwargs):
        bodies.append(json)
        raise requests.exceptions.ConnectTimeout('stop here')
    monkeypatch.setattr(application.HTTP, 'post', post)
    with application.app.app_context():
        application._generate_ark_image('p', '1:1', '1K', [], model_id=explicit, provider_config={
            'api_key': 'k', 'endpoint': 'https://provider.invalid', 'model': configured})
    assert [body['model'] for body in bodies] == [sent]


# ---- 48 h lifetime

def run_worker(monkeypatch, task_id, outcome, hours, attempts=1800, zone=True):
    created = (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()
    created = created if zone else created[:19]
    task_db.get_db().execute('UPDATE tasks SET created_at = ?, attempt_count = ? WHERE id = ?', (created, attempts, task_id))
    task_db.get_db().commit()

    def poll(_task_id):
        if isinstance(outcome, Exception):
            raise outcome
        return outcome
    monkeypatch.setattr(worker.application, 'poll_video_task_once', poll)
    before = datetime.now(timezone.utc)
    worker.Worker().process(task_db.get_task(task_id))
    task = task_db.get_task(task_id)
    wait = (datetime.fromisoformat(task['next_run_at']) - before).total_seconds() if task['next_run_at'] else None
    return task['status'], wait


@pytest.mark.parametrize('outcome', [{'state': 'pending'}, {'state': 'retry', 'error': 'x'}, RuntimeError('crash')])
def test_ark_video_is_polled_slowly_until_byteplus_gives_up(monkeypatch, outcome):
    status, wait = run_worker(monkeypatch, video(external='cgt-1'), outcome, hours=3)
    assert status == 'processing' and 59 <= wait <= 65
    status, wait = run_worker(monkeypatch, video(external='cgt-2'), outcome, hours=48.5)
    assert status == 'processing' and 59 <= wait <= 65
    assert run_worker(monkeypatch, video(external='cgt-3'), outcome, hours=49.1) == ('failed', None)
    status, wait = run_worker(monkeypatch, video(external='cgt-4'), outcome, hours=1, attempts=1)
    assert status == 'processing' and wait < 10


def test_creation_time_without_zone_is_read_as_utc(monkeypatch):
    status, wait = run_worker(monkeypatch, video(external='cgt-1'), {'state': 'pending'}, hours=3, zone=False)
    assert status == 'processing' and 59 <= wait <= 65
    assert run_worker(monkeypatch, video(external='cgt-2'), {'state': 'pending'}, hours=49.1, zone=False) == ('failed', None)


@pytest.mark.parametrize(('provider', 'external'), [('cupsy', 'cgt-1'), ('kling', 'cgt-1'), ('ark', None)])
def test_other_videos_keep_the_query_budget(monkeypatch, provider, external):
    assert run_worker(monkeypatch, video(provider, external=external), {'state': 'pending'}, hours=3) == ('failed', None)


@pytest.mark.parametrize(('status', 'reason'), [('cancelled', '任务已在 BytePlus 取消'), ('expired', 'BytePlus 任务超过期限未完成，已过期')])
def test_ended_provider_status_ends_the_task(monkeypatch, status, reason):
    task_id = video()
    monkeypatch.setattr(application.HTTP, 'get', lambda *_a, **_k: Answer(status))
    assert application.poll_video_task_once(task_id) == {'state': 'failed', 'error': reason}
    assert task_db.get_task(task_id)['error'] == reason


# ---- upstream cancel

GET, DELETE = ('GET', URL), ('DELETE', URL)
CANCEL_CASES = [
    ('queued', [Answer('queued')], [Answer()], [GET, DELETE], None),
    ('started_in_between', [Answer('queued'), Answer('running')], [Answer(code=409)], [GET, DELETE, GET], BILLED),
    ('running', [Answer('running')], [], [GET], BILLED),
    ('succeeded', [Answer('succeeded')], [], [GET], DONE),
    ('failed', [Answer('failed')], [], [GET], None),
    ('expired', [Answer('expired')], [], [GET], None),
    ('unauthorized', [Answer(code=401)], [], [GET], UNSURE),
    ('offline', [requests.ConnectionError('down')], [], [GET], UNSURE),
    ('delete_lost', [Answer('queued')], [requests.ReadTimeout('slow')], [GET, DELETE], UNSURE),
]


@pytest.mark.parametrize(('gets', 'deletes', 'expected', 'notice'), [case[1:] for case in CANCEL_CASES], ids=[case[0] for case in CANCEL_CASES])
@pytest.mark.parametrize('route', ['cancel', 'trash', 'bulk'])
def test_cancel_reaches_byteplus(ark, route, gets, deletes, expected, notice):
    calls, script = ark
    script['GET'], script['DELETE'] = list(gets), list(deletes)
    task_id = video()
    if route == 'cancel':
        response = client().post(f'/api/tasks/{task_id}/cancel')
    elif route == 'trash':
        response = client().delete(f'/api/tasks/{task_id}')
    else:
        response = client().post('/api/tasks/bulk-delete', json={'ids': [task_id]})
    body = response.get_json()
    assert response.status_code == 200 and body['success']
    assert calls == expected
    assert task_db.get_task(task_id)['status'] == 'cancelled'
    if notice:
        assert notice in body['provider_notice']
    else:
        assert 'provider_notice' not in body


def test_cancel_with_a_working_poller_and_repeats(ark):
    calls, script = ark
    script['GET'], script['DELETE'] = [Answer('queued')], [Answer()]
    task_id = video(lease_owner='w', lease_until='2999-01-01T00:00:00+00:00')
    assert client().post(f'/api/tasks/{task_id}/cancel').get_json()['status'] == 'cancel_requested'
    assert calls == [GET, DELETE]
    # A second request, and trashing the task afterwards, send nothing more.
    assert client().post(f'/api/tasks/{task_id}/cancel').status_code == 200
    assert client().delete(f'/api/tasks/{task_id}').status_code == 200
    assert calls == [GET, DELETE]


def test_unresponsive_byteplus_cannot_hold_a_bulk_request(ark, monkeypatch):
    sent = []

    def hang(url, timeout, **_kwargs):
        sent.append(url)
        time.sleep(sum(timeout))
        raise requests.ReadTimeout('no answer')
    monkeypatch.setattr(application.HTTP_ONCE, 'get', hang)
    monkeypatch.setattr(application, 'ARK_CANCEL_SECONDS', 0.5)
    ids = [video(external=f'cgt-{index}') for index in range(20)]
    started = time.monotonic()
    body = client().post('/api/tasks/bulk-delete', json={'ids': ids}).get_json()
    assert time.monotonic() - started < 2
    assert sorted(body['trashed_ids']) == ids and body['provider_notice'].count(UNSURE) == 20
    assert len(sent) == 8  # one round in parallel; the rest are past the deadline
    assert {task_db.get_task(task_id)['status'] for task_id in ids} == {'cancelled'}


def test_bulk_cancel_uses_each_id_and_survives_one_failure(ark, monkeypatch):
    calls = []

    class Client:
        @staticmethod
        def get(url, **_kwargs):
            if url.endswith('cgt-3'):
                raise RuntimeError('missing profile revision')
            calls.append(('GET', url[-5:]))
            return Answer('queued')

        @staticmethod
        def delete(url, **_kwargs):
            calls.append(('DELETE', url[-5:]))
            return Answer()
    monkeypatch.setattr(application, 'HTTP_ONCE', Client)
    ids = [video(external=f'cgt-{index}') for index in range(6)]
    response = client().post('/api/tasks/bulk-delete', json={'ids': ids})
    assert response.status_code == 200
    assert response.get_json()['provider_notice'] == f'任务 #{ids[3]}：{application.ARK_CANCEL_UNCONFIRMED}'
    assert sorted(calls) == sorted((method, f'cgt-{index}') for method in ('GET', 'DELETE') for index in (0, 1, 2, 4, 5))


@pytest.mark.parametrize('fields', [{'provider': 'kling'}, {'external': None}, {'status': 'succeeded'}, {'status': 'failed'}])
def test_nothing_is_sent_for_other_tasks(ark, fields):
    task_id = video(**fields)
    client().post(f'/api/tasks/{task_id}/cancel')
    client().delete(f'/api/tasks/{task_id}')
    assert ark[0] == []


@pytest.mark.parametrize(('status', 'message'), [('queued', '本地将不再轮询'), ('running', BILLED)])
def test_cancel_during_submission_withdraws_the_accepted_job(ark, monkeypatch, status, message):
    calls, script = ark
    script['GET'], script['DELETE'] = [Answer(status)], [Answer()]
    task_id = video(status='pending', external=None)
    task_db.request_task_cancel(task_id)
    accepted = Answer('queued')
    monkeypatch.setattr(application.HTTP, 'post', lambda *_a, **_k: accepted)
    with application.app.app_context():
        response, code = application._submit_video_job(
            task_id, 'ark', 'BytePlus', 'https://provider.invalid', 'test-key', {}, 1, 1, {}, application._read_ark_video_answer)
        body = response.get_json()
    assert code == 409 and message in body['error']
    assert calls == ([GET, DELETE] if status == 'queued' else [GET])
