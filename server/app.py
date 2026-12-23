import seedream55 as seedream55_capabilities
import layer_options
import tempfile
from flask import Flask, request, jsonify, send_file, send_from_directory, session, g
from flask_cors import CORS
from werkzeug.exceptions import ClientDisconnected, RequestEntityTooLarge
import os
import base64
import requests
import io
import json
import sys
import secrets
import re
import time
import zipfile
import hashlib
import mimetypes
import shutil
import threading
from urllib.parse import parse_qsl, quote, urlencode, urljoin, urlsplit, urlunsplit
from PIL import Image, UnidentifiedImageError
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
import uuid
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
import tasks as task_db
import storage
import png_metadata
from http_client import HTTP, HTTP_ONCE
from logging_config import configure_logging
from response_compression import install_compression
from request_utils import BROKEN_TEXT, as_bool, encodable, normalize_newlines
from task_api import task_api
from task_public import mask_endpoint_ids, mask_layer_fields, public_layer_project, public_task, restore_layer_remote_fields
from canvas_api import canvas_api
from canvas_store import init_canvas_db
import profile_runtime
import video_tracks
import agent_access
import config_v2
import cupsy_video
import kling_video
from cupsy_video import SEEDANCE_25, SEEDANCE_26
from provider_profiles import init_profiles_db, sync_config_profiles
from provider_api import provider_api

configure_logging()

app = Flask(__name__)
app.json.sort_keys = False
app.json.ensure_ascii = False
install_compression(app)
app.register_blueprint(task_api)
app.register_blueprint(canvas_api)
from media_api import media_api  # LIBRARY-GLOBAL-20261116 S1a global library
app.register_blueprint(media_api)
init_canvas_db()
init_profiles_db()
app.register_blueprint(provider_api)
from agent_api import agent_api
app.register_blueprint(agent_access.admin)
app.register_blueprint(agent_api)
app.register_error_handler(agent_access.AgentError, agent_access.error_response)
app.after_request(agent_access.finish)
import cost_ledger
cost_ledger.register_routes(app)
import cupsy_library
import cost_estimate
# GROUP-RUN B3: group runs submit through the generation routes below and estimate via cost_estimate.
import canvas_group_submit
canvas_group_submit.register()


@app.teardown_appcontext
def close_database_connection(_error=None):
    task_db.close_db()


# Per-thread marker: set immediately before a non-idempotent Ark generation POST.
# Exceptions raised while it is unset happened before any request left this process.
_PROVIDER_DISPATCH = threading.local()


def reset_provider_dispatch():
    _PROVIDER_DISPATCH.started = False


def _mark_provider_dispatch():
    _PROVIDER_DISPATCH.started = True


def provider_dispatch_started():
    return bool(getattr(_PROVIDER_DISPATCH, 'started', False))


_PRE_SEND_REQUEST_ERRORS = tuple(
    error for error in (
        requests.exceptions.ConnectTimeout, requests.exceptions.InvalidURL,
        requests.exceptions.MissingSchema, requests.exceptions.InvalidSchema,
        requests.exceptions.URLRequired, getattr(requests.exceptions, 'InvalidHeader', None),
    ) if error is not None
)
_PRE_SEND_CONNECTION_MARKERS = (
    'newconnectionerror', 'nameresolutionerror', 'failed to resolve',
    'failed to establish a new connection', 'name or service not known',
    'nodename nor servname', 'connection refused',
)


def _request_not_sent(error):
    """True only when a requests error proves no request bytes reached the provider.

    ConnectTimeout, URL/header validation and TCP/DNS connection setup failures
    happen before the request is written; anything else (read/write timeouts,
    aborted or reset connections, TLS or proxy errors, unknown errors) may have
    reached the provider and is treated as result-unknown.
    """
    if isinstance(error, _PRE_SEND_REQUEST_ERRORS):
        return True
    if isinstance(error, requests.exceptions.ConnectionError) and not isinstance(
        error, (requests.exceptions.SSLError, requests.exceptions.ProxyError)
    ):
        text = f'{error!r} {error}'.lower()
        return 'timed out' not in text and any(marker in text for marker in _PRE_SEND_CONNECTION_MARKERS)
    return False


def _unknown_request_error_type(error):
    if isinstance(error, requests.exceptions.ReadTimeout):
        return 'upstream_timeout'
    if 'write operation timed out' in str(error).lower():
        return 'upload_timeout'
    return 'request_error_unknown'

# Flask配置 - 文件上传限制
app.config['MAX_CONTENT_LENGTH'] = 100 * 1024 * 1024  # 100MB
app.config['SEND_FILE_MAX_AGE_DEFAULT'] = 0

# 加载配置文件
PROJECT_ROOT = os.path.dirname(os.path.dirname(__file__))
CLIENT_DIST_DIR = os.path.join(PROJECT_ROOT, 'client', 'dist')
# v2 only (config_v2.py). NANOBANANA_CONFIG_FILE lets isolated tests/fixtures point at a
# synthetic file; production uses <repo>/config.json. There is no fallback to the example.
CONFIG_FILE = os.environ.get('NANOBANANA_CONFIG_FILE') or os.path.join(PROJECT_ROOT, 'config.json')
SECRET_KEY_FILE = os.path.join(PROJECT_ROOT, '.flask_secret_key')


def load_config(path=None):
    """Load config.json v2; any problem prints a path-only report and stops the process."""
    try:
        loaded, warnings = config_v2.load(path or CONFIG_FILE)
    except config_v2.ConfigError as error:
        print(error.report(), file=sys.stderr, flush=True)
        # Exit code 4 is Gunicorn's APP_LOAD_ERROR: the arbiter halts instead of respawning.
        raise SystemExit(4) from None
    for warning in warnings:
        print(f'Config warning: {warning}', file=sys.stderr, flush=True)
    return loaded


def ensure_secret_key(auth_config):
    """Use config/env/local ignored file so sessions survive restarts."""
    configured = auth_config.get('secret_key') or os.environ.get('INK_TRACES_SECRET_KEY')
    if configured:
        return configured

    try:
        if os.path.exists(SECRET_KEY_FILE):
            with open(SECRET_KEY_FILE, 'r', encoding='utf-8') as f:
                key = f.read().strip()
                if key:
                    return key
        key = secrets.token_urlsafe(48)
        with open(SECRET_KEY_FILE, 'w', encoding='utf-8') as f:
            f.write(key)
        try:
            os.chmod(SECRET_KEY_FILE, 0o600)
        except OSError:
            pass
        return key
    except Exception as e:
        print(f"Warning: Failed to persist Flask secret key: {e}")
        return secrets.token_urlsafe(48)


def get_cors_origins(cfg):
    configured = cfg['server']['cors_origins']
    if configured:
        return configured

    client_port = cfg['client']['port']
    origins = [
        f'http://localhost:{client_port}',
        f'http://127.0.0.1:{client_port}',
    ]
    public_scheme, public_host, public_port = config_v2.public_origin(cfg)
    if public_host:
        origins.append(f'{public_scheme}://{public_host}')
        if public_port:
            origins.append(f'{public_scheme}://{public_host}:{public_port}')
    return origins

config = load_config()
sync_config_profiles(config)
from media_library import recover_staged_deletes
recover_staged_deletes()
CORS(app, supports_credentials=True, origins=get_cors_origins(config))

# 认证配置
AUTH_CONFIG = config.get('auth', {})
app.config['SECRET_KEY'] = ensure_secret_key(AUTH_CONFIG)

# 登录接口
@app.route('/api/login', methods=['POST'])
def login():
    if not AUTH_CONFIG.get('username'):
        session['logged_in'] = True
        return jsonify({'success': True, 'auth_enabled': False})

    data = request.get_json(silent=True) or {}
    username = data.get('username', '')
    password = data.get('password', '')
    if username == AUTH_CONFIG.get('username') and password == AUTH_CONFIG.get('password'):
        session['logged_in'] = True
        return jsonify({'success': True})
    return jsonify({'success': False, 'error': '用户名或密码错误'}), 401

@app.route('/api/auth/check', methods=['GET'])
def auth_check():
    if not AUTH_CONFIG.get('username'):
        return jsonify({'success': True, 'auth_enabled': False})
    if session.get('logged_in'):
        return jsonify({'success': True, 'auth_enabled': True})
    return jsonify({'success': False}), 401

@app.route('/api/logout', methods=['POST'])
def logout():
    session.clear()
    return jsonify({'success': True})

@app.before_request
def start_request_timer():
    g.request_started_at = time.perf_counter()
    g.request_id = request.headers.get('X-Request-ID') or uuid.uuid4().hex


@app.before_request
def require_login():
    if (request.blueprint in ('agent_admin', 'agent_api')
            or (request.path.startswith('/api/') and ('Authorization' in request.headers
                 or 'X-Ink-Confirm' in request.headers or 'Idempotency-Key' in request.headers))):
        return agent_access.authorize(bool(AUTH_CONFIG.get('username')))
    # 不需要认证的路径
    open_paths = ['/api/login', '/api/auth/check', '/api/health', '/api/live', '/api/ready']
    if not AUTH_CONFIG.get('username'):
        return  # 未配置 auth 则不启用认证
    if request.path in open_paths:
        return
    if request.path.startswith('/api/upload_video/') or request.path.startswith('/api/cupsy/source/'):
        return
    if not request.path.startswith('/api'):
        return
    if not session.get('logged_in'):
        return jsonify({'success': False, 'error': '未登录'}), 401

profile_runtime.install_profile_requests(app)

import reference_snapshots  # noqa: E402  GEN-RESULT-LIFECYCLE: canvas references by library id, hard-link snapshots
reference_snapshots.install(app)


@app.after_request
def log_request(response):
    started_at = getattr(g, 'request_started_at', None)
    duration_ms = round((time.perf_counter() - started_at) * 1000, 2) if started_at else None
    response.headers['X-Request-ID'] = getattr(g, 'request_id', '')
    logged_path = request.path
    if logged_path.startswith('/api/cupsy/source/'):
        logged_path = '/api/cupsy/source/<redacted>'
    app.logger.info(
        'request_completed',
        extra={
            'request_id': getattr(g, 'request_id', None),
            'method': request.method,
            'path': logged_path,
            'status': response.status_code,
            'duration_ms': duration_ms,
        },
    )
    return response

# API Provider 配置
# Image providers: BytePlus Ark and Cupsy only.
# Runtime adapter keys stay 'ark'/'cupsy' (task params, profiles); config v2 names the
# BytePlus account 'byteplus'.
API_PROVIDERS = {
    'cupsy': config_v2.image_cupsy(config),
    'ark': config_v2.image_byteplus(config),
}
API_PROVIDERS = {key: profile_runtime.ProfileConfig(value, key, kind='image') for key, value in API_PROVIDERS.items()}
UNSUPPORTED_RETRY_ERROR = '该任务使用的接入不受支持，请改选 BytePlus 或 Cupsy 后重新生成'
CURRENT_PROVIDER = 'cupsy' if config['generation']['image']['default'] == 'cupsy' else 'ark'


def get_session_image_provider():
    if getattr(g, 'agent', None):
        return CURRENT_PROVIDER
    selected = profile_runtime.current_profile()
    if selected and selected['kind'] == 'image':
        return selected['adapter']
    if session.get('image_provider_default') != CURRENT_PROVIDER:
        session['image_provider'] = CURRENT_PROVIDER
        session['image_provider_default'] = CURRENT_PROVIDER
    provider = session.get('image_provider', CURRENT_PROVIDER)
    return provider if provider in API_PROVIDERS else CURRENT_PROVIDER


def get_image_provider_config(provider):
    provider = provider if provider in API_PROVIDERS else CURRENT_PROVIDER
    return provider, API_PROVIDERS.get(provider, API_PROVIDERS['ark'])


def get_layer_provider_config(profile=None):
    """Layer decomposition always uses the BytePlus image model (generation.image.byteplus.model)."""
    active = profile if profile is not None else profile_runtime.current_profile()
    if active and active.get('adapter') == 'ark':
        return 'ark', {**(active.get('settings') or {}), 'api_key': active.get('api_key', '')}
    return get_image_provider_config('ark')


def get_provider_key(provider, provider_config):
    if provider == 'cupsy':
        if profile_runtime.current_profile() is not None or (
            isinstance(provider_config, profile_runtime.ProfileConfig) and provider_config.has_db_source()
        ):
            return provider_config.get('api_key', '')
        return provider_config.get('api_key', '') or _cupsy_settings()['api_key']
    return provider_config.get('api_key', '')


def get_provider_default_model(provider, provider_config):
    if provider == 'cupsy':
        return 'seedream-5.0-pro'
    return provider_config.get('model') or 'seedream-5-0-pro'

# 服务器配置
SERVER_HOST = config['server']['host']
SERVER_PORT = config['server']['port']

# 公网访问配置（deployment.public_base_url；用于生成给外部服务访问的文件 URL，如 Ark 视频参考）
PUBLIC_SCHEME, PUBLIC_HOST, PUBLIC_PORT = config_v2.public_origin(config)

# 上传视频目录（供外部服务下载的公网可访问视频参考文件）
UPLOAD_VIDEO_DIR = storage.UPLOAD_VIDEO_DIR

REQUEST_TIMEOUT = config['server']['request_timeout_seconds']
POLL_TIMEOUT = config['server']['poll_timeout_seconds']
DOWNLOAD_TIMEOUT = config['server']['download_timeout_seconds']
ARK_IMAGE_TIMEOUT = max(REQUEST_TIMEOUT, config['providers']['byteplus']['request_timeout_seconds'])
ARK_IMAGE_UPLOAD_TIMEOUT = max(30, config['providers']['byteplus']['upload_timeout_seconds'])
ALLOWED_VIDEO_EXTENSIONS = {'.mp4', '.mov', '.m4v', '.webm'}
ALLOWED_VIDEO_MIMES = {'video/mp4', 'video/quicktime', 'video/x-m4v', 'video/webm'}


def resolve_ark_timeouts(provider_config=None):
    """Resolve Ark upload/read timeouts, sharing image defaults with video calls."""
    provider_config = provider_config or {}
    shared_config = API_PROVIDERS.get('ark', {})
    upload_timeout = provider_config.get(
        'upload_timeout_seconds',
        shared_config.get('upload_timeout_seconds', ARK_IMAGE_UPLOAD_TIMEOUT),
    )
    request_timeout = provider_config.get(
        'request_timeout_seconds',
        shared_config.get('request_timeout_seconds', ARK_IMAGE_TIMEOUT),
    )
    return (
        profile_runtime.setting('upload_timeout_seconds', max(30, int(upload_timeout or ARK_IMAGE_UPLOAD_TIMEOUT))),
        profile_runtime.setting('request_timeout_seconds', max(30, int(request_timeout or ARK_IMAGE_TIMEOUT))),
    )

def build_public_url(path):
    """根据 deployment.public_base_url 构建公网可访问的 URL"""
    if not PUBLIC_HOST:
        return None
    # 默认端口省略
    default_ports = {'http': 80, 'https': 443}
    if PUBLIC_PORT and int(PUBLIC_PORT) != default_ports.get(PUBLIC_SCHEME, -1):
        return f'{PUBLIC_SCHEME}://{PUBLIC_HOST}:{PUBLIC_PORT}{path}'
    return f'{PUBLIC_SCHEME}://{PUBLIC_HOST}{path}'

def save_temp_file(file_storage, suffix='.mp4'):
    """保存上传文件到 upload_video 目录，返回 (本地路径, 公网 URL)"""
    file_id = str(uuid.uuid4())
    orig_name = getattr(file_storage, 'filename', '') or ''
    ext = (os.path.splitext(orig_name)[1] or suffix).lower()
    mime = (getattr(file_storage, 'content_type', '') or '').split(';', 1)[0].lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise ValueError('不支持的视频文件类型')
    if mime and mime not in ALLOWED_VIDEO_MIMES:
        raise ValueError('不支持的视频 MIME 类型')
    fname = f'{file_id}{ext}'
    filepath = os.path.join(UPLOAD_VIDEO_DIR, fname)
    file_storage.seek(0)
    temp_path = f'{filepath}.tmp'
    try:
        file_storage.save(temp_path)
        if video_tracks.write_clean_copy(temp_path, filepath, ext):
            os.remove(temp_path)
        else:
            os.replace(temp_path, filepath)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)
    storage.register_file(None, 'video_upload', filepath, mime or None, storage.upload_expiry())
    public_url = build_public_url(f'/api/upload_video/{fname}')
    return filepath, public_url

SENSITIVE_KEYS = {'key', 'apikey', 'api_key', 'authorization', 'password', 'prompt', 'secret', 'secret_key', 'token'}


def redact_url(url):
    try:
        split = urlsplit(url)
        query = urlencode([
            (key, '***REDACTED***' if key.lower() in SENSITIVE_KEYS else value)
            for key, value in parse_qsl(split.query, keep_blank_values=True)
        ])
        return urlunsplit((split.scheme, split.netloc, split.path, query, split.fragment))
    except Exception:
        return url


def redact_sensitive(value):
    """Remove keys and bearer values before persisting local diagnostics."""
    if isinstance(value, dict):
        redacted = {}
        for key, item in value.items():
            key_lower = str(key).lower()
            if key_lower in SENSITIVE_KEYS or any(part in key_lower for part in ('api_key', 'secret', 'password', 'token')):
                redacted[key] = '***REDACTED***'
            elif key_lower in ('data', 'b64_json') and isinstance(item, str) and len(item) > 1024:
                redacted[key] = f'<omitted {len(item)} characters>'
            elif key_lower in ('api_url', 'url') and isinstance(item, str):
                redacted[key] = redact_url(item)
            else:
                redacted[key] = redact_sensitive(item)
        return redacted
    if isinstance(value, list):
        return [redact_sensitive(item) for item in value]
    if isinstance(value, str):
        if value.lower().startswith('bearer '):
            return 'Bearer ***REDACTED***'
        if value.startswith('data:') and len(value) > 1024:
            return f'<omitted data URL: {len(value)} characters>'
        return mask_endpoint_ids(value)
    return value

# Prompt收藏存储文件路径
PROMPTS_FILE = os.path.join(os.path.dirname(__file__), 'prompts.json')
PROMPTS_EXAMPLE_FILE = os.path.join(os.path.dirname(__file__), 'prompts.json.example')

# 错误日志目录
ERROR_LOGS_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), 'error_logs')
if not os.path.exists(ERROR_LOGS_DIR):
    os.makedirs(ERROR_LOGS_DIR)

def save_error_log(error_type, request_data, response_data, error_message=None):
    """
    保存错误日志到JSON文件

    Args:
        error_type: 错误类型 (如 'generation_failed', 'api_error', 'safety_blocked')
        request_data: 请求数据字典
        response_data: API响应数据
        error_message: 可选的错误消息
    """
    try:
        # 生成带时间戳的文件名
        timestamp = datetime.now().strftime('%Y%m%d_%H%M%S_%f')
        filename = f"{error_type}_{timestamp}.json"
        filepath = os.path.join(ERROR_LOGS_DIR, filename)

        # 构建日志数据
        log_data = {
            'timestamp': datetime.now().isoformat(),
            'error_type': error_type,
            'error_message': mask_endpoint_ids(error_message),
            'request': redact_sensitive(request_data),
            'response': redact_sensitive(response_data)
        }

        # 保存到文件
        with open(filepath, 'w', encoding='utf-8') as f:
            json.dump(log_data, f, ensure_ascii=False, indent=2)

        print(f"Error log saved to: {filepath}")
        return filepath
    except Exception as e:
        print(f"Failed to save error log: {e}")
        return None

def load_prompts():
    """Load prompts from SQLite, importing the legacy JSON file once."""
    prompts = task_db.list_prompts()
    if prompts:
        return prompts

    source_file = PROMPTS_FILE if os.path.exists(PROMPTS_FILE) else PROMPTS_EXAMPLE_FILE
    if not os.path.exists(source_file):
        return []
    try:
        with open(source_file, 'r', encoding='utf-8') as f:
            legacy_prompts = json.load(f)
        task_db.import_prompts(legacy_prompts)
        return task_db.list_prompts()
    except Exception as e:
        print(f"Error importing prompts: {e}")
        return []

def image_to_base64(image):
    """将PIL Image转换为base64字符串"""
    buffered = io.BytesIO()
    image.save(buffered, format="PNG")
    return base64.b64encode(buffered.getvalue()).decode('utf-8')

def parse_api_error(response, response_data=None):
    """解析API错误并返回友好的错误信息"""
    status_code = response.status_code
    error_info = {
        'type': 'unknown',
        'message': '',
        'details': {},
        'user_message': ''
    }

    # 解析响应体中的错误信息
    if response_data is None and response.text:
        try:
            response_data = response.json()
        except:
            pass

    if isinstance(response_data, list) and len(response_data) == 1:
        response_data = response_data[0]

    error_obj = {}
    error_message = ''
    error_status = ''
    error_reasons = set()

    if response_data and isinstance(response_data, dict) and isinstance(response_data.get('error'), dict):
        error_obj = response_data['error']
        error_message = error_obj.get('message', '') or ''
        error_status = error_obj.get('status', '') or ''
        for detail in error_obj.get('details', []) or []:
            if isinstance(detail, dict) and detail.get('reason'):
                error_reasons.add(detail['reason'])

    # HTTP状态码错误
    if 'API_KEY_INVALID' in error_reasons or ('api key' in error_message.lower() and any(word in error_message.lower() for word in ('expired', 'invalid'))):
        error_info['type'] = 'unauthorized'
        error_info['user_message'] = 'API密钥无效或已过期，请更新对应 Provider 的 API Key'
    elif status_code == 400:
        error_info['type'] = 'bad_request'
        error_info['user_message'] = '请求参数错误，请检查输入内容'
    elif status_code == 401:
        error_info['type'] = 'unauthorized'
        error_info['user_message'] = 'API密钥无效或已过期，请联系管理员'
    elif status_code == 403:
        error_info['type'] = 'forbidden'
        error_info['user_message'] = '没有权限访问此API，请联系管理员'
    elif status_code == 404:
        error_info['type'] = 'not_found'
        error_info['user_message'] = 'API端点不存在，请联系管理员'
    elif status_code == 429:
        error_info['type'] = 'rate_limit'
        error_info['user_message'] = 'API调用次数已达上限，请稍后再试'
    elif status_code == 500:
        error_info['type'] = 'server_error'
        error_info['user_message'] = 'API服务器内部错误，请稍后再试'
    elif status_code == 503:
        error_info['type'] = 'service_unavailable'
        error_info['user_message'] = 'API服务暂时不可用，请稍后再试'
    else:
        error_info['user_message'] = f'API返回错误 (状态码: {status_code})'

    # 提取详细错误信息
    if response_data and isinstance(response_data, dict):
        if 'error' in response_data:
            if isinstance(error_obj, dict):
                error_info['message'] = mask_endpoint_ids(error_message)
                error_info['details']['code'] = error_obj.get('code', status_code)
                error_info['details']['status'] = error_status
                if error_reasons:
                    error_info['details']['reasons'] = sorted(error_reasons)

    return error_info

@app.route('/api/health', methods=['GET'])
def health():
    return jsonify({'status': 'ok', 'message': 'Server is running'})


@app.route('/api/live', methods=['GET'])
def live():
    return jsonify({'status': 'ok'})


@app.route('/api/ready', methods=['GET'])
def ready():
    try:
        database_ok = task_db.ping()
        disk = storage.storage_usage()
        worker = task_db.latest_worker_heartbeat()
        worker_ok = False
        if worker and worker.get('last_seen_at'):
            last_seen = datetime.fromisoformat(worker['last_seen_at'])
            if last_seen.tzinfo is None:
                last_seen = last_seen.replace(tzinfo=timezone.utc)
            worker_ok = (datetime.now(timezone.utc) - last_seen).total_seconds() < 30
        ready_status = database_ok and worker_ok
        return jsonify({
            'status': 'ready' if ready_status else 'not_ready',
            'database': database_ok,
            'disk_free_bytes': disk['free'],
            'worker_ok': worker_ok,
            'worker': worker,
        }), 200 if ready_status else 503
    except Exception as e:
        return jsonify({'status': 'not_ready', 'error': str(e)}), 503

# ==================== API Provider Switching ====================

@app.route('/api/provider', methods=['GET'])
def get_provider():
    """获取当前 API provider 信息"""
    current_provider = get_session_image_provider()
    return jsonify({
        'success': True,
        'current_provider': current_provider,
        'current_model': get_provider_default_model(current_provider, API_PROVIDERS.get(current_provider, {})),
        'providers': {
            'cupsy': {
                'name': 'Cupsy',
                'model': 'seedream-5.0-pro',
                'available': bool(get_provider_key('cupsy', API_PROVIDERS['cupsy'])),
                'managed_by_profiles': isinstance(API_PROVIDERS['cupsy'], profile_runtime.ProfileConfig) and API_PROVIDERS['cupsy'].has_db_source(),
            },
            'ark': {
                'name': 'BytePlus Ark',
                'model': API_PROVIDERS['ark'].get('model', ''),
                'capability_model': seedream55_capabilities.MODEL if seedream55_capabilities.enabled() else API_PROVIDERS['ark'].get('model', ''),
                'available': bool(API_PROVIDERS['ark'].get('api_key')),
                'managed_by_profiles': isinstance(API_PROVIDERS['ark'], profile_runtime.ProfileConfig) and API_PROVIDERS['ark'].has_db_source(),
            }
        }
    })

@app.route('/api/provider', methods=['POST'])
def switch_provider():
    """切换 API provider"""
    try:
        data = request.get_json()
        new_provider = data.get('provider')

        if new_provider not in API_PROVIDERS:
            return jsonify({
                'success': False,
                'error': 'Invalid provider. Must be "ark" or "cupsy"'
            }), 400

        if new_provider == 'ark':
            if not API_PROVIDERS.get('ark', {}).get('api_key'):
                return jsonify({
                    'success': False,
                    'error': 'Provider "ark" is not configured'
                }), 400
        elif not get_provider_key(new_provider, API_PROVIDERS[new_provider]):
            return jsonify({
                'success': False,
                'error': f'Provider "{new_provider}" is not configured'
            }), 400

        session['image_provider'] = new_provider
        current_api = API_PROVIDERS[new_provider]
        model_id = get_provider_default_model(new_provider, current_api)

        provider_names = {'ark': 'BytePlus Ark', 'cupsy': 'Cupsy'}
        provider_name = provider_names.get(new_provider, new_provider)

        return jsonify({
            'success': True,
            'message': f'Switched to {provider_name}',
            'provider': new_provider,
            'model': model_id
        })

    except Exception as e:
        return jsonify({
            'success': False,
            'error': str(e)
        }), 500

# ==================== Prompt Collection API ====================

@app.route('/api/prompts', methods=['GET'])
def get_prompts():
    """获取所有prompts"""
    try:
        prompts = load_prompts()
        return jsonify({'success': True, 'prompts': prompts})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/prompts', methods=['POST'])
def create_prompt():
    """创建新的prompt"""
    try:
        data = request.json
        text = data.get('text')

        if not text or not text.strip():
            return jsonify({'success': False, 'error': 'Prompt text is required'}), 400
        if not encodable(text):
            return jsonify({'success': False, 'error': f'提示词{BROKEN_TEXT}'}), 400

        new_prompt = task_db.create_prompt(
            text.strip(),
            created_at=task_db.utcnow(),
        )
        return jsonify({'success': True, 'prompt': new_prompt})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/prompts/<int:prompt_id>', methods=['PUT'])
def update_prompt(prompt_id):
    """更新prompt"""
    try:
        data = request.json
        new_text = data.get('text')

        if not new_text or not new_text.strip():
            return jsonify({'success': False, 'error': 'Prompt text is required'}), 400
        if not encodable(new_text):
            return jsonify({'success': False, 'error': f'提示词{BROKEN_TEXT}'}), 400

        if not task_db.update_prompt(prompt_id, new_text.strip()):
            return jsonify({'success': False, 'error': 'Prompt not found'}), 404
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500

@app.route('/api/prompts/<int:prompt_id>', methods=['DELETE'])
def delete_prompt(prompt_id):
    """删除prompt"""
    try:
        if not task_db.delete_prompt(prompt_id):
            return jsonify({'success': False, 'error': 'Prompt not found'}), 404
        return jsonify({'success': True})
    except Exception as e:
        return jsonify({'success': False, 'error': str(e)}), 500


ARK_SEEDREAM_PRO_MAX_REFERENCES = 10
ARK_SEEDREAM_PRO_MIN_PIXELS = 1280 * 720
ARK_SEEDREAM_PRO_MAX_PIXELS = 4_624_220
ARK_SEEDREAM_55_MAX_PIXELS = 2880 * 2880
ARK_SEEDREAM_PRO_MIN_RATIO = 1 / 16
ARK_SEEDREAM_PRO_MAX_RATIO = 16
ARK_SEEDREAM_PRO_SIZE_MAP = {
    '1K': {
        '1:1': '1024x1024', '4:3': '1152x864', '3:4': '864x1152',
        '16:9': '1424x800', '9:16': '800x1424', '3:2': '1248x832',
        '2:3': '832x1248', '21:9': '1568x672',
    },
    '2K': {
        '1:1': '2048x2048', '4:3': '2368x1776', '3:4': '1776x2368',
        '16:9': '2816x1584', '9:16': '1584x2816', '3:2': '2496x1664',
        '2:3': '1664x2496', '21:9': '3136x1344',
    },
}
ARK_SEEDREAM_OUTPUT_MIMES = {'png': 'image/png', 'jpeg': 'image/jpeg'}
CUPSY_SEEDREAM_SIZE_MAP = {
    '1K': {'1:1': '1024x1024', '4:3': '1152x864', '3:4': '864x1152', '16:9': '1280x720', '9:16': '720x1280'},
    '2K': {'1:1': '2048x2048', '4:3': '2304x1728', '3:4': '1728x2304', '16:9': '2560x1440', '9:16': '1440x2560'},
}


def resolve_seedream_pro_size(aspect_ratio, resolution, custom_width=None, custom_height=None, seedream55=False):
    aspect_ratio = str(aspect_ratio or '1:1').strip().lower()
    if aspect_ratio != 'custom':
        resolution = str(resolution or '1K').strip().upper()
        if seedream55 and resolution in seedream55_capabilities.SIZE_MAP:
            sizes = seedream55_capabilities.SIZE_MAP[resolution]
            if aspect_ratio == 'auto':
                if resolution == '4K': raise ValueError(seedream55_capabilities.AUTO_4K_ERROR)
                return resolution
            if aspect_ratio not in sizes: raise ValueError('Seedream 5.5 不支持当前比例')
            return sizes[aspect_ratio]
        if resolution not in ARK_SEEDREAM_PRO_SIZE_MAP:
            raise ValueError('Seedream 5.0 Pro 仅支持 1K 或 2K')
        if aspect_ratio == 'auto':
            return resolution
        size = ARK_SEEDREAM_PRO_SIZE_MAP[resolution].get(aspect_ratio)
        if not size:
            raise ValueError(f'Seedream 5.0 Pro 不支持当前比例: {aspect_ratio}')
        return size

    try:
        width = int(custom_width)
        height = int(custom_height)
    except (TypeError, ValueError):
        raise ValueError('自定义宽度和高度必须是正整数') from None
    if width <= 0 or height <= 0:
        raise ValueError('自定义宽度和高度必须是正整数')
    if width % 16 or height % 16:
        raise ValueError('自定义宽度和高度必须是 16 的倍数')
    pixels = width * height
    max_pixels = ARK_SEEDREAM_55_MAX_PIXELS if seedream55 else ARK_SEEDREAM_PRO_MAX_PIXELS
    if not ARK_SEEDREAM_PRO_MIN_PIXELS <= pixels <= max_pixels:
        raise ValueError(f'自定义尺寸总像素必须在 921600 到 {max_pixels} 之间')
    ratio = width / height
    if not ARK_SEEDREAM_PRO_MIN_RATIO <= ratio <= ARK_SEEDREAM_PRO_MAX_RATIO:
        raise ValueError('自定义尺寸宽高比必须在 1:16 到 16:1 之间')
    return f'{width}x{height}'


