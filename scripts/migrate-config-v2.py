#!/usr/bin/env python3
"""Migrate config.json from v1 to v2 (doc/development.md, 配置).

Default is a dry run: it prints key paths with 有值/空/将删除 markers and never prints a value.
--apply writes the new file: refuses if config.json.pre-v2 already exists, copies the original
byte-for-byte to config.json.pre-v2 (0600), writes a temporary file in the same directory with
the original mode/owner, validates it as v2 and atomically replaces config.json.

Stop the service before --apply; the running process keeps its in-memory v1 values until then.
Exit codes: 0 ok, 2 usage/IO/validation error, 3 decision needed (conflict or unknown keys).
"""
import argparse
import copy
import json
import os
import stat
import sys
import tempfile
from pathlib import Path
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'server'))
import config_v2  # noqa: E402

# Effective v1 defaults as of baseline d4d1b89: app.py BUILTIN_DEFAULT_CONFIG overlaid with the
# then config.json.example. v1 deep-merged both under the real file, so a key missing from the
# real file ran with these values; the migration writes them explicitly to keep behaviour.
V1_DEFAULTS = {
    'auth': {'username': '', 'password': '', 'secret_key': ''},
    'server': {
        'host': '0.0.0.0', 'port': 5000, 'public_host': '', 'public_port': 5000, 'public_scheme': 'http',
        'cors_origins': [], 'request_timeout_seconds': 120, 'poll_timeout_seconds': 30,
        'download_timeout_seconds': 120, 'worker_concurrency': 3, 'polling_concurrency': 2,
        'asset_concurrency': 1, 'worker_lease_seconds': 900, 'worker_heartbeat_seconds': 10,
        'gunicorn_max_requests': 1500, 'gunicorn_max_requests_jitter': 150,
        'cleanup_interval_seconds': 3600, 'orphan_grace_hours': 24,
    },
    'client': {'host': '0.0.0.0', 'port': 4545},
    'deployment': {'cupsy_public_source': {'auto_configure': True, 'certificate_email': ''}},
    'api': {
        'default_provider': 'ark',
        'cupsy': {'model': 'seedream-5.0-pro', 'request_timeout_seconds': 120, 'poll_max_attempts': 1800},
        'ark': {
            'api_key': '', 'model': 'dola-seedream-5-5-261028', 'endpoint': 'https://ark.ap-southeast.bytepluses.com',
            'upload_timeout_seconds': 120, 'request_timeout_seconds': 600,
        },
    },
    'video': {
        'poll_interval_seconds': 4, 'poll_max_attempts': 1800,
        'ark': {
            'api_key': '', 'endpoint': 'https://ark.ap-southeast.bytepluses.com', 'model': '', 'fast_model': '',
            'seedance_2_5_model': 'ep-your-endpoint-id',
        },
        'cupsy': {
            'api_key': '', 'endpoint': 'https://cupsy.io', 'model': 'seedance-2.5', 'source_base_url': '',
            'asset_token_ttl_seconds': 7200,
        },
    },
    'audio': {'poll_interval_seconds': 4, 'poll_max_attempts': 1800, 'cupsy': {'endpoint': 'https://cupsy.io', 'model': 'seed-audio-1.0'}},
}

