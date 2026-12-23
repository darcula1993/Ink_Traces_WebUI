"""Fixed-origin bearer client. It never logs in as the platform owner or retries a POST."""
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
import hashlib
import os
from pathlib import Path
import re
import stat
from urllib.parse import urlsplit

import httpx

from .files import DOWNLOAD_LIMIT, DOWNLOAD_TYPES, ToolFailure, output_file, upload_file

API = '/api/agent/v1'
GENERATE = {'audio': '/api/audio/generate', 'image': '/api/generate', 'video': '/api/video/generate'}
ERRORS = {
    'request_id_conflict': 'The original request has different parameters. Check it with lookup_submission.',
    'task_unavailable': 'Original task trashed or deleted. Do not resubmit.',
    'submission_not_found': 'No receipt yet. The request may still be in progress. Check again before submitting.',
    'task_limit_reached': 'Token task limit reached. Contact the owner.',
    'invalid_agent_token': 'Token invalid, expired or revoked.',
    'scope_denied': 'Required permission not granted.',
    'generation_rejected': 'Check model availability, parameters, reference types and provider configuration.',
    'login_disabled': 'The platform must have login protection enabled.',
    'invalid_or_unavailable_resource': 'Resource unavailable. Check its ID, file format and visibility.',
    'invalid_estimate': 'Check provider, model, resolution, duration and reference limits.',
}


def _token_file(path):
    try:
        if not path.is_absolute() or not stat.S_ISREG(path.lstat().st_mode):
            raise ToolFailure('Use an absolute path to a private regular token file.')
        with path.open('rb') as f:
            info = os.fstat(f.fileno())
            if (not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > 256
                    or (os.name == 'posix' and (info.st_mode & 0o077 or info.st_uid != os.geteuid()))):
                raise ToolFailure('Token file must be private, owned by this user (chmod 600).')
            return f.read(257).decode('ascii').strip()
    except (OSError, ValueError):
        raise ToolFailure('Cannot read the configured token file.') from None


@dataclass(frozen=True)
class Settings:
    origin: str
    token: str = field(repr=False)
    uploads: Path | None = None
    downloads: Path | None = None

    @classmethod
    def load(cls):
        origin = os.getenv('INK_BASE_URL', '').rstrip('/')
        try:
            url = urlsplit(origin)
            valid = (url.scheme == 'https' or (url.scheme == 'http' and url.hostname in ('127.0.0.1', '::1')))
            valid = (valid and url.hostname and url.port != 0 and url.username is None and not url.path
                     and not url.fragment and not url.query and '\\' not in origin
                     and origin == f'{url.scheme}://{url.netloc}' and not re.search(r'\s|%', origin))
        except ValueError:
            valid = False
        if not valid:
            raise ToolFailure('INK_BASE_URL must be an HTTPS origin or an HTTP loopback IP and port.')
        token = os.getenv('INK_AGENT_TOKEN', '')
        secret = os.getenv('INK_AGENT_TOKEN_FILE')
        if secret and token:
            raise ToolFailure('Set only one of INK_AGENT_TOKEN_FILE and INK_AGENT_TOKEN.')
        if secret:
            token = _token_file(Path(secret))
        if not re.fullmatch(r'ink_at_[A-Za-z0-9_-]{43}', token):
            raise ToolFailure('Configure an Ink Traces agent token, not a provider key or account password.')
        roots = []
        for var in ('INK_UPLOAD_DIR', 'INK_DOWNLOAD_DIR'):
            path = os.getenv(var)
            root = Path(path) if path else None
            if root and (not root.is_absolute() or root.resolve() != root or root.parent == root
                         or not root.is_dir() or (secret and Path(secret).resolve().is_relative_to(root))):
                raise ToolFailure(f'{var} needs a dedicated absolute directory without symlinks or token files.')
            roots.append(root)
        return cls(origin, token, *roots)


def _reject(response, submitting=False):
    try:
        payload = response.json()
        code = payload.get('code')
        task_id = payload.get('task_id')
    except (ValueError, AttributeError):
        code, task_id = None, None
    message = ERRORS.get(code, '') if isinstance(code, str) else ''
    if submitting and type(task_id) is int:
        message = f'Task {task_id} exists. Check get_task before any further action.'
    elif submitting and response.status_code >= 500:
        message = 'Outcome unknown. Use lookup_submission, never automatically retry.'
    elif not message:
        message = {
            401: 'Agent authentication failed.', 403: 'Access denied.', 404: 'Endpoint or item unavailable.',
            410: 'Result deleted.', 413: 'Media too large.',
        }.get(response.status_code, 'Request rejected. Check the platform and parameters.')
    raise ToolFailure(f'Ink Traces HTTP {response.status_code}. {message}')


