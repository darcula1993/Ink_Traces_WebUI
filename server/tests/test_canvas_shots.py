"""CANVAS-SHOTS-20261223: the optional ``shots`` list of a canvas document (server side).

Validation, every server path that rewrites a stored document, and the export pack.
No provider is reached: task results are local files registered on finished tasks.
"""
import copy
import csv
import importlib.util
import io
import json
from pathlib import Path
import subprocess
import zipfile

import pytest

import app as application
import canvas_cleanup
import canvas_group_submit
import canvas_store as store
import canvas_writeback
import media_library as media
import media_migrate
import tasks as task_db
from test_canvas_export_pack import _create_generated_task_media, _create_workflow, _make_node, _png_bytes, _save_workflow
from test_canvas_writeback import make_task, node, put
from test_local_delete import bulk, copy_to, doc_with_reference, local_upload

REPO_ROOT = Path(__file__).resolve().parents[2]
BASELINE = 'ed3ba25'  # last server without shots


def baseline_bytes(*args):
    """Output of a git command on the baseline commit; skip where the history is not available."""
    done = subprocess.run(['git', *args], cwd=REPO_ROOT, capture_output=True)
    if done.returncode:
        pytest.skip(f'基线 {BASELINE} 不在当前检出的历史中')
    return done.stdout


def shot(ident, *members, name=''):
    return {'id': ident, 'name': name, 'nodeIds': list(members)}


@pytest.fixture
def client():
    return application.app.test_client()


@pytest.fixture
def wf():
    return store.create_workflow(store.create_project('p')['id'], 'c')


def document_with(*nodes, **fields):
    return {**store.default_document(), 'nodes': list(nodes), **fields}


def plain(node_id, kind='image'):
    return {'id': node_id, 'type': kind, 'x': 0, 'y': 0}


# Validation --------------------------------------------------------------------

@pytest.mark.parametrize('shots', [
    None, [], [shot('s', 'b', 'a')], [shot('s2', 'v', name='雨夜车站'), shot('s1', 'a', name='x' * 100)]])
def test_shots_round_trip_unchanged(client, wf, shots):
    document = document_with(plain('a'), plain('b'), plain('v', 'video'), plain('t', 'text'))
    if shots is not None:
        document['shots'] = shots
    expected = copy.deepcopy(document)
    saved = put(client, wf, document, 1)
    assert saved.status_code == 200, saved.json
    assert client.get(f"/api/canvas/workflows/{wf['id']}").json['workflow']['document'] == expected
    # Removing the field later is an ordinary save.
    expected.pop('shots', None)
    assert put(client, wf, expected, 2).status_code == 200
    assert store.workflow(wf['id'])['document'] == expected


@pytest.mark.parametrize('shots,message', [
    (None, '镜头列表格式无效'), ({}, '镜头列表格式无效'), ('s1', '镜头列表格式无效'), ([shot(f's{i}', 'a') for i in range(501)], '画布最多500个镜头'),
    ([None], '镜头字段无效'), ([{'id': 's', 'nodeIds': ['a']}], '镜头字段无效'),
    ([{**shot('s', 'a'), 'color': 'green'}], '镜头字段无效'), ([{'id': 's', 'title': 'x', 'nodeIds': ['a']}], '镜头字段无效'),
    ([shot('bad/id', 'a')], '镜头ID无效或重复'), ([shot(1, 'a')], '镜头ID无效或重复'), ([shot('x' * 81, 'a')], '镜头ID无效或重复'),
    ([shot('s', 'a'), shot('s', 'b')], '镜头ID无效或重复'),
    ([shot('s', 'a', name=None)], '镜头名称'), ([shot('s', 'a', name='x' * 101)], '镜头名称'),
    ([shot('s')], '镜头须包含1至500个节点'), ([{**shot('s'), 'nodeIds': 'a'}], '镜头须包含1至500个节点'),
    ([shot('s', *(['a'] * 501))], '镜头须包含1至500个节点'),
    ([shot('s', 'missing')], '镜头成员'), ([shot('s', {})], '镜头成员'), ([shot('s', 'a', 'a')], '镜头成员'),
    ([shot('s', 'a'), shot('r', 'b', 'a')], '镜头成员'),
    ([shot('s', 'a', 't')], '文本节点不能归入镜头'),
])
def test_invalid_shots_are_rejected_without_revision_change(client, wf, shots, message):
    document = document_with(plain('a'), plain('b'), plain('t', 'text'), shots=shots)
    response = put(client, wf, document, 1)
    assert response.status_code == 400 and message in response.json['error'], response.json
    assert store.workflow(wf['id']) == wf