def _generate_ark_image(
    prompt, aspect_ratio, resolution, parts, output_format='png', watermark=False,
    provider_config=None, model_id=None, custom_width=None, custom_height=None,
    background=None, layer_decomposition=False, defer_download=False, seedream55=False, layer_decomposition_options=None,
):
    """调用 BytePlus Ark Seedream 5.0 Pro API 生成单张图片。"""
    ark_cfg = provider_config or API_PROVIDERS.get('ark', {})
    api_key = ark_cfg.get('api_key', '')
    endpoint = ark_cfg.get('endpoint', '').rstrip('/')
    model = model_id or ark_cfg.get('model') or seedream55_capabilities.MODEL_50_PRO
    if model.lower() in seedream55_capabilities.PRO_ALIASES:
        model = seedream55_capabilities.ARK_MODEL_50_PRO
    upload_timeout, request_timeout = resolve_ark_timeouts(ark_cfg)
    resolution = str(resolution or '1K').upper()
    output_format = str(output_format or 'png').lower()

    if layer_decomposition:
        size = str(resolution or 'auto')
        if size.lower() == 'auto':
            size = 'auto'
        else:
            size = size.upper()
        if size not in {'auto', '1K', '1.5K', '2K'}:
            return jsonify({'success': False, 'error': '图层分解分辨率仅支持 Auto、1K、1.5K 或 2K', 'error_type': 'invalid_size'}), 400
    else:
        try:
            size = resolve_seedream_pro_size(aspect_ratio, resolution, custom_width, custom_height, seedream55=seedream55)
        except ValueError as error:
            return jsonify({'success': False, 'error': str(error), 'error_type': 'invalid_size'}), 400
    if output_format not in ARK_SEEDREAM_OUTPUT_MIMES:
        return jsonify({'success': False, 'error': '输出格式仅支持 png 或 jpeg', 'error_type': 'invalid_output_format'}), 400

    body = {
        'model': model,
        'prompt': prompt,
        'size': size,
        # Keep the long-running generation response small; the worker downloads
        # the short-lived Ark URL immediately after generation completes.
        'response_format': 'url',
        'watermark': bool(watermark),
        'output_format': output_format,
    }
    if layer_decomposition:
        body['layer_decomposition'] = True
        if layer_decomposition_options is not None:
            body['layer_decomposition_options'] = layer_decomposition_options
    if background in {'transparent', 'opaque'} or (seedream55 and background == 'auto' and not layer_decomposition):
        body['background'] = background

    # 参考图（取 parts 中的 inlineData）
    ref_images = [
        (p['inlineData'].get('mimeType') or 'image/png', p['inlineData']['data'])
        for p in parts if 'inlineData' in p
    ]
    if len(ref_images) > ARK_SEEDREAM_PRO_MAX_REFERENCES:
        return jsonify({'success': False, 'error': 'Seedream 5.0 Pro 最多支持10张参考图', 'error_type': 'too_many_images'}), 400
    if layer_decomposition and len(ref_images) != 1:
        return jsonify({'success': False, 'error': '图层分解必须且只能使用一张源图片', 'error_type': 'invalid_image_count'}), 400
    if len(ref_images) == 1:
        body['image'] = f"data:{ref_images[0][0]};base64,{ref_images[0][1]}"
    elif len(ref_images) > 1:
        body['image'] = [f"data:{mime};base64,{data}" for mime, data in ref_images]

    url = f'{endpoint}/api/v3/images/generations'
    headers = {'Content-Type': 'application/json', 'Authorization': f'Bearer {api_key}'}

    print(f'Using API: ARK, URL: {url}, Model: {model}, Size: {size}')

    req_info = {
        'prompt': prompt, 'aspect_ratio': aspect_ratio, 'resolution': resolution,
        'size': size, 'output_format': output_format, 'watermark': bool(watermark),
        'response_format': body['response_format'],
        'reference_count': len(ref_images),
        'reference_base64_bytes': sum(len(data) for _mime, data in ref_images),
        'background': background,
        'layer_decomposition': bool(layer_decomposition),
    }

    try:
        _mark_provider_dispatch()
        response = HTTP.post(url, headers=headers, json=body, timeout=(upload_timeout, request_timeout))
    except requests.exceptions.ConnectTimeout as e:
        save_error_log('ark_request_error', req_info, {}, str(e))
        return jsonify({
            'success': False,
            'error': '连接 Ark API 超时，请求尚未提交；任务已结束，可直接重试',
            'error_type': 'connect_timeout',
            'retryable': True,
            'error_details': {'message': str(e), 'timeout_seconds': upload_timeout},
        }), 503
    except requests.exceptions.ReadTimeout as e:
        save_error_log('ark_request_timeout', req_info, {}, str(e))
        return jsonify({
            'success': False,
            'error': f'Ark 在 {request_timeout} 秒内未返回，任务结果未知；为避免重复提交，系统未自动重试',
            'error_type': 'upstream_timeout',
            'retryable': False,
            'result_unknown': True,
            'error_details': {
                'message': '请求已经发出，但没有及时收到响应。请先在 Ark 控制台确认任务结果，再决定是否重新生成。',
                'timeout_seconds': request_timeout,
            },
        }), 504
    except requests.exceptions.RequestException as e:
        save_error_log('ark_request_error', req_info, {}, str(e))
        if 'write operation timed out' in str(e).lower():
            return jsonify({
                'success': False,
                'error': f'Ark 请求体在 {upload_timeout} 秒内未上传完成，任务结果未知；系统未自动重试',
                'error_type': 'upload_timeout',
                'retryable': False,
                'result_unknown': True,
                'error_details': {
                    'message': '参考素材上传到 Ark 时连接过慢。请确认 Ark 控制台结果后再决定是否重新生成。',
                    'timeout_seconds': upload_timeout,
                },
            }), 504
        if not _request_not_sent(e):
            return jsonify({
                'success': False,
                'error': f'Ark API 请求可能已发出、结果未知（{e}）；为避免重复计费，系统未自动重试，请先到Provider核实',
                'error_type': 'request_error_unknown',
                'retryable': False,
                'result_unknown': True,
            }), 502
        return jsonify({
            'success': False,
            'error': f'Ark API 网络请求失败: {e}',
            'error_type': 'request_error',
            'retryable': False,
        }), 502
    except Exception as e:
        # Non-requests error raised from inside the POST: whether bytes left cannot be proven.
        save_error_log('ark_request_error', req_info, {}, str(e))
        return jsonify({
            'success': False,
            'error': f'Ark API 请求可能已发出、结果未知（{e}）；为避免重复计费，系统未自动重试，请先到Provider核实',
            'error_type': 'request_error_unknown',
            'retryable': False,
            'result_unknown': True,
        }), 500

    resp_data = response.json() if response.text else {}

    if response.status_code != 200:
        err_msg = resp_data.get('error', {}).get('message', f'Ark API 错误 {response.status_code}') if isinstance(resp_data.get('error'), dict) else resp_data.get('error', f'Ark API 错误 {response.status_code}')
        err_msg = mask_endpoint_ids(err_msg)  # EP-MASK-20261115
        save_error_log('ark_api_error', req_info, resp_data, err_msg)
        return jsonify({
            'success': False,
            'error': err_msg,
            'error_type': 'api_error',
            'retryable': response.status_code == 429,
        }), response.status_code

    if layer_decomposition and any(item.get('error') for item in resp_data.get('data', [])):
        return {'success':False, 'error':'Provider部分图层生成失败，未发布不完整版本', 'retryable':False}, 502

    # 解析返回的图片
    images = []
    items = []
    source_urls = []
    for item in resp_data.get('data', []):
        if 'error' in item:
            continue
        item_format = str(item.get('output_format') or output_format).lower()
        mime_type = ARK_SEEDREAM_OUTPUT_MIMES.get(item_format, ARK_SEEDREAM_OUTPUT_MIMES[output_format])
        if item.get('b64_json'):
            data_url = f"data:{mime_type};base64,{item['b64_json']}"
            images.append(data_url)
            items.append({**item, 'data_url': data_url, 'source_url': None})
        elif item.get('url'):
            source_url = str(item['url'])
            if defer_download:
                if source_url.startswith(('https://', 'http://')):
                    source = {'url': source_url, 'mime_type': mime_type}
                    images.append(source)
                    items.append({**item, 'image_source': source, 'source_url': source_url})
                    source_urls.append(source_url)
                continue
            try:
                img_resp = HTTP.get(source_url, timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT)))
                if img_resp.status_code == 200:
                    b64 = base64.b64encode(img_resp.content).decode('utf-8')
                    response_mime = img_resp.headers.get('Content-Type', '').split(';', 1)[0]
                    data_url = f"data:{response_mime or mime_type};base64,{b64}"
                    images.append(data_url)
                    items.append({**item, 'data_url': data_url, 'source_url': source_url})
                    if source_url.startswith(('https://', 'http://')):
                        source_urls.append(source_url)
            except Exception:
                pass

    if not images:
        save_error_log('ark_generation_failed', req_info, resp_data, '未能生成图片')
        return jsonify({'success': False, 'error': '未能生成图片', 'error_type': 'generation_failed'}), 500

    return {
        'success': True,
        'images': images,
        'items': items,
        'source_urls': source_urls,
        'output_format': output_format,
    }, 200


def _response_payload(response):
    if isinstance(response, tuple):
        response_obj, status_code = response
    else:
        response_obj, status_code = response, 200
    if isinstance(response_obj, dict):
        return response_obj, status_code
    return response_obj.get_json(), status_code


def _save_generated_image(source, output_dir, stem):
    """Preserve provider bytes; only use Base64 for providers returning inline data."""
    temporary = os.path.join(output_dir, f'.{stem}-{uuid.uuid4().hex}.download')
    try:
        if isinstance(source, str) and source.startswith('data:'):
            storage.save_data_url(source, temporary)
        elif isinstance(source, dict) and source.get('url'):
            headers = _cupsy_headers(settings=_cupsy_image_settings()) if source.get('cupsy_authenticated') else {}
            with HTTP.get(source['url'], headers=headers, timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT)), stream=True) as download:
                download.raise_for_status()
                storage.stream_response_to_file(download, temporary)
        else:
            raise ValueError('无效的生成图片来源')
        with Image.open(temporary) as image:
            image_format = image.format
            image.verify()
        if image_format not in {'PNG', 'JPEG'}:
            raise ValueError('端点返回了不支持的图片格式')
        extension = 'png' if image_format == 'PNG' else 'jpg'
        path = os.path.join(output_dir, f'{stem}.{extension}')
        os.replace(temporary, path)
        return path, 'image/png' if extension == 'png' else 'image/jpeg'
    finally:
        if os.path.exists(temporary):
            os.remove(temporary)


TASK_STAGE_UPLOADING = 'uploading'
TASK_STAGE_QUEUED = 'queued'
TASK_STAGE_GENERATING = 'generating'
TASK_STAGE_DOWNLOADING = task_db.TASK_STAGE_DOWNLOADING
_PROCESSING_STAGES = frozenset({
    TASK_STAGE_UPLOADING, TASK_STAGE_QUEUED, TASK_STAGE_GENERATING, TASK_STAGE_DOWNLOADING,
})


def _set_task_processing_stage(task_id, stage):
    """V24-W3-STAGE-ETA-20261121: mark an in-flight sub-stage while status is 'processing'.

    Never alters status, attempts, leases or billing-boundary state.
    """
    if stage is not None and stage not in _PROCESSING_STAGES:
        raise ValueError(f'unknown task stage: {stage}')
    if stage == TASK_STAGE_DOWNLOADING:
        return task_db.set_task_stage(task_id, stage)
    cursor = task_db.get_db().execute(
        '''UPDATE tasks SET stage = ?, updated_at = ?
           WHERE id = ? AND deleted_at IS NULL AND status = 'processing' ''',
        (stage, task_db.utcnow(), task_id),
    )
    task_db.get_db().commit()
    return cursor.rowcount > 0


@profile_runtime.task_context
def execute_image_task(task_id):
    """Execute one persisted image task and store only lightweight result metadata."""
    reset_provider_dispatch()
    task = task_db.get_task(task_id)
    if not task:
        return {'success': False, 'error': '任务不存在'}, 404
    if task_db.cancellation_requested(task_id):
        task_db.finalize_task_cancel(task_id)
        return {'success': False, 'cancelled': True, 'error': '任务已取消', 'task_id': task_id}, 409

    params = task.get('params') or {}
    requested_provider = task.get('provider') or params.get('provider')
    if requested_provider not in API_PROVIDERS:
        # Unsupported providers must fail visibly, never fall back to another account.
        message = f'不支持的图片 provider: {requested_provider}'
        task_db.fail_task(task_id, message, {'error_type': 'provider_unavailable'})
        return {'success': False, 'error': message, 'error_type': 'provider_unavailable', 'retryable': False, 'task_id': task_id}, 400
    provider, provider_config = get_image_provider_config(requested_provider)
    model_id = params.get('model') or get_provider_default_model(provider, provider_config)
    output_dir = task.get('output_dir') or storage.task_output_dir('image', task_id)
    input_assets = [
        asset for asset in task_db.list_assets(task_id)
        if asset['kind'] == 'input_image' and os.path.isfile(asset['path'])
    ]
    input_assets.sort(key=storage.reference_asset_sort_key)

    parts = []
    local_refs = []
    if input_assets:
        _set_task_processing_stage(task_id, TASK_STAGE_UPLOADING)
    for asset in input_assets:
        if provider != 'cupsy':
            with open(asset['path'], 'rb') as handle:
                encoded = base64.b64encode(handle.read()).decode('utf-8')
            parts.append({'inlineData': {'mimeType': asset.get('mime_type') or 'image/png', 'data': encoded}})
        local_refs.append(f'/api/tasks/{task_id}/file/{os.path.basename(asset["path"])}')
    parts.append({'text': task.get('prompt') or ''})

    try:
        if provider == 'cupsy':
            response = _generate_cupsy_image(task)
        else:
            _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
            response = _generate_ark_image(
                task.get('prompt') or '',
                params.get('aspect_ratio', '1:1'),
                params.get('resolution', '1K'),
                parts,
                params.get('output_format', 'png'),
                bool(params.get('watermark', False)),
                provider_config,
                model_id,
                params.get('custom_width'),
                params.get('custom_height'),
                params.get('background'),
                defer_download=True,
                seedream55=params.get('seedream55', False),
            )
        response_data, status_code = _response_payload(response)
    except Exception as e:
        if provider in task_db.NON_IDEMPOTENT_PROVIDERS and provider_dispatch_started():
            # The POST may already have reached the provider; never let the worker resubmit it.
            message = task_db.worker_exception_error(e)
            task_db.fail_task_result_unknown(task_id, message, 'worker_exception')
            return {
                'success': False, 'error': message, 'error_type': 'worker_exception',
                'retryable': False, 'result_unknown': True, 'task_id': task_id,
            }, 500
        task_db.fail_task(task_id, str(e))
        return {'success': False, 'error': str(e), 'error_type': 'request_error', 'task_id': task_id}, 500

    if task_db.cancellation_requested(task_id):
        task_db.finalize_task_cancel(task_id)
        return {'success': False, 'cancelled': True, 'error': '任务已取消', 'task_id': task_id}, 409

    if response_data.get('pending'):
        return response_data, status_code
    if not response_data.get('success'):
        error_result = {
            'error_type': response_data.get('error_type'),
            'error_details': response_data.get('error_details'),
            'result_unknown': bool(response_data.get('result_unknown', False)),
        }
        task_db.fail_task(task_id, mask_endpoint_ids(response_data.get('error', '图片生成失败')), error_result)
        response_data['task_id'] = task_id
        return response_data, status_code

    local_images = []
    local_thumbnails = []
    _set_task_processing_stage(task_id, TASK_STAGE_DOWNLOADING)
    for index, image_source in enumerate(response_data.get('images') or []):
        if task_db.cancellation_requested(task_id):
            storage.remove_task_output_files(task_id)
            task_db.finalize_task_cancel(task_id)
            return {'success': False, 'cancelled': True, 'error': '任务已取消', 'task_id': task_id}, 409
        try:
            path, mime_type = _save_generated_image(image_source, output_dir, f'image_{index}')
        except (requests.RequestException, OSError, ValueError) as error:
            if provider == 'cupsy' and isinstance(error, requests.RequestException):
                return {'pending': True, 'retry_after': 15, 'error': f'生成图片下载失败: {error}'}, 202
            task_db.fail_task(task_id, f'生成图片保存失败: {error}', {'source_urls': response_data.get('source_urls', [])})
            return {'success': False, 'retryable': False, 'error': '生成图片保存失败'}, 502
        filename = os.path.basename(path)
        storage.register_file(task_id, 'output_image', path, mime_type)
        local_images.append(f'/api/tasks/{task_id}/file/{filename}')
        thumbnail_name = f'thumb_{index}.webp'
        thumbnail_path = os.path.join(output_dir, thumbnail_name)
        try:
            storage.create_image_thumbnail(path, thumbnail_path)
            storage.register_file(task_id, 'output_thumbnail', thumbnail_path, 'image/webp')
            local_thumbnails.append(f'/api/tasks/{task_id}/file/{thumbnail_name}')
        except (OSError, ValueError):
            app.logger.warning('thumbnail_generation_failed task_id=%s file=%s', task_id, filename)

    if not local_images:
        task_db.fail_task(task_id, '未能保存生成图片')
        return {'success': False, 'error': '未能保存生成图片', 'error_type': 'generation_failed', 'task_id': task_id}, 500

    result = {
        'local_images': local_images,
        'local_thumbnails': local_thumbnails,
        'local_refs': local_refs,
        'source_urls': [
            url for url in (response_data.get('source_urls') or [])
            if isinstance(url, str) and url.startswith(('https://', 'http://'))
        ],
        'output_format': response_data.get('output_format', params.get('output_format', 'png')),
    }
    if not task_db.complete_task(task_id, result, output_dir):
        storage.remove_task_output_files(task_id)
        task_db.finalize_task_cancel(task_id)
        return {'success': False, 'cancelled': True, 'error': '任务已取消', 'task_id': task_id}, 409

    payload = {
        'success': True,
        'images': local_images,
        'task_id': task_id,
    }
    return payload, 200


@profile_runtime.task_context
def execute_layer_task(task_id):
    """Run one Seedream layer-decomposition task and initialize its studio document."""
    reset_provider_dispatch()
    task = task_db.get_task(task_id)
    if not task:
        return {'success': False, 'error': '图层任务不存在'}, 404
    params = task.get('params') or {}
    project_id = params.get('project_id')
    assets = [asset for asset in task_db.list_assets(task_id) if asset['kind'] == 'input_image']
    if len(assets) != 1 or not os.path.isfile(assets[0]['path']):
        task_db.fail_task(task_id, '图层分解源图片不存在')
        return {'success': False, 'error': '图层分解源图片不存在'}, 400

    _set_task_processing_stage(task_id, TASK_STAGE_UPLOADING)
    with open(assets[0]['path'], 'rb') as handle:
        encoded = base64.b64encode(handle.read()).decode('utf-8')
    parts = [{'inlineData': {'mimeType': assets[0].get('mime_type') or 'image/png', 'data': encoded}}]
    selected_profile = profile_runtime.load_selection(params)
    with profile_runtime.profile_scope(selected_profile):
        _provider, provider_config = get_layer_provider_config(selected_profile)
        _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
        response = _generate_ark_image(
            task.get('prompt') or '', 'auto', params.get('size', 'auto'), parts,
            params.get('output_format', 'png'), False, provider_config,
            params.get('model'), layer_decomposition=True, defer_download=True,
            layer_decomposition_options=params.get('layer_decomposition_options'),
        )
    response_data, status_code = _response_payload(response)
    if not response_data.get('success'):
        task_db.fail_task_merging_result(task_id, response_data.get('error', '图层分解失败'), {
            'error_type': response_data.get('error_type'),
            'error_details': response_data.get('error_details'),
            'result_unknown': bool(response_data.get('result_unknown', False)),
        })
        response_data['task_id'] = task_id
        return response_data, status_code

    output_dir = task.get('output_dir') or storage.task_output_dir('layer', task_id)
    provider_items = response_data.get('items') or [
        {'data_url': data_url, 'z_index': index}
        for index, data_url in enumerate(response_data.get('images') or [])
    ]
    if len(provider_items) > params.get('layer_decomposition_options', {}).get('max_images', 100):
        task_db.fail_task(task_id, 'Provider输出数量超过请求上限')
        return {'success':False, 'error':'Provider输出数量超过请求上限'}, 502
    recognitions = [layer_options.recognition(item.get('text_recognition')) for item in provider_items]
    if len(json.dumps(recognitions).encode()) > 8 * 1024 * 1024:
        task_db.fail_task(task_id, 'OCR元数据总量超过8MB限制')
        return {'success':False,'error':'OCR元数据总量超过8MB限制'}, 502
    saved = []
    _set_task_processing_stage(task_id, TASK_STAGE_DOWNLOADING)
    provider_items = sorted(provider_items, key=lambda value: int(value.get('z_index') or 0))
    for index, item in enumerate(provider_items):
        image_source = item.get('image_source') or item.get('data_url')
        if not image_source:
            continue
        z_index = int(item.get('z_index', index) or 0)
        is_base = z_index == 0
        item_format = str(item.get('output_format') or ('png' if not is_base else params.get('output_format', 'png'))).lower()
        extension = 'jpg' if item_format in {'jpg', 'jpeg'} else 'png'
        mime_type = 'image/jpeg' if extension == 'jpg' else 'image/png'
        path, mime_type = _save_generated_image(image_source, output_dir, 'base' if is_base else f'layer_{z_index:02d}')
        filename = os.path.basename(path)
        storage.register_file(task_id, 'output_image', path, mime_type)
        metadata = storage.inspect_image(path)
        thumbnail_name = 'base_thumb.webp' if is_base else f'layer_{z_index:02d}_thumb.webp'
        thumbnail_path = os.path.join(output_dir, thumbnail_name)
        storage.create_image_thumbnail(path, thumbnail_path, max_size=320)
        storage.register_file(task_id, 'output_thumbnail', thumbnail_path, 'image/webp')
        saved.append({
            'z_index': z_index,
            'name': item.get('name') or ('基础图' if is_base else f'图层 {z_index}'),
            'description': item.get('description') or '',
            'bounding_box': item.get('bounding_box'),
            'text_recognition': layer_options.recognition(item.get('text_recognition')),
            'size': item.get('size') or f'{metadata["width"]}x{metadata["height"]}',
            'output_format': item_format,
            'local_url': f'/api/tasks/{task_id}/file/{filename}',
            'thumbnail_url': f'/api/tasks/{task_id}/file/{thumbnail_name}',
            'source_url': item.get('source_url'),
            'width': metadata['width'],
            'height': metadata['height'],
        })
    if not saved or not any(item['z_index'] == 0 for item in saved):
        task_db.fail_task(task_id, 'Ark 未返回有效的基础图')
        return {'success': False, 'error': 'Ark 未返回有效的基础图'}, 500

    saved.sort(key=lambda item: item['z_index'])
    base_item = next(item for item in saved if item['z_index'] == 0)
    canvas_width, canvas_height = base_item['width'], base_item['height']
    document_layers = []
    for item in saved:
        bounds = (item.get('bounding_box') or {}).get('absolute')
        if not isinstance(bounds, list) or len(bounds) != 4:
            bounds = [0, 0, canvas_width, canvas_height]
        left, top, right, bottom = [int(value) for value in bounds]
        document_layers.append({
            'id': f'{task_id}:{item["z_index"]}', **item,
            'x': left, 'y': top,
            'display_width': max(1, right - left),
            'display_height': max(1, bottom - top),
            'rotation': 0, 'opacity': 1, 'visible': True,
            'locked': item['z_index'] == 0,
        })
    result = {
        'project_id': project_id,
        'base_image': base_item['local_url'],
        'local_images': [base_item['local_url']],
        'local_thumbnails': [base_item['thumbnail_url']],
        'layers': [item for item in saved if item['z_index'] != 0],
        'source_urls': response_data.get('source_urls') or [],
    }
    document = {
        'canvas': {'width': canvas_width, 'height': canvas_height, 'background': 'transparent'},
        'layers': document_layers,
        'selected_layer_id': document_layers[-1]['id'] if document_layers else None,
        'task_id': task_id,
    }
    if not task_db.complete_task(task_id, result, output_dir):
        storage.remove_task_output_files(task_id)
        task_db.finalize_task_cancel(task_id)
        return {'success': False, 'cancelled': True, 'error': '任务已取消'}, 409
    task_db.add_layer_revision(
        int(project_id), task_id, task.get('prompt') or '', params.get('size', 'auto'), result, document,
    )
    return {'success': True, 'task_id': task_id, 'project_id': project_id, 'result': result}, 200


def _validate_layer_source(metadata, size_bytes):
    if metadata.get('format') not in {'png', 'jpeg'}:
        raise ValueError('图层分解源图片仅支持 PNG 或 JPEG')
    if size_bytes > 30 * 1024 * 1024:
        raise ValueError('图层分解源图片不能超过 30 MB')
    if not 512 * 512 <= int(metadata.get('pixels') or 0) <= 6000 * 6000:
        raise ValueError('图层分解源图片总像素必须在 512×512 到 6000×6000 之间')
    ratio = metadata['width'] / metadata['height']
    if not 1 / 16 <= ratio <= 16:
        raise ValueError('图层分解源图片宽高比必须在 1:16 到 16:1 之间')


def _media_error_response(error):
    payload = {'success': False, 'error': str(error), 'code': error.code}
    if hasattr(error, 'media'):
        payload['media'] = error.media
    return jsonify(payload), error.status


def _snapshot_layer_source(src_path, target_path):
    """Create an isolated snapshot (hard link for PNG, normalized PNG copy for JPEG) atomically.

    Always replaces via a temp path so an existing hard-linked inode in the media library
    is never modified in place.
    """
    os.makedirs(os.path.dirname(target_path), exist_ok=True)
    temp_path = f'{target_path}.{uuid.uuid4().hex}.tmp'
    try:
        if os.path.splitext(src_path)[1].lower() == '.png' and not storage.needs_exif_transpose(src_path):
            try:
                os.link(src_path, temp_path)
            except OSError:
                shutil.copy2(src_path, temp_path)
        else:
            storage.save_image_file(src_path, temp_path)
        os.replace(temp_path, target_path)
        return target_path
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


def _resolve_layer_media_source(source_media_id):
    import media_library
    media_row, src_path = media_library.resolve_image_media(source_media_id)
    size_bytes = src_path.stat().st_size
    metadata = storage.inspect_image(str(src_path))
    _validate_layer_source(metadata, size_bytes)
    return media_row, src_path, metadata, size_bytes


def _sanitize_library_filename(name, default_stem, default_ext='.png'):
    raw = str(name or '').strip()
    cleaned = re.sub(r'[/\\\x00-\x1f]+', '_', raw).strip(' .')
    if not cleaned:
        cleaned = re.sub(r'[/\\\x00-\x1f]+', '_', str(default_stem or 'layer')).strip(' .') or 'layer'
    if not os.path.splitext(cleaned)[1]:
        cleaned = f'{cleaned}{default_ext}'
    return cleaned[:240]


_CANVAS_CTX_ID_RE = re.compile(r'^[A-Za-z0-9_-]{1,128}$')


def _resolve_layer_profile(raw_profile_id):
    """Validate an explicit BytePlus Ark image profile for layer decomposition.

    Returns None when omitted (preserving legacy default behavior). Never silently falls back
    to another paid account when an explicit profile_id is invalid, disabled, or deleted.
    """
    if raw_profile_id is None or raw_profile_id == '':
        return None
    import provider_profiles
    if not isinstance(raw_profile_id, str) or not re.fullmatch(r'[0-9a-f]{32}', raw_profile_id):
        raise provider_profiles.ProfileError('图层接口配置标识无效', 400)
    try:
        profile = provider_profiles.load_profile(raw_profile_id, kind='image', require_enabled=True)
    except provider_profiles.ProfileError as error:
        if error.status == 404:
            raise provider_profiles.ProfileError('所选接口配置不存在或已删除，请重新选择', 409)
        raise
    if profile.get('adapter') != 'ark':
        raise provider_profiles.ProfileError('图层分解仅支持 BytePlus Ark 图像接口配置', 400)
    return profile


def _extract_canvas_context(fields):
    """Extract optional canvas attribution ids (project/workflow/node) from layer creation payload."""
    if not hasattr(fields, 'get'):
        return {}
    nested = fields.get('canvas_context')
    if nested is not None and not isinstance(nested, dict):
        raise ValueError('画布来源上下文必须为对象')
    nested = nested or {}
    raw_values = {
        'canvas_project_id': fields.get('canvas_project_id') or nested.get('project_id') or nested.get('projectId'),
        'canvas_workflow_id': fields.get('canvas_workflow_id') or nested.get('workflow_id') or nested.get('workflowId'),
        'canvas_node_id': fields.get('canvas_node_id') or nested.get('node_id') or nested.get('nodeId'),
    }
    cleaned = {}
    for key, value in raw_values.items():
        if value is None or value == '':
            continue
        if not isinstance(value, str) or not _CANVAS_CTX_ID_RE.fullmatch(value.strip()):
            raise ValueError(f'{key} 格式无效')
        cleaned[key] = value.strip()
    if cleaned.get('canvas_workflow_id') and not cleaned.get('canvas_project_id'):
        import canvas_store
        try:
            wf = canvas_store.workflow(cleaned['canvas_workflow_id'])
            if wf and wf.get('project_id'):
                cleaned['canvas_project_id'] = wf['project_id']
        except canvas_store.CanvasError:
            pass
    return cleaned


def _preserved_canvas_context(source_metadata):
    if not isinstance(source_metadata, dict):
        return {}
    return {
        key: source_metadata[key]
        for key in ('canvas_project_id', 'canvas_workflow_id', 'canvas_node_id')
        if isinstance(source_metadata.get(key), str) and source_metadata[key]
    }


