"""VIDEO-REF-CHAPTERS-20261223: reference videos reach providers without misleading extra tracks."""
import io
import json
import os
import subprocess

import pytest

import app as application
import media_library
import provider_profiles
import tasks
import video_tracks
from test_canvas_group_submit import env, generation  # noqa: F401 (env is a fixture)
from test_tool_library_direct_refs import _FakeResponse, _configure_ark_video, _configure_cupsy

MIME = {'.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm'}


def ffmpeg(*args):
    subprocess.run(['ffmpeg', '-v', 'error', '-y', *map(str, args)], check=True)


def info(path):
    out = subprocess.run(['ffprobe', '-v', 'error', '-show_chapters', '-show_entries', 'stream=codec_type,duration', '-of', 'json', str(path)],
                         check=True, capture_output=True).stdout
    data = json.loads(out)
    return [item['codec_type'] for item in data['streams']], len(data['chapters'])


def packets(path):
    return subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-f', 'streamhash', '-'],
                          check=True, capture_output=True).stdout


@pytest.fixture(scope='module')
def clips(tmp_path_factory):
    root = tmp_path_factory.mktemp('tracks')
    chapters = root / 'chapters.txt'
    chapters.write_text(';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=1500\ntitle=a\n'
                        '[CHAPTER]\nTIMEBASE=1/1000\nSTART=1500\nEND=4000\ntitle=b\n')
    source = ['-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=24:d=4', '-f', 'lavfi', '-i', 'sine=d=4']
    x264 = ['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac']
    made = {'plain': root / 'plain.mp4', 'film': root / 'film.mp4', 'cut': root / 'cut.mp4',
            'mov': root / 'film.mov', 'webm': root / 'film.webm', 'subtitle': root / 'subtitle.webm', 'timecode': root / 'timecode.mov'}
    ffmpeg(*source, *x264, made['plain'])
    ffmpeg('-i', made['plain'], '-i', chapters, '-map', '0', '-map_chapters', '1', '-c', 'copy', made['film'])
    ffmpeg('-i', made['plain'], '-i', chapters, '-map', '0', '-map_chapters', '1', '-c', 'copy', made['mov'])
    ffmpeg('-ss', 1, '-to', 2.5, '-i', made['film'], *x264, made['cut'])
    ffmpeg('-i', made['plain'], '-i', chapters, '-map', '0:v', '-map_chapters', '1', '-c:v', 'libvpx', '-deadline', 'realtime', made['webm'])
    subtitles = root / 'long.srt'
    subtitles.write_text('1\n00:00:00,000 --> 00:00:40,000\nx\n')
    ffmpeg('-i', made['plain'], '-i', subtitles, '-map', '0:v', '-map', '1', '-c:v', 'libvpx', '-deadline', 'realtime', '-c:s', 'webvtt', made['subtitle'])
    ffmpeg('-i', made['plain'], '-map', '0', '-c', 'copy', '-timecode', '00:00:00:00', made['timecode'])
    return made


@pytest.mark.parametrize('name', ['film', 'cut', 'mov', 'webm', 'subtitle'])
def test_chapters_are_removed_without_touching_picture_or_sound(clips, tmp_path, name):
    source, target = clips[name], tmp_path / 'out.tmp'
    before = source.read_bytes()
    assert info(source)[1] > 0 or 'subtitle' in info(source)[0]
    assert video_tracks.write_clean_copy(str(source), str(target), source.suffix)
    kinds, chapters = info(target)
    assert chapters == 0 and set(kinds) <= {'video', 'audio'}
    assert packets(source) == packets(target)
    assert source.read_bytes() == before
    again = tmp_path / 'again.tmp'
    assert video_tracks.write_clean_copy(str(source), str(again), source.suffix)
    assert again.read_bytes() == target.read_bytes()  # stable content keeps provider de-duplication


