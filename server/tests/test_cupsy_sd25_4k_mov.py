"""CUPSY-SD25-4K-API-20261202: Cupsy Seedance 2.5 4K & MOV contract, guardrails,
full .mov lifecycle, cost_estimate/ledger billing regression, and canvas_submit parity.

Strictly mock-only: zero live Provider requests are ever made.
"""
from datetime import datetime, timezone
import hashlib
import os
from pathlib import Path
import subprocess

import pytest

import app as application
import canvas_group_submit
import canvas_media_refs
import canvas_store as store
import canvas_submit
import canvas_writeback
import cost_estimate
import gen_results
import media_library
import storage
import task_public
import tasks as task_db
from test_generation import FakeResponse


def _make_real_mov_bytes(tmp_path, duration=1.0):
    """Create a tiny valid QuickTime .mov file locally with ffmpeg (no network)."""
    mov_path = tmp_path / 'sample.mov'
    try:
        subprocess.run(
            [
                'ffmpeg', '-v', 'error', '-y',
                '-f', 'lavfi', '-i', f'color=c=blue:s=64x64:d={duration}:r=10',
                '-pix_fmt', 'yuv420p', '-c:v', 'libx264',
                str(mov_path),
            ],
            check=True,
            timeout=30,
        )
    except (FileNotFoundError, subprocess.CalledProcessError):
        pytest.skip('ffmpeg unavailable')
    data = mov_path.read_bytes()
    assert data[4:8] == b'ftyp' and data[8:12] == b'qt  '
    return data


def _configure_cupsy(monkeypatch):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-mock-key',
        'endpoint': 'https://cupsy.invalid',
        'model': 'seedance-2.5',
        'source_base_url': 'https://studio.invalid',
    })


def _configure_ark(monkeypatch):
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'ark-mock-key',
        'endpoint': 'https://ark.invalid',
        'model': 'seedance-20-endpoint',
        'seedance_2_5_model': 'ep-mock-seedance-25',
    })


# ------------------------------------------------------------------
# 1. /api/video/provider capability boundaries
# ------------------------------------------------------------------

def test_video_provider_endpoint_declares_4k_mov_only_for_cupsy(monkeypatch):
    _configure_cupsy(monkeypatch)
    _configure_ark(monkeypatch)
    info = application.app.test_client().get('/api/video/provider').get_json()
    assert info['success'] is True

    cupsy_caps = info['providers']['cupsy']['model_capabilities']
    for model in ('seedance-2.5', 'seedance-2.5-moderated'):
        assert cupsy_caps[model]['resolutions'] == ['480p', '720p', '1080p', '4k']
        assert cupsy_caps[model]['output_formats'] == ['mp4', 'mov']

    ark_caps = info['providers']['ark']['model_capabilities']
    assert ark_caps['seedance-2.0']['resolutions'] == ['480p', '720p', '1080p']
    assert ark_caps['seedance-2.0']['output_formats'] == ['mp4']
    assert ark_caps['seedance-2.5']['resolutions'] == ['480p', '720p', '1080p']
    assert '4k' not in ark_caps['seedance-2.5']['resolutions']
    assert '4k' not in ark_caps['seedance-2.0']['resolutions']


# ------------------------------------------------------------------
# 2. Strict Provider+Model guardrails (HTTP 400, zero upstream calls)
# ------------------------------------------------------------------

@pytest.mark.parametrize('model', ['seedance-2.0', 'seedance-2.5'])
@pytest.mark.parametrize('form', [False, True])
def test_ark_strictly_rejects_4k_without_calling_provider(monkeypatch, model, form):
    _configure_ark(monkeypatch)
    posted = []
    monkeypatch.setattr(application.HTTP, 'post', lambda *a, **k: posted.append(a))

    payload = {
        'provider': 'ark',
        'model': model,
        'prompt': 'should be rejected for ark 4k',
        'ratio': '16:9',
        'duration': 5,
        'resolution': '4k',
        'video_mode': 'reference',
    }
    client = application.app.test_client()
    if form:
        resp = client.post(
            '/api/video/generate',
            data={k: str(v) for k, v in payload.items()},
            content_type='multipart/form-data',
        )
    else:
        resp = client.post('/api/video/generate', json=payload)

    assert resp.status_code == 400
    assert '不支持的视频分辨率' in resp.get_json()['error']
    assert posted == []


