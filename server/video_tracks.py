"""Clean extra tracks out of reference videos before they are sent to a provider."""
import json
import logging
import os
import subprocess

LOG = logging.getLogger(__name__)
_FORMATS = {'.mp4': 'mp4', '.m4v': 'mp4', '.mov': 'mov', '.webm': 'webm'}
_TOLERANCE_SECONDS = 0.1


def _seconds(stream):
    """Track length; WebM has no duration field, only a ``HH:MM:SS.fraction`` tag."""
    try:
        if stream.get('duration') is not None:
            return float(stream['duration'])
        tags = {key.upper(): value for key, value in (stream.get('tags') or {}).items()}
        hours, minutes, seconds = tags['DURATION'].split(':')
        return int(hours) * 3600 + int(minutes) * 60 + float(seconds)
    except (KeyError, TypeError, ValueError):
        return 0.0


def _has_misleading_tracks(path):
    """Chapters, or a subtitle/data track longer than the picture and sound.

    Providers may take the longest track as the video length: a 15 s clip cut from a
    chaptered film was refused as over 30 s. Ordinary camera data tracks are left alone.
    """
    result = subprocess.run(
        ['ffprobe', '-v', 'error', '-protocol_whitelist', 'file', '-show_chapters',
         '-show_entries', 'stream=codec_type,duration:stream_tags', '-of', 'json', path],
        capture_output=True, timeout=5, check=True)
    info = json.loads(result.stdout or '{}')
    streams = info.get('streams') or []
    if not any(item.get('codec_type') == 'video' for item in streams):
        return False
    media = max((_seconds(item) for item in streams if item.get('codec_type') in ('video', 'audio')), default=0)
    extra = max((_seconds(item) for item in streams if item.get('codec_type') not in ('video', 'audio')), default=0)
    return bool(info.get('chapters')) or bool(media and extra > media + _TOLERANCE_SECONDS)


def write_clean_copy(path, target, extension=None):
    """Write ``path`` without such tracks to ``target`` and return True; False means use the original.

    Picture and sound are copied, not re-encoded. Files without such tracks are never rewritten,
    so generated results keep their original bytes. Any failure falls back to the original.
    """
    # A renamed library item may have no usable extension; its stored file still does.
    container = _FORMATS.get((extension or '').lower()) or _FORMATS.get(os.path.splitext(path)[1].lower())
    if not container:
        return False
    try:
        if not _has_misleading_tracks(path):
            return False
        subprocess.run(
            ['ffmpeg', '-v', 'error', '-y', '-protocol_whitelist', 'file', '-i', path,
             '-map', '0:v:0', '-map', '0:a?', '-c', 'copy', '-map_chapters', '-1',
             '-fflags', '+bitexact', '-f', container, target],
            stdin=subprocess.DEVNULL, capture_output=True, timeout=60, check=True)
        return os.path.getsize(target) > 0
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        LOG.warning('reference_video_clean_failed error=%s', type(error).__name__)
        if os.path.exists(target):
            os.remove(target)
        return False