def test_unknown_document_field_is_still_rejected(client, wf):
    response = put(client, wf, document_with(plain('a'), shot=[]), 1)
    assert response.status_code == 400 and response.json['error'] == '未知画布文档字段'


def test_maximum_shot_capacity(wf):
    nodes = [plain(f'n{i}') for i in range(500)]
    many = document_with(*nodes, shots=[shot(f's{i}', f'n{i}', name='镜' * 100) for i in range(500)])
    store.update_workflow(wf['id'], 'c', many, 1)
    one = document_with(*nodes, shots=[shot('s', *(n['id'] for n in nodes))])
    store.update_workflow(wf['id'], 'c', one, 2)
    assert store.workflow(wf['id'])['document'] == one


def test_deleting_a_node_must_remove_shot_membership(client, wf):
    document = document_with(plain('a'), plain('b'), shots=[shot('s', 'a'), shot('r', 'b')])
    assert put(client, wf, document, 1).status_code == 200
    document['nodes'].pop()
    assert put(client, wf, document, 2).status_code == 400
    document['shots'].pop()
    assert put(client, wf, document, 2).status_code == 200


# Server paths that rewrite a stored document ----------------------------------------

def test_duplicate_workflow_keeps_shots(client, wf):
    shots = [shot('s2', 'b', name='第二'), shot('s1', 'a')]
    put(client, wf, document_with(plain('a'), plain('b'), shots=shots), 1)
    response = client.post(f"/api/canvas/workflows/{wf['id']}/duplicate", json={})
    assert response.status_code == 201 and response.json['workflow']['document']['shots'] == shots
    assert store.workflow(wf['id'])['document']['shots'] == shots


def task_count():
    return task_db.get_db().execute('SELECT COUNT(*) FROM tasks').fetchone()[0]


def test_writeback_after_reordering_shots_keeps_the_new_order(client, wf):
    tid = make_task(wf['id'])
    first = [shot('s1', 'n1'), shot('s2', 'n2')]
    saved = put(client, wf, document_with(node('n1', tid), node('n2'), shots=first), 1).json['workflow']
    reordered = [shot('s2', 'n2'), shot('s1', 'n1', name='改名')]
    assert put(client, wf, {**saved['document'], 'shots': reordered}, 2).status_code == 200
    tasks_before = task_count()
    task_db.update_task(tid, status='succeeded')
    assert canvas_writeback.apply_task_result(tid) == {wf['id']: 4}
    document = store.workflow(wf['id'])['document']
    assert document['shots'] == reordered
    assert document['nodes'][0]['task']['status'] == 'succeeded' and len(document['nodes'][0]['candidates']) == 2
    assert task_count() == tasks_before


def test_reordering_shots_on_a_stale_base_merges_with_the_writeback(client, wf):
    tid = make_task(wf['id'])
    saved = put(client, wf, document_with(node('n1', tid), node('n2'), shots=[shot('s1', 'n1'), shot('s2', 'n2')]), 1).json['workflow']
    task_db.update_task(tid, status='succeeded')
    canvas_writeback.apply_task_result(tid)  # revision 3 while the page still holds 2
    reordered = [shot('s2', 'n2'), shot('s1', 'n1')]
    response = put(client, wf, {**saved['document'], 'shots': reordered}, 2)
    assert response.status_code == 200 and response.json['merged'] is True
    document = store.workflow(wf['id'])['document']
    assert document['shots'] == reordered == response.json['document']['shots']
    assert document['nodes'][0]['task']['status'] == 'succeeded' and document['nodes'][0]['asset']


def test_two_windows_editing_shots_still_conflict(client, wf):
    base = put(client, wf, document_with(plain('a'), plain('b'), shots=[shot('s', 'a')]), 1).json['workflow']
    assert put(client, wf, {**base['document'], 'shots': [shot('s', 'b')]}, 2).status_code == 200
    assert put(client, wf, {**base['document'], 'shots': [shot('s', 'a', 'b')]}, 2).status_code == 409
    assert store.workflow(wf['id'])['document']['shots'] == [shot('s', 'b')]


def test_group_run_node_task_write_keeps_shots(client, wf):
    shots = [shot('s2', 'n2'), shot('s1', 'n1')]
    put(client, wf, document_with(node('n1'), node('n2'), shots=shots), 1)
    tid = make_task(wf['id'])
    assert canvas_group_submit._write_node_task(wf['id'], 'n1', tid) is True
    document = store.workflow(wf['id'])['document']
    assert document['shots'] == shots and document['nodes'][0]['task']['id'] == tid