class Platform:
    def __init__(self, settings, *, transport=None):
        self.settings = settings
        self.transport = transport

    @asynccontextmanager
    async def connection(self):
        try:
            async with httpx.AsyncClient(
                base_url=self.settings.origin, headers={'Authorization': 'Bearer ' + self.settings.token},
                verify=True, trust_env=False, follow_redirects=False, timeout=httpx.Timeout(100, connect=10),
                transport=self.transport,
            ) as client:
                yield client
        except httpx.HTTPError:
            raise ToolFailure('Connection interrupted. For submissions, use lookup_submission with the original ID.') from None

    async def request(self, path, *, body=None, params=None, headers=None, files=None):
        submitting = path in GENERATE.values()
        method = 'POST' if body is not None or files else 'GET'
        async with self.connection() as client:
            response = await client.request(method, path, json=body, params=params, headers=headers, files=files)
            if response.status_code not in (200, 201, 202):
                _reject(response, submitting)
            try:
                data = response.json()
                if not isinstance(data, dict) or data.pop('success', False) is not True:
                    raise ValueError
            except ValueError:
                raise ToolFailure('Unexpected platform response. Check the API version and any original submission.') from None
            return data

    async def access(self):
        data = await self.request(API + '/me')
        if data.get('version') != 1 or not isinstance(data.get('agent'), dict):
            raise ToolFailure('This platform does not support Agent API v1.')
        return data['agent']

    async def submit(self, kind, request_id, confirm_charge, **payload):
        if confirm_charge is not True:
            raise ToolFailure('Paid generation needs explicit user approval, including unknown costs.')
        # Never send generation bodies to a legacy, unauthenticated WebUI.
        if 'generate:' + kind not in (await self.access())['scopes']:
            raise ToolFailure(f'Missing generate:{kind} permission.')
        data = await self.request(GENERATE[kind], body={k:v for k,v in payload.items() if v is not None},
                                  headers={'X-Ink-Confirm': 'billable', 'Idempotency-Key': request_id})
        if type(data.get('task_id')) is not int:
            raise ToolFailure('No valid receipt. Use lookup_submission before any new request.')
        return {'task_id': data['task_id'], 'request_id': request_id, 'status': data.get('status'),
                'replayed': bool(data.get('replayed')),
                'result_unknown': bool(data.get('result_unknown'))}

    async def upload(self, filename):
        with upload_file(self.settings.uploads, filename) as file:
            return await self.request(API + '/assets', files={'file': (filename, file)})

    async def download(self, task_id, result_id, filename):
        path = f'{API}/tasks/{task_id}'
        task = (await self.request(path))['task']
        result = next((r for r in task['results'] if r['id'] == result_id), None)
        if not result or result['extension'] not in DOWNLOAD_TYPES:
            raise ToolFailure('Use a downloadable result ID from get_task.')
        extension = result['extension']
        filename = filename or f'ink-{task_id}-{result_id}.{extension}'
        if Path(filename).suffix.lower() != '.' + extension:
            raise ToolFailure('Use the result file extension shown by get_task.')
        size, checksum = 0, hashlib.sha256()
        async with self.connection() as client:
            with output_file(self.settings.downloads, filename) as file:
                async with client.stream('GET', f'{path}/results/{result_id}') as response:
                    if response.status_code != 200:
                        raise ToolFailure(f'Download unavailable (HTTP {response.status_code}).')
                    if response.headers.get('content-type', '').split(';')[0] in ('text/html', 'application/json'):
                        raise ToolFailure('Expected media, received a document.')
                    async for block in response.aiter_bytes(65536):
                        size += len(block)
                        if size > DOWNLOAD_LIMIT:
                            raise ToolFailure('Download exceeds the 1 GiB transfer limit.')
                        checksum.update(block)
                        file.write(block)
                    if result.get('size_bytes') and result['size_bytes'] != size:
                        raise ToolFailure('Incomplete download. Check the original task.')
        return {'filename': filename, 'size_bytes': size, 'sha256': checksum.hexdigest()}