def test_ordinary_and_unreadable_files_are_left_alone(clips, tmp_path, monkeypatch):
    broken = tmp_path / 'broken.mp4'
    broken.write_bytes(b'not a video')
    target = tmp_path / 'out.tmp'
    assert info(clips['timecode'])[0].count('data') == 1  # a camera track as long as the picture
    for path in (clips['plain'], clips['timecode'], broken, tmp_path / 'missing.mp4'):
        assert not video_tracks.write_clean_copy(str(path), str(target))
    avi = tmp_path / 'film.avi'
    avi.write_bytes(clips['film'].read_bytes())
    assert not video_tracks.write_clean_copy(str(avi), str(target))

    real = subprocess.run

    def failing(cmd, **kwargs):
        if cmd[0] == 'ffmpeg':
            target.write_bytes(b'partial')
            raise subprocess.TimeoutExpired(cmd, 60)
        return real(cmd, **kwargs)
    monkeypatch.setattr(video_tracks.subprocess, 'run', failing)
    assert not video_tracks.write_clean_copy(str(clips['film']), str(target))
    assert not target.exists()


def generate(provider, clip, route):
    fields = {'provider': provider, 'model': 'seedance-2.5' if provider == 'cupsy' else 'seedance-2.0', 'video_mode': 'reference',
              'prompt': 'p', 'ratio': 'adaptive', 'duration': 5, 'resolution': '720p'}
    client = application.app.test_client()
    raw = clip.read_bytes()
    if route == 'library':
        item, _ = media_library.save_upload(io.BytesIO(raw), clip.name)
        response = client.post('/api/video/generate', json={**fields, 'ref_video_urls': [item['url']]})
        stored = media_library.media_path(media_library.get_media(item['id']))
        assert stored.read_bytes() == raw  # the library keeps the user's original
    elif route == 'staged_url':
        uploaded = client.post('/api/upload_video', data={'file': (io.BytesIO(raw), clip.name, MIME[clip.suffix])}).get_json()
        response = client.post('/api/video/generate', json={**fields, 'ref_video_urls': [uploaded['url']]})
    else:
        response = client.post('/api/video/generate', content_type='multipart/form-data',
                               data={**fields, 'ref_videos': (io.BytesIO(raw), clip.name, MIME[clip.suffix])})
    assert response.status_code in (200, 202), response.get_json()
    return response.get_json()['db_task_id']


@pytest.mark.parametrize('name', ['cut', 'mov', 'plain'])
@pytest.mark.parametrize('route', ['library', 'upload', 'staged_url'])
@pytest.mark.parametrize('provider', ['ark', 'cupsy'])
def test_every_route_sends_a_clean_video(monkeypatch, clips, provider, route, name):
    sent = []
    _configure_ark_video(monkeypatch)  # also the public address for /api/upload_video
    if provider == 'ark':
        monkeypatch.setattr(application.HTTP, 'post', lambda url, **kw: (sent.append(kw['json']), _FakeResponse(payload={'id': f'x-{route}-{name}'}))[1])
    else:
        _configure_cupsy(monkeypatch)
    task_id = generate(provider, clips[name], route)
    if provider == 'ark':
        url = next(item['video_url']['url'] for item in sent[-1]['content'] if item.get('role') == 'reference_video')
        path = os.path.join(application.UPLOAD_VIDEO_DIR, url.rsplit('/', 1)[-1])
        mime = MIME[clips[name].suffix]
    else:
        asset, = tasks.list_task_provider_assets(task_id)
        path, mime = asset['local_path'], asset['mime_type']
        assert asset['size_bytes'] == os.path.getsize(path)
        leftovers = [item for item in os.listdir(os.path.dirname(path)) if item.endswith('.tmp')]
        assert not leftovers
    assert os.path.splitext(path)[1] == clips[name].suffix and mime == MIME[clips[name].suffix]
    assert info(path) == (['video', 'audio'], 0)
    assert packets(path) == packets(clips[name])
    if name == 'plain':
        with open(path, 'rb') as handle:
            assert handle.read() == clips[name].read_bytes()


