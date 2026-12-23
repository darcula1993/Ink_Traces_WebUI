"""SQLite persistence for generation tasks, assets, prompts, and workers."""

import json
import os
import re
import sqlite3
import threading
from datetime import datetime, timedelta, timezone


PROJECT_ROOT = os.path.dirname(os.path.dirname(__file__))
DB_PATH = os.environ.get('NANOBANANA_DB_PATH', os.path.join(PROJECT_ROOT, 'tasks.db'))
_local = threading.local()
ACTIVE_TASK_STATUSES = ('submitting', 'preparing', 'pending', 'processing', 'cancel_requested')
TERMINAL_TASK_STATUSES = ('succeeded', 'failed', 'cancelled')
# VIDEO-SIGNAL-20261115: sub-stage of a 'processing' task.  'downloading' means the
# Provider reported success and the worker is downloading and storing the result.
TASK_STAGE_DOWNLOADING = 'downloading'
TASK_STAGES = frozenset({TASK_STAGE_DOWNLOADING})
TASK_SORTS = {
    'newest': 't.id DESC',
    'oldest': 't.id ASC',
    'updated': 't.updated_at DESC, t.id DESC',
}


def utcnow():
    return datetime.now(timezone.utc).isoformat()


def _future(seconds):
    return (datetime.now(timezone.utc) + timedelta(seconds=seconds)).isoformat()


def close_db():
    conn = getattr(_local, 'conn', None)
    if conn is not None:
        conn.close()
        del _local.conn


def configure(db_path):
    """Point this module at another database, primarily for tests and tooling."""
    global DB_PATH
    close_db()
    DB_PATH = str(db_path)
    init_db()


def get_db():
    """Return a thread-local connection configured for concurrent local workers."""
    conn = getattr(_local, 'conn', None)
    if conn is None:
        conn = sqlite3.connect(DB_PATH, timeout=30)
        conn.row_factory = sqlite3.Row
        conn.execute('PRAGMA journal_mode=WAL')
        conn.execute('PRAGMA synchronous=NORMAL')
        conn.execute('PRAGMA foreign_keys=ON')
        conn.execute('PRAGMA busy_timeout=5000')
        conn.execute('PRAGMA wal_autocheckpoint=256')
        conn.execute('PRAGMA journal_size_limit=1048576')
        _local.conn = conn
    return conn


def _ensure_columns(db, table, columns):
    existing = {row['name'] for row in db.execute(f'PRAGMA table_info({table})')}
    for name, definition in columns.items():
        if name not in existing:
            try:
                db.execute(f'ALTER TABLE {table} ADD COLUMN {name} {definition}')
            except sqlite3.OperationalError as error:
                # The API and the Worker start together and both migrate; whoever loses
                # the race sees the column already added. Anything else is a real error.
                if 'duplicate column name' not in str(error).lower():
                    raise