def _queue_layer_task(project, prompt, size, options_data=None, profile=None):
    normalized_size = 'auto' if str(size).lower() == 'auto' else str(size).upper()
    if normalized_size not in {'auto', '1K', '1.5K', '2K'}:
        raise ValueError('图层分解分辨率仅支持 Auto、1K、1.5K 或 2K')
    active_profile = profile if profile is not None else profile_runtime.current_profile()
    if active_profile is not None and active_profile.get('adapter') != 'ark':
        active_profile = None
    with profile_runtime.profile_scope(active_profile):
        provider, provider_config = get_layer_provider_config(active_profile)
        if not get_provider_key(provider, provider_config):
            raise ValueError('Ark 未配置 API Key')
        model = get_provider_default_model(provider, provider_config)
        options = layer_options.options(options_data or {}, model)
        task_params = {
            'project_id': project['id'], 'size': normalized_size,
            'output_format': 'png', 'provider': 'ark',
            'model': model,
            'layer_decomposition': True,
            **({'layer_decomposition_options': options} if options else {}),
        }
        if active_profile is not None:
            task_params['profile_id'] = active_profile['id']
            task_params['profile_revision'] = active_profile['revision']
        source_meta = project.get('source_metadata') or {}
        canvas_workflow_id = source_meta.get('canvas_workflow_id')
        if isinstance(canvas_workflow_id, str) and canvas_workflow_id:
            import canvas_store
            try:
                canvas_store.workflow(canvas_workflow_id)
                task_params['canvas_workflow_id'] = canvas_workflow_id
                canvas_node_id = source_meta.get('canvas_node_id')
                if isinstance(canvas_node_id, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,80}', canvas_node_id):
                    task_params['canvas_node_id'] = canvas_node_id
            except canvas_store.CanvasError:
                pass
        task_id = task_db.create_task(
            'layer', prompt or '', task_params, provider='ark', status='preparing',
        )
    output_dir = storage.task_output_dir('layer', task_id)
    source_path = os.path.join(output_dir, 'source.png')
    storage.clone_workspace_image(project['source_path'], source_path)
    storage.register_file(task_id, 'input_image', source_path, 'image/png')
    # Per-layer price basis snapshot (layer count is only known after the run); best effort.
    cost_estimate.store_snapshot(task_id)
    task_db.update_task(task_id, output_dir=output_dir, status='pending', next_run_at=task_db.utcnow())
    task_db.update_layer_project(project['id'], current_task_id=task_id)
    return task_id


def _group_run_guard():
    """GROUP-RUN B4: refuse a manual generation of a node owned by an active group run.

    Only the run's own server-internal submission passes: the contextvar set by
    canvas_group_submit (B3) names this run and node, and the node is claimed as
    submitting. Request fields are never trusted for this; everything else gets 409.
    """
    data = request.form if request.mimetype == 'multipart/form-data' else request.get_json(silent=True)
    if not hasattr(data, 'get'):
        return None
    return _group_run_conflict(data.get('canvas_workflow_id'), data.get('canvas_node_id'))


def _group_run_conflict(workflow_id, node_id):
    """409 response when canvas node ``node_id`` belongs to an active group run (else None)."""
    if not isinstance(workflow_id, str) or not isinstance(node_id, str) or not workflow_id or not node_id:
        return None
    import canvas_group_run
    run_id = canvas_group_run.active_run_for_node(workflow_id, node_id)
    if run_id is None:
        return None
    try:
        from canvas_group_submit import current_submission
        own = current_submission()
    except ImportError:
        own = None
    if isinstance(own, dict) and own.get('node_id') == node_id and \
            canvas_group_run.is_run_submission(run_id, node_id, own.get('run_id')):
        return None
    return jsonify(success=False, code='group_run_active', run_id=run_id,
                   error='该节点正在“运行组内全部”中，请等待组运行完成或取消整组后再单独生成'), 409


_LIBRARY_IMAGE_REF_URL_RE = re.compile(r'^/api/canvas/media/([0-9a-f]{32})$')
_UPLOAD_SLOT_REF_RE = re.compile(r'^upload:(\d+)$')
_CUPSY_REF_TOKEN_RE = re.compile(r'^cupsy:([1-9]\d*)$')


class _ReferenceMediaError(ValueError):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.status = status


def _resolve_library_media_url(url, expected_kinds, label='参考素材'):
    """Resolve a canonical /api/canvas/media/<32-hex> URL to (row, path, error, status)."""
    if not isinstance(url, str):
        return None, None, f'{label}地址无效', 400
    match = _LIBRARY_IMAGE_REF_URL_RE.fullmatch(url)
    if not match:
        return None, None, f'{label}地址无效', 400
    import media_library
    try:
        row = media_library.get_media(match.group(1))
        if row['kind'] not in expected_kinds:
            if expected_kinds == {'image'}:
                return None, None, '参考素材仅支持图片类型', 400
            if expected_kinds == {'video'}:
                return None, None, '参考素材仅支持视频类型', 400
            if expected_kinds == {'audio'}:
                return None, None, '参考素材仅支持音频类型', 400
            return None, None, f'{label}类型不匹配', 400
        return row, str(media_library.media_path(row)), None, None
    except media_library.MediaError as error:
        code = getattr(error, 'code', None)
        if code == 'media_deleted':
            return None, None, f'{label}已从素材库删除，请移除或重新选择', 410
        if code == 'media_trashed':
            return None, None, f'{label}所在任务在回收站中，请恢复任务或重新选择', 409
        if code == 'media_not_found':
            return None, None, f'{label}不存在或已移除', 404
        return None, None, str(error), error.status


def _resolve_image_reference_url(image_url):
    """Resolve an img_tabs workspace asset URL or global library image URL to a verified local path."""
    workspace_path = storage.resolve_workspace_asset_url('img_tabs', image_url)
    if workspace_path:
        return workspace_path, None, None
    if isinstance(image_url, str) and _LIBRARY_IMAGE_REF_URL_RE.fullmatch(image_url):
        _row, path, err, status = _resolve_library_media_url(image_url, {'image'}, label='参考图片')
        return path, err, status
    return None, '参考图片不存在或不属于当前工作区', 400


@app.route('/api/generate', methods=['POST'])
def generate():
    """Queue single-shot image jobs (Ark / Cupsy)."""
    blocked = _group_run_guard()
    if blocked:
        return blocked
    db_task_id = None
    try:
        is_form_request = request.mimetype == 'multipart/form-data'

        if is_form_request:
            prompt = normalize_newlines(request.form.get('prompt'))
            aspect_ratio = request.form.get('aspect_ratio', '3:4')
            resolution = request.form.get('resolution', '1K')
            custom_width = request.form.get('custom_width')
            custom_height = request.form.get('custom_height')
            output_format = request.form.get('output_format', 'png').lower()
            background = request.form.get('background', 'default').lower()
            watermark = request.form.get('watermark', 'false').lower() == 'true'
            provider = request.form.get('provider', get_session_image_provider())
            model_id = request.form.get('model', None)
            raw_image_urls = request.form.get('image_urls', '[]')
            try:
                image_urls = json.loads(raw_image_urls)
            except (TypeError, json.JSONDecodeError):
                return jsonify({'success': False, 'error': 'image_urls 格式错误'}), 400
        else:
            data = request.get_json(silent=True) or {}
            prompt = normalize_newlines(data.get('prompt'))
            aspect_ratio = data.get('aspect_ratio', '9:16')
            resolution = data.get('resolution', '1K')
            custom_width = data.get('custom_width')
            custom_height = data.get('custom_height')
            output_format = str(data.get('output_format', 'png')).lower()
            background = str(data.get('background', 'default')).lower()
            watermark = as_bool(data.get('watermark', False))
            provider = data.get('provider', get_session_image_provider())
            model_id = data.get('model')
            image_urls = data.get('image_urls') or []

        if not isinstance(image_urls, list) or any(not isinstance(url, str) for url in image_urls):
            return jsonify({'success': False, 'error': 'image_urls 必须是字符串数组'}), 400

        if not prompt:
            return jsonify({'success': False, 'error': '请提供图片描述'}), 400
        if provider not in API_PROVIDERS:
            return jsonify({'success': False, 'error': f'未知 provider: {provider}'}), 400
        if (request.form if is_form_request else data).get('canvas_node_id') and 'aspect_ratio' not in (request.form if is_form_request else data):
            aspect_ratio = '1:1'
        aspect_ratio = str(aspect_ratio or '').strip().lower()
        valid_ratios = {'1:1', '4:3', '3:4', '16:9', '9:16', 'custom'} if provider == 'cupsy' else (set(ARK_SEEDREAM_PRO_SIZE_MAP['1K']) | {'auto', 'custom'})
        seedream55 = provider == 'ark' and seedream55_capabilities.enabled(get_provider_default_model(provider, API_PROVIDERS[provider]))
        valid_resolutions = {'1K', '2K'}
        if seedream55: valid_resolutions = set(seedream55_capabilities.RESOLUTIONS)
        if aspect_ratio not in valid_ratios:
            return jsonify({'success': False, 'error': f'不支持的图片比例: {aspect_ratio}'}), 400
        if aspect_ratio != 'custom' and str(resolution).upper() not in valid_resolutions:
            return jsonify({'success': False, 'error': f'不支持的图片分辨率: {resolution}'}), 400
        resolution = str(resolution).upper()
        resolved_size = None
        if provider == 'cupsy' and aspect_ratio != 'custom':
            resolved_size = CUPSY_SEEDREAM_SIZE_MAP[resolution][aspect_ratio]
        else:
            try:
                resolved_size = resolve_seedream_pro_size(
                    aspect_ratio, resolution, custom_width, custom_height, seedream55=seedream55,
                )
            except ValueError as error:
                return jsonify({'success': False, 'error': str(error)}), 400
            if aspect_ratio == 'custom':
                custom_width, custom_height = (int(value) for value in resolved_size.split('x', 1))
        provider, provider_config = get_image_provider_config(provider)
        if not get_provider_key(provider, provider_config):
            return jsonify({'success': False, 'error': f'{provider} 未配置 API Key'}), 400
        if provider == 'cupsy' and output_format not in {'png', 'jpeg'}:
            return jsonify({'success': False, 'error': 'Cupsy 图片格式仅支持 PNG 或 JPEG'}), 400
        if provider == 'cupsy':
            if (request.files.getlist('images') or image_urls) and not _cupsy_source_ready(_cupsy_image_settings()):
                return jsonify({'success': False, 'error': 'Cupsy 参考图片需要配置公网 HTTP(S) 素材源'}), 400
        model_id = get_provider_default_model(provider, provider_config)
        from canvas_image_params import validate_submission
        from canvas_store import CanvasError
        try:
            validate_submission(request.form if is_form_request else data, provider, model_id)
        except CanvasError as error:
            return jsonify(success=False, error=str(error)), error.status

        images_files = request.files.getlist('images') if is_form_request else []
        workspace_image_paths = []
        for image_url in image_urls:
            image_path, ref_error, ref_status = _resolve_image_reference_url(image_url)
            if not image_path:
                return jsonify({'success': False, 'error': ref_error}), ref_status or 400
            workspace_image_paths.append(image_path)
        if images_files or workspace_image_paths:
            max_reference_images = ARK_SEEDREAM_PRO_MAX_REFERENCES
            if len(images_files) + len(workspace_image_paths) > max_reference_images:
                return jsonify({'success': False, 'error': f'当前 Provider 最多只能上传{max_reference_images}张图片'}), 400
        if background not in ({'default', 'auto', 'transparent', 'opaque'} if seedream55 else {'default', 'transparent', 'opaque'}):
            return jsonify({'success': False, 'error': '背景参数仅支持默认、透明或不透明'}), 400
        if seedream55 and background == 'transparent' and output_format != 'png':
            return jsonify(success=False, error='透明背景必须使用 PNG 输出格式'), 400
        if background != 'default' and not seedream55:
            if provider != 'ark':
                return jsonify({'success': False, 'error': '背景控制仅支持 Seedream 5.0 Pro'}), 400
            if len(images_files) + len(workspace_image_paths) != 1:
                return jsonify({'success': False, 'error': '背景控制需要且只能使用一张带 Alpha 通道的参考图'}), 400
            source_metadata = storage.inspect_uploaded_image(images_files[0]) if images_files else storage.inspect_image(workspace_image_paths[0])
            if not source_metadata.get('has_alpha'):
                return jsonify({'success': False, 'error': '参考图片不包含 Alpha 通道，无法控制透明背景'}), 400
            if background == 'transparent' and output_format == 'jpeg':
                return jsonify({'success': False, 'error': '透明背景必须使用 PNG 输出格式'}), 400

        params = {
            'seedream55': seedream55,
            'aspect_ratio': aspect_ratio,
            'provider': provider,
            'model': model_id,
        }
        if aspect_ratio != 'custom':
            params['resolution'] = resolution
        params['output_format'] = output_format
        params['watermark'] = watermark
        params['size'] = resolved_size
        if background != 'default':
            params['background'] = background
        elif seedream55:
            params['background'] = 'auto'
        if aspect_ratio == 'custom':
            params['custom_width'] = custom_width
            params['custom_height'] = custom_height
        db_task_id = task_db.create_task('image', prompt, params, provider=provider, status='preparing')
        output_dir = storage.task_output_dir('image', db_task_id)
        task_db.update_task(db_task_id, output_dir=output_dir)

        for index, image_file in enumerate(images_files):
            path = os.path.join(output_dir, f'ref_{index}.png')
            storage.save_uploaded_image(image_file, path)
            storage.register_file(db_task_id, 'input_image', path, 'image/png')
        for offset, image_path in enumerate(workspace_image_paths, start=len(images_files)):
            path = os.path.join(output_dir, f'ref_{offset}.png')
            storage.clone_workspace_image(image_path, path)
            storage.register_file(db_task_id, 'input_image', path, 'image/png')

        if provider == 'cupsy':
            for index, asset in enumerate(task_db.list_assets(db_task_id)):
                if asset['kind'] == 'input_image':
                    imported = create_cupsy_asset_from_path(asset['path'], 'image')
                    task_db.link_task_provider_asset(db_task_id, imported['id'], 'reference_image', index)

        # Estimate snapshot only (never an actual charge); best effort, never blocks submission.
        cost_estimate.store_snapshot(db_task_id)
        task_db.update_task(db_task_id, status='pending', next_run_at=task_db.utcnow())
        return jsonify({
            'success': True,
            'queued': True,
            'task_id': db_task_id,
            'status': 'pending',
        }), 202

    except ClientDisconnected:
        if db_task_id is not None:
            task_db.fail_task(db_task_id, '连接断开，请重试')
        return jsonify({'success': False, 'error': '连接断开，请重试'}), 400
    except RequestEntityTooLarge:
        if db_task_id is not None:
            task_db.fail_task(db_task_id, '上传文件总大小超过100MB限制')
        return jsonify({'success': False, 'error': '上传文件总大小超过100MB限制'}), 413
    except agent_access.AgentError:
        raise
    except Exception as e:
        if db_task_id is not None:
            task_db.fail_task(db_task_id, str(e))
        print(f'Error generating image: {str(e)}')
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500
    finally:
        storage.release_process_memory()


# ============================================================
# Video Generation (Seedance 2.0 / 2.5 via BytePlus Ark)
# ============================================================

ARK_VIDEO_CONFIG = profile_runtime.ProfileConfig(config_v2.video_byteplus(config), 'ark', kind='video')
CUPSY_VIDEO_CONFIG = profile_runtime.ProfileConfig(config_v2.video_cupsy(config), 'cupsy', kind='video')
# Kling has no config.json entry: accounts are added in 接口管理 only.
KLING_VIDEO_CONFIG = profile_runtime.ProfileConfig(
    {'endpoint': kling_video.DEFAULT_ENDPOINT, 'api_key': ''}, kling_video.PROVIDER, kind='video')
CUPSY_AUDIO_CONFIG = profile_runtime.ProfileConfig(config_v2.audio_cupsy(config), 'cupsy', kind='audio')
VIDEO_CONFIG = profile_runtime.ProfileConfig(config_v2.polling(config, 'video'), None, kind='video')
AUDIO_CONFIG = profile_runtime.ProfileConfig(config_v2.polling(config, 'audio'), None, kind='audio')
SEEDANCE_20 = 'seedance-2.0'
SEED_AUDIO_10 = 'seed-audio-1.0'
SEED_AUDIO_15 = 'seed-audio-1.5'
CUPSY_AUDIO_MODEL = SEED_AUDIO_10
CUPSY_AUDIO_MODELS = (SEED_AUDIO_10, SEED_AUDIO_15)
CUPSY_AUDIO_FORMATS = {
    'mp3': 'audio/mpeg',
    'wav': 'audio/wav',
    'ogg_opus': 'audio/ogg',
    'pcm': 'audio/pcm',
}
CUPSY_AUDIO_SUBTITLE_FORMATS = {
    'srt': 'application/x-subrip; charset=utf-8',
    'jsonl': 'application/x-ndjson; charset=utf-8',
}
CUPSY_AUDIO_SUBTITLE_MAX_BYTES = 10 * 1024 * 1024
CUPSY_AUDIO_SAMPLE_RATES = {8000, 16000, 24000, 32000, 44100, 48000}
CUPSY_AUDIO_SPEAKERS = {'vivi', 'mindy', 'kian', 'jess', 'opal'}
AUDIO_MODEL_SPECS = {
    SEED_AUDIO_10: {
        'formats': ('mp3', 'wav', 'ogg_opus'),
        'default_format': 'mp3',
        'ogg_opus_sample_rate': None,
        'max_duration_seconds': 120,
        'max_audio_references': 3,
        'max_image_references': 1,
        'max_video_references': 0,
        'max_prompt_code_points': 3000,
        'subtitle_formats': (),
    },
    SEED_AUDIO_15: {
        'formats': ('wav', 'mp3', 'pcm', 'ogg_opus'),
        'default_format': 'wav',
        'ogg_opus_sample_rate': 48000,
        'max_duration_seconds': 360,
        'max_audio_references': 6,
        'max_image_references': 1,
        'max_video_references': 1,
        'max_prompt_code_points': 10000,
        'subtitle_formats': ('srt', 'jsonl'),
    },
}
CUPSY_ASSET_SOURCE_MIN_TTL = 7200
# Seedance 2.5 on BytePlus Ark is reached through an account-specific endpoint ID (ep-...).
# The repository only ships a placeholder; a real ID must come from config.json or the profile.
ARK_ENDPOINT_ID_PLACEHOLDER = config_v2.ENDPOINT_ID_PLACEHOLDER
SEEDANCE_25_MISSING_ENDPOINT_ERROR = (
    'Ark Seedance 2.5 尚未配置接入点ID：请在 config.json 的 providers.byteplus.endpoint_ids.seedance_2_5 '
    '或该视频接口配置中填写 BytePlus 控制台的 ep-... 接入点ID'
)
is_placeholder_endpoint_id = config_v2.is_placeholder_endpoint_id


def deployment_seedance_25_endpoint():
    """Deployment-wide Seedance 2.5 endpoint ID (DB config:video:ark when imported, else config.json)."""
    from provider_profiles import load_source_profile
    source = load_source_profile('video', 'ark')
    if source is not None:
        return source['settings'].get('seedance_2_5_model', '') if source['enabled'] else ''
    return config['providers']['byteplus']['endpoint_ids']['seedance_2_5']
VIDEO_MODEL_SPECS = {
    SEEDANCE_20: {
        'resolutions': {'480p', '720p', '1080p'},
        'duration_min': 4,
        'duration_max': 15,
        'output_formats': {'mp4'},
        'max_ref_images': 9,
        'max_ref_videos': 3,
        'max_ref_audios': 3,
        'audio_only': False,
        'fast': True,
    },
    SEEDANCE_25: {
        'resolutions': {'480p', '720p', '1080p'},
        'duration_min': 4,
        'duration_max': 30,
        'output_formats': {'mp4', 'mov'},
        'max_ref_images': 30,
        'max_ref_videos': 10,
        'max_ref_audios': 10,
        'audio_only': True,
        'fast': False,
    },
}
ARK_VIDEO_MAX_REQUEST_BYTES = 64 * 1024 * 1024
ARK_VIDEO_MAX_IMAGE_BYTES = 30 * 1024 * 1024
ARK_VIDEO_MAX_AUDIO_BYTES = 15 * 1024 * 1024


def _resolve_video_model(requested_model, provider_config, fast=False):
    """Resolve a stable UI model alias to the provider's concrete model ID."""
    requested = str(requested_model or SEEDANCE_20).strip().lower()
    if requested == SEEDANCE_26:
        raise ValueError('Seedance 2.6 仅支持 Cupsy 端点')
    model_20 = str(provider_config.get('model') or 'dreamina-seedance-2-0-260128').strip()
    # A profile without its own mapping keeps the pre-2026-11-13 behaviour of using the
    # deployment-wide mapping from config.json (previously a hard-coded endpoint ID).
    model_25 = str(
        provider_config.get('seedance_2_5_model')
        or deployment_seedance_25_endpoint()
        or ''
    ).strip()
    configured_25 = not is_placeholder_endpoint_id(model_25)

    aliases_25 = {SEEDANCE_25, 'dreamina-seedance-2.5'} | ({model_25.lower()} if configured_25 else set())
    aliases_20 = {SEEDANCE_20, 'dreamina-seedance-2.0', model_20.lower()}
    if requested in aliases_25:
        model_key = SEEDANCE_25
    elif requested in aliases_20:
        model_key = SEEDANCE_20
    else:
        raise ValueError(f'不支持的视频模型: {requested_model}')
    if model_key == SEEDANCE_25 and not configured_25:
        raise ValueError(SEEDANCE_25_MISSING_ENDPOINT_ERROR)

    spec = VIDEO_MODEL_SPECS[model_key]
    if fast and not spec['fast']:
        raise ValueError('Dreamina Seedance 2.5 不支持快速模式')

    model_id = model_25 if model_key == SEEDANCE_25 else model_20
    if model_key == SEEDANCE_20 and fast:
        configured_fast = provider_config.get('fast_model')
        if configured_fast:
            model_id = str(configured_fast)
        elif model_id == 'dreamina-seedance-2-0-260128':
            model_id = 'dreamina-seedance-2-0-fast-260128'
        else:
            raise ValueError('Ark 快速模式需要配置 generation.video.byteplus.fast_model')
    if model_id.strip().lower() == SEEDANCE_26:
        raise ValueError('Seedance 2.6 仅支持 Cupsy 端点')
    return model_key, model_id, spec


def _video_fast_available(provider_config):
    model = str(provider_config.get('model') or 'dreamina-seedance-2-0-260128').strip()
    return bool(provider_config.get('fast_model')) or model == 'dreamina-seedance-2-0-260128'


def _cupsy_settings():
    return {
        **CUPSY_VIDEO_CONFIG,
        'api_key': CUPSY_VIDEO_CONFIG.get('api_key', ''),
        'source_base_url': CUPSY_VIDEO_CONFIG.get('source_base_url', '').rstrip('/'),
    }


cupsy_library.configure(lambda: _cupsy_settings())


def _cupsy_image_settings():
    cfg = API_PROVIDERS.get('cupsy', {})
    if profile_runtime.current_profile() is not None or (
        isinstance(cfg, profile_runtime.ProfileConfig) and cfg.has_db_source()
    ):
        return {
            **cfg,
            'api_key': cfg.get('api_key', ''),
            'source_base_url': cfg.get('source_base_url', '').rstrip('/'),
        }
    return _cupsy_settings()


def _cupsy_audio_settings():
    if profile_runtime.current_profile() is not None or (
        isinstance(CUPSY_AUDIO_CONFIG, profile_runtime.ProfileConfig) and CUPSY_AUDIO_CONFIG.has_db_source()
    ):
        return {
            **CUPSY_AUDIO_CONFIG,
            'api_key': CUPSY_AUDIO_CONFIG.get('api_key', ''),
            'endpoint': CUPSY_AUDIO_CONFIG.get('endpoint') or 'https://cupsy.io',
            'model': CUPSY_AUDIO_CONFIG.get('model') or CUPSY_AUDIO_MODEL,
            'source_base_url': CUPSY_AUDIO_CONFIG.get('source_base_url', '').rstrip('/'),
        }
    shared = _cupsy_settings()
    return {
        **shared,
        **CUPSY_AUDIO_CONFIG,
        'api_key': CUPSY_AUDIO_CONFIG.get('api_key') or shared['api_key'],
        'endpoint': CUPSY_AUDIO_CONFIG.get('endpoint') or shared.get('endpoint', 'https://cupsy.io'),
        'model': CUPSY_AUDIO_CONFIG.get('model') or CUPSY_AUDIO_MODEL,
    }


def _cupsy_headers(idempotency_key=None, settings=None):
    settings = settings if settings is not None else _cupsy_settings()
    headers = {
        'Authorization': f'Bearer {settings["api_key"]}',
        'Content-Type': 'application/json',
    }
    if idempotency_key:
        headers['Idempotency-Key'] = idempotency_key
    return headers


def _generate_cupsy_image(task):
    """Replay the frozen image request after 202 or transport errors, never a new job."""
    task_id = task['id']
    params = dict(task.get('params') or {})
    settings = _cupsy_image_settings()
    endpoint = settings.get('endpoint', 'https://cupsy.io').rstrip('/')
    body = params.get('_cupsy_request')
    if body is None:
        assets = task_db.list_task_provider_assets(task_id)
        failed = next((asset for asset in assets if asset['status'] in {'failed', 'deleted'}), None)
        if failed:
            return {'success': False, 'error': f'参考素材导入失败: {failed.get("error") or failed.get("original_name")}', 'retryable': False}, 400
        if any(asset['status'] != 'active' or not asset.get('asset_uri') for asset in assets):
            _set_task_processing_stage(task_id, TASK_STAGE_UPLOADING)
            return {'pending': True, 'retry_after': 2}, 202
        body = {
            'model': 'seedream-5.0-pro', 'prompt': task['prompt'],
            'size': params['size'], 'n': 1, 'response_format': 'url',
            'stream': False, 'output_format': params.get('output_format', 'png'),
            'watermark': bool(params.get('watermark', False)),
        }
        if assets:
            body['image'] = [asset['asset_uri'] for asset in assets]
        params['_cupsy_request'] = body
        params['_cupsy_idempotency_key'] = f'nanobanana-image-{task_id}-{uuid.uuid4().hex}'
        task_db.update_task(task_id, params=params)
    try:
        _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
        response = HTTP.post(
            f'{endpoint}/v1/images/generations', json=body,
            headers=_cupsy_headers(params['_cupsy_idempotency_key'], settings=settings),
            timeout=(profile_runtime.setting('upload_timeout_seconds', 30), API_PROVIDERS['cupsy'].get('request_timeout_seconds', 120)),
        )
        if response.status_code == 202:
            payload = response.json()
            if payload.get('id'):
                task_db.update_task(task_id, external_task_id=payload['id'])
            try:
                delay = int(response.headers.get('Retry-After', payload.get('retry_after', 15)))
            except (ValueError, TypeError):
                delay = 15
            return {'pending': True, 'retry_after': max(2, min(120, delay))}, 202
        if response.status_code == 429 or response.status_code >= 500:
            return {'pending': True, 'retry_after': 15, 'error': _cupsy_error(response, 'Cupsy 暂时不可用')}, 202
        if response.status_code != 200:
            return {'success': False, 'retryable': False, 'error': _cupsy_error(response, 'Cupsy 图片生成失败')}, 502
        payload = response.json()
        images, urls = [], []
        for item in payload.get('data') or []:
            url = item.get('url')
            if not isinstance(url, str):
                continue
            url = urljoin(endpoint + '/', url)
            if not url.startswith(('http://', 'https://')):
                continue
            # Only attach credentials to same-origin artifact endpoints.
            authenticated = urlsplit(url)[:2] == urlsplit(endpoint)[:2]
            images.append({'url': url, 'cupsy_authenticated': authenticated})
            urls.append(url)
        if not images:
            return {'success': False, 'retryable': False, 'error': 'Cupsy 未返回生成图片'}, 502
        return {'success': True, 'images': images, 'source_urls': urls, 'output_format': body['output_format']}, 200
    except requests.RequestException as error:
        return {'pending': True, 'retry_after': 15, 'error': str(error)}, 202


def _cupsy_error(response, fallback):
    try:
        payload = response.json() if response.text else {}
    except ValueError:
        payload = {}
    if not isinstance(payload, dict):
        return fallback
    error = payload.get('error')
    return mask_endpoint_ids(str(
        payload.get('message')
        or (error.get('message') if isinstance(error, dict) else error)
        or fallback
    ))


def _cupsy_asset_json(asset):
    return {
        'id': asset['id'],
        'provider': asset['provider'],
        'external_asset_id': asset.get('external_asset_id'),
        'asset_uri': asset.get('asset_uri'),
        'kind': asset['kind'],
        'status': asset['status'],
        'name': asset.get('original_name'),
        'mime_type': asset.get('mime_type'),
        'size_bytes': asset.get('size_bytes') or 0,
        'error': asset.get('error'),
        'created_at': asset.get('created_at'),
        'updated_at': asset.get('updated_at'),
        'last_used_at': asset.get('last_used_at'),
        'content_url': f'/api/cupsy/assets/{asset["id"]}/content',
        'thumbnail_url': f'/api/cupsy/assets/{asset["id"]}/thumbnail' if asset['kind'] != 'audio' else None,
    }


def _cupsy_reference_issue(asset, settings, explicit_profile):
    """可以引用时返回 None。不属于当前 Cupsy 账户时返回空说明和 400，暂时无法确认时返回说明和 502。须在创建任务前调用。"""
    try:
        if cupsy_library.usable_as_reference(asset, settings, explicit_profile=explicit_profile):
            return None
    except cupsy_library.CupsyLibraryError as error:
        return f'暂时无法确认素材是否属于当前 Cupsy 账户，未创建任务：{error}', 502
    return '', 400


def _cupsy_source_ready(settings=None):
    base_url = (settings or _cupsy_settings()).get('source_base_url', '')
    return base_url.startswith(('http://', 'https://'))


def _cupsy_source_url(asset):
    settings = _cupsy_settings()
    base_url = settings['source_base_url']
    if not _cupsy_source_ready(settings):
        raise ValueError('Cupsy 素材导入需要配置 deployment.cupsy_source.base_url 公网 HTTP(S) 地址')
    serializer = URLSafeTimedSerializer(app.config['SECRET_KEY'], salt='cupsy-asset-source')
    token = serializer.dumps({'asset_id': asset['id'], 'sha256': asset['sha256']})
    return f'{base_url}/api/cupsy/source/{token}'


def _cupsy_asset_create_request(asset):
    source_url = asset.get('create_source_url')
    if not source_url:
        source_url = _cupsy_source_url(asset)
        task_db.update_provider_asset(asset['id'], create_source_url=source_url)
    body = {'type': asset['kind'], 'source_url': source_url}
    fingerprint = hashlib.sha256(
        json.dumps(body, sort_keys=True, separators=(',', ':')).encode('utf-8')
    ).hexdigest()[:24]
    return body, f'nanobanana-asset-{asset["id"]}-{fingerprint}'


def create_cupsy_asset_from_upload(file_storage, kind=None):
    mime_type = file_storage.mimetype or 'application/octet-stream'
    inferred_kind = mime_type.split('/', 1)[0]
    kind = kind or inferred_kind
    if kind not in {'image', 'video', 'audio'}:
        raise ValueError('Cupsy 素材仅支持图片、视频或音频')
    if inferred_kind != kind:
        raise ValueError('素材类型与文件 MIME 类型不一致')
    _cupsy_source_url({'id': 0, 'sha256': 'configuration-check'})
    persisted = storage.persist_workspace_upload('cupsy_assets', file_storage, bake_exif=(kind == 'image'))
    local_path = storage.resolve_workspace_asset_url('cupsy_assets', persisted['url'])
    if not local_path:
        raise ValueError('保存 Cupsy 素材失败')
    if profile_runtime.current_profile() or kind == 'video':
        return create_cupsy_asset_from_path(
            local_path, kind, persisted['name'], mime_type=persisted['mime_type'],
        )
    sha256 = os.path.basename(local_path).split('.', 1)[0]
    return task_db.create_provider_asset(
        profile_runtime.asset_provider(), kind, sha256, persisted['name'], persisted['mime_type'],
        persisted['size_bytes'], local_path,
    )