# v1 leaf path -> v2 leaf path. None means "dropped" (retired or unused by v1 code).
MAPPING = {
    **{f'auth.{k}': f'auth.{k}' for k in ('username', 'password', 'secret_key')},
    **{f'server.{k}': f'server.{k}' for k in (
        'host', 'port', 'cors_origins', 'request_timeout_seconds', 'poll_timeout_seconds',
        'download_timeout_seconds', 'worker_concurrency', 'generation_concurrency', 'polling_concurrency',
        'asset_concurrency', 'worker_lease_seconds', 'worker_heartbeat_seconds', 'gunicorn_max_requests',
        'gunicorn_max_requests_jitter', 'cleanup_interval_seconds', 'orphan_grace_hours')},
    'server.public_host': 'deployment.public_base_url',
    'server.public_port': 'deployment.public_base_url',
    'server.public_scheme': 'deployment.public_base_url',
    'client.host': 'client.host',
    'client.port': 'client.port',
    'deployment.cupsy_public_source.auto_configure': 'deployment.cupsy_source.auto_configure',
    'deployment.cupsy_public_source.certificate_email': 'deployment.cupsy_source.certificate_email',
    'api.default_provider': 'generation.image.default',
    'api.ark.api_key': 'providers.byteplus.api_key',  # key paths only; secret-scan: allow
    'api.ark.endpoint': 'providers.byteplus.endpoint',
    'api.ark.request_timeout_seconds': 'providers.byteplus.request_timeout_seconds',
    'api.ark.upload_timeout_seconds': 'providers.byteplus.upload_timeout_seconds',
    'api.ark.model': 'generation.image.byteplus.model',
    'api.cupsy.request_timeout_seconds': 'providers.cupsy.request_timeout_seconds',
    'api.cupsy.poll_max_attempts': 'generation.image.cupsy.poll_max_attempts',
    'api.cupsy.model': None,  # v1 ignored it: Cupsy image model is fixed to seedream-5.0-pro
    'video.poll_interval_seconds': 'generation.video.poll_interval_seconds',
    'video.poll_max_attempts': 'generation.video.poll_max_attempts',
    'video.ark.api_key': 'providers.byteplus.api_key',  # key paths only; secret-scan: allow
    'video.ark.endpoint': 'providers.byteplus.endpoint',
    'video.ark.request_timeout_seconds': 'providers.byteplus.request_timeout_seconds',
    'video.ark.upload_timeout_seconds': 'providers.byteplus.upload_timeout_seconds',
    'video.ark.model': 'generation.video.byteplus.model',
    'video.ark.fast_model': 'generation.video.byteplus.fast_model',
    'video.ark.seedance_2_5_model': 'providers.byteplus.endpoint_ids.seedance_2_5',
    'video.cupsy.api_key': 'providers.cupsy.api_key',  # key paths only; secret-scan: allow
    'video.cupsy.endpoint': 'providers.cupsy.endpoint',
    'video.cupsy.model': 'generation.video.cupsy.model',
    'video.cupsy.source_base_url': 'deployment.cupsy_source.base_url',
    'video.cupsy.asset_token_ttl_seconds': 'deployment.cupsy_source.asset_token_ttl_seconds',
    'audio.poll_interval_seconds': 'generation.audio.poll_interval_seconds',
    'audio.poll_max_attempts': 'generation.audio.poll_max_attempts',
    'audio.cupsy.endpoint': 'providers.cupsy.endpoint',
    'audio.cupsy.model': 'generation.audio.cupsy.model',
}
# Whole sections removed by the user's decision (2026-11-13); every leaf is reported 将删除.
DROPPED_SECTIONS = ('api.google', 'openai')
BYTEPLUS_SHARED = ('api_key', 'endpoint', 'request_timeout_seconds', 'upload_timeout_seconds')


class MigrationError(Exception):
    def __init__(self, message, code=2):
        super().__init__(message)
        self.code = code


def _merge(defaults, overrides):
    merged = copy.deepcopy(defaults)
    for key, value in overrides.items():
        if isinstance(value, dict) and isinstance(merged.get(key), dict):
            merged[key] = _merge(merged[key], value)
        else:
            merged[key] = copy.deepcopy(value)
    return merged


def _leaves(value, prefix=''):
    if isinstance(value, dict) and value:
        for key, child in value.items():
            yield from _leaves(child, f'{prefix}.{key}' if prefix else key)
    else:
        yield prefix, value


def _get(tree, dotted, default=None):
    for part in dotted.split('.'):
        if not isinstance(tree, dict) or part not in tree:
            return default
        tree = tree[part]
    return tree


def _has(tree, dotted):
    marker = object()
    return _get(tree, dotted, marker) is not marker


def _set(tree, dotted, value):
    parts = dotted.split('.')
    for part in parts[:-1]:
        tree = tree.setdefault(part, {})
    tree[parts[-1]] = value


def _state(value):
    return '空' if value in ('', None, [], {}) else '有值'


def _coerce_int(value):
    """v1 read numbers through int(); keep digit strings working without echoing them."""
    if isinstance(value, str) and value.strip().isdigit():
        return int(value.strip())
    return value


def _schema_rule(dotted):
    rule = config_v2.SCHEMA
    for part in dotted.split('.'):
        rule = rule.get(part) if isinstance(rule, dict) else None
    return rule


