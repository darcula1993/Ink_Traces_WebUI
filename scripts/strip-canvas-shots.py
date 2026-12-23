#!/usr/bin/env python3
"""回退用：去掉所有画布文档中的 ``shots``（镜头列表），使旧服务端可以保存和回填这些画布。

背景：CANVAS-SHOTS-20261223 之前的服务端不认识 ``shots``，带该字段的画布保存和任务结果回填
都会被拒绝。只有需要退回旧服务端时才运行本脚本。镜头的编号、名称和归属会丢失，只能从备份找回。

使用前提：
  - 在真实数据库上执行（--apply）前，先在副本上演练。
  - 须先确认没有活动任务和运行中的节点组，再停止 API 与 Worker。脚本执行时独占数据库，
    仍有进程打开它就拒绝执行；执行期间不要启动服务。
  - 用运行服务的系统账户执行，避免留下服务无权读写的 tasks.db-shm / tasks.db-wal。

步骤：
  1. 预览（默认，只读打开，不写入）：strip-canvas-shots.py --db <tasks.db>
     列出受影响的画布数量和 id，不输出标题或提示词。
  2. 停止 API 与 Worker。
  3. 执行：strip-canvas-shots.py --db <tasks.db> --apply --backup-dir <目录>
     先用 SQLite 备份接口生成备份并做完整性检查，再在一个事务里去掉 shots、revision 加 1，
     其他内容和更新时间不变。任一步失败都不修改数据库。
  4. 部署旧服务端并启动。

备份含接口密钥等私有数据，权限为 600，默认与数据库同目录；可用 --backup-dir 指定其他私有目录。可重复运行：没有受影响的画布时不生成备份、不写入。已删除但尚未压缩的画布一并处理。
"""
import argparse
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path


class Stop(Exception):
    pass


def connect(path, mode):
    # mode=ro/rw never creates a missing database; as_uri() escapes special characters.
    return sqlite3.connect(f'{path.as_uri()}?mode={mode}', uri=True, timeout=1, isolation_level=None)


def scan(db):
    """Return ([(workflow id, document)] with a ``shots`` field, [ids that cannot be parsed])."""
    affected, unreadable = [], []
    for workflow_id, raw in db.execute('SELECT id, document FROM canvas_workflows ORDER BY id'):
        try:
            document = json.loads(raw)
        except (TypeError, ValueError):
            unreadable.append(workflow_id)
            continue
        if isinstance(document, dict) and 'shots' in document:
            affected.append((workflow_id, document))
    return affected, unreadable


def report(affected, unreadable):
    print(f'含 shots 的画布：{len(affected)} 个')
    for workflow_id, _ in affected:
        print(f'  {workflow_id}')
    if unreadable:
        print(f'文档无法解析、保持原样的画布：{len(unreadable)} 个')
        for workflow_id in unreadable:
            print(f'  {workflow_id}')


def make_backup(db, db_path, backup_dir):
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    backup = backup_dir / f'{db_path.name}.pre-strip-shots-{stamp}'
    os.close(os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600))
    target = connect(backup, 'rw')
    try:
        db.backup(target)
        result = target.execute('PRAGMA integrity_check').fetchone()[0]
        if result != 'ok':
            raise Stop(f'备份完整性检查未通过，数据库未修改：{backup}')
        count = 'SELECT COUNT(*), COALESCE(SUM(revision), 0) FROM canvas_workflows'
        if target.execute(count).fetchone() != db.execute(count).fetchone():
            raise Stop(f'备份与数据库的画布数量或版本不一致，数据库未修改：{backup}')
    finally:
        target.close()
    return backup


def apply(db_path, backup_dir):
    db = connect(db_path, 'rw')
    try:
        # Exclusive locking mode keeps the lock until close, from before the backup to after the
        # update. It cannot be taken while a running API or Worker still has the database open.
        db.execute('PRAGMA locking_mode=EXCLUSIVE')
        try:
            db.execute('BEGIN EXCLUSIVE')
            db.execute('COMMIT')
        except sqlite3.OperationalError as error:
            raise Stop(f'数据库正被其他进程使用，请先停止 API 与 Worker（{error}）') from None
        affected, unreadable = scan(db)
        report(affected, unreadable)
        if not affected:
            print('无需处理：未生成备份，未写入。')
            return
        backup = make_backup(db, db_path, backup_dir)
        print(f'备份已生成并通过完整性检查：{backup}')
        db.execute('BEGIN IMMEDIATE')
        try:
            for workflow_id, document in affected:
                del document['shots']
                db.execute('UPDATE canvas_workflows SET document=?, revision=revision+1 WHERE id=?',
                           (json.dumps(document, ensure_ascii=False, allow_nan=False), workflow_id))
            if scan(db)[0]:
                raise Stop('处理后仍有画布含 shots，已回滚')
            db.execute('COMMIT')
        except BaseException:
            if db.in_transaction:
                db.execute('ROLLBACK')
            raise
        print(f'已处理 {len(affected)} 个画布。')
    finally:
        db.close()


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--db', required=True, help='tasks.db 路径')
    parser.add_argument('--apply', action='store_true', help='实际写入（先备份）；默认只预览')
    parser.add_argument('--backup-dir', help='备份存放的已有目录（默认与数据库同目录）')
    args = parser.parse_args(argv)
    db_path = Path(args.db).resolve()
    backup_dir = Path(args.backup_dir).resolve() if args.backup_dir else db_path.parent
    try:
        if not db_path.is_file():
            raise Stop(f'数据库不存在：{db_path}')
        if not backup_dir.is_dir():
            raise Stop(f'备份目录不存在：{backup_dir}')
        if args.apply:
            apply(db_path, backup_dir)
            return 0
        db = connect(db_path, 'ro')
        try:
            report(*scan(db))
        finally:
            db.close()
        print('预览：未写入。停止 API 与 Worker 后加 --apply 执行。')
        return 0
    except Stop as error:
        print(str(error), file=sys.stderr)
    except (sqlite3.Error, OSError) as error:
        print(f'处理失败：{error}', file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main())
