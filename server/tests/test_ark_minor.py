"""ARK-MINOR-20261223: untouched generated references, last-frame format and 2.0 fast limits."""
import base64
import io
import os

import pytest
from PIL import Image
from werkzeug.datastructures import FileStorage

import app as application
import cost_estimate
import media_library
import png_metadata
import storage
import tasks as task_db


def picture(fmt='JPEG', size=(480, 480), mode='RGB', orientation=None, color=(20, 90, 160)):
    buffer = io.BytesIO()
    image = Image.new(mode, size, color + ((128,) if mode == 'RGBA' else ()))
    options = {}
    if orientation:
        exif = Image.Exif()
        exif[0x0112] = orientation
        options['exif'] = exif
    image.save(buffer, format=fmt, **options)
    return buffer.getvalue()


def in_library(tmp_path, raw, origin, name='result.jpg'):
    path = tmp_path / name
    path.write_bytes(raw)
    media_library.import_file(path, name=name, origin=origin)
    return path


def both_routes(path, raw):
    upload = FileStorage(stream=io.BytesIO(raw), filename='a.jpg', content_type='image/jpeg')
    return application._reference_image_data_url(upload), application._reference_image_data_url_from_path(str(path))


@pytest.mark.parametrize(('fmt', 'mime'), [('JPEG', 'image/jpeg'), ('PNG', 'image/png')])
def test_generated_results_are_sent_byte_for_byte(tmp_path, fmt, mime):
    raw = picture(fmt)
    path = in_library(tmp_path, raw, 'generated', f'result.{fmt.lower()}')
    expected = f'data:{mime};base64,' + base64.b64encode(raw).decode()
    assert both_routes(path, raw) == (expected, expected)


def test_downloaded_png_is_restored_to_the_original_result(tmp_path):
    raw = picture('PNG')
    path = in_library(tmp_path, raw, 'generated', 'result.png')
    served = b''.join(storage.iter_png_with_text(str(path), png_metadata.build_text_entries('私有提示词', {'size': '1K'})))
    assert served != raw and storage.strip_png_text(served, ['ink_traces', 'parameters']) == raw
    upload = FileStorage(stream=io.BytesIO(served), filename='a.png', content_type='image/png')
    assert application._reference_image_data_url(upload) == 'data:image/png;base64,' + base64.b64encode(raw).decode()


@pytest.mark.parametrize(('raw', 'origin'), [
    (picture(color=(1, 2, 3)), 'upload'),
    (picture('PNG', mode='RGBA'), 'generated'),
    (picture(size=(600, 400), orientation=6), 'generated'),
])
def test_uploads_transparency_and_rotation_are_still_re_encoded(tmp_path, raw, origin):
    for data_url in both_routes(in_library(tmp_path, raw, origin), raw):
        assert data_url.startswith('data:image/png;base64,')
        with Image.open(io.BytesIO(base64.b64decode(data_url.split(',', 1)[1]))) as image:
            assert (image.format, image.mode) == ('PNG', 'RGB')
            assert not image.getexif()


def test_unmodified_references_still_obey_the_size_rules(tmp_path):
    raw = picture(size=(299, 480))
    path = in_library(tmp_path, raw, 'generated')
    with pytest.raises(ValueError, match='300 到 6000'):
        application._reference_image_data_url(FileStorage(stream=io.BytesIO(raw), filename='a.jpg'))
    with pytest.raises(application._ReferenceMediaError, match='300 到 6000'):
        application._reference_image_data_url_from_path(str(path))


def test_reference_snapshots_are_named_after_their_real_format(tmp_path):
    task_id = task_db.create_task('video', 'p', {}, provider='ark', status='pending')
    jpeg, png = (f'data:image/{kind};base64,' + base64.b64encode(picture(kind.upper())).decode() for kind in ('jpeg', 'png'))
    application._persist_ark_video_references(task_id, str(tmp_path), {
        'first_frame': jpeg, 'last_frame': png, 'ref_images': [png, jpeg]})
    assert [(os.path.basename(a['path']), a['mime_type']) for a in task_db.list_assets(task_id)] == [
        ('first_frame.jpg', 'image/jpeg'), ('last_frame.png', 'image/png'),
        ('reference_image_1.png', 'image/png'), ('reference_image_2.jpg', 'image/jpeg')]


