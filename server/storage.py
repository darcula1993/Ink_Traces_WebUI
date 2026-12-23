"""Filesystem storage helpers for task inputs, outputs, and maintenance."""

import base64
import ctypes
import gc
import hashlib
import io
import mimetypes
import os
import re
import shutil
import struct
import time
import threading
import uuid
import zlib
from datetime import datetime, timedelta, timezone

from PIL import Image, ImageOps

import tasks as task_db


PROJECT_ROOT = os.environ.get(
    'NANOBANANA_DATA_ROOT',
    os.path.dirname(os.path.dirname(__file__)),
)
OUTPUT_DIR = os.path.join(PROJECT_ROOT, 'output')
UPLOAD_VIDEO_DIR = os.path.join(PROJECT_ROOT, 'upload_video')
WORKSPACE_ASSET_DIR = os.path.join(PROJECT_ROOT, 'workspace_assets')
DATA_URL_PATTERN = re.compile(r'^data:([^;,]+)?;base64,(.+)$', re.DOTALL)
PNG_SIGNATURE = b'\x89PNG\r\n\x1a\n'
REFERENCE_ASSET_PATTERN = re.compile(r'^ref_(\d+)(?:\D|$)', re.IGNORECASE)
_THUMBNAIL_LOCKS = [threading.Lock() for _ in range(16)]

try:
    _MALLOC_TRIM = ctypes.CDLL(None).malloc_trim
    _MALLOC_TRIM.argtypes = [ctypes.c_size_t]
    _MALLOC_TRIM.restype = ctypes.c_int
except (AttributeError, OSError):
    _MALLOC_TRIM = None


def release_process_memory():
    gc.collect()
    if _MALLOC_TRIM is not None:
        _MALLOC_TRIM(0)


def iter_png_with_text(path, text_entries, chunk_size=1024 * 1024):
    """Yield a PNG with selected iTXt chunks replaced, preserving image bytes."""
    with open(path, 'rb') as handle:
        yield from _iter_png_with_text(handle, text_entries, {str(keyword) for keyword in text_entries}, chunk_size)


def strip_png_text(raw, keywords):
    """Undo iter_png_with_text: the same PNG without the text chunks named in keywords."""
    return b''.join(_iter_png_with_text(io.BytesIO(raw), {}, set(keywords), 1024 * 1024))


def _iter_png_with_text(handle, text_entries, replacements, chunk_size):
    signature = handle.read(len(PNG_SIGNATURE))
    if signature != PNG_SIGNATURE:
        yield signature
        for chunk in iter(lambda: handle.read(chunk_size), b''):
            yield chunk
        return

    yield signature
    while True:
        length_bytes = handle.read(4)
        if not length_bytes:
            return
        if len(length_bytes) != 4:
            yield length_bytes
            return
        length = struct.unpack('>I', length_bytes)[0]
        chunk_type = handle.read(4)
        if len(chunk_type) != 4:
            yield length_bytes + chunk_type
            return
        if chunk_type in (b'tEXt', b'zTXt', b'iTXt', b'IEND'):
            data = handle.read(length)
            checksum = handle.read(4)
            if len(data) != length or len(checksum) != 4:
                yield length_bytes + chunk_type + data + checksum
                return
            keyword = _png_text_keyword(chunk_type, data)
            if keyword in replacements:
                continue
            if chunk_type == b'IEND':
                for name, value in text_entries.items():
                    yield _png_itxt_chunk(name, value)
            yield length_bytes + chunk_type + data + checksum
            continue

        yield length_bytes + chunk_type
        remaining = length + 4
        while remaining:
            chunk = handle.read(min(chunk_size, remaining))
            if not chunk:
                return
            yield chunk
            remaining -= len(chunk)


def _png_text_keyword(chunk_type, data):
    if chunk_type not in (b'tEXt', b'zTXt', b'iTXt') or b'\x00' not in data:
        return None
    return data.split(b'\x00', 1)[0].decode('latin-1', errors='ignore')