def _public_base_url(effective):
    server = effective['server']
    host = str(server.get('public_host') or '').strip()
    if not host:
        return ''
    scheme = str(server.get('public_scheme') or 'http').strip().lower()
    port = server.get('public_port')
    port = int(port) if str(port or '').strip().isdigit() else None
    default_port = {'http': 80, 'https': 443}.get(scheme)
    netloc = f'[{host}]' if ':' in host and not host.startswith('[') else host
    if port and port != default_port:
        netloc = f'{netloc}:{port}'
    return f'{scheme}://{netloc}'


def plan(raw, byteplus_from=None, cupsy_from=None, drop_unknown=False):
    """Return (v2_config, report_lines, blocking_messages). Nothing here contains a value."""
    if not isinstance(raw, dict):
        raise MigrationError('config.json 顶层必须为 JSON 对象')
    if 'config_version' in raw:
        raise MigrationError('config.json 已含 config_version，不是 v1，无需迁移', code=0 if raw.get('config_version') == 2 else 2)
    effective = _merge(V1_DEFAULTS, raw)
    lines, blocking, unknown = [], [], []

    raw_leaves = dict(_leaves(raw))
    known_sections = {v1.rsplit('.', i)[0] for v1 in MAPPING for i in range(1, v1.count('.') + 1)}
    for path, value in raw_leaves.items():
        if value == {} and path in known_sections:
            continue  # an empty known section carries nothing
        if any(path == section or path.startswith(section + '.') for section in DROPPED_SECTIONS):
            lines.append(f'{path}  [将删除]（用户裁定移除的遗留段；原值仅保留在 config.json.pre-v2）')
        elif path in MAPPING and MAPPING[path] is None:
            lines.append(f'{path}  [将删除]（v1 未使用；Cupsy 图片模型固定 seedream-5.0-pro）')
        elif path not in MAPPING:
            unknown.append(path)

    for path in unknown:
        if drop_unknown:
            lines.append(f'{path}  [将删除]（未识别键，已指定 --drop-unknown）')
        else:
            lines.append(f'{path}  [未识别]')
    if unknown and not drop_unknown:
        blocking.append(
            f'发现 {len(unknown)} 个未识别键（见上方 [未识别]）。确认可删除后加 --drop-unknown 重试，'
            '或先手工处理这些键；原值会保留在 config.json.pre-v2。'
        )

    # BytePlus: one account. v1 video.ark inherited the image timeouts when it had none.
    conflicts = []
    for key in BYTEPLUS_SHARED:
        image_value = effective['api']['ark'].get(key)
        if key in ('api_key', 'endpoint') or _has(raw, f'video.ark.{key}'):
            video_value = effective['video']['ark'].get(key)
            if _coerce_int(image_value) != _coerce_int(video_value):
                conflicts.append(key)
    # Non-conflicting keys are equal on both sides (or video inherited them), so take image.
    byteplus_source = {key: (byteplus_from if key in conflicts and byteplus_from else 'image') for key in BYTEPLUS_SHARED}
    if conflicts and not byteplus_from:
        for key in conflicts:
            lines.append(f'api.ark.{key} ≠ video.ark.{key}  [冲突]')
        blocking.append(
            'BytePlus 凭据/地址在图片(api.ark)与视频(video.ark)两处不一致，v2 只保留一个账号。'
            '请确认后用 --byteplus-from image 或 --byteplus-from video 选择保留哪一份；'
            '另一份不写入新文件，原值保留在 config.json.pre-v2。'
        )

    cupsy_conflict = effective['video']['cupsy'].get('endpoint') != (
        effective['audio']['cupsy'].get('endpoint') or effective['video']['cupsy'].get('endpoint'))
    if cupsy_conflict and not cupsy_from:
        lines.append('video.cupsy.endpoint ≠ audio.cupsy.endpoint  [冲突]')
        blocking.append(
            'Cupsy 地址在视频(video.cupsy)与音频(audio.cupsy)两处不一致。'
            '请用 --cupsy-from video 或 --cupsy-from audio 选择保留哪一份。'
        )

    ep_value = str(effective['video']['ark'].get('seedance_2_5_model') or '')
    if not config_v2.is_placeholder_endpoint_id(ep_value) and not ep_value.strip().startswith('ep-'):
        lines.append('video.ark.seedance_2_5_model  [格式不符]（v2 只接受 ep-... 接入点ID或留空）')
        blocking.append('video.ark.seedance_2_5_model 不是 ep-... 接入点ID；请先手工改正或清空后重试。')

    default_provider = effective['api'].get('default_provider')
    image_default = 'cupsy' if default_provider == 'cupsy' else 'byteplus'
    if default_provider not in ('ark', 'cupsy'):
        lines.append('api.default_provider  [不受支持]（v1 运行时已回落为 ark，迁移写为 byteplus）')

    # Build v2 from effective values (explicit, so behaviour does not depend on new defaults).
    new = {'config_version': config_v2.CONFIG_VERSION}
    for section in ('auth', 'server', 'client'):
        for key, value in effective[section].items():
            if f'{section}.{key}' in MAPPING and MAPPING[f'{section}.{key}'] == f'{section}.{key}':
                new.setdefault(section, {})[key] = value
    ark_sides = {'image': effective['api']['ark'], 'video': effective['video']['ark']}
    byteplus = {key: ark_sides[byteplus_source[key]].get(key) for key in BYTEPLUS_SHARED}
    byteplus['endpoint_ids'] = {'seedance_2_5': effective['video']['ark'].get('seedance_2_5_model', '')}
    cupsy_endpoint_side = effective['audio']['cupsy'] if cupsy_from == 'audio' else effective['video']['cupsy']
    new['providers'] = {
        'byteplus': byteplus,
        'cupsy': {
            'api_key': effective['video']['cupsy'].get('api_key', ''),
            'endpoint': cupsy_endpoint_side.get('endpoint') or effective['video']['cupsy'].get('endpoint'),
            'request_timeout_seconds': effective['api']['cupsy'].get('request_timeout_seconds'),
        },
    }
    new['generation'] = {
        'image': {
            'default': image_default,
            'byteplus': {'model': effective['api']['ark'].get('model', '')},
            'cupsy': {'poll_max_attempts': effective['api']['cupsy'].get('poll_max_attempts')},
        },
        'video': {
            'poll_interval_seconds': effective['video'].get('poll_interval_seconds'),
            'poll_max_attempts': effective['video'].get('poll_max_attempts'),
            'byteplus': {
                'model': effective['video']['ark'].get('model', ''),
                'fast_model': effective['video']['ark'].get('fast_model', ''),
            },
            'cupsy': {'model': effective['video']['cupsy'].get('model', '')},
        },
        'audio': {
            'poll_interval_seconds': effective['audio'].get('poll_interval_seconds'),
            'poll_max_attempts': effective['audio'].get('poll_max_attempts'),
            'cupsy': {'model': effective['audio']['cupsy'].get('model', '')},
        },
    }
    public_source = effective['deployment']['cupsy_public_source']
    new['deployment'] = {
        'public_base_url': _public_base_url(effective),
        'cupsy_source': {
            'base_url': effective['video']['cupsy'].get('source_base_url', ''),
            'asset_token_ttl_seconds': effective['video']['cupsy'].get('asset_token_ttl_seconds'),
            'auto_configure': public_source.get('auto_configure'),
            'certificate_email': public_source.get('certificate_email', ''),
        },
    }
    # Normalise digit strings for integer fields (v1 used int()); report path only.
    for path, value in list(_leaves(new)):
        rule = _schema_rule(path)
        coerced = _coerce_int(value)
        if coerced is not value and rule is not None and rule(coerced) is None and rule(value) is not None:
            _set(new, path, coerced)
            lines.append(f'{path}  [类型规范化]（数字字符串转为整数）')

    # Report every v2 leaf with its v1 source(s).
    sources = {}
    for v1_path, v2_path in MAPPING.items():
        if v2_path:
            sources.setdefault(v2_path, []).append(v1_path)
    for path, value in _leaves(new):
        if path == 'config_version':
            continue
        origin = sources.get(path, [])
        if path.startswith('providers.byteplus.') and path.rsplit('.', 1)[1] in BYTEPLUS_SHARED:
            key = path.rsplit('.', 1)[1]
            origin = [f"{'video' if byteplus_source[key] == 'video' else 'api'}.ark.{key}"]
            note = ''
        elif path == 'providers.cupsy.endpoint':
            origin = ['audio.cupsy.endpoint' if cupsy_from == 'audio' else 'video.cupsy.endpoint']
            note = ''
        else:
            note = ''
        present = [item for item in origin if item in raw_leaves]
        if origin and not present:
            note = note or '（原文件未写，采用 v1 生效默认）'
        source_text = ' + '.join(origin) if origin else '(新增)'
        lines.append(f'{source_text} -> {path}  [{_state(value)}]{note}')

    if not blocking:
        try:
            config_v2.validate(new)
        except config_v2.ConfigError as error:
            blocking.append('生成的 v2 配置未通过校验：' + '；'.join(error.problems))
    return new, lines, blocking