class Download:
    def __init__(self, payload=None, content=b''):
        self.status_code, self.payload, self.content, self.headers, self.text = 200, payload, content, {}, 'x'

    def json(self):
        return self.payload

    def iter_content(self, chunk_size=None):
        yield self.content

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


@pytest.mark.parametrize(('fmt', 'filename', 'mime'), [
    ('JPEG', 'last_frame.jpg', 'image/jpeg'), ('PNG', 'last_frame.png', 'image/png')])
def test_last_frame_is_saved_with_its_real_format(monkeypatch, fmt, filename, mime):
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {'api_key': 'test-key', 'endpoint': 'https://provider.invalid'})
    task_id = task_db.create_task('video', 'p', {}, provider='ark', external_task_id=f'cgt-{fmt}', status='processing')
    output_dir = storage.task_output_dir('video', task_id)
    task_db.update_task(task_id, output_dir=output_dir)
    raw = picture(fmt)
    payload = {'status': 'succeeded', 'content': {'video_url': 'https://media.invalid/v.mp4', 'last_frame_url': 'https://media.invalid/f'}}

    def get(url, **_kwargs):
        return Download(payload) if '/tasks/' in url else Download(content=b'video' if url.endswith('.mp4') else raw)

    monkeypatch.setattr(application.HTTP, 'get', get)
    assert application.poll_video_task_once(task_id)['state'] == 'succeeded'
    task = task_db.get_task(task_id)
    assert task['result']['local_last_frame'] == f'/api/tasks/{task_id}/file/{filename}'
    asset = next(a for a in task_db.list_assets(task_id) if a['kind'] == 'output_image')
    assert (os.path.basename(asset['path']), asset['mime_type']) == (filename, mime)
    assert not [name for name in os.listdir(output_dir) if name.endswith('.download')]
    response = application.app.test_client().get(task['result']['local_last_frame'])
    served = response.data if fmt == 'JPEG' else storage.strip_png_text(response.data, ['ink_traces', 'parameters'])
    assert (served, response.mimetype) == (raw, mime)


def test_fast_mode_rejects_1080p_before_any_provider_call(monkeypatch):
    spec = application.VIDEO_MODEL_SPECS[application.SEEDANCE_20]

    def check(resolution, fast):
        return application._validate_video_settings(application.SEEDANCE_20, spec, '16:9', 5, resolution, 'mp4', 'reference', fast, {})

    assert check('1080p', True) == 'Seedance 2.0 快速模式仅支持 480p 或 720p'
    assert [check(*case) for case in (('480p', True), ('720p', True), ('1080p', False))] == [None] * 3
    assert cost_estimate.estimate_video_cost('seedance-2.0', 'ark', '1080p', '16:9', 5, True, [])['reason'] == 'no_price_data'

    def forbidden(*_args, **_kwargs):
        raise AssertionError('no provider call expected')

    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'k', 'endpoint': 'https://provider.invalid', 'model': 'ep-a', 'fast_model': 'ep-b'})
    monkeypatch.setattr(application.HTTP, 'post', forbidden)
    before = task_db.get_db().execute('SELECT COUNT(*) FROM tasks').fetchone()[0]
    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark', 'model': 'seedance-2.0', 'prompt': 'p', 'ratio': '16:9', 'duration': 5,
        'resolution': '1080p', 'fast': True, 'video_mode': 'reference'})
    assert response.status_code == 400
    assert '快速模式仅支持' in response.get_json()['error']
    assert task_db.get_db().execute('SELECT COUNT(*) FROM tasks').fetchone()[0] == before