def test_ark_seedance_20_rejects_mov_without_calling_provider(monkeypatch):
    _configure_ark(monkeypatch)
    posted = []
    monkeypatch.setattr(application.HTTP, 'post', lambda *a, **k: posted.append(a))
    resp = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark',
        'model': 'seedance-2.0',
        'prompt': '2.0 mov rejected',
        'ratio': '16:9',
        'duration': 5,
        'resolution': '720p',
        'output_format': 'mov',
        'video_mode': 'reference',
    })
    assert resp.status_code == 400
    assert '不支持的输出格式' in resp.get_json()['error']
    assert posted == []


@pytest.mark.parametrize('bad_model', ['seedance-2.0', 'unknown-model'])
def test_cupsy_rejects_unsupported_models(monkeypatch, bad_model):
    _configure_cupsy(monkeypatch)
    resp = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy',
        'model': bad_model,
        'prompt': 'bad model',
        'ratio': '16:9',
        'duration': 5,
        'resolution': '4k',
        'output_format': 'mov',
        'video_mode': 'reference',
    })
    assert resp.status_code == 400


@pytest.mark.parametrize('bad_resolution', ['4K', '2k', '8k', '2160p', '360p', ''])
def test_cupsy_rejects_invalid_and_uppercase_resolutions(monkeypatch, bad_resolution):
    _configure_cupsy(monkeypatch)
    resp = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy',
        'model': 'seedance-2.5',
        'prompt': 'bad resolution',
        'ratio': '16:9',
        'duration': 5,
        'resolution': bad_resolution,
        'video_mode': 'reference',
    })
    assert resp.status_code == 400
    assert '仅支持 480p、720p、1080p 或 4k' in resp.get_json()['error']


@pytest.mark.parametrize('bad_format', ['webm', 'avi', 'mkv', 'png', ''])
@pytest.mark.parametrize('form', [False, True])
def test_cupsy_rejects_invalid_output_formats(monkeypatch, bad_format, form):
    _configure_cupsy(monkeypatch)
    payload = {
        'provider': 'cupsy',
        'model': 'seedance-2.5',
        'prompt': 'bad format',
        'ratio': '16:9',
        'duration': 5,
        'resolution': '4k',
        'output_format': bad_format,
        'video_mode': 'reference',
    }
    client = application.app.test_client()
    if form:
        resp = client.post('/api/video/generate', data={k: str(v) for k, v in payload.items()},
                           content_type='multipart/form-data')
    else:
        resp = client.post('/api/video/generate', json=payload)
    assert resp.status_code == 400
    assert 'mp4 或 mov' in resp.get_json()['error']


# ------------------------------------------------------------------
# 3. Cupsy 2.5 / 2.5-moderated 4k + mov submission, polling & full .mov lifecycle
# ------------------------------------------------------------------

