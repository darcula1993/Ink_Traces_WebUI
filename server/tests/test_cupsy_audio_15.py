"""CUPSY-AUDIO-15-BE-20261202: Cupsy Seed Audio 1.5 contract, 1.0 guardrails,
video alignment reference, SRT/JSONL subtitle persistence & downloads, PCM
generated library/writeback compatibility, and canvas storage/submit/writeback.

Strictly mock-only: zero live Provider requests are ever made.
"""
import hashlib
import io
import json
import os
import subprocess
import wave
from pathlib import Path

import pytest
import requests
from PIL import Image

import app as application
import canvas_export_pack
import canvas_media_refs
import canvas_store as store
import canvas_submit
import canvas_writeback
import cost_ledger
import gen_results
import media_library
import provider_profiles
import storage
import task_duration_stats
import tasks as task_db
from test_generation import FakeResponse


def _configure_cupsy(monkeypatch, model='seed-audio-1.0'):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-test-key',
        'endpoint': 'https://cupsy.invalid',
        'model': 'seedance-2.5',
        'source_base_url': 'https://studio.invalid',
    })
    monkeypatch.setattr(application, 'CUPSY_AUDIO_CONFIG', {
        'endpoint': 'https://cupsy.invalid',
        'model': model,
    })


def _png_bytes(color='red'):
    buf = io.BytesIO()
    Image.new('RGB', (16, 16), color).save(buf, format='PNG')
    return buf.getvalue()


def _wav_bytes(seed=0):
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as handle:
        handle.setnchannels(1)
        handle.setsampwidth(2)
        handle.setframerate(8000)
        handle.writeframes(bytes([seed % 256, (seed + 1) % 256]) * 400)
    return buf.getvalue()


def _make_video_bytes(tmp_path, ext='mp4'):
    out_path = tmp_path / f'sample.{ext}'
    try:
        subprocess.run(
            [
                'ffmpeg', '-v', 'error', '-y',
                '-f', 'lavfi', '-i', 'color=c=green:s=64x64:d=0.5:r=10',
                '-pix_fmt', 'yuv420p', '-c:v', 'libx264',
                str(out_path),
            ],
            check=True,
            timeout=30,
        )
    except (FileNotFoundError, subprocess.CalledProcessError):
        pytest.skip('ffmpeg unavailable')
    return out_path.read_bytes()


def _make_ogg_bytes(tmp_path):
    out_path = tmp_path / 'sample.ogg'
    try:
        subprocess.run(
            [
                'ffmpeg', '-v', 'error', '-y',
                '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.3',
                '-c:a', 'libopus',
                str(out_path),
            ],
            check=True,
            timeout=30,
        )
    except (FileNotFoundError, subprocess.CalledProcessError):
        pytest.skip('ffmpeg/libopus unavailable')
    return out_path.read_bytes()


def _make_webm_bytes(tmp_path):
    out_path = tmp_path / 'sample.webm'
    try:
        subprocess.run(
            [
                'ffmpeg', '-v', 'error', '-y',
                '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:d=0.4:r=10',
                '-c:v', 'libvpx',
                str(out_path),
            ],
            check=True,
            timeout=30,
        )
    except (FileNotFoundError, subprocess.CalledProcessError):
        pytest.skip('ffmpeg/libvpx unavailable')
    return out_path.read_bytes()


def _create_provider_asset(kind, name, data, provider='cupsy'):
    directory = Path(storage.WORKSPACE_ASSET_DIR) / 'cupsy_assets'
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / name
    path.write_bytes(data)
    mime = {'image': 'image/png', 'audio': 'audio/wav', 'video': 'video/mp4'}[kind]
    asset = task_db.create_provider_asset(
        provider, kind, hashlib.sha256(data).hexdigest(), name, mime, len(data), str(path),
    )
    task_db.update_provider_asset(
        asset['id'],
        external_asset_id=f'ext_{asset["id"]}',
        asset_uri=f'asset://ext_{asset["id"]}',
        status='active',
        next_run_at=None,
    )
    return task_db.get_provider_asset(asset['id'])


def _provider_asset_count():
    return task_db.get_db().execute('SELECT count(*) FROM provider_assets').fetchone()[0]


def _task_count():
    return task_db.get_db().execute('SELECT count(*) FROM tasks').fetchone()[0]


def _wav_upload(name, seed=0):
    return (io.BytesIO(_wav_bytes(seed)), f'{name}.wav', 'audio/wav')


def _mp4_upload(name, tag=b'1'):
    return (io.BytesIO(b'\x00\x00\x00\x18ftypmp42' + tag * 32), f'{name}.mp4', 'video/mp4')


def _mov_upload(name, tag=b'1'):
    return (io.BytesIO(b'\x00\x00\x00\x14ftypqt  ' + tag * 32), f'{name}.mov', 'video/quicktime')


def _png_upload(name, color='red'):
    return (io.BytesIO(_png_bytes(color)), f'{name}.png', 'image/png')


# ------------------------------------------------------------------
# 1. Capabilities, provider profiles, duration stats & cost ledger
# ------------------------------------------------------------------