def create_cupsy_asset_from_path(path, kind, original_name=None, mime_type=None):
    if kind not in {'image', 'video', 'audio'} or not os.path.isfile(path):
        raise ValueError('Cupsy 本地素材无效')
    directory = os.path.join(storage.WORKSPACE_ASSET_DIR, 'cupsy_assets')
    if profile_runtime.current_profile():
        directory = os.path.join(directory, profile_runtime.asset_provider().replace(':', '_'))
    os.makedirs(directory, exist_ok=True)
    staged_path = None
    try:
        source_path = path
        if kind == 'image' and storage.needs_exif_transpose(path):
            staged_path = os.path.join(directory, f'.{uuid.uuid4().hex}.oriented.tmp')
            mime_type, extension = storage.save_exif_oriented_image(path, staged_path)
            source_path = staged_path
        elif mime_type:
            extension = os.path.splitext(path)[1].lower() or storage._workspace_asset_extension(mime_type)
        else:
            mime_type = mimetypes.guess_type(original_name or path)[0] or f'{kind}/octet-stream'
            extension = os.path.splitext(original_name or path)[1].lower() or mimetypes.guess_extension(mime_type) or '.bin'
        if kind == 'video':
            clean_path = os.path.join(directory, f'.{uuid.uuid4().hex}.clean.tmp')
            if video_tracks.write_clean_copy(path, clean_path, extension):
                source_path = staged_path = clean_path
        digest = hashlib.sha256()
        with open(source_path, 'rb') as handle:
            for chunk in iter(lambda: handle.read(1024 * 1024), b''):
                digest.update(chunk)
        local_path = os.path.join(directory, f'{digest.hexdigest()}{extension}')
        if not os.path.isfile(local_path):
            if staged_path is not None:
                os.replace(staged_path, local_path)
                staged_path = None
            else:
                temp_path = f'{local_path}.{uuid.uuid4().hex}.tmp'
                try:
                    # GEN-RESULT-LIFECYCLE point 2: hard link when possible, copy across file systems.
                    try:
                        os.link(source_path, temp_path)
                    except OSError:
                        shutil.copyfile(source_path, temp_path)
                    os.replace(temp_path, local_path)
                finally:
                    if os.path.exists(temp_path):
                        os.remove(temp_path)
        return task_db.create_provider_asset(
            profile_runtime.asset_provider(), kind, digest.hexdigest(), original_name or os.path.basename(path),
            mime_type, os.path.getsize(local_path), local_path,
        )
    finally:
        if staged_path and os.path.exists(staged_path):
            os.remove(staged_path)


@profile_runtime.asset_context
def process_cupsy_asset_once(asset_id):
    """Create or poll one Cupsy Asset without exposing its signed source URL."""
    asset = task_db.get_provider_asset(asset_id)
    if not asset or asset.get('deleted_at'):
        return {'state': 'deleted'}
    settings = _cupsy_settings()
    if not settings['api_key']:
        reason = 'Cupsy 未配置 API Key'
        task_db.update_provider_asset(asset_id, status='failed', error=reason,
                                      next_run_at=None, lease_owner=None, lease_until=None)
        return {'state': 'failed', 'error': reason}
    endpoint = settings.get('endpoint', 'https://cupsy.io').rstrip('/')
    try:
        if not asset.get('external_asset_id'):
            body, idempotency_key = _cupsy_asset_create_request(asset)
            response = HTTP.post(
                f'{endpoint}/v1/assets',
                headers=_cupsy_headers(idempotency_key),
                json=body,
                timeout=(profile_runtime.setting('upload_timeout_seconds', 10), profile_runtime.setting('request_timeout_seconds', 60)),
            )
            if response.status_code not in {200, 201, 202}:
                reason = _cupsy_error(response, f'Cupsy 素材创建失败 {response.status_code}')
                if response.status_code == 429 or response.status_code >= 500:
                    return {'state': 'retry', 'error': reason}
                task_db.update_provider_asset(asset_id, status='failed', error=reason,
                                              next_run_at=None, lease_owner=None, lease_until=None)
                return {'state': 'failed', 'error': reason}
            payload = response.json()
            external_id = payload.get('id') or payload.get('asset_id')
            if not external_id:
                return {'state': 'retry', 'error': 'Cupsy 未返回素材 ID'}
            asset_uri = payload.get('asset_uri') or f'asset://{external_id}'
            task_db.update_provider_asset(
                asset_id, external_asset_id=external_id, asset_uri=asset_uri,
                status='processing', error=None, lease_owner=None, lease_until=None,
            )
            return {'state': 'pending'}

        response = HTTP.get(
            f'{endpoint}/v1/assets/{asset["external_asset_id"]}',
            headers=_cupsy_headers(), timeout=(10, profile_runtime.setting('poll_timeout_seconds', 30)),
        )
        if response.status_code >= 400:
            reason = _cupsy_error(response, f'Cupsy 素材查询失败 {response.status_code}')
            if response.status_code == 429 or response.status_code >= 500:
                return {'state': 'retry', 'error': reason}
            task_db.update_provider_asset(asset_id, status='failed', error=reason,
                                          next_run_at=None, lease_owner=None, lease_until=None)
            return {'state': 'failed', 'error': reason}
        payload = response.json()
        status = str(payload.get('status') or '').lower()
        if status in {'active', 'succeeded', 'ready'} and payload.get('usable', True):
            task_db.update_provider_asset(
                asset_id, status='active', asset_uri=payload.get('asset_uri') or asset.get('asset_uri'),
                mime_type=payload.get('mime_type') or asset.get('mime_type'),
                size_bytes=payload.get('size_bytes') or asset.get('size_bytes'), error=None,
                next_run_at=None, lease_owner=None, lease_until=None,
            )
            return {'state': 'active'}
        if status in {'failed', 'error', 'deleted', 'expired'}:
            reason = mask_endpoint_ids(str(payload.get('error') or payload.get('message') or f'Cupsy 素材状态: {status}'))
            task_db.update_provider_asset(asset_id, status='failed', error=str(reason),
                                          next_run_at=None, lease_owner=None, lease_until=None)
            return {'state': 'failed', 'error': str(reason)}
        return {'state': 'pending'}
    except (requests.RequestException, ValueError) as error:
        return {'state': 'retry', 'error': str(error)}


cupsy_library.register_routes(app, _cupsy_asset_json)


@app.route('/api/cupsy/assets', methods=['GET', 'POST'])
def cupsy_assets():
    if request.method == 'GET':
        try:
            ids = None
            if 'ids' in request.args:
                ids = list(dict.fromkeys(int(value) for value in request.args['ids'].split(',')))
                if not ids or len(ids) > 100 or any(value <= 0 for value in ids):
                    raise ValueError()
            limit = max(1, min(100, int(request.args['limit']))) if 'limit' in request.args else None
            offset = max(0, int(request.args.get('offset', 0)))
        except ValueError:
            return jsonify({'success': False, 'error': '素材分页或 ID 参数无效'}), 400
        kind = request.args.get('kind') or None
        search = request.args.get('q', '').strip()
        if ids is None and kind not in (None, 'image', 'video', 'audio'):
            return jsonify(success=False, error='未知素材类型'), 400
        if ids is None:
            result = cupsy_library.merged(_cupsy_asset_json, kind=kind, search=search, limit=limit, offset=offset,
                                          refresh=request.args.get('refresh') == '1')
        else:
            # 状态轮询只查本机记录，不请求 Cupsy 列表。
            assets = [{**_cupsy_asset_json(asset), 'local': True} for asset in task_db.list_cupsy_assets(ids)]
            result = {'assets': assets, 'total': len(assets), 'has_more': False,
                      'kind_counts': {k: sum(asset['kind'] == k for asset in assets) for k in cupsy_library.KINDS}}
        assets = result['assets']
        return jsonify({
            'success': True,
            'configured': bool(_cupsy_settings()['api_key']),
            'source_ready': _cupsy_source_ready(),
            **result,
            'pending_ids': [asset['id'] for asset in assets if isinstance(asset['id'], int) and asset['status'] not in {'active', 'failed', 'deleted'}],
            'missing_ids': [] if ids is None else sorted(set(ids) - {asset['id'] for asset in assets}),
        })
    upload = request.files.get('file')
    if not upload or not upload.filename:
        return jsonify({'success': False, 'error': '请选择素材文件'}), 400
    selected_profile = None
    profile_id = request.form.get('profile_id') or None
    if profile_id:
        from provider_profiles import load_profile, ProfileError
        try:
            selected_profile = load_profile(profile_id, require_enabled=True)
        except ProfileError as error:
            return jsonify({'success': False, 'error': str(error)}), error.status
        if selected_profile.get('adapter') != 'cupsy':
            return jsonify({'success': False, 'error': '该接口配置不支持 Cupsy 素材上传'}), 400
    try:
        from local_uploads import capture_user_upload
        with profile_runtime.profile_scope(selected_profile), capture_user_upload(upload):
            asset = create_cupsy_asset_from_upload(upload, request.form.get('kind') or None)
    except ValueError as error:
        return jsonify({'success': False, 'error': str(error)}), 400
    return jsonify({'success': True, 'asset': _cupsy_asset_json(asset)}), 202


@app.route('/api/cupsy/assets/<int:asset_id>/content', methods=['GET', 'HEAD'])
def cupsy_asset_content(asset_id):
    asset = task_db.get_provider_asset(asset_id)
    if not asset or asset.get('deleted_at') or not os.path.isfile(asset['local_path']):
        return jsonify({'success': False, 'error': '素材不存在'}), 404
    return send_file(asset['local_path'], mimetype=asset.get('mime_type'), conditional=True)


@app.route('/api/cupsy/assets/<int:asset_id>/thumbnail', methods=['GET', 'HEAD'])
def cupsy_asset_thumbnail(asset_id):
    asset = task_db.get_provider_asset(asset_id)
    if not asset or asset.get('deleted_at') or asset['kind'] == 'audio' or not os.path.isfile(asset['local_path']):
        return jsonify({'success': False, 'error': '素材不存在'}), 404
    try:
        path = cupsy_library.cover(asset['local_path'], asset['kind'])
        return send_file(path, mimetype='image/webp', conditional=True, max_age=3600)
    except (OSError, ValueError):
        return jsonify({'success': False, 'error': '素材预览不可用'}), 422


@app.route('/api/cupsy/source/<token>', methods=['GET', 'HEAD'])
def cupsy_asset_source(token):
    serializer = URLSafeTimedSerializer(app.config['SECRET_KEY'], salt='cupsy-asset-source')
    try:
        # Verify signature before resolving the account-specific lifetime.
        payload = serializer.loads(token)
        source_asset = task_db.get_provider_asset(payload.get('asset_id'))
        with profile_runtime.profile_scope(profile_runtime.asset_selection(source_asset)):
            ttl = max(CUPSY_ASSET_SOURCE_MIN_TTL, int(_cupsy_settings().get(
                'asset_token_ttl_seconds', CUPSY_ASSET_SOURCE_MIN_TTL) or CUPSY_ASSET_SOURCE_MIN_TTL))
        payload = serializer.loads(token, max_age=ttl)
    except SignatureExpired:
        return jsonify({'success': False, 'error': '素材地址已过期'}), 410
    except BadSignature:
        return jsonify({'success': False, 'error': '素材地址无效'}), 404
    asset = task_db.get_provider_asset(payload.get('asset_id'))
    if (
        not asset or asset.get('deleted_at') or asset.get('sha256') != payload.get('sha256')
        or not os.path.isfile(asset['local_path'])
    ):
        return jsonify({'success': False, 'error': '素材不存在'}), 404
    return send_file(asset['local_path'], mimetype=asset.get('mime_type'), conditional=True)


def _delete_cupsy_asset(asset_id):
    asset = task_db.get_provider_asset(asset_id)
    if not asset or asset.get('deleted_at'):
        return False, 404, '素材不存在'
    # 多条本机记录可能指向同一远端素材，任一条被占用都不能删除，删除后一并标记。
    records = task_db.cupsy_records_sharing_remote(asset)
    if any(task_db.provider_asset_has_active_tasks(record['id']) for record in records):
        return False, 409, '素材正被进行中的任务使用'
    if asset.get('external_asset_id'):
        deleted, status, error = cupsy_library.delete_remote(asset['external_asset_id'], asset)
        if not deleted:
            return False, status, error
    now = task_db.utcnow()
    for record in records:
        task_db.update_provider_asset(
            record['id'], status='deleted', deleted_at=now, next_run_at=None,
            lease_owner=None, lease_until=None, error=None,
        )
    for path in {record['local_path'] for record in records}:
        if task_db.provider_asset_path_in_use(path):
            continue
        for name in (path, path + '.thumb.webp'):
            try:
                os.remove(name)
            except FileNotFoundError:
                pass
    return True, 200, None


# 远端变慢时一次批量删除的总时限，其余素材留待下次。
CUPSY_BULK_DELETE_SECONDS = 45


@app.route('/api/cupsy/assets/bulk-delete', methods=['POST'])
def bulk_delete_cupsy_assets():
    data = request.get_json(silent=True) or {}
    raw_ids, external_ids = data.get('ids', []), data.get('external_ids', [])
    if not isinstance(raw_ids, list) or not isinstance(external_ids, list) or not (raw_ids or external_ids):
        return jsonify({'success': False, 'error': 'ids 必须是非空数组'}), 400
    if any(not isinstance(value, str) or not cupsy_library.REMOTE_ID.fullmatch(value) for value in external_ids):
        return jsonify({'success': False, 'error': 'external_ids 包含无效素材 ID'}), 400
    if len(raw_ids) + len(external_ids) > 100:
        return jsonify({'success': False, 'error': '单次最多删除 100 个素材'}), 400
    if any(not isinstance(asset_id, int) or isinstance(asset_id, bool) for asset_id in raw_ids):
        return jsonify({'success': False, 'error': 'ids 包含无效素材 ID'}), 400
    asset_ids = list(dict.fromkeys(raw_ids))
    if any(asset_id <= 0 for asset_id in asset_ids):
        return jsonify({'success': False, 'error': 'ids 包含无效素材 ID'}), 400

    deleted_ids, missing_ids, failed = [], [], []
    # 打开页面后可能已登记为本机记录，此时按本机记录删除，保留任务占用检查。
    limit = time.monotonic() + CUPSY_BULK_DELETE_SECONDS
    for key in [*asset_ids, *dict.fromkeys(external_ids)]:
        if time.monotonic() > limit:
            failed.append({'id': key, 'status': 503, 'error': 'Cupsy 响应较慢，本次未处理，请稍后重试'})
            continue
        known = task_db.get_cupsy_asset_by_external_id(key) if isinstance(key, str) else {'id': key}
        deleted, status_code, error = _delete_cupsy_asset(known['id']) if known else cupsy_library.delete_remote(key)
        if deleted:
            deleted_ids.append(key)
        elif status_code == 404:
            missing_ids.append(key)
        else:
            failed.append({'id': key, 'status': status_code, 'error': error})
    return jsonify({
        'success': not failed,
        'deleted': len(deleted_ids),
        'deleted_ids': deleted_ids,
        'missing_ids': missing_ids,
        'failed': failed,
    })


@app.route('/api/cupsy/assets/<int:asset_id>', methods=['DELETE'])
def delete_cupsy_asset(asset_id):
    deleted, status_code, error = _delete_cupsy_asset(asset_id)
    if not deleted:
        return jsonify({'success': False, 'error': error}), status_code
    return jsonify({'success': True})


def _validate_video_settings(model_key, spec, ratio, duration, resolution, output_format, video_mode, fast, files_data):
    if duration != -1 and not spec['duration_min'] <= duration <= spec['duration_max']:
        return f'{model_key} 不支持的视频时长: {duration}'
    if resolution not in spec['resolutions']:
        return f'{model_key} 不支持的视频分辨率: {resolution}'
    if output_format not in spec['output_formats']:
        return f'{model_key} 不支持的输出格式: {output_format}'
    if fast and not spec['fast']:
        return f'{model_key} 不支持快速模式'
    if fast and resolution not in cost_estimate.FAST_UNIT_PRICE_USD:
        return 'Seedance 2.0 快速模式仅支持 480p 或 720p'

    if video_mode == 'keyframe':
        has_first = bool(files_data.get('first_frame'))
        has_last = bool(files_data.get('last_frame'))
        if has_last and not has_first:
            return '设置尾帧时必须同时提供首帧'
        if model_key == SEEDANCE_25 and (has_first or has_last) and ratio != 'adaptive':
            return 'Seedance 2.5 首尾帧模式仅支持 adaptive 画幅'
        return None

    ref_images = files_data.get('ref_images', [])
    ref_videos = files_data.get('ref_videos', [])
    ref_audios = files_data.get('ref_audios', [])
    if len(ref_images) > spec['max_ref_images']:
        return f'{model_key} 最多支持 {spec["max_ref_images"]} 张参考图片'
    if len(ref_videos) > spec['max_ref_videos']:
        return f'{model_key} 最多支持 {spec["max_ref_videos"]} 个参考视频'
    if len(ref_audios) > spec['max_ref_audios']:
        return f'{model_key} 最多支持 {spec["max_ref_audios"]} 个参考音频'
    if ref_audios and not spec['audio_only'] and not (ref_images or ref_videos):
        return 'Seedance 2.0 使用参考音频时还必须提供参考图片或视频'
    return None


@app.route('/api/video/provider', methods=['GET'])
def get_video_provider_info():
    cupsy = _cupsy_settings()
    cupsy_model = cupsy_video.normalize_model(cupsy.get('model'))
    return jsonify({
        'success': True,
        'current': 'ark',
        'fast_available': _video_fast_available(ARK_VIDEO_CONFIG),
        'providers': {
            'ark': {
                'available': bool(ARK_VIDEO_CONFIG.get('api_key')), 'models': [SEEDANCE_20, SEEDANCE_25],
                'managed_by_profiles': isinstance(ARK_VIDEO_CONFIG, profile_runtime.ProfileConfig) and ARK_VIDEO_CONFIG.has_db_source(),
                # False while only the repository placeholder is present: Seedance 2.5 submissions return 400.
                'seedance_2_5_configured': not is_placeholder_endpoint_id(
                    ARK_VIDEO_CONFIG.get('seedance_2_5_model') or deployment_seedance_25_endpoint()),
                'model_capabilities': {
                    SEEDANCE_20: {
                        'resolutions': ['480p', '720p', '1080p'],
                        'output_formats': ['mp4'],
                    },
                    SEEDANCE_25: {
                        'resolutions': ['480p', '720p', '1080p'],
                        'output_formats': ['mp4', 'mov'],
                    },
                },
            },
            'cupsy': {
                'available': bool(cupsy['api_key']),
                'managed_by_profiles': isinstance(CUPSY_VIDEO_CONFIG, profile_runtime.ProfileConfig) and CUPSY_VIDEO_CONFIG.has_db_source(),
                'source_ready': _cupsy_source_ready(cupsy),
                'models': list(cupsy_video.MODELS),
                'model': cupsy_model if cupsy_model in cupsy_video.MODELS else SEEDANCE_25,
                'model_capabilities': {m: cupsy_video.capabilities(m) for m in cupsy_video.MODELS},
            },
            kling_video.PROVIDER: {
                'available': bool(KLING_VIDEO_CONFIG.get('api_key')),
                'managed_by_profiles': True,
                'models': list(kling_video.MODELS),
                'model': kling_video.KLING_45,
                'model_capabilities': {m: kling_video.capabilities() for m in kling_video.MODELS},
            },
        },
    })


@app.route('/api/audio/provider', methods=['GET'])
def get_audio_provider_info():
    settings = _cupsy_audio_settings()
    default_model = str(settings.get('model') or CUPSY_AUDIO_MODEL).strip().lower()
    if default_model not in AUDIO_MODEL_SPECS:
        default_model = CUPSY_AUDIO_MODEL
    active_spec = AUDIO_MODEL_SPECS[default_model]
    models_caps = {
        model_id: {
            'formats': list(spec['formats']),
            'default_format': spec['default_format'],
            'ogg_opus_sample_rate': spec['ogg_opus_sample_rate'],
            'sample_rates': sorted(CUPSY_AUDIO_SAMPLE_RATES),
            'speaker_aliases': sorted(CUPSY_AUDIO_SPEAKERS),
            'max_duration_seconds': spec['max_duration_seconds'],
            'max_audio_references': spec['max_audio_references'],
            'max_image_references': spec['max_image_references'],
            'max_video_references': spec['max_video_references'],
            'max_prompt_code_points': spec['max_prompt_code_points'],
            'subtitle_formats': list(spec['subtitle_formats']),
        }
        for model_id, spec in AUDIO_MODEL_SPECS.items()
    }
    return jsonify({
        'success': True,
        'current': 'cupsy',
        'providers': {
            'cupsy': {
                'available': bool(settings['api_key']),
                'managed_by_profiles': isinstance(CUPSY_AUDIO_CONFIG, profile_runtime.ProfileConfig) and CUPSY_AUDIO_CONFIG.has_db_source(),
                'source_ready': _cupsy_source_ready(settings),
                'model': default_model,
                'models': list(CUPSY_AUDIO_MODELS),
            },
        },
        'capabilities': {
            'formats': list(CUPSY_AUDIO_FORMATS),
            'sample_rates': sorted(CUPSY_AUDIO_SAMPLE_RATES),
            'speaker_aliases': sorted(CUPSY_AUDIO_SPEAKERS),
            'subtitle_formats': list(CUPSY_AUDIO_SUBTITLE_FORMATS),
            'max_duration_seconds': active_spec['max_duration_seconds'],
            'max_audio_references': active_spec['max_audio_references'],
            'max_image_references': active_spec['max_image_references'],
            'max_video_references': active_spec['max_video_references'],
            'max_prompt_code_points': active_spec['max_prompt_code_points'],
            'models': models_caps,
        },
    })


def _parse_audio_list(value, field_name):
    if isinstance(value, str):
        try:
            value = json.loads(value)
        except ValueError as error:
            raise ValueError(f'{field_name} 必须是数组') from error
    if value is None:
        return []
    if not isinstance(value, list):
        raise ValueError(f'{field_name} 必须是数组')
    return value


@app.route('/api/audio/generate', methods=['POST'])
def generate_audio():
    blocked = _group_run_guard()
    if blocked:
        return blocked
    settings = _cupsy_audio_settings()
    if not settings['api_key']:
        return jsonify({'success': False, 'error': 'Cupsy 未配置 API Key'}), 400

    has_files = bool(request.files)
    data = request.form if has_files else (request.get_json(silent=True) or {})
    model = str(data.get('model') or settings.get('model') or CUPSY_AUDIO_MODEL).strip().lower()
    if model not in AUDIO_MODEL_SPECS:
        return jsonify({'success': False, 'error': 'Cupsy 音频端点仅支持 Seed Audio 1.0 或 Seed Audio 1.5'}), 400
    spec = AUDIO_MODEL_SPECS[model]
    model_label = 'Seed Audio 1.5' if model == SEED_AUDIO_15 else 'Seed Audio 1.0'

    prompt = normalize_newlines(str(data.get('prompt') or data.get('text_prompt') or '')).strip()
    if not prompt:
        return jsonify({'success': False, 'error': '请填写音频提示词'}), 400
    if len(prompt) > spec['max_prompt_code_points']:
        return jsonify({'success': False, 'error': f'音频提示词不能超过 {spec["max_prompt_code_points"]} 个字符'}), 400

    output_format = str(data.get('output_format') or spec['default_format']).strip().lower()
    if output_format not in spec['formats']:
        if model == SEED_AUDIO_10:
            return jsonify({'success': False, 'error': 'Seed Audio 1.0 音频格式仅支持 MP3、WAV 或 OGG Opus'}), 400
        return jsonify({'success': False, 'error': '音频格式仅支持 WAV、MP3、PCM 或 OGG Opus'}), 400
    try:
        sample_rate = int(data.get('sample_rate') or 44100)
    except (TypeError, ValueError):
        return jsonify({'success': False, 'error': 'sample_rate 必须是整数'}), 400
    if sample_rate not in CUPSY_AUDIO_SAMPLE_RATES:
        return jsonify({'success': False, 'error': '不支持的音频采样率'}), 400
    if spec['ogg_opus_sample_rate'] and output_format == 'ogg_opus' and sample_rate != spec['ogg_opus_sample_rate']:
        return jsonify({'success': False, 'error': f'Seed Audio 1.5 使用 OGG Opus 格式时采样率必须为 {spec["ogg_opus_sample_rate"]} Hz'}), 400

    enable_subtitle = as_bool(data.get('enable_subtitle', True), default=True)
    raw_subtitle_format = str(data.get('subtitle_format') or '').strip().lower()
    if spec['subtitle_formats']:
        subtitle_format = raw_subtitle_format or 'srt'
        if subtitle_format not in spec['subtitle_formats']:
            return jsonify({'success': False, 'error': '字幕格式仅支持 SRT 或 JSONL'}), 400
    else:
        if raw_subtitle_format:
            return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持自定义字幕格式'}), 400
        subtitle_format = None

    reference_mode = str(data.get('reference_mode') or 'none').strip().lower()
    if reference_mode not in {'none', 'audio', 'image', 'video'}:
        return jsonify({'success': False, 'error': '参考模式仅支持 none、audio、image 或 video'}), 400
    if reference_mode == 'video' and spec['max_video_references'] <= 0:
        return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持视频参考'}), 400
    speaker = str(data.get('speaker') or '').strip().lower()
    if speaker and speaker not in CUPSY_AUDIO_SPEAKERS:
        return jsonify({'success': False, 'error': '不支持的预设声线'}), 400
    if speaker and reference_mode == 'image':
        return jsonify({'success': False, 'error': '预设声线不能与图片参考同时使用'}), 400
    if speaker and reference_mode == 'none':
        reference_mode = 'audio'

    if reference_mode == 'none':
        allowed_kinds = set()
    elif reference_mode == 'image':
        allowed_kinds = {'image'}
    elif reference_mode == 'video':
        allowed_kinds = {'video'}
    else:
        allowed_kinds = {'audio', 'video'} if spec['max_video_references'] > 0 else {'audio'}

    try:
        raw_assets = _parse_audio_list(data.get('cupsy_assets', []), 'cupsy_assets')
        raw_media_refs = _parse_audio_list(data.get('reference_media_urls', []), 'reference_media_urls')
    except ValueError as error:
        return jsonify({'success': False, 'error': str(error)}), 400

    resolved_cupsy_assets = []
    explicit_profile = bool(data.get('profile_id'))
    for raw_asset in raw_assets:
        if isinstance(raw_asset, dict):
            raw_id = raw_asset.get('id')
            raw_role = str(raw_asset.get('role') or '').strip().lower()
        else:
            raw_id = raw_asset
            raw_role = ''
        try:
            asset = task_db.get_provider_asset(raw_id)
        except (TypeError, ValueError):
            asset = None
        issue = ('', 400) if not asset or asset.get('deleted_at') else _cupsy_reference_issue(asset, settings, explicit_profile)
        if issue:
            return jsonify({'success': False, 'error': issue[0] or 'Cupsy 音频参考素材无效或类型不匹配'}), issue[1]
        asset_kind = asset.get('kind')
        if asset_kind not in {'image', 'audio', 'video'}:
            return jsonify({'success': False, 'error': 'Cupsy 音频参考素材无效或类型不匹配'}), 400
        expected_role = f'reference_{asset_kind}'
        if raw_role and raw_role != expected_role:
            return jsonify({'success': False, 'error': 'Cupsy 音频参考素材角色与类型不匹配'}), 400
        if asset_kind == 'video' and spec['max_video_references'] <= 0:
            return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持视频参考'}), 400
        if reference_mode == 'none' or asset_kind not in allowed_kinds:
            return jsonify({'success': False, 'error': 'Cupsy 音频参考素材无效或类型不匹配'}), 400
        resolved_cupsy_assets.append((asset, expected_role, asset_kind))

    resolved_media_refs = []
    has_library_media_ref = False
    for raw_ref in raw_media_refs:
        if not isinstance(raw_ref, str) or not raw_ref:
            return jsonify({'success': False, 'error': '音频参考素材地址无效'}), 400
        if reference_mode == 'none':
            return jsonify({'success': False, 'error': '纯文本模式不能包含参考素材'}), 400
        cupsy_match = _CUPSY_REF_TOKEN_RE.fullmatch(raw_ref)
        if cupsy_match:
            asset = task_db.get_provider_asset(int(cupsy_match.group(1)))
            issue = ('', 400) if not asset or asset.get('deleted_at') else _cupsy_reference_issue(asset, settings, explicit_profile)
            if issue:
                return jsonify({'success': False, 'error': issue[0] or 'Cupsy 音频参考素材无效或类型不匹配'}), issue[1]
            asset_kind = asset.get('kind')
            if asset_kind == 'video' and spec['max_video_references'] <= 0:
                return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持视频参考'}), 400
            if asset_kind not in allowed_kinds:
                return jsonify({'success': False, 'error': 'Cupsy 音频参考素材无效或类型不匹配'}), 400
            resolved_media_refs.append(('cupsy', asset, asset_kind))
        else:
            row, path, err, status = _resolve_library_media_url(raw_ref, {'image', 'audio', 'video'}, label='音频参考素材')
            if not path:
                return jsonify({'success': False, 'error': err}), status or 400
            ref_kind = row['kind']
            if ref_kind == 'video' and spec['max_video_references'] <= 0:
                return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持视频参考'}), 400
            if ref_kind not in allowed_kinds:
                if allowed_kinds == {'image'}:
                    return jsonify({'success': False, 'error': '参考素材仅支持图片类型'}), 400
                if allowed_kinds == {'video'}:
                    return jsonify({'success': False, 'error': '参考素材仅支持视频类型'}), 400
                if allowed_kinds == {'audio'}:
                    return jsonify({'success': False, 'error': '参考素材仅支持音频类型'}), 400
                return jsonify({'success': False, 'error': '音频参考素材类型不匹配'}), 400
            ext = os.path.splitext(path)[1].lower()
            if ref_kind == 'audio' and ext not in {'.wav', '.mp3'}:
                return jsonify({'success': False, 'error': '参考音频仅支持 WAV 或 MP3'}), 400
            if ref_kind == 'video' and ext not in {'.mp4', '.mov'}:
                return jsonify({'success': False, 'error': '参考视频仅支持 MP4 或 MOV'}), 400
            resolved_media_refs.append(('library', (row, path), ref_kind))
            has_library_media_ref = True

    uploads = request.files.getlist('references') if has_files else []
    upload_items = [
        (upload, (upload.mimetype or 'application/octet-stream').split(';', 1)[0].strip().lower().split('/', 1)[0])
        for upload in uploads
    ]
    watermark = as_bool(data.get('watermark', False))
    if data.get('canvas_node_id'):
        # Canvas audio nodes: the request must match the saved node (AUDIO-NAME-DEBT-20261115).
        # profile_runtime has already bound workflow/revision/node/provider; defaults mirror
        # CANVAS_AUDIO_DEFAULTS in client/src/lib/generationSettings.js. Canvas audio has no
        # watermark option, so it must stay off.
        import canvas_store
        saved_workflow = canvas_store.workflow(data['canvas_workflow_id'])
        node = next((n for n in saved_workflow['document']['nodes'] if n['id'] == data['canvas_node_id']), None)
        if not node or node.get('type') != 'audio':
            return jsonify({'success': False, 'error': '音频节点不存在，请重新载入画布'}), 404
        saved = node.get('params') or {}
        provider_model = str(settings.get('model') or CUPSY_AUDIO_MODEL).strip().lower()
        if provider_model not in AUDIO_MODEL_SPECS:
            provider_model = CUPSY_AUDIO_MODEL
        saved_model = str(saved.get('model') or provider_model).strip().lower()
        saved_speaker = saved.get('speaker') or ''
        saved_enable_subtitle = saved.get('enable_subtitle', True)
        expected = {
            'model': saved_model,
            'speaker': saved_speaker,
            'output_format': saved.get('output_format', 'mp3'),
            'sample_rate': saved.get('sample_rate', 48000),
            'enable_subtitle': saved_enable_subtitle,
            'watermark': False,
        }
        actual = {
            'model': model,
            'speaker': speaker,
            'output_format': output_format,
            'sample_rate': sample_rate,
            'enable_subtitle': enable_subtitle,
            'watermark': watermark,
        }
        if saved_model == SEED_AUDIO_15 and saved_enable_subtitle:
            expected['subtitle_format'] = saved.get('subtitle_format') or 'srt'
            actual['subtitle_format'] = subtitle_format
        # Reference mode is derived from the submitted references plus the saved voice, as
        # canvasApi.js derives it; runs before uploads are persisted so a 409 leaves zero
        # orphan provider_assets.
        canvas_ref_kinds = (
            [kind for _, _, kind in resolved_cupsy_assets]
            + [kind for _, _, kind in resolved_media_refs]
            + [kind for _, kind in upload_items]
        )
        if any(k == 'image' for k in canvas_ref_kinds):
            derived_mode = 'image'
        elif any(k == 'audio' for k in canvas_ref_kinds) or saved_speaker:
            derived_mode = 'audio'
        elif any(k == 'video' for k in canvas_ref_kinds):
            derived_mode = 'video'
        else:
            derived_mode = 'none'
        if actual != expected or reference_mode != derived_mode:
            return jsonify({'success': False, 'error': '音频参数与已保存节点不一致，请重新载入画布后再生成'}), 409

    allowed_audio_mimes = {'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/mpeg', 'audio/mp3'}
    allowed_video_mimes = {'video/mp4', 'video/quicktime'}
    for upload, inferred_kind in upload_items:
        if inferred_kind not in {'image', 'audio', 'video'}:
            return jsonify({'success': False, 'error': '素材类型与文件 MIME 类型不一致'}), 400
        if reference_mode == 'none':
            return jsonify({'success': False, 'error': '纯文本模式不能包含参考素材'}), 400
        if inferred_kind == 'video' and spec['max_video_references'] <= 0:
            return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持视频参考'}), 400
        if inferred_kind not in allowed_kinds:
            return jsonify({'success': False, 'error': '素材类型与文件 MIME 类型不一致'}), 400
        raw_mime = (upload.mimetype or 'application/octet-stream').split(';', 1)[0].strip().lower()
        ext = os.path.splitext(upload.filename or '')[1].lower()
        stream_name = getattr(upload.stream, 'name', None)
        disk_ext = os.path.splitext(stream_name)[1].lower() if isinstance(stream_name, str) else ''
        if inferred_kind == 'audio':
            if (
                raw_mime not in allowed_audio_mimes
                or (ext and ext not in {'.wav', '.mp3'})
                or (disk_ext and disk_ext not in {'.wav', '.mp3'})
            ):
                return jsonify({'success': False, 'error': '参考音频仅支持 WAV 或 MP3'}), 400
        if inferred_kind == 'video':
            if (
                raw_mime not in allowed_video_mimes
                or (ext and ext not in {'.mp4', '.mov'})
                or (disk_ext and disk_ext not in {'.mp4', '.mov'})
            ):
                return jsonify({'success': False, 'error': '参考视频仅支持 MP4 或 MOV'}), 400

    all_kinds = (
        [kind for _, _, kind in resolved_cupsy_assets]
        + [kind for _, _, kind in resolved_media_refs]
        + [kind for _, kind in upload_items]
    )
    image_count = sum(1 for k in all_kinds if k == 'image')
    audio_count = sum(1 for k in all_kinds if k == 'audio')
    video_count = sum(1 for k in all_kinds if k == 'video')
    audio_and_speaker_count = audio_count + (1 if speaker else 0)

    if reference_mode == 'none':
        if all_kinds or speaker:
            return jsonify({'success': False, 'error': '纯文本模式不能包含参考素材'}), 400
    elif reference_mode == 'image':
        if audio_count or video_count or speaker:
            return jsonify({'success': False, 'error': '图片参考不能与声线、音频或视频参考同时使用'}), 400
        if image_count != spec['max_image_references']:
            return jsonify({'success': False, 'error': '图片参考模式必须且只能使用 1 张图片'}), 400
    elif reference_mode == 'video':
        if image_count or audio_count:
            return jsonify({'success': False, 'error': '视频参考模式不支持混入图片或音频参考'}), 400
        if video_count != spec['max_video_references']:
            return jsonify({'success': False, 'error': '视频参考模式必须且只能使用 1 条视频参考'}), 400
        if audio_and_speaker_count > spec['max_audio_references']:
            return jsonify({'success': False, 'error': f'{model_label} 最多支持 {spec["max_audio_references"]} 个音频或声线参考'}), 400
    elif reference_mode == 'audio':
        if image_count:
            return jsonify({'success': False, 'error': '图片参考不能与音频或视频参考混用'}), 400
        if video_count > spec['max_video_references']:
            if spec['max_video_references'] <= 0:
                return jsonify({'success': False, 'error': 'Seed Audio 1.0 不支持视频参考'}), 400
            return jsonify({'success': False, 'error': f'{model_label} 最多支持 {spec["max_video_references"]} 条视频参考'}), 400
        if audio_and_speaker_count > spec['max_audio_references']:
            return jsonify({'success': False, 'error': f'{model_label} 最多支持 {spec["max_audio_references"]} 个音频或声线参考'}), 400

    pending_links = []
    try:
        if has_library_media_ref or upload_items:
            _cupsy_source_url({'id': 0, 'sha256': 'configuration-check'})
        for asset, role, _kind in resolved_cupsy_assets:
            pending_links.append((asset, role, len(pending_links)))
        for source_type, payload, ref_kind in resolved_media_refs:
            if source_type == 'cupsy':
                asset = payload
            else:
                row, path = payload
                asset = create_cupsy_asset_from_path(path, ref_kind, row['name'])
            pending_links.append((asset, f'reference_{ref_kind}', len(pending_links)))
        for upload, upload_kind in upload_items:
            asset = create_cupsy_asset_from_upload(upload, upload_kind)
            pending_links.append((asset, f'reference_{upload_kind}', len(pending_links)))
    except ValueError as error:
        return jsonify({'success': False, 'error': str(error)}), 400

    params = {
        'model': model,
        'output_format': output_format,
        'sample_rate': sample_rate,
        'enable_subtitle': enable_subtitle,
        'watermark': watermark,
        'reference_mode': reference_mode,
        'speaker': speaker or None,
    }
    if model == SEED_AUDIO_15:
        params['subtitle_format'] = subtitle_format
    task_id = task_db.create_task('audio', prompt, params, provider='cupsy', status='pending')
    output_dir = storage.task_output_dir('audio', task_id)
    task_db.update_task(task_id, output_dir=output_dir)
    for asset, role, position in pending_links:
        task_db.link_task_provider_asset(task_id, asset['id'], role, position)
        task_db.link_asset(asset['local_path'], task_id, expires_at=None)
    cost_estimate.store_snapshot(task_id)
    agent_access.references_ready(task_id)
    return jsonify({
        'success': True,
        'queued': True,
        'task_id': task_id,
        'provider': 'cupsy',
        'status': 'pending',
    }), 202