def _png_itxt_chunk(keyword, value):
    encoded_keyword = str(keyword).encode('latin-1')[:79]
    encoded_value = str(value).encode('utf-8')
    data = encoded_keyword + b'\x00\x00\x00\x00\x00' + encoded_value
    chunk_type = b'iTXt'
    checksum = zlib.crc32(chunk_type + data) & 0xffffffff
    return struct.pack('>I', len(data)) + chunk_type + data + struct.pack('>I', checksum)


def ensure_storage_dirs():
    os.makedirs(os.path.join(OUTPUT_DIR, 'image'), exist_ok=True)
    os.makedirs(os.path.join(OUTPUT_DIR, 'video'), exist_ok=True)
    os.makedirs(os.path.join(OUTPUT_DIR, 'audio'), exist_ok=True)
    os.makedirs(UPLOAD_VIDEO_DIR, exist_ok=True)
    os.makedirs(WORKSPACE_ASSET_DIR, exist_ok=True)


def task_output_dir(task_type, task_id):
    path = os.path.join(OUTPUT_DIR, task_type, str(task_id))
    os.makedirs(path, exist_ok=True)
    return path


def atomic_write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temp_path = f'{path}.{uuid.uuid4().hex}.tmp'
    try:
        with open(temp_path, 'wb') as handle:
            handle.write(data)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


_EXIF_TRANSFORM_ORIENTATIONS = frozenset({2, 3, 4, 5, 6, 7, 8})
_EXIF_SWAP_ORIENTATIONS = frozenset({5, 6, 7, 8})


def exif_orientation(image):
    """Return EXIF Orientation tag (274) as int, or None when absent/unreadable."""
    try:
        value = image.getexif().get(274)
        return int(value) if value is not None else None
    except Exception:
        return None


def oriented_size(image):
    """Return display (width, height) accounting for EXIF Orientation."""
    width, height = int(image.width), int(image.height)
    if exif_orientation(image) in _EXIF_SWAP_ORIENTATIONS:
        return height, width
    return width, height


def needs_exif_transpose(path):
    """Return whether an image file carries a non-identity EXIF Orientation (2..8)."""
    try:
        with Image.open(path) as image:
            return exif_orientation(image) in _EXIF_TRANSFORM_ORIENTATIONS
    except Exception:
        return False


def apply_exif_orientation(image):
    """Apply EXIF Orientation (2..8) so encoded/saved pixels stand upright."""
    if exif_orientation(image) not in _EXIF_TRANSFORM_ORIENTATIONS:
        return image
    try:
        return ImageOps.exif_transpose(image)
    except Exception:
        return image


def image_has_alpha(image):
    """Return whether the source image carries an alpha/transparency channel."""
    return 'A' in image.getbands() or 'transparency' in image.info


def inspect_image(source):
    """Return provider-relevant image metadata without changing the source."""
    with Image.open(source) as image:
        image.load()
        width, height = oriented_size(image)
        return {
            'format': str(image.format or '').lower(),
            'width': width,
            'height': height,
            'pixels': int(width * height),
            'has_alpha': bool(image_has_alpha(image)),
        }


def inspect_uploaded_image(file_storage):
    file_storage.stream.seek(0)
    try:
        return inspect_image(file_storage.stream)
    finally:
        file_storage.stream.seek(0)


def save_normalized_image(image, path, output_format='PNG'):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temp_path = f'{path}.{uuid.uuid4().hex}.tmp'
    normalized_format = str(output_format or 'PNG').upper()
    oriented = apply_exif_orientation(image)
    try:
        supports_alpha = normalized_format in {'PNG', 'WEBP', 'TIFF'}
        target_mode = 'RGBA' if supports_alpha and image_has_alpha(oriented) else 'RGB'
        converted = oriented.convert(target_mode)
        try:
            converted.save(temp_path, format=normalized_format)
        finally:
            if converted is not oriented:
                converted.close()
        os.replace(temp_path, path)
    finally:
        if oriented is not image:
            oriented.close()
        if os.path.exists(temp_path):
            os.remove(temp_path)


