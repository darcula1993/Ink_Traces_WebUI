"""Seedance 2.6 model selection, request and pricing boundaries. Local fixtures only."""
import io
import wave
from pathlib import Path

import pytest

import app
import canvas_group_submit
import canvas_submit
import cost_estimate
import cost_ledger
import task_duration_stats
import tasks
from test_cupsy_sd25_4k_mov import _capabilities, _configure_ark, _configure_cupsy, _video_workflow
from test_generation import FakeResponse, _png_bytes

MODEL = 'seedance-2.6'
URL = '/api/video/generate'
BASE = {'provider': 'cupsy', 'model': MODEL, 'prompt': 'fixture'}


@pytest.fixture
def client(monkeypatch):
    _configure_cupsy(monkeypatch)
    _configure_ark(monkeypatch)
    monkeypatch.setattr(app.HTTP, 'post', lambda *a, **k: pytest.fail('unexpected provider request'))
    return app.app.test_client()


def submit(client, params, multipart=False):
    data = {**BASE, **params}
    if multipart:
        return client.post(URL, data={k: str(v) for k, v in data.items()}, content_type='multipart/form-data')
    return client.post(URL, json=data)


def worker_body(monkeypatch, task_id):
    calls = []

    def capture(url, **kwargs):
        assert url == 'https://cupsy.invalid/v1/videos'
        assert kwargs['headers']['Idempotency-Key'] == f'nanobanana-video-{task_id}'
        calls.append(kwargs['json'])
        return FakeResponse(status_code=202, payload={'id': 'fixture-video'})

    monkeypatch.setattr(app.HTTP, 'post', capture)
    assert tasks.claim_next_task('test-sd26')['id'] == task_id
    assert app.poll_video_task_once(task_id)['state'] == 'pending'
    assert len(calls) == 1
    return calls[0]


def test_invalid_model_mappings_are_not_exposed_or_sent(client, monkeypatch):
    monkeypatch.setitem(app.CUPSY_VIDEO_CONFIG, 'model', 'ep-private-fixture')
    assert client.get('/api/video/provider').json['providers']['cupsy']['model'] == 'seedance-2.5'
    for field, model, fast in [('model', 'seedance-2.0', False), ('fast_model', 'seedance-2.0', True),
                               ('seedance_2_5_model', 'seedance-2.5', False)]:
        with pytest.raises(ValueError, match='仅支持 Cupsy'):
            app._resolve_video_model(model, {field: MODEL}, fast=fast)


def test_catalog(client):
    providers = client.get('/api/video/provider').json['providers']
    assert MODEL not in providers['ark']['models']
    assert providers['cupsy']['model'] == 'seedance-2.5'
    caps = providers['cupsy']['model_capabilities'][MODEL]
    assert caps['resolutions'] == ['720p', '1080p', '4k']
    assert caps['output_formats'] == ['mp4', 'mov']
    assert caps['durations_seconds'] == [-1, *range(4, 31)]
    assert caps['ratios'] == ['adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9']
    assert caps['omni_reference_task_types'] == ['auto', 'reference', 'edit', 'extend']
    assert caps['supports_generate_audio'] and caps['supports_watermark']
    assert not caps['supports_camera_fixed'] and not caps['supports_seed']


@pytest.mark.parametrize('multipart', [True, False])
def test_26_defaults_reach_worker_and_ledger(client, monkeypatch, multipart):
    response = submit(client, {}, multipart)
    assert response.status_code == 202, response.json
    tid = response.json['db_task_id']
    task = tasks.get_task(tid)
    snap = task['params']['cost_estimate']
    assert snap['model'] == MODEL and snap['status'] == 'estimate' and snap['unit_price'] == 11.7
    assert snap['maximum_output_seconds'] == 30 and snap['minimum_output_seconds'] == 4
    assert 'Cupsy' in snap['assumption']
    assert task_duration_stats.normalize_model_family('video', task['params']) == MODEL
    assert task_duration_stats.normalize_model_family('video', {'cost_estimate': snap}) == MODEL
    assert cost_ledger._model_label(task, task['params'], snap, tasks.get_db()) == 'Seedance 2.6'
    assert worker_body(monkeypatch, tid) == {
        'model': MODEL, 'content': [{'type': 'text', 'text': 'fixture'}], 'output_format': 'mp4',
        'duration': -1, 'resolution': '720p', 'ratio': 'adaptive', 'generate_audio': False, 'watermark': False,
    }