def test_audio_provider_endpoint_exposes_10_and_15_capabilities(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.0')
    info = application.app.test_client().get('/api/audio/provider').get_json()
    assert info['success'] is True
    assert info['current'] == 'cupsy'
    cupsy = info['providers']['cupsy']
    assert cupsy['available'] is True
    assert cupsy['model'] == 'seed-audio-1.0'
    assert cupsy['models'] == ['seed-audio-1.0', 'seed-audio-1.5']

    caps = info['capabilities']
    assert set(caps['formats']) == {'mp3', 'wav', 'ogg_opus', 'pcm'}
    assert caps['subtitle_formats'] == ['srt', 'jsonl']
    assert caps['max_audio_references'] == 3
    assert caps['max_video_references'] == 0
    assert caps['max_prompt_code_points'] == 3000

    spec10 = caps['models']['seed-audio-1.0']
    assert spec10['formats'] == ['mp3', 'wav', 'ogg_opus']
    assert spec10['default_format'] == 'mp3'
    assert spec10['ogg_opus_sample_rate'] is None
    assert spec10['max_duration_seconds'] == 120
    assert spec10['max_audio_references'] == 3
    assert spec10['max_image_references'] == 1
    assert spec10['max_video_references'] == 0
    assert spec10['max_prompt_code_points'] == 3000
    assert spec10['subtitle_formats'] == []

    spec15 = caps['models']['seed-audio-1.5']
    assert spec15['formats'] == ['wav', 'mp3', 'pcm', 'ogg_opus']
    assert spec15['default_format'] == 'wav'
    assert spec15['ogg_opus_sample_rate'] == 48000
    assert spec15['max_duration_seconds'] == 360
    assert spec15['max_audio_references'] == 6
    assert spec15['max_image_references'] == 1
    assert spec15['max_video_references'] == 1
    assert spec15['max_prompt_code_points'] == 10000
    assert spec15['subtitle_formats'] == ['srt', 'jsonl']

    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    info15 = application.app.test_client().get('/api/audio/provider').get_json()
    assert info15['providers']['cupsy']['model'] == 'seed-audio-1.5'
    assert info15['capabilities']['max_audio_references'] == 6
    assert info15['capabilities']['max_video_references'] == 1
    assert info15['capabilities']['max_prompt_code_points'] == 10000


def test_provider_profiles_duration_stats_and_cost_ledger_support_15():
    created = provider_profiles.save_profile({
        'name': 'Cupsy Audio 1.5',
        'kind': 'audio',
        'adapter': 'cupsy',
        'enabled': True,
        'is_default': False,
        'settings': {'endpoint': 'https://cupsy.invalid', 'model': 'seed-audio-1.5'},
        'api_key': 'test-key-audio-15',
    })
    assert created['settings']['model'] == 'seed-audio-1.5'

    # Empty model remains compatible default (seed-audio-1.0)
    blank = provider_profiles.save_profile({
        'name': 'Cupsy Audio Default',
        'kind': 'audio',
        'adapter': 'cupsy',
        'enabled': True,
        'is_default': False,
        'settings': {'endpoint': 'https://cupsy.invalid', 'model': ''},
        'api_key': 'test-key-audio-default',
    })
    assert blank['settings']['model'] == ''
    assert provider_profiles._CUPSY_DEFAULT_MODELS['audio'] == 'seed-audio-1.0'

    # Duration stats distinguish 1.5 from 1.0
    assert task_duration_stats.normalize_model_family('audio', {'model': 'seed-audio-1.5'}, 'cupsy') == 'seed-audio-1.5'
    assert task_duration_stats.normalize_model_family('audio', {'model': 'audio-1.5'}, 'cupsy') == 'seed-audio-1.5'
    assert task_duration_stats.normalize_model_family('audio', {'model': 'audio-1-5'}, 'cupsy') == 'seed-audio-1.5'
    assert task_duration_stats.normalize_model_family('audio', {'model': 'seed-audio-1.0'}, 'cupsy') == 'seed-audio-1.0'
    assert task_duration_stats.normalize_model_family('audio', {}, 'cupsy') == 'seed-audio-1.0'

    # Cost ledger labels Seed Audio 1.5 and keeps unknown cost (never $0)
    assert cost_ledger.AUDIO_MODEL_LABELS['seed-audio-1.5'] == 'Seed Audio 1.5'
    task_id = task_db.create_task('audio', 'hello 1.5', {'model': 'seed-audio-1.5'}, provider='cupsy', status='succeeded')
    ledger = application.app.test_client().get('/api/cost-ledger').get_json()
    entry = next(item for item in ledger['tasks'] if item['id'] == task_id)
    assert entry['model_label'] == 'Seed Audio 1.5'
    assert entry['estimate_usd'] is None  # no output length: unknown, never $0
    assert entry['unknown_reason'] == 'audio_duration_unknown'


def test_live_capabilities_include_audio_models(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.0')
    with application.app.test_request_context('/'):
        caps = canvas_submit.live_capabilities()
    cupsy_opt = next(o for o in caps['audio'] if o['provider'] == 'cupsy')
    assert cupsy_opt['model'] == 'seed-audio-1.0'
    assert cupsy_opt['models'] == [
        {'id': 'seed-audio-1.0', 'name': 'Seed Audio 1.0'},
        {'id': 'seed-audio-1.5', 'name': 'Seed Audio 1.5'},
    ]


# ------------------------------------------------------------------
# 2. Seed Audio 1.0 guardrails
# ------------------------------------------------------------------

def test_audio_10_rejects_15_only_features_without_orphan_assets(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.0')
    client = application.app.test_client()
    video_asset = _create_provider_asset('video', 'ref.mp4', b'\x00\x00\x00\x18ftypmp42vid')
    assets_before = _provider_asset_count()
    tasks_before = _task_count()

    # Rejects PCM
    r = client.post('/api/audio/generate', json={
        'prompt': 'test', 'model': 'seed-audio-1.0', 'output_format': 'pcm', 'reference_mode': 'none',
    })
    assert r.status_code == 400

    # Rejects reference_mode='video'
    r = client.post('/api/audio/generate', json={
        'prompt': 'test', 'model': 'seed-audio-1.0', 'reference_mode': 'video',
        'cupsy_assets': [{'id': video_asset['id']}],
    })
    assert r.status_code == 400 and '视频' in r.json['error']

    # Rejects video in audio mode via cupsy_assets
    r = client.post('/api/audio/generate', json={
        'prompt': 'test', 'model': 'seed-audio-1.0', 'reference_mode': 'audio',
        'cupsy_assets': [{'id': video_asset['id']}],
    })
    assert r.status_code == 400

    # Rejects video upload in multipart
    r = client.post('/api/audio/generate', data={
        'prompt': 'test', 'model': 'seed-audio-1.0', 'reference_mode': 'audio',
        'references': [_mp4_upload('v1')],
    }, content_type='multipart/form-data')
    assert r.status_code == 400

    # Rejects explicit subtitle_format on 1.0
    for fmt in ('srt', 'jsonl'):
        r = client.post('/api/audio/generate', json={
            'prompt': 'test', 'model': 'seed-audio-1.0', 'subtitle_format': fmt, 'reference_mode': 'none',
        })
        assert r.status_code == 400 and '1.0' in r.json['error']

    # Rejects > 3000 chars
    r = client.post('/api/audio/generate', json={
        'prompt': 'a' * 3001, 'model': 'seed-audio-1.0', 'reference_mode': 'none',
    })
    assert r.status_code == 400 and '3000' in r.json['error']

    # Rejects > 3 audio refs
    r = client.post('/api/audio/generate', data={
        'prompt': 'test', 'model': 'seed-audio-1.0', 'reference_mode': 'audio',
        'references': [_wav_upload(f'a{i}', i) for i in range(4)],
    }, content_type='multipart/form-data')
    assert r.status_code == 400 and '3' in r.json['error']

    assert _provider_asset_count() == assets_before
    assert _task_count() == tasks_before


# ------------------------------------------------------------------
# 3. Seed Audio 1.5 parameters, formats, OGG Opus 48kHz & prompt limit
# ------------------------------------------------------------------

@pytest.mark.parametrize('fmt,rate,ok', [
    ('wav', 44100, True),
    ('mp3', 24000, True),
    ('pcm', 48000, True),
    ('ogg_opus', 48000, True),
    ('ogg_opus', 44100, False),
    ('ogg_opus', 24000, False),
    ('flac', 48000, False),
])
def test_audio_15_formats_and_ogg_opus_48khz_rule(monkeypatch, fmt, rate, ok):
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()
    r = client.post('/api/audio/generate', json={
        'prompt': 'hello 1.5',
        'model': 'seed-audio-1.5',
        'output_format': fmt,
        'sample_rate': rate,
        'reference_mode': 'none',
    })
    if ok:
        assert r.status_code == 202, r.json
        task = task_db.get_task(r.json['task_id'])
        assert task['params']['model'] == 'seed-audio-1.5'
        assert task['params']['output_format'] == fmt
        assert task['params']['subtitle_format'] == 'srt'
    else:
        assert r.status_code == 400
        if fmt == 'ogg_opus':
            assert '48000' in r.json['error']


def test_audio_15_defaults_prompt_limit_and_subtitle_format(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.0')
    client = application.app.test_client()

    # Default format for 1.5 standalone is wav, default subtitle_format is srt
    r = client.post('/api/audio/generate', json={
        'prompt': 'x' * 10000,
        'model': 'seed-audio-1.5',
        'reference_mode': 'none',
    })
    assert r.status_code == 202, r.json
    params = task_db.get_task(r.json['task_id'])['params']
    assert params['model'] == 'seed-audio-1.5'
    assert params['output_format'] == 'wav'
    assert params['subtitle_format'] == 'srt'

    # 10,001 chars rejected
    r_long = client.post('/api/audio/generate', json={
        'prompt': 'x' * 10001,
        'model': 'seed-audio-1.5',
        'reference_mode': 'none',
    })
    assert r_long.status_code == 400 and '10000' in r_long.json['error']

    # Invalid subtitle_format rejected
    r_bad_sub = client.post('/api/audio/generate', json={
        'prompt': 'hello',
        'model': 'seed-audio-1.5',
        'subtitle_format': 'vtt',
        'reference_mode': 'none',
    })
    assert r_bad_sub.status_code == 400 and 'SRT' in r_bad_sub.json['error']

    # Valid jsonl accepted
    r_jsonl = client.post('/api/audio/generate', json={
        'prompt': 'hello',
        'model': 'seed-audio-1.5',
        'subtitle_format': 'jsonl',
        'reference_mode': 'none',
    })
    assert r_jsonl.status_code == 202
    assert task_db.get_task(r_jsonl.json['task_id'])['params']['subtitle_format'] == 'jsonl'


# ------------------------------------------------------------------
# 4. Seed Audio 1.5 multi-reference rules (video, audio+video, mutex, limits)
# ------------------------------------------------------------------

def test_audio_15_references_video_mixed_limits_and_zero_orphans(monkeypatch, tmp_path):
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()

    # 1) Pure video mode (1 video upload) -> 202
    r_vid = client.post('/api/audio/generate', data={
        'prompt': 'score this shot',
        'model': 'seed-audio-1.5',
        'reference_mode': 'video',
        'references': [_mp4_upload('shot1', b'A')],
    }, content_type='multipart/form-data')
    assert r_vid.status_code == 202, r_vid.json
    linked = task_db.list_task_provider_assets(r_vid.json['task_id'])
    assert [(a['kind'], a['role']) for a in linked] == [('video', 'reference_video')]

    # 2) Pure video + speaker in video mode -> 202
    r_vid_spk = client.post('/api/audio/generate', data={
        'prompt': 'dub this shot',
        'model': 'seed-audio-1.5',
        'reference_mode': 'video',
        'speaker': 'vivi',
        'references': [_mov_upload('shot2', b'B')],
    }, content_type='multipart/form-data')
    assert r_vid_spk.status_code == 202, r_vid_spk.json

    # 3) Audio mode with 0 audio + 1 video -> 202 (explicit contract)
    r_zero_audio_vid = client.post('/api/audio/generate', data={
        'prompt': 'ambient for clip',
        'model': 'seed-audio-1.5',
        'reference_mode': 'audio',
        'references': [_mp4_upload('shot3', b'C')],
    }, content_type='multipart/form-data')
    assert r_zero_audio_vid.status_code == 202, r_zero_audio_vid.json

    # 4) Audio mode with 6 audios + 1 video -> 202
    r_6a_1v = client.post('/api/audio/generate', data={
        'prompt': 'six voices plus video',
        'model': 'seed-audio-1.5',
        'reference_mode': 'audio',
        'references': [*[_wav_upload(f'v{i}', i + 10) for i in range(6)], _mp4_upload('clip', b'D')],
    }, content_type='multipart/form-data')
    assert r_6a_1v.status_code == 202, r_6a_1v.json
    linked_roles = [a['role'] for a in task_db.list_task_provider_assets(r_6a_1v.json['task_id'])]
    assert linked_roles == ['reference_audio'] * 6 + ['reference_video']

    # 5) Audio mode with 5 audios + speaker + 1 video -> 202
    r_5a_spk_1v = client.post('/api/audio/generate', data={
        'prompt': 'five voices plus speaker plus video',
        'model': 'seed-audio-1.5',
        'reference_mode': 'audio',
        'speaker': 'kian',
        'references': [*[_wav_upload(f's{i}', i + 20) for i in range(5)], _mp4_upload('clip2', b'E')],
    }, content_type='multipart/form-data')
    assert r_5a_spk_1v.status_code == 202, r_5a_spk_1v.json

    # 6) Library reference_media_urls (.mp4 and .mov allowed, .webm and .ogg rejected)
    mp4_item, _ = media_library.save_upload(io.BytesIO(_make_video_bytes(tmp_path, 'mp4')), 'lib.mp4')
    mov_item, _ = media_library.save_upload(io.BytesIO(_make_video_bytes(tmp_path, 'mov')), 'lib.mov')
    wav_item, _ = media_library.save_upload(io.BytesIO(_wav_bytes(99)), 'lib.wav')
    webm_item, _ = media_library.save_upload(io.BytesIO(_make_webm_bytes(tmp_path)), 'lib.webm')
    ogg_item, _ = media_library.save_upload(io.BytesIO(_make_ogg_bytes(tmp_path)), 'lib.ogg')

    r_lib_mix = client.post('/api/audio/generate', json={
        'prompt': 'library audio + mov video',
        'model': 'seed-audio-1.5',
        'reference_mode': 'audio',
        'reference_media_urls': [wav_item['url'], mov_item['url']],
    })
    assert r_lib_mix.status_code == 202, r_lib_mix.json
    assert [a['role'] for a in task_db.list_task_provider_assets(r_lib_mix.json['task_id'])] == [
        'reference_audio', 'reference_video',
    ]

    r_lib_mp4 = client.post('/api/audio/generate', json={
        'prompt': 'library mp4 only',
        'model': 'seed-audio-1.5',
        'reference_mode': 'video',
        'reference_media_urls': [mp4_item['url']],
    })
    assert r_lib_mp4.status_code == 202, r_lib_mp4.json

    # Now verify EVERY invalid combination leaves ZERO orphan provider_assets!
    assets_before = _provider_asset_count()
    tasks_before = _task_count()

    # 7 audios (> 6)
    assert client.post('/api/audio/generate', data={
        'prompt': 'too many audios', 'model': 'seed-audio-1.5', 'reference_mode': 'audio',
        'references': [_wav_upload(f'x{i}', i + 40) for i in range(7)],
    }, content_type='multipart/form-data').status_code == 400

    # 6 audios + speaker (= 7 > 6)
    assert client.post('/api/audio/generate', data={
        'prompt': 'too many with speaker', 'model': 'seed-audio-1.5', 'reference_mode': 'audio',
        'speaker': 'vivi',
        'references': [_wav_upload(f'y{i}', i + 50) for i in range(6)],
    }, content_type='multipart/form-data').status_code == 400

    # 2 videos (> 1) in audio mode
    assert client.post('/api/audio/generate', data={
        'prompt': 'two videos', 'model': 'seed-audio-1.5', 'reference_mode': 'audio',
        'references': [_mp4_upload('va', b'X'), _mp4_upload('vb', b'Y')],
    }, content_type='multipart/form-data').status_code == 400

    # 2 videos in video mode
    assert client.post('/api/audio/generate', data={
        'prompt': 'two videos mode', 'model': 'seed-audio-1.5', 'reference_mode': 'video',
        'references': [_mp4_upload('vc', b'1'), _mp4_upload('vd', b'2')],
    }, content_type='multipart/form-data').status_code == 400

    # 0 videos in video mode
    assert client.post('/api/audio/generate', json={
        'prompt': 'no video', 'model': 'seed-audio-1.5', 'reference_mode': 'video',
    }).status_code == 400

    # Image + video mutex (both in image mode and audio mode)
    assert client.post('/api/audio/generate', data={
        'prompt': 'img+vid', 'model': 'seed-audio-1.5', 'reference_mode': 'image',
        'references': [_png_upload('p1'), _mp4_upload('ve', b'3')],
    }, content_type='multipart/form-data').status_code == 400
    assert client.post('/api/audio/generate', data={
        'prompt': 'img+vid audio mode', 'model': 'seed-audio-1.5', 'reference_mode': 'audio',
        'references': [_png_upload('p2'), _mp4_upload('vf', b'4')],
    }, content_type='multipart/form-data').status_code == 400

    # Disallowed library extensions (.webm video, .ogg audio)
    r_webm = client.post('/api/audio/generate', json={
        'prompt': 'webm rejected', 'model': 'seed-audio-1.5', 'reference_mode': 'video',
        'reference_media_urls': [webm_item['url']],
    })
    assert r_webm.status_code == 400 and 'MP4' in r_webm.json['error']

    r_ogg = client.post('/api/audio/generate', json={
        'prompt': 'ogg rejected', 'model': 'seed-audio-1.5', 'reference_mode': 'audio',
        'reference_media_urls': [ogg_item['url']],
    })
    assert r_ogg.status_code == 400 and 'WAV' in r_ogg.json['error']

    # cupsy_assets role mismatch rejected
    vid_asset = _create_provider_asset('video', 'mismatch.mp4', b'\x00\x00\x00\x18ftypmp42mm')
    assets_after_seed = _provider_asset_count()
    r_role = client.post('/api/audio/generate', json={
        'prompt': 'wrong role', 'model': 'seed-audio-1.5', 'reference_mode': 'audio',
        'cupsy_assets': [{'id': vid_asset['id'], 'role': 'reference_audio'}],
    })
    assert r_role.status_code == 400

    assert _provider_asset_count() == assets_after_seed == assets_before + 1
    assert _task_count() == tasks_before


# ------------------------------------------------------------------
# 5. Worker request payload + SRT/JSONL download + security + routes
# ------------------------------------------------------------------

def test_worker_15_sends_video_url_and_subtitle_format_and_downloads_srt_same_origin(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()
    audio_asset = _create_provider_asset('audio', 'voice.wav', _wav_bytes(1))
    video_asset = _create_provider_asset('video', 'clip.mp4', b'\x00\x00\x00\x18ftypmp42clip')

    r = client.post('/api/audio/generate', json={
        'prompt': 'Align narration to video',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': 48000,
        'enable_subtitle': True,
        'subtitle_format': 'srt',
        'speaker': 'vivi',
        'reference_mode': 'audio',
        'cupsy_assets': [
            {'id': audio_asset['id'], 'role': 'reference_audio'},
            {'id': video_asset['id'], 'role': 'reference_video'},
        ],
    })
    assert r.status_code == 202, r.json
    task_id = r.json['task_id']
    assert task_db.claim_next_task('audio-worker')['id'] == task_id

    posted = []
    def fake_post(url, **kwargs):
        posted.append({'url': url, 'json': kwargs['json'], 'headers': kwargs['headers']})
        return FakeResponse(status_code=202, payload={'id': 'audio15_job_1', 'status': 'queued'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    assert application.poll_audio_task_once(task_id)['state'] == 'pending'
    body = posted[0]['json']
    assert body['model'] == 'seed-audio-1.5'
    assert body['audio_config'] == {
        'format': 'wav',
        'sample_rate': 48000,
        'enable_subtitle': True,
        'subtitle_format': 'srt',
    }
    assert body['references'] == [
        {'speaker': 'vivi'},
        {'audio_url': audio_asset['asset_uri']},
        {'video_url': video_asset['asset_uri']},
    ]

    srt_bytes = '1\n00:00:00,000 --> 00:00:01,500\n你好，世界。\n'.encode('utf-8')
    wav_out = _wav_bytes(7)
    seen_gets = []

    def fake_get(url, **kwargs):
        seen_gets.append({'url': url, 'headers': dict(kwargs.get('headers') or {})})
        if url == 'https://cupsy.invalid/v1/audio/generations/audio15_job_1':
            return FakeResponse(payload={
                'id': 'audio15_job_1',
                'status': 'succeeded',
                'duration_seconds': 2.5,
                'subtitle_url': '/v1/audio/generations/audio15_job_1/subtitle?token=synthetic-token',
                'artifacts': [{
                    'id': 'art_wav_1', 'kind': 'audio', 'mime_type': 'audio/wav',
                    'size_bytes': len(wav_out),
                    'url': 'https://storage.other.invalid/audio.wav?sig=should-strip',
                }],
            })
        if url == 'https://cupsy.invalid/v1/artifacts/art_wav_1/content':
            return FakeResponse(content=wav_out)
        if url.startswith('https://cupsy.invalid/v1/audio/generations/audio15_job_1/subtitle'):
            return FakeResponse(status_code=200, content=srt_bytes)
        raise AssertionError(f'Unexpected GET {url}')

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    outcome = application.poll_audio_task_once(task_id)
    assert outcome['state'] == 'succeeded'

    # Same-origin subtitle_url MUST receive Cupsy Authorization header
    sub_get = next(item for item in seen_gets if '/subtitle' in item['url'])
    assert sub_get['headers'].get('Authorization') == 'Bearer cupsy-test-key'

    # Raw subtitle_url & artifact url MUST NOT be persisted in DB result
    task = task_db.get_task(task_id)
    result = task['result']
    assert result['local_subtitle'] == f'/api/tasks/{task_id}/subtitle'
    assert result['subtitle_format'] == 'srt'
    assert result['subtitle_filename'] == 'subtitle.srt'
    assert 'subtitle_url' not in result
    assert 'synthetic-token' not in json.dumps(result)
    assert 'should-strip' not in json.dumps(result)

    # output_subtitle registered on task_assets, NOT imported into global media library
    sub_asset = next(a for a in task_db.list_assets(task_id) if a['kind'] == 'output_subtitle')
    assert sub_asset['mime_type'] == 'application/x-subrip; charset=utf-8'
    reg = canvas_media_refs.register_task_outputs(task_id)
    assert len(reg) == 1
    media_id = reg[0][2]
    assert media_library.get_media(media_id)['kind'] == 'audio'

    # GET /api/tasks/<id>/subtitle inline and attachment
    r_inline = client.get(f'/api/tasks/{task_id}/subtitle')
    assert r_inline.status_code == 200
    assert r_inline.data == srt_bytes
    assert r_inline.headers['Content-Type'] == 'application/x-subrip; charset=utf-8'
    assert r_inline.headers['X-Content-Type-Options'] == 'nosniff'
    assert 'attachment' not in (r_inline.headers.get('Content-Disposition') or '')

    r_dl = client.get(f'/api/tasks/{task_id}/subtitle?download=1')
    assert r_dl.status_code == 200
    assert r_dl.data == srt_bytes
    assert 'attachment' in (r_dl.headers.get('Content-Disposition') or '')
    assert '.srt' in (r_dl.headers.get('Content-Disposition') or '')

    # GET /api/canvas/media/<media_id>/subtitle (?meta=1, inline, ?download=1)
    r_meta = client.get(f'/api/canvas/media/{media_id}/subtitle?meta=1')
    assert r_meta.status_code == 200
    assert r_meta.json == {
        'success': True,
        'has_subtitle': True,
        'subtitle_format': 'srt',
        'download_url': f'/api/canvas/media/{media_id}/subtitle?download=1',
    }

    r_m_sub = client.get(f'/api/canvas/media/{media_id}/subtitle?download=1')
    assert r_m_sub.status_code == 200
    assert r_m_sub.data == srt_bytes
    assert r_m_sub.headers['Content-Type'] == 'application/x-subrip; charset=utf-8'
    assert r_m_sub.headers['X-Content-Type-Options'] == 'nosniff'
    assert 'attachment' in (r_m_sub.headers.get('Content-Disposition') or '')

    # Task trashed -> media subtitle returns 409; restored -> 200; permanently purged -> subtitle file removed & 404/410
    sub_disk_path = Path(sub_asset['path'])
    assert sub_disk_path.is_file()
    task_db.move_tasks_to_trash([task_id])
    assert client.get(f'/api/canvas/media/{media_id}/subtitle?meta=1').status_code == 409
    assert client.get(f'/api/canvas/media/{media_id}/subtitle').status_code == 409

    task_db.restore_tasks([task_id])
    assert client.get(f'/api/canvas/media/{media_id}/subtitle?meta=1').status_code == 200

    task_db.move_tasks_to_trash([task_id])
    gen_results.purge([task_id])
    assert not sub_disk_path.exists()
    assert client.get(f'/api/tasks/{task_id}/subtitle').status_code == 404
    assert client.get(f'/api/canvas/media/{media_id}/subtitle?meta=1').status_code == 410
    assert client.get(f'/api/canvas/media/{media_id}/subtitle').status_code == 410


def test_subtitle_cross_origin_omits_auth_and_jsonl_download(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()
    task_id = task_db.create_task('audio', 'jsonl lines', {
        'model': 'seed-audio-1.5', 'output_format': 'mp3', 'sample_rate': 48000,
        'enable_subtitle': True, 'subtitle_format': 'jsonl', 'reference_mode': 'none',
    }, provider='cupsy', status='processing')
    output_dir = storage.task_output_dir('audio', task_id)
    task_db.update_task(task_id, output_dir=output_dir, external_task_id='audio15_job_jsonl')

    jsonl_bytes = b'{"start":0,"end":1.2,"text":"Line one"}\n{"start":1.2,"end":2.4,"text":"Line two"}\n'
    mp3_bytes = b'ID3' + b'\x00' * 128
    seen_gets = []

    def fake_get(url, **kwargs):
        seen_gets.append({'url': url, 'headers': dict(kwargs.get('headers') or {})})
        if url.endswith('/audio15_job_jsonl'):
            return FakeResponse(payload={
                'id': 'audio15_job_jsonl',
                'status': 'succeeded',
                'subtitle_url': 'https://cdn.other.invalid/subtitles/sub.jsonl?X-Amz-Signature=deadbeef12345678',  # secret-scan: allow
                'artifacts': [{'id': 'art_mp3', 'kind': 'audio', 'mime_type': 'audio/mpeg', 'size_bytes': len(mp3_bytes)}],
            })
        if url.endswith('/v1/artifacts/art_mp3/content'):
            return FakeResponse(content=mp3_bytes)
        if url.startswith('https://cdn.other.invalid/'):
            return FakeResponse(status_code=200, content=jsonl_bytes)
        raise AssertionError(f'Unexpected GET {url}')

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    outcome = application.poll_audio_task_once(task_id)
    assert outcome['state'] == 'succeeded'

    # Cross-origin subtitle MUST NOT receive Authorization header!
    cross_get = next(item for item in seen_gets if 'cdn.other.invalid' in item['url'])
    assert 'Authorization' not in cross_get['headers']

    task = task_db.get_task(task_id)
    assert task['result']['subtitle_format'] == 'jsonl'
    assert task['result']['subtitle_filename'] == 'subtitle.jsonl'
    assert 'deadbeef12345678' not in json.dumps(task['result'])

    resp = client.get(f'/api/tasks/{task_id}/subtitle')
    assert resp.status_code == 200
    assert resp.data == jsonl_bytes
    assert resp.headers['Content-Type'] == 'application/x-ndjson; charset=utf-8'
    assert resp.headers['X-Content-Type-Options'] == 'nosniff'


def test_subtitle_artifact_and_fallback_sources_404_nonfatal_and_5xx_retry(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()
    wav_out = _wav_bytes(3)

    # Case A: subtitle artifact in payload.artifacts
    t_art = task_db.create_task('audio', 'artifact sub', {
        'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000,
        'enable_subtitle': True, 'subtitle_format': 'srt',
    }, provider='cupsy', status='processing')
    task_db.update_task(t_art, output_dir=storage.task_output_dir('audio', t_art), external_task_id='job_art')

    def get_art(url, **kwargs):
        if url.endswith('/job_art'):
            return FakeResponse(payload={
                'id': 'job_art', 'status': 'succeeded',
                'artifacts': [
                    {'id': 'a_audio', 'kind': 'audio', 'mime_type': 'audio/wav', 'size_bytes': len(wav_out)},
                    {'id': 'a_sub', 'kind': 'subtitle', 'mime_type': 'application/x-subrip'},
                ],
            })
        if url.endswith('/v1/artifacts/a_audio/content'):
            return FakeResponse(content=wav_out)
        if url.endswith('/v1/artifacts/a_sub/content'):
            assert kwargs['headers'].get('Authorization') == 'Bearer cupsy-test-key'
            return FakeResponse(status_code=200, content=b'1\n00:00:00,000 --> 00:00:01,000\nArtifact sub\n')
        raise AssertionError(url)

    monkeypatch.setattr(application.HTTP, 'get', get_art)
    assert application.poll_audio_task_once(t_art)['state'] == 'succeeded'
    assert client.get(f'/api/tasks/{t_art}/subtitle').data.endswith(b'Artifact sub\n')

    # Case B: fallback endpoint returns 404 -> non-fatal, audio completes without subtitle, ?meta=1 returns has_subtitle=False
    t_404 = task_db.create_task('audio', 'instrumental', {
        'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000,
        'enable_subtitle': True, 'subtitle_format': 'srt',
    }, provider='cupsy', status='processing')
    task_db.update_task(t_404, output_dir=storage.task_output_dir('audio', t_404), external_task_id='job_404')
    fallback_urls = []

    def get_404(url, **kwargs):
        if url.endswith('/job_404'):
            return FakeResponse(payload={
                'id': 'job_404', 'status': 'succeeded',
                'artifacts': [{'id': 'a_404', 'kind': 'audio', 'mime_type': 'audio/wav', 'size_bytes': len(wav_out)}],
            })
        if url.endswith('/v1/artifacts/a_404/content'):
            return FakeResponse(content=wav_out)
        if url.endswith('/v1/audio/generations/job_404/subtitle'):
            fallback_urls.append(url)
            return FakeResponse(status_code=404, content=b'not found')
        raise AssertionError(url)

    monkeypatch.setattr(application.HTTP, 'get', get_404)
    assert application.poll_audio_task_once(t_404)['state'] == 'succeeded'
    assert fallback_urls == ['https://cupsy.invalid/v1/audio/generations/job_404/subtitle']
    assert 'local_subtitle' not in task_db.get_task(t_404)['result']
    assert client.get(f'/api/tasks/{t_404}/subtitle').status_code == 404
    media_404 = canvas_media_refs.register_task_outputs(t_404)[0][2]
    assert client.get(f'/api/canvas/media/{media_404}/subtitle?meta=1').json == {
        'success': True, 'has_subtitle': False, 'subtitle_format': None, 'download_url': None,
    }
    assert client.get(f'/api/canvas/media/{media_404}/subtitle').status_code == 404

    # Case C: 503 then network error (with signed URL) -> retry without leaking signed URL, then 200 succeeds
    t_retry = task_db.create_task('audio', 'retry sub', {
        'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000,
        'enable_subtitle': True, 'subtitle_format': 'srt',
    }, provider='cupsy', status='processing')
    task_db.update_task(t_retry, output_dir=storage.task_output_dir('audio', t_retry), external_task_id='job_retry')
    attempt = {'n': 0}

    def get_retry(url, **kwargs):
        if url.endswith('/job_retry'):
            return FakeResponse(payload={
                'id': 'job_retry', 'status': 'succeeded',
                'subtitle_url': 'https://cdn.other.invalid/sub.srt?X-Amz-Signature=secret99999999',  # secret-scan: allow
                'artifacts': [{'id': 'a_ret', 'kind': 'audio', 'mime_type': 'audio/wav', 'size_bytes': len(wav_out)}],
            })
        if url.endswith('/v1/artifacts/a_ret/content'):
            return FakeResponse(content=wav_out)
        if 'cdn.other.invalid' in url:
            attempt['n'] += 1
            if attempt['n'] == 1:
                return FakeResponse(status_code=503, content=b'unavailable')
            if attempt['n'] == 2:
                raise requests.ConnectionError('failed https://cdn.other.invalid/sub.srt?X-Amz-Signature=secret99999999')  # secret-scan: allow
            return FakeResponse(status_code=200, content=b'1\n00:00:00,000 --> 00:00:01,000\nRecovered\n')
        raise AssertionError(url)

    monkeypatch.setattr(application.HTTP, 'get', get_retry)
    r1 = application.poll_audio_task_once(t_retry)
    assert r1['state'] == 'retry' and 'secret99999999' not in r1['error']
    r2 = application.poll_audio_task_once(t_retry)
    assert r2['state'] == 'retry' and 'secret99999999' not in r2['error']
    assert task_db.get_task(t_retry)['status'] == 'processing'
    r3 = application.poll_audio_task_once(t_retry)
    assert r3['state'] == 'succeeded'
    assert client.get(f'/api/tasks/{t_retry}/subtitle').data.endswith(b'Recovered\n')

    # Case E: 204 / empty content / >10 MiB subtitle -> non-fatal completion without subtitle file
    for label, sub_resp in [
        ('204', FakeResponse(status_code=204, content=b'')),
        ('empty', FakeResponse(status_code=200, content=b'   \n')),
        ('oversize', FakeResponse(status_code=200, content=b'a' * (application.CUPSY_AUDIO_SUBTITLE_MAX_BYTES + 1))),
    ]:
        t_case = task_db.create_task('audio', f'case {label}', {
            'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000,
            'enable_subtitle': True, 'subtitle_format': 'srt',
        }, provider='cupsy', status='processing')
        out_dir = storage.task_output_dir('audio', t_case)
        task_db.update_task(t_case, output_dir=out_dir, external_task_id=f'job_{label}')

        def make_getter(job_key, resp):
            def _get(url, **kwargs):
                if url.endswith(f'/{job_key}'):
                    return FakeResponse(payload={
                        'id': job_key, 'status': 'succeeded',
                        'artifacts': [{'id': f'a_{job_key}', 'kind': 'audio', 'mime_type': 'audio/wav', 'size_bytes': len(wav_out)}],
                    })
                if url.endswith(f'/v1/artifacts/a_{job_key}/content'):
                    return FakeResponse(content=wav_out)
                if url.endswith(f'/v1/audio/generations/{job_key}/subtitle'):
                    return resp
                raise AssertionError(url)
            return _get

        monkeypatch.setattr(application.HTTP, 'get', make_getter(f'job_{label}', sub_resp))
        assert application.poll_audio_task_once(t_case)['state'] == 'succeeded'
        assert 'local_subtitle' not in task_db.get_task(t_case)['result']
        assert not (Path(out_dir) / 'subtitle.srt').exists()
        assert client.get(f'/api/tasks/{t_case}/subtitle').status_code == 404

    # Case D: enable_subtitle=False -> worker omits subtitle_format and never calls subtitle endpoint
    t_nosub = task_db.create_task('audio', 'no sub', {
        'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000,
        'enable_subtitle': False, 'subtitle_format': 'jsonl',
    }, provider='cupsy', status='pending')
    task_db.update_task(t_nosub, output_dir=storage.task_output_dir('audio', t_nosub))
    sent = []
    monkeypatch.setattr(application.HTTP, 'post', lambda url, **kw: sent.append(kw['json']) or FakeResponse(status_code=202, payload={'id': 'job_nosub'}))
    assert application.poll_audio_task_once(t_nosub)['state'] == 'pending'
    assert 'subtitle_format' not in sent[0]['audio_config']
    assert sent[0]['audio_config']['enable_subtitle'] is False


def test_subtitle_route_rejects_path_escape_outside_output_dir(tmp_path):
    outside = tmp_path / 'secret.srt'
    outside.write_text('outside', encoding='utf-8')
    task_id = task_db.create_task('audio', 'escape', {'model': 'seed-audio-1.5'}, provider='cupsy', status='succeeded')
    output_dir = storage.task_output_dir('audio', task_id)
    task_db.update_task(task_id, output_dir=output_dir)
    # Symlink inside output_dir pointing outside
    link_path = Path(output_dir) / 'subtitle.srt'
    link_path.symlink_to(outside)
    storage.register_file(task_id, 'output_subtitle', str(link_path), 'application/x-subrip; charset=utf-8')

    resp = application.app.test_client().get(f'/api/tasks/{task_id}/subtitle')
    assert resp.status_code == 404


# ------------------------------------------------------------------
# 6. PCM generated lifecycle, canvas writeback, export & upload guard
# ------------------------------------------------------------------

def test_pcm_generated_output_registers_writes_back_and_untrusted_pcm_upload_blocked(monkeypatch):
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()

    # Create canvas audio node targeting 1.5 + PCM
    project = store.create_project('PCM Canvas')
    wf = store.create_workflow(project['id'], 'Audio 1.5 PCM')
    doc = wf['document']
    doc['nodes'] = [{
        'id': 'aud1',
        'type': 'audio',
        'title': '无损PCM旁白',
        'x': 0, 'y': 0,
        'text': 'PCM 音频测试',
        'providerSelection': {'provider': 'cupsy', 'profile_id': None},
        'params': {
            'model': 'seed-audio-1.5',
            'output_format': 'pcm',
            'sample_rate': 48000,
            'enable_subtitle': False,
        },
    }]
    wf = store.update_workflow(wf['id'], wf['title'], doc, wf['revision'])

    sub = client.post('/api/audio/generate', json={
        'prompt': 'PCM 音频测试',
        'canvas_workflow_id': wf['id'],
        'canvas_node_id': 'aud1',
        'canvas_workflow_revision': wf['revision'],
        'provider': 'cupsy',
        'model': 'seed-audio-1.5',
        'output_format': 'pcm',
        'sample_rate': 48000,
        'enable_subtitle': False,
        'reference_mode': 'none',
    })
    assert sub.status_code == 202, sub.json
    task_id = sub.json['task_id']
    # Link task to node as client does on submission
    doc = wf['document']
    doc['nodes'][0]['task'] = {'id': task_id, 'status': 'pending', 'error': None}
    wf = store.update_workflow(wf['id'], wf['title'], doc, wf['revision'])

    assert task_db.claim_next_task('audio-worker')['id'] == task_id
    monkeypatch.setattr(application.HTTP, 'post', lambda url, **kw: FakeResponse(status_code=202, payload={'id': 'job_pcm'}))
    assert application.poll_audio_task_once(task_id)['state'] == 'pending'

    pcm_bytes = b'\x00\x01\xff\x7f' * 512
    def fake_get(url, **kw):
        if url.endswith('/job_pcm'):
            return FakeResponse(payload={
                'id': 'job_pcm', 'status': 'succeeded',
                'artifacts': [{'id': 'art_pcm', 'kind': 'audio', 'mime_type': 'audio/pcm', 'size_bytes': len(pcm_bytes)}],
            })
        if url.endswith('/v1/artifacts/art_pcm/content'):
            return FakeResponse(content=pcm_bytes)
        raise AssertionError(url)

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    assert application.poll_audio_task_once(task_id)['state'] == 'succeeded'
    assert task_db.get_task(task_id)['result']['local_audio'] == f'/api/tasks/{task_id}/file/audio.pcm'

    # Register in global media library (生成历史/音频) + write back to canvas node
    reg = canvas_media_refs.register_task_outputs(task_id)
    assert len(reg) == 1 and reg[0][1] == 'ok'
    media_id = reg[0][2]
    row = media_library.get_media(media_id)
    assert row['mime_type'] == 'audio/pcm'
    assert row['kind'] == 'audio'
    assert row['folder_id'] == media_library.system_folder_id('generated_audio')

    # Serving PCM media returns exact bytes & mime
    r_media = client.get(f'/api/canvas/media/{media_id}')
    assert r_media.status_code == 200
    assert r_media.data == pcm_bytes
    assert r_media.headers['Content-Type'].startswith('audio/pcm')

    # Write-back into canvas node succeeds cleanly
    canvas_writeback.apply_task_result(task_id)
    updated_wf = store.workflow(wf['id'])
    node = updated_wf['document']['nodes'][0]
    assert node['task']['status'] == 'succeeded'
    assert node['asset']['id'] == media_id
    assert node['asset']['mime_type'] == 'audio/pcm'

    # canvas_export_pack MIME mapping covers audio/pcm and audio/L16
    assert canvas_export_pack.MIME_EXTENSIONS['audio/pcm'] == '.pcm'
    assert canvas_export_pack.MIME_EXTENSIONS['audio/L16'] == '.pcm'
    assert canvas_export_pack._safe_extension(None, 'audio/pcm') == '.pcm'
    assert canvas_export_pack._safe_extension(None, 'audio/L16') == '.pcm'
    assert canvas_export_pack._safe_extension(None, 'audio/L16; rate=48000') == '.pcm'

    # Untrusted .pcm user upload MUST STILL be rejected!
    r_up = client.post('/api/canvas/media', data={
        'file': (io.BytesIO(pcm_bytes), 'untrusted.pcm', 'audio/pcm'),
    }, content_type='multipart/form-data')
    assert r_up.status_code == 400
    assert r_up.json['code'] == 'unsupported_media'

    # Direct save_upload also rejects .pcm
    with pytest.raises(media_library.MediaError):
        media_library.save_upload(io.BytesIO(pcm_bytes), 'direct.pcm')


# ------------------------------------------------------------------
# 7. Canvas storage, video->audio edge, canvas_submit, consistency & writeback
# ------------------------------------------------------------------

def test_canvas_video_to_audio_edge_submit_consistency_and_writeback(monkeypatch, tmp_path):
    _configure_cupsy(monkeypatch, model='seed-audio-1.0')
    client = application.app.test_client()

    project = store.create_project('Audio 1.5 Video Align')
    wf = store.create_workflow(project['id'], '对轨画布')
    video_item, _ = media_library.save_upload(io.BytesIO(_make_video_bytes(tmp_path, 'mp4')), 'scene.mp4')
    audio_item, _ = media_library.save_upload(io.BytesIO(_wav_bytes(5)), 'voice.wav')
    vid_ref = canvas_media_refs.node_asset(media_library.get_media(video_item['id']))
    aud_ref = canvas_media_refs.node_asset(media_library.get_media(audio_item['id']))

    doc = wf['document']
    doc['nodes'] = [
        {
            'id': 'vsrc', 'type': 'video', 'title': '上游镜头', 'x': 0, 'y': 0,
            'asset': vid_ref, 'candidates': [vid_ref], 'selectedCandidateId': vid_ref['id'],
        },
        {
            'id': 'asrc', 'type': 'asset', 'title': '音色参考', 'x': 0, 'y': 200,
            'asset': aud_ref, 'candidates': [aud_ref], 'selectedCandidateId': aud_ref['id'],
        },
        {
            'id': 'aud15', 'type': 'audio', 'title': '对轨配音', 'x': 400, 'y': 0,
            'text': '为 @视频1 配上旁白',
            'providerSelection': {'provider': 'cupsy', 'profile_id': None},
            'params': {
                'model': 'seed-audio-1.5',
                'output_format': 'ogg_opus',
                'sample_rate': 48000,
                'enable_subtitle': True,
                'subtitle_format': 'jsonl',
            },
        },
    ]
    doc['edges'] = [
        {'id': 'e1', 'source': 'vsrc', 'target': 'aud15'},
        {'id': 'e2', 'source': 'asrc', 'target': 'aud15'},
    ]
    r_save = client.put(f"/api/canvas/workflows/{wf['id']}", json={
        'title': wf['title'], 'document': doc, 'revision': wf['revision'],
    })
    assert r_save.status_code == 200, r_save.json
    wf = r_save.json['workflow']

    # Invalid subtitle_format rejected on audio node; subtitle_format rejected on video node
    bad_doc = store.workflow(wf['id'])['document']
    bad_doc['nodes'][2]['params']['subtitle_format'] = 'vtt'
    assert client.put(f"/api/canvas/workflows/{wf['id']}", json={
        'title': wf['title'], 'document': bad_doc, 'revision': wf['revision'],
    }).status_code == 400

    bad_doc2 = store.workflow(wf['id'])['document']
    bad_doc2['nodes'][0]['params'] = {'subtitle_format': 'srt'}
    assert client.put(f"/api/canvas/workflows/{wf['id']}", json={
        'title': wf['title'], 'document': bad_doc2, 'revision': wf['revision'],
    }).status_code == 400

    # canvas_submit.can_connect + assemble for audio+video (reference_mode='audio')
    with application.app.test_request_context('/'):
        caps = canvas_submit.live_capabilities()
    assembled = canvas_submit.assemble(wf['id'], 'aud15', caps)
    assert assembled['path'] == '/api/audio/generate'
    assert assembled['fields']['model'] == 'seed-audio-1.5'
    assert assembled['fields']['output_format'] == 'ogg_opus'
    assert assembled['fields']['sample_rate'] == 48000
    assert assembled['fields']['subtitle_format'] == 'jsonl'
    assert assembled['fields']['reference_mode'] == 'audio'
    assert [(f['field'], f['kind']) for f in assembled['files']] == [('references', 'video'), ('references', 'audio')]

    # Submit via /api/audio/generate with reference_media -> 202
    ref_media_payload = json.dumps([
        {'field': f['field'], 'id': f['asset_id'], 'filename': f['filename']}
        for f in assembled['files']
    ])
    form_data = {**canvas_submit.form_fields(assembled['fields']), 'reference_media': ref_media_payload}
    r_sub = client.post('/api/audio/generate', data=form_data, content_type='multipart/form-data')
    assert r_sub.status_code == 202, r_sub.json

    # Canvas consistency check: mismatched subtitle_format or model -> 409 without orphan assets
    assets_before = _provider_asset_count()
    r_mismatch_sub = client.post('/api/audio/generate', data={
        **form_data, 'subtitle_format': 'srt',
    }, content_type='multipart/form-data')
    assert r_mismatch_sub.status_code == 409
    model_10_fields = {k: v for k, v in assembled['fields'].items() if k != 'subtitle_format'}
    r_mismatch_model = client.post('/api/audio/generate', data={
        **canvas_submit.form_fields({**model_10_fields, 'model': 'seed-audio-1.0', 'output_format': 'mp3'}),
        'reference_media': json.dumps([{'field': 'references', 'id': aud_ref['id'], 'filename': aud_ref['name']}]),
    }, content_type='multipart/form-data')
    assert r_mismatch_model.status_code == 409
    assert _provider_asset_count() == assets_before

    # Video-only node (no audio edge, no speaker) -> reference_mode='video'
    doc_vonly = store.workflow(wf['id'])['document']
    doc_vonly['edges'] = [{'id': 'e1', 'source': 'vsrc', 'target': 'aud15'}]
    wf = store.update_workflow(wf['id'], wf['title'], doc_vonly, wf['revision'])
    assembled_vonly = canvas_submit.assemble(wf['id'], 'aud15', caps)
    assert assembled_vonly['fields']['reference_mode'] == 'video'
    assert [(f['field'], f['kind']) for f in assembled_vonly['files']] == [('references', 'video')]

    r_vonly = client.post('/api/audio/generate', data={
        **canvas_submit.form_fields(assembled_vonly['fields']),
        'reference_media': json.dumps([{'field': 'references', 'id': vid_ref['id'], 'filename': vid_ref['name']}]),
    }, content_type='multipart/form-data')
    assert r_vonly.status_code == 202, r_vonly.json

    # canvas_submit 1.5 validation errors: OGG Opus non-48kHz, image+video mutex, >1 video, >6 audio, >10000 chars
    def _build_with(node_override, extra_refs=None):
        node = {
            'id': 'n', 'type': 'audio', 'title': 'n', 'x': 0, 'y': 0, 'text': 'hello',
            'providerSelection': {'provider': 'cupsy', 'profile_id': None},
            'params': {'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000, 'enable_subtitle': True, 'subtitle_format': 'srt'},
            'referenceAssets': extra_refs or [],
        }
        node.update(node_override)
        return canvas_submit.build_request({'id': wf['id'], 'revision': 1, 'document': {'nodes': [node], 'edges': []}}, 'n', caps)

    with pytest.raises(canvas_submit.CanvasSubmitError, match='48 kHz'):
        _build_with({'params': {'model': 'seed-audio-1.5', 'output_format': 'ogg_opus', 'sample_rate': 24000}})
    with pytest.raises(canvas_submit.CanvasSubmitError, match='10000'):
        _build_with({'text': 'z' * 10001})
    img_fake = {'id': 'a' * 32, 'name': 'a.png', 'mime_type': 'image/png', 'kind': 'image', 'url': '/api/canvas/media/' + 'a' * 32}
    vid_fake = {'id': 'b' * 32, 'name': 'b.mp4', 'mime_type': 'video/mp4', 'kind': 'video', 'url': '/api/canvas/media/' + 'b' * 32}
    vid_fake2 = {'id': 'c' * 32, 'name': 'c.mp4', 'mime_type': 'video/mp4', 'kind': 'video', 'url': '/api/canvas/media/' + 'c' * 32}
    with pytest.raises(canvas_submit.CanvasSubmitError, match='同时使用'):
        _build_with({}, [img_fake, vid_fake])
    with pytest.raises(canvas_submit.CanvasSubmitError, match='视频'):
        _build_with({}, [vid_fake, vid_fake2])
    aud_fakes = [
        {'id': f'{i:032x}', 'name': f'{i}.wav', 'mime_type': 'audio/wav', 'kind': 'audio', 'url': f'/api/canvas/media/{i:032x}'}
        for i in range(1, 8)
    ]
    with pytest.raises(canvas_submit.CanvasSubmitError, match='音频'):
        _build_with({}, aud_fakes)
    # 6 audios with speaker (>5 audio + speaker) rejected
    with pytest.raises(canvas_submit.CanvasSubmitError, match='5'):
        _build_with({'params': {'model': 'seed-audio-1.5', 'speaker': 'vivi'}}, aud_fakes[:6])
    # 1.0 rejects PCM & video in canvas_submit; leftover subtitle_format from 1.5->1.0 switch is omitted from fields
    with pytest.raises(canvas_submit.CanvasSubmitError, match='格式'):
        _build_with({'params': {'model': 'seed-audio-1.0', 'output_format': 'pcm'}})
    req_10_leftover = _build_with({'params': {'model': 'seed-audio-1.0', 'subtitle_format': 'jsonl'}})
    assert 'subtitle_format' not in req_10_leftover['fields']
    with pytest.raises(canvas_submit.CanvasSubmitError):
        _build_with({'params': {'model': 'seed-audio-1.0'}}, [vid_fake])

    # canvas_writeback ACCEPTS video->audio + reconstructs subtitle_format & pcm
    assert 'video' in canvas_writeback.ACCEPTS['audio']
    reconstructed = canvas_writeback._reconstruct_legacy_params('audio', {
        'model': 'seed-audio-1.5',
        'speaker': 'vivi',
        'output_format': 'pcm',
        'sample_rate': 48000,
        'enable_subtitle': True,
        'subtitle_format': 'jsonl',
    })
    assert reconstructed == {
        'model': 'seed-audio-1.5',
        'speaker': 'vivi',
        'output_format': 'pcm',
        'sample_rate': 48000,
        'enable_subtitle': True,
        'subtitle_format': 'jsonl',
    }


def test_d2_regression_pcm_ogg_webm_spoofed_or_renamed_uploads_blocked(monkeypatch, tmp_path):
    """QA D2: PCM/OGG/WebM must be blocked even when renamed without ext, spoofed filename, or uploaded raw."""
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()

    # 1. Create a legitimate generated PCM item in 生成历史/音频 and rename it without .pcm extension
    task_id = task_db.create_task('audio', 'gen pcm', {
        'model': 'seed-audio-1.5', 'output_format': 'pcm', 'sample_rate': 48000, 'enable_subtitle': False,
    }, provider='cupsy', status='processing')
    out_dir = storage.task_output_dir('audio', task_id)
    pcm_path = Path(out_dir) / 'audio.pcm'
    pcm_path.write_bytes(b'\x00\x01' * 512)
    storage.register_file(task_id, 'output_audio', str(pcm_path), 'audio/pcm')
    task_db.complete_task(task_id, {'local_audio': f'/api/tasks/{task_id}/file/audio.pcm'}, out_dir)
    reg = canvas_media_refs.register_task_outputs(task_id, strict=True)
    pcm_media_id = reg[0][2]
    media_library.rename_media(pcm_media_id, '旁白')

    proj = store.create_project('D2 Proj')
    wf = store.create_workflow(proj['id'], 'D2 WF')
    before = task_db.get_db().execute('SELECT COUNT(*) FROM provider_assets').fetchone()[0]

    # 1a. Renamed extensionless PCM via canvas reference_media -> 400
    r1 = client.post('/api/audio/generate', data={
        'prompt': 'use renamed pcm',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': '48000',
        'enable_subtitle': 'false',
        'reference_mode': 'audio',
        'canvas_workflow_id': wf['id'],
        'reference_media': json.dumps([{'field': 'references', 'id': pcm_media_id, 'filename': '旁白'}]),
    }, content_type='multipart/form-data')
    assert r1.status_code == 400, r1.get_json()

    # 1b. Spoofed filename='spoof.wav' pointing at library PCM -> 400
    r2 = client.post('/api/audio/generate', data={
        'prompt': 'spoof wav name',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': '48000',
        'enable_subtitle': 'false',
        'reference_mode': 'audio',
        'canvas_workflow_id': wf['id'],
        'reference_media': json.dumps([{'field': 'references', 'id': pcm_media_id, 'filename': 'spoof.wav'}]),
    }, content_type='multipart/form-data')
    assert r2.status_code == 400, r2.get_json()

    # 2. Direct multipart upload with audio/pcm (extensionless or spoofed .wav) -> 400
    r3 = client.post('/api/audio/generate', data={
        'prompt': 'raw pcm upload',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': '48000',
        'enable_subtitle': 'false',
        'reference_mode': 'audio',
        'references': (io.BytesIO(b'\x00\x01' * 256), 'voice', 'audio/pcm'),
    }, content_type='multipart/form-data')
    assert r3.status_code == 400, r3.get_json()

    r4 = client.post('/api/audio/generate', data={
        'prompt': 'spoof mime upload',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': '48000',
        'enable_subtitle': 'false',
        'reference_mode': 'audio',
        'references': (io.BytesIO(b'\x00\x01' * 256), 'spoof.wav', 'audio/pcm'),
    }, content_type='multipart/form-data')
    assert r4.status_code == 400, r4.get_json()

    # 3. Direct multipart upload of audio/ogg & video/webm -> 400
    r5 = client.post('/api/audio/generate', data={
        'prompt': 'ogg upload',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': '48000',
        'enable_subtitle': 'false',
        'reference_mode': 'audio',
        'references': (io.BytesIO(_make_ogg_bytes(tmp_path)), 'voice', 'audio/ogg'),
    }, content_type='multipart/form-data')
    assert r5.status_code == 400, r5.get_json()

    r6 = client.post('/api/audio/generate', data={
        'prompt': 'webm upload',
        'model': 'seed-audio-1.5',
        'output_format': 'wav',
        'sample_rate': '48000',
        'enable_subtitle': 'false',
        'reference_mode': 'video',
        'references': (io.BytesIO(b'\x1a\x45\xdf\xa3' + b'\x00' * 64), 'clip', 'video/webm'),
    }, content_type='multipart/form-data')
    assert r6.status_code == 400, r6.get_json()

    after = task_db.get_db().execute('SELECT COUNT(*) FROM provider_assets').fetchone()[0]
    assert after == before


def test_d3_regression_subtitle_returns_410_after_library_delete(monkeypatch):
    """QA D3: deleting generated audio in library makes /api/tasks/<id>/subtitle & /file/subtitle.srt return 410."""
    _configure_cupsy(monkeypatch, model='seed-audio-1.5')
    client = application.app.test_client()
    task_id = task_db.create_task('audio', 'with sub', {
        'model': 'seed-audio-1.5', 'output_format': 'wav', 'sample_rate': 48000,
        'enable_subtitle': True, 'subtitle_format': 'srt',
    }, provider='cupsy', status='processing')
    out_dir = storage.task_output_dir('audio', task_id)
    wav_path = Path(out_dir) / 'audio.wav'
    wav_path.write_bytes(_wav_bytes(11))
    sub_path = Path(out_dir) / 'subtitle.srt'
    sub_content = '1\n00:00:00,000 --> 00:00:02,000\n秘密字幕内容\n'
    sub_path.write_text(sub_content, encoding='utf-8')
    storage.register_file(task_id, 'output_audio', str(wav_path), 'audio/wav')
    storage.register_file(task_id, 'output_subtitle', str(sub_path), 'application/x-subrip; charset=utf-8')
    task_db.complete_task(task_id, {
        'local_audio': f'/api/tasks/{task_id}/file/audio.wav',
        'local_subtitle': f'/api/tasks/{task_id}/subtitle',
        'subtitle_format': 'srt',
        'subtitle_filename': 'subtitle.srt',
    }, out_dir)
    reg = canvas_media_refs.register_task_outputs(task_id, strict=True)
    media_id = reg[0][2]

    # Before deletion -> 200
    assert client.get(f'/api/tasks/{task_id}/subtitle').status_code == 200
    assert client.get(f'/api/canvas/media/{media_id}/subtitle').status_code == 200

    # Delete audio from media library (task card stays)
    del_resp = client.post('/api/canvas/media/delete', json={'ids': [media_id]})
    assert del_resp.status_code == 200, del_resp.get_json()

    # All audio + subtitle endpoints must return 410 and never leak subtitle bytes
    for url in (
        f'/api/tasks/{task_id}/file/audio.wav',
        f'/api/canvas/media/{media_id}/subtitle',
        f'/api/tasks/{task_id}/subtitle',
        f'/api/tasks/{task_id}/subtitle?download=1',
        f'/api/tasks/{task_id}/file/subtitle.srt',
    ):
        resp = client.get(url)
        assert resp.status_code == 410, (url, resp.status_code, resp.get_data(as_text=True))
        assert '秘密字幕内容' not in resp.get_data(as_text=True)