def save_exif_oriented_image(source_path, target_path):
    """Write an upright copy of an EXIF-oriented image, keeping JPEG/WebP compact.

    Returns (mime_type, extension) of the written file.
    """
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    temp_path = f'{target_path}.{uuid.uuid4().hex}.tmp'
    try:
        with Image.open(source_path) as raw_image:
            source_format = str(raw_image.format or '').upper()
            icc_profile = raw_image.info.get('icc_profile') if raw_image.mode in {'RGB', 'RGBA'} else None
            raw_image.load()
            oriented = apply_exif_orientation(raw_image)
            try:
                if source_format in {'JPEG', 'MPO'}:
                    converted = oriented.convert('RGB')
                    try:
                        save_kwargs = {'format': 'JPEG', 'quality': 95}
                        if icc_profile:
                            save_kwargs['icc_profile'] = icc_profile
                        converted.save(temp_path, **save_kwargs)
                    finally:
                        if converted is not oriented:
                            converted.close()
                    mime_type, extension = 'image/jpeg', '.jpg'
                elif source_format == 'WEBP':
                    target_mode = 'RGBA' if image_has_alpha(oriented) else 'RGB'
                    converted = oriented.convert(target_mode)
                    try:
                        save_kwargs = {'format': 'WEBP', 'quality': 95}
                        if icc_profile:
                            save_kwargs['icc_profile'] = icc_profile
                        converted.save(temp_path, **save_kwargs)
                    finally:
                        if converted is not oriented:
                            converted.close()
                    mime_type, extension = 'image/webp', '.webp'
                else:
                    target_mode = 'RGBA' if image_has_alpha(oriented) else 'RGB'
                    converted = oriented.convert(target_mode)
                    try:
                        save_kwargs = {'format': 'PNG'}
                        if icc_profile:
                            save_kwargs['icc_profile'] = icc_profile
                        converted.save(temp_path, **save_kwargs)
                    finally:
                        if converted is not oriented:
                            converted.close()
                    mime_type, extension = 'image/png', '.png'
            finally:
                if oriented is not raw_image:
                    oriented.close()
        os.replace(temp_path, target_path)
        return mime_type, extension
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


def save_uploaded_image(file_storage, path):
    file_storage.seek(0)
    with Image.open(file_storage.stream) as image:
        image.load()
        save_normalized_image(image, path)
    return path


def save_data_url(data_url, path):
    _, encoded = data_url.split(',', 1)
    atomic_write(path, base64.b64decode(encoded))
    return path


def create_image_thumbnail(source_path, target_path, max_size=512):
    """Create a compact WebP preview without changing the original output."""
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    temp_path = f'{target_path}.{uuid.uuid4().hex}.tmp'
    try:
        with Image.open(source_path) as raw_image:
            raw_image.load()
            image = apply_exif_orientation(raw_image)
            try:
                image.thumbnail((max_size, max_size), Image.Resampling.LANCZOS)
                if image.mode not in ('RGB', 'RGBA'):
                    converted = image.convert('RGBA' if image_has_alpha(image) else 'RGB')
                    try:
                        converted.save(temp_path, format='WEBP', quality=82, method=4)
                    finally:
                        converted.close()
                else:
                    image.save(temp_path, format='WEBP', quality=82, method=4)
            finally:
                if image is not raw_image:
                    image.close()
        os.replace(temp_path, target_path)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)
    return target_path


def _thumbnail_orientation_stale(source_path, target_path):
    """Detect cached thumbnails written before EXIF orientation was applied."""
    if not needs_exif_transpose(source_path):
        return False
    try:
        with Image.open(source_path) as src, Image.open(target_path) as thumb:
            sw, sh = oriented_size(src)
            tw, th = thumb.size
        if sw == sh:
            return False
        return (sw > sh) != (tw > th)
    except Exception:
        return True


def cached_image_thumbnail(source_path):
    target_path = source_path + '.thumb.webp'
    with _THUMBNAIL_LOCKS[hash(source_path) % len(_THUMBNAIL_LOCKS)]:
        if (
            not os.path.isfile(target_path)
            or os.path.getmtime(target_path) < os.path.getmtime(source_path)
            or _thumbnail_orientation_stale(source_path, target_path)
        ):
            create_image_thumbnail(source_path, target_path, max_size=320)
    return target_path


