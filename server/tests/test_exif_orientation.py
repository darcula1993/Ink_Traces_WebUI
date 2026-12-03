"""Regression tests for EXIF Orientation handling across upload, thumbnail, and generation paths."""
import base64
import io
import os
from pathlib import Path

import pytest
from PIL import Image
from werkzeug.datastructures import FileStorage

import app as application
import characters
import media_library
import storage
import tasks as task_db


def make_marked_image_bytes(width=480, height=320, *, orientation=6, fmt='JPEG'):
    """Create a WxH image with a bright red band along the LEFT edge (x < width // 6)
    and pure blue elsewhere, tagged with EXIF Orientation.

    With orientation=6 (rotate 90 CW for display), the displayed image is HxW and the red band
    moves to the TOP edge.
    With orientation=8 (rotate 90 CCW for display), the displayed image is HxW and the red band
    moves to the BOTTOM edge.
    """
    img = Image.new('RGB', (width, height), (0, 0, 255))
    band_w = max(8, width // 6)
    red_strip = Image.new('RGB', (band_w, height), (255, 0, 0))
    img.paste(red_strip, (0, 0))
    buf = io.BytesIO()
    save_kwargs = {'format': fmt}
    if fmt == 'JPEG':
        save_kwargs['quality'] = 95
    if orientation is not None:
        exif = Image.Exif()
        exif[274] = orientation
        save_kwargs['exif'] = exif.tobytes()
    img.save(buf, **save_kwargs)
    return buf.getvalue()


def assert_red_on_top(img):
    """Assert the marker red band sits along the top edge (not left/bottom)."""
    w, h = img.size
    top = img.getpixel((w // 2, 2))
    bottom = img.getpixel((w // 2, h - 3))
    assert top[0] > 200 and top[2] < 60, f'expected red on top edge, got {top}'
    assert bottom[2] > 200 and bottom[0] < 60, f'expected blue on bottom edge, got {bottom}'


def assert_red_on_bottom(img):
    w, h = img.size
    top = img.getpixel((w // 2, 2))
    bottom = img.getpixel((w // 2, h - 3))
    assert bottom[0] > 200 and bottom[2] < 60, f'expected red on bottom edge, got {bottom}'
    assert top[2] > 200 and top[0] < 60, f'expected blue on top edge, got {top}'


def test_inspect_image_respects_exif_orientation():
    raw_cw = make_marked_image_bytes(480, 320, orientation=6)
    raw_ccw = make_marked_image_bytes(480, 320, orientation=8)
    raw_180 = make_marked_image_bytes(480, 320, orientation=3)
    raw_normal = make_marked_image_bytes(480, 320, orientation=1)

    for raw, expected in [
        (raw_cw, (320, 480)),
        (raw_ccw, (320, 480)),
        (raw_180, (480, 320)),
        (raw_normal, (480, 320)),
    ]:
        meta = storage.inspect_image(io.BytesIO(raw))
        assert (meta['width'], meta['height']) == expected
        assert meta['pixels'] == 480 * 320


@pytest.mark.parametrize('orientation,checker', [(6, assert_red_on_top), (8, assert_red_on_bottom)])
def test_save_uploaded_and_normalized_image_bake_exif_orientation(tmp_path, orientation, checker):
    raw = make_marked_image_bytes(480, 320, orientation=orientation)
    upload = FileStorage(stream=io.BytesIO(raw), filename='phone.jpg', content_type='image/jpeg')
    out = tmp_path / 'out.png'
    storage.save_uploaded_image(upload, str(out))
    with Image.open(out) as saved:
        assert saved.format == 'PNG'
        assert saved.size == (320, 480)
        assert saved.getexif().get(274) is None
        checker(saved)


def test_clone_workspace_image_transposes_exif_png_and_hardlinks_plain_png(tmp_path):
    plain_path = tmp_path / 'plain.png'
    plain_path.write_bytes(make_marked_image_bytes(400, 300, orientation=None, fmt='PNG'))
    plain_copy = tmp_path / 'plain_copy.png'
    storage.clone_workspace_image(str(plain_path), str(plain_copy))
    assert os.stat(plain_path).st_ino == os.stat(plain_copy).st_ino

    exif_png = tmp_path / 'exif.png'
    exif_png.write_bytes(make_marked_image_bytes(480, 320, orientation=6, fmt='PNG'))
    exif_copy = tmp_path / 'exif_copy.png'
    storage.clone_workspace_image(str(exif_png), str(exif_copy))
    assert os.stat(exif_png).st_ino != os.stat(exif_copy).st_ino
    with Image.open(exif_copy) as saved:
        assert saved.size == (320, 480)
        assert_red_on_top(saved)


def test_create_image_thumbnail_applies_exif_orientation(tmp_path):
    src = tmp_path / 'portrait.jpg'
    src.write_bytes(make_marked_image_bytes(640, 320, orientation=6))
    thumb = tmp_path / 'portrait.thumb.webp'
    storage.create_image_thumbnail(str(src), str(thumb), max_size=320)
    with Image.open(thumb) as saved:
        assert saved.format == 'WEBP'
        assert saved.size == (160, 320)
        assert_red_on_top(saved)


def test_cached_image_thumbnail_rebuilds_stale_rotated_cache(tmp_path):
    src = tmp_path / 'cached_portrait.jpg'
    src.write_bytes(make_marked_image_bytes(640, 320, orientation=6))
    stale_thumb = Path(str(src) + '.thumb.webp')
    # Simulate a pre-fix rotated landscape thumbnail newer than source
    Image.new('RGB', (320, 160), (0, 255, 0)).save(stale_thumb, format='WEBP')
    out = storage.cached_image_thumbnail(str(src))
    assert out == str(stale_thumb)
    with Image.open(stale_thumb) as refreshed:
        assert refreshed.size == (160, 320)
        assert_red_on_top(refreshed)


def test_workspace_img_tabs_upload_normalizes_upright_png_and_thumbnail():
    client = application.app.test_client()
    raw = make_marked_image_bytes(480, 320, orientation=6)
    resp = client.post(
        '/api/workspace/assets/img_tabs',
        data={'file': (io.BytesIO(raw), 'large_phone_photo.jpg')},
    )
    assert resp.status_code == 201, resp.json
    asset = resp.json['asset']
    assert (asset['width'], asset['height']) == (320, 480)

    png_resp = client.get(asset['url'])
    assert png_resp.status_code == 200
    with Image.open(io.BytesIO(png_resp.data)) as img:
        assert img.format == 'PNG'
        assert img.size == (320, 480)
        assert_red_on_top(img)

    thumb_resp = client.get(asset['thumbnail_url'])
    assert thumb_resp.status_code == 200
    with Image.open(io.BytesIO(thumb_resp.data)) as thumb:
        assert thumb.width < thumb.height
        assert_red_on_top(thumb)

    # Global media library still archives original bytes while metadata/thumbnail report upright size
    items = media_library.list_media()['items']
    assert len(items) == 1
    media_id = items[0]['id']
    assert client.get(f'/api/canvas/media/{media_id}').data == raw
    meta_resp = client.get(f'/api/canvas/media/{media_id}/metadata')
    assert meta_resp.status_code == 200
    assert (meta_resp.json['metadata']['width'], meta_resp.json['metadata']['height']) == (320, 480)


def test_workspace_vid_tabs_upload_keeps_raw_bytes_with_upright_metadata_and_thumbnail():
    client = application.app.test_client()
    raw = make_marked_image_bytes(640, 320, orientation=6)
    resp = client.post(
        '/api/workspace/assets/vid_tabs',
        data={'file': (io.BytesIO(raw), 'video_ref.jpg')},
    )
    assert resp.status_code == 201, resp.json
    asset = resp.json['asset']
    assert (asset['width'], asset['height']) == (320, 640)
    assert client.get(asset['url']).data == raw

    thumb_resp = client.get(asset['thumbnail_url'])
    assert thumb_resp.status_code == 200
    with Image.open(io.BytesIO(thumb_resp.data)) as thumb:
        assert thumb.size == (160, 320)
        assert_red_on_top(thumb)


def test_ark_video_reference_data_url_applies_exif_orientation(tmp_path):
    raw = make_marked_image_bytes(600, 400, orientation=6)
    upload = FileStorage(stream=io.BytesIO(raw), filename='keyframe.jpg', content_type='image/jpeg')
    data_url_upload = application._reference_image_data_url(upload)
    decoded_upload = base64.b64decode(data_url_upload.split(',', 1)[1])
    with Image.open(io.BytesIO(decoded_upload)) as img:
        assert img.size == (400, 600)
        assert_red_on_top(img)

    path = tmp_path / 'lib_ref.jpg'
    path.write_bytes(raw)
    data_url_path = application._reference_image_data_url_from_path(str(path))
    decoded_path = base64.b64decode(data_url_path.split(',', 1)[1])
    with Image.open(io.BytesIO(decoded_path)) as img:
        assert img.size == (400, 600)
        assert_red_on_top(img)


def test_generate_image_task_input_from_library_and_upload_is_upright(monkeypatch):
    monkeypatch.setitem(
        application.API_PROVIDERS,
        'ark',
        {**application.API_PROVIDERS.get('ark', {}), 'api_key': 'synthetic-key', 'endpoint': 'https://mock.invalid'},
    )
    client = application.app.test_client()
    raw = make_marked_image_bytes(480, 320, orientation=6)

    # 1) Direct multipart upload to /api/generate
    r1 = client.post(
        '/api/generate',
        data={
            'prompt': 'portrait test',
            'provider': 'ark',
            'aspect_ratio': '3:4',
            'resolution': '1K',
            'images': (io.BytesIO(raw), 'direct.jpg'),
        },
        content_type='multipart/form-data',
    )
    assert r1.status_code == 202, r1.json
    assets1 = [a for a in task_db.list_assets(r1.json['task_id']) if a['kind'] == 'input_image']
    assert len(assets1) == 1
    with Image.open(assets1[0]['path']) as saved:
        assert saved.size == (320, 480)
        assert_red_on_top(saved)

    # 2) Library media reference URL (/api/canvas/media/<id>) to /api/generate
    item, _dedup = media_library.save_upload(io.BytesIO(raw), 'canvas_photo.jpg')
    r2 = client.post(
        '/api/generate',
        json={
            'prompt': 'portrait from library',
            'provider': 'ark',
            'aspect_ratio': '3:4',
            'resolution': '1K',
            'image_urls': [item['url']],
        },
    )
    assert r2.status_code == 202, r2.json
    assets2 = [a for a in task_db.list_assets(r2.json['task_id']) if a['kind'] == 'input_image']
    assert len(assets2) == 1
    with Image.open(assets2[0]['path']) as saved:
        assert saved.size == (320, 480)
        assert_red_on_top(saved)


def test_cupsy_asset_bakes_exif_orientation_without_modifying_library_original(monkeypatch, tmp_path):
    monkeypatch.setattr(
        application,
        'CUPSY_VIDEO_CONFIG',
        {'api_key': 'synthetic', 'source_base_url': 'https://mock.invalid', 'endpoint': 'https://mock.invalid'},
    )
    raw = make_marked_image_bytes(480, 320, orientation=6)

    # From direct upload
    upload = FileStorage(stream=io.BytesIO(raw), filename='cupsy_phone.jpg', content_type='image/jpeg')
    asset_up = application.create_cupsy_asset_from_upload(upload, 'image')
    with Image.open(asset_up['local_path']) as staged:
        assert staged.format == 'JPEG'
        assert staged.size == (320, 480)
        assert staged.getexif().get(274) is None
        assert_red_on_top(staged)

    # From library path (original untouched)
    src = tmp_path / 'library_original.jpg'
    src.write_bytes(raw)
    asset_path = application.create_cupsy_asset_from_path(str(src), 'image', 'library_original.jpg')
    assert src.read_bytes() == raw
    assert asset_path['mime_type'] == 'image/jpeg'
    with Image.open(asset_path['local_path']) as staged:
        assert staged.format == 'JPEG'
        assert staged.size == (320, 480)
        assert staged.getexif().get(274) is None
        assert_red_on_top(staged)

    # Plain PNG without EXIF rotation keeps zero-copy hardlink
    plain = tmp_path / 'plain.png'
    plain.write_bytes(make_marked_image_bytes(300, 300, orientation=None, fmt='PNG'))
    plain_asset = application.create_cupsy_asset_from_path(str(plain), 'image', 'plain.png')
    assert os.stat(plain).st_ino == os.stat(plain_asset['local_path']).st_ino


def test_layer_source_and_character_card_respect_exif_orientation(tmp_path):
    raw = make_marked_image_bytes(640, 512, orientation=6)

    # Layer source snapshot
    src = tmp_path / 'layer_input.jpg'
    src.write_bytes(raw)
    snap = tmp_path / 'layer_snap.png'
    application._snapshot_layer_source(str(src), str(snap))
    with Image.open(snap) as saved:
        assert saved.format == 'PNG'
        assert saved.size == (512, 640)
        assert_red_on_top(saved)

    # Character card _media_facts
    item, _ = media_library.save_upload(io.BytesIO(raw), 'char_portrait.jpg')
    row = media_library.get_media(item['id'])
    width, height, duration = characters._media_facts(row, 'image')
    assert (width, height, duration) == (512, 640, None)


def test_cupsy_upload_under_profile_scope_preserves_actual_format_after_exif_bake(monkeypatch):
    import profile_runtime
    import provider_profiles

    monkeypatch.setattr(
        application,
        'CUPSY_VIDEO_CONFIG',
        {'api_key': 'synthetic', 'source_base_url': 'https://mock.invalid', 'endpoint': 'https://mock.invalid'},
    )
    saved_profile = provider_profiles.save_profile({
        'name': 'Cupsy Video Profile',
        'kind': 'video',
        'adapter': 'cupsy',
        'enabled': True,
        'api_key': 'fake-profile',
        'settings': {'endpoint': 'https://mock.invalid', 'model': 'seedance-2.5', 'source_base_url': 'https://mock.invalid'},
        'is_default': True,
    })
    profile = provider_profiles.load_profile(saved_profile['id'], saved_profile['revision'])
    raw_jpg = make_marked_image_bytes(480, 320, orientation=6, fmt='JPEG')
    raw_tiff = make_marked_image_bytes(480, 320, orientation=6, fmt='TIFF')

    with profile_runtime.profile_scope(profile):
        cases = [
            ('avatar.png', 'image/jpeg', raw_jpg, 'image/jpeg', '.jpg', 'JPEG'),
            ('phone_photo', 'image/jpeg', raw_jpg, 'image/jpeg', '.jpg', 'JPEG'),
            ('scan.tiff', 'image/tiff', raw_tiff, 'image/png', '.png', 'PNG'),
        ]
        for filename, content_type, payload, expected_mime, expected_ext, expected_fmt in cases:
            upload = FileStorage(stream=io.BytesIO(payload), filename=filename, content_type=content_type)
            asset = application.create_cupsy_asset_from_upload(upload, 'image')
            assert asset['mime_type'] == expected_mime
            assert asset['local_path'].endswith(expected_ext)
            with Image.open(asset['local_path']) as staged:
                assert staged.format == expected_fmt
                assert staged.size == (320, 480)
                assert staged.getexif().get(274) is None
                assert_red_on_top(staged)


def test_save_exif_oriented_image_drops_non_rgb_icc_profile(tmp_path):
    cmyk = Image.new('CMYK', (64, 32), (0, 255, 255, 0))
    exif = Image.Exif()
    exif[274] = 6
    src = tmp_path / 'cmyk_exif.jpg'
    fake_cmyk_icc = b'\x00' * 16 + b'CMYK' + b'\x00' * 108
    cmyk.save(src, format='JPEG', quality=95, exif=exif.tobytes(), icc_profile=fake_cmyk_icc)

    out = tmp_path / 'out.jpg'
    mime_type, ext = storage.save_exif_oriented_image(str(src), str(out))
    assert (mime_type, ext) == ('image/jpeg', '.jpg')
    with Image.open(out) as saved:
        assert saved.mode == 'RGB'
        assert saved.size == (32, 64)
        assert 'icc_profile' not in saved.info