@pytest.mark.parametrize('shots,expected', [
    ([shot('s0', 'other'), shot('s1', 'src'), shot('s2', 'gen')], [shot('s0', 'other'), shot('s2', 'gen')]),
    ([shot('s1', 'src', 'gen', name='一')], [shot('s1', 'gen', name='一')]),
    ([shot('s2', 'gen'), shot('s0', 'other')], [shot('s2', 'gen'), shot('s0', 'other')]),
    ([shot('s1', 'src')], None),
])
def test_local_delete_removes_dropped_nodes_from_shots(client, wf, shots, expected):
    """The only server path that removes nodes from an active canvas (old canvas copies)."""
    item = local_upload(client)
    saved = doc_with_reference(wf['id'], copy_to(client, wf['id'], item), extra_nodes=[plain('other')])
    store.update_workflow(wf['id'], 'c', {**saved['document'], 'shots': shots}, saved['revision'])
    response = bulk(client, [item['key']])
    assert response.status_code == 200 and response.json['success'], response.json
    document = store.workflow(wf['id'])['document']
    assert [n['id'] for n in document['nodes']] == ['gen', 'other']
    assert document.get('shots') == expected and ('shots' in document) is (expected is not None)


def test_media_library_delete_keeps_nodes_and_shots(client, wf):
    uploaded = client.post('/api/canvas/media', data={'file': (io.BytesIO(_png_bytes()), 'ref.png')}).json['media']
    asset = {key: uploaded[key] for key in ('id', 'name', 'mime_type', 'kind', 'size_bytes', 'url')}
    shots = [shot('s2', 'gen'), shot('s1', 'src')]
    source = {**plain('src', 'asset'), 'asset': asset, 'candidates': [asset], 'selectedCandidateId': asset['id']}
    assert put(client, wf, document_with(source, {**plain('gen'), 'referenceAssets': [asset]}, shots=shots), 1).status_code == 200
    media.delete_media([asset['id']])
    current = store.workflow(wf['id'])
    assert current['revision'] == 3 and current['document']['nodes'][1]['referenceAssets'] == []
    assert current['document']['shots'] == shots
    # The canvas with the deleted placeholder can still be saved.
    assert put(client, wf, current['document'], 3).status_code == 200


def test_migration_rewrite_keeps_shots(client, wf):
    old = store.save_asset(wf['id'], io.BytesIO(_png_bytes('red')), 'old.png')
    new = client.post('/api/canvas/media', data={'file': (io.BytesIO(_png_bytes('green')), 'new.png')}).json['media']
    shots = [shot('s2', 'b'), shot('s1', 'src')]
    source = {**plain('src', 'asset'), 'asset': old, 'candidates': [old], 'selectedCandidateId': old['id']}
    assert put(client, wf, document_with(source, plain('b'), shots=shots), 1).status_code == 200
    with store.write_transaction() as db:
        db.execute('INSERT INTO media_aliases VALUES (?,?,?,?)', ('workflow', old['id'], new['id'], task_db.utcnow()))
    report = {'documents_rewritten': 0, 'documents_failed': []}
    media_migrate._rewrite_documents(report)
    assert report == {'documents_rewritten': 1, 'documents_failed': []}
    document = store.workflow(wf['id'])['document']
    assert document['nodes'][0]['asset']['id'] == new['id'] and document['shots'] == shots


def test_cleanup_only_compacts_deleted_canvases(client, wf):
    other = store.create_workflow(wf['project_id'], 'kept')
    document = document_with(plain('a'), shots=[shot('s', 'a')])
    for item in (wf, other):
        assert put(client, item, document, 1).status_code == 200
    canvas_cleanup.delete_scope('workflow', wf['id'])
    canvas_cleanup.compact_completed_deletions()
    raw = task_db.get_db().execute('SELECT document FROM canvas_workflows WHERE id=?', (wf['id'],)).fetchone()[0]
    assert json.loads(raw)['compacted'] is True and 'shots' not in json.loads(raw)
    assert store.workflow(other['id'])['document'] == document


# Export pack -----------------------------------------------------------------------

@pytest.fixture(scope='module')
def mp4(tmp_path_factory):
    path = tmp_path_factory.mktemp('shots-media') / 'clip.mp4'
    subprocess.run(['/usr/bin/ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=blue:s=16x16:r=5',
                    '-t', '0.2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', str(path)], check=True)
    return path.read_bytes()