def _workspace_asset_extension(mime_type):
    extension = mimetypes.guess_extension(mime_type or '') or '.bin'
    return '.jpg' if extension in ('.jpe', '.jpeg') else extension


def persist_workspace_upload(key, file_storage, chunk_size=1024 * 1024, normalize_image=False, bake_exif=False):
    """Stream one browser asset to content-addressed workspace storage."""
    directory = os.path.join(WORKSPACE_ASSET_DIR, key)
    os.makedirs(directory, exist_ok=True)
    temp_path = os.path.join(directory, f'.{uuid.uuid4().hex}.tmp')
    digest = hashlib.sha256()
    size_bytes = 0
    image_metadata = None
    mime_type = file_storage.mimetype or mimetypes.guess_type(file_storage.filename or '')[0] or 'application/octet-stream'
    stream = file_storage.stream
    stream.seek(0)
    try:
        with open(temp_path, 'wb') as handle:
            while True:
                chunk = stream.read(chunk_size)
                if not chunk:
                    break
                digest.update(chunk)
                size_bytes += len(chunk)
                handle.write(chunk)
            handle.flush()
            os.fsync(handle.fileno())
        if normalize_image:
            normalized_path = os.path.join(directory, f'.{uuid.uuid4().hex}.normalized')
            try:
                with Image.open(temp_path) as raw_image:
                    raw_image.load()
                    image = apply_exif_orientation(raw_image)
                    try:
                        image_metadata = {
                            'format': 'png', 'width': int(image.width), 'height': int(image.height),
                            'pixels': int(image.width * image.height), 'has_alpha': bool(image_has_alpha(image)),
                        }
                        save_normalized_image(image, normalized_path)
                    finally:
                        if image is not raw_image:
                            image.close()
                os.remove(temp_path)
                temp_path = normalized_path
                mime_type = 'image/png'
                size_bytes = os.path.getsize(temp_path)
                digest = hashlib.sha256()
                with open(temp_path, 'rb') as handle:
                    for chunk in iter(lambda: handle.read(chunk_size), b''):
                        digest.update(chunk)
            finally:
                if os.path.exists(normalized_path) and normalized_path != temp_path:
                    os.remove(normalized_path)
        elif bake_exif and mime_type.startswith('image/') and needs_exif_transpose(temp_path):
            oriented_path = os.path.join(directory, f'.{uuid.uuid4().hex}.oriented')
            try:
                mime_type, _extension = save_exif_oriented_image(temp_path, oriented_path)
                os.remove(temp_path)
                temp_path = oriented_path
                size_bytes = os.path.getsize(temp_path)
                digest = hashlib.sha256()
                with open(temp_path, 'rb') as handle:
                    for chunk in iter(lambda: handle.read(chunk_size), b''):
                        digest.update(chunk)
            finally:
                if os.path.exists(oriented_path) and oriented_path != temp_path:
                    os.remove(oriented_path)
        filename = f'{digest.hexdigest()}{_workspace_asset_extension(mime_type)}'
        path = os.path.join(directory, filename)
        if os.path.isfile(path):
            os.remove(temp_path)
        else:
            os.replace(temp_path, path)
        asset = {
            'url': f'/api/workspace/assets/{key}/{filename}',
            'name': file_storage.filename or filename,
            'mime_type': mime_type,
            'size_bytes': size_bytes,
        }
        if mime_type.startswith('image/'):
            asset.update(image_metadata or inspect_image(path))
            cached_image_thumbnail(path)
            asset['thumbnail_url'] = asset['url'] + '.thumb.webp'
        return asset
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)


def resolve_workspace_asset_url(key, url):
    prefix = f'/api/workspace/assets/{key}/'
    if not isinstance(url, str) or not url.startswith(prefix):
        return None
    filename = url[len(prefix):]
    if not filename or filename != os.path.basename(filename):
        return None
    directory = os.path.abspath(os.path.join(WORKSPACE_ASSET_DIR, key))
    path = os.path.abspath(os.path.join(directory, filename))
    if os.path.commonpath((directory, path)) != directory or not os.path.isfile(path):
        return None
    return path