@pytest.mark.parametrize('model,rate', [('seedance-2.5', 4.70), ('seedance-2.5-moderated', 4.70), ('seedance-2.6', 5.20)])
@pytest.mark.parametrize('form', [False, True])
def test_cupsy_submits_4k_mov_and_downloads_quicktime(monkeypatch, model, rate, form):
    _configure_cupsy(monkeypatch)
    payload = {
        'provider': 'cupsy',
        'model': model,
        'prompt': 'Cinematic 4K MOV sequence',
        'ratio': '16:9',
        'duration': 5,
        'resolution': '4k',
        'output_format': 'mov',
        'generate_audio': True,
        'video_mode': 'reference',
    }
    client = application.app.test_client()
    if form:
        resp = client.post('/api/video/generate', data={k: str(v) for k, v in payload.items()},
                           content_type='multipart/form-data')
    else:
        resp = client.post('/api/video/generate', json=payload)

    assert resp.status_code == 202, resp.get_json()
    task_id = resp.get_json()['db_task_id']
    task = task_db.get_task(task_id)
    assert task['params']['model'] == model
    assert task['params']['resolution'] == '4k'
    assert task['params']['output_format'] == 'mov'
    # 4K 16:9 5s is estimated at 972,000 tokens, using the selected model's price.
    snap = task['params']['cost_estimate']
    assert snap['status'] == 'estimate'
    assert (snap['width'], snap['height']) == (3840, 2160)
    assert snap['unit_price'] == pytest.approx(rate)
    assert snap['minimum_cost'] == pytest.approx(0.972 * rate, rel=1e-12)

    assert task_db.claim_next_task('cupsy-4k-worker')['id'] == task_id

    observed = {}
    def fake_post(url, **kwargs):
        observed['url'] = url
        observed['body'] = kwargs['json']
        return FakeResponse(status_code=202, payload={'id': f'vid_{task_id}', 'status': 'queued'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    outcome = application.poll_video_task_once(task_id)
    assert outcome['state'] == 'pending'
    assert observed['url'] == 'https://cupsy.invalid/v1/videos'
    assert observed['body']['model'] == model
    assert observed['body']['resolution'] == '4k'
    assert observed['body']['output_format'] == 'mov'

    mov_bytes = b'mock-quicktime-payload'
    def fake_get(url, **_kwargs):
        if '/v1/artifacts/' in url:
            return FakeResponse(content=mov_bytes)
        return FakeResponse(payload={
            'id': f'vid_{task_id}',
            'status': 'succeeded',
            'artifacts': [{
                'id': 'art_mov_1',
                'kind': 'video',
                'mime_type': 'video/quicktime',
                'size_bytes': len(mov_bytes),
            }],
        })

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    outcome = application.poll_video_task_once(task_id)
    assert outcome['state'] == 'succeeded'

    done = task_db.get_task(task_id)
    assert done['result']['local_video'] == f'/api/tasks/{task_id}/file/video.mov'
    assert done['result']['local_videos'] == [f'/api/tasks/{task_id}/file/video.mov']
    output_dir = done['output_dir']
    assert os.path.isfile(os.path.join(output_dir, 'video.mov'))
    assert not os.path.exists(os.path.join(output_dir, 'video.mp4'))
    asset = next(a for a in task_db.list_assets(task_id) if a['kind'] == 'output_video')
    assert asset['mime_type'] == 'video/quicktime'
    assert asset['path'].endswith('video.mov')


def test_cupsy_video_mov_fallback_without_artifact_mime_and_default_mp4(monkeypatch):
    _configure_cupsy(monkeypatch)
    # 1) params.output_format='mov' with legacy content_url (no artifacts) -> still saves video.mov / video/quicktime
    tid_mov = task_db.create_task(
        'video', 'fallback mov',
        {'model': 'seedance-2.5', 'resolution': '4k', 'output_format': 'mov', 'ratio': '16:9', 'duration': 5},
        provider='cupsy', external_task_id='ext_mov_fallback', status='processing',
    )
    out_mov = storage.task_output_dir('video', tid_mov)
    task_db.update_task(tid_mov, output_dir=out_mov)

    def get_mov(url, **_kwargs):
        if '/content' in url:
            return FakeResponse(content=b'mov-via-content-url')
        return FakeResponse(payload={
            'id': 'ext_mov_fallback', 'status': 'succeeded',
            'content_url': '/v1/videos/ext_mov_fallback/content',
        })

    monkeypatch.setattr(application.HTTP, 'get', get_mov)
    assert application.poll_video_task_once(tid_mov)['state'] == 'succeeded'
    t_mov = task_db.get_task(tid_mov)
    assert t_mov['result']['local_video'] == f'/api/tasks/{tid_mov}/file/video.mov'
    assert next(a for a in task_db.list_assets(tid_mov) if a['kind'] == 'output_video')['mime_type'] == 'video/quicktime'

    # 2) Omitting output_format defaults to 'mp4' both in params and POST /v1/videos
    resp = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy', 'model': 'seedance-2.5', 'prompt': 'default format',
        'ratio': '16:9', 'duration': 5, 'resolution': '4k', 'output_format': None, 'video_mode': 'reference',
    })
    assert resp.status_code == 202
    tid_def = resp.get_json()['db_task_id']
    assert task_db.get_task(tid_def)['params']['output_format'] == 'mp4'
    assert task_db.claim_next_task('cupsy-default-worker')['id'] == tid_def
    sent = {}
    monkeypatch.setattr(
        application.HTTP, 'post',
        lambda _u, **k: sent.update(k['json']) or FakeResponse(status_code=202, payload={'id': 'ext_mp4', 'status': 'queued'}),
    )
    assert application.poll_video_task_once(tid_def)['state'] == 'pending'
    assert sent['output_format'] == 'mp4'