def _build_ark_body(
    prompt, ratio, duration, resolution, fast, generate_audio, return_last_frame,
    video_mode, files_data, provider_config=None, model_id=None,
    model_key=SEEDANCE_20, output_format='mp4',
):
    """构建 Ark (BytePlus) 请求体"""
    prov = provider_config or ARK_VIDEO_CONFIG
    model = model_id or prov.get('model', 'dreamina-seedance-2-0-260128')

    content = []
    if prompt:
        content.append({'type': 'text', 'text': prompt})

    if video_mode == 'keyframe':
        if files_data.get('first_frame'):
            content.append({'type': 'image_url', 'image_url': {'url': files_data['first_frame']}, 'role': 'first_frame'})
        if files_data.get('last_frame'):
            content.append({'type': 'image_url', 'image_url': {'url': files_data['last_frame']}, 'role': 'last_frame'})
    else:
        for img in files_data.get('ref_images', []):
            content.append({'type': 'image_url', 'image_url': {'url': img}, 'role': 'reference_image'})
        for vid in files_data.get('ref_videos', []):
            content.append({'type': 'video_url', 'video_url': {'url': vid}, 'role': 'reference_video'})
        for aud in files_data.get('ref_audios', []):
            content.append({'type': 'audio_url', 'audio_url': {'url': aud}, 'role': 'reference_audio'})

    body = {
        'model': model,
        'content': content,
        'ratio': ratio,
        'duration': duration,
        'resolution': resolution,
        'generate_audio': generate_audio,
        'watermark': False,
        'return_last_frame': return_last_frame
    }
    if model_key == SEEDANCE_25:
        body['output_format'] = output_format
    return body


def _untouched_result_data_url(raw, image):
    """Data URL of a generated result's own bytes, or None when it must be re-encoded.

    BytePlus accepts faces only from unmodified outputs of the same account. Anything else is
    re-encoded, which also drops EXIF (location, camera) from the user's own photos.
    """
    if image.format not in {'PNG', 'JPEG'} or storage.image_has_alpha(image) or image.getexif().get(0x0112, 1) != 1:
        return None
    import media_library
    candidates = [raw]
    if image.format == 'PNG':
        # Task file downloads carry the prompt and parameters as extra text chunks.
        candidates.append(storage.strip_png_text(raw, png_metadata.build_text_entries('', {})))
    for data in candidates:
        if media_library.is_generated_content(hashlib.sha256(data).hexdigest()):
            return f'data:image/{image.format.lower()};base64,{base64.b64encode(data).decode("ascii")}'
    return None


def _reference_image_data_url(file_storage):
    file_storage.seek(0)
    raw = file_storage.read()
    if len(raw) >= ARK_VIDEO_MAX_IMAGE_BYTES:
        raise ValueError('单张参考图片必须小于 30 MB')
    with Image.open(io.BytesIO(raw)) as raw_image:
        image = storage.apply_exif_orientation(raw_image)
        try:
            width, height = image.size
            if not 300 <= width <= 6000 or not 300 <= height <= 6000:
                raise ValueError('参考图片宽高必须在 300 到 6000 像素之间')
            ratio = width / height
            if not 0.4 <= ratio <= 2.5:
                raise ValueError('参考图片宽高比必须在 0.4 到 2.5 之间')
            untouched = _untouched_result_data_url(raw, raw_image)
            if untouched:
                return untouched
            rgb = image.convert('RGB')
            try:
                return f'data:image/png;base64,{image_to_base64(rgb)}'
            finally:
                if rgb is not image:
                    rgb.close()
        finally:
            if image is not raw_image:
                image.close()


def _reference_audio_data_url(file_storage):
    filename = getattr(file_storage, 'filename', '') or ''
    extension = os.path.splitext(filename)[1].lower()
    if extension not in {'.wav', '.mp3'}:
        raise ValueError('参考音频仅支持 WAV 或 MP3')
    file_storage.seek(0)
    raw = file_storage.read()
    if len(raw) >= ARK_VIDEO_MAX_AUDIO_BYTES:
        raise ValueError('单个参考音频必须小于 15 MB')
    mime = 'audio/wav' if extension == '.wav' else 'audio/mp3'
    return f'data:{mime};base64,{base64.b64encode(raw).decode("utf-8")}'


def _reference_image_data_url_from_path(path):
    if os.path.getsize(path) >= ARK_VIDEO_MAX_IMAGE_BYTES:
        raise _ReferenceMediaError('单张参考图片必须小于 30 MB', 400)
    with open(path, 'rb') as handle:
        raw = handle.read()
    with Image.open(io.BytesIO(raw)) as raw_image:
        image = storage.apply_exif_orientation(raw_image)
        try:
            width, height = image.size
            if not 300 <= width <= 6000 or not 300 <= height <= 6000:
                raise _ReferenceMediaError('参考图片宽高必须在 300 到 6000 像素之间', 400)
            ratio = width / height
            if not 0.4 <= ratio <= 2.5:
                raise _ReferenceMediaError('参考图片宽高比必须在 0.4 到 2.5 之间', 400)
            untouched = _untouched_result_data_url(raw, raw_image)
            if untouched:
                return untouched
            rgb = image.convert('RGB')
            try:
                return f'data:image/png;base64,{image_to_base64(rgb)}'
            finally:
                if rgb is not image:
                    rgb.close()
        finally:
            if image is not raw_image:
                image.close()


def _reference_audio_data_url_from_path(path, filename=''):
    ext = os.path.splitext(path)[1].lower() or os.path.splitext(filename or '')[1].lower()
    if ext not in {'.wav', '.mp3'}:
        raise _ReferenceMediaError('参考音频仅支持 WAV 或 MP3', 400)
    if os.path.getsize(path) >= ARK_VIDEO_MAX_AUDIO_BYTES:
        raise _ReferenceMediaError('单个参考音频必须小于 15 MB', 400)
    with open(path, 'rb') as handle:
        raw = handle.read()
    mime = 'audio/wav' if ext == '.wav' else 'audio/mp3'
    return f'data:{mime};base64,{base64.b64encode(raw).decode("utf-8")}'


def _stage_library_video_for_ark(path, row):
    ext = os.path.splitext(path)[1].lower()
    if ext not in ALLOWED_VIDEO_EXTENSIONS:
        raise _ReferenceMediaError('不支持的视频文件类型', 400)
    fname = f'{uuid.uuid4()}{ext}'
    public_url = build_public_url(f'/api/upload_video/{fname}')
    if not public_url:
        raise _ReferenceMediaError('视频参考需要在 config.json 中配置 deployment.public_base_url', 400)
    os.makedirs(UPLOAD_VIDEO_DIR, exist_ok=True)
    filepath = os.path.join(UPLOAD_VIDEO_DIR, fname)
    temp_path = f'{filepath}.tmp'
    try:
        if not video_tracks.write_clean_copy(path, temp_path, ext):
            try:
                os.link(path, temp_path)
            except OSError:
                shutil.copyfile(path, temp_path)
        os.replace(temp_path, filepath)
    finally:
        if os.path.exists(temp_path):
            os.remove(temp_path)
    storage.register_file(None, 'video_upload', filepath, row.get('mime_type') or 'video/mp4', storage.upload_expiry())
    return filepath, public_url


def _cleanup_staged_videos(paths):
    for filepath in paths or ():
        if filepath and os.path.isfile(filepath):
            try:
                os.remove(filepath)
                task_db.delete_asset(filepath)
            except OSError:
                pass


def _read_video_optional_url(has_files, data, field_name):
    raw = request.form.get(field_name) if has_files else (data or {}).get(field_name)
    if raw is None or raw == '':
        return None
    if not isinstance(raw, str):
        raise _ReferenceMediaError(f'{field_name} 必须是字符串', 400)
    return raw


def _read_video_url_list(has_files, data, field_name):
    raw = request.form.get(field_name) if has_files else (data or {}).get(field_name)
    if raw is None or raw == '':
        return []
    if isinstance(raw, str):
        try:
            raw = json.loads(raw)
        except ValueError:
            raise _ReferenceMediaError(f'{field_name} 必须是数组', 400) from None
    if not isinstance(raw, list):
        raise _ReferenceMediaError(f'{field_name} 必须是数组', 400)
    if any(not isinstance(item, str) or not item.strip() for item in raw):
        raise _ReferenceMediaError(f'{field_name} 包含无效地址', 400)
    return raw


def _resolve_ordered_media_slots(uploads, raw_urls, expected_kind, label):
    """Merge multipart uploads and canonical library URLs in exact client-declared order."""
    if not raw_urls:
        return [('upload', item) for item in uploads]
    slots = []
    used_indices = set()
    for entry in raw_urls:
        upload_match = _UPLOAD_SLOT_REF_RE.fullmatch(entry)
        if upload_match:
            idx = int(upload_match.group(1))
            if idx < 0 or idx >= len(uploads) or idx in used_indices:
                raise _ReferenceMediaError(f'{label}上传索引无效', 400)
            used_indices.add(idx)
            slots.append(('upload', uploads[idx]))
        else:
            row, path, err, status = _resolve_library_media_url(entry, {expected_kind}, label=label)
            if not path:
                raise _ReferenceMediaError(err, status or 400)
            slots.append(('library', (row, path)))
    if len(used_indices) != len(uploads):
        raise _ReferenceMediaError(f'{label}上传文件与引用列表数量不匹配', 400)
    return slots


def _parse_files(has_files, video_mode, model_spec=None, data=None):
    """从请求中提取文件数据与素材库直连引用，统一为 Ark 请求结构"""
    files_data = {}
    spec = model_spec or VIDEO_MODEL_SPECS[SEEDANCE_20]
    first_frame_url = _read_video_optional_url(has_files, data, 'first_frame_url')
    last_frame_url = _read_video_optional_url(has_files, data, 'last_frame_url')
    ref_image_urls = _read_video_url_list(has_files, data, 'ref_image_urls')
    ref_video_urls = _read_video_url_list(has_files, data, 'ref_video_urls')
    ref_audio_urls = _read_video_url_list(has_files, data, 'ref_audio_urls')

    if video_mode == 'keyframe':
        if ref_image_urls or ref_video_urls or ref_audio_urls:
            raise _ReferenceMediaError('首尾帧模式不接受参考素材列表', 400)
        img_files = request.files.getlist('image') if has_files else []
        last_files = request.files.getlist('last_image') if has_files else []
        if img_files and first_frame_url:
            raise _ReferenceMediaError('首尾帧各限一张，不能重复提供首帧', 400)
        if last_files and last_frame_url:
            raise _ReferenceMediaError('首尾帧各限一张，不能重复提供尾帧', 400)
        if img_files:
            files_data['first_frame'] = _reference_image_data_url(img_files[0])
        elif first_frame_url:
            _row, path, err, status = _resolve_library_media_url(first_frame_url, {'image'}, label='首帧参考图片')
            if not path:
                raise _ReferenceMediaError(err, status or 400)
            files_data['first_frame'] = _reference_image_data_url_from_path(path)
        if last_files:
            files_data['last_frame'] = _reference_image_data_url(last_files[0])
        elif last_frame_url:
            _row, path, err, status = _resolve_library_media_url(last_frame_url, {'image'}, label='尾帧参考图片')
            if not path:
                raise _ReferenceMediaError(err, status or 400)
            files_data['last_frame'] = _reference_image_data_url_from_path(path)
        return files_data

    if first_frame_url or last_frame_url:
        raise _ReferenceMediaError('全能参考模式不接受首尾帧引用', 400)

    ref_imgs = request.files.getlist('ref_images') if has_files else []
    image_slots = _resolve_ordered_media_slots(ref_imgs, ref_image_urls, 'image', '参考图片')
    if image_slots:
        if len(image_slots) > spec['max_ref_images']:
            raise _ReferenceMediaError(f'最多支持 {spec["max_ref_images"]} 张参考图片', 400)
        files_data['ref_images'] = [
            _reference_image_data_url(payload) if kind == 'upload' else _reference_image_data_url_from_path(payload[1])
            for kind, payload in image_slots
        ]

    ref_auds = request.files.getlist('ref_audios') if has_files else []
    audio_slots = _resolve_ordered_media_slots(ref_auds, ref_audio_urls, 'audio', '参考音频')
    if audio_slots:
        if len(audio_slots) > spec['max_ref_audios']:
            raise _ReferenceMediaError(f'最多支持 {spec["max_ref_audios"]} 个参考音频', 400)
        files_data['ref_audios'] = [
            _reference_audio_data_url(payload) if kind == 'upload' else _reference_audio_data_url_from_path(payload[1], payload[0].get('name', ''))
            for kind, payload in audio_slots
        ]

    ref_vids = request.files.getlist('ref_videos') if has_files else []
    if len(ref_vids) + len(ref_video_urls) > spec['max_ref_videos']:
        raise _ReferenceMediaError(f'最多支持 {spec["max_ref_videos"]} 个参考视频', 400)

    # Validate all library video URLs before staging any file on disk.
    resolved_video_entries = []
    for url in ref_video_urls:
        if url.strip().startswith('/api/canvas/media'):
            row, path, err, status = _resolve_library_media_url(url, {'video'}, label='参考视频')
            if not path:
                raise _ReferenceMediaError(err, status or 400)
            resolved_video_entries.append(('library', (row, path)))
        else:
            resolved_video_entries.append(('url', url))

    staged_video_paths = []
    try:
        if ref_vids or resolved_video_entries:
            files_data['ref_videos'] = []
            files_data['ref_video_paths'] = []
            for f in ref_vids:
                filepath, public_url = save_temp_file(f, suffix='.mp4')
                if not public_url:
                    raise _ReferenceMediaError('视频参考需要在 config.json 中配置 deployment.public_base_url', 400)
                staged_video_paths.append(filepath)
                files_data['ref_videos'].append(public_url)
                files_data['ref_video_paths'].append(filepath)
            for entry_kind, payload in resolved_video_entries:
                if entry_kind == 'library':
                    row, path = payload
                    filepath, public_url = _stage_library_video_for_ark(path, row)
                    staged_video_paths.append(filepath)
                    files_data['ref_videos'].append(public_url)
                    files_data['ref_video_paths'].append(filepath)
                else:
                    files_data['ref_videos'].append(payload)
    except Exception:
        _cleanup_staged_videos(staged_video_paths)
        raise
    if staged_video_paths:
        files_data['_staged_video_paths'] = staged_video_paths
    return files_data


def _persist_ark_video_references(task_id, output_dir, files_data):
    images = [(role, files_data[role]) for role in ('first_frame', 'last_frame') if files_data.get(role)]
    images += [(f'reference_image_{index}', data_url) for index, data_url in enumerate(files_data.get('ref_images', []), 1)]
    references = []
    for stem, data_url in images:
        jpeg = data_url.startswith('data:image/jpeg;')
        references.append(('input_image', f'{stem}.{"jpg" if jpeg else "png"}', 'image/jpeg' if jpeg else 'image/png', data_url))
    for index, data_url in enumerate(files_data.get('ref_audios', []), 1):
        mime_type = data_url.split(';', 1)[0].removeprefix('data:')
        extension = 'mp3' if mime_type == 'audio/mp3' else 'wav'
        references.append((
            'input_audio', f'reference_audio_{index}.{extension}', mime_type, data_url,
        ))

    for kind, filename, mime_type, data_url in references:
        path = os.path.join(output_dir, filename)
        storage.save_data_url(data_url, path)
        storage.register_file(task_id, kind, path, mime_type)

    for path in files_data.get('ref_video_paths', []):
        if os.path.isfile(path):
            storage.register_file(task_id, 'input_video', path, expires_at=None)


def _cupsy_reference_durations(pending_links, planned_inputs):
    """Probe local references before creating any provider assets or generation task."""
    for asset, _role, _position in pending_links:
        if asset['kind'] in ('audio', 'video'):
            yield asset['kind'], cost_estimate.probe_duration(asset['local_path'])
    for src, payload, kind, _role in planned_inputs:
        if kind not in ('audio', 'video'):
            continue
        if src == 'library':
            yield kind, cost_estimate.probe_duration(str(payload[1]))
        elif src == 'upload_video_path':
            yield kind, cost_estimate.probe_duration(payload[0])
        else:
            # A canvas snapshot is already a local file. A multipart stream can be
            # memory-backed or an anonymous FD, so spool only that case, then rewind.
            path = getattr(payload.stream, 'name', None)
            if isinstance(path, str) and os.path.isfile(path):
                yield kind, cost_estimate.probe_duration(path)
            else:
                with tempfile.NamedTemporaryFile() as temp:
                    payload.save(temp)
                    payload.stream.seek(0)
                    temp.flush()
                    seconds = cost_estimate.probe_duration(temp.name)
                yield kind, seconds


def _queue_cupsy_video(
    has_files, data, prompt, ratio, duration, resolution, fast, generate_audio,
    video_mode, requested_model, output_format='mp4',
):
    settings = _cupsy_settings()
    if not settings['api_key']:
        return jsonify({'success': False, 'error': 'Cupsy 未配置 API Key'}), 400
    incoming = request.form if has_files else data
    if incoming.get('profile_id') and 'model' not in incoming:
        requested_model = settings.get('model')
    requested_model = cupsy_video.normalize_model(requested_model or settings.get('model') or SEEDANCE_25)
    if requested_model not in cupsy_video.MODELS:
        return jsonify({'success': False, 'error': 'Cupsy 端点仅支持 Seedance 2.5 和 2.6'}), 400
    is_26 = requested_model == SEEDANCE_26
    label = 'Cupsy Seedance 2.6' if is_26 else 'Cupsy Seedance 2.5'
    if is_26:
        duration = incoming.get('duration', -1)
        generate_audio = as_bool(incoming.get('generate_audio', False))
        if 'seed' in incoming or 'camera_fixed' in incoming or as_bool(incoming.get('return_last_frame')):
            return jsonify({'success': False, 'error': f'{label} 不支持 seed、camera_fixed 或返回尾帧'}), 400
        if isinstance(duration, bool) or not isinstance(duration, (int, str)):
            return jsonify({'success': False, 'error': 'duration 必须是整数'}), 400
    try:
        duration = int(duration)
    except (TypeError, ValueError):
        return jsonify({'success': False, 'error': 'duration 必须是整数'}), 400
    if duration != -1 and (duration < 4 or duration > cupsy_video.MAX_SECONDS):
        return jsonify({'success': False, 'error': f'{label} 时长必须为 Auto 或 4 到 30 秒'}), 400
    if ratio not in cupsy_video.RATIOS:
        return jsonify({'success': False, 'error': f'不支持的视频比例: {ratio}'}), 400
    resolutions = cupsy_video.RESOLUTIONS[requested_model]
    if resolution not in resolutions:
        allowed = '、'.join(resolutions[:-1]) + ' 或 ' + resolutions[-1]
        return jsonify({'success': False, 'error': f'{label} 仅支持 {allowed}'}), 400
    output_format = ('mp4' if output_format is None else str(output_format)).strip().lower()
    if output_format not in cupsy_video.OUTPUT_FORMATS:
        return jsonify({'success': False, 'error': f'{label} 仅支持 mp4 或 mov 输出格式: {output_format}'}), 400
    if video_mode not in {'keyframe', 'reference'}:
        return jsonify({'success': False, 'error': f'不支持的视频模式: {video_mode}'}), 400
    if fast or (is_26 and as_bool(incoming.get('fast'))):
        return jsonify({'success': False, 'error': f'{label} 不支持快速模式'}), 400

    task_type = incoming.get('omni_reference_task_type', 'auto')
    if task_type not in cupsy_video.TASK_TYPES or (is_26 and video_mode == 'keyframe' and task_type != 'auto'):
        return jsonify({'success': False, 'error': '不支持的任务类型'}), 400

    raw_existing = request.form.get('cupsy_assets') if has_files else data.get('cupsy_assets', [])
    if isinstance(raw_existing, str):
        try:
            raw_existing = json.loads(raw_existing)
        except ValueError:
            return jsonify({'success': False, 'error': 'cupsy_assets 必须是数组'}), 400
    if raw_existing is None:
        raw_existing = []
    if not isinstance(raw_existing, list):
        return jsonify({'success': False, 'error': 'cupsy_assets 必须是数组'}), 400

    pending_links = []
    position = 0
    allowed_roles = {
        'first_frame': 'image', 'last_frame': 'image', 'reference_image': 'image',
        'reference_video': 'video', 'reference_audio': 'audio',
    }
    for item in raw_existing:
        if not isinstance(item, dict):
            return jsonify({'success': False, 'error': 'Cupsy 素材引用无效'}), 400
        role = item.get('role')
        try:
            asset = task_db.get_provider_asset(item.get('id'))
        except (TypeError, ValueError):
            asset = None
        if (
            role not in allowed_roles or not asset or asset.get('deleted_at')
            or asset.get('kind') != allowed_roles[role]
        ):
            return jsonify({'success': False, 'error': 'Cupsy 素材引用或角色无效'}), 400
        issue = _cupsy_reference_issue(asset, _cupsy_settings(), bool(incoming.get('profile_id')))
        if issue:
            return jsonify({'success': False, 'error': issue[0] or 'Cupsy 素材引用或角色无效'}), issue[1]
        pending_links.append((asset, role, position))
        position += 1

    try:
        first_frame_url = _read_video_optional_url(has_files, data, 'first_frame_url')
        last_frame_url = _read_video_optional_url(has_files, data, 'last_frame_url')
        ref_image_urls = _read_video_url_list(has_files, data, 'ref_image_urls')
        ref_video_urls = _read_video_url_list(has_files, data, 'ref_video_urls')
        ref_audio_urls = _read_video_url_list(has_files, data, 'ref_audio_urls')
    except _ReferenceMediaError as error:
        return jsonify({'success': False, 'error': str(error)}), error.status

    planned_inputs = []  # list of ('upload'|'library'|'upload_video_path', payload, kind, role)
    try:
        if video_mode == 'keyframe':
            roles = [link[1] for link in pending_links]
            if any(role not in ('first_frame', 'last_frame') for role in roles):
                return jsonify({'success': False, 'error': '首尾帧模式不接受参考素材角色'}), 400
            if ref_image_urls or ref_video_urls or ref_audio_urls:
                return jsonify({'success': False, 'error': '首尾帧模式不接受视频参考' if ref_video_urls else '首尾帧模式不接受参考素材列表'}), 400
            if has_files and any(request.files.getlist(key) for key in ('ref_images', 'ref_videos', 'ref_audios')):
                return jsonify({'success': False, 'error': '首尾帧模式不接受参考素材上传'}), 400
            images = request.files.getlist('image') if has_files else []
            last_images = request.files.getlist('last_image') if has_files else []
            first_count = roles.count('first_frame') + len(images) + (1 if first_frame_url else 0)
            last_count = roles.count('last_frame') + len(last_images) + (1 if last_frame_url else 0)
            if (request.form.get('canvas_workflow_id') if has_files else data.get('canvas_workflow_id')) and not first_count:
                return jsonify({'success': False, 'error': '画布首尾帧模式必须提供首帧；无图片时请选择全能参考'}), 400
            if first_count > 1 or last_count > 1 or (last_count and not first_count):
                return jsonify({'success': False, 'error': '首尾帧各限一张，尾帧必须同时提供首帧'}), 400
            for upload in images[:1]:
                planned_inputs.append(('upload', upload, 'image', 'first_frame'))
            if first_frame_url:
                row, path, err, status = _resolve_library_media_url(first_frame_url, {'image'}, label='首帧参考图片')
                if not path:
                    raise _ReferenceMediaError(err, status or 400)
                planned_inputs.append(('library', (row, path), 'image', 'first_frame'))
            for upload in last_images[:1]:
                planned_inputs.append(('upload', upload, 'image', 'last_frame'))
            if last_frame_url:
                row, path, err, status = _resolve_library_media_url(last_frame_url, {'image'}, label='尾帧参考图片')
                if not path:
                    raise _ReferenceMediaError(err, status or 400)
                planned_inputs.append(('library', (row, path), 'image', 'last_frame'))
        else:
            if (
                any(link[1] in ('first_frame', 'last_frame') for link in pending_links)
                or first_frame_url or last_frame_url
                or (has_files and (request.files.getlist('image') or request.files.getlist('last_image')))
            ):
                return jsonify({'success': False, 'error': '全能参考模式不接受首尾帧角色'}), 400
            ref_imgs = request.files.getlist('ref_images') if has_files else []
            for slot_kind, payload in _resolve_ordered_media_slots(ref_imgs, ref_image_urls, 'image', '参考图片'):
                planned_inputs.append((slot_kind, payload, 'image', 'reference_image'))
            ref_vids = request.files.getlist('ref_videos') if has_files else []
            for upload in ref_vids:
                planned_inputs.append(('upload', upload, 'video', 'reference_video'))
            for url in ref_video_urls:
                if url.strip().startswith('/api/canvas/media'):
                    row, path, err, status = _resolve_library_media_url(url, {'video'}, label='参考视频')
                    if not path:
                        raise _ReferenceMediaError(err, status or 400)
                    planned_inputs.append(('library', (row, path), 'video', 'reference_video'))
                elif '/api/upload_video/' in url:
                    filename = os.path.basename(url.rsplit('/api/upload_video/', 1)[-1])
                    path = os.path.join(UPLOAD_VIDEO_DIR, filename)
                    if not os.path.isfile(path):
                        raise _ReferenceMediaError('Cupsy 本地素材无效', 400)
                    planned_inputs.append(('upload_video_path', (path, filename), 'video', 'reference_video'))
                else:
                    raise _ReferenceMediaError('Cupsy 参考视频必须是本项目上传的文件或 Assets 素材', 400)
            ref_auds = request.files.getlist('ref_audios') if has_files else []
            for slot_kind, payload in _resolve_ordered_media_slots(ref_auds, ref_audio_urls, 'audio', '参考音频'):
                planned_inputs.append((slot_kind, payload, 'audio', 'reference_audio'))

        # Pre-validate all multipart uploads before creating any provider_assets row.
        for src, payload, kind, _role in planned_inputs:
            if src == 'upload':
                inferred_kind = (payload.mimetype or 'application/octet-stream').split('/', 1)[0]
                if inferred_kind != kind:
                    raise _ReferenceMediaError('素材类型与文件 MIME 类型不一致', 400)
    except _ReferenceMediaError as error:
        return jsonify({'success': False, 'error': str(error)}), error.status

    role_counts = {}
    for _asset, role, _position in pending_links:
        role_counts[role] = role_counts.get(role, 0) + 1
    for _src, _payload, _kind, role in planned_inputs:
        role_counts[role] = role_counts.get(role, 0) + 1
    if any(role_counts.get(role, 0) > limit for role, limit in cupsy_video.MAX_INPUTS.items()):
        return jsonify({'success': False, 'error': f'参考素材数量超过 {label} 上限'}), 400
    if not prompt.strip() and not pending_links and not planned_inputs:
        return jsonify({'success': False, 'error': '请提供 prompt 或参考素材'}), 400

    try:
        if is_26:
            cupsy_video.check_reference_durations(_cupsy_reference_durations(pending_links, planned_inputs))
        if planned_inputs:
            _cupsy_source_url({'id': 0, 'sha256': 'configuration-check'})
        for src, payload, kind, role in planned_inputs:
            if src == 'upload':
                asset = create_cupsy_asset_from_upload(payload, kind)
            elif src == 'library':
                row, path = payload
                asset = create_cupsy_asset_from_path(path, kind, row['name'])
            else:
                path, filename = payload
                asset = create_cupsy_asset_from_path(path, kind, filename)
            pending_links.append((asset, role, position))
            position += 1
    except ValueError as error:
        return jsonify({'success': False, 'error': str(error)}), 400

    params = {
        'model': requested_model,
        'ratio': ratio,
        'duration': duration,
        'resolution': resolution,
        'output_format': output_format,
        'fast': False,
        'generate_audio': bool(generate_audio),
        'return_last_frame': False,
        'video_mode': video_mode,
    }
    if is_26:
        params['watermark'] = as_bool(incoming.get('watermark'))
    if video_mode == 'reference':
        params['omni_reference_task_type'] = task_type
    # A worker must never see a partial reference list. That can change both
    # the generation and the price tier when a video reference is still missing.
    task_id = task_db.create_task('video', prompt, params, provider='cupsy', status='preparing')
    try:
        output_dir = storage.task_output_dir('video', task_id)
        task_db.update_task(task_id, output_dir=output_dir)
        for asset, role, link_position in pending_links:
            task_db.link_task_provider_asset(task_id, asset['id'], role, link_position)
            task_db.link_asset(asset['local_path'], task_id, expires_at=None)
        cost_estimate.store_snapshot(task_id)
        task_db.references_ready(task_id)
    except Exception:
        task_db.fail_task(task_id, 'Cupsy 视频参考素材准备失败')
        raise
    return jsonify({
        'success': True, 'queued': True, 'db_task_id': task_id,
        'provider': 'cupsy', 'status': 'pending',
    }), 202