def persist_workspace_value(key, value):
    """Write embedded data URLs to disk and return JSON-safe state with local URLs."""
    directory = os.path.join(WORKSPACE_ASSET_DIR, key)

    def persist(item):
        if isinstance(item, list):
            return [persist(child) for child in item]
        if isinstance(item, dict):
            return {name: persist(child) for name, child in item.items()}
        if not isinstance(item, str) or not item.startswith('data:'):
            return item

        match = DATA_URL_PATTERN.match(item)
        if not match:
            return item
        mime_type = match.group(1) or 'application/octet-stream'
        try:
            payload = base64.b64decode(match.group(2), validate=True)
        except (ValueError, TypeError):
            return item
        digest = hashlib.sha256(payload).hexdigest()
        filename = f'{digest}{_workspace_asset_extension(mime_type)}'
        path = os.path.join(directory, filename)
        if not os.path.isfile(path):
            atomic_write(path, payload)
        return f'/api/workspace/assets/{key}/{filename}'

    return persist(value)


RESERVED_WORKSPACE_ASSET_DIRS = frozenset({'layer_projects', 'cupsy_assets'})
RESERVED_CANVAS_ASSET_DIRS = frozenset({'media', 'library', 'local_uploads'})


def cleanup_workspace_assets(key, value):
    directory = os.path.join(WORKSPACE_ASSET_DIR, key)
    if os.path.islink(directory) or not os.path.isdir(directory):
        return 0
    prefix = f'/api/workspace/assets/{key}/'
    referenced = set()

    def collect(item):
        if isinstance(item, list):
            for child in item:
                collect(child)
        elif isinstance(item, dict):
            for child in item.values():
                collect(child)
        elif isinstance(item, str) and item.startswith(prefix):
            referenced.add(item.rsplit('/', 1)[-1])

    collect(value)
    removed = 0
    now = time.time()
    for filename in os.listdir(directory):
        path = os.path.join(directory, filename)
        if os.path.islink(path):
            continue
        if filename.endswith('.thumb.webp') and filename[:-11] in referenced:
            continue
        if filename not in referenced and os.path.isfile(path):
            try:
                if now - os.path.getmtime(path) >= 300:
                    os.remove(path)
                    removed += 1
            except OSError:
                continue
    return removed


def cleanup_workspace_assets_all():
    """Run from maintenance, not on every prompt autosave request."""
    removed = 0
    known_keys = set()
    for row in task_db.get_db().execute('SELECT key FROM workspace_state').fetchall():
        key = row['key']
        known_keys.add(key)
        state = task_db.get_workspace_state(key)
        if state is not None:
            removed += cleanup_workspace_assets(key, state['value'])

    if os.path.isdir(WORKSPACE_ASSET_DIR) and not os.path.islink(WORKSPACE_ASSET_DIR):
        now = time.time()
        for entry in os.scandir(WORKSPACE_ASSET_DIR):
            name = entry.name
            if name in RESERVED_WORKSPACE_ASSET_DIRS or name in known_keys:
                continue
            if entry.is_symlink() or not entry.is_dir(follow_symlinks=False):
                continue
            try:
                dir_mtime = os.path.getmtime(entry.path)
            except OSError:
                continue
            dir_removed = cleanup_workspace_assets(name, None)
            removed += dir_removed
            try:
                if not os.listdir(entry.path) and (dir_removed > 0 or now - dir_mtime >= 300):
                    os.rmdir(entry.path)
            except OSError:
                pass
    return removed


def save_image_file(source_path, target_path):
    with Image.open(source_path) as image:
        image.load()
        save_normalized_image(image, target_path)
    return target_path


def clone_workspace_image(source_path, target_path):
    if os.path.splitext(source_path)[1].lower() != '.png' or needs_exif_transpose(source_path):
        return save_image_file(source_path, target_path)
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    try:
        os.link(source_path, target_path)
    except OSError:
        shutil.copy2(source_path, target_path)
    return target_path


