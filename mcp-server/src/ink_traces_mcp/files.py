"""Only transfer named media files inside explicitly configured directories."""
from contextlib import contextmanager
import os
from pathlib import Path
import secrets
import stat

UPLOAD_TYPES = {'png', 'jpg', 'jpeg', 'webp', 'mp3', 'wav', 'mp4', 'mov'}
DOWNLOAD_TYPES = UPLOAD_TYPES | {'ogg', 'pcm', 'jsonl', 'srt'}
UPLOAD_LIMIT = 100 * 1024**2
DOWNLOAD_LIMIT = 1024**3


class ToolFailure(Exception):
    """A safe message suitable to show to the MCP client."""


def _file_name(name, allowed):
    if (not name or not name.isprintable() or name.startswith('.') or name != name.strip()
            or any(x in name for x in ('/', '\\', ':')) or len(name.encode()) > 240
            or Path(name).suffix.lower()[1:] not in allowed):
        raise ToolFailure('Use a single media file name, without a directory or hidden prefix.')


@contextmanager
def _folder(root):
    if root is None:
        raise ToolFailure('File access is disabled. Configure a dedicated transfer directory first.')
    if os.name != 'posix':
        raise ToolFailure('File tools require a POSIX host.')
    try:
        # Walk from / without following symlinks, including intermediate components.
        if not root.is_absolute() or '..' in root.parts or len(root.parts) < 2:
            raise ToolFailure('Set an absolute, dedicated transfer directory.')
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_DIRECTORY
        fd = os.open('/', flags)
        try:
            for part in root.parts[1:]:
                child = os.open(part, flags, dir_fd=fd)
                os.close(fd)
                fd = child
            yield fd
        finally:
            os.close(fd)
    except FileExistsError:
        raise ToolFailure('File already exists. Choose a new name.') from None
    except OSError:
        raise ToolFailure('Local file unavailable. Check directory, file and permissions.') from None


@contextmanager
def upload_file(root, name):
    _file_name(name, UPLOAD_TYPES)
    with _folder(root) as folder:
        info = os.stat(name, dir_fd=folder, follow_symlinks=False)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1:
            raise ToolFailure('Only regular files with no other hard links can be uploaded.')
        fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder)
        with os.fdopen(fd, 'rb') as file:
            check = os.fstat(fd)
            if not os.path.samestat(info, check) or check.st_nlink != 1 or not 0 < check.st_size < UPLOAD_LIMIT:
                raise ToolFailure('Upload file changed, empty or too large (limit 100 MiB including form data).')
            yield file


@contextmanager
def output_file(root, name):
    _file_name(name, DOWNLOAD_TYPES)
    with _folder(root) as folder:
        temp = '.ink-' + secrets.token_hex(12)
        fd = os.open(temp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600, dir_fd=folder)
        try:
            with os.fdopen(fd, 'wb') as file:
                yield file
                if not file.tell():
                    raise ToolFailure('Empty download.')
            # Publish a complete file without replacing any existing entry, even a symlink.
            os.link(temp, name, src_dir_fd=folder, dst_dir_fd=folder, follow_symlinks=False)
        finally:
            os.unlink(temp, dir_fd=folder)