def _video_post_accept_message(external_id, error):
    return f'Provider已受理（编号{external_id}），本地记录失败：{error}；请到Provider核实，勿重复提交'


def _recover_video_post_accept(db_task_id, provider, external_id, request_info, error):
    """Provider accepted the video job but recording it locally failed.

    The external ID is logged first (the database itself may be unwritable). Then one
    activation retry keeps the job pollable so the result can still be fetched; if
    that also fails, the task is failed with result_unknown and the external ID kept.
    Returns the activation result (True/False) or None when the task could not be activated.
    """
    app.logger.error(
        'video_post_accept_error task_id=%s provider=%s external_task_id=%s error=%s',
        db_task_id, provider, external_id, error,
    )
    save_error_log(
        f'{provider}_video_post_accept_error', request_info,
        {'external_task_id': external_id}, str(error),
    )
    try:
        task_db.get_db().rollback()
    except Exception:
        pass
    try:
        activated = task_db.activate_video_task(db_task_id, external_id)
        app.logger.warning(
            'video_post_accept_recovered task_id=%s external_task_id=%s activated=%s',
            db_task_id, external_id, activated,
        )
        return activated
    except Exception as retry_error:
        app.logger.error(
            'video_post_accept_retry_failed task_id=%s external_task_id=%s error=%s',
            db_task_id, external_id, retry_error,
        )
    try:
        task_db.get_db().rollback()
    except Exception:
        pass
    try:
        task_db.update_task(db_task_id, external_task_id=external_id)
    except Exception:
        app.logger.error('video_post_accept_external_id_not_saved task_id=%s external_task_id=%s',
                         db_task_id, external_id)
    try:
        task_db.fail_task_merging_result(db_task_id, _video_post_accept_message(external_id, error), {
            'result_unknown': True, 'error_type': 'post_accept_error', 'external_task_id': external_id,
        })
    except Exception:
        app.logger.error('video_post_accept_result_not_saved task_id=%s external_task_id=%s',
                         db_task_id, external_id)
    return None


def _read_ark_video_answer(resp, resp_data):
    """(external_id, None) when accepted, else (None, (message, http_status, known_failure))."""
    if resp.status_code != 200:
        err_obj = resp_data.get('error', {})
        message = mask_endpoint_ids(
            resp_data.get('message') or (err_obj.get('message') if isinstance(err_obj, dict) else '')
            or f'API 错误 {resp.status_code}')
        return None, (message, resp.status_code, True)
    external_id = resp_data.get('task_id') or resp_data.get('id')
    if not external_id:
        return None, ('供应商未返回任务 ID', 502, True)
    return external_id, None


def _submit_video_job(
    db_task_id, provider, label, url, api_key, body, upload_timeout, request_timeout,
    request_info, read_answer, find_accepted=None,
):
    """POST a video job once and record the outcome; shared by the providers without an idempotency key.

    An error after which the request may have reached the provider ends the task as
    result-unknown and is never resent. ``find_accepted`` (optional, read-only) may first
    look the job up at the provider; a job found there is polled like any accepted one.
    """
    def activate(external_id):
        try:
            activated = task_db.activate_video_task(db_task_id, external_id)
        except Exception as error:
            activated = _recover_video_post_accept(db_task_id, provider, external_id, request_info, error)
            if activated is None:
                return jsonify({
                    'success': False,
                    'error': _video_post_accept_message(external_id, error),
                    'error_type': 'post_accept_error',
                    'retryable': False,
                    'result_unknown': True,
                    'external_task_id': external_id,
                    'db_task_id': db_task_id,
                }), 502
        if not activated:
            task_db.finalize_task_cancel(db_task_id)
            notice = cancel_ark_video(db_task_id, external_id) if provider == 'ark' else None
            return jsonify({
                'success': False,
                'cancelled': True,
                'error': f'任务已取消。{notice}' if notice else '任务已取消，本地将不再轮询供应商任务',
                'db_task_id': db_task_id,
            }), 409
        return jsonify({'success': True, 'task_id': external_id, 'db_task_id': db_task_id, 'provider': provider})

    def unknown(message, error_type, status, **details):
        external_id = find_accepted() if find_accepted else None
        if external_id:
            app.logger.warning('video_submit_found_at_provider task_id=%s external_task_id=%s', db_task_id, external_id)
            return activate(external_id)
        task_db.fail_task_result_unknown(db_task_id, message, error_type)
        return jsonify({
            'success': False,
            'error': message,
            'error_type': error_type,
            'retryable': False,
            'result_unknown': True,
            **({'error_details': details} if details else {}),
            'db_task_id': db_task_id,
        }), status

    try:
        resp = HTTP.post(
            url,
            headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {api_key}'},
            json=body,
            timeout=(upload_timeout, request_timeout),
        )
    except requests.exceptions.ConnectTimeout as error:
        message = f'连接 {label} API 超时，任务尚未提交，请重试'
        task_db.fail_task(db_task_id, message)
        save_error_log(f'{provider}_video_request_error', request_info, {}, str(error))
        return jsonify({
            'success': False,
            'error': message,
            'error_type': 'connect_timeout',
            'retryable': True,
            'result_unknown': False,
            'db_task_id': db_task_id,
        }), 503
    except requests.exceptions.ReadTimeout as error:
        save_error_log(f'{provider}_video_request_timeout', request_info, {}, str(error))
        return unknown(f'{label} 在 {request_timeout} 秒内未返回，任务结果未知；系统未自动重试',
                       'upstream_timeout', 504, timeout_seconds=request_timeout)
    except requests.exceptions.RequestException as error:
        error_text = str(error)
        save_error_log(f'{provider}_video_request_error', request_info, {}, error_text)
        if 'write operation timed out' in error_text.lower():
            return unknown(f'{label} 请求体在 {upload_timeout} 秒内未上传完成，任务结果未知；系统未自动重试',
                           'upload_timeout', 504, timeout_seconds=upload_timeout)
        if not _request_not_sent(error):
            return unknown(f'{label} 请求可能已发出、结果未知（{error_text}）；系统未自动重试，请先到Provider核实',
                           'request_error_unknown', 502)
        message = f'{label} API 网络请求失败: {error_text}'
        task_db.fail_task(db_task_id, message)
        return jsonify({
            'success': False,
            'error': message,
            'error_type': 'request_error',
            'retryable': False,
            'db_task_id': db_task_id,
        }), 502
    except Exception as error:
        # Non-requests error raised inside the POST: whether bytes left cannot be proven.
        error_text = str(error)
        save_error_log(f'{provider}_video_request_error', request_info, {}, error_text)
        return unknown(f'{label} 请求可能已发出、结果未知（{error_text}）；系统未自动重试，请先到Provider核实',
                       'request_error_unknown', 502)
    try:
        resp_data = resp.json() if resp.text else {}
    except ValueError:
        resp_data = {}
    if not isinstance(resp_data, dict):
        resp_data = {}

    external_id, failure = read_answer(resp, resp_data)
    if failure:
        message, status, known_failure = failure
        if not known_failure:
            save_error_log(f'{provider}_video_request_error', request_info, {}, message)
            return unknown(f'{label} 未确认是否受理（{message}）；任务结果未知，系统未自动重试，请先到Provider核实',
                           'request_error_unknown', 502)
        task_db.fail_task(db_task_id, message)
        return jsonify({'success': False, 'error': message, 'db_task_id': db_task_id}), status
    return activate(external_id)


def _kling_query(settings, params, timeout, client=None):
    """Read-only GET /tasks. Returns (response, payload)."""
    endpoint = (settings.get('endpoint') or kling_video.DEFAULT_ENDPOINT).rstrip('/')
    response = (client or HTTP).get(
        f'{endpoint}/tasks', params=params,
        headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {settings.get("api_key", "")}'},
        timeout=timeout,
    )
    try:
        payload = response.json() if response.text else {}
    except ValueError:
        payload = {}
    return response, payload if isinstance(payload, dict) else {}


def _submit_kling_video(
    has_files, data, prompt, ratio, duration, resolution, video_mode, requested_model, output_format,
):
    settings = KLING_VIDEO_CONFIG
    model = str(requested_model or kling_video.KLING_45).strip().lower()
    try:
        duration = int(duration)
    except (TypeError, ValueError):
        return jsonify({'success': False, 'error': 'duration 必须是整数'}), 400
    cupsy_assets = request.form.get('cupsy_assets') if has_files else data.get('cupsy_assets')
    if cupsy_assets and cupsy_assets not in ('[]', []):
        return jsonify({'success': False, 'error': 'Kling 不能使用 Cupsy 远端素材，请改用本地素材库中的图片'}), 400
    if video_mode == 'reference':
        # Kling has no omni reference: without references this is plain text to video.
        referenced = any(
            _read_video_url_list(has_files, data, name) for name in ('ref_image_urls', 'ref_video_urls', 'ref_audio_urls')
        ) or (has_files and any(request.files.getlist(name) for name in ('ref_images', 'ref_videos', 'ref_audios')))
        if referenced:
            return jsonify({'success': False, 'error': kling_video.REFERENCE_ERROR}), 400
    try:
        files_data = _parse_files(has_files, video_mode, data=data)
    except _ReferenceMediaError as error:
        return jsonify({'success': False, 'error': str(error)}), error.status
    except ValueError as error:
        return jsonify({'success': False, 'error': str(error)}), 400
    if files_data.get('last_frame') and not files_data.get('first_frame'):
        return jsonify({'success': False, 'error': '设置尾帧时必须同时提供首帧'}), 400
    error = (
        kling_video.settings_error(model, resolution, ratio, duration, output_format, video_mode,
                                   bool(files_data.get('first_frame')))
        or kling_video.prompt_error(prompt)
    )
    if error:
        return jsonify({'success': False, 'error': error}), 400
    api_key = settings.get('api_key', '')
    if not api_key:
        return jsonify({'success': False, 'error': 'Kling 未配置 API Key，请先在「接口管理」添加 Kling 视频接口'}), 400

    request_id = f'ink-{uuid.uuid4().hex}'
    try:
        path, body = kling_video.build_request(prompt, resolution, ratio, duration, files_data, request_id)
    except ValueError as error:
        return jsonify({'success': False, 'error': str(error)}), 400

    db_task_id = task_db.create_task('video', prompt, {
        'model': model, 'ratio': ratio, 'duration': duration, 'resolution': resolution,
        'output_format': output_format, 'video_mode': 'keyframe',
    }, provider=kling_video.PROVIDER)
    try:
        output_dir = storage.task_output_dir('video', db_task_id)
        task_db.update_task(db_task_id, output_dir=output_dir)
        _persist_ark_video_references(db_task_id, output_dir, files_data)
        cost_estimate.store_snapshot(db_task_id)
        upload_timeout = int(settings.get('upload_timeout_seconds') or 30)
        request_timeout = int(settings.get('request_timeout_seconds') or REQUEST_TIMEOUT)
    except Exception as error:
        app.logger.exception('kling_video_prepare_failed task_id=%s', db_task_id)
        task_db.fail_task(db_task_id, str(error))
        return jsonify({'success': False, 'error': str(error), 'db_task_id': db_task_id}), 500

    def read_answer(resp, payload):
        external_id = (payload.get('data') or {}).get('id') if isinstance(payload.get('data'), dict) else None
        if kling_video.is_success(resp.status_code, payload) and external_id:
            return str(external_id), None
        rejected = kling_video.is_rejection(payload)
        status = resp.status_code if resp.status_code >= 400 else 502
        return None, (kling_video.error_message(payload, resp.status_code), status, rejected)

    def find_accepted():
        # One attempt: the user is waiting and the task is not marked unknown yet.
        try:
            response, payload = _kling_query(
                settings, {'external_task_ids': request_id}, (10, POLL_TIMEOUT), HTTP_ONCE)
        except Exception:
            return None
        if not kling_video.is_success(response.status_code, payload):
            return None
        entry = kling_video.task_of(payload, 'external_id', request_id)
        return str(entry['id']) if entry and entry.get('id') else None

    endpoint = (settings.get('endpoint') or kling_video.DEFAULT_ENDPOINT).rstrip('/')
    try:
        return _submit_video_job(
            db_task_id, kling_video.PROVIDER, kling_video.LABEL,
            f'{endpoint}{path}', api_key, body,
            upload_timeout, request_timeout, {
                'db_task_id': db_task_id, 'provider': kling_video.PROVIDER, 'model': model,
                'external_request_id': request_id,
                'frames': sum(bool(files_data.get(role)) for role in kling_video.FRAME_IDS),
            }, read_answer, find_accepted,
        )
    except Exception as error:
        # The outcome could not be saved (e.g. the database stayed locked) after the POST may have gone out.
        app.logger.exception('kling_video_outcome_not_saved task_id=%s external_request_id=%s', db_task_id, request_id)
        message = f'Kling 请求可能已发出、结果未知（本地保存失败：{error}）；系统未自动重试，请先到 Kling 核实'
        for _ in range(3):  # each attempt waits for the database's own busy timeout
            try:
                task_db.get_db().rollback()
                task_db.fail_task_result_unknown(db_task_id, message, 'request_error_unknown')
                break
            except Exception:
                app.logger.error('kling_video_unknown_not_saved task_id=%s', db_task_id)
        return jsonify({
            'success': False, 'error': message, 'error_type': 'request_error_unknown',
            'retryable': False, 'result_unknown': True, 'db_task_id': db_task_id,
        }), 502


