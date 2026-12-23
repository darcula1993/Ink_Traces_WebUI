"""AUDIO-PRICE-20261223: Seed Audio 1.5 at the BytePlus per-minute price, billed by actual output length."""
import pytest

import app as application
import cost_estimate
import tasks as task_db


def _task(model='seed-audio-1.5'):
    return task_db.create_task('audio', 'hi', {'model': model}, provider='cupsy', status='pending')


def _estimate(task_id):
    return cost_estimate.task_estimate(task_db.get_task(task_id), task_db.get_db())


def _finish(task_id, result):
    assert task_db.complete_task(task_id, result, None)


def test_formula():
    price = cost_estimate.estimate_audio_cost
    assert price('seed-audio-1.0') == {'known': False, 'reason': 'no_price_data', 'model': 'seed-audio-1.0', 'currency': 'USD'}
    plain, video = price('seed-audio-1.5'), price('seed-audio-1.5', True, 64)
    assert (plain['minimum_cost'], plain['maximum_cost']) == (pytest.approx(0.0025), pytest.approx(0.90))
    assert video['minimum_cost'] == video['maximum_cost'] == pytest.approx(0.96)
    assert price('seed-audio-1.5', True, 900)['maximum_cost'] == pytest.approx(5.40)
    assert price('seed-audio-1.5', True, None)['maximum_cost'] == pytest.approx(5.40)


@pytest.mark.parametrize('video', [False, True])
def test_submission_freezes_the_price_and_the_result_gives_the_amount(video, monkeypatch):
    task_id = _task()
    if video:
        asset = task_db.create_provider_asset('cupsy', 'video', 'a' * 64, 'v.mp4', 'video/mp4', 1, '/nonexistent/v.mp4')
        task_db.link_task_provider_asset(task_id, asset['id'], 'reference_video', 0)
    cost_estimate.store_snapshot(task_id)
    rate = 0.90 if video else 0.15
    snapshot = task_db.get_task(task_id)['params']['cost_estimate']
    assert (snapshot['status'], snapshot['has_video'], snapshot['unit_price_per_minute']) == ('per_minute', video, rate)
    pending = _estimate(task_id)
    assert pending['status'] == 'estimate' and pending['maximum_cost'] == pytest.approx(rate * 6)
    monkeypatch.setitem(cost_estimate.AUDIO_MINUTE_PRICE_USD, 'seed-audio-1.5', (99, 99))
    _finish(task_id, {'duration_seconds': 90})
    done = _estimate(task_id)
    assert done['basis'] == 'snapshot' and done['minimum_cost'] == done['maximum_cost'] == pytest.approx(rate * 1.5)


def test_older_tasks_are_priced_and_missing_length_stays_unknown():
    old, unread, old10 = _task(), _task(), _task(model='seed-audio-1.0')
    _finish(old, {'duration_seconds': 30})
    _finish(unread, {})
    _finish(old10, {'duration_seconds': 30})
    assert _estimate(old)['basis'] == 'derived' and _estimate(old)['maximum_cost'] == pytest.approx(0.075)
    assert _estimate(unread)['reason'] == 'audio_duration_unknown'
    assert _estimate(old10)['reason'] == 'no_price_data'


def test_output_seconds_falls_back_to_usage_then_file(monkeypatch):
    monkeypatch.setattr(cost_estimate, 'probe_duration', lambda path: 7.5)
    read = application._audio_output_seconds
    assert read({'duration_seconds': 3, 'usage': {'duration_ms': 9000}}, 'x') == 3
    assert read({'usage': {'duration_ms': 90500}}, 'x') == 90.5
    for payload in ({}, {'usage': None}, {'usage': {'duration_ms': True}}, {'usage': {'duration_ms': 'bad'}}, {'usage': {'duration_ms': 10 ** 400}},
                    {'duration_seconds': float('inf')}, {'duration_seconds': -1}, {'duration': True}, {'duration': [1]}):
        assert read(payload, 'x') == 7.5


def test_non_finite_length_keeps_the_ledger_valid_json():
    task_id = _task()
    _finish(task_id, {'duration_seconds': float('inf')})
    assert _estimate(task_id)['reason'] == 'audio_duration_unknown'
    body = application.app.test_client().get('/api/cost-ledger').get_data(as_text=True)
    assert 'Infinity' not in body and 'NaN' not in body