def init_db():
    """Create the current schema and migrate older databases in place."""
    db = get_db()
    db.execute('''
        CREATE TABLE IF NOT EXISTS tasks (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            type TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            prompt TEXT,
            params TEXT,
            provider TEXT,
            external_task_id TEXT,
            result TEXT,
            error TEXT,
            output_dir TEXT,
            created_at TEXT NOT NULL,
            completed_at TEXT,
            updated_at TEXT,
            progress INTEGER NOT NULL DEFAULT 0,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            next_run_at TEXT,
            lease_owner TEXT,
            lease_until TEXT,
            favorite INTEGER NOT NULL DEFAULT 0,
            deleted_at TEXT,
            retry_of INTEGER,
            stage TEXT
        )
    ''')
    _ensure_columns(db, 'tasks', {
        'updated_at': 'TEXT',
        'progress': 'INTEGER NOT NULL DEFAULT 0',
        'attempt_count': 'INTEGER NOT NULL DEFAULT 0',
        'next_run_at': 'TEXT',
        'lease_owner': 'TEXT',
        'lease_until': 'TEXT',
        'favorite': 'INTEGER NOT NULL DEFAULT 0',
        'deleted_at': 'TEXT',
        'retry_of': 'INTEGER',
        # VIDEO-SIGNAL-20261115: in-flight stage within 'processing' (NULL = none).
        'stage': 'TEXT',
    })
    db.execute('''
        CREATE TABLE IF NOT EXISTS task_assets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            task_id INTEGER,
            kind TEXT NOT NULL,
            path TEXT NOT NULL UNIQUE,
            mime_type TEXT,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            expires_at TEXT,
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE SET NULL
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS provider_assets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            provider TEXT NOT NULL,
            external_asset_id TEXT,
            asset_uri TEXT,
            kind TEXT NOT NULL,
            status TEXT NOT NULL DEFAULT 'pending',
            sha256 TEXT NOT NULL,
            original_name TEXT,
            mime_type TEXT,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            local_path TEXT NOT NULL,
            create_source_url TEXT,
            error TEXT,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            last_used_at TEXT,
            deleted_at TEXT,
            next_run_at TEXT,
            attempt_count INTEGER NOT NULL DEFAULT 0,
            lease_owner TEXT,
            lease_until TEXT,
            UNIQUE(provider, kind, sha256)
        )
    ''')
    _ensure_columns(db, 'provider_assets', {
        'create_source_url': 'TEXT',
    })
    db.execute('''
        CREATE TABLE IF NOT EXISTS task_provider_assets (
            task_id INTEGER NOT NULL,
            provider_asset_id INTEGER NOT NULL,
            role TEXT NOT NULL,
            position INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            PRIMARY KEY(task_id, role, position),
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
            FOREIGN KEY(provider_asset_id) REFERENCES provider_assets(id) ON DELETE RESTRICT
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS worker_heartbeats (
            worker_id TEXT PRIMARY KEY,
            pid INTEGER NOT NULL,
            started_at TEXT NOT NULL,
            last_seen_at TEXT NOT NULL
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS prompts (
            id INTEGER PRIMARY KEY,
            text TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS workspace_state (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL,
            revision INTEGER NOT NULL DEFAULT 1,
            updated_at TEXT NOT NULL
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS layer_projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            source_name TEXT,
            source_path TEXT,
            source_metadata TEXT,
            document TEXT,
            document_revision INTEGER NOT NULL DEFAULT 1,
            current_task_id INTEGER,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL,
            deleted_at TEXT,
            FOREIGN KEY(current_task_id) REFERENCES tasks(id) ON DELETE SET NULL
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS layer_revisions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            project_id INTEGER NOT NULL,
            task_id INTEGER NOT NULL UNIQUE,
            prompt TEXT,
            size TEXT NOT NULL,
            result TEXT NOT NULL,
            document TEXT,
            created_at TEXT NOT NULL,
            FOREIGN KEY(project_id) REFERENCES layer_projects(id) ON DELETE CASCADE,
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE
        )
    ''')
    _ensure_columns(db, 'layer_revisions', {'document': 'TEXT'})
    db.execute('''
        CREATE TABLE IF NOT EXISTS favorite_groups (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL COLLATE NOCASE UNIQUE,
            color TEXT NOT NULL DEFAULT 'green',
            position INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        )
    ''')
    db.execute('''
        CREATE TABLE IF NOT EXISTS task_favorite_groups (
            task_id INTEGER NOT NULL,
            group_id INTEGER NOT NULL,
            created_at TEXT NOT NULL,
            PRIMARY KEY(task_id, group_id),
            FOREIGN KEY(task_id) REFERENCES tasks(id) ON DELETE CASCADE,
            FOREIGN KEY(group_id) REFERENCES favorite_groups(id) ON DELETE CASCADE
        )
    ''')
    search_exists = db.execute(
        "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'task_search'"
    ).fetchone()
    db.execute('''
        CREATE VIRTUAL TABLE IF NOT EXISTS task_search USING fts5(
            prompt,
            provider,
            content='tasks',
            content_rowid='id',
            tokenize='unicode61'
        )
    ''')
    db.execute('''
        CREATE TRIGGER IF NOT EXISTS tasks_search_insert AFTER INSERT ON tasks BEGIN
            INSERT INTO task_search(rowid, prompt, provider)
            VALUES (new.id, COALESCE(new.prompt, ''), COALESCE(new.provider, ''));
        END
    ''')
    db.execute('''
        CREATE TRIGGER IF NOT EXISTS tasks_search_delete AFTER DELETE ON tasks BEGIN
            INSERT INTO task_search(task_search, rowid, prompt, provider)
            VALUES ('delete', old.id, COALESCE(old.prompt, ''), COALESCE(old.provider, ''));
        END
    ''')
    db.execute('''
        CREATE TRIGGER IF NOT EXISTS tasks_search_update AFTER UPDATE OF prompt, provider ON tasks BEGIN
            INSERT INTO task_search(task_search, rowid, prompt, provider)
            VALUES ('delete', old.id, COALESCE(old.prompt, ''), COALESCE(old.provider, ''));
            INSERT INTO task_search(rowid, prompt, provider)
            VALUES (new.id, COALESCE(new.prompt, ''), COALESCE(new.provider, ''));
        END
    ''')
    # GROUP-RUN-20261115: server-queued "run whole node group" (canvas_group_run.py).
    db.execute('''
        CREATE TABLE IF NOT EXISTS canvas_group_runs (
            id TEXT PRIMARY KEY, workflow_id TEXT NOT NULL, group_id TEXT NOT NULL,
            status TEXT NOT NULL, base_revision INTEGER NOT NULL,
            stop_reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, finished_at TEXT
        )
    ''')
    db.execute('''CREATE UNIQUE INDEX IF NOT EXISTS idx_canvas_group_runs_active
                  ON canvas_group_runs(workflow_id, group_id) WHERE status IN ('running', 'awaiting_confirm')''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_canvas_group_runs_workflow ON canvas_group_runs(workflow_id, created_at DESC)')
    db.execute('''
        CREATE TABLE IF NOT EXISTS canvas_group_run_nodes (
            run_id TEXT NOT NULL, node_id TEXT NOT NULL, node_type TEXT NOT NULL,
            position INTEGER NOT NULL, level INTEGER NOT NULL, upstream TEXT NOT NULL,
            status TEXT NOT NULL, task_id INTEGER, estimate TEXT NOT NULL, pending_estimate TEXT,
            fingerprint TEXT NOT NULL, base_assets TEXT NOT NULL, result_asset_id TEXT,
            reason TEXT, message TEXT, updated_at TEXT NOT NULL,
            PRIMARY KEY(run_id, node_id),
            FOREIGN KEY(run_id) REFERENCES canvas_group_runs(id) ON DELETE CASCADE
        )
    ''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_canvas_group_run_nodes_task ON canvas_group_run_nodes(task_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type ON tasks(type)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_queue ON tasks(status, next_run_at, lease_until)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type_status_id ON tasks(type, status, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_favorite ON tasks(favorite, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_deleted ON tasks(deleted_at, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_deleted_updated ON tasks(deleted_at, updated_at DESC, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type_deleted_id ON tasks(type, deleted_at, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type_deleted_updated ON tasks(type, deleted_at, updated_at DESC, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type_deleted_favorite ON tasks(type, deleted_at, favorite, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type_deleted_provider ON tasks(type, deleted_at, provider, id DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_tasks_type_deleted_created ON tasks(type, deleted_at, created_at DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_assets_task ON task_assets(task_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_assets_expiry ON task_assets(expires_at)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_provider_assets_queue ON provider_assets(status, next_run_at, lease_until)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_provider_assets_external ON provider_assets(provider, external_asset_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_task_provider_assets_asset ON task_provider_assets(provider_asset_id, task_id)')
    db.execute('CREATE UNIQUE INDEX IF NOT EXISTS idx_tasks_external ON tasks(provider, external_task_id) WHERE external_task_id IS NOT NULL')
    db.execute('CREATE INDEX IF NOT EXISTS idx_task_favorite_groups_group ON task_favorite_groups(group_id, task_id)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_layer_projects_updated ON layer_projects(deleted_at, updated_at DESC)')
    db.execute('CREATE INDEX IF NOT EXISTS idx_layer_revisions_project ON layer_revisions(project_id, id DESC)')
    now = utcnow()
    db.execute('UPDATE tasks SET updated_at = COALESCE(updated_at, created_at, ?)', (now,))
    db.execute(
        '''UPDATE provider_assets
           SET status = 'pending', error = NULL, next_run_at = ?, attempt_count = 0,
               create_source_url = NULL, lease_owner = NULL, lease_until = NULL,
               updated_at = ?
           WHERE provider = 'cupsy'
             AND external_asset_id IS NULL
             AND status = 'failed'
             AND error LIKE '%Idempotency key was already used for a different request%' ''',
        (now, now),
    )
    if not search_exists:
        db.execute("INSERT INTO task_search(task_search) VALUES ('rebuild')")
    db.commit()
    # LIBRARY-GLOBAL-20261116: global media library; Worker and API both create it.
    import media_schema
    media_schema.create(db, _ensure_columns)
    _init_agent_tables(db)


def _init_agent_tables(db):
    db.execute('''CREATE TABLE IF NOT EXISTS agent_tokens (
        id TEXT PRIMARY KEY, digest TEXT NOT NULL UNIQUE, name TEXT NOT NULL, scopes TEXT NOT NULL,
        created_at TEXT NOT NULL, expires_at TEXT, revoked_at TEXT, last_used_at TEXT, max_tasks INTEGER
    )''')
    db.execute('''CREATE TABLE IF NOT EXISTS agent_submissions (
        token_id TEXT NOT NULL REFERENCES agent_tokens(id), key_hash TEXT NOT NULL,
        body_hash TEXT NOT NULL, task_id INTEGER NOT NULL UNIQUE, created_at TEXT NOT NULL,
        PRIMARY KEY(token_id, key_hash)
    )''')
    db.execute('CREATE INDEX IF NOT EXISTS idx_agent_tasks ON agent_submissions(token_id, task_id)')


def _layer_project(row, include_document=True):
    if not row:
        return None
    project = dict(row)
    project['source_metadata'] = _from_json(project.get('source_metadata')) or {}
    project['document'] = (_from_json(project.get('document')) or {}) if include_document else None
    return project


def create_layer_project(name, source_name=None, source_path=None, source_metadata=None):
    now = utcnow()
    cursor = get_db().execute(
        '''INSERT INTO layer_projects
           (name, source_name, source_path, source_metadata, document, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)''',
        (name, source_name, source_path, _json(source_metadata or {}), _json({}), now, now),
    )
    get_db().commit()
    return cursor.lastrowid


def get_layer_project(project_id):
    row = get_db().execute(
        'SELECT * FROM layer_projects WHERE id = ? AND deleted_at IS NULL',
        (project_id,),
    ).fetchone()
    project = _layer_project(row)
    if not project:
        return None
    task = get_task(project['current_task_id']) if project.get('current_task_id') else None
    project['current_task'] = task
    revisions = get_db().execute(
        '''SELECT id, project_id, task_id, prompt, size, result, document, created_at
           FROM layer_revisions WHERE project_id = ? ORDER BY id DESC''',
        (project_id,),
    ).fetchall()
    project['revisions'] = [
        {
            **dict(revision),
            'result': _from_json(revision['result']) or {},
            'document': _from_json(revision['document']) or {},
        }
        for revision in revisions
    ]
    return project


def list_layer_projects():
    rows = get_db().execute(
        '''SELECT id, name, source_name, source_metadata, document_revision,
                  current_task_id, created_at, updated_at
           FROM layer_projects WHERE deleted_at IS NULL
           ORDER BY updated_at DESC, id DESC'''
    ).fetchall()
    projects = []
    for row in rows:
        project = dict(row)
        project['source_metadata'] = _from_json(project.get('source_metadata')) or {}
        task = get_task(project['current_task_id']) if project.get('current_task_id') else None
        project['current_task'] = task
        projects.append(project)
    return projects


def update_layer_project(project_id, **fields):
    allowed = {'name', 'source_name', 'source_path', 'source_metadata', 'document', 'current_task_id', 'deleted_at'}
    values = {key: value for key, value in fields.items() if key in allowed}
    if not values:
        return False
    for key in ('source_metadata', 'document'):
        if key in values and not isinstance(values[key], str):
            values[key] = _json(values[key])
    values['updated_at'] = utcnow()
    sets = ', '.join(f'{key} = ?' for key in values)
    cursor = get_db().execute(
        f'UPDATE layer_projects SET {sets} WHERE id = ? AND deleted_at IS NULL',
        [*values.values(), project_id],
    )
    get_db().commit()
    return cursor.rowcount > 0


def save_layer_document(project_id, document, expected_revision=None):
    params = [_json(document), utcnow(), project_id]
    condition = ''
    if expected_revision is not None:
        condition = ' AND document_revision = ?'
        params.append(int(expected_revision))
    cursor = get_db().execute(
        f'''UPDATE layer_projects
            SET document = ?, document_revision = document_revision + 1, updated_at = ?
            WHERE id = ? AND deleted_at IS NULL{condition}''',
        params,
    )
    get_db().commit()
    if cursor.rowcount == 0:
        return None
    return get_layer_project(project_id)


def add_layer_revision(project_id, task_id, prompt, size, result, document):
    now = utcnow()
    db = get_db()
    cursor = db.execute(
        '''INSERT INTO layer_revisions (project_id, task_id, prompt, size, result, document, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)''',
        (project_id, task_id, prompt, size, _json(result), _json(document), now),
    )
    db.execute(
        '''UPDATE layer_projects
           SET document = ?, document_revision = document_revision + 1,
               current_task_id = ?, updated_at = ?
           WHERE id = ? AND deleted_at IS NULL''',
        (_json(document), task_id, now, project_id),
    )
    db.commit()
    return cursor.lastrowid


def create_task(task_type, prompt, params, provider=None, external_task_id=None, status='pending', retry_of=None):
    from profile_runtime import public_selection
    merged = dict(params or {})
    task_kind = 'image' if task_type == 'layer' else task_type
    params = {**merged, **public_selection(kind=task_kind, adapter=provider, existing=merged)}
    from flask import has_request_context, request
    if has_request_context():
        incoming = request.form if request.mimetype == 'multipart/form-data' else (request.get_json(silent=True) or {})
        if incoming.get('canvas_workflow_id'):
            params['canvas_workflow_id'] = incoming['canvas_workflow_id']
            node_id = incoming.get('canvas_node_id')
            if isinstance(node_id, str) and re.fullmatch(r'[A-Za-z0-9_-]{1,80}', node_id):
                params['canvas_node_id'] = node_id
            from result_names import clean_result_name
            if clean_result_name(incoming.get('result_name')):
                params['result_name'] = clean_result_name(incoming['result_name'])
    # GROUP-RUN B3: only an internal group-run submission tags its task; a manual retry is not part of a run.
    from canvas_group_submit import current_submission
    submission = None if retry_of is not None else current_submission()
    if retry_of is not None:
        params.pop('group_run_id', None)
    if submission and params.get('canvas_workflow_id') == submission['workflow_id'] and params.get('canvas_node_id') == submission['node_id']:
        params['group_run_id'] = submission['run_id']
    now = utcnow()
    db = get_db()
    if params.get('canvas_workflow_id'):
        import canvas_store
        if not db.in_transaction:
            db.execute('BEGIN IMMEDIATE')
        wf = canvas_store.workflow(params['canvas_workflow_id'])
        if (
            task_type in ('image', 'video', 'audio')
            and params.get('canvas_node_id')
            and 'canvas_node_snapshot' not in params
        ):
            try:
                node_id = params['canvas_node_id']
                node = next(
                    (
                        item
                        for item in (wf.get('document') or {}).get('nodes', [])
                        if isinstance(item, dict) and item.get('id') == node_id and item.get('type') == task_type
                    ),
                    None,
                )
                if node is not None:
                    from canvas_writeback import extract_node_snapshot
                    snap = extract_node_snapshot(node)
                    if snap is not None:
                        params['canvas_node_snapshot'] = snap
            except Exception:
                pass
    insert = """INSERT INTO tasks
        (type, status, prompt, params, provider, external_task_id, created_at, updated_at, next_run_at, retry_of)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"""
    from flask import g
    agent_submit = has_request_context() and getattr(g, 'agent_submission', None)
    params.pop('agent_name', None)
    if agent_submit:
        params['agent_name'] = g.agent['name']
        # Cupsy audio/video must not be leased until all reference links are durable.
        if provider == 'cupsy' and task_type in ('audio', 'video'):
            status = 'preparing'
    values = (task_type, status, prompt, _json(params), provider, external_task_id, now, now, now, retry_of)
    if agent_submit:
        import agent_access
        return agent_access.create_task(db, insert, values)
    cur = db.execute(insert, values)
    if params.get('canvas_workflow_id'):
        from canvas_cleanup import record_task_reference
        record_task_reference(params['canvas_workflow_id'],cur.lastrowid)
    db.commit()
    return cur.lastrowid


def references_ready(task_id):
    """Allow a worker to claim a fully linked task, without undoing cancellation."""
    db = get_db()
    with db:
        db.execute("""UPDATE tasks SET status='pending', updated_at=?
                      WHERE id=? AND status='preparing' AND deleted_at IS NULL""", (utcnow(), task_id))


def update_task(task_id, **kwargs):
    allowed = {
        'status', 'params', 'result', 'error', 'provider', 'external_task_id',
        'output_dir', 'completed_at', 'updated_at', 'progress', 'attempt_count',
        'next_run_at', 'lease_owner', 'lease_until', 'favorite', 'deleted_at',
        'retry_of', 'stage',
    }
    fields = {key: value for key, value in kwargs.items() if key in allowed}
    if not fields:
        return False
    if 'status' in fields and fields['status'] != 'processing' and 'stage' not in fields:
        fields['stage'] = None
    if 'error' in fields and isinstance(fields['error'], str):
        from task_public import mask_endpoint_ids
        fields['error'] = mask_endpoint_ids(fields['error'])
    for key in ('params', 'result'):
        if key in fields and fields[key] is not None and not isinstance(fields[key], str):
            fields[key] = _json(fields[key])
    fields.setdefault('updated_at', utcnow())
    sets = ', '.join(f'{key} = ?' for key in fields)
    values = list(fields.values()) + [task_id]
    cur = get_db().execute(f'UPDATE tasks SET {sets} WHERE id = ?', values)
    get_db().commit()
    return cur.rowcount > 0


def complete_task(task_id, result, output_dir=None):
    now = utcnow()
    cursor = get_db().execute(
        '''UPDATE tasks
           SET status = 'succeeded', result = ?, error = NULL, output_dir = ?,
               progress = 100, completed_at = ?, updated_at = ?, next_run_at = NULL,
               lease_owner = NULL, lease_until = NULL, stage = NULL
           WHERE id = ? AND deleted_at IS NULL
             AND status NOT IN ('cancel_requested', 'cancelled', 'failed', 'succeeded')''',
        (_json(result), output_dir, now, now, task_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def fail_task(task_id, error, result=None):
    from task_public import mask_endpoint_ids
    now = utcnow()
    masked_error = mask_endpoint_ids(str(error))
    cursor = get_db().execute(
        '''UPDATE tasks
           SET status = 'failed', error = ?,
               result = CASE WHEN ? IS NULL THEN result ELSE ? END,
               completed_at = ?, updated_at = ?, next_run_at = NULL,
               lease_owner = NULL, lease_until = NULL, stage = NULL
           WHERE id = ? AND deleted_at IS NULL
             AND status NOT IN ('cancel_requested', 'cancelled', 'failed', 'succeeded')''',
        (masked_error, None if result is None else 1, None if result is None else _json(result), now, now, task_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def reschedule_task(task_id, delay_seconds, status='processing', error=None, progress=None, stage=None):
    """Release the lease and schedule the next run.

    ``stage`` replaces the stored in-flight stage: only a poll that already saw the
    Provider succeed and must retry the download passes ``TASK_STAGE_DOWNLOADING``;
    every other reschedule clears it.
    """
    from task_public import mask_endpoint_ids
    now = utcnow()
    if stage not in TASK_STAGES or status != 'processing':
        stage = None
    masked_error = None if error is None else mask_endpoint_ids(str(error))
    cursor = get_db().execute(
        '''UPDATE tasks
           SET status = ?, completed_at = NULL, next_run_at = ?, updated_at = ?,
               lease_owner = NULL, lease_until = NULL, stage = ?,
               error = CASE WHEN ? IS NULL THEN error ELSE ? END,
               progress = CASE WHEN ? IS NULL THEN progress ELSE ? END
           WHERE id = ? AND deleted_at IS NULL
             AND status NOT IN ('cancel_requested', 'cancelled', 'failed', 'succeeded')''',
        (
            status, _future(delay_seconds), now, stage,
            error, masked_error,
            progress, None if progress is None else int(progress), task_id,
        ),
    )
    get_db().commit()
    return cursor.rowcount > 0


def set_task_stage(task_id, stage):
    """VIDEO-SIGNAL-20261115: mark an in-flight stage while the task stays 'processing'.

    Committed immediately so status queries see it while the worker downloads.
    Never changes status, attempts, lease or billing fields.
    """
    if stage is not None and stage not in TASK_STAGES:
        raise ValueError(f'unknown task stage: {stage}')
    cursor = get_db().execute(
        '''UPDATE tasks SET stage = ?, updated_at = ?
           WHERE id = ? AND deleted_at IS NULL AND status = 'processing' ''',
        (stage, utcnow(), task_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def get_task(task_id):
    row = get_db().execute('SELECT * FROM tasks WHERE id = ?', (task_id,)).fetchone()
    if not row:
        return None
    task = _row_to_dict(row)
    _attach_favorite_groups([task])
    return task


def get_tasks_by_ids(task_ids):
    normalized_ids = list(dict.fromkeys(int(task_id) for task_id in task_ids))
    if not normalized_ids:
        return []
    tasks = []
    for start in range(0, len(normalized_ids), 900):
        chunk = normalized_ids[start:start + 900]
        placeholders = ','.join('?' for _ in chunk)
        rows = get_db().execute(
            f'SELECT * FROM tasks WHERE id IN ({placeholders})',
            chunk,
        ).fetchall()
        tasks.extend(_row_to_dict(row) for row in rows)
    task_map = {task['id']: task for task in tasks}
    return [task_map[task_id] for task_id in normalized_ids if task_id in task_map]


def _preview_result_sql(column='result'):
    fields = ('local_images', 'local_thumbnails', 'local_video', 'local_audio',
              'local_last_frame', 'local_thumbnail', 'base_image')
    expressions = ', '.join(f"'{field}', json_extract({column}, '$.{field}')" for field in fields)
    expressions += (f", 'layer_count', CASE WHEN json_type({column}, '$.layers') = 'array' "
                    f"THEN json_array_length({column}, '$.layers') ELSE NULL END")
    # Always a JSON boolean so clients can gate retry without loading full task detail.
    expressions += (f", 'result_unknown', CASE WHEN json_extract({column}, '$.result_unknown') "
                    "THEN json('true') ELSE json('false') END")
    return f'CASE WHEN json_valid({column}) THEN json_object({expressions}) ELSE NULL END AS result'


def get_task_statuses(task_ids):
    """Fetch polling fields for multiple tasks without params or favorite joins."""
    task_ids = list(dict.fromkeys(int(task_id) for task_id in task_ids))
    if not task_ids:
        return []
    placeholders = ','.join('?' for _ in task_ids)
    rows = get_db().execute(
        f'''SELECT id, type, status, {_preview_result_sql()}, error, progress, stage, provider,
                   external_task_id, updated_at, deleted_at
            FROM tasks WHERE id IN ({placeholders})''',
        task_ids,
    ).fetchall()
    statuses = [_row_to_dict(row) for row in rows]
    order = {task_id: index for index, task_id in enumerate(task_ids)}
    statuses.sort(key=lambda task: order.get(int(task['id']), len(order)))
    return statuses


SEARCH_MAX_CHARS = 100
SEARCH_MAX_TERMS = 8
# Searchable model text: stored params.model plus the family name the UI shows. Ark image
# and layer tasks store an endpoint id as model, so "seedream" would otherwise never match.
_SEARCH_MODEL_SQL = (
    "CASE WHEN json_valid(t.params) THEN "
    "COALESCE(json_extract(t.params, '$.model'), '') || "
    "CASE WHEN json_extract(t.params, '$.seedream55') THEN ' seedream 5.5' "
    "WHEN t.type IN ('image', 'layer') THEN ' seedream' ELSE '' END "
    "ELSE '' END"
)
_SEARCH_HAYSTACK_SQL = (
    "LOWER(COALESCE(t.prompt, '') || ' ' || COALESCE(t.provider, '') || ' ' || "
    f"{_SEARCH_MODEL_SQL})"
)


def _search_terms(value):
    """Whitespace-separated substring terms; bounded so a scan stays cheap."""
    text = str(value or '').strip().lower()[:SEARCH_MAX_CHARS]
    return list(dict.fromkeys(text.split()))[:SEARCH_MAX_TERMS]


def _task_filters(task_type=None, status=None, favorite=None, active=False, search=None,
                  deleted=False, favorite_group=None, ungrouped=False, provider=None,
                  model=None, created_after=None):
    clauses = []
    params = []
    if deleted is True:
        clauses.append('t.deleted_at IS NOT NULL')
    elif deleted is False:
        clauses.append('t.deleted_at IS NULL')
    if task_type == 'all':
        task_type = None
    if task_type:
        clauses.append('t.type = ?')
        params.append(task_type)
    if status:
        clauses.append('t.status = ?')
        params.append(status)
    if provider:
        clauses.append("LOWER(COALESCE(t.provider, '')) = LOWER(?)")
        params.append(provider)
    if model:
        clauses.append("json_valid(t.params) AND COALESCE(json_extract(t.params, '$.model'), '') = ?")
        params.append(model)
    if created_after:
        clauses.append('t.created_at >= ?')
        params.append(created_after)
    if favorite is not None:
        clauses.append('t.favorite = ?')
        params.append(1 if favorite else 0)
    if active:
        placeholders = ','.join('?' for _ in ACTIVE_TASK_STATUSES)
        clauses.append(f't.status IN ({placeholders})')
        params.extend(ACTIVE_TASK_STATUSES)
    if favorite_group is not None:
        clauses.append('''EXISTS (
            SELECT 1 FROM task_favorite_groups tfg
            WHERE tfg.task_id = t.id AND tfg.group_id = ?
        )''')
        params.append(int(favorite_group))
    if ungrouped:
        clauses.append('t.favorite = 1')
        clauses.append('NOT EXISTS (SELECT 1 FROM task_favorite_groups tfg WHERE tfg.task_id = t.id)')
    terms = _search_terms(search) if search else []
    if terms:
        # Substring match (Chinese has no word breaks, so FTS prefix tokens missed
        # "红色" inside "红色圆形图标"). Every term must occur in prompt, provider or model.
        # instr() avoids LIKE wildcard escaping; the scan is limited by the other filters
        # and by SEARCH_MAX_CHARS / SEARCH_MAX_TERMS (see doc/performance.md).
        term_clauses = ' AND '.join(f'instr({_SEARCH_HAYSTACK_SQL}, ?) > 0' for _ in terms)
        alternatives = [f'({term_clauses})']
        params.extend(terms)
        whole = ' '.join(terms)
        alternatives.append('''t.id IN (
            SELECT search_tfg.task_id
            FROM task_favorite_groups search_tfg
            JOIN favorite_groups search_fg ON search_fg.id = search_tfg.group_id
            WHERE instr(LOWER(search_fg.name), ?) > 0
        )''')
        params.append(whole)
        if whole.isdigit():
            alternatives.append('t.id = ?')
            params.append(int(whole))
        clauses.append(f'({" OR ".join(alternatives)})')
    return clauses, params


def _task_order(sort):
    return TASK_SORTS.get(sort, TASK_SORTS['newest'])


def _attach_favorite_groups(tasks):
    if not tasks:
        return tasks
    task_map = {int(task['id']): task for task in tasks}
    for task in tasks:
        task['favorite_groups'] = []
    placeholders = ','.join('?' for _ in task_map)
    rows = get_db().execute(
        f'''SELECT tfg.task_id, fg.id, fg.name, fg.color, fg.position
            FROM task_favorite_groups tfg
            JOIN favorite_groups fg ON fg.id = tfg.group_id
            WHERE tfg.task_id IN ({placeholders})
            ORDER BY fg.position ASC, fg.name COLLATE NOCASE ASC, fg.id ASC''',
        list(task_map),
    ).fetchall()
    for row in rows:
        task = task_map.get(int(row['task_id']))
        if task is not None:
            task['favorite_groups'].append({
                'id': row['id'], 'name': row['name'], 'color': row['color'],
                'position': row['position'],
            })
    return tasks


def list_tasks(task_type=None, status=None, limit=50, offset=0, summary=False,
               favorite=None, active=False, search=None, deleted=False,
               favorite_group=None, ungrouped=False, sort='newest', provider=None,
               model=None, created_after=None):
    if summary:
        result_summary = _preview_result_sql('t.result')
        display_params = ('model', 'aspect_ratio', 'resolution', 'size', 'output_format',
                          'custom_width', 'custom_height', 'duration')
        param_fields = ', '.join(f"'{field}', json_extract(t.params, '$.{field}')" for field in display_params)
        params_summary = f'CASE WHEN json_valid(t.params) THEN json_object({param_fields}) ELSE NULL END AS params'
        columns = (
            't.id, t.type, t.status, substr(t.prompt, 1, 200) AS prompt, '
            'length(t.prompt) > 200 AS prompt_truncated, '
            f'{params_summary}, t.provider, '
            f'{result_summary}, error, output_dir, created_at, completed_at, '
            't.updated_at, t.progress, t.stage, t.attempt_count, t.favorite, t.deleted_at, t.retry_of'
        )
    else:
        columns = 't.*'
    clauses, filter_params = _task_filters(
        task_type, status, favorite, active, search, deleted, favorite_group, ungrouped,
        provider, model, created_after,
    )
    where = f' WHERE {" AND ".join(clauses)}' if clauses else ''
    query = f'SELECT {columns} FROM tasks t{where} ORDER BY {_task_order(sort)}'
    query_params = list(filter_params)
    if limit is not None:
        query += ' LIMIT ? OFFSET ?'
        query_params.extend([int(limit), int(offset)])
    rows = get_db().execute(query, query_params).fetchall()
    tasks = [_row_to_dict(row) for row in rows]
    _attach_favorite_groups(tasks)
    count = get_db().execute(
        f'SELECT COUNT(*) FROM tasks t{where}', filter_params,
    ).fetchone()[0]
    return tasks, count


def list_task_ids(task_type=None, favorite=None, active=False, search=None,
                  deleted=False, favorite_group=None, ungrouped=False, sort='newest',
                  status=None, provider=None, model=None, created_after=None):
    clauses, params = _task_filters(
        task_type, status, favorite, active, search, deleted, favorite_group, ungrouped,
        provider, model, created_after,
    )
    where = f' WHERE {" AND ".join(clauses)}' if clauses else ''
    query = f'SELECT t.id FROM tasks t{where} ORDER BY {_task_order(sort)}'
    return [row['id'] for row in get_db().execute(query, params).fetchall()]


def get_task_navigation(task_id=None, task_type=None, favorite=None, active=False,
                        search=None, deleted=False, favorite_group=None,
                        ungrouped=False, sort='newest', status=None, provider=None,
                        model=None, created_after=None):
    clauses, params = _task_filters(
        task_type, status, favorite, active, search, deleted, favorite_group, ungrouped,
        provider, model, created_after,
    )
    where = f' WHERE {" AND ".join(clauses)}' if clauses else ''
    order = _task_order(sort)
    query = f'''
        WITH ranked AS (
            SELECT
                t.id,
                ROW_NUMBER() OVER (ORDER BY {order}) AS position,
                COUNT(*) OVER () AS total,
                LAG(t.id) OVER (ORDER BY {order}) AS previous_id,
                LEAD(t.id) OVER (ORDER BY {order}) AS next_id,
                FIRST_VALUE(t.id) OVER (ORDER BY {order}) AS first_id,
                LAST_VALUE(t.id) OVER (
                    ORDER BY {order}
                    ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
                ) AS last_id
            FROM tasks t{where}
        )
        SELECT * FROM ranked
    '''
    query_params = list(params)
    if task_id is not None:
        query += ' WHERE id = ?'
        query_params.append(int(task_id))
    query += ' LIMIT 1'
    row = get_db().execute(query, query_params).fetchone()
    if not row:
        return {
            'position': 0,
            'total': 0,
            'previous_id': None,
            'next_id': None,
            'first_id': None,
            'last_id': None,
        }
    return {key: row[key] for key in row.keys() if key != 'id'}


def get_task_filter_options(task_type=None, deleted=False):
    clauses, params = _task_filters(task_type=task_type, deleted=deleted)
    where = f' WHERE {" AND ".join(clauses)}' if clauses else ''
    connector = ' AND ' if where else ' WHERE '
    db = get_db()
    providers = [
        row['provider'] for row in db.execute(
            f'''SELECT DISTINCT t.provider AS provider FROM tasks t{where}{connector}
                COALESCE(t.provider, '') != ''
                ORDER BY t.provider COLLATE NOCASE''',
            params,
        ).fetchall()
    ]
    models = [
        row['model'] for row in db.execute(
            f'''SELECT DISTINCT json_extract(t.params, '$.model') AS model FROM tasks t{where}{connector}
                json_valid(t.params)
                AND COALESCE(json_extract(t.params, '$.model'), '') != ''
                ORDER BY model COLLATE NOCASE''',
            params,
        ).fetchall()
    ]
    return {'providers': providers, 'models': models}


def claim_next_task(worker_id, lease_seconds=900, task_types=None):
    """Atomically lease one due image execution or video polling task."""
    db = get_db()
    now = utcnow()
    type_params = tuple(task_types) if task_types is not None else ()
    if task_types is not None and not type_params:
        return None
    type_filter = f' AND type IN ({",".join("?" for _ in type_params)})' if type_params else ''
    try:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute(
            f'''
            SELECT * FROM tasks
            WHERE completed_at IS NULL AND deleted_at IS NULL
              AND (next_run_at IS NULL OR next_run_at <= ?)
              AND (lease_until IS NULL OR lease_until < ?)
              {type_filter}
              AND (
                    (type IN ('image', 'layer') AND status = 'pending')
                 OR (type = 'image' AND provider = 'cupsy' AND status = 'processing')
                 OR (type = 'video' AND status IN ('pending', 'processing')
                     AND (external_task_id IS NOT NULL OR provider = 'cupsy'))
                 OR (type = 'audio' AND status IN ('pending', 'processing')
                     AND provider = 'cupsy')
              )
            ORDER BY CASE WHEN type IN ('image', 'layer') THEN 1 ELSE 0 END, id ASC
            LIMIT 1
            ''',
            (now, now, *type_params),
        ).fetchone()
        if row is None:
            db.commit()
            return None
        lease_until = _future(lease_seconds)
        cur = db.execute(
            '''UPDATE tasks
               SET status = 'processing', lease_owner = ?, lease_until = ?,
                   attempt_count = attempt_count + 1, updated_at = ?
               WHERE id = ? AND (lease_until IS NULL OR lease_until < ?)''',
            (worker_id, lease_until, now, row['id'], now),
        )
        if cur.rowcount != 1:
            db.rollback()
            return None
        db.commit()
        return get_task(row['id'])
    except Exception:
        db.rollback()
        raise


def release_worker_leases(worker_id):
    db = get_db()
    db.execute(
        '''UPDATE tasks
           SET status = CASE WHEN status = 'cancel_requested' THEN 'cancelled' ELSE status END,
               completed_at = CASE WHEN status = 'cancel_requested' THEN ? ELSE completed_at END,
               next_run_at = CASE WHEN status = 'cancel_requested' THEN NULL ELSE next_run_at END,
               lease_owner = NULL, lease_until = NULL, stage = NULL, updated_at = ?
           WHERE lease_owner = ?''',
        (utcnow(), utcnow(), worker_id),
    )
    db.execute(
        '''UPDATE provider_assets
           SET lease_owner = NULL, lease_until = NULL, updated_at = ?
           WHERE lease_owner = ?''',
        (utcnow(), worker_id),
    )
    db.commit()


def delete_task(task_id):
    db = get_db()
    db.execute('DELETE FROM tasks WHERE id = ?', (task_id,))
    db.commit()


TRASH_PURGE_BATCH = 50


def list_trashed_task_ids(task_type=None, after_id=0, limit=None):
    """Keyset page of trashed task ids of one type or all types (EMPTY-TRASH-20261118 / P2-GLOBAL-TASK-CENTER)."""
    if task_type is None or task_type == 'all':
        rows = get_db().execute(
            'SELECT id FROM tasks WHERE deleted_at IS NOT NULL AND id > ? ORDER BY id LIMIT ?',
            (after_id, limit or TRASH_PURGE_BATCH),
        ).fetchall()
    else:
        rows = get_db().execute(
            'SELECT id FROM tasks WHERE type = ? AND deleted_at IS NOT NULL AND id > ? ORDER BY id LIMIT ?',
            (task_type, after_id, limit or TRASH_PURGE_BATCH),
        ).fetchall()
    return [row['id'] for row in rows]


def purge_trashed_tasks(task_ids, task_type):
    """Delete eligible trashed task rows in one short write transaction.

    Eligibility is re-checked under BEGIN IMMEDIATE so a concurrent restore, cancel or
    worker lease cannot race the delete: rows must still be trashed, of ``task_type``,
    not ``cancel_requested`` and hold no lease. Returns ``(purged, skipped)`` where
    ``purged`` is a list of ``(task, assets)`` snapshots taken before the delete (task
    files are removed by the caller after commit, outside the lock) and ``skipped`` maps
    task id to reason.
    """
    db = get_db()
    purged = []
    skipped = {}
    try:
        db.execute('BEGIN IMMEDIATE')
        for task_id in task_ids:
            row = db.execute('SELECT * FROM tasks WHERE id = ?', (task_id,)).fetchone()
            if not row or row['type'] != task_type:
                continue  # gone meanwhile (deleted elsewhere); nothing to report
            if row['deleted_at'] is None:
                skipped[task_id] = 'not_in_trash'
                continue
            if row['status'] == 'cancel_requested':
                skipped[task_id] = 'cancel_requested'
                continue
            if row['lease_owner']:
                skipped[task_id] = 'leased'
                continue
            assets = [dict(asset) for asset in db.execute(
                'SELECT * FROM task_assets WHERE task_id = ?', (task_id,),
            ).fetchall()]
            db.execute('DELETE FROM tasks WHERE id = ?', (task_id,))
            purged.append((_row_to_dict(row), assets))
        db.commit()
    except Exception:
        db.rollback()
        raise
    return purged, skipped


def delete_all_tasks():
    db = get_db()
    count = db.execute('SELECT COUNT(*) FROM tasks').fetchone()[0]
    db.execute('DELETE FROM tasks')
    db.commit()
    return count


def set_task_favorite(task_id, favorite):
    db = get_db()
    try:
        db.execute('BEGIN IMMEDIATE')
        cursor = db.execute(
            'UPDATE tasks SET favorite = ?, updated_at = ? WHERE id = ?',
            (1 if favorite else 0, utcnow(), task_id),
        )
        if not favorite:
            db.execute('DELETE FROM task_favorite_groups WHERE task_id = ?', (task_id,))
        db.commit()
        return cursor.rowcount > 0
    except Exception:
        db.rollback()
        raise


def request_task_cancel_detail(task_id):
    """Request cancellation without allowing a worker to overwrite the terminal state.

    Returns None when the task does not exist, else a dict describing the transition:
    ``{'status', 'previous_status', 'changed', 'already_terminal'}``.
    """
    db = get_db()
    now = utcnow()
    try:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute('SELECT type, provider, status, lease_owner FROM tasks WHERE id = ?', (task_id,)).fetchone()
        if not row:
            db.rollback()
            return None
        prev_status = row['status']
        if prev_status in TERMINAL_TASK_STATUSES:
            db.commit()
            return {
                'status': prev_status,
                'previous_status': prev_status,
                'changed': False,
                'already_terminal': True,
            }
        if prev_status == 'cancel_requested':
            db.execute('UPDATE tasks SET stage = NULL WHERE id = ? AND stage IS NOT NULL', (task_id,))
            db.commit()
            return {
                'status': 'cancel_requested',
                'previous_status': 'cancel_requested',
                'changed': False,
                'already_terminal': False,
            }
        waiting_for_executor = bool(row['lease_owner']) or (
            row['type'] == 'image' and row['provider'] != 'cupsy' and prev_status == 'processing'
        )
        next_status = 'cancel_requested' if waiting_for_executor else 'cancelled'
        db.execute(
            '''UPDATE tasks SET status = ?, completed_at = ?, updated_at = ?,
                   next_run_at = NULL, stage = NULL,
                   lease_owner = CASE WHEN ? THEN lease_owner ELSE NULL END,
                   lease_until = CASE WHEN ? THEN lease_until ELSE NULL END
               WHERE id = ?''',
            (
                next_status, None if waiting_for_executor else now, now,
                1 if row['lease_owner'] else 0, 1 if row['lease_owner'] else 0, task_id,
            ),
        )
        db.commit()
        return {
            'status': next_status,
            'previous_status': prev_status,
            'changed': True,
            'already_terminal': False,
        }
    except Exception:
        db.rollback()
        raise


def request_task_cancel(task_id):
    """Request cancellation without allowing a worker to overwrite the terminal state."""
    detail = request_task_cancel_detail(task_id)
    return None if detail is None else detail['status']


def cancellation_requested(task_id):
    row = get_db().execute('SELECT status FROM tasks WHERE id = ?', (task_id,)).fetchone()
    return bool(row and row['status'] in ('cancel_requested', 'cancelled'))


def finalize_task_cancel(task_id):
    now = utcnow()
    cursor = get_db().execute(
        '''UPDATE tasks SET status = 'cancelled', completed_at = ?, updated_at = ?,
               next_run_at = NULL, lease_owner = NULL, lease_until = NULL, stage = NULL
           WHERE id = ? AND status = 'cancel_requested' ''',
        (now, now, task_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def is_ark_video(task):
    return task.get('type') == 'video' and (task.get('provider') or 'ark') == 'ark'


def activate_video_task(task_id, external_task_id):
    now = utcnow()
    cursor = get_db().execute(
        '''UPDATE tasks SET status = 'processing', external_task_id = ?, progress = 0,
               next_run_at = ?, updated_at = ?, stage = NULL
           WHERE id = ? AND deleted_at IS NULL
             AND status NOT IN ('cancel_requested', 'cancelled')''',
        (external_task_id, now, now, task_id),
    )
    get_db().commit()
    return cursor.rowcount > 0


def move_tasks_to_trash(task_ids, task_type=None):
    effective_type = None if task_type in (None, 'all') else task_type
    db = get_db()
    now = utcnow()
    moved = []
    try:
        db.execute('BEGIN IMMEDIATE')
        for task_id in task_ids:
            row = db.execute(
                'SELECT type, provider, status, lease_owner, deleted_at FROM tasks WHERE id = ?',
                (task_id,),
            ).fetchone()
            if not row or row['deleted_at'] is not None:
                continue
            if effective_type and row['type'] != effective_type:
                continue
            status = row['status']
            completed_at = None
            if status not in TERMINAL_TASK_STATUSES:
                waiting_for_executor = bool(row['lease_owner']) or (
                    row['type'] == 'image' and row['provider'] != 'cupsy' and status == 'processing'
                )
                status = 'cancel_requested' if waiting_for_executor else 'cancelled'
                if status == 'cancelled':
                    completed_at = now
            db.execute(
                '''UPDATE tasks SET deleted_at = ?, status = ?,
                       completed_at = COALESCE(?, completed_at), updated_at = ?, next_run_at = NULL,
                       stage = NULL,
                       lease_owner = CASE WHEN ? = 'cancel_requested' THEN lease_owner ELSE NULL END,
                       lease_until = CASE WHEN ? = 'cancel_requested' THEN lease_until ELSE NULL END
                   WHERE id = ?''',
                (now, status, completed_at, now, status, status, task_id),
            )
            moved.append(task_id)
        db.commit()
        return moved
    except Exception:
        db.rollback()
        raise


def restore_tasks(task_ids, task_type=None):
    effective_type = None if task_type in (None, 'all') else task_type
    db = get_db()
    now = utcnow()
    restored = []
    try:
        db.execute('BEGIN IMMEDIATE')
        for task_id in task_ids:
            from canvas_cleanup import task_restore_blocked
            if task_restore_blocked(task_id):
                continue
            row = db.execute(
                'SELECT type, status, lease_owner, deleted_at, params FROM tasks WHERE id = ?',
                (task_id,),
            ).fetchone()
            if not row or (effective_type and row['type'] != effective_type) or json.loads(row['params'] or '{}').get('canvas_outputs_purged') or row['deleted_at'] is None or row['status'] == 'cancel_requested' or row['lease_owner']:
                continue
            db.execute(
                'UPDATE tasks SET deleted_at = NULL, updated_at = ? WHERE id = ?',
                (now, task_id),
            )
            restored.append(task_id)
        db.commit()
        return restored
    except Exception:
        db.rollback()
        raise


def create_favorite_group(name, color='green'):
    now = utcnow()
    db = get_db()
    position = db.execute('SELECT COALESCE(MAX(position), -1) + 1 FROM favorite_groups').fetchone()[0]
    cursor = db.execute(
        '''INSERT INTO favorite_groups (name, color, position, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)''',
        (name, color, position, now, now),
    )
    db.commit()
    return get_favorite_group(cursor.lastrowid)


def get_favorite_group(group_id):
    row = get_db().execute('SELECT * FROM favorite_groups WHERE id = ?', (group_id,)).fetchone()
    return dict(row) if row else None


def list_favorite_groups(task_type=None):
    effective_type = None if task_type in (None, 'all') else task_type
    type_clause = 'AND t.type = ?' if effective_type else ''
    params = [effective_type] if effective_type else []
    rows = get_db().execute(
        f'''SELECT fg.*, COUNT(DISTINCT t.id) AS task_count
            FROM favorite_groups fg
            LEFT JOIN task_favorite_groups tfg ON tfg.group_id = fg.id
            LEFT JOIN tasks t ON t.id = tfg.task_id AND t.favorite = 1
                AND t.deleted_at IS NULL {type_clause}
            GROUP BY fg.id
            ORDER BY fg.position ASC, fg.name COLLATE NOCASE ASC, fg.id ASC''',
        params,
    ).fetchall()
    return [dict(row) for row in rows]


def update_favorite_group(group_id, name=None, color=None):
    updates = []
    params = []
    if name is not None:
        updates.append('name = ?')
        params.append(name)
    if color is not None:
        updates.append('color = ?')
        params.append(color)
    if not updates:
        return get_favorite_group(group_id)
    updates.append('updated_at = ?')
    params.extend([utcnow(), group_id])
    cursor = get_db().execute(
        f'UPDATE favorite_groups SET {", ".join(updates)} WHERE id = ?', params,
    )
    get_db().commit()
    return get_favorite_group(group_id) if cursor.rowcount else None


def delete_favorite_group(group_id):
    cursor = get_db().execute('DELETE FROM favorite_groups WHERE id = ?', (group_id,))
    get_db().commit()
    return cursor.rowcount > 0


def replace_task_favorite_groups(task_id, group_ids):
    group_ids = list(dict.fromkeys(int(group_id) for group_id in group_ids))
    db = get_db()
    now = utcnow()
    try:
        db.execute('BEGIN IMMEDIATE')
        task = db.execute('SELECT id FROM tasks WHERE id = ?', (task_id,)).fetchone()
        if not task:
            db.rollback()
            return False
        if group_ids:
            placeholders = ','.join('?' for _ in group_ids)
            count = db.execute(
                f'SELECT COUNT(*) FROM favorite_groups WHERE id IN ({placeholders})', group_ids,
            ).fetchone()[0]
            if count != len(group_ids):
                raise ValueError('收藏分组不存在')
        db.execute('DELETE FROM task_favorite_groups WHERE task_id = ?', (task_id,))
        for group_id in group_ids:
            db.execute(
                '''INSERT INTO task_favorite_groups (task_id, group_id, created_at)
                   VALUES (?, ?, ?)''',
                (task_id, group_id, now),
            )
        db.execute(
            'UPDATE tasks SET favorite = 1, updated_at = ? WHERE id = ?',
            (now, task_id),
        )
        db.commit()
        return True
    except Exception:
        db.rollback()
        raise


def update_tasks_favorite_groups(task_ids, group_ids, mode='add'):
    task_ids = list(dict.fromkeys(int(task_id) for task_id in task_ids))
    group_ids = list(dict.fromkeys(int(group_id) for group_id in group_ids))
    if not task_ids:
        return []
    db = get_db()
    now = utcnow()
    try:
        db.execute('BEGIN IMMEDIATE')
        if group_ids:
            group_placeholders = ','.join('?' for _ in group_ids)
            count = db.execute(
                f'SELECT COUNT(*) FROM favorite_groups WHERE id IN ({group_placeholders})',
                group_ids,
            ).fetchone()[0]
            if count != len(group_ids):
                raise ValueError('收藏分组不存在')
        task_placeholders = ','.join('?' for _ in task_ids)
        existing = [
            row['id'] for row in db.execute(
                f'SELECT id FROM tasks WHERE id IN ({task_placeholders})', task_ids,
            ).fetchall()
        ]
        for task_id in existing:
            if mode == 'replace':
                db.execute('DELETE FROM task_favorite_groups WHERE task_id = ?', (task_id,))
            if mode in ('add', 'replace'):
                for group_id in group_ids:
                    db.execute(
                        '''INSERT OR IGNORE INTO task_favorite_groups (task_id, group_id, created_at)
                           VALUES (?, ?, ?)''',
                        (task_id, group_id, now),
                    )
            elif mode == 'remove':
                for group_id in group_ids:
                    db.execute(
                        'DELETE FROM task_favorite_groups WHERE task_id = ? AND group_id = ?',
                        (task_id, group_id),
                    )
            db.execute(
                'UPDATE tasks SET favorite = 1, updated_at = ? WHERE id = ?',
                (now, task_id),
            )
        db.commit()
        return existing
    except Exception:
        db.rollback()
        raise


def get_workspace_state(key):
    row = get_db().execute(
        'SELECT key, value, revision, updated_at FROM workspace_state WHERE key = ?',
        (key,),
    ).fetchone()
    if not row:
        return None
    data = dict(row)
    try:
        data['value'] = json.loads(data['value'])
    except (json.JSONDecodeError, TypeError):
        data['value'] = None
    return data


def set_workspace_state(key, value):
    now = utcnow()
    encoded = json.dumps(value, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    get_db().execute(
        '''INSERT INTO workspace_state (key, value, revision, updated_at)
           VALUES (?, ?, 1, ?)
           ON CONFLICT(key) DO UPDATE SET
             value = excluded.value,
             revision = workspace_state.revision + 1,
             updated_at = excluded.updated_at
           WHERE workspace_state.value <> excluded.value''',
        (key, encoded, now),
    )
    get_db().commit()
    return get_workspace_state(key)


def delete_workspace_state(key):
    cursor = get_db().execute('DELETE FROM workspace_state WHERE key = ?', (key,))
    get_db().commit()
    return cursor.rowcount > 0


def register_asset(task_id, kind, path, mime_type=None, expires_at=None):
    path = os.path.abspath(path)
    size_bytes = os.path.getsize(path) if os.path.isfile(path) else 0
    db = get_db()
    db.execute(
        '''INSERT INTO task_assets (task_id, kind, path, mime_type, size_bytes, created_at, expires_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(path) DO UPDATE SET
             task_id = excluded.task_id, kind = excluded.kind,
             mime_type = excluded.mime_type, size_bytes = excluded.size_bytes,
             expires_at = excluded.expires_at''',
        (task_id, kind, path, mime_type, size_bytes, utcnow(), expires_at),
    )
    db.commit()


def link_asset(path, task_id, expires_at=None):
    db = get_db()
    db.execute(
        'UPDATE task_assets SET task_id = ?, expires_at = ? WHERE path = ?',
        (task_id, expires_at, os.path.abspath(path)),
    )
    db.commit()


def list_assets(task_id=None, expired_before=None):
    query = 'SELECT * FROM task_assets WHERE 1=1'
    params = []
    if task_id is not None:
        query += ' AND task_id = ?'
        params.append(task_id)
    if expired_before is not None:
        # LIBRARY-GLOBAL S3: expiry never removes an output registered in the media library.
        query += " AND expires_at IS NOT NULL AND expires_at <= ? AND COALESCE(media_id, '') = ''"
        params.append(expired_before)
    return [dict(row) for row in get_db().execute(query, params).fetchall()]


def list_assets_for_tasks(task_ids, kinds=None):
    """Load assets for many tasks without issuing one query per task."""
    normalized_ids = list(dict.fromkeys(int(task_id) for task_id in task_ids))
    if not normalized_ids:
        return []
    normalized_kinds = list(dict.fromkeys(kinds or []))
    rows = []
    # Keep below SQLite's default variable limit, including kind parameters.
    chunk_size = max(1, 900 - len(normalized_kinds))
    for start in range(0, len(normalized_ids), chunk_size):
        chunk = normalized_ids[start:start + chunk_size]
        placeholders = ','.join('?' for _ in chunk)
        query = f'''SELECT a.*, t.type AS task_type
                    FROM task_assets a
                    JOIN tasks t ON t.id = a.task_id
                    WHERE a.task_id IN ({placeholders})'''
        params = list(chunk)
        if normalized_kinds:
            kind_placeholders = ','.join('?' for _ in normalized_kinds)
            query += f' AND a.kind IN ({kind_placeholders})'
            params.extend(normalized_kinds)
        query += ' ORDER BY a.task_id, a.id'
        rows.extend(dict(row) for row in get_db().execute(query, params).fetchall())
    return rows


def delete_asset(path):
    db = get_db()
    db.execute('DELETE FROM task_assets WHERE path = ?', (os.path.abspath(path),))
    db.commit()


def delete_assets(paths):
    normalized = list(dict.fromkeys(os.path.abspath(path) for path in paths))
    if not normalized:
        return 0
    db = get_db()
    before = db.total_changes
    db.executemany('DELETE FROM task_assets WHERE path = ?', ((path,) for path in normalized))
    db.commit()
    return db.total_changes - before


def create_provider_asset(provider, kind, sha256, original_name, mime_type, size_bytes, local_path):
    """Create or revive a content-addressed provider Asset record."""
    now = utcnow()
    db = get_db()
    db.execute(
        '''INSERT INTO provider_assets
           (provider, kind, sha256, original_name, mime_type, size_bytes, local_path,
            status, created_at, updated_at, next_run_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
           ON CONFLICT(provider, kind, sha256) DO UPDATE SET
             original_name = excluded.original_name,
             mime_type = excluded.mime_type,
             size_bytes = excluded.size_bytes,
             local_path = excluded.local_path,
             status = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN 'pending'
               ELSE provider_assets.status
             END,
             external_asset_id = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN NULL
               ELSE provider_assets.external_asset_id
             END,
             asset_uri = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN NULL
               ELSE provider_assets.asset_uri
             END,
             create_source_url = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN NULL
               ELSE provider_assets.create_source_url
             END,
             attempt_count = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN 0
               ELSE provider_assets.attempt_count
             END,
             lease_owner = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN NULL
               ELSE provider_assets.lease_owner
             END,
             lease_until = CASE
               WHEN provider_assets.deleted_at IS NOT NULL THEN NULL
               ELSE provider_assets.lease_until
             END,
             error = CASE WHEN provider_assets.deleted_at IS NOT NULL THEN NULL ELSE provider_assets.error END,
             deleted_at = NULL,
             next_run_at = CASE WHEN provider_assets.deleted_at IS NOT NULL THEN excluded.next_run_at ELSE provider_assets.next_run_at END,
             updated_at = excluded.updated_at''',
        (provider, kind, sha256, original_name, mime_type, int(size_bytes or 0),
         os.path.abspath(local_path), now, now, now),
    )
    db.commit()
    row = db.execute(
        'SELECT * FROM provider_assets WHERE provider = ? AND kind = ? AND sha256 = ?',
        (provider, kind, sha256),
    ).fetchone()
    return dict(row)


def get_provider_asset(asset_id):
    row = get_db().execute('SELECT * FROM provider_assets WHERE id = ?', (int(asset_id),)).fetchone()
    return dict(row) if row else None


_CUPSY_SCOPE = "(provider = 'cupsy' OR provider LIKE 'cupsy:profile:%')"


def list_cupsy_assets(ids=None):
    """所有接口配置名下未删除的 Cupsy 素材，新记录在前。"""
    query, params = f'SELECT * FROM provider_assets WHERE {_CUPSY_SCOPE} AND deleted_at IS NULL', []
    if ids is not None:
        query += f' AND id IN ({",".join("?" for _ in ids)})'
        params.extend(ids)
    return [dict(row) for row in get_db().execute(query + ' ORDER BY id DESC', params).fetchall()]


def get_cupsy_asset_by_external_id(external_id):
    row = get_db().execute(
        f'SELECT * FROM provider_assets WHERE {_CUPSY_SCOPE} AND deleted_at IS NULL AND external_asset_id = ? ORDER BY id DESC',
        (external_id,),
    ).fetchone()
    return dict(row) if row else None


def restore_cupsy_asset(asset_id, *, asset_uri, local_path=None, size_bytes=None):
    """远端已确认可用：把失败或缺文件的记录恢复为可用，不排队。正在处理的记录不改动。"""
    db = get_db()
    db.execute(
        '''UPDATE provider_assets SET status = 'active', error = NULL, next_run_at = NULL, attempt_count = 0,
             lease_owner = NULL, lease_until = NULL, asset_uri = ?, local_path = COALESCE(?, local_path),
             size_bytes = COALESCE(?, size_bytes), updated_at = ?
           WHERE id = ? AND deleted_at IS NULL AND status IN ('active', 'failed')''',
        (asset_uri, local_path and os.path.abspath(local_path), size_bytes, utcnow(), int(asset_id)),
    )
    db.commit()
    return get_provider_asset(asset_id)


def cupsy_records_sharing_remote(asset):
    """指向同一远端素材的全部未删除记录，包括自身。"""
    if not asset.get('external_asset_id'):
        return [asset]
    return [dict(row) for row in get_db().execute(
        f'SELECT * FROM provider_assets WHERE {_CUPSY_SCOPE} AND deleted_at IS NULL AND external_asset_id = ?',
        (asset['external_asset_id'],),
    ).fetchall()] or [asset]


def provider_asset_path_in_use(path):
    return get_db().execute(
        'SELECT 1 FROM provider_assets WHERE deleted_at IS NULL AND local_path = ? LIMIT 1', (path,),
    ).fetchone() is not None


def register_remote_cupsy_asset(provider, kind, sha256, external_id, asset_uri, name, mime_type, size_bytes, local_path):
    """登记一个已在 Cupsy 上的素材。

    一条语句写成 active 且不排队，Worker 不会领取并重新上传。同内容的有效记录保持不变，只恢复已删除或失败的记录。
    """
    now, db = utcnow(), get_db()
    db.execute(
        '''INSERT INTO provider_assets
           (provider, kind, sha256, external_asset_id, asset_uri, original_name, mime_type, size_bytes, local_path,
            status, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
           ON CONFLICT(provider, kind, sha256) DO UPDATE SET
             external_asset_id = excluded.external_asset_id, asset_uri = excluded.asset_uri,
             original_name = excluded.original_name, mime_type = excluded.mime_type, size_bytes = excluded.size_bytes,
             local_path = excluded.local_path, status = 'active', error = NULL, deleted_at = NULL, next_run_at = NULL,
             attempt_count = 0, lease_owner = NULL, lease_until = NULL, create_source_url = NULL,
             updated_at = excluded.updated_at
           WHERE provider_assets.deleted_at IS NOT NULL OR provider_assets.status = 'failed' ''',
        (provider, kind, sha256, external_id, asset_uri, name, mime_type, int(size_bytes or 0),
         os.path.abspath(local_path), now, now),
    )
    db.commit()
    return dict(db.execute(
        'SELECT * FROM provider_assets WHERE provider = ? AND kind = ? AND sha256 = ?', (provider, kind, sha256),
    ).fetchone())


def list_provider_assets(provider='cupsy', include_deleted=False, limit=None, offset=0, ids=None, kind=None, search=''):
    query = 'SELECT * FROM provider_assets WHERE provider = ?'
    params = [provider]
    if not include_deleted:
        query += ' AND deleted_at IS NULL'
    if ids is not None:
        if not ids:
            return []
        query += f' AND id IN ({",".join("?" for _ in ids)})'
        params.extend(ids)
    if ids is None:
        clause, filters = _provider_asset_filters(kind, search)
        query += clause
        params.extend(filters)
    query += ' ORDER BY id DESC'
    if limit is not None:
        query += ' LIMIT ? OFFSET ?'
        params.extend([limit, offset])
    return [dict(row) for row in get_db().execute(query, params).fetchall()]


def _provider_asset_filters(kind=None, search=''):
    clause, params = '', []
    if kind:
        clause += ' AND kind=?'
        params.append(kind)
    if search:
        clause += " AND (instr(lower(coalesce(original_name,'')),lower(?))>0 OR instr(lower(coalesce(external_asset_id,'')),lower(?))>0)"
        params.extend([search,search])
    return clause, params


def count_provider_assets(provider='cupsy', kind=None, search=''):
    clause, params = _provider_asset_filters(kind,search)
    return get_db().execute(
        'SELECT COUNT(*) FROM provider_assets WHERE provider = ? AND deleted_at IS NULL'+clause, [provider,*params],
    ).fetchone()[0]


def update_provider_asset(asset_id, **kwargs):
    allowed = {
        'external_asset_id', 'asset_uri', 'status', 'error', 'updated_at', 'last_used_at',
        'deleted_at', 'next_run_at', 'attempt_count', 'lease_owner', 'lease_until',
        'mime_type', 'size_bytes', 'create_source_url',
    }
    fields = {key: value for key, value in kwargs.items() if key in allowed}
    if not fields:
        return False
    fields.setdefault('updated_at', utcnow())
    sets = ', '.join(f'{key} = ?' for key in fields)
    cursor = get_db().execute(
        f'UPDATE provider_assets SET {sets} WHERE id = ?',
        list(fields.values()) + [int(asset_id)],
    )
    get_db().commit()
    return cursor.rowcount > 0


def claim_next_provider_asset(worker_id, lease_seconds=300):
    db = get_db()
    now = utcnow()
    try:
        db.execute('BEGIN IMMEDIATE')
        row = db.execute(
            '''SELECT * FROM provider_assets
               WHERE deleted_at IS NULL
                 AND status IN ('pending', 'processing', 'deleting')
                 AND (next_run_at IS NULL OR next_run_at <= ?)
                 AND (lease_until IS NULL OR lease_until < ?)
               ORDER BY id ASC LIMIT 1''',
            (now, now),
        ).fetchone()
        if row is None:
            db.commit()
            return None
        lease_until = _future(lease_seconds)
        cursor = db.execute(
            '''UPDATE provider_assets
               SET lease_owner = ?, lease_until = ?, attempt_count = attempt_count + 1,
                   updated_at = ?
               WHERE id = ? AND (lease_until IS NULL OR lease_until < ?)''',
            (worker_id, lease_until, now, row['id'], now),
        )
        if cursor.rowcount != 1:
            db.rollback()
            return None
        db.commit()
        return get_provider_asset(row['id'])
    except Exception:
        db.rollback()
        raise


def reschedule_provider_asset(asset_id, delay_seconds, status='processing', error=None):
    now = utcnow()
    cursor = get_db().execute(
        '''UPDATE provider_assets
           SET status = ?, next_run_at = ?, updated_at = ?, lease_owner = NULL, lease_until = NULL,
               error = CASE WHEN ? IS NULL THEN error ELSE ? END
           WHERE id = ? AND deleted_at IS NULL''',
        (status, _future(delay_seconds), now, error, None if error is None else str(error), int(asset_id)),
    )
    get_db().commit()
    return cursor.rowcount > 0


def link_task_provider_asset(task_id, provider_asset_id, role, position):
    now = utcnow()
    db = get_db()
    db.execute(
        '''INSERT INTO task_provider_assets (task_id, provider_asset_id, role, position, created_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(task_id, role, position) DO UPDATE SET provider_asset_id = excluded.provider_asset_id''',
        (int(task_id), int(provider_asset_id), role, int(position), now),
    )
    db.execute(
        'UPDATE provider_assets SET last_used_at = ?, updated_at = ? WHERE id = ?',
        (now, now, int(provider_asset_id)),
    )
    db.commit()


def list_task_provider_assets(task_id):
    rows = get_db().execute(
        '''SELECT pa.*, tpa.role, tpa.position
           FROM task_provider_assets tpa
           JOIN provider_assets pa ON pa.id = tpa.provider_asset_id
           WHERE tpa.task_id = ?
           ORDER BY tpa.position, tpa.role''',
        (int(task_id),),
    ).fetchall()
    return [dict(row) for row in rows]


def list_task_provider_assets_for_tasks(task_ids, kinds=None):
    normalized_ids = list(dict.fromkeys(int(task_id) for task_id in task_ids))
    if not normalized_ids:
        return []
    normalized_kinds = list(dict.fromkeys(kinds or []))
    placeholders = ','.join('?' for _ in normalized_ids)
    query = f'''SELECT pa.*, tpa.task_id, tpa.role, tpa.position
                FROM task_provider_assets tpa
                JOIN provider_assets pa ON pa.id = tpa.provider_asset_id
                WHERE tpa.task_id IN ({placeholders})'''
    params = list(normalized_ids)
    if normalized_kinds:
        kind_placeholders = ','.join('?' for _ in normalized_kinds)
        query += f' AND pa.kind IN ({kind_placeholders})'
        params.extend(normalized_kinds)
    query += ' ORDER BY tpa.task_id, tpa.position, tpa.role'
    return [dict(row) for row in get_db().execute(query, params).fetchall()]


def provider_asset_has_active_tasks(asset_id):
    row = get_db().execute(
        '''SELECT 1 FROM task_provider_assets tpa
           JOIN tasks t ON t.id = tpa.task_id
           WHERE tpa.provider_asset_id = ? AND t.deleted_at IS NULL
             AND t.status IN ('submitting', 'preparing', 'pending', 'processing', 'cancel_requested')
           LIMIT 1''',
        (int(asset_id),),
    ).fetchone()
    return row is not None


def upsert_worker_heartbeat(worker_id, pid, started_at):
    now = utcnow()
    db = get_db()
    db.execute(
        '''INSERT INTO worker_heartbeats (worker_id, pid, started_at, last_seen_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(worker_id) DO UPDATE SET pid = excluded.pid, last_seen_at = excluded.last_seen_at''',
        (worker_id, int(pid), started_at, now),
    )
    db.commit()


def remove_worker_heartbeat(worker_id):
    db = get_db()
    db.execute('DELETE FROM worker_heartbeats WHERE worker_id = ?', (worker_id,))
    db.commit()


def latest_worker_heartbeat():
    row = get_db().execute(
        'SELECT * FROM worker_heartbeats ORDER BY last_seen_at DESC LIMIT 1'
    ).fetchone()
    return dict(row) if row else None


WORKER_LOST_ERROR = 'Worker异常退出，请求可能已发出、结果未知，请先到Provider核实'
# Providers whose generation POST has no idempotency key (Cupsy has one).
NON_IDEMPOTENT_PROVIDERS = frozenset({'ark'})


def worker_exception_error(exc):
    return f'Worker进程内异常，请求可能已发出、结果未知，请先到Provider核实：{exc}'


def fail_task_merging_result(task_id, error, fields):
    """Fail a task while merging structured error fields into any existing result."""
    task = get_task(task_id)
    current = task.get('result') if task else None
    result = dict(current) if isinstance(current, dict) else {}
    result.update(fields)
    return fail_task(task_id, error, result)


def fail_task_result_unknown(task_id, error, error_type):
    return fail_task_merging_result(task_id, error, {'result_unknown': True, 'error_type': error_type})


def recover_dead_worker_leases(stale_seconds=30):
    """Release leases held by workers whose process exited or heartbeat expired."""
    cutoff = datetime.now(timezone.utc) - timedelta(seconds=stale_seconds)
    db = get_db()
    recovered = 0
    for row in db.execute('SELECT * FROM worker_heartbeats').fetchall():
        try:
            last_seen = datetime.fromisoformat(row['last_seen_at'])
            if last_seen.tzinfo is None:
                last_seen = last_seen.replace(tzinfo=timezone.utc)
        except (TypeError, ValueError):
            last_seen = datetime.min.replace(tzinfo=timezone.utc)
        try:
            os.kill(int(row['pid']), 0)
            process_alive = True
        except (OSError, ValueError):
            process_alive = False
        if process_alive and last_seen >= cutoff:
            continue
        now = utcnow()
        # Ark image and Ark layer requests have no idempotency key: once claimed, the
        # POST may already have reached the provider, so never resubmit after a worker loss.
        unknown = (
            "status <> 'cancel_requested' AND completed_at IS NULL"
            " AND type IN ('image', 'layer') AND provider = 'ark'"
            " AND (attempt_count >= 1 OR status = 'processing')"
        )
        cursor = db.execute(
            f'''UPDATE tasks
               SET status = CASE
                   WHEN status = 'cancel_requested' THEN 'cancelled'
                   WHEN {unknown} THEN 'failed'
                   WHEN type = 'image' AND completed_at IS NULL THEN 'pending'
                   ELSE status
               END,
               error = CASE WHEN {unknown} THEN ? ELSE error END,
               result = CASE
                   WHEN {unknown} THEN json_set(
                       CASE WHEN json_valid(result) THEN result ELSE '{{}}' END,
                       '$.result_unknown', json('true'),
                       '$.error_type', 'worker_lost'
                   )
                   ELSE result
               END,
               completed_at = CASE
                   WHEN status = 'cancel_requested' THEN ?
                   WHEN {unknown} THEN ?
                   ELSE completed_at
               END,
               lease_owner = NULL,
               lease_until = NULL,
               stage = NULL,
               next_run_at = CASE
                   WHEN status = 'cancel_requested' THEN NULL
                   WHEN {unknown} THEN NULL
                   ELSE COALESCE(next_run_at, ?)
               END,
               updated_at = ?
               WHERE lease_owner = ?''',
            (WORKER_LOST_ERROR, now, now, now, now, row['worker_id']),
        )
        recovered += cursor.rowcount
        cursor = db.execute(
            '''UPDATE provider_assets
               SET lease_owner = NULL, lease_until = NULL,
                   next_run_at = COALESCE(next_run_at, ?), updated_at = ?
               WHERE lease_owner = ?''',
            (utcnow(), utcnow(), row['worker_id']),
        )
        recovered += cursor.rowcount
        db.execute('DELETE FROM worker_heartbeats WHERE worker_id = ?', (row['worker_id'],))
    db.commit()
    return recovered


def list_prompts():
    rows = get_db().execute(
        'SELECT id, text, created_at, updated_at FROM prompts ORDER BY created_at DESC, id DESC'
    ).fetchall()
    return [
        {'id': row['id'], 'text': row['text'], 'createdAt': row['created_at'], 'updatedAt': row['updated_at']}
        for row in rows
    ]


def create_prompt(text, prompt_id=None, created_at=None):
    created_at = created_at or utcnow()
    if prompt_id is None:
        cursor = get_db().execute(
            'INSERT INTO prompts (text, created_at) VALUES (?, ?)',
            (text, created_at),
        )
        prompt_id = cursor.lastrowid
    else:
        get_db().execute(
            'INSERT INTO prompts (id, text, created_at) VALUES (?, ?, ?)',
            (prompt_id, text, created_at),
        )
    get_db().commit()
    return {'id': prompt_id, 'text': text, 'createdAt': created_at}


def import_prompts(prompts):
    db = get_db()
    for prompt in prompts:
        text = str(prompt.get('text') or '').strip()
        if not text:
            continue
        prompt_id = prompt.get('id') or int(datetime.now(timezone.utc).timestamp() * 1000)
        created_at = prompt.get('createdAt') or utcnow()
        db.execute(
            'INSERT OR IGNORE INTO prompts (id, text, created_at) VALUES (?, ?, ?)',
            (prompt_id, text, created_at),
        )
    db.commit()


def update_prompt(prompt_id, text):
    cur = get_db().execute(
        'UPDATE prompts SET text = ?, updated_at = ? WHERE id = ?',
        (text, utcnow(), prompt_id),
    )
    get_db().commit()
    return cur.rowcount > 0


def delete_prompt(prompt_id):
    cur = get_db().execute('DELETE FROM prompts WHERE id = ?', (prompt_id,))
    get_db().commit()
    return cur.rowcount > 0


def db_stats():
    db = get_db()
    page_size = db.execute('PRAGMA page_size').fetchone()[0]
    page_count = db.execute('PRAGMA page_count').fetchone()[0]
    free_pages = db.execute('PRAGMA freelist_count').fetchone()[0]
    task_count = db.execute('SELECT COUNT(*) FROM tasks').fetchone()[0]
    return {
        'path': DB_PATH,
        'task_count': task_count,
        'page_size': page_size,
        'page_count': page_count,
        'free_pages': free_pages,
        'size_bytes': page_size * page_count,
    }


def checkpoint(truncate=False):
    mode = 'TRUNCATE' if truncate else 'PASSIVE'
    return tuple(get_db().execute(f'PRAGMA wal_checkpoint({mode})').fetchone())


def vacuum():
    db = get_db()
    db.execute('VACUUM')


def ping():
    return get_db().execute('SELECT 1').fetchone()[0] == 1


def _json(value):
    return json.dumps(value, ensure_ascii=False, separators=(',', ':'))


def _from_json(value):
    if not value:
        return None
    if isinstance(value, (dict, list)):
        return value
    try:
        return json.loads(value)
    except (TypeError, json.JSONDecodeError):
        return None


def _row_to_dict(row):
    data = dict(row)
    for key in ('params', 'result'):
        if data.get(key):
            try:
                data[key] = json.loads(data[key])
            except (json.JSONDecodeError, TypeError):
                pass
    if 'favorite' in data:
        data['favorite'] = bool(data['favorite'])
    return data


init_db()