def test_mov_full_downstream_lifecycle_library_preview_thumbnail_writeback_and_purge(monkeypatch, tmp_path):
    """End-to-end check with real ffmpeg QuickTime .mov bytes:
    Cupsy download -> 生成历史/视频 registration -> preview/download/thumbnail ->
    task_public -> canvas write-back + versionSnapshots -> copy out -> trash + purge.
    """
    _configure_cupsy(monkeypatch)
    mov_bytes = _make_real_mov_bytes(tmp_path, duration=1.0)

    # Create a canvas workflow with a video node configured for Cupsy 2.5 4k + mov
    project = store.create_project('4K MOV 短剧')
    workflow = store.create_workflow(project['id'], '第一场')
    node_doc = {
        'version': 1,
        'nodes': [{
            'id': 'v4k',
            'type': 'video',
            'title': '开场航拍',
            'x': 10,
            'y': 20,
            'text': '日出云海慢推',
            'providerSelection': {'provider': 'cupsy', 'profile_id': None},
            'params': {
                'model': 'seedance-2.5',
                'ratio': '16:9',
                'resolution': '4k',
                'duration': 5,
                'video_mode': 'reference',
                'output_format': 'mov',
                'generate_audio': True,
            },
        }],
        'edges': [],
        'viewport': {'x': 0, 'y': 0, 'zoom': 1},
    }
    saved_wf = store.update_workflow(workflow['id'], '第一场', node_doc, workflow['revision'])

    client = application.app.test_client()
    resp = client.post('/api/video/generate', json={
        'provider': 'cupsy',
        'model': 'seedance-2.5',
        'prompt': '日出云海慢推',
        'ratio': '16:9',
        'duration': 5,
        'resolution': '4k',
        'output_format': 'mov',
        'video_mode': 'reference',
        'canvas_workflow_id': saved_wf['id'],
        'canvas_node_id': 'v4k',
        'canvas_workflow_revision': saved_wf['revision'],
        'result_name': '开场航拍',
    })
    assert resp.status_code == 202, resp.get_json()
    task_id = resp.get_json()['db_task_id']

    # Attach active task to node like the client/group-run does
    doc_with_task = store.workflow(saved_wf['id'])['document']
    doc_with_task['nodes'][0]['task'] = {'id': task_id, 'status': 'pending', 'error': None}
    saved_wf = store.update_workflow(saved_wf['id'], '第一场', doc_with_task, saved_wf['revision'])

    assert task_db.claim_next_task('mov-e2e-worker')['id'] == task_id
    monkeypatch.setattr(
        application.HTTP, 'post',
        lambda _u, **_k: FakeResponse(status_code=202, payload={'id': 'cupsy_mov_e2e', 'status': 'queued'}),
    )
    assert application.poll_video_task_once(task_id)['state'] == 'pending'

    def fake_get(url, **_kwargs):
        if '/v1/artifacts/' in url:
            return FakeResponse(content=mov_bytes)
        return FakeResponse(payload={
            'id': 'cupsy_mov_e2e',
            'status': 'succeeded',
            'content_url': 'https://signed.invalid/private/output.mov?X-Tos-Signature=secret123',
            'artifacts': [{
                'id': 'art_e2e_mov',
                'kind': 'video',
                'mime_type': 'video/quicktime',
                'size_bytes': len(mov_bytes),
            }],
        })

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    assert application.poll_video_task_once(task_id)['state'] == 'succeeded'

    # 1. Register into 生成历史/视频
    registered = canvas_media_refs.register_task_outputs(task_id, strict=True)
    assert len(registered) == 1
    _ta_id, state, media_id = registered[0]
    assert state == 'ok' and media_id
    row = media_library.get_media(media_id)
    assert row['kind'] == 'video'
    assert row['mime_type'] == 'video/quicktime'
    assert row['relpath'].endswith('.mov')
    assert row['name'].endswith('.mov')
    assert row['folder_id'] == media_library.system_folder_id('generated_video')
    pub = media_library.public(row)
    assert pub['width'] == 64 and pub['height'] == 64
    assert pub['duration_seconds'] and pub['duration_seconds'] > 0
    assert pub['thumbnail_url'] == f'/api/canvas/media/{media_id}/thumbnail'

    # 2. Library preview, download, and cover thumbnail all work for .mov
    r_prev = client.get(f'/api/canvas/media/{media_id}')
    assert r_prev.status_code == 200
    assert r_prev.mimetype == 'video/quicktime'
    assert r_prev.data == mov_bytes

    r_dl = client.get(f'/api/canvas/media/{media_id}?download=1')
    assert r_dl.status_code == 200
    assert r_dl.mimetype == 'video/quicktime'
    assert '.mov' in r_dl.headers.get('Content-Disposition', '')

    r_thumb = client.get(f'/api/canvas/media/{media_id}/thumbnail')
    assert r_thumb.status_code == 200
    assert r_thumb.mimetype == 'image/webp'
    assert len(r_thumb.data) > 0

    # 3. Task file route & task_public serialization
    r_task_file = client.get(f'/api/tasks/{task_id}/file/video.mov')
    assert r_task_file.status_code == 200
    assert r_task_file.mimetype == 'video/quicktime'
    assert r_task_file.data == mov_bytes

    pub_task = task_public.public_task(task_db.get_task(task_id))
    assert pub_task['result']['local_video'] == f'/api/tasks/{task_id}/file/video.mov'
    assert pub_task['result']['local_videos'] == [f'/api/tasks/{task_id}/file/video.mov']

    # 4. Canvas write-back writes .mov asset and preserves output_format='mov', resolution='4k' in versionSnapshots
    wb = canvas_writeback.apply_task_result(task_id, saved_wf['id'])
    assert wb is not None
    updated_wf = store.workflow(saved_wf['id'])
    node = updated_wf['document']['nodes'][0]
    assert node['task']['status'] == 'succeeded'
    assert node['asset']['id'] == media_id
    assert node['asset']['mime_type'] == 'video/quicktime'
    assert node['asset']['name'].endswith('.mov')
    snap = node['versionSnapshots'][media_id]
    assert snap['params']['resolution'] == '4k'
    assert snap['params']['output_format'] == 'mov'

    # 5. Moving out of 生成历史/视频 copies an independent .mov item preserving mime_type & extension
    moved = media_library.move_media([media_id], None)
    assert len(moved['copied']) == 1
    copy_id = moved['copied'][0]['id']
    copy_row = media_library.get_media(copy_id)
    assert copy_row['mime_type'] == 'video/quicktime'
    assert copy_row['relpath'].endswith('.mov')

    # 6. Trash + gen_results.preview + purge cleans 生成历史 .mov while leaving copy intact
    task_db.move_tasks_to_trash([task_id])
    assert media_library.status(media_id)[0] == 'trashed'
    prev = gen_results.preview([task_id])
    assert prev['media']['count'] == 1
    assert prev['media']['kinds']['video'] == 1
    assert prev['media']['copies_kept'] == 1
    purged = gen_results.purge([task_id])
    assert task_id in purged['deleted_ids']
    assert media_id in purged['media_deleted_ids']
    assert media_library.status(media_id)[0] == 'deleted'
    assert media_library.status(copy_id)[0] == 'ok'