@pytest.mark.parametrize('task_type', ['auto', 'reference', 'edit', 'extend'])
def test_omni_options(client, monkeypatch, task_type):
    params = dict(omni_reference_task_type=task_type, duration=30, video_mode='reference',
                  resolution='1080p', watermark=True, generate_audio=True, ratio='9:16')
    response = submit(client, params, multipart=True)
    assert response.status_code == 202
    body = worker_body(monkeypatch, response.json['db_task_id'])
    assert body['model'] == MODEL and 'video_mode' not in body
    for key in params.keys() - {'video_mode'}:
        assert body[key] == params[key]


@pytest.mark.parametrize('patch', [
    {'provider': 'ark'}, {'model': MODEL + '-moderated'}, {'model': MODEL + '-fast'},
    {'resolution': '480p'}, {'resolution': '4K'}, {'resolution': '2k'}, {'output_format': 'webm'},
    {'duration': -2}, {'duration': 3}, {'duration': 31}, {'duration': 5.5}, {'duration': True},
    {'fast': True}, {'seed': 0}, {'camera_fixed': True}, {'return_last_frame': True},
    {'ratio': '7:8'}, {'omni_reference_task_type': 'invalid'}, {'omni_reference_task_type': 'edit'},
])
@pytest.mark.parametrize('multipart', [True, False])
def test_invalid_parameters_never_create_task(client, patch, multipart):
    assert submit(client, patch, multipart).status_code == 400
    assert tasks.get_db().execute('SELECT COUNT(*) FROM tasks').fetchone()[0] == 0


def test_worker_rejects_invalid_snapshot_instead_of_switching_model(client):
    for model, resolution in [(MODEL, '480p'), (MODEL + '-moderated', '720p')]:
        tid = tasks.create_task('video', 'fixture', {'model': model, 'resolution': resolution}, provider='cupsy')
        assert tasks.claim_next_task('test-sd26')['id'] == tid
        assert app.poll_video_task_once(tid)['state'] == 'failed'
        assert not tasks.get_task(tid)['external_task_id']


def test_frames_are_attached_before_leasing(client, monkeypatch):
    original = tasks.link_task_provider_asset
    observed = []

    def link(tid, *args):
        observed.append(tasks.get_task(tid)['status'])
        assert tasks.claim_next_task('early-worker') is None
        original(tid, *args)

    monkeypatch.setattr(tasks, 'link_task_provider_asset', link)
    data = dict(BASE, image=(io.BytesIO(_png_bytes()), 'start.png'), last_image=(io.BytesIO(_png_bytes()), 'end.png'))
    response = client.post(URL, data=data)
    assert response.status_code == 202
    tid = response.json['db_task_id']
    assert observed == ['preparing', 'preparing']
    for asset in tasks.list_task_provider_assets(tid):
        tasks.update_provider_asset(asset['id'], status='active', asset_uri='asset://fixture')
    body = worker_body(monkeypatch, tid)
    assert [item['role'] for item in body['content'][1:]] == ['first_frame', 'last_frame']


def _audio(seconds):
    data = io.BytesIO()
    with wave.open(data, 'wb') as wav:
        wav.setparams((1, 1, 8000, 0, 'NONE', ''))
        wav.writeframes(bytes(round(seconds * 8000)))
    return data.getvalue()