def stream_response_to_file(response, path, chunk_size=1024 * 1024):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    temp_path = f'{path}.{uuid.uuid4().hex}.tmp'
    try:
        with open(temp_path, 'wb') as handle:
            for chunk in response.iter_content(chunk_size=chunk_size):
                if chunk:
                    handle.write(chunk)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temp_path, path)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)
    return path


def register_file(task_id, kind, path, mime_type=None, expires_at=None):
    mime_type = mime_type or mimetypes.guess_type(path)[0]
    task_db.register_asset(task_id, kind, path, mime_type, expires_at)


def reference_asset_sort_key(asset):
    """Sort ref_2 before ref_10 while remaining compatible with legacy names."""
    path = asset.get('path', '') if isinstance(asset, dict) else str(asset)
    match = REFERENCE_ASSET_PATTERN.match(os.path.basename(path))
    if match:
        return 0, int(match.group(1)), path
    return 1, 0, path


def upload_expiry(hours=24):
    return (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()


def remove_task_files(task):
    paths = {asset['path'] for asset in task_db.list_assets(task['id'])}
    params = task.get('params') or {}
    paths.update(params.get('ref_video_paths') or [])
    for path in paths:
        if os.path.isfile(path):
            try:
                os.remove(path)
            except OSError:
                pass
    task_db.delete_assets(paths)

    output_dir = task.get('output_dir')
    if output_dir and os.path.isdir(output_dir):
        shutil.rmtree(output_dir, ignore_errors=True)


def remove_task_output_files(task_id):
    """Remove generated files while preserving references needed for retry.

    LIBRARY-GLOBAL-20261116 S6a: outputs already registered in the global library
    (``task_assets.media_id``) are kept, row and output link alike. Only succeeded tasks
    register, so this matters when a late duplicate run of an already succeeded task is
    discarded (``complete_task`` refused): dropping the row would lose the task->media link.
    """
    removed = 0
    deleted_assets = []
    for asset in task_db.list_assets(task_id):
        if not asset['kind'].startswith('output_'):
            continue
        if asset.get('media_id'):
            continue
        if os.path.isfile(asset['path']):
            try:
                os.remove(asset['path'])
                removed += 1
            except OSError:
                continue
        deleted_assets.append(asset['path'])
    task_db.delete_assets(deleted_assets)
    return removed


def clone_image_inputs(source_task_id, target_task_id):
    """Link persisted image references into a new retry task directory.

    GEN-RESULT-LIFECYCLE point 2: a hard link (no extra space), copying only across file
    systems; media files are never modified in place, so sharing the inode is safe.
    """
    target_dir = task_output_dir('image', target_task_id)
    copied = 0
    inputs = [asset for asset in task_db.list_assets(source_task_id) if asset['kind'] == 'input_image']
    inputs.sort(key=reference_asset_sort_key)
    for index, asset in enumerate(inputs):
        if not os.path.isfile(asset['path']):
            continue
        extension = os.path.splitext(asset['path'])[1].lower() or '.png'
        path = os.path.join(target_dir, f'ref_{index}{extension}')
        try:
            os.link(asset['path'], path)
        except OSError:
            shutil.copy2(asset['path'], path)
        register_file(target_task_id, 'input_image', path, asset.get('mime_type'))
        copied += 1
    return target_dir, copied


def cleanup_expired_assets(now=None):
    now = now or datetime.now(timezone.utc).isoformat()
    removed = 0
    deleted_assets = []
    for asset in task_db.list_assets(expired_before=now):
        if os.path.isfile(asset['path']):
            try:
                os.remove(asset['path'])
                removed += 1
            except OSError:
                continue
        deleted_assets.append(asset['path'])
    task_db.delete_assets(deleted_assets)
    return removed


def _contains_symlink(directory):
    if os.path.islink(directory):
        return True
    for root, dirs, files in os.walk(directory, followlinks=False):
        for name in dirs:
            if os.path.islink(os.path.join(root, name)):
                return True
        for name in files:
            if os.path.islink(os.path.join(root, name)):
                return True
    return False


def _canvas_asset_root():
    raw = os.environ.get('NANOBANANA_CANVAS_ASSET_DIR')
    if raw:
        return os.path.abspath(raw)
    return os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(task_db.DB_PATH)), 'canvas_assets'))