# ------------------------------------------------------------------
# 4. cost_estimate.py & cost_ledger.py 4K pricing & unknown-resolution guard
# ------------------------------------------------------------------

def test_cost_estimate_seedance_25_4k_dimensions_and_rates():
    expected_dims = {
        '16:9': (3840, 2160),
        '4:3': (3326, 2494),
        '1:1': (2880, 2880),
        '3:4': (2494, 3326),
        '9:16': (2160, 3840),
        '21:9': (4398, 1886),
    }
    assert cost_estimate.OUTPUT_DIMENSIONS['seedance-2.5']['4k'] == expected_dims
    assert cost_estimate.SEEDANCE_25_UNIT_PRICE_USD['4k'] == (4.70, 2.90)

    # Without video input: 3840*2160*24/1024 = 194,400 tokens/s -> 5s = 972,000 tokens -> * 4.70 / 1e6 = $4.5684
    for model in ('seedance-2.5', 'seedance-2.5-moderated'):
        est = cost_estimate.estimate_video_cost(
            model=model, provider='cupsy', resolution='4k', ratio='16:9', duration=5,
            reference_video_durations=[],
            now=datetime(2026, 12, 2, tzinfo=timezone.utc),
        )
        assert est['known'] is True
        assert (est['width'], est['height']) == (3840, 2160)
        assert est['minimum_tokens'] == pytest.approx(972_000.0)
        assert est['list_unit_price'] == pytest.approx(4.70)
        assert est['unit_price'] == pytest.approx(4.70)
        assert est['promotion_active'] is False
        assert est['discount_factor'] == 1
        assert est['minimum_cost'] == pytest.approx(4.5684, rel=1e-12)
        assert est['maximum_cost'] == pytest.approx(4.5684, rel=1e-12)

    # With 10s video input: (10 + 5) * 194,400 = 2,916,000 tokens -> * 2.90 / 1e6 = $8.4564
    est_with_vid = cost_estimate.estimate_video_cost(
        model='seedance-2.5', provider='cupsy', resolution='4k', ratio='16:9', duration=5,
        reference_video_durations=[10.0],
        now=datetime(2026, 12, 2, tzinfo=timezone.utc),
    )
    assert est_with_vid['known'] is True
    assert est_with_vid['has_video'] is True
    assert est_with_vid['input_video_seconds'] == pytest.approx(10.0)
    assert est_with_vid['minimum_tokens'] == pytest.approx(2_916_000.0)
    assert est_with_vid['unit_price'] == pytest.approx(2.90)
    assert est_with_vid['minimum_cost'] == pytest.approx(8.4564, rel=1e-12)

    # 21:9 4K auto duration (-1 => 4..30s)
    est_219 = cost_estimate.estimate_video_cost(
        model='seedance-2.5-moderated', provider='cupsy', resolution='4k', ratio='21:9', duration=-1,
    )
    assert est_219['known'] is True
    assert (est_219['width'], est_219['height']) == (4398, 1886)
    expected_min = (4 * 4398 * 1886 * 24 / 1024) / 1_000_000 * 4.70
    expected_max = (30 * 4398 * 1886 * 24 / 1024) / 1_000_000 * 4.70
    assert est_219['minimum_cost'] == pytest.approx(expected_min, rel=1e-12)
    assert est_219['maximum_cost'] == pytest.approx(expected_max, rel=1e-12)