def _write_backup(path, data):
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'wb') as handle:
        handle.write(data)
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(path, 0o600)


def _fsync_dir(directory):
    try:
        descriptor = os.open(directory, os.O_RDONLY)
    except OSError:
        return
    try:
        os.fsync(descriptor)
    finally:
        os.close(descriptor)


def apply(config_path, original, new):
    backup = config_path.with_name(config_path.name + '.pre-v2')
    if backup.exists() or backup.is_symlink():
        raise MigrationError(f'备份 {backup} 已存在，拒绝覆盖首次备份；确认无用后由用户手工处理再重试')
    info = config_path.stat()
    mode = stat.S_IMODE(info.st_mode)
    _write_backup(backup, original)
    descriptor, temporary = tempfile.mkstemp(prefix=f'.{config_path.name}.v2.', suffix='.tmp', dir=config_path.parent)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as handle:
            os.fchmod(handle.fileno(), mode)
            try:
                os.fchown(handle.fileno(), info.st_uid, info.st_gid)
            except PermissionError:
                pass  # same owner already when not root
            json.dump(new, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        config_v2.load(temporary)  # validate the bytes that will be installed
        os.replace(temporary, config_path)
        _fsync_dir(config_path.parent)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return backup, mode


def main(argv=None):
    parser = argparse.ArgumentParser(description='config.json v1 → v2 迁移（默认试运行，不输出任何值）')
    parser.add_argument('--config', default=str(ROOT / 'config.json'), help='要迁移的 config.json 路径')
    parser.add_argument('--apply', action='store_true', help='实际写入（先备份为 config.json.pre-v2）')
    parser.add_argument('--byteplus-from', choices=('image', 'video'),
                        help='api.ark 与 video.ark 凭据/地址不一致时保留哪一份')
    parser.add_argument('--cupsy-from', choices=('video', 'audio'),
                        help='video.cupsy 与 audio.cupsy 地址不一致时保留哪一份')
    parser.add_argument('--drop-unknown', action='store_true', help='删除未识别的 v1 键（原值保留在备份）')
    args = parser.parse_args(argv)
    config_path = Path(args.config)
    try:
        try:
            original = config_path.read_bytes()
        except FileNotFoundError:
            raise MigrationError(f'{config_path} 不存在') from None
        except OSError as error:
            raise MigrationError(f'无法读取 {config_path}：{error.strerror}') from None
        try:
            raw = json.loads(original.decode('utf-8'))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            where = f'（第 {error.lineno} 行）' if isinstance(error, json.JSONDecodeError) else ''
            raise MigrationError(f'{config_path} 不是有效的 JSON{where}') from None
        new, lines, blocking = plan(raw, args.byteplus_from, args.cupsy_from, args.drop_unknown)
    except MigrationError as error:
        print(str(error), file=sys.stderr if error.code else sys.stdout)
        return error.code

    print(f'config.json v1 → v2 迁移清单（{config_path}；只列键路径，不显示任何值）')
    for line in lines:
        print(f'  {line}')
    if blocking:
        print('\n需要处理后才能迁移：', file=sys.stderr)
        for message in blocking:
            print(f'  - {message}', file=sys.stderr)
        return 3
    mode = stat.S_IMODE(config_path.stat().st_mode)
    if mode & 0o077:
        print(f'\n注意：{config_path} 当前权限为 {mode:o}，含组/其他用户权限；迁移将保持原权限，建议改为 600。')
    if not args.apply:
        print('\n试运行：未写入任何文件。确认清单无误、服务已停止后加 --apply 执行。')
        return 0
    try:
        backup, mode = apply(config_path, original, new)
    except MigrationError as error:
        print(str(error), file=sys.stderr)
        return error.code
    except config_v2.ConfigError as error:
        print(error.report(), file=sys.stderr)
        return 2
    print(f'\n已写入 v2：{config_path}（权限 {mode:o}）；原文件备份：{backup}（权限 600）。')
    print('启动并确认运行正常后，由用户决定何时删除该备份（含已移除的 google/openai 旧密钥）。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