def cleanup_orphans(grace_seconds=24 * 60 * 60):
    """Remove old files that are not represented by a task or asset row."""
    ensure_storage_dirs()
    cutoff = time.time() - grace_seconds
    db = task_db.get_db()
    known_assets = {os.path.abspath(asset['path']) for asset in task_db.list_assets()}
    known_task_ids = set(task_db.list_task_ids(deleted=None))
    removed_files = 0
    removed_dirs = 0

    if os.path.isdir(UPLOAD_VIDEO_DIR) and not os.path.islink(UPLOAD_VIDEO_DIR):
        for root, _, files in os.walk(UPLOAD_VIDEO_DIR, followlinks=False):
            if os.path.islink(root):
                continue
            for name in files:
                raw_path = os.path.join(root, name)
                if os.path.islink(raw_path):
                    continue
                path = os.path.abspath(raw_path)
                try:
                    if path not in known_assets and os.path.getmtime(path) < cutoff:
                        os.remove(path)
                        removed_files += 1
                except OSError:
                    continue

    for task_type in ('image', 'video', 'audio', 'layer'):
        root = os.path.join(OUTPUT_DIR, task_type)
        if os.path.islink(root) or not os.path.isdir(root):
            continue
        root_real = os.path.realpath(root)
        for name in os.listdir(root):
            path = os.path.join(root, name)
            if os.path.islink(path) or not os.path.isdir(path) or not (name.isascii() and name.isdigit()):
                continue
            if _contains_symlink(path):
                continue
            if os.path.commonpath((root_real, os.path.realpath(path))) != root_real:
                continue
            try:
                mtime = os.path.getmtime(path)
            except OSError:
                continue
            if int(name) not in known_task_ids and mtime < cutoff:
                removed_files += sum(len(files) for _, _, files in os.walk(path, followlinks=False))
                shutil.rmtree(path, ignore_errors=True)
                removed_dirs += 1

    layer_root = os.path.join(WORKSPACE_ASSET_DIR, 'layer_projects')
    if os.path.isdir(layer_root) and not os.path.islink(layer_root):
        active_layer_projects = set()
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='layer_projects'").fetchone():
            active_layer_projects = {
                int(row['id'])
                for row in db.execute('SELECT id FROM layer_projects WHERE deleted_at IS NULL').fetchall()
            }
        layer_root_real = os.path.realpath(layer_root)
        for name in os.listdir(layer_root):
            path = os.path.join(layer_root, name)
            if not (name.isascii() and name.isdigit()) or os.path.islink(path) or not os.path.isdir(path):
                continue
            if int(name) in active_layer_projects:
                continue
            if _contains_symlink(path):
                continue
            if os.path.commonpath((layer_root_real, os.path.realpath(path))) != layer_root_real:
                continue
            abs_dir = os.path.abspath(path)
            file_paths = [
                os.path.abspath(os.path.join(walk_root, fname))
                for walk_root, _, walk_files in os.walk(path, followlinks=False)
                for fname in walk_files
            ]
            if abs_dir in known_assets or any(fp in known_assets for fp in file_paths):
                continue
            try:
                mtime = os.path.getmtime(path)
            except OSError:
                continue
            if mtime < cutoff:
                removed_files += len(file_paths)
                shutil.rmtree(path, ignore_errors=True)
                removed_dirs += 1

    cupsy_root = os.path.join(WORKSPACE_ASSET_DIR, 'cupsy_assets')
    if os.path.isdir(cupsy_root) and not os.path.islink(cupsy_root):
        protected_cupsy = set(known_assets)
        if db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='provider_assets'").fetchone():
            has_tpa = db.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='task_provider_assets'"
            ).fetchone() is not None
            if has_tpa:
                rows = db.execute(
                    '''SELECT local_path FROM provider_assets
                       WHERE deleted_at IS NULL
                          OR id IN (SELECT DISTINCT provider_asset_id FROM task_provider_assets)'''
                ).fetchall()
            else:
                rows = db.execute(
                    'SELECT local_path FROM provider_assets WHERE deleted_at IS NULL'
                ).fetchall()
            for row in rows:
                if row['local_path']:
                    protected_cupsy.add(os.path.abspath(row['local_path']))
        cupsy_root_abs = os.path.abspath(cupsy_root)
        cupsy_root_real = os.path.realpath(cupsy_root)
        pruned_children = set()
        for root, _, files in os.walk(cupsy_root, topdown=False, followlinks=False):
            if os.path.islink(root):
                continue
            if os.path.commonpath((cupsy_root_real, os.path.realpath(root))) != cupsy_root_real:
                continue
            root_abs = os.path.abspath(root)
            try:
                dir_mtime = os.path.getmtime(root)
            except OSError:
                continue
            dir_had_removal = root_abs in pruned_children
            for name in files:
                path = os.path.join(root, name)
                if os.path.islink(path) or not os.path.isfile(path):
                    continue
                abs_path = os.path.abspath(path)
                if abs_path in protected_cupsy:
                    continue
                if abs_path.endswith('.thumb.webp') and abs_path[:-11] in protected_cupsy:
                    continue
                try:
                    mtime = os.path.getmtime(path)
                except OSError:
                    continue
                if mtime >= cutoff:
                    continue
                try:
                    os.remove(path)
                    removed_files += 1
                    dir_had_removal = True
                except OSError:
                    continue
                if not abs_path.endswith('.thumb.webp'):
                    thumb_path = path + '.thumb.webp'
                    thumb_abs = abs_path + '.thumb.webp'
                    if (
                        not os.path.islink(thumb_path)
                        and os.path.isfile(thumb_path)
                        and thumb_abs not in protected_cupsy
                    ):
                        try:
                            os.remove(thumb_path)
                            removed_files += 1
                            dir_had_removal = True
                        except OSError:
                            pass
            if root_abs != cupsy_root_abs and not os.path.islink(root):
                try:
                    if not os.listdir(root) and (dir_had_removal or dir_mtime < cutoff):
                        os.rmdir(root)
                        removed_dirs += 1
                        pruned_children.add(os.path.dirname(root_abs))
                except OSError:
                    pass

    canvas_root = _canvas_asset_root()
    if os.path.isdir(canvas_root) and not os.path.islink(canvas_root) and os.path.realpath(canvas_root) == canvas_root:
        for name in os.listdir(canvas_root):
            if name in RESERVED_CANVAS_ASSET_DIRS:
                continue
            path = os.path.join(canvas_root, name)
            if os.path.islink(path) or not os.path.isdir(path):
                continue
            if os.path.realpath(path) != os.path.abspath(path):
                continue
            try:
                if not os.listdir(path) and os.path.getmtime(path) < cutoff:
                    os.rmdir(path)
                    removed_dirs += 1
            except OSError:
                continue
        library_root = os.path.join(canvas_root, 'library')
        if (
            os.path.isdir(library_root)
            and not os.path.islink(library_root)
            and os.path.realpath(library_root) == os.path.abspath(library_root)
        ):
            for name in os.listdir(library_root):
                path = os.path.join(library_root, name)
                if os.path.islink(path) or not os.path.isdir(path):
                    continue
                if os.path.realpath(path) != os.path.abspath(path):
                    continue
                try:
                    if not os.listdir(path) and os.path.getmtime(path) < cutoff:
                        os.rmdir(path)
                        removed_dirs += 1
                except OSError:
                    continue

    return {'files': removed_files, 'directories': removed_dirs}


def storage_usage():
    ensure_storage_dirs()
    usage = shutil.disk_usage(PROJECT_ROOT)
    return {'total': usage.total, 'used': usage.used, 'free': usage.free}


ensure_storage_dirs()