def test_promotion_never_applies_to_4k_only_ark_1080p():
    inside_window = datetime(2026, 8, 22, 0, 0, tzinfo=timezone.utc)
    for provider in ('ark', 'cupsy'):
        est_4k = cost_estimate.estimate_video_cost(
            model='seedance-2.5', provider=provider, resolution='4k', ratio='16:9', duration=5,
            now=inside_window,
        )
        assert est_4k['known'] is True
        assert est_4k['promotion_active'] is False
        assert est_4k['discount_factor'] == 1
        assert est_4k['unit_price'] == pytest.approx(4.70)

    est_ark_1080 = cost_estimate.estimate_video_cost(
        model='seedance-2.5', provider='ark', resolution='1080p', ratio='16:9', duration=5,
        now=inside_window,
    )
    assert est_ark_1080['promotion_active'] is True
    assert est_ark_1080['discount_factor'] == pytest.approx(0.72)


@pytest.mark.parametrize('model,resolution', [
    ('seedance-2.0', '4k'),
    ('seedance-2.0', '8k'),
    ('seedance-2.5', '8k'),
    ('seedance-2.5', '2k'),
    ('seedance-2.5', '4K'),
    ('seedance-2.5', ''),
    ('seedance-2.5', None),
    ('seedance-2.5-moderated', '2160p'),
    ('unknown-model', '720p'),
])
def test_undefined_resolution_never_falls_back_to_720p(model, resolution):
    est = cost_estimate.estimate_video_cost(
        model=model, provider='cupsy', resolution=resolution, ratio='16:9', duration=5,
    )
    assert est['known'] is False
    assert 'minimum_cost' not in est

    task_est = cost_estimate.compute_task_estimate(
        {
            'id': 9999, 'type': 'video', 'provider': 'cupsy',
            'params': {'model': model, 'resolution': resolution, 'ratio': '16:9', 'duration': 5},
        },
        task_db.get_db(),
    )
    assert task_est['status'] == 'unknown'

    group_est = canvas_group_submit._video_estimate(
        {'provider': 'cupsy', 'model': model, 'resolution': resolution, 'ratio': '16:9', 'duration': 5},
        durations=[],
    )
    assert group_est['known'] is False
    assert group_est['usd'] is None