WAV = b'RIFF\x24\x00\x00\x00WAVEfmt \x10\x00\x00\x00\x01\x00\x01\x00\x40\x1f\x00\x00\x80\x3e\x00\x00\x02\x00\x10\x00data\x00\x00\x00\x00'
SHOTS = [shot('s1', 'aud1', 'img1', 'vid1', name='雨夜'), shot('s2', 'vid2', 'img2b', 'img2a'), shot('s3', 'img3', 'clip3')]
# Shot order, then video / image / audio, then member order; nodes outside any shot last. vid2 has no result.
ORDER = ['vid1', 'img1', 'aud1', 'img2b', 'img2a', 'clip3', 'img3', 'free-b', 'free-a']
NUMBERS = [1, 1, 1, 2, 2, 3, 3, None, None]


@pytest.fixture
def scene(client, mp4):
    """A saved canvas (without shots) whose node order differs from the shot order."""
    workflow = _create_workflow(client, '第一场')
    colors = iter(['red', 'green', 'blue', 'yellow', 'pink', 'white'])
    media_args = {'image': lambda: dict(payload=_png_bytes(next(colors))),
                  'video': lambda: dict(payload=mp4, filename='out.mp4', mime='video/mp4', output_kind='output_video'),
                  'audio': lambda: dict(payload=WAV, filename='out.wav', mime='audio/wav', output_kind='output_audio')}

    def generated(node_id, kind, **extra):
        task_id, asset, _ = _create_generated_task_media(client, workflow, kind=kind, **media_args[kind]())
        return _make_node(node_id, kind, f'标题 {node_id}', asset=asset, task_id=task_id, **extra)

    nodes = [_make_node('note', 'text', '场记', text='文字'), generated('free-b', 'image'), generated('img3', 'image'),
             generated('aud1', 'audio', finalized=True), generated('img2a', 'image'), generated('img2b', 'image', finalized=True),
             generated('free-a', 'image', finalized=True), generated('img1', 'image'), generated('vid1', 'video', finalized=True),
             _make_node('vid2', 'video', '未生成')]
    clip = nodes[-2]['asset']
    nodes.append(_make_node('clip3', 'asset', '标题 clip3', asset=clip))
    return _save_workflow(client, workflow, {**workflow['document'], 'nodes': nodes})


def with_shots(client, workflow, shots):
    current = store.workflow(workflow['id'])
    return _save_workflow(client, current, {**current['document'], 'shots': shots})


def preview(client, workflow, **data):
    response = client.post(f"/api/canvas/workflows/{workflow['id']}/export-pack/preview", json=data)
    assert response.status_code == 200, response.json
    return response.json


def pack(client, workflow, **data):
    """(media names in ZIP order, CSV rows, manifest) of a downloaded pack."""
    response = client.post(f"/api/canvas/workflows/{workflow['id']}/export-pack", json=data)
    assert response.status_code == 200, response.json
    with zipfile.ZipFile(io.BytesIO(response.data)) as archive:
        rows = list(csv.reader(io.StringIO(archive.read('shotlist.csv').decode('utf-8-sig'))))
        return [n for n in archive.namelist() if n.startswith('media/')], rows, json.loads(archive.read('shotlist.json'))


def test_export_follows_shot_order_and_numbers(client, scene):
    with_shots(client, scene, SHOTS)
    result = preview(client, scene)
    items = result['items']
    assert [i['node_id'] for i in items] == ORDER
    assert [i['shot_no'] for i in items] == NUMBERS
    assert [i['item_no'] for i in items] == list(range(1, 10))
    assert 'schema_version' not in result
    assert {s['node_id']: s['reason'] for s in result['skipped']} == {'vid2': 'no_result'}
    for item in items:
        segment = f"_镜{item['shot_no']}_" if item['shot_no'] else '_'
        assert item['filename'].startswith(f"media/{item['item_no']:02d}{segment}标题_{item['node_id']}_"), item['filename']

    names, rows, manifest = pack(client, scene)
    assert names == [i['filename'] for i in items]
    assert rows[0] == ['shot_no', 'item_no', 'filename', 'node_id', 'node_title', 'media_type', 'finalized', 'model', 'spec',
                       'estimated_cost_usd', 'file_size_bytes', 'prompt_summary']
    assert [r[:4] for r in rows[1:]] == [[str(i['shot_no'] or ''), str(i['item_no']), i['filename'], i['node_id']] for i in items]
    assert manifest['schema_version'] == 2
    assert list(manifest['items'][0])[:3] == ['shot_no', 'item_no', 'filename']
    assert [(i['shot_no'], i['item_no'], i['filename'], i['node_id']) for i in manifest['items']] \
        == [(i['shot_no'], i['item_no'], i['filename'], i['node_id']) for i in items]