@app.route('/api/video/generate', methods=['POST'])
def video_generate():
    """提交视频生成任务，返回 task_id"""
    blocked = _group_run_guard()
    if blocked:
        return blocked
    db_task_id = None
    try:
        has_files = bool(request.content_type and 'multipart' in request.content_type)
        data = {}

        if has_files:
            prompt = normalize_newlines(request.form.get('prompt', ''))
            ratio = request.form.get('ratio', 'adaptive')
            duration = request.form.get('duration', '5')
            duration_provided = 'duration' in request.form
            resolution = request.form.get('resolution', '720p')
            fast = request.form.get('fast', 'false').lower() == 'true'
            generate_audio = request.form.get('generate_audio', 'true').lower() == 'true'
            return_last_frame = request.form.get('return_last_frame', 'false').lower() == 'true'
            video_mode = request.form.get('video_mode', 'keyframe')
            requested_provider = request.form.get('provider')
            requested_model = request.form.get('model', SEEDANCE_20)
            output_format = request.form.get('output_format', 'mp4').strip().lower()
        else:
            data = request.get_json(silent=True) or {}
            prompt = normalize_newlines(data.get('prompt', ''))
            ratio = data.get('ratio', 'adaptive')
            duration = data.get('duration', 5)
            duration_provided = 'duration' in data
            resolution = data.get('resolution', '720p')
            fast = as_bool(data.get('fast', False))
            generate_audio = as_bool(data.get('generate_audio', True), default=True)
            return_last_frame = as_bool(data.get('return_last_frame', False))
            video_mode = data.get('video_mode', 'keyframe')
            requested_provider = data.get('provider')
            requested_model = data.get('model', SEEDANCE_20)
            raw_output_format = data.get('output_format', 'mp4')
            output_format = ('mp4' if raw_output_format is None else str(raw_output_format)).strip().lower()

        if has_files and video_mode == 'keyframe':
            first_count, last_count = len(request.files.getlist('image')), len(request.files.getlist('last_image'))
            if first_count > 1 or last_count > 1 or any(request.files.getlist(k) for k in ('ref_images', 'ref_videos', 'ref_audios')):
                return jsonify({'success': False, 'error': '首尾帧各限一张，不接受参考素材上传'}), 400
        elif has_files and video_mode == 'reference' and (request.files.getlist('image') or request.files.getlist('last_image')):
            return jsonify({'success': False, 'error': '全能参考模式不接受首尾帧上传'}), 400

        if video_mode == 'keyframe' and (request.form.get('ref_video_urls') if has_files else data.get('ref_video_urls')):
            return jsonify({'success': False, 'error': '首尾帧模式不接受视频参考'}), 400
        provider = requested_provider or 'ark'
        if provider not in {'ark', 'cupsy', kling_video.PROVIDER}:
            return jsonify({'success': False, 'error': f'不支持的视频 provider: {provider}'}), 400
        if provider == 'cupsy':
            return _queue_cupsy_video(
                has_files, data, prompt, ratio, duration, resolution, fast,
                generate_audio, video_mode, requested_model, output_format=output_format,
            )
        if provider == kling_video.PROVIDER:
            sent = request.form if has_files else data
            return _submit_kling_video(
                has_files, data, prompt, ratio, duration, sent.get('resolution') or kling_video.DEFAULT_RESOLUTION,
                video_mode, sent.get('model'), output_format,
            )
        prov = ARK_VIDEO_CONFIG
        try:
            model_key, model_id, model_spec = _resolve_video_model(requested_model, prov, fast)
        except ValueError as error:
            return jsonify({'success': False, 'error': str(error)}), 400
        if model_key == SEEDANCE_25 and not duration_provided:
            duration = -1
        try:
            duration = int(duration)
        except (TypeError, ValueError):
            return jsonify({'success': False, 'error': 'duration 必须是整数'}), 400
        if ratio not in {'adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9'}:
            return jsonify({'success': False, 'error': f'不支持的视频比例: {ratio}'}), 400
        if video_mode not in {'keyframe', 'reference'}:
            return jsonify({'success': False, 'error': f'不支持的视频模式: {video_mode}'}), 400
        staged_video_paths = []
        try:
            files_data = _parse_files(has_files, video_mode, model_spec, data=data)
            staged_video_paths = files_data.pop('_staged_video_paths', [])
            if video_mode == 'keyframe' and (request.form.get('canvas_workflow_id') if has_files else data.get('canvas_workflow_id')) and not files_data.get('first_frame'):
                _cleanup_staged_videos(staged_video_paths)
                return jsonify({'success': False, 'error': '画布首尾帧模式必须提供首帧；无图片时请选择全能参考'}), 400
        except _ReferenceMediaError as ve:
            return jsonify({'success': False, 'error': str(ve)}), ve.status
        except ValueError as ve:
            return jsonify({'success': False, 'error': str(ve)}), 400

        app.logger.warning(
            'Video generate [%s/%s]: ratio=%s, duration=%s, resolution=%s, fast=%s, '
            'audio=%s, return_last_frame=%s, mode=%s, output=%s',
            provider, model_key, ratio, duration, resolution, fast, generate_audio,
            return_last_frame, video_mode, output_format,
        )

        settings_error = _validate_video_settings(
            model_key, model_spec, ratio, duration, resolution, output_format,
            video_mode, fast, files_data,
        )
        if settings_error:
            _cleanup_staged_videos(staged_video_paths)
            return jsonify({'success': False, 'error': settings_error}), 400

        if not prompt and not files_data:
            _cleanup_staged_videos(staged_video_paths)
            return jsonify({'success': False, 'error': '请提供 prompt 或参考素材'}), 400

        api_key = prov.get('api_key', '')
        endpoint = prov.get('endpoint', '')
        if not api_key:
            _cleanup_staged_videos(staged_video_paths)
            return jsonify({'success': False, 'error': f'{provider} 未配置 API Key'}), 400

        body = _build_ark_body(
            prompt, ratio, duration, resolution, fast, generate_audio,
            return_last_frame, video_mode, files_data, prov,
            model_id=model_id, model_key=model_key, output_format=output_format,
        )
        url = f'{endpoint}/api/v3/contents/generations/tasks'
        request_body_bytes = len(
            json.dumps(body, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
        )
        if request_body_bytes > ARK_VIDEO_MAX_REQUEST_BYTES:
            _cleanup_staged_videos(staged_video_paths)
            return jsonify({'success': False, 'error': '提交给 Ark 的请求体不能超过 64 MB'}), 400

        params = {
            'model': model_key,
            'ratio': ratio,
            'duration': duration,
            'resolution': resolution,
            'output_format': output_format,
            'fast': fast,
            'generate_audio': generate_audio,
            'return_last_frame': return_last_frame,
            'video_mode': video_mode,
        }
        ref_video_paths = list(files_data.get('ref_video_paths', []))
        for ref_url in files_data.get('ref_videos', []):
            if isinstance(ref_url, str) and '/api/upload_video/' in ref_url:
                fname = ref_url.rsplit('/api/upload_video/', 1)[-1]
                fp = os.path.join(UPLOAD_VIDEO_DIR, os.path.basename(fname))
                if fp not in ref_video_paths and os.path.isfile(fp):
                    ref_video_paths.append(fp)
        if ref_video_paths:
            params['ref_video_paths'] = ref_video_paths
        if files_data.get('ref_videos'):
            params['ref_video_urls'] = files_data['ref_videos']

        db_task_id = task_db.create_task('video', prompt, params, provider=provider)
        output_dir = storage.task_output_dir('video', db_task_id)
        task_db.update_task(db_task_id, output_dir=output_dir)
        _persist_ark_video_references(db_task_id, output_dir, files_data)
        cost_estimate.store_snapshot(db_task_id)

        upload_timeout, request_timeout = resolve_ark_timeouts(prov)

        request_info = {
            'db_task_id': db_task_id,
            'provider': provider,
            'model': model_key,
            'request_body_bytes': request_body_bytes,
            'reference_images': len(files_data.get('ref_images', [])),
            'reference_videos': len(files_data.get('ref_videos', [])),
            'reference_audios': len(files_data.get('ref_audios', [])),
        }
        return _submit_video_job(
            db_task_id, provider, provider, url, api_key, body, upload_timeout, request_timeout,
            request_info, _read_ark_video_answer,
        )

    except agent_access.AgentError:
        raise
    except Exception as e:
        if db_task_id is not None:
            task_db.fail_task(db_task_id, str(e))
        print(f'Error submitting video task: {e}')
        import traceback
        traceback.print_exc()
        return jsonify({'success': False, 'error': str(e)}), 500


# Ark status → 统一状态映射
ARK_STATUS_MAP = {
    'queued': 'TASK_STATUS_QUEUED',
    'running': 'TASK_STATUS_PROCESSING',
    'succeeded': 'TASK_STATUS_SUCCEED',
    'failed': 'TASK_STATUS_FAILED',
    'expired': 'TASK_STATUS_FAILED',
    'cancelled': 'TASK_STATUS_FAILED',
}
ARK_END_REASONS = {'expired': 'BytePlus 任务超过期限未完成，已过期', 'cancelled': '任务已在 BytePlus 取消'}


ARK_CANCEL_SECONDS = 15
ARK_CANCEL_UNCONFIRMED = '未能确认 BytePlus 是否已取消，可能仍会生成并计费'


@profile_runtime.task_context
def cancel_ark_video(task_id, external_id=None, deadline=None):
    """Withdraw a locally cancelled Ark video while it is still queued at BytePlus.

    DELETE also erases the record of a finished job, so it is sent only after a query
    says ``queued``. Returns a notice when the job may still be billed, else None.
    All requests together stop at ``deadline`` (monotonic seconds).
    """
    deadline = deadline or time.monotonic() + ARK_CANCEL_SECONDS
    external_id = external_id or (task_db.get_task(task_id) or {}).get('external_task_id')
    if not external_id:
        return None
    request_args = {
        'url': f'{ARK_VIDEO_CONFIG.get("endpoint", "")}/api/v3/contents/generations/tasks/{external_id}',
        'headers': {'Authorization': f'Bearer {ARK_VIDEO_CONFIG.get("api_key", "")}'},
    }

    def send(method):
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise requests.Timeout('cancel deadline reached')
        return method(**request_args, timeout=(remaining / 4, remaining * 3 / 4))

    def query():
        response = send(HTTP_ONCE.get)
        payload = response.json() if response.status_code == 200 else None
        return payload.get('status') if isinstance(payload, dict) else None

    try:
        status = query()
        if status == 'queued':
            if send(HTTP_ONCE.delete).status_code == 200:
                return None
            status = query()  # it may have started in between
    except (requests.RequestException, ValueError):
        status = None
    app.logger.info('ark_video_cancel task_id=%s provider_status=%s', task_id, status)
    if status in {'failed', 'expired', 'cancelled'}:
        return None
    if status == 'running':
        return 'BytePlus 已开始生成，无法撤回，仍会照常计费'
    if status == 'succeeded':
        return 'BytePlus 已生成完成，仍会计费'
    return ARK_CANCEL_UNCONFIRMED


def cancel_ark_videos(task_ids):
    """Withdraw several videos at once within one shared deadline; returns {task_id: notice}."""
    deadline = time.monotonic() + ARK_CANCEL_SECONDS

    def cancel(task_id):
        try:
            return cancel_ark_video(task_id, deadline=deadline)
        except Exception as error:  # the local cancel already happened; never fail the request
            app.logger.warning('ark_video_cancel_failed task_id=%s error=%s', task_id, type(error).__name__)
            return ARK_CANCEL_UNCONFIRMED

    if len(task_ids) <= 1:
        notices = [cancel(task_id) for task_id in task_ids]
    else:
        with ThreadPoolExecutor(max_workers=min(8, len(task_ids))) as executor:
            notices = list(executor.map(cancel, task_ids))
    return {task_id: notice for task_id, notice in zip(task_ids, notices) if notice}


# ============================================================
# Task Management API
# ============================================================

WORKSPACE_STATE_KEYS = {
    'img_tabs', 'img_activeTab', 'appMode',
    'vid_tabs', 'vid_activeTab',
    'audio_form',
    'gallery_preferences',
    # Last interface chosen per canvas generation node type (image/video/audio).
    'canvas_provider_preferences',
}


def _terminal_cancel_error(task):
    status = task.get('status') if isinstance(task, dict) else None
    result = task.get('result') if isinstance(task, dict) and isinstance(task.get('result'), dict) else {}
    if status == 'succeeded':
        return '任务已完成，无法取消'
    if status == 'failed' and result.get('result_unknown'):
        return '任务结果未知（可能已计费），已结束，无法取消'
    if status == 'failed':
        return '任务已失败，无法取消'
    return '任务已取消'


@app.route('/api/tasks/<int:task_id>/cancel', methods=['POST'])
@profile_runtime.task_context
def api_cancel_task(task_id):
    task = task_db.get_task(task_id)
    if not task:
        return jsonify({'success': False, 'error': '任务不存在'}), 404
    if task.get('status') in task_db.TERMINAL_TASK_STATUSES:
        return jsonify({
            'success': False,
            'code': 'task_terminal',
            'status': task['status'],
            'error': _terminal_cancel_error(task),
            'task': public_task(task),
        }), 409
    if task.get('provider') == 'cupsy' and task.get('type') in {'audio', 'video'} and task.get('external_task_id'):
        settings = _cupsy_audio_settings() if task.get('type') == 'audio' else _cupsy_settings()
        resource_path = (
            f'/v1/audio/generations/{task["external_task_id"]}'
            if task.get('type') == 'audio'
            else f'/v1/videos/{task["external_task_id"]}'
        )
        if settings['api_key']:
            try:
                response = HTTP.delete(
                    f'{settings.get("endpoint", "https://cupsy.io").rstrip("/")}{resource_path}',
                    headers=_cupsy_headers(settings=settings), timeout=(10, profile_runtime.setting('request_timeout_seconds', 30)),
                )
                if response.status_code not in {200, 202, 204, 404, 409}:
                    app.logger.warning(
                        'cupsy_video_cancel_failed task_id=%s status=%s', task_id, response.status_code
                    )
            except requests.RequestException:
                app.logger.warning('cupsy_video_cancel_request_failed task_id=%s', task_id)
    outcome = task_db.request_task_cancel_detail(task_id)
    if outcome is None:
        return jsonify({'success': False, 'error': '任务不存在'}), 404
    fresh = task_db.get_task(task_id)
    if outcome['already_terminal']:
        return jsonify({
            'success': False,
            'code': 'task_terminal',
            'status': outcome['status'],
            'error': _terminal_cancel_error(fresh or {'status': outcome['status']}),
            'task': public_task(fresh),
        }), 409
    # When cancellation completes immediately without a worker lease (e.g. pending or unleased
    # polling task), the worker will never claim it again: run canvas write-back and group-run
    # advancement right away so downstream branches block and finished runs finalize cleanly.
    if outcome['status'] == 'cancelled' and outcome['changed']:
        try:
            import canvas_writeback
            canvas_writeback.apply_task_result_safely(task_id)
        except Exception:
            app.logger.exception('canvas_cancel_writeback_failed task_id=%s', task_id)
        try:
            import canvas_group_run
            canvas_group_run.on_task_terminal(task_id)
        except Exception:
            app.logger.exception('canvas_cancel_group_run_failed task_id=%s', task_id)
    # After the local state, so a poll in between cannot turn the cancel into a failure.
    notice = cancel_ark_videos([task_id]).get(task_id) if outcome['changed'] and task_db.is_ark_video(fresh) else None
    return jsonify({'success': True, 'status': outcome['status'], 'task': public_task(fresh),
                    **({'provider_notice': notice} if notice else {})})


@app.route('/api/tasks/<int:task_id>/retry', methods=['POST'])
@profile_runtime.task_context
def api_retry_task(task_id):
    task = task_db.get_task(task_id)
    if not task:
        return jsonify({'success': False, 'error': '任务不存在'}), 404
    # GROUP-RUN D2: retrying a member node's task is a manual generation of that node.
    task_params = task.get('params') if isinstance(task.get('params'), dict) else {}
    blocked = _group_run_conflict(task_params.get('canvas_workflow_id'), task_params.get('canvas_node_id'))
    if blocked:
        return blocked
    if task.get('deleted_at') is not None:
        return jsonify({'success': False, 'error': '请先从回收站恢复任务'}), 409
    if task['type'] != 'image':
        return jsonify({'success': False, 'error': '视频任务请复用参数后重新提交'}), 409
    if task['status'] not in ('failed', 'cancelled'):
        return jsonify({'success': False, 'error': '仅失败或已取消的任务可以重试'}), 409
    retry_provider = task.get('provider') or (task.get('params') or {}).get('provider')
    if retry_provider not in API_PROVIDERS:
        # Never clone an unsupported-provider task into a new pending row.
        return jsonify({
            'success': False, 'error': UNSUPPORTED_RETRY_ERROR, 'code': 'provider_unsupported',
        }), 400
    result = task.get('result')
    if isinstance(result, dict) and result.get('result_unknown'):
        body = request.get_json(silent=True) or {}
        if not isinstance(body, dict) or body.get('confirm_duplicate_billing') is not True:
            return jsonify({
                'success': False,
                'error': '该任务结果未知，请求可能已发出并已计费；请先到Provider核实，确认后再重试',
                'code': 'result_unknown_confirm_required',
            }), 409

    retry_params = dict(task.get('params') or {})
    retry_params.pop('_cupsy_request', None)
    retry_params.pop('_cupsy_idempotency_key', None)
    retry_id = task_db.create_task(
        'image', task.get('prompt') or '', retry_params,
        provider=task.get('provider'), status='preparing', retry_of=task_id,
    )
    output_dir, _ = storage.clone_image_inputs(task_id, retry_id)
    if task.get('provider') == 'cupsy':
        with profile_runtime.profile_scope(profile_runtime.load_selection(retry_params)):
            for index, asset in enumerate(task_db.list_assets(retry_id)):
                if asset['kind'] == 'input_image':
                    imported = create_cupsy_asset_from_path(asset['path'], 'image')
                    task_db.link_task_provider_asset(retry_id, imported['id'], 'reference_image', index)
    task_db.update_task(
        retry_id, output_dir=output_dir, status='pending', next_run_at=task_db.utcnow(),
    )
    if task.get('favorite'):
        task_db.set_task_favorite(retry_id, True)
        task_db.replace_task_favorite_groups(
            retry_id,
            [group['id'] for group in task.get('favorite_groups', [])],
        )
    return jsonify({'success': True, 'task_id': retry_id, 'task': public_task(task_db.get_task(retry_id))}), 202


@app.route('/api/images/inspect', methods=['POST'])
def api_inspect_image():
    upload = request.files.get('file')
    if not upload or not upload.filename:
        return jsonify({'success': False, 'error': '缺少图片文件'}), 400
    try:
        metadata = storage.inspect_uploaded_image(upload)
        return jsonify({'success': True, 'image': metadata})
    except (OSError, ValueError, UnidentifiedImageError):
        return jsonify({'success': False, 'error': '图片格式无效或文件已损坏'}), 400


@app.route('/api/layer/projects', methods=['GET', 'POST'])
def api_layer_projects():
    if request.method == 'GET':
        return jsonify({'success': True, 'projects': [public_layer_project(item) for item in task_db.list_layer_projects()]})
    import media_library
    import provider_profiles
    if request.is_json:
        fields = request.get_json(silent=True)
        if not isinstance(fields, dict):
            return jsonify({'success': False, 'error': '请求体须为 JSON 对象'}), 400
        upload = None
    else:
        fields = request.form
        upload = request.files.get('image')
    source_media_id = fields.get('source_media_id')
    if not source_media_id and (not upload or not upload.filename):
        return jsonify({'success': False, 'error': '请选择需要分解的 PNG 或 JPEG 图片'}), 400
    # decompose=0 only stores the source as a project (listed immediately, no task);
    # the studio then queues decomposition through /decompose when the user asks.
    raw_decompose = fields.get('decompose', '1')
    decompose = raw_decompose if isinstance(raw_decompose, bool) else str(raw_decompose).strip().lower() not in {'0', 'false', 'no'}
    try:
        canvas_context = _extract_canvas_context(fields)
        raw_size = str(fields.get('size', 'auto') or 'auto')
        requested_size = 'auto' if raw_size.lower() == 'auto' else raw_size.upper()
        if requested_size not in {'auto', '1K', '1.5K', '2K'}:
            raise ValueError('图层分解分辨率仅支持 Auto、1K、1.5K 或 2K')
        selected_profile = None
        if decompose:
            selected_profile = _resolve_layer_profile(fields.get('profile_id'))
            with profile_runtime.profile_scope(selected_profile):
                provider, provider_config = get_layer_provider_config(selected_profile)
                if not get_provider_key(provider, provider_config):
                    raise ValueError('Ark 未配置 API Key')
                layer_options.options(fields, get_provider_default_model(provider, provider_config))
        if source_media_id:
            media_row, src_path, metadata, size_bytes = _resolve_layer_media_source(source_media_id)
            source_name = media_row['name']
            name = (str(fields.get('name') or '').strip() or os.path.splitext(source_name)[0] or '未命名项目')[:120]
            project_id = task_db.create_layer_project(name, source_name, None, {**metadata, **canvas_context})
            project_dir = os.path.join(storage.WORKSPACE_ASSET_DIR, 'layer_projects', str(project_id))
            source_path = os.path.join(project_dir, 'source.png')
            _snapshot_layer_source(str(src_path), source_path)
            stored_metadata = storage.inspect_image(source_path)
            stored_metadata['original_format'] = metadata['format']
            stored_metadata['size_bytes'] = size_bytes
            stored_metadata['source_media_id'] = media_row['id']
            stored_metadata.update(canvas_context)
            task_db.update_layer_project(project_id, source_path=source_path, source_metadata=stored_metadata)
        else:
            upload.stream.seek(0, os.SEEK_END)
            size_bytes = upload.stream.tell()
            upload.stream.seek(0)
            metadata = storage.inspect_uploaded_image(upload)
            _validate_layer_source(metadata, size_bytes)
            name = (str(fields.get('name') or '').strip() or os.path.splitext(upload.filename)[0] or '未命名项目')[:120]
            project_id = task_db.create_layer_project(name, upload.filename, None, {**metadata, **canvas_context})
            project_dir = os.path.join(storage.WORKSPACE_ASSET_DIR, 'layer_projects', str(project_id))
            source_path = os.path.join(project_dir, 'source.png')
            storage.save_uploaded_image(upload, source_path)
            stored_metadata = storage.inspect_image(source_path)
            stored_metadata['original_format'] = metadata['format']
            stored_metadata['size_bytes'] = size_bytes
            stored_metadata.update(canvas_context)
            task_db.update_layer_project(project_id, source_path=source_path, source_metadata=stored_metadata)
        project = task_db.get_layer_project(project_id)
        if not decompose:
            return jsonify({
                'success': True, 'project_id': project_id, 'task_id': None,
                'project': public_layer_project(project),
            }), 201
        task_id = _queue_layer_task(
            project, normalize_newlines(fields.get('prompt', '')), requested_size, fields, profile=selected_profile,
        )
        return jsonify({
            'success': True, 'project_id': project_id, 'task_id': task_id,
            'project': public_layer_project(task_db.get_layer_project(project_id)),
        }), 202
    except provider_profiles.ProfileError as error:
        return jsonify({'success': False, 'error': str(error)}), error.status
    except media_library.MediaError as error:
        return _media_error_response(error)
    except (OSError, ValueError, UnidentifiedImageError) as error:
        return jsonify({'success': False, 'error': str(error)}), 400


@app.route('/api/layer/projects/<int:project_id>', methods=['GET', 'PUT', 'DELETE'])
def api_layer_project(project_id):
    project = task_db.get_layer_project(project_id)
    if not project:
        return jsonify({'success': False, 'error': '图层项目不存在'}), 404
    if request.method == 'GET':
        return jsonify({'success': True, 'project': public_layer_project(project)})
    if request.method == 'DELETE':
        current = project.get('current_task') or {}
        if current.get('status') in task_db.ACTIVE_TASK_STATUSES:
            return jsonify({'success': False, 'error': '项目仍在分解中，请等待任务结束后删除'}), 409
        task_ids = {revision['task_id'] for revision in project.get('revisions', [])}
        if project.get('current_task_id'):
            task_ids.add(project['current_task_id'])
        task_db.update_layer_project(project_id, deleted_at=task_db.utcnow())
        for task_id in task_ids:
            task = task_db.get_task(task_id)
            if task:
                storage.remove_task_files(task)
                task_db.delete_task(task_id)
        source_dir = os.path.dirname(project.get('source_path') or '')
        expected_root = os.path.abspath(os.path.join(storage.WORKSPACE_ASSET_DIR, 'layer_projects'))
        if source_dir and os.path.commonpath([expected_root, os.path.abspath(source_dir)]) == expected_root:
            shutil.rmtree(source_dir, ignore_errors=True)
        import canvas_cleanup
        canvas_cleanup.compact_deleted_layer_projects(project_id=project_id)
        return jsonify({'success': True})
    data = request.get_json(silent=True) or {}
    document = data.get('document')
    if not isinstance(document, dict) or not isinstance(document.get('layers', []), list):
        return jsonify({'success': False, 'error': '图层文档格式无效'}), 400
    if len(document['layers']) > 100 or len(json.dumps(document).encode()) > 16 * 1024 * 1024:
        return jsonify(success=False, error='图层文档最多100层、16MB元数据'), 400
    document = restore_layer_remote_fields(document, project)
    updated = task_db.save_layer_document(project_id, document, data.get('revision'))
    if not updated:
        return jsonify({'success': False, 'error': '项目已在其他页面更新，请刷新后重试'}), 409
    return jsonify({'success': True, 'project': public_layer_project(updated)})


@app.route('/api/layer/projects/<int:project_id>/source', methods=['GET', 'POST', 'PUT'])
def api_layer_project_source(project_id):
    project = task_db.get_layer_project(project_id)
    if request.method == 'GET':
        if not project or not project.get('source_path') or not os.path.isfile(project['source_path']):
            return jsonify({'success': False, 'error': '源图片不存在'}), 404
        return send_file(project['source_path'], conditional=True, max_age=3600)
    if not project:
        return jsonify({'success': False, 'error': '图层项目不存在'}), 404
    current = project.get('current_task') or {}
    if current.get('status') in task_db.ACTIVE_TASK_STATUSES:
        return jsonify({'success': False, 'error': '当前项目已有分解任务正在执行，暂不能更换源图'}), 409
    import media_library
    data = request.get_json(silent=True) or {}
    source_media_id = data.get('source_media_id') if isinstance(data, dict) else None
    if not source_media_id:
        return jsonify({'success': False, 'error': '请提供有效的源素材编号'}), 400
    try:
        media_row, src_path, metadata, size_bytes = _resolve_layer_media_source(source_media_id)
        project_dir = os.path.join(storage.WORKSPACE_ASSET_DIR, 'layer_projects', str(project_id))
        source_path = os.path.join(project_dir, 'source.png')
        _snapshot_layer_source(str(src_path), source_path)
        stored_metadata = storage.inspect_image(source_path)
        stored_metadata['original_format'] = metadata['format']
        stored_metadata['size_bytes'] = size_bytes
        stored_metadata['source_media_id'] = media_row['id']
        task_db.update_layer_project(
            project_id, source_name=media_row['name'], source_path=source_path, source_metadata=stored_metadata,
        )
        return jsonify({'success': True, 'project': public_layer_project(task_db.get_layer_project(project_id))})
    except media_library.MediaError as error:
        return _media_error_response(error)
    except (OSError, ValueError, UnidentifiedImageError) as error:
        return jsonify({'success': False, 'error': str(error)}), 400


@app.route('/api/layer/projects/<int:project_id>/decompose', methods=['POST'])
def api_decompose_layer_project(project_id):
    project = task_db.get_layer_project(project_id)
    if not project:
        return jsonify({'success': False, 'error': '图层项目不存在'}), 404
    current = project.get('current_task') or {}
    if current.get('status') in task_db.ACTIVE_TASK_STATUSES:
        return jsonify({'success': False, 'error': '当前项目已有分解任务正在执行'}), 409
    import media_library
    import provider_profiles
    data = request.get_json(silent=True)
    if data is None:
        data = {}
    if not isinstance(data, dict):
        return jsonify({'success': False, 'error': '请求体须为 JSON 对象'}), 400
    try:
        selected_profile = _resolve_layer_profile(data.get('profile_id'))
        if data.get('source_media_id'):
            media_row, src_path, metadata, size_bytes = _resolve_layer_media_source(data.get('source_media_id'))
            normalized_size = 'auto' if str(data.get('size', 'auto')).lower() == 'auto' else str(data.get('size', 'auto')).upper()
            if normalized_size not in {'auto', '1K', '1.5K', '2K'}:
                raise ValueError('图层分解分辨率仅支持 Auto、1K、1.5K 或 2K')
            with profile_runtime.profile_scope(selected_profile):
                provider, provider_config = get_layer_provider_config(selected_profile)
                if not get_provider_key(provider, provider_config):
                    raise ValueError('Ark 未配置 API Key')
                layer_options.options(data, get_provider_default_model(provider, provider_config))
            project_dir = os.path.join(storage.WORKSPACE_ASSET_DIR, 'layer_projects', str(project_id))
            source_path = os.path.join(project_dir, 'source.png')
            _snapshot_layer_source(str(src_path), source_path)
            stored_metadata = storage.inspect_image(source_path)
            stored_metadata['original_format'] = metadata['format']
            stored_metadata['size_bytes'] = size_bytes
            stored_metadata['source_media_id'] = media_row['id']
            stored_metadata.update(_preserved_canvas_context(project.get('source_metadata')))
            task_db.update_layer_project(
                project_id, source_name=media_row['name'], source_path=source_path, source_metadata=stored_metadata,
            )
            project = task_db.get_layer_project(project_id)
        task_id = _queue_layer_task(
            project, normalize_newlines(data.get('prompt', '')), data.get('size', 'auto'), data, profile=selected_profile,
        )
        return jsonify({'success': True, 'task_id': task_id, 'project_id': project_id}), 202
    except provider_profiles.ProfileError as error:
        return jsonify({'success': False, 'error': str(error)}), error.status
    except media_library.MediaError as error:
        return _media_error_response(error)
    except (OSError, ValueError, UnidentifiedImageError) as error:
        return jsonify({'success': False, 'error': str(error)}), 400


@app.route('/api/layer/projects/<int:project_id>/save-to-library', methods=['POST'])
def api_save_layer_to_library(project_id):
    project = task_db.get_layer_project(project_id)
    if not project:
        return jsonify({'success': False, 'error': '图层项目不存在'}), 404
    import media_library
    try:
        upload = request.files.get('file') if not request.is_json else None
        if upload and upload.filename:
            folder_id = (request.form.get('folder_id') or '').strip() or None
            filename = _sanitize_library_filename(
                request.form.get('name') or upload.filename, f"{project['name']}-合成", '.png',
            )
            media_item, deduplicated = media_library.save_upload(
                upload.stream, filename, folder_id=folder_id, origin='save_as',
            )
            return jsonify({'success': True, 'media': media_item, 'deduplicated': deduplicated}), (200 if deduplicated else 201)

        data = request.get_json(silent=True) if request.is_json else request.form
        if not isinstance(data, dict) and not hasattr(data, 'get'):
            return jsonify({'success': False, 'error': '请提供需要保存的图层或合成图'}), 400
        layer_id = data.get('layer_id')
        if not layer_id:
            return jsonify({'success': False, 'error': '请指定要保存的图层或上传合成图'}), 400
        layers = (project.get('document') or {}).get('layers') or []
        layer = next((item for item in layers if str(item.get('id')) == str(layer_id)), None)
        if not layer:
            return jsonify({'success': False, 'error': '指定图层不存在'}), 404
        local_url = layer.get('local_url') or ''
        match = re.match(r'^/api/tasks/(\d+)/file/([^/]+)$', local_url)
        task = task_db.get_task(int(match.group(1))) if match else None
        output_dir = os.path.abspath(task['output_dir']) if task and task.get('output_dir') else None
        path = os.path.abspath(os.path.join(output_dir, match.group(2))) if output_dir else None
        if not output_dir or not path or os.path.commonpath([output_dir, path]) != output_dir or not os.path.isfile(path):
            return jsonify({'success': False, 'error': '图层文件不存在或不可读取'}), 404
        ext = os.path.splitext(path)[1].lower() or '.png'
        folder_id = (str(data.get('folder_id') or '')).strip() or None
        filename = _sanitize_library_filename(
            data.get('name'), f"{project['name']}-{layer.get('name') or 'layer'}", ext,
        )
        media_item, deduplicated = media_library.save_local_file(
            path, filename, folder_id=folder_id, origin='save_as', link=True,
        )
        return jsonify({'success': True, 'media': media_item, 'deduplicated': deduplicated}), (200 if deduplicated else 201)
    except media_library.MediaError as error:
        return _media_error_response(error)
    except (OSError, ValueError) as error:
        return jsonify({'success': False, 'error': str(error)}), 400


@app.route('/api/layer/projects/<int:project_id>/revisions/<int:revision_id>/restore', methods=['POST'])
def api_restore_layer_revision(project_id, revision_id):
    project = task_db.get_layer_project(project_id)
    if not project:
        return jsonify({'success': False, 'error': '图层项目不存在'}), 404
    revision = next((item for item in project.get('revisions', []) if item['id'] == revision_id), None)
    if not revision or not revision.get('document'):
        return jsonify({'success': False, 'error': '图层版本不存在或无法恢复'}), 404
    updated = task_db.save_layer_document(project_id, revision['document'])
    return jsonify({'success': True, 'project': public_layer_project(updated)})


@app.route('/api/layer/projects/<int:project_id>/layers.zip', methods=['GET'])
def api_download_layer_project(project_id):
    project = task_db.get_layer_project(project_id)
    document = (project or {}).get('document') or {}
    layers = document.get('layers') or []
    if not project or not layers:
        return jsonify({'success': False, 'error': '项目还没有可下载的图层'}), 404
    archive = tempfile.SpooledTemporaryFile(max_size=16*1024*1024)
    manifest = {'project': project['name'], 'canvas': document.get('canvas'), 'layers': []}
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED) as bundle:
        for index, layer in enumerate(layers):
            local_url = layer.get('local_url') or ''
            match = re.match(r'^/api/tasks/(\d+)/file/([^/]+)$', local_url)
            task = task_db.get_task(int(match.group(1))) if match else None
            path = os.path.join(task['output_dir'], match.group(2)) if task and task.get('output_dir') else None
            if not path or not os.path.isfile(path):
                continue
            extension = os.path.splitext(path)[1].lower() or '.png'
            archive_name = f'{index:02d}_{re.sub(r"[^a-zA-Z0-9_-]+", "_", layer.get("name") or "layer")}{extension}'
            bundle.write(path, archive_name)
            manifest['layers'].append({**{key: value for key, value in mask_layer_fields(layer).items() if key not in {'local_url', 'thumbnail_url'}}, 'file': archive_name})
        bundle.writestr('manifest.json', json.dumps(manifest, ensure_ascii=False, indent=2))
    archive.seek(0)
    return send_file(
        archive, mimetype='application/zip', as_attachment=True,
        download_name=f'ink-traces-layer-project-{project_id}.zip', max_age=0,
    )


def _canvas_provider_preferences_error(value):
    """Shape-only check: a remembered profile may later be disabled; the canvas falls back."""
    from canvas_project_settings import ADAPTERS, validate_node_selection
    from canvas_store import CanvasError
    if not isinstance(value, dict) or set(value) - set(ADAPTERS):
        return '接口偏好须为图像/视频/音频对象'
    try:
        for kind, selection in value.items():
            validate_node_selection(kind, selection)
    except CanvasError as error:
        return str(error)
    return None


@app.route('/api/workspace/state/<key>', methods=['GET'])
def api_get_workspace_state(key):
    if key not in WORKSPACE_STATE_KEYS:
        return jsonify({'success': False, 'error': '未知工作区状态键'}), 404
    state = task_db.get_workspace_state(key)
    return jsonify({'success': True, 'state': state})


@app.route('/api/workspace/state/<key>', methods=['PUT'])
def api_set_workspace_state(key):
    if key not in WORKSPACE_STATE_KEYS:
        return jsonify({'success': False, 'error': '未知工作区状态键'}), 404
    data = request.get_json(silent=True)
    if not isinstance(data, dict) or 'value' not in data:
        return jsonify({'success': False, 'error': '缺少工作区状态 value'}), 400
    if not encodable(data['value']):
        return jsonify({'success': False, 'error': f'表单{BROKEN_TEXT}'}), 400
    if key == 'canvas_provider_preferences':
        error = _canvas_provider_preferences_error(data['value'])
        if error:
            return jsonify({'success': False, 'error': error}), 400
    normalized = storage.persist_workspace_value(key, data['value'])
    state = task_db.set_workspace_state(key, normalized)
    # Preserve the request's field order so pre-fix clients do not mistake a
    # semantically identical, reordered response for another local change.
    state['value'] = normalized
    return jsonify({'success': True, 'state': state})


@app.route('/api/workspace/assets/<key>', methods=['POST'])
def api_upload_workspace_asset(key):
    if key not in WORKSPACE_STATE_KEYS:
        return jsonify({'success': False, 'error': '未知工作区状态键'}), 404
    upload = request.files.get('file')
    if not upload or not upload.filename:
        return jsonify({'success': False, 'error': '缺少工作区素材文件'}), 400
    try:
        from local_uploads import capture_user_upload
        with capture_user_upload(upload, normalize_image=key == 'img_tabs'):
            asset = storage.persist_workspace_upload(key, upload, normalize_image=key == 'img_tabs')
        return jsonify({'success': True, 'asset': asset}), 201
    except (OSError, ValueError) as error:
        from local_uploads import UploadRegistrationError
        if isinstance(error, UploadRegistrationError):
            return jsonify(success=False,error=str(error)),500
        return jsonify({'success': False, 'error': '工作区图片格式无效或文件已损坏'}), 400
    finally:
        storage.release_process_memory()


@app.route('/api/workspace/assets/<key>/<path:filename>', methods=['GET'])
def api_workspace_asset(key, filename):
    if key not in WORKSPACE_STATE_KEYS:
        return jsonify({'success': False, 'error': '未知工作区状态键'}), 404
    directory = os.path.join(storage.WORKSPACE_ASSET_DIR, key)
    return send_from_directory(directory, filename, max_age=3600)


@app.route('/api/png-info', methods=['POST'])
def api_png_info():
    upload = request.files.get('file')
    if not upload or not upload.filename:
        return jsonify({'success': False, 'error': '请选择 PNG 文件'}), 400
    try:
        upload.stream.seek(0, os.SEEK_END)
        size_bytes = upload.stream.tell()
        upload.stream.seek(0)
        with Image.open(upload.stream) as image:
            if image.format != 'PNG':
                return jsonify({'success': False, 'error': '文件不是有效的 PNG'}), 400
            width, height = storage.oriented_size(image)
            entries = dict(getattr(image, 'text', {}) or {})
        parsed = png_metadata.parse_text_entries(entries)
        return jsonify({
            'success': True,
            'image': {
                'name': upload.filename,
                'width': width,
                'height': height,
                'size_bytes': size_bytes,
            },
            'metadata': parsed,
        })
    except (UnidentifiedImageError, OSError, ValueError):
        return jsonify({'success': False, 'error': 'PNG 文件已损坏或无法解析'}), 400


@app.route('/api/upload_video', methods=['POST'])
def api_upload_video():
    """上传视频参考文件，返回公网可访问 URL"""
    f = request.files.get('file')
    if not f:
        return jsonify({'success': False, 'error': '未提供文件'}), 400
    try:
        from local_uploads import capture_user_upload
        with capture_user_upload(f):
            filepath, public_url = save_temp_file(f, suffix='.mp4')
            if not public_url:
                raise ValueError('未配置 deployment.public_base_url，无法生成公网 URL')
    except ValueError as e:
        return jsonify({'success': False, 'error': str(e)}), 400
    if not public_url:
        return jsonify({'success': False, 'error': '未配置 deployment.public_base_url，无法生成公网 URL'}), 500
    return jsonify({'success': True, 'url': public_url, 'filepath': filepath})


@app.route('/api/upload_video', methods=['DELETE'])
def api_delete_upload_video():
    """删除已上传的参考视频文件。支持通过 url 或 filename 定位。"""
    data = request.get_json(silent=True) or {}
    url = data.get('url', '')
    filename = data.get('filename', '')
    if url and '/api/upload_video/' in url:
        filename = url.rsplit('/api/upload_video/', 1)[-1]
    if not filename:
        return jsonify({'success': False, 'error': '缺少 url 或 filename'}), 400
    # 防止路径穿越
    safe_name = os.path.basename(filename)
    filepath = os.path.join(UPLOAD_VIDEO_DIR, safe_name)
    if os.path.isfile(filepath):
        try:
            os.remove(filepath)
            task_db.delete_asset(filepath)
            return jsonify({'success': True})
        except Exception as e:
            return jsonify({'success': False, 'error': str(e)}), 500
    return jsonify({'success': False, 'error': '文件不存在'}), 404


@app.route('/api/upload_video/<path:filename>', methods=['GET'])
def api_upload_video_file(filename):
    """提供上传视频文件（供 Ark 等外部服务下载视频参考素材）"""
    safe_name = os.path.basename(filename)
    filepath = os.path.join(UPLOAD_VIDEO_DIR, safe_name)
    if not os.path.isfile(filepath):
        return jsonify({'success': False, 'error': '文件不存在'}), 404
    return send_file(filepath)


# ============================================================
# Worker-facing video polling
# ============================================================

def _cupsy_video_content(task, assets):
    content = []
    if task.get('prompt'):
        content.append({'type': 'text', 'text': task['prompt']})
    type_for_role = {
        'first_frame': 'image_url', 'last_frame': 'image_url',
        'reference_image': 'image_url', 'reference_video': 'video_url',
        'reference_audio': 'audio_url',
    }
    field_for_type = {
        'image_url': 'image_url', 'video_url': 'video_url', 'audio_url': 'audio_url',
    }
    for asset in assets:
        content_type = type_for_role[asset['role']]
        content.append({
            'type': content_type,
            field_for_type[content_type]: {'url': asset['asset_uri']},
            'role': asset['role'],
        })
    return content


_SUBTITLE_ARTIFACT_MIMES = frozenset({
    'application/x-subrip', 'text/srt', 'application/x-ndjson', 'application/jsonl', 'text/vtt',
})


def _same_origin(url_a, url_b):
    try:
        a, b = urlsplit(url_a), urlsplit(url_b)
        scheme_a, scheme_b = (a.scheme or '').lower(), (b.scheme or '').lower()
        host_a, host_b = (a.hostname or '').lower(), (b.hostname or '').lower()
        if not scheme_a or scheme_a != scheme_b or not host_a or host_a != host_b:
            return False
        defaults = {'http': 80, 'https': 443}
        return (a.port or defaults.get(scheme_a)) == (b.port or defaults.get(scheme_b))
    except ValueError:
        return False


def _is_subtitle_artifact(item):
    if not isinstance(item, dict):
        return False
    kind = str(item.get('kind') or '').strip().lower()
    mime = str(item.get('mime_type') or '').split(';', 1)[0].strip().lower()
    return kind in {'subtitle', 'subtitles'} or mime in _SUBTITLE_ARTIFACT_MIMES


def _cupsy_output_artifact(payload, output_kind):
    artifacts = [item for item in (payload.get('artifacts') or []) if isinstance(item, dict)]
    artifact = next((
        item for item in artifacts
        if item.get('id') and (
            str(item.get('kind') or '').lower() == output_kind
            or str(item.get('mime_type') or '').lower().startswith(f'{output_kind}/')
        )
    ), None)
    if artifact is None and len(artifacts) == 1 and artifacts[0].get('id') and not _is_subtitle_artifact(artifacts[0]):
        artifact = artifacts[0]
    return artifact


def _cupsy_subtitle_artifact(payload):
    artifacts = [item for item in (payload.get('artifacts') or []) if isinstance(item, dict)]
    return next((item for item in artifacts if item.get('id') and _is_subtitle_artifact(item)), None)


