#!/usr/bin/env python3
"""Remove the retired generation.layer section from a v2 config.json.

Layer decomposition now always uses generation.image.byteplus.model. Dry run by default;
--apply writes config.json.pre-layer (refuses if present), then atomically replaces the
file keeping owner and mode. Only key paths are printed, never values.
"""
import argparse
import json
import os
import stat
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


class Stop(Exception):
    def __init__(self, message, code=2):
        super().__init__(message)
        self.code = code


def plan(raw):
    """Return (new_config or None, message). Raises Stop when it must not proceed."""
    if not isinstance(raw, dict) or raw.get('config_version') != 2:
        raise Stop('不是 v2 配置（config_version 必须为 2），请先用 scripts/migrate-config-v2.py 迁移')
    generation = raw.get('generation')
    if not isinstance(generation, dict) or 'layer' not in generation:
        return None, '无需处理：generation.layer 不存在'
    layer = generation['layer']
    model = layer.get('byteplus', {}).get('model') if isinstance(layer, dict) and isinstance(layer.get('byteplus'), dict) else None
    extra = not (isinstance(layer, dict) and set(layer) <= {'byteplus'}
                 and (not isinstance(layer.get('byteplus'), dict) or set(layer['byteplus']) <= {'model'}))
    if extra or not (model is None or model == ''):
        raise Stop('generation.layer.byteplus.model 非空（或含其他键）：图层现固定使用 generation.image.byteplus.model，'
                   '请确认后手工处理该段，脚本不会删除', 3)
    new = dict(raw)
    new['generation'] = {k: v for k, v in generation.items() if k != 'layer'}
    return new, '将删除 generation.layer（model 为空，原先即沿用图片模型）'


def apply(config_path, original, new):
    backup = config_path.with_name(config_path.name + '.pre-layer')
    if backup.exists() or backup.is_symlink():
        raise Stop(f'备份 {backup} 已存在，拒绝覆盖；确认无用后由用户手工处理再重试')
    info = config_path.stat()
    mode = stat.S_IMODE(info.st_mode)
    descriptor = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(descriptor, 'wb') as handle:
        handle.write(original)
        handle.flush()
        os.fsync(handle.fileno())
    os.chmod(backup, 0o600)
    descriptor, temporary = tempfile.mkstemp(prefix=f'.{config_path.name}.layer.', suffix='.tmp', dir=config_path.parent)
    try:
        with os.fdopen(descriptor, 'w', encoding='utf-8') as handle:
            os.fchmod(handle.fileno(), mode)
            try:
                os.fchown(handle.fileno(), info.st_uid, info.st_gid)
            except PermissionError:
                pass
            json.dump(new, handle, ensure_ascii=False, indent=2)
            handle.write('\n')
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(temporary, config_path)
        directory = os.open(config_path.parent, os.O_RDONLY)
        try:
            os.fsync(directory)
        finally:
            os.close(directory)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    return backup, mode


def main(argv=None):
    parser = argparse.ArgumentParser(description='删除 v2 配置中已取消的 generation.layer 段（默认试运行）')
    parser.add_argument('--config', default=str(ROOT / 'config.json'))
    parser.add_argument('--apply', action='store_true', help='实际写入（先备份为 config.json.pre-layer）')
    args = parser.parse_args(argv)
    config_path = Path(args.config)
    try:
        try:
            original = config_path.read_bytes()
            raw = json.loads(original.decode('utf-8'))
        except FileNotFoundError:
            raise Stop(f'{config_path} 不存在') from None
        except OSError as error:
            raise Stop(f'无法读取 {config_path}：{error.strerror}') from None
        except (UnicodeDecodeError, json.JSONDecodeError):
            raise Stop(f'{config_path} 不是有效的 JSON') from None
        new, message = plan(raw)
        print(message)
        if new is None:
            return 0
        if not args.apply:
            print('试运行：未写入任何文件。服务停止后加 --apply 执行。')
            return 0
        backup, mode = apply(config_path, original, new)
    except Stop as error:
        print(str(error), file=sys.stderr)
        return error.code
    print(f'已写入：{config_path}（权限 {mode:o}）；备份：{backup}（权限 600）。')
    return 0


if __name__ == '__main__':
    sys.exit(main())