def test_export_order_follows_the_list_not_node_positions(client, scene):
    saved = with_shots(client, scene, SHOTS)
    moved = copy.deepcopy(saved['document'])
    for index, item in enumerate(moved['nodes']):
        item['x'], item['y'] = -1000 * index, 777 * (index % 3)
    _save_workflow(client, saved, moved)
    assert [i['node_id'] for i in preview(client, scene)['items']] == ORDER
    # Shot 3 moved to the front.
    with_shots(client, scene, [SHOTS[2], SHOTS[0], SHOTS[1]])
    items = preview(client, scene)['items']
    assert [i['node_id'] for i in items] == ['clip3', 'img3', 'vid1', 'img1', 'aud1', 'img2b', 'img2a', 'free-b', 'free-a']
    assert [i['shot_no'] for i in items] == [1, 1, 2, 2, 2, 3, 3, None, None]


def test_missing_material_does_not_change_other_shot_numbers(client, scene):
    document = with_shots(client, scene, SHOTS)['document']
    ids = {n['id']: n['asset']['id'] for n in document['nodes'] if n.get('asset')}
    media.delete_media([ids['img2a'], ids['img2b'], ids['img1']])
    items = preview(client, scene)['items']
    assert [(i['node_id'], i['shot_no'], i['item_no']) for i in items] == [
        ('vid1', 1, 1), ('aud1', 1, 2), ('clip3', 3, 3), ('img3', 3, 4), ('free-b', None, 5), ('free-a', None, 6)]


def test_export_scopes_and_explicit_order_with_shots(client, scene):
    with_shots(client, scene, SHOTS)
    assert [(i['node_id'], i['shot_no'], i['item_no']) for i in preview(client, scene, scope='finalized')['items']] \
        == [('vid1', 1, 1), ('aud1', 1, 2), ('img2b', 2, 3), ('free-a', None, 4)]
    chosen = ['free-a', 'img3', 'free-b', 'vid1']
    assert [i['node_id'] for i in preview(client, scene, scope='selected', node_ids=chosen)['items']] == ['vid1', 'img3', 'free-a', 'free-b']
    # ordered_node_ids wins; the shot number stays the real one.
    order = ['free-a', 'img3', 'vid1', 'aud1']
    names, rows, manifest = pack(client, scene, scope='selected', node_ids=order, ordered_node_ids=order)
    assert [(i['node_id'], i['shot_no'], i['item_no']) for i in manifest['items']] \
        == [('free-a', None, 1), ('img3', 3, 2), ('vid1', 1, 3), ('aud1', 1, 4)]
    assert [r[:2] for r in rows[1:]] == [['', '1'], ['3', '2'], ['1', '3'], ['1', '4']]
    assert names[0].startswith('media/01_标题') and names[1].startswith('media/02_镜3_标题')
    # Nodes only outside shots: still the format of a canvas with shots.
    assert pack(client, scene, scope='selected', node_ids=['free-a'])[2]['schema_version'] == 2


@pytest.mark.parametrize('shots', [None, []])
def test_export_without_shots_equals_the_baseline(client, scene, shots, tmp_path):
    """The same canvas exported by the baseline module gives the same preview and pack."""
    if shots is not None:
        with_shots(client, scene, shots)
    path = tmp_path / 'baseline_export_pack.py'
    path.write_bytes(baseline_bytes('show', f'{BASELINE}:server/canvas_export_pack.py'))
    spec = importlib.util.spec_from_file_location('baseline_export_pack', path)
    baseline = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(baseline)
    import canvas_export_pack as current
    assert 'item_no' not in path.read_text('utf-8') and current.__file__ != baseline.__file__

    def contents(module, data):
        with application.app.test_request_context('/'):
            response = module.export_pack_response(scene['id'], data)
            response.direct_passthrough = False
            with zipfile.ZipFile(io.BytesIO(response.get_data())) as archive:
                files = [(info.filename, info.compress_type, archive.read(info)) for info in archive.infolist()]
            headers = {k: v for k, v in response.headers.items() if k not in ('Date', 'Last-Modified')}
        manifest = json.loads(files.pop()[2])
        assert manifest.pop('exported_at')
        return files, json.dumps(manifest, ensure_ascii=False), headers

    for data in ({}, {'scope': 'finalized'}, {'scope': 'selected', 'node_ids': ['img3', 'vid1', 'note', 'gone']},
                 {'ordered_node_ids': ['vid1', 'free-a']}):
        expected = baseline.preview_export_pack(scene['id'], data)
        assert json.dumps(current.preview_export_pack(scene['id'], data)) == json.dumps(expected)
        assert [i['shot_no'] for i in expected['items']] == list(range(1, len(expected['items']) + 1))
        assert contents(current, data) == contents(baseline, data)
    assert pack(client, scene)[2]['schema_version'] == 1