def _cupsy_subtitle_source(payload, endpoint, external_id):
    raw_url = str(payload.get('subtitle_url') or '').strip()
    if raw_url:
        resolved = urljoin(f'{endpoint}/', raw_url)
        if urlsplit(resolved).scheme.lower() in {'http', 'https'}:
            return resolved, _same_origin(endpoint, resolved)
    artifact = _cupsy_subtitle_artifact(payload)
    if artifact:
        artifact_id = quote(str(artifact['id']), safe='')
        return f'{endpoint}/v1/artifacts/{artifact_id}/content', True
    ext_id = quote(str(external_id), safe='')
    return f'{endpoint}/v1/audio/generations/{ext_id}/subtitle', True


def _download_cupsy_subtitle(payload, endpoint, external_id, sub_path, settings, task_id):
    """Stream-download Seed Audio 1.5 subtitle into ``sub_path`` (<= 10 MiB).

    Returns ``('ok', None)``, ``('absent', None)`` (404/204/empty/non-retryable 4xx),
    or ``('retry', sanitized_error)`` (429/5xx/network). Never leaks raw URLs or
    sends Cupsy Authorization headers to cross-origin hosts.
    """
    url, authenticated = _cupsy_subtitle_source(payload, endpoint, external_id)
    headers = _cupsy_headers(settings=settings) if authenticated else {}
    os.makedirs(os.path.dirname(sub_path), exist_ok=True)
    temp_path = f'{sub_path}.{uuid.uuid4().hex}.tmp'
    try:
        with HTTP.get(
            url, headers=headers,
            timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT)),
            stream=True,
        ) as download:
            status_code = download.status_code
            if status_code in {204, 404}:
                app.logger.info('cupsy_subtitle_absent task_id=%s status=%s', task_id, status_code)
                return 'absent', None
            if status_code == 429 or status_code >= 500:
                return 'retry', f'Cupsy subtitle download failed {status_code}'
            if status_code != 200:
                app.logger.warning('cupsy_subtitle_unavailable task_id=%s status=%s', task_id, status_code)
                return 'absent', None
            total = 0
            has_non_space = False
            with open(temp_path, 'wb') as handle:
                for chunk in download.iter_content(chunk_size=64 * 1024):
                    if not chunk:
                        continue
                    total += len(chunk)
                    if total > CUPSY_AUDIO_SUBTITLE_MAX_BYTES:
                        app.logger.warning('cupsy_subtitle_exceeded_limit task_id=%s limit=%s', task_id, CUPSY_AUDIO_SUBTITLE_MAX_BYTES)
                        return 'absent', None
                    if not has_non_space and chunk.strip():
                        has_non_space = True
                    handle.write(chunk)
                handle.flush()
                os.fsync(handle.fileno())
            if total == 0 or not has_non_space:
                app.logger.info('cupsy_subtitle_empty task_id=%s', task_id)
                return 'absent', None
            os.replace(temp_path, sub_path)
            return 'ok', None
    except requests.RequestException as error:
        return 'retry', f'Cupsy subtitle download network error: {type(error).__name__}'
    finally:
        if os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass


def _cupsy_video_output_format(params, payload):
    artifact = _cupsy_output_artifact(payload, 'video')
    artifact_mime = str((artifact or {}).get('mime_type') or '').split(';', 1)[0].strip().lower()
    if artifact_mime == 'video/quicktime':
        return 'mov', 'video/quicktime'
    if artifact_mime == 'video/mp4':
        return 'mp4', 'video/mp4'
    requested_format = str((params or {}).get('output_format') or 'mp4').strip().lower()
    if requested_format == 'mov':
        return 'mov', 'video/quicktime'
    return 'mp4', 'video/mp4'


def _cupsy_output_source(payload, endpoint, output_kind, fallback_path):
    """Resolve a completed Cupsy output, preferring its direct artifact route."""
    artifact = _cupsy_output_artifact(payload, output_kind)
    if artifact:
        size_bytes = artifact.get('size_bytes') or artifact.get('size')
        try:
            expected_size = int(size_bytes) if size_bytes is not None else None
        except (TypeError, ValueError):
            expected_size = None
        if expected_size is not None and expected_size <= 0:
            expected_size = None
        artifact_id = quote(str(artifact['id']), safe='')
        return f'{endpoint}/v1/artifacts/{artifact_id}/content', expected_size, True

    content_url = str(payload.get('content_url') or '').strip()
    if content_url:
        resolved_url = urljoin(f'{endpoint}/', content_url)
        endpoint_origin = urlsplit(endpoint)[:2]
        content_origin = urlsplit(resolved_url)[:2]
        return resolved_url, None, endpoint_origin == content_origin
    return f'{endpoint}/{fallback_path.lstrip("/")}', None, True


def _download_cupsy_output(payload, endpoint, output_kind, fallback_path, path):
    url, expected_size, authenticated = _cupsy_output_source(
        payload, endpoint, output_kind, fallback_path,
    )
    try:
        with HTTP.get(
            url, headers=_cupsy_headers(settings=_cupsy_audio_settings() if output_kind == 'audio' else _cupsy_settings()) if authenticated else {},
            timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT)), stream=True,
        ) as download:
            if download.status_code >= 400:
                return f'Cupsy {output_kind} download failed {download.status_code}'
            storage.stream_response_to_file(download, path)
    except requests.RequestException as error:
        return str(error)

    if expected_size is not None:
        try:
            actual_size = os.path.getsize(path)
        except OSError as error:
            return str(error)
        if actual_size != expected_size:
            try:
                os.remove(path)
            except OSError:
                pass
            return f'Cupsy {output_kind} download incomplete: {actual_size}/{expected_size} bytes'
    return None


def _poll_cupsy_video_task(task):
    task_id = task['id']
    settings = _cupsy_settings()
    if not settings['api_key']:
        reason = 'Cupsy 未配置 API Key'
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    endpoint = settings.get('endpoint', 'https://cupsy.io').rstrip('/')
    params = task.get('params') or {}
    external_id = task.get('external_task_id')

    if not external_id:
        assets = task_db.list_task_provider_assets(task_id)
        failed = next((asset for asset in assets if asset['status'] == 'failed'), None)
        if failed:
            reason = f'参考素材导入失败: {failed.get("error") or failed.get("original_name")}'
            task_db.fail_task(task_id, reason)
            return {'state': 'failed', 'error': reason}
        if any(asset['status'] != 'active' or not asset.get('asset_uri') for asset in assets):
            _set_task_processing_stage(task_id, TASK_STAGE_UPLOADING)
            return {'state': 'preparing', 'progress': 0}
        cupsy_model = cupsy_video.normalize_model(params.get('model') or settings.get('model') or SEEDANCE_25)
        output_format = str(params.get('output_format') or 'mp4').strip().lower()
        resolution = params.get('resolution', '720p')
        if (cupsy_model not in cupsy_video.MODELS or resolution not in cupsy_video.RESOLUTIONS[cupsy_model]
                or output_format not in cupsy_video.OUTPUT_FORMATS):
            reason = 'Cupsy 视频任务的模型、分辨率或输出格式无效，未提交生成'
            task_db.fail_task(task_id, reason)
            return {'state': 'failed', 'error': reason}
        is_26 = cupsy_model == SEEDANCE_26
        body = {
            'model': cupsy_model,
            'content': _cupsy_video_content(task, assets),
            'ratio': params.get('ratio', 'adaptive'),
            'duration': int(params.get('duration', -1 if is_26 else 5)),
            'resolution': resolution,
            'output_format': output_format,
            'generate_audio': bool(params.get('generate_audio', not is_26)),
            'watermark': is_26 and bool(params.get('watermark')),
        }
        if 'omni_reference_task_type' in params:
            body['omni_reference_task_type'] = params['omni_reference_task_type']
        try:
            _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
            response = HTTP.post(
                f'{endpoint}/v1/videos',
                headers=_cupsy_headers(f'nanobanana-video-{task_id}'),
                json=body, timeout=(profile_runtime.setting('upload_timeout_seconds', 10), profile_runtime.setting('request_timeout_seconds', 120)),
            )
        except requests.RequestException as error:
            return {'state': 'retry', 'error': str(error)}
        if response.status_code not in {200, 201, 202}:
            reason = _cupsy_error(response, f'Cupsy 视频提交失败 {response.status_code}')
            if response.status_code == 429 or response.status_code >= 500:
                return {'state': 'retry', 'error': reason}
            task_db.fail_task(task_id, reason)
            return {'state': 'failed', 'error': reason}
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        external_id = payload.get('id') or payload.get('video_id') or payload.get('task_id')
        if not external_id:
            return {'state': 'retry', 'error': 'Cupsy 未返回视频任务 ID'}
        if not task_db.activate_video_task(task_id, external_id):
            task_db.finalize_task_cancel(task_id)
            return {'state': 'cancelled'}
        return {'state': 'pending', 'progress': 0}

    try:
        _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
        response = HTTP.get(
            f'{endpoint}/v1/videos/{external_id}', headers=_cupsy_headers(), timeout=(10, profile_runtime.setting('poll_timeout_seconds', POLL_TIMEOUT))
        )
    except requests.RequestException as error:
        return {'state': 'retry', 'error': str(error)}
    if response.status_code >= 400:
        reason = _cupsy_error(response, f'Cupsy 视频查询失败 {response.status_code}')
        if response.status_code == 429 or response.status_code >= 500:
            return {'state': 'retry', 'error': reason}
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    status = str(payload.get('status') or '').lower()
    if status in {'failed', 'error', 'expired', 'cancelled', 'canceled'}:
        reason = payload.get('message') or payload.get('error') or f'Cupsy 视频状态: {status}'
        if isinstance(reason, dict):
            reason = reason.get('message') or json.dumps(reason, ensure_ascii=False)
        reason = mask_endpoint_ids(str(reason))
        task_db.fail_task(task_id, str(reason))
        return {'state': 'failed', 'error': str(reason)}
    if status not in {'succeeded', 'completed', 'ready'}:
        progress = payload.get('progress')
        return {'state': 'pending', 'progress': int(progress) if isinstance(progress, (int, float)) else 0}

    # VIDEO-SIGNAL-20261115: Provider succeeded; expose "下载写回" while downloading.
    task_db.set_task_stage(task_id, task_db.TASK_STAGE_DOWNLOADING)
    output_dir = task.get('output_dir') or storage.task_output_dir('video', task_id)
    video_ext, video_mime = _cupsy_video_output_format(params, payload)
    filename = f'video.{video_ext}'
    path = os.path.join(output_dir, filename)
    download_error = _download_cupsy_output(
        payload, endpoint, 'video', f'/v1/videos/{external_id}/content', path,
    )
    if download_error:
        return {'state': 'retry', 'error': download_error, 'stage': task_db.TASK_STAGE_DOWNLOADING}
    storage.register_file(task_id, 'output_video', path, video_mime)
    result = {
        'videos': [],
        'images': [],
        'local_videos': [f'/api/tasks/{task_id}/file/{filename}'],
        'local_images': [],
        'local_thumbnails': [],
        'local_video': f'/api/tasks/{task_id}/file/{filename}',
        'provider_video_id': external_id,
        'artifacts': payload.get('artifacts') or [],
    }
    if not task_db.complete_task(task_id, result, output_dir):
        storage.remove_task_output_files(task_id)
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}
    return {'state': 'succeeded', 'result': result}


def _poll_kling_video_task(task):
    task_id, external_id = task['id'], task.get('external_task_id')
    settings = KLING_VIDEO_CONFIG
    try:
        _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
        response, payload = _kling_query(
            settings, {'task_ids': external_id}, (10, profile_runtime.setting('poll_timeout_seconds', POLL_TIMEOUT)))
    except requests.RequestException as error:
        return {'state': 'retry', 'error': str(error)}
    if task_db.cancellation_requested(task_id):
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}
    if not kling_video.is_success(response.status_code, payload):
        reason = kling_video.error_message(payload, response.status_code)
        if response.status_code < 400 or response.status_code == 429 or response.status_code >= 500:
            return {'state': 'retry', 'error': reason}
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    entry = kling_video.task_of(payload, 'id', external_id)
    if entry is None:
        return {'state': 'retry', 'error': 'Kling 暂未返回该任务'}
    status = str(entry.get('status') or '').lower()
    if status == 'failed':
        reason = str(entry.get('message') or '').strip() or '视频生成失败'
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    if status != 'succeeded':
        return {'state': 'pending', 'progress': 0}
    output = kling_video.video_output(entry)
    if output is None:
        return {'state': 'retry', 'error': 'Kling 任务已完成但未返回视频地址'}

    task_db.set_task_stage(task_id, task_db.TASK_STAGE_DOWNLOADING)
    output_dir = task.get('output_dir') or storage.task_output_dir('video', task_id)
    path = os.path.join(output_dir, 'video.mp4')
    try:
        # The result URL is signed on its own; the API key is never sent to it.
        with HTTP.get(output['url'], stream=True,
                      timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT))) as download:
            if download.status_code >= 400:
                return {'state': 'retry', 'error': f'视频下载失败 {download.status_code}',
                        'stage': task_db.TASK_STAGE_DOWNLOADING}
            storage.stream_response_to_file(download, path)
    except requests.RequestException as error:
        # Class name only: the message can contain the signed URL.
        return {'state': 'retry', 'error': f'视频下载失败（{type(error).__name__}）', 'stage': task_db.TASK_STAGE_DOWNLOADING}
    storage.register_file(task_id, 'output_video', path, 'video/mp4')
    local_video = f'/api/tasks/{task_id}/file/video.mp4'
    result = {
        'videos': [], 'images': [], 'local_videos': [local_video], 'local_images': [], 'local_thumbnails': [],
        'local_video': local_video, 'provider_video_id': external_id,
        **{f'kling_{key}': value for key, value in kling_video.result_details(entry, output).items()},
    }
    if not task_db.complete_task(task_id, result, output_dir):
        storage.remove_task_output_files(task_id)
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}
    return {'state': 'succeeded', 'result': result}


def _audio_output_seconds(payload, path):
    """Output length for display and the cost estimate: the provider's figure, else the file's."""
    usage = payload.get('usage')
    millis = usage.get('duration_ms') if isinstance(usage, dict) else None
    for value, unit in ((payload.get('duration_seconds'), 1), (payload.get('duration'), 1), (millis, 1000)):
        seconds = None if isinstance(value, bool) else cost_estimate._number(value)
        if seconds and seconds > 0:
            return seconds / unit
    return cost_estimate.probe_duration(path)


def _poll_cupsy_audio_task(task):
    task_id = task['id']
    settings = _cupsy_audio_settings()
    if not settings['api_key']:
        reason = 'Cupsy 未配置 API Key'
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}

    endpoint = settings.get('endpoint', 'https://cupsy.io').rstrip('/')
    params = task.get('params') or {}
    model = str(params.get('model') or CUPSY_AUDIO_MODEL).strip().lower()
    if model not in AUDIO_MODEL_SPECS:
        model = CUPSY_AUDIO_MODEL
    external_id = task.get('external_task_id')
    if not external_id:
        assets = task_db.list_task_provider_assets(task_id)
        failed = next((asset for asset in assets if asset['status'] == 'failed'), None)
        if failed:
            reason = f'参考素材导入失败: {failed.get("error") or failed.get("original_name")}'
            task_db.fail_task(task_id, reason)
            return {'state': 'failed', 'error': reason}
        if any(asset['status'] != 'active' or not asset.get('asset_uri') for asset in assets):
            _set_task_processing_stage(task_id, TASK_STAGE_UPLOADING)
            return {'state': 'preparing', 'progress': 0}

        references = []
        speaker = params.get('speaker')
        if speaker:
            references.append({'speaker': speaker})
        for asset in assets:
            if asset['role'] == 'reference_image':
                references.append({'image_url': asset['asset_uri']})
            elif asset['role'] == 'reference_audio':
                references.append({'audio_url': asset['asset_uri']})
            elif asset['role'] == 'reference_video':
                references.append({'video_url': asset['asset_uri']})

        enable_subtitle = bool(params.get('enable_subtitle', True))
        audio_config = {
            'format': params.get('output_format', AUDIO_MODEL_SPECS[model]['default_format']),
            'sample_rate': int(params.get('sample_rate', 44100)),
            'enable_subtitle': enable_subtitle,
        }
        if model == SEED_AUDIO_15 and enable_subtitle:
            subtitle_fmt = str(params.get('subtitle_format') or 'srt').strip().lower()
            if subtitle_fmt not in CUPSY_AUDIO_SUBTITLE_FORMATS:
                subtitle_fmt = 'srt'
            audio_config['subtitle_format'] = subtitle_fmt

        body = {
            'model': model,
            'text_prompt': task.get('prompt') or '',
            'audio_config': audio_config,
            'watermark': bool(params.get('watermark', False)),
        }
        if references:
            body['references'] = references
        try:
            _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
            response = HTTP.post(
                f'{endpoint}/v1/audio/generations',
                headers=_cupsy_headers(f'nanobanana-audio-{task_id}', settings=settings),
                json=body, timeout=(profile_runtime.setting('upload_timeout_seconds', 10), profile_runtime.setting('request_timeout_seconds', 120)),
            )
        except requests.RequestException as error:
            return {'state': 'retry', 'error': str(error)}
        if response.status_code not in {200, 201, 202}:
            reason = _cupsy_error(response, f'Cupsy 音频提交失败 {response.status_code}')
            if response.status_code == 429 or response.status_code >= 500:
                return {'state': 'retry', 'error': reason}
            task_db.fail_task(task_id, reason)
            return {'state': 'failed', 'error': reason}
        try:
            payload = response.json()
        except ValueError:
            payload = {}
        external_id = payload.get('id') or payload.get('audio_id') or payload.get('task_id')
        if not external_id:
            return {'state': 'retry', 'error': 'Cupsy 未返回音频任务 ID'}
        if not task_db.activate_video_task(task_id, external_id):
            task_db.finalize_task_cancel(task_id)
            return {'state': 'cancelled'}
        return {'state': 'pending', 'progress': 0}

    try:
        _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
        response = HTTP.get(
            f'{endpoint}/v1/audio/generations/{external_id}',
            headers=_cupsy_headers(settings=settings), timeout=(10, profile_runtime.setting('poll_timeout_seconds', POLL_TIMEOUT)),
        )
    except requests.RequestException as error:
        return {'state': 'retry', 'error': str(error)}
    if response.status_code >= 400:
        reason = _cupsy_error(response, f'Cupsy 音频查询失败 {response.status_code}')
        if response.status_code == 429 or response.status_code >= 500:
            return {'state': 'retry', 'error': reason}
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    try:
        payload = response.json()
    except ValueError:
        payload = {}
    status = str(payload.get('status') or '').lower()
    if status in {'failed', 'error', 'expired', 'cancelled', 'canceled'}:
        reason = payload.get('message') or payload.get('error') or f'Cupsy 音频状态: {status}'
        if isinstance(reason, dict):
            reason = reason.get('message') or json.dumps(reason, ensure_ascii=False)
        reason = mask_endpoint_ids(str(reason))
        task_db.fail_task(task_id, str(reason))
        return {'state': 'failed', 'error': str(reason)}
    if status not in {'succeeded', 'completed', 'ready'}:
        progress = payload.get('progress')
        return {'state': 'pending', 'progress': int(progress) if isinstance(progress, (int, float)) else 0}

    output_format = str(params.get('output_format') or AUDIO_MODEL_SPECS[model]['default_format']).lower()
    if output_format not in CUPSY_AUDIO_FORMATS:
        output_format = 'mp3'
    filename = f'audio.{"ogg" if output_format == "ogg_opus" else output_format}'
    # VIDEO-SIGNAL-20261115: Provider succeeded; expose "下载写回" while downloading.
    task_db.set_task_stage(task_id, task_db.TASK_STAGE_DOWNLOADING)
    output_dir = task.get('output_dir') or storage.task_output_dir('audio', task_id)
    path = os.path.join(output_dir, filename)
    download_error = _download_cupsy_output(
        payload, endpoint, 'audio',
        f'/v1/audio/generations/{external_id}/content', path,
    )
    if download_error:
        return {'state': 'retry', 'error': download_error, 'stage': task_db.TASK_STAGE_DOWNLOADING}
    storage.register_file(task_id, 'output_audio', path, CUPSY_AUDIO_FORMATS[output_format])
    clean_artifacts = [
        {k: v for k, v in item.items() if k not in {'url', 'content_url', 'subtitle_url', 'download_url'}}
        if isinstance(item, dict) else item
        for item in (payload.get('artifacts') or [])
    ]
    result = {
        'local_audio': f'/api/tasks/{task_id}/file/{filename}',
        'provider_audio_id': external_id,
        'duration_seconds': _audio_output_seconds(payload, path),
        'subtitles': payload.get('subtitles'),
        'artifacts': clean_artifacts,
    }
    if model == SEED_AUDIO_15 and bool(params.get('enable_subtitle', True)):
        subtitle_fmt = str(params.get('subtitle_format') or 'srt').strip().lower()
        if subtitle_fmt not in CUPSY_AUDIO_SUBTITLE_FORMATS:
            subtitle_fmt = 'srt'
        sub_filename = f'subtitle.{subtitle_fmt}'
        sub_path = os.path.join(output_dir, sub_filename)
        sub_status, sub_error = _download_cupsy_subtitle(
            payload, endpoint, external_id, sub_path, settings, task_id,
        )
        if sub_status == 'retry':
            return {'state': 'retry', 'error': sub_error, 'stage': task_db.TASK_STAGE_DOWNLOADING}
        if sub_status == 'ok':
            storage.register_file(task_id, 'output_subtitle', sub_path, CUPSY_AUDIO_SUBTITLE_FORMATS[subtitle_fmt])
            result['local_subtitle'] = f'/api/tasks/{task_id}/subtitle'
            result['subtitle_format'] = subtitle_fmt
            result['subtitle_filename'] = sub_filename
    if not task_db.complete_task(task_id, result, output_dir):
        storage.remove_task_output_files(task_id)
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}
    return {'state': 'succeeded', 'result': result}


@profile_runtime.task_context
def poll_audio_task_once(task_id):
    task = task_db.get_task(task_id)
    if not task:
        return {'state': 'failed', 'error': '任务不存在'}
    if task_db.cancellation_requested(task_id):
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}
    if task.get('provider') != 'cupsy':
        reason = f'不支持的音频 Provider: {task.get("provider")}'
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    return _poll_cupsy_audio_task(task)


@profile_runtime.task_context
def poll_video_task_once(task_id):
    """Poll one provider task once and persist terminal results."""
    task = task_db.get_task(task_id)
    if not task:
        return {'state': 'failed', 'error': '任务不存在'}
    if task_db.cancellation_requested(task_id):
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}

    external_task_id = task.get('external_task_id')
    provider = task.get('provider') or 'ark'
    if provider == 'cupsy':
        return _poll_cupsy_video_task(task)
    if provider == kling_video.PROVIDER:
        return _poll_kling_video_task(task)
    if provider != 'ark':
        reason = f'已停止支持视频 Provider: {provider}'
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}
    task_params = task.get('params') or {}
    output_format = task_params.get('output_format', 'mp4')
    if output_format not in {'mp4', 'mov'}:
        output_format = 'mp4'
    prov = ARK_VIDEO_CONFIG
    api_key = prov.get('api_key', '')
    endpoint = prov.get('endpoint', '')

    try:
        _set_task_processing_stage(task_id, TASK_STAGE_GENERATING)
        response = HTTP.get(
            f'{endpoint}/api/v3/contents/generations/tasks/{external_task_id}',
            headers={'Authorization': f'Bearer {api_key}'},
            timeout=(10, profile_runtime.setting('poll_timeout_seconds', POLL_TIMEOUT)),
        )
    except requests.RequestException as e:
        return {'state': 'retry', 'error': str(e)}

    try:
        response_data = response.json() if response.text else {}
    except ValueError:
        response_data = {}
    if not isinstance(response_data, dict):
        response_data = {}

    if task_db.cancellation_requested(task_id):
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}

    if response.status_code >= 400:
        error_obj = response_data.get('error', {})
        reason = (
            response_data.get('message')
            or (error_obj.get('message') if isinstance(error_obj, dict) else '')
            or f'查询失败 {response.status_code}'
        )
        reason = mask_endpoint_ids(reason)
        if response.status_code == 429 or response.status_code >= 500:
            return {'state': 'retry', 'error': reason}
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}

    mapped_status = ARK_STATUS_MAP.get(response_data.get('status', ''), response_data.get('status', ''))
    content = response_data.get('content') or {}
    videos = [{'video_url': content['video_url'], 'video_type': output_format}] if content.get('video_url') else []
    images = [{'image_url': content['last_frame_url']}] if content.get('last_frame_url') else []
    error_obj = response_data.get('error', {})
    reason = mask_endpoint_ids(error_obj.get('message', '') if isinstance(error_obj, dict) else str(error_obj or ''))
    progress = 0

    if mapped_status == 'TASK_STATUS_FAILED':
        reason = reason or ARK_END_REASONS.get(response_data.get('status'), '视频生成失败')
        task_db.fail_task(task_id, reason)
        return {'state': 'failed', 'error': reason}

    if mapped_status != 'TASK_STATUS_SUCCEED':
        return {'state': 'pending', 'progress': progress}

    # VIDEO-SIGNAL-20261115: Provider succeeded; expose "下载写回" while downloading.
    task_db.set_task_stage(task_id, task_db.TASK_STAGE_DOWNLOADING)
    output_dir = task.get('output_dir') or storage.task_output_dir('video', task_id)
    result = {
        'videos': videos,
        'images': images,
        'local_videos': [],
        'local_images': [],
        'local_thumbnails': [],
    }
    try:
        for index, video in enumerate(videos):
            if task_db.cancellation_requested(task_id):
                storage.remove_task_output_files(task_id)
                task_db.finalize_task_cancel(task_id)
                return {'state': 'cancelled'}
            url = video.get('video_url')
            if not url:
                continue
            video_format = str(video.get('video_type') or output_format).lower()
            if video_format not in {'mp4', 'mov'}:
                video_format = 'mp4'
            filename = f'video.{video_format}' if index == 0 else f'video_{index}.{video_format}'
            mime_type = 'video/quicktime' if video_format == 'mov' else 'video/mp4'
            path = os.path.join(output_dir, filename)
            with HTTP.get(url, timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT)), stream=True) as download:
                if download.status_code >= 400:
                    return {'state': 'retry', 'error': f'视频下载失败 {download.status_code}',
                            'stage': task_db.TASK_STAGE_DOWNLOADING}
                storage.stream_response_to_file(download, path)
            storage.register_file(task_id, 'output_video', path, mime_type)
            result['local_videos'].append(f'/api/tasks/{task_id}/file/{filename}')

        for index, image in enumerate(images):
            if task_db.cancellation_requested(task_id):
                storage.remove_task_output_files(task_id)
                task_db.finalize_task_cancel(task_id)
                return {'state': 'cancelled'}
            url = image.get('image_url')
            if not url:
                continue
            stem = 'last_frame' if index == 0 else f'last_frame_{index}'
            path = os.path.join(output_dir, f'{stem}.download')
            with HTTP.get(url, timeout=(10, profile_runtime.setting('download_timeout_seconds', DOWNLOAD_TIMEOUT)), stream=True) as download:
                if download.status_code >= 400:
                    return {'state': 'retry', 'error': f'尾帧下载失败 {download.status_code}',
                            'stage': task_db.TASK_STAGE_DOWNLOADING}
                storage.stream_response_to_file(download, path)
            # BytePlus returns a JPEG; name the file after its content.
            with open(path, 'rb') as handle:
                jpeg = handle.read(3) == b'\xff\xd8\xff'
            filename = f'{stem}.jpg' if jpeg else f'{stem}.png'
            os.replace(path, os.path.join(output_dir, filename))
            path = os.path.join(output_dir, filename)
            storage.register_file(task_id, 'output_image', path, 'image/jpeg' if jpeg else 'image/png')
            result['local_images'].append(f'/api/tasks/{task_id}/file/{filename}')
            thumbnail_name = 'thumbnail.webp' if index == 0 else f'thumbnail_{index}.webp'
            thumbnail_path = os.path.join(output_dir, thumbnail_name)
            try:
                storage.create_image_thumbnail(path, thumbnail_path)
                storage.register_file(task_id, 'output_thumbnail', thumbnail_path, 'image/webp')
                result['local_thumbnails'].append(f'/api/tasks/{task_id}/file/{thumbnail_name}')
            except (OSError, ValueError):
                app.logger.warning('thumbnail_generation_failed task_id=%s file=%s', task_id, filename)
    except requests.RequestException as e:
        return {'state': 'retry', 'error': str(e), 'stage': task_db.TASK_STAGE_DOWNLOADING}

    if result['local_videos']:
        result['local_video'] = result['local_videos'][0]
    if result['local_images']:
        result['local_last_frame'] = result['local_images'][0]
    if result['local_thumbnails']:
        result['local_thumbnail'] = result['local_thumbnails'][0]
    if not task_db.complete_task(task_id, result, output_dir):
        storage.remove_task_output_files(task_id)
        task_db.finalize_task_cancel(task_id)
        return {'state': 'cancelled'}
    return {'state': 'succeeded', 'result': result}


@app.route('/', defaults={'client_path': ''}, methods=['GET', 'HEAD'])
@app.route('/<path:client_path>', methods=['GET', 'HEAD'])
def serve_client_application(client_path):
    """Serve the production SPA without a resident Vite process."""
    if client_path == 'api' or client_path.startswith('api/'):
        return jsonify({'success': False, 'error': '接口不存在'}), 404
    if not os.path.isfile(os.path.join(CLIENT_DIST_DIR, 'index.html')):
        return jsonify({'success': False, 'error': '前端尚未构建，请运行 npm run build'}), 503

    requested = os.path.abspath(os.path.join(CLIENT_DIST_DIR, client_path))
    if os.path.commonpath([CLIENT_DIST_DIR, requested]) == CLIENT_DIST_DIR and os.path.isfile(requested):
        response = send_from_directory(
            CLIENT_DIST_DIR,
            client_path,
            max_age=31536000 if client_path.startswith('assets/') else 3600,
            conditional=True,
        )
        if client_path.startswith('assets/'):
            response.cache_control.public = True
            response.cache_control.immutable = True
        return response

    return send_from_directory(CLIENT_DIST_DIR, 'index.html', max_age=0, conditional=True)

if __name__ == '__main__':
    print('=' * 60)
    print('Nanobanana Server - Configuration')
    print('=' * 60)
    print(f'Server: http://{SERVER_HOST}:{SERVER_PORT}')
    public_base = build_public_url('')
    if public_base:
        print(f'Public: {public_base}  (used for Ark video reference URLs)')
    else:
        print(f'Public: NOT CONFIGURED  (set deployment.public_base_url in config.json for Ark video reference)')
    print(f'Config Source: {CONFIG_FILE} (v{config_v2.CONFIG_VERSION})')
    print()
    print('API Providers:')
    print(f'  Current: {CURRENT_PROVIDER.upper()}')
    current_api = API_PROVIDERS[CURRENT_PROVIDER]
    print(f'    Provider: {"Cupsy" if CURRENT_PROVIDER == "cupsy" else "BytePlus Ark"}')
    print(f'    Endpoint: {current_api.get("endpoint", "")}')
    print(f'    Model: {get_provider_default_model(CURRENT_PROVIDER, current_api)}')
    print(f'    API Key: {"configured" if get_provider_key(CURRENT_PROVIDER, current_api) else "missing"}')
    print()
    print('=' * 60)
    print(f'Starting server on http://{SERVER_HOST}:{SERVER_PORT}')
    app.run(host=SERVER_HOST, port=SERVER_PORT, debug=False, use_reloader=False)
