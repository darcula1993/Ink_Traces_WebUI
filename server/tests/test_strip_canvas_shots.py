"""CANVAS-SHOTS-20261223 rollback: scripts/strip-canvas-shots.py on an isolated copy.

The last test runs the real baseline server (git archive of ed3ba25) in a child process on the
same database: it refuses canvases with shots, and saves and writes back after the script.
"""
import importlib.util
import io
import json
import os
from pathlib import Path
import sqlite3
import stat
import subprocess
import sys
import tarfile
from types import SimpleNamespace

import pytest

import canvas_store as store
import storage
import tasks as task_db
from test_canvas_shots import BASELINE, baseline_bytes, document_with, plain, shot
from test_canvas_writeback import make_task, node

SCRIPT = Path(__file__).resolve().parents[2] / 'scripts' / 'strip-canvas-shots.py'
SPEC = importlib.util.spec_from_file_location('strip_canvas_shots', SCRIPT)
strip = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(strip)
BASELINE_FIELDS = {'version', 'nodes', 'edges', 'viewport', 'groups'}


def run(*args):
    return subprocess.run([sys.executable, str(SCRIPT), *map(str, args)], capture_output=True, text=True)


def rows(path):
    db = sqlite3.connect(path)
    try:
        return {r[0]: r[1:] for r in db.execute('SELECT id, project_id, title, document, revision, created_at, updated_at FROM canvas_workflows')}
    finally:
        db.close()


@pytest.fixture
def canvases(tmp_path):
    """Two canvases with shots (one deleted later), one with an empty list, one without."""
    project = store.create_project('机密项目')['id']
    created = {}
    for name, shots in (('two', [shot('s2', 'b', name='机密镜头'), shot('s1', 'a')]), ('empty', []), ('none', None)):
        document = document_with({**plain('a'), 'text': '提示词提到 "shots": [] 字样', 'title': '机密标题'}, {**plain('b'), 'x': 1.5, 'y': -0.0},
                                 groups=[{'id': 'g', 'title': '组', 'nodeIds': ['a']}])
        if shots is not None:
            document['shots'] = shots
        created[name] = store.create_workflow(project, f'机密画布 {name}', document)['id']
    task_db.close_db()  # 停服
    return SimpleNamespace(db=Path(task_db.DB_PATH), backups=tmp_path / 'backups', **created)


def test_preview_lists_ids_only_and_writes_nothing(canvases):
    before = rows(canvases.db)
    done = run('--db', canvases.db)
    assert done.returncode == 0, done.stderr
    assert '含 shots 的画布：2 个' in done.stdout and canvases.two in done.stdout and canvases.empty in done.stdout
    assert canvases.none not in done.stdout and '机密' not in done.stdout and '提示词' not in done.stdout
    assert rows(canvases.db) == before
    assert [p.name for p in canvases.db.parent.glob('tasks.db*.pre-*')] == []


def test_apply_backs_up_strips_and_is_repeatable(canvases):
    before = rows(canvases.db)
    canvases.backups.mkdir()
    done = run('--db', canvases.db, '--apply', '--backup-dir', canvases.backups)
    assert done.returncode == 0, done.stderr
    [backup] = canvases.backups.iterdir()
    assert str(backup) in done.stdout and '机密' not in done.stdout
    assert stat.S_IMODE(backup.stat().st_mode) == 0o600
    assert rows(backup) == before

    after = rows(canvases.db)
    assert after[canvases.none] == before[canvases.none]
    for ident in (canvases.two, canvases.empty):
        old, new = before[ident], after[ident]
        document = json.loads(old[2])
        del document['shots']
        assert new[2] == json.dumps(document, ensure_ascii=False)  # byte for byte apart from shots
        assert new[3] == old[3] + 1 and new[:2] == old[:2] and new[4:] == old[4:]
        assert set(document) <= BASELINE_FIELDS

    again = run('--db', canvases.db, '--apply', '--backup-dir', canvases.backups)
    assert again.returncode == 0 and '无需处理' in again.stdout
    assert rows(canvases.db) == after and list(canvases.backups.iterdir()) == [backup]