def test_cost_ledger_and_store_snapshot_for_cupsy_4k_tasks(tmp_path):
    # 1) 4K without reference video (snapshot)
    t_no_vid = task_db.create_task(
        'video', '4k solo',
        {'model': 'seedance-2.5', 'resolution': '4k', 'ratio': '16:9', 'duration': 5,
         'output_format': 'mov', 'video_mode': 'reference'},
        provider='cupsy', status='succeeded',
    )
    snap_1 = cost_estimate.store_snapshot(t_no_vid)
    assert snap_1['status'] == 'estimate'
    assert snap_1['minimum_cost'] == pytest.approx(4.5684, rel=1e-12)

    # 2) 4K with linked Cupsy reference video (derived, no snapshot)
    clip = tmp_path / 'ref_5s.mov'
    clip.write_bytes(_make_real_mov_bytes(tmp_path, duration=5.0))
    pa = task_db.create_provider_asset(
        'cupsy', 'video', hashlib.sha256(clip.read_bytes()).hexdigest(),
        'ref_5s.mov', 'video/quicktime', clip.stat().st_size, str(clip),
    )
    t_with_vid = task_db.create_task(
        'video', '4k with ref mov',
        {'model': 'seedance-2.5-moderated', 'resolution': '4k', 'ratio': '16:9', 'duration': 5,
         'output_format': 'mov', 'video_mode': 'reference'},
        provider='cupsy', status='succeeded',
    )
    task_db.link_task_provider_asset(t_with_vid, pa['id'], 'reference_video', 0)

    # 3) Corrupted/undefined resolution task in DB -> unknown in ledger (never $0 or 720p)
    t_bad_res = task_db.create_task(
        'video', '8k bogus',
        {'model': 'seedance-2.5', 'resolution': '8k', 'ratio': '16:9', 'duration': 5},
        provider='cupsy', status='succeeded',
    )

    resp = application.app.test_client().get('/api/cost-ledger')
    assert resp.status_code == 200
    ledger = resp.get_json()
    by_id = {item['id']: item for item in ledger['tasks']}

    assert by_id[t_no_vid]['basis'] == 'snapshot'
    assert by_id[t_no_vid]['estimate_usd']['min'] == pytest.approx(4.5684, rel=1e-12)

    # (5s ref + 5s output) * 194,400 tokens/s * 2.90 / 1e6 = 5.6376
    assert by_id[t_with_vid]['basis'] == 'derived'
    assert by_id[t_with_vid]['estimate_usd']['min'] == pytest.approx(5.6376, rel=1e-12)

    assert by_id[t_bad_res]['estimate_usd'] is None
    assert by_id[t_bad_res]['unknown_reason'] == 'no_estimate_snapshot'

    billable = ledger['totals']['billable']
    assert billable['known_count'] == 2
    assert billable['unknown_count'] == 1
    assert billable['known_usd_min'] == pytest.approx(
        by_id[t_no_vid]['estimate_usd']['min'] + by_id[t_with_vid]['estimate_usd']['min'],
        rel=1e-12,
    )


# ------------------------------------------------------------------
# 5. canvas_submit.py & canvas_store.py provider-aware validation
# ------------------------------------------------------------------

def test_canvas_submit_video_capabilities_by_provider_and_model():
    for model in ('seedance-2.5', 'seedance-2.5-moderated'):
        cupsy_spec = canvas_submit.video_capabilities(model, provider='cupsy')
        assert cupsy_spec['resolutions'] == ['480p', '720p', '1080p', '4k']
        assert cupsy_spec['outputFormats'] == ['mp4', 'mov']

    ark_25 = canvas_submit.video_capabilities('seedance-2.5', provider='ark')
    assert ark_25['resolutions'] == ['480p', '720p', '1080p']
    assert '4k' not in ark_25['resolutions']

    default_25 = canvas_submit.video_capabilities('seedance-2.5')
    assert default_25['resolutions'] == ['480p', '720p', '1080p']
    assert '4k' not in default_25['resolutions']

    for prov in ('ark', 'cupsy', None):
        spec_20 = canvas_submit.video_capabilities('seedance-2.0', provider=prov)
        assert spec_20['resolutions'] == ['480p', '720p', '1080p']
        assert spec_20['outputFormats'] == ['mp4']