def test_renamed_library_video_without_extension_is_still_cleaned(monkeypatch, clips):
    _configure_ark_video(monkeypatch)
    _configure_cupsy(monkeypatch)
    raw = clips['cut'].read_bytes() + b'\0\0\0\x08free'  # distinct content, so this item is not a duplicate
    item, _ = media_library.save_upload(io.BytesIO(raw), 'opening.mp4')
    client = application.app.test_client()
    assert client.patch(f"/api/canvas/media/{item['id']}", json={'name': '开场'}).status_code == 200
    response = client.post('/api/video/generate', json={
        'provider': 'cupsy', 'model': 'seedance-2.5', 'video_mode': 'reference', 'prompt': 'p', 'ratio': 'adaptive',
        'duration': 5, 'resolution': '720p', 'ref_video_urls': [item['url']]})
    assert response.status_code == 202, response.get_json()
    asset, = tasks.list_task_provider_assets(response.get_json()['db_task_id'])
    assert asset['original_name'] == '开场' and info(asset['local_path']) == (['video', 'audio'], 0)


def test_canvas_node_with_its_own_interface_sends_a_clean_video(monkeypatch, clips):
    """The path of the refused tasks: a canvas node, a saved Cupsy interface, a reference by library id."""
    _configure_ark_video(monkeypatch)
    _configure_cupsy(monkeypatch)
    profile = provider_profiles.save_profile({
        'name': 'Cupsy', 'kind': 'video', 'adapter': 'cupsy', 'enabled': True, 'is_default': False,
        'settings': {'endpoint': 'https://cupsy.invalid', 'model': 'seedance-2.5'}, 'api_key': 'test-key-video'})
    item, _ = media_library.save_upload(io.BytesIO(clips['cut'].read_bytes()), 'cut.mp4')

    def submit():
        response = application.app.test_client().post('/api/video/generate', content_type='multipart/form-data', data={
            'provider': 'cupsy', 'profile_id': profile['id'], 'model': 'seedance-2.5', 'video_mode': 'reference', 'prompt': 'p',
            'ratio': 'adaptive', 'duration': '-1', 'resolution': '480p', 'omni_reference_task_type': 'edit',
            'reference_media': json.dumps([{'field': 'ref_videos', 'id': item['id'], 'filename': 'cut.mp4'}])})
        assert response.status_code == 202, response.get_json()
        asset, = tasks.list_task_provider_assets(response.get_json()['db_task_id'])
        return asset
    asset = submit()
    assert asset['provider'].startswith('cupsy:profile:' + profile['id'])
    assert info(asset['local_path']) == (['video', 'audio'], 0)
    assert packets(asset['local_path']) == packets(clips['cut'])
    assert submit()['id'] == asset['id']


@pytest.mark.parametrize('provider', ['ark', 'cupsy'])
def test_canvas_group_run_sends_a_clean_video(env, monkeypatch, clips, provider):
    sent = []
    _configure_ark_video(monkeypatch)
    _configure_cupsy(monkeypatch)
    monkeypatch.setattr(application.HTTP, 'post', lambda url, **kw: (sent.append(kw['json']), _FakeResponse(payload={'id': 'group-1'}))[1])
    source = env.asset(clips['cut'].read_bytes(), 'cut.mp4')
    model = 'seedance-2.5' if provider == 'cupsy' else 'seedance-2.0'
    env.save([{'id': 'src', 'type': 'asset', 'title': 'src', 'x': 0, 'y': 0, 'asset': source, 'candidates': [source],
               'selectedCandidateId': source['id']},
              generation('v', 'video', '参考 @视频1', provider=provider, model=model, duration=5, video_mode='reference')],
             [('src', 'v')], ['v'])
    task_id = env.entry(env.start(), 'v')['task_id']
    if provider == 'cupsy':
        path = tasks.list_task_provider_assets(task_id)[0]['local_path']
    else:
        url = next(item['video_url']['url'] for item in sent[-1]['content'] if item.get('role') == 'reference_video')
        path = os.path.join(application.UPLOAD_VIDEO_DIR, url.rsplit('/', 1)[-1])
    assert info(path) == (['video', 'audio'], 0)
    assert packets(path) == packets(clips['cut'])