def test_backup_defaults_to_the_database_directory(canvases):
    done = run('--db', canvases.db, '--apply')
    assert done.returncode == 0, done.stderr
    [backup] = canvases.db.parent.glob('tasks.db.pre-strip-shots-*')
    assert 'shots' in json.loads(rows(backup)[canvases.two][2])


def test_deleted_canvas_and_unreadable_document(canvases):
    db = sqlite3.connect(canvases.db)
    db.execute("INSERT INTO canvas_deletions (scope, id, manifest, completed) VALUES ('workflow', ?, '{}', 0)", (canvases.two,))
    db.execute("UPDATE canvas_workflows SET document='{broken' WHERE id=?", (canvases.none,))
    db.commit()
    db.close()
    done = run('--db', canvases.db, '--apply')
    assert done.returncode == 0, done.stderr
    assert '文档无法解析、保持原样的画布：1 个' in done.stdout and canvases.none in done.stdout
    after = rows(canvases.db)
    assert 'shots' not in json.loads(after[canvases.two][2]) and after[canvases.none][2:4] == ('{broken', 1)


def test_refuses_while_another_process_has_the_database_open(canvases):
    before = rows(canvases.db)
    store.list_projects()  # this process now holds an idle connection, like a running API or Worker
    done = run('--db', canvases.db, '--apply')
    assert done.returncode == 2 and '请先停止 API 与 Worker' in done.stderr
    assert run('--db', canvases.db).returncode == 0  # preview is allowed
    task_db.close_db()
    assert rows(canvases.db) == before and not list(canvases.db.parent.glob('*.pre-*'))


def test_missing_database_or_directory_is_refused(canvases, tmp_path):
    before = rows(canvases.db)
    for args in (['--db', tmp_path / 'nope.db'], ['--db', tmp_path / 'nope.db', '--apply'],
                 ['--db', canvases.db, '--apply', '--backup-dir', tmp_path / 'nope']):
        assert run(*args).returncode == 2
    assert not (tmp_path / 'nope.db').exists() and rows(canvases.db) == before
    other = tmp_path / 'other.db'
    sqlite3.connect(other).close()
    assert run('--db', other).returncode == 2
    assert run().returncode == 2  # --db is required


def test_failed_integrity_check_leaves_the_database_unchanged(canvases, monkeypatch, capsys):
    before, connect = rows(canvases.db), strip.connect

    class Damaged(sqlite3.Connection):
        def execute(self, sql, *args):
            return super().execute("SELECT 'damaged'" if 'integrity_check' in sql else sql, *args)
    monkeypatch.setattr(strip, 'connect', lambda path, mode: connect(path, mode) if path == canvases.db
                        else sqlite3.connect(path, isolation_level=None, factory=Damaged))
    assert strip.main(['--db', str(canvases.db), '--apply']) == 2
    assert '完整性检查未通过' in capsys.readouterr().err and rows(canvases.db) == before


def test_failure_during_the_update_rolls_everything_back(canvases, monkeypatch):
    before, calls = rows(canvases.db), []

    def dumps(*args, **kwargs):
        calls.append(1)
        if len(calls) == 2:
            raise sqlite3.OperationalError('disk I/O error')
        return json.dumps(*args, **kwargs)
    monkeypatch.setattr(strip, 'json', SimpleNamespace(loads=json.loads, dumps=dumps))
    assert strip.main(['--db', str(canvases.db), '--apply']) == 2
    assert len(calls) == 2 and rows(canvases.db) == before


# Acceptance 10: the real baseline server on the same database -----------------------------