def _video_workflow(provider, params):
    return {
        'id': 'wf_4k',
        'revision': 2,
        'document': {
            'version': 1,
            'nodes': [{
                'id': 'v1',
                'type': 'video',
                'title': '4K节点',
                'x': 0,
                'y': 0,
                'text': '城市夜景延时',
                'providerSelection': {'provider': provider, 'profile_id': None},
                'params': params,
            }],
            'edges': [],
        },
    }


def _capabilities():
    return canvas_submit.capabilities_from_sources(
        {'providers': {}},
        {
            'providers': {
                'ark': {'available': True, 'models': ['seedance-2.0', 'seedance-2.5']},
                'cupsy': {'available': True, 'models': ['seedance-2.5', 'seedance-2.5-moderated', 'seedance-2.6']},
            },
        },
        {'providers': {}},
        [],
    )


@pytest.mark.parametrize('model', ['seedance-2.5', 'seedance-2.5-moderated', 'seedance-2.6'])
def test_canvas_submit_allows_cupsy_4k_and_mov_and_defaults_mp4(model):
    caps = _capabilities()
    req = canvas_submit.build_request(
        _video_workflow('cupsy', {
            'model': model, 'resolution': '4k', 'output_format': 'mov',
            'ratio': '16:9', 'duration': 5, 'video_mode': 'reference',
        }),
        'v1',
        caps,
    )
    assert req['path'] == '/api/video/generate'
    assert req['fields']['provider'] == 'cupsy'
    assert req['fields']['model'] == model
    assert req['fields']['resolution'] == '4k'
    assert req['fields']['output_format'] == 'mov'

    req_default = canvas_submit.build_request(
        _video_workflow('cupsy', {
            'model': model, 'resolution': '4k', 'ratio': '16:9', 'duration': 5,
        }),
        'v1',
        caps,
    )
    assert req_default['fields']['resolution'] == '4k'
    assert req_default['fields']['output_format'] == 'mp4'


@pytest.mark.parametrize('provider,params,expected_msg', [
    ('ark', {'model': 'seedance-2.5', 'resolution': '4k', 'ratio': '16:9', 'duration': 5}, '所选视频分辨率不受支持'),
    ('ark', {'model': 'seedance-2.0', 'resolution': '4k', 'ratio': '16:9', 'duration': 5}, '所选视频分辨率不受支持'),
    ('ark', {'model': 'seedance-2.0', 'resolution': '720p', 'output_format': 'mov', 'ratio': '16:9', 'duration': 5}, '所选视频输出格式不受支持'),
    ('cupsy', {'model': 'seedance-2.5', 'resolution': '4K', 'ratio': '16:9', 'duration': 5}, '所选视频分辨率不受支持'),
    ('cupsy', {'model': 'seedance-2.5', 'resolution': '4k', 'output_format': 'webm', 'ratio': '16:9', 'duration': 5}, '所选视频输出格式不受支持'),
])
def test_canvas_submit_rejects_disallowed_provider_resolution_or_format(provider, params, expected_msg):
    caps = _capabilities()
    with pytest.raises(canvas_submit.CanvasSubmitError) as exc:
        canvas_submit.build_request(_video_workflow(provider, params), 'v1', caps)
    assert exc.value.message == expected_msg


def test_canvas_store_persists_video_output_format_and_assemble_roundtrips():
    project = store.create_project('4K 画布持久化')
    workflow = store.create_workflow(project['id'], '镜头表')
    doc = workflow['document']
    doc['nodes'] = [{
        'id': 'v1', 'type': 'video', 'title': '镜头1', 'x': 0, 'y': 0, 'text': '慢镜',
        'providerSelection': {'provider': 'cupsy', 'profile_id': None},
        'params': {'model': 'seedance-2.5', 'resolution': '4k', 'output_format': 'mov', 'ratio': '16:9', 'duration': 5},
    }]
    saved = store.update_workflow(workflow['id'], '镜头表', doc, workflow['revision'])
    assembled = canvas_submit.assemble(saved['id'], 'v1', _capabilities())
    assert assembled['fields']['resolution'] == '4k'
    assert assembled['fields']['output_format'] == 'mov'

    # Invalid video output_format is rejected by canvas_store
    bad_doc = store.workflow(saved['id'])['document']
    bad_doc['nodes'][0]['params']['output_format'] = 'avi'
    with pytest.raises(store.CanvasError, match='视频格式'):
        store.update_workflow(saved['id'], '镜头表', bad_doc, saved['revision'])