def test_audio_limit_probes_uploads_and_rewinds_streams(client):
    audio = _audio(15)
    for seconds in (15.1, 15):
        data = dict(BASE, video_mode='reference',
                    ref_audios=[(io.BytesIO(audio), '1.wav'), (io.BytesIO(_audio(seconds)), '2.wav')])
        result = client.post(URL, data=data)
        if seconds > 15:
            assert result.status_code == 400 and '参考音频总时长' in result.json['error']
            assert tasks.get_db().execute('SELECT COUNT(*) FROM provider_assets').fetchone()[0] == 0
        else:
            assert result.status_code == 202
            asset, other = tasks.list_task_provider_assets(result.json['db_task_id'])
            assert Path(asset['local_path']).read_bytes() == audio
            assert other['role'] == 'reference_audio'


def test_mixed_assets_count_and_durations_by_kind(client, monkeypatch, tmp_path):
    refs = []
    for kind in ['video', 'audio', 'image']:
        path = tmp_path / kind
        path.write_bytes(b'fixture')
        asset = tasks.create_provider_asset('cupsy', kind, kind, kind, kind + '/mock', 7, str(path))
        tasks.update_provider_asset(asset['id'], asset_uri='asset://fixture-' + kind, status='active')
        refs.append({'id': asset['id'], 'role': 'reference_' + kind})
    monkeypatch.setattr(cost_estimate, 'probe_duration', lambda path: 30)
    for item, limit in zip(refs, [10, 10, 30]):
        result = submit(client, dict(video_mode='reference', cupsy_assets=[item] * (limit + 1)))
        assert result.status_code == 400 and '数量' in result.json['error']
    result = submit(client, dict(video_mode='reference', cupsy_assets=refs + refs[:1]))
    assert result.status_code == 400 and '参考视频总时长' in result.json['error']
    result = submit(client, dict(video_mode='reference', cupsy_assets=refs))
    assert result.status_code == 202
    tid = result.json['db_task_id']
    assert tasks.get_task(tid)['params']['cost_estimate']['unit_price'] == 7
    body = worker_body(monkeypatch, tid)
    assert [r['role'] for r in body['content'][1:]] == [r['role'] for r in refs]


@pytest.mark.parametrize('resolution,px,other,video', [
    ('720p', 1280 * 720, 11.70, 7.00), ('1080p', 1920 * 1080, 12.80, 7.70), ('4k', 3840 * 2160, 5.20, 3.20),
])
def test_price_and_group_preview(resolution, px, other, video):
    fields = dict(model=MODEL, provider='cupsy', resolution=resolution, duration=-1, ratio='16:9')
    for refs, rate in [([], other), ([10], video)]:
        est = cost_estimate.estimate_video_cost(**fields, reference_video_durations=refs)
        assert est['known'] and est['model'] == MODEL and not est['promotion_active']
        assert est['unit_price'] == rate
        per_sec = px * 24 / 1024 * rate / 1_000_000
        assert est['minimum_cost'] == pytest.approx((4 + sum(refs)) * per_sec)
        assert est['maximum_cost'] == pytest.approx((30 + sum(refs)) * per_sec)
        assert canvas_group_submit._video_estimate(fields, refs)['usd'] == est['maximum_cost']
    for patch in [{'provider': 'ark'}, {'resolution': '480p'}, {'fast': True}]:
        assert not cost_estimate.estimate_video_cost(**{**fields, **patch})['known']


def test_canvas_defaults_and_rejections():
    caps = _capabilities()
    params = {'model': MODEL}
    fields = canvas_submit.build_request(_video_workflow('cupsy', params), 'v1', caps)['fields']
    assert fields['model'] == MODEL and fields['ratio'] == 'adaptive' and fields['duration'] == -1
    assert fields['generate_audio'] is False and fields['resolution'] == '720p'
    assert canvas_group_submit._planned_seconds({'params': params}) == 30
    for provider, resolution in [('cupsy', '480p'), ('ark', '720p')]:
        wf = _video_workflow(provider, dict(params, resolution=resolution))
        with pytest.raises(canvas_submit.CanvasSubmitError):
            canvas_submit.build_request(wf, 'v1', caps)