CHILD = r'''
import json, sys
from pathlib import Path
import app as application
import canvas_store as store, canvas_writeback, storage, tasks as task_db
data = json.loads(sys.stdin.read())
assert Path(store.__file__).is_relative_to(data["baseline"]) and Path(application.__file__).is_relative_to(data["baseline"])
def guard(*args, **kwargs):
    raise AssertionError("no provider request")
for name in ("get", "post", "put", "delete", "request"):
    if hasattr(application.HTTP, name):
        setattr(application.HTTP, name, guard)
storage.OUTPUT_DIR = data["output"]
application.AUTH_CONFIG = {}
client, wid = application.app.test_client(), data["workflow"]
def state():
    row = store.workflow(wid)
    return {"revision": row["revision"], "document": row["document"]}
def save(document, revision):
    r = client.put(f"/api/canvas/workflows/{wid}", json={"title": "c", "document": document, "revision": revision})
    return [r.status_code, (r.json or {}).get("error")]
def error_of(action):
    try:
        action()
    except store.CanvasError as error:
        return str(error)
out = {"start": state()}
out["validate"] = error_of(lambda: store.validate_document(store.workflow(wid)["document"], wid))
edited = store.workflow(wid)["document"]
edited["nodes"][1]["text"] = "旧服务端保存"
out["save"] = save(edited, out["start"]["revision"])
out["stale_save"] = save(data["stale"], data["stale_revision"]) if data["stale"] else None
out["writeback"] = error_of(lambda: canvas_writeback.apply_task_result(data["task"]))
out["end"] = state()
out["tasks"] = task_db.get_db().execute("SELECT COUNT(*) FROM tasks").fetchone()[0]
print("RESULT" + json.dumps(out))
'''


def test_baseline_server_saves_and_writes_back_after_the_script(tmp_path):
    baseline = tmp_path / 'baseline'
    with tarfile.open(fileobj=io.BytesIO(baseline_bytes('archive', '--format=tar', BASELINE, 'server', 'config.json.example'))) as archive:
        archive.extractall(baseline, filter='data')
    workflow = store.create_workflow(store.create_project('p')['id'], 'c')
    tid = make_task(workflow['id'])
    document = document_with(node('n1', tid), node('n2'), shots=[shot('s2', 'n2'), shot('s1', 'n1')])
    saved = store.update_workflow(workflow['id'], 'c', document, 1)
    task_db.update_task(tid, status='succeeded')  # finished, result not written back yet
    db_path, output = Path(task_db.DB_PATH), storage.OUTPUT_DIR
    task_db.close_db()

    def old_server(stale=None):
        env = {k: v for k, v in os.environ.items() if not k.startswith('NANOBANANA_') and k != 'PYTHONPATH'}
        env.update(NANOBANANA_DB_PATH=str(db_path), NANOBANANA_CONFIG_FILE=str(baseline / 'config.json.example'),
                   NANOBANANA_CANVAS_ASSET_DIR=str(db_path.parent / 'canvas_assets'), PYTHONPATH=str(baseline / 'server'))
        done = subprocess.run([sys.executable, '-c', CHILD], cwd=baseline, env=env, capture_output=True, text=True, timeout=120,
                              input=json.dumps({'baseline': str(baseline), 'output': output, 'workflow': workflow['id'], 'task': tid,
                                                'stale': stale, 'stale_revision': saved['revision']}))
        assert done.returncode == 0, done.stderr
        return json.loads(done.stdout.split('RESULT', 1)[1])

    refused = old_server()
    assert refused['validate'] == refused['writeback'] == '未知画布文档字段'
    assert refused['save'] == [400, '未知画布文档字段']
    assert refused['end'] == refused['start'] == {'revision': 2, 'document': saved['document']}

    done = run('--db', db_path, '--apply', '--backup-dir', tmp_path)
    assert done.returncode == 0, done.stderr
    accepted = old_server(stale=saved['document'])
    expected = {k: v for k, v in saved['document'].items() if k != 'shots'}
    assert accepted['start'] == {'revision': 3, 'document': expected}
    assert accepted['validate'] is None and accepted['save'] == [200, None] and accepted['writeback'] is None
    # A page opened before the rollback gets the ordinary conflict, not a silent overwrite.
    assert accepted['stale_save'][0] == 409
    assert accepted['end']['revision'] == 5 and accepted['tasks'] == refused['tasks']
    first, second = accepted['end']['document']['nodes']
    assert first['task']['status'] == 'succeeded' and len(first['candidates']) == 2 and first['asset']
    assert second['text'] == '旧服务端保存' and 'shots' not in accepted['end']['document']
    # The current server still reads and saves the canvas, and shots can be created again.
    current = store.workflow(workflow['id'])
    store.update_workflow(workflow['id'], 'c', {**current['document'], 'shots': [shot('s1', 'n1')]}, current['revision'])
