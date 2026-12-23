"""CUPSY-REMOTE-LIB-20261222：真实账户列表、预览、引用归属和删除。全部使用 mock，不访问网络。"""
from concurrent.futures import ThreadPoolExecutor
import hashlib
import io
import json
from pathlib import Path
import subprocess
import sys
import threading
import time

import pytest
from PIL import Image
import requests

import app as application
import cupsy_library as library
import provider_profiles as profiles
import storage
import tasks as task_db
from test_canvas_catalog import setup as canvas_setup

NOW = 1_766_400_000


def png(color='red', size=(640, 480)):
    buffer = io.BytesIO()
    Image.new('RGB', size, color).save(buffer, 'PNG')
    return buffer.getvalue()


class Raw(io.BytesIO):
    def read1(self, amt=None, decode_content=None):
        return super().read1(amt or -1)


class Reply:
    def __init__(self, status=200, payload=None, content=b'', headers=None):
        self.status_code, self.payload, self.content, self.headers = status, payload, content, headers or {}
        self.text = 'reply'
        self.raw = Raw(content if payload is None else json.dumps(payload).encode())

    def json(self):
        if self.payload is None:
            raise ValueError('not json')
        return self.payload

    def __enter__(self):
        return self

    def __exit__(self, *_):
        pass


class Cupsy:
    """按密钥区分账户的假 Cupsy。记录每次请求，POST 一律失败。"""

    def __init__(self):
        self.accounts, self.calls, self.down, self.files, self.gate = {}, [], set(), {}, None

    def add(self, key, name, kind='image', created=NOW, content=None, **extra):
        external_id = f'asset_{name}'
        self.accounts.setdefault(key, {})[external_id] = {
            'object': 'asset', 'id': external_id, 'type': kind, 'status': 'active', 'usable': True,
            'mime_type': {'image': 'image/png', 'video': 'video/mp4', 'audio': 'audio/mpeg'}.get(kind, 'text/plain'),
            'size_bytes': 10, 'asset_uri': f'asset://{external_id}', 'created_at': created, 'updated_at': created, **extra}
        self.files[external_id] = content if content is not None else png()
        return external_id

    def _account(self, url, headers):
        key = headers['Authorization'].removeprefix('Bearer ')
        self.calls.append((url, key))
        if key in self.down:
            raise requests.ConnectionError(f'https://signed.invalid/?token={key}')
        return self.accounts.get(key)

    def get(self, url, headers=None, params=None, **_):
        if self.gate:
            self.gate.wait(20)
        items = self._account(url, headers)
        if items is None:
            return Reply(401, {'error': {'message': 'bad key'}})
        if url.endswith('/v1/assets'):
            return Reply(payload={'object': 'list', 'data': list(items.values())})
        external_id = url.split('/')[-2]
        if external_id not in items:
            return Reply(404, {})
        body = self.files[external_id]
        return Reply(content=body, headers={'Content-Length': str(len(body))})

    def delete(self, url, headers=None, **_):
        items = self._account(url, headers)
        if items is None:
            return Reply(401, {'error': {'message': 'bad key'}})
        return Reply(200, {}) if items.pop(url.split('/')[-1], None) else Reply(404, {})

    def lists(self):
        return [key for url, key in self.calls if url.endswith('/v1/assets')]


@pytest.fixture
def cupsy(monkeypatch):
    fake = Cupsy()
    monkeypatch.setattr(library.HTTP_ONCE, 'get', fake.get)
    monkeypatch.setattr(application.HTTP, 'get', lambda *a, **k: pytest.fail('素材库读取不得使用会自动重试的客户端'))
    monkeypatch.setattr(application.HTTP, 'delete', fake.delete)
    monkeypatch.setattr(application.HTTP, 'post', lambda *a, **k: pytest.fail('不应上传或生成'))
    return fake


def profile(name, key='key-a', kind='video', **extra):
    return profiles.save_profile({
        'name': name, 'kind': kind, 'adapter': 'cupsy', 'enabled': True, 'api_key': key,
        'settings': {'endpoint': 'https://cupsy.invalid', 'source_base_url': 'https://source.invalid', **extra}})


def local(provider, external_id=None, name='本机.png', status='active', content=None, kind='image'):
    content = content or png('blue')
    path = Path(storage.WORKSPACE_ASSET_DIR) / 'cupsy_assets' / f'{hashlib.sha256(content).hexdigest()}.png'
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(content)
    asset = task_db.create_provider_asset(provider, kind, hashlib.sha256(content).hexdigest(), name, 'image/png', len(content), str(path))
    task_db.update_provider_asset(asset['id'], status=status, external_asset_id=external_id,
                                  asset_uri=external_id and f'asset://{external_id}', next_run_at=None)
    return task_db.get_provider_asset(asset['id'])


def scope(saved):
    return f"cupsy:profile:{saved['id']}:{saved['revision']}"


def listed(client, **query):
    response = client.get('/api/cupsy/assets', query_string=query)
    assert response.status_code == 200, response.json
    return response.json


def task_count():
    return task_db.get_db().execute('SELECT count(*) FROM tasks').fetchone()[0]


# ---- 1. 列表 ----

def test_list_merges_account_with_uploads_of_every_interface(cupsy):
    video, image = profile('视频接口'), profile('图片接口', kind='image')
    known = cupsy.add('key-a', 'known', created=NOW)
    cupsy.add('key-a', 'website', kind='video', created=NOW + 60)
    cupsy.add('key-a', 'note', kind='text')
    mine = local(scope(video), known, '角色.png')
    waiting = local(scope(image), None, '排队.png', status='pending', content=png('green'))
    page = listed(application.app.test_client(), limit=30)
    assert page['total'] == 3 and page['kind_counts'] == {'image': 2, 'video': 1, 'audio': 0}
    by_id = {asset['id']: asset for asset in page['assets']}
    assert by_id[mine['id']]['name'] == '角色.png' and by_id[mine['id']]['local'] and by_id[mine['id']]['remote_state'] == 'present'
    assert by_id['asset_website']['local'] is False and by_id['asset_website']['name'].endswith('.mp4')
    assert by_id[waiting['id']]['remote_state'] == 'unknown' and page['pending_ids'] == [waiting['id']]
    # 两个接口用同一密钥，只请求一次，也只算一个账户。
    assert cupsy.lists() == ['key-a']
    assert page['remote']['state'] == 'ok' and page['remote']['accounts'][0]['count'] == 2
    assert 'key-a' not in str(page)


def test_list_filters_searches_and_pages_over_the_merged_result(cupsy):
    profile('视频接口')
    for index in range(5):
        cupsy.add('key-a', f'img{index}', created=NOW + index)
    cupsy.add('key-a', 'clip', kind='video', created=NOW + 9)
    client = application.app.test_client()
    first, last = listed(client, kind='image', limit=3), listed(client, kind='image', limit=3, offset=3)
    assert [a['id'] for a in first['assets'] + last['assets']] == [f'asset_img{i}' for i in (4, 3, 2, 1, 0)]
    assert first['has_more'] and not last['has_more'] and first['total'] == 5 and first['kind_counts']['video'] == 1
    assert [a['id'] for a in listed(client, q='IMG3')['assets']] == ['asset_img3']
    assert len(cupsy.lists()) == 1
    listed(client, refresh='1')
    assert len(cupsy.lists()) == 2


def test_list_follows_pages_if_cupsy_starts_paging(cupsy, monkeypatch):
    profile('视频接口')
    everything = [{'id': f'asset_p{i}', 'type': 'image', 'status': 'active', 'usable': True, 'created_at': NOW + i} for i in range(60)]
    offsets = []

    def paged(url, params=None, **_):
        offsets.append(params['offset'])
        rows = everything[params['offset']:params['offset'] + 25]
        return Reply(payload={'data': rows, 'has_more': params['offset'] + 25 < 60})
    monkeypatch.setattr(library.HTTP_ONCE, 'get', paged)
    assert listed(application.app.test_client())['total'] == 60 and offsets == [0, 25, 50]


def test_rotated_key_still_matches_old_uploads_and_absent_items_are_marked(cupsy):
    old = profile('视频接口', key='key-old')
    kept, gone = cupsy.add('key-new', 'kept'), 'asset_gone'
    first, second = local(scope(old), kept), local(scope(old), gone, content=png('green'))
    task_db.get_db().execute("UPDATE provider_assets SET updated_at='2026-01-01T00:00:00+00:00'")
    task_db.get_db().commit()
    profiles.save_profile({'revision': old['revision'], 'api_key': 'key-new'}, old['id'])
    states = {a['id']: a['remote_state'] for a in listed(application.app.test_client())['assets']}
    assert states == {first['id']: 'present', second['id']: 'absent'}


# ---- 4. 失败 ----

@pytest.mark.parametrize('fault,text', [('down', '暂时无法连接 Cupsy'), ('denied', '密钥无效')])
def test_unreachable_account_keeps_local_records_and_says_why(cupsy, fault, text):
    saved = profile('视频接口')
    if fault == 'down':
        cupsy.down.add('key-a')
    asset = local(scope(saved), 'asset_known')
    page = listed(application.app.test_client())
    assert [a['id'] for a in page['assets']] == [asset['id']] and page['assets'][0]['remote_state'] == 'unknown'
    assert page['remote']['state'] == 'unavailable' and text in page['remote']['accounts'][0]['error']
    assert 'token' not in str(page) and 'key-a' not in str(page)


def test_one_failed_account_does_not_hide_the_other(cupsy):
    profile('甲'), profile('乙', key='key-b')
    cupsy.add('key-a', 'one')
    cupsy.down.add('key-b')
    page = listed(application.app.test_client())
    assert page['total'] == 1 and page['remote']['state'] == 'partial'
    assert {a['label']: a['ok'] for a in page['remote']['accounts']} == {'甲': True, '乙': False}


# ---- 2. 预览 ----

def test_remote_only_file_is_proxied_checked_and_cached(cupsy):
    profile('视频接口')
    external_id = cupsy.add('key-a', 'web', content=png('green'))
    client = application.app.test_client()
    url = listed(client)['assets'][0]['content_url']
    response = client.get(url)
    assert response.status_code == 200 and response.data == png('green') and response.mimetype == 'image/png'
    before = len(cupsy.calls)
    assert client.get(url, headers={'Range': 'bytes=0-3'}).status_code == 206 and len(cupsy.calls) == before
    thumb = listed(client)['assets'][0]['thumbnail_url']
    for _ in range(100):
        response = client.get(thumb)
        if response.status_code == 200:
            break
        assert response.status_code == 202 and response.headers['Cache-Control'] == 'no-store'
        time.sleep(0.05)
    assert response.mimetype == 'image/webp' and Image.open(io.BytesIO(response.data)).size == (320, 240)
    assert task_db.list_cupsy_assets() == [], external_id


@pytest.mark.parametrize('content,status', [(b'<html>x</html>', 415), (b'', 415)])
def test_unexpected_remote_content_is_never_served(cupsy, content, status):
    profile('视频接口')
    cupsy.add('key-a', 'bad', content=content)
    response = application.app.test_client().get('/api/cupsy/remote-assets/asset_bad/content')
    assert response.status_code == status and response.is_json
    assert not [p for p in Path(storage.WORKSPACE_ASSET_DIR).rglob('*') if p.is_file()]


def test_truncated_oversized_unknown_and_invalid_items_are_refused(cupsy, monkeypatch):
    profile('视频接口')
    cupsy.add('key-a', 'short')
    cupsy.add('key-a', 'huge', size_bytes=library.MAX_DOWNLOAD_BYTES + 1)
    client = application.app.test_client()
    normal = cupsy.get
    monkeypatch.setattr(library.HTTP_ONCE, 'get', lambda url, **kw: Reply(content=png(), headers={'Content-Length': '999999'})
                        if url.endswith('/content') else normal(url, **kw))
    assert client.get('/api/cupsy/remote-assets/asset_short/content').status_code == 502
    assert client.get('/api/cupsy/remote-assets/asset_huge/content').status_code == 413
    assert client.get('/api/cupsy/remote-assets/asset_other/content').status_code == 404
    assert client.get('/api/cupsy/remote-assets/..%2Fx/content').status_code in (400, 404)


def test_video_covers_come_from_the_first_frame(cupsy, tmp_path):
    clip = tmp_path / 'clip.mp4'
    subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=640x360:d=1', '-pix_fmt', 'yuv420p', str(clip)], check=True)
    profile('视频接口')
    external_id = cupsy.add('key-a', 'clip', kind='video', content=clip.read_bytes())
    cupsy.add('key-a', 'long', kind='video', size_bytes=library.MAX_COVER_BYTES + 1)
    client = application.app.test_client()
    item, account = library.find(external_id)
    assert client.get(f'/api/cupsy/remote-assets/{external_id}/thumbnail').status_code == 202
    for _ in range(100):
        if library.thumbnail(item, account):
            break
        time.sleep(0.05)
    remote = client.get(f'/api/cupsy/remote-assets/{external_id}/thumbnail')
    assert remote.status_code == 200 and Image.open(io.BytesIO(remote.data)).size == (320, 180)
    asset = client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]
    assert client.get(asset['thumbnail_url']).mimetype == 'image/webp'
    before = len(cupsy.calls)
    assert client.get('/api/cupsy/remote-assets/asset_long/thumbnail').status_code == 422 and len(cupsy.calls) == before


def test_local_record_with_a_lost_file_is_previewed_and_restored_from_cupsy(cupsy):
    saved = profile('视频接口')
    external_id = cupsy.add('key-a', 'lost', content=png('green'))
    asset = local(scope(saved), external_id, '角色.png')
    Path(asset['local_path']).unlink()
    client = application.app.test_client()
    entry = listed(client)['assets'][0]
    assert entry['id'] == asset['id'] and entry['local'] is False and client.get(entry['content_url']).data == png('green')
    restored = client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]
    assert restored['id'] == asset['id'] and restored['name'] == '角色.png'
    assert client.get(restored['content_url']).data == png('green')


# ---- 3. 引用 ----

def test_import_registers_without_upload_and_canvas_can_use_it(cupsy):
    saved = profile('视频接口')
    external_id = cupsy.add('key-a', 'web', content=png('green'))
    client, _, workflow = canvas_setup()
    response = client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]})
    assert response.status_code == 200, response.json
    asset = response.json['assets'][external_id]
    row = task_db.get_provider_asset(asset['id'])
    assert row['provider'] == scope(saved) and row['status'] == 'active' and row['next_run_at'] is None
    assert Path(row['local_path']).read_bytes() == png('green')
    assert client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]['id'] == asset['id']
    page = listed(client)
    assert page['total'] == 1 and page['assets'][0]['id'] == asset['id']
    copied = client.post(f'/api/canvas/workflows/{workflow}/library-references',
                         json={'items': [{'source': 'cupsy', 'id': str(asset['id'])}]})
    assert copied.status_code == 200 and client.get(copied.json['assets'][0]['url']).data == png('green')
    assert client.post('/api/cupsy/remote-assets/import', json={'external_ids': ['../x']}).status_code == 400


def test_import_relinks_same_content_whose_remote_copy_is_gone(cupsy):
    saved = profile('视频接口')
    content = png('green')
    stale = local(scope(saved), 'asset_removed', '角色.png', content=content)
    external_id = cupsy.add('key-a', 'again', content=content)
    asset = application.app.test_client().post(
        '/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]
    assert (asset['id'], asset['external_asset_id'], asset['name']) == (stale['id'], external_id, '角色.png')


def test_worker_never_claims_an_imported_asset(cupsy):
    profile('视频接口')
    external_id = cupsy.add('key-a', 'web')
    application.app.test_client().post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]})
    assert task_db.claim_next_provider_asset('worker-test', 60) is None


def reference(client, saved, asset):
    return client.post('/api/video/generate', json={
        'provider': 'cupsy', 'profile_id': saved['id'], 'profile_revision': saved['revision'], 'prompt': '参考图片',
        'model': 'seedance-2.5', 'video_mode': 'reference', 'ratio': '16:9', 'duration': 5, 'resolution': '720p',
        'cupsy_assets': [{'id': asset['id'], 'role': 'reference_image'}]})


def test_video_reference_follows_the_account_not_the_interface_revision(cupsy):
    image, old = profile('图片接口', kind='image'), profile('视频接口', key='key-old')
    same_key = local(scope(image), 'asset_one', content=png('red'))
    rotated = local(scope(old), cupsy.add('key-a', 'two'), content=png('green'))
    current = profiles.save_profile({'revision': old['revision'], 'api_key': 'key-a'}, old['id'])
    client = application.app.test_client()
    for asset in (same_key, rotated):
        response = reference(client, current, asset)
        assert response.status_code == 202, response.json
        assert [a['id'] for a in task_db.list_task_provider_assets(response.json['db_task_id'])] == [asset['id']]


def test_video_reference_refuses_other_accounts_and_unverified_items_without_a_task(cupsy):
    mine, other = profile('视频接口'), profile('他人', key='key-b', kind='image')
    foreign = local(scope(other), cupsy.add('key-b', 'foreign'))
    cupsy.accounts.setdefault('key-a', {})
    client = application.app.test_client()
    refused = reference(client, mine, foreign)
    assert refused.status_code == 400 and '引用或角色无效' in refused.json['error']
    library.reset()
    cupsy.down.add('key-a')
    unverified = reference(client, mine, foreign)
    assert unverified.status_code == 502 and '未创建任务' in unverified.json['error']
    assert task_count() == 0


def test_audio_reference_follows_the_same_ownership_rule(cupsy):
    mine, other = profile('音频接口', kind='audio'), profile('他人', key='key-b')
    shared = local(scope(profile('视频接口')), cupsy.add('key-a', 'shared'), content=png('red'))
    foreign = local(scope(other), cupsy.add('key-b', 'foreign'), content=png('green'))
    client = application.app.test_client()

    def submit(asset):
        return client.post('/api/audio/generate', json={
            'provider': 'cupsy', 'profile_id': mine['id'], 'profile_revision': mine['revision'], 'model': 'seed-audio-1.0',
            'prompt': '按图片配音', 'reference_mode': 'image', 'cupsy_assets': [{'id': asset['id'], 'role': 'reference_image'}]})
    refused = submit(foreign)
    assert refused.status_code == 400 and task_count() == 0, refused.json
    accepted = submit(shared)
    assert accepted.status_code == 202 and task_count() == 1, accepted.json


# ---- 5. 删除 ----

def test_delete_uses_the_account_that_lists_the_asset(cupsy):
    old = profile('视频接口', key='key-old')
    asset = local(scope(old), cupsy.add('key-new', 'mine'))
    profiles.save_profile({'revision': old['revision'], 'api_key': 'key-new'}, old['id'])
    client = application.app.test_client()
    result = client.post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json
    assert result['deleted_ids'] == [asset['id']] and cupsy.accounts['key-new'] == {}
    assert cupsy.calls[-1][1] == 'key-new' and listed(client)['total'] == 0


def test_delete_remote_only_items_and_keep_them_on_failure(cupsy, monkeypatch):
    profile('视频接口')
    first, second = cupsy.add('key-a', 'one'), cupsy.add('key-a', 'two')
    client = application.app.test_client()
    client.get(f'/api/cupsy/remote-assets/{first}/content')
    normal = cupsy.delete
    monkeypatch.setattr(application.HTTP, 'delete', lambda url, **kw: Reply(500, {}) if url.endswith(second) else normal(url, **kw))
    result = client.post('/api/cupsy/assets/bulk-delete', json={'external_ids': [first, second]}).json
    assert result['deleted_ids'] == [first] and [f['id'] for f in result['failed']] == [second] and not result['success']
    assert [a['id'] for a in listed(client)['assets']] == [second]
    assert not list(Path(storage.WORKSPACE_ASSET_DIR).rglob(f'{first}.*'))
    # Cupsy 的列表短时仍返回已删除素材时，不重新显示。
    cupsy.add('key-a', 'one')
    assert [a['id'] for a in listed(client, refresh='1')['assets']] == [second]
    assert client.post('/api/cupsy/assets/bulk-delete', json={'external_ids': ['asset_x/../y']}).status_code == 400


def test_imported_item_in_use_is_not_deleted_through_its_remote_id(cupsy):
    saved = profile('视频接口')
    external_id = cupsy.add('key-a', 'web')
    client = application.app.test_client()
    asset = client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]
    assert reference(client, saved, asset).status_code == 202
    result = client.post('/api/cupsy/assets/bulk-delete', json={'external_ids': [external_id]}).json
    assert result['failed'][0]['status'] == 409 and external_id in cupsy.accounts['key-a']


def test_delete_keeps_the_record_when_its_account_cannot_be_confirmed(cupsy):
    """没有记录账户的旧素材：默认账户返回 404 不能证明它已删除。"""
    profile('默认'), profile('乙', key='key-b', kind='image')
    asset = local('cupsy', cupsy.add('key-b', 'theirs'))
    cupsy.accounts.setdefault('key-a', {})
    cupsy.down.add('key-b')
    client = application.app.test_client()
    result = client.post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json
    assert result['failed'][0]['status'] == 502 and not result['deleted_ids']
    assert task_db.get_provider_asset(asset['id'])['deleted_at'] is None and Path(asset['local_path']).is_file()
    assert 'token' not in str(result) and 'signed.invalid' not in str(result)
    cupsy.down.clear()
    library.reset()
    assert client.post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json['deleted_ids'] == [asset['id']]
    assert cupsy.accounts['key-b'] == {}


def base_profile(key, kind='video'):
    """从 config.json 导入的默认配置。没有选择配置时上传的素材用的是默认视频配置。"""
    saved, db = profile(f'默认 {kind} {key}', key=key, kind=kind), task_db.get_db()
    db.execute('UPDATE provider_profiles SET source_key=NULL WHERE source_key=?', (f'config:{kind}:cupsy',))
    db.execute('UPDATE provider_profiles SET source_key=? WHERE id=?', (f'config:{kind}:cupsy', saved['id']))
    db.commit()
    return saved


def test_delete_without_a_usable_interface_is_refused(cupsy):
    base = base_profile('key-z')
    asset = local('cupsy', 'asset_mine')
    profiles.save_profile({'revision': base['revision'], 'enabled': False}, base['id'])
    client = application.app.test_client()
    refused = client.post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json
    assert refused['failed'][0]['status'] == 409 and '没有启用的 Cupsy 接口配置' in refused['failed'][0]['error']
    profile('乙', key='key-b', kind='image')
    cupsy.accounts['key-b'] = {}
    refused = client.post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json
    assert refused['failed'][0]['status'] == 409 and '本机记录已保留' in refused['failed'][0]['error']
    assert task_db.get_provider_asset(asset['id'])['deleted_at'] is None and Path(asset['local_path']).is_file()


def test_every_record_of_the_same_remote_asset_is_protected_and_removed_together(cupsy):
    saved = profile('视频接口')
    external_id = cupsy.add('key-a', 'twice')
    used, other = local(scope(saved), external_id, content=png('red')), local('cupsy', external_id, content=png('green'))
    client = application.app.test_client()
    task_id = reference(client, saved, used).json['db_task_id']
    for body in ({'external_ids': [external_id]}, {'ids': [other['id']]}):
        assert client.post('/api/cupsy/assets/bulk-delete', json=body).json['failed'][0]['status'] == 409
    assert external_id in cupsy.accounts['key-a']
    task_db.update_task(task_id, status='failed')
    assert client.post('/api/cupsy/assets/bulk-delete', json={'ids': [other['id']]}).json['success']
    assert task_db.list_cupsy_assets() == [] and cupsy.accounts['key-a'] == {}


def test_delete_leaves_a_file_that_another_record_still_uses(cupsy):
    saved = profile('视频接口')
    first, second = local(scope(saved), cupsy.add('key-a', 'one')), local(scope(saved), cupsy.add('key-a', 'two'), content=png('green'))
    task_db.get_db().execute('UPDATE provider_assets SET local_path = ? WHERE id = ?', (first['local_path'], second['id']))
    task_db.get_db().commit()
    assert application.app.test_client().post('/api/cupsy/assets/bulk-delete', json={'ids': [first['id']]}).json['success']
    assert Path(first['local_path']).is_file()


# ---- 失败记录、异常数据与列表延迟 ----

def test_failed_record_follows_the_usable_remote_asset(cupsy):
    saved = profile('视频接口')
    external_id = cupsy.add('key-a', 'late')
    asset = local(scope(saved), external_id, '角色.png', status='failed')
    task_db.update_provider_asset(asset['id'], error='轮询超时')
    client = application.app.test_client()
    entry = listed(client)['assets'][0]
    assert (entry['status'], entry['error'], entry['local']) == ('active', None, False)
    assert client.get(entry['content_url']).status_code == 200
    restored = client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]
    assert (restored['id'], restored['status'], restored['error']) == (asset['id'], 'active', None)
    assert task_db.claim_next_provider_asset('worker-test', 60) is None
    assert reference(client, saved, asset).status_code == 202


def test_usable_record_wins_over_a_newer_failed_one(cupsy):
    saved = profile('视频接口')
    external_id = cupsy.add('key-a', 'twice')
    good = local(scope(saved), external_id, '可用.png', content=png('red'))
    local('cupsy', external_id, '失败.png', status='failed', content=png('green'))
    entry = listed(application.app.test_client())['assets']
    assert [(a['id'], a['status']) for a in entry] == [(good['id'], 'active')]


def test_malformed_remote_items_are_skipped(cupsy):
    profile('视频接口')
    cupsy.add('key-a', 'good')
    for index, broken in enumerate(({'id': ['x']}, {'type': {}}, {'type': None}, {'id': None}, {'created_at': 'soon', 'size_bytes': 'big'})):
        cupsy.accounts['key-a'][f'broken{index}'] = {**cupsy.accounts['key-a']['asset_good'], 'id': f'asset_b{index}', **broken}
    cupsy.accounts['key-a']['text'] = 'not an object'
    page = listed(application.app.test_client())
    assert page['remote']['state'] == 'ok' and {a['id'] for a in page['assets']} == {'asset_good', 'asset_b4'}


def test_recently_ready_upload_is_not_reported_missing(cupsy):
    saved = profile('视频接口')
    cupsy.accounts['key-a'] = {}
    asset = local(scope(saved), 'asset_new')
    client = application.app.test_client()
    assert listed(client, refresh='1')['assets'][0]['remote_state'] == 'unknown'
    task_db.get_db().execute("UPDATE provider_assets SET updated_at='2026-01-01T00:00:00+00:00' WHERE id = ?", (asset['id'],))
    task_db.get_db().commit()
    assert listed(client)['assets'][0]['remote_state'] == 'absent'


def test_same_content_import_keeps_both_remote_assets_apart(cupsy):
    profile('视频接口')
    first, second = cupsy.add('key-a', 'one'), cupsy.add('key-a', 'two')
    client = application.app.test_client()
    records = [client.post('/api/cupsy/remote-assets/import', json={'external_ids': [i]}).json['assets'][i] for i in (first, second)]
    # 引用可以共用一条记录，页面据 external_asset_id 判断卡片仍是第二个素材，删除只影响第二个。
    assert records[0]['id'] == records[1]['id'] and records[1]['external_asset_id'] == first
    assert client.post('/api/cupsy/assets/bulk-delete', json={'external_ids': [second]}).json['deleted_ids'] == [second]
    assert list(cupsy.accounts['key-a']) == [first] and [a['id'] for a in listed(client)['assets']] == [records[0]['id']]


# ---- Cupsy 变慢 ----

@pytest.fixture
def slow(cupsy, monkeypatch):
    monkeypatch.setattr(library, 'PAGE_WAIT', 0.2)
    monkeypatch.setattr(library, 'ACTION_WAIT', 0.2)
    cupsy.gate = threading.Event()
    yield cupsy
    cupsy.gate.set()


def finished(condition, seconds=5):
    limit = time.monotonic() + seconds
    while not condition():
        assert time.monotonic() < limit, '后台读取没有结束'
        time.sleep(0.02)


def test_slow_account_answers_pending_then_updates_by_itself(slow):
    saved = profile('视频接口')
    slow.add('key-a', 'late')
    asset = local(scope(saved), 'asset_mine')
    client = application.app.test_client()
    started = time.monotonic()
    page = listed(client)
    assert time.monotonic() - started < 2 and page['remote']['state'] == 'pending'
    assert [a['id'] for a in page['assets']] == [asset['id']] and page['assets'][0]['remote_state'] == 'unknown'
    assert listed(client, refresh='1')['remote']['state'] == 'pending'
    slow.gate.set()
    finished(lambda: listed(client)['remote']['state'] == 'ok')
    assert listed(client)['total'] == 2 and slow.lists() == ['key-a']


def test_waiting_requests_never_occupy_every_thread(slow, monkeypatch):
    monkeypatch.setattr(library, 'PAGE_WAIT', 3)
    profile('视频接口')

    def ask(_):
        started = time.monotonic()
        with application.app.test_client() as client:
            assert listed(client)['remote']['state'] == 'pending'
        return time.monotonic() - started
    with ThreadPoolExecutor(8) as pool:
        waits = sorted(pool.map(ask, range(8)))
    assert sum(wait > 1 for wait in waits) == library.MAX_WAITERS and waits[4] < 1, waits


def test_slow_file_reports_pending_and_finishes_in_the_background(slow):
    profile('视频接口')
    external_id = slow.add('key-a', 'big')
    slow.gate.set()
    client = application.app.test_client()
    url = listed(client)['assets'][0]['content_url']
    slow.gate = threading.Event()
    assert client.post(f'/api/cupsy/remote-assets/{external_id}/prepare').status_code == 202
    waiting = client.get(url)
    assert waiting.status_code == 503 and waiting.json['pending'] and waiting.headers['Cache-Control'] == 'no-store'
    assert client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).status_code == 202
    assert task_db.list_cupsy_assets() == []
    slow.gate.set()
    finished(lambda: client.post(f'/api/cupsy/remote-assets/{external_id}/prepare').status_code == 200)
    assert client.get(url).data == png() and sum(u.endswith('/content') for u, _ in slow.calls) == 1


def test_unconfirmed_account_blocks_reference_and_delete_while_slow(slow):
    mine, other = profile('视频接口'), profile('他人', key='key-b', kind='image')
    foreign = local(scope(other), slow.add('key-b', 'foreign'))
    client = application.app.test_client()
    refused = reference(client, mine, foreign)
    assert refused.status_code == 502 and '未创建任务' in refused.json['error'] and task_count() == 0
    slow.add('key-a', 'web')
    result = client.post('/api/cupsy/assets/bulk-delete', json={'external_ids': ['asset_web']}).json
    assert result['failed'][0]['status'] == 503 and 'asset_web' in slow.accounts['key-a']


def test_dripping_responses_stop_at_the_deadline(cupsy, monkeypatch):
    profile('视频接口')
    monkeypatch.setattr(library, 'LIST_DEADLINE', 0.3)

    class Drip:
        def read1(self, *_a, **_k):
            time.sleep(0.05)
            return b' '

    def dripping(*_a, **_k):
        reply = Reply(payload={})
        reply.raw = Drip()
        return reply
    monkeypatch.setattr(library.HTTP_ONCE, 'get', dripping)
    started = time.monotonic()
    page = listed(application.app.test_client())
    assert time.monotonic() - started < 2 and '过慢' in page['remote']['accounts'][0]['error']


def test_legacy_record_of_another_account_is_refused_without_a_task(cupsy):
    mine = profile('视频接口')
    cupsy.accounts['key-a'] = {}
    legacy = local('cupsy', cupsy.add('key-z', 'theirs'))
    assert reference(application.app.test_client(), mine, legacy).status_code == 400 and task_count() == 0
    cupsy.accounts['key-a']['asset_theirs'] = cupsy.accounts['key-z']['asset_theirs']
    library.reset()
    assert reference(application.app.test_client(), mine, legacy).status_code == 202


def test_remote_routes_require_login(cupsy, monkeypatch):
    monkeypatch.setattr(application, 'AUTH_CONFIG', {'username': 'u', 'password': 'p'})
    client = application.app.test_client()
    for method, url in (('get', '/api/cupsy/assets'), ('get', '/api/cupsy/remote-assets/asset_a/content'),
                        ('get', '/api/cupsy/remote-assets/asset_a/thumbnail'), ('post', '/api/cupsy/remote-assets/import'),
                        ('post', '/api/cupsy/remote-assets/asset_a/prepare')):
        assert getattr(client, method)(url).status_code == 401
    assert cupsy.calls == []


# ---- 更换默认账户后的旧素材 ----

def legacy_video(client, asset):
    return client.post('/api/video/generate', json={
        'provider': 'cupsy', 'prompt': 'x', 'model': 'seedance-2.5', 'video_mode': 'reference', 'ratio': '16:9',
        'duration': 5, 'resolution': '720p', 'cupsy_assets': [{'id': asset['id'], 'role': 'reference_image'}]})


def test_old_upload_is_kept_and_not_referenced_after_the_default_account_changed(cupsy):
    base = base_profile('key-z')
    asset = local('cupsy', cupsy.add('key-z', 'old'))
    cupsy.accounts['key-a'] = {}
    renamed = profiles.save_profile({'revision': base['revision'], 'name': '改名'}, base['id'])
    client = application.app.test_client()
    # 只改名称，账户没变：照常引用，不需要读取列表。
    assert legacy_video(client, asset).status_code == 202 and cupsy.calls == []
    task_db.get_db().execute("UPDATE tasks SET status='failed'")
    task_db.get_db().commit()
    profiles.save_profile({'revision': renamed['revision'], 'api_key': 'key-a'}, base['id'])
    before = task_count()
    assert legacy_video(client, asset).status_code == 400 and task_count() == before
    refused = client.post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json['failed'][0]
    assert refused['status'] == 409 and '更换前' in refused['error']
    assert task_db.get_provider_asset(asset['id'])['deleted_at'] is None and Path(asset['local_path']).is_file()
    assert 'asset_old' in cupsy.accounts['key-z']


def legacy_audio(client, asset, **extra):
    return client.post('/api/audio/generate', json={
        'prompt': 'x', 'model': 'seed-audio-1.0', 'format': 'mp3', 'reference_mode': 'image', 'cupsy_assets': [asset['id']], **extra})


def test_old_upload_is_checked_against_the_default_audio_account(cupsy):
    """没有记录账户的旧素材在默认视频账户里，默认音频账户不同时不能直接当成自己的素材。"""
    base_profile('key-z')
    audio = base_profile('key-a', kind='audio')
    asset = local('cupsy', cupsy.add('key-z', 'old'))
    cupsy.accounts['key-a'] = {}
    client = application.app.test_client()
    assert legacy_audio(client, asset).status_code == 400 and task_count() == 0
    # 与明确选择同一配置的结果一致。
    assert legacy_audio(client, asset, profile_id=audio['id']).status_code == 400 and task_count() == 0
    # 视频账户自己的请求不受影响。
    assert legacy_video(client, asset).status_code == 202
    task_db.get_db().execute("UPDATE tasks SET status='failed'")
    task_db.get_db().commit()
    # 音频账户读不到时不猜测，也不创建任务。
    library.reset()
    cupsy.down.add('key-a')
    before = task_count()
    assert legacy_audio(client, asset).status_code == 502 and task_count() == before


def test_old_upload_needs_no_listing_when_audio_and_video_share_the_account(cupsy):
    base_profile('key-z')
    base_profile('key-z', kind='audio')
    asset = local('cupsy', cupsy.add('key-z', 'old'))
    assert legacy_audio(application.app.test_client(), asset).status_code == 202 and cupsy.calls == []


def test_old_upload_missing_from_an_unchanged_account_can_be_removed(cupsy):
    base_profile('key-a')
    cupsy.accounts['key-a'] = {}
    asset = local('cupsy', 'asset_gone')
    assert application.app.test_client().post('/api/cupsy/assets/bulk-delete', json={'ids': [asset['id']]}).json['success']


# ---- 远端很慢时 ----

def test_background_reads_never_delay_process_exit():
    """gunicorn 定期更换进程。旧进程若等待下载结束才退出，这段时间没有进程接受请求。"""
    code = ('import threading, cupsy_library as c\n'
            'started = threading.Barrier(12)\n'
            'for pool, count in ((c._list_pool, 4), (c._download_pool, 4), (c._thumbnail_pool, 3)):\n'
            '    for _ in range(count + 5):\n'
            '        pool.submit(lambda: (started.wait(), threading.Event().wait(60)))\n'
            'started.wait(20)\n'
            'print("busy", flush=True)\n')
    process = subprocess.Popen([sys.executable, '-c', code], cwd=Path(library.__file__).parent, stdout=subprocess.PIPE, text=True)
    try:
        assert process.stdout.readline() == 'busy\n'
        assert process.wait(5) == 0
    finally:
        process.kill()


def test_pool_threads_survive_errors_and_stay_within_the_limit():
    pool, seen = library.DaemonPool(2, 'test'), set()

    def work(index):
        seen.add(threading.get_ident())
        if index % 2:
            raise SystemExit(index)
        return index
    jobs = [pool.submit(work, index) for index in range(20)]
    assert [job.exception(5) is None for job in jobs] == [True, False] * 10 and len(seen) <= 2


def test_accounts_that_fail_at_different_times_still_reach_a_conclusion(cupsy, monkeypatch):
    profile('甲'), profile('乙', key='key-b', kind='image')
    scale = 20
    for name in ('PAGE_WAIT', 'LIST_TTL', 'FAILURE_TTL', 'RECHECK_AGE'):
        monkeypatch.setattr(library, name, getattr(library, name) / scale)

    def hang(*_, **__):
        time.sleep(10 / scale)
        raise requests.ReadTimeout('x')
    monkeypatch.setattr(library.HTTP_ONCE, 'get', hang)
    library._start_listing(library.current_accounts()[0])
    time.sleep(7 / scale)
    client = application.app.test_client()
    finished(lambda: listed(client)['remote']['state'] == 'unavailable', 60 / scale)


def test_a_read_that_never_ends_is_reported_as_a_failure(cupsy, monkeypatch):
    profile('视频接口')
    cupsy.add('key-a', 'one')
    cupsy.gate = threading.Event()
    monkeypatch.setattr(library, 'PAGE_WAIT', .05)
    client = application.app.test_client()
    try:
        assert listed(client)['remote']['state'] == 'pending'
        with monkeypatch.context() as patch:
            patch.setattr(library, 'LIST_DEADLINE', -library.LIST_TIMEOUT[1])
            page = listed(client)
        assert page['remote']['state'] == 'unavailable' and '响应过慢' in page['remote']['accounts'][0]['error']
    finally:
        cupsy.gate.set()
    finished(lambda: listed(client, refresh='1')['remote']['state'] == 'ok')


def test_bulk_delete_stops_at_its_time_limit(cupsy, monkeypatch):
    profile('视频接口')
    ids = [cupsy.add('key-a', f'd{index}') for index in range(4)]
    client = application.app.test_client()
    listed(client)
    remove = cupsy.delete

    def slow(*args, **kwargs):
        time.sleep(.2)
        return remove(*args, **kwargs)
    monkeypatch.setattr(application.HTTP, 'delete', slow)
    monkeypatch.setattr(application, 'CUPSY_BULK_DELETE_SECONDS', .3)
    result = client.post('/api/cupsy/assets/bulk-delete', json={'external_ids': ids}).json
    assert result['deleted_ids'] == ids[:2] and [item['status'] for item in result['failed']] == [503, 503]
    assert sorted(cupsy.accounts['key-a']) == ids[2:]


def test_simultaneous_deletes_do_not_queue_on_request_threads(cupsy, monkeypatch):
    profile('视频接口')
    ids = [cupsy.add('key-a', f's{index}') for index in range(4)]
    listed(application.app.test_client())
    remove, gate = cupsy.delete, threading.Event()

    def held(*args, **kwargs):
        gate.wait(10)
        return remove(*args, **kwargs)
    monkeypatch.setattr(application.HTTP, 'delete', held)

    def send(external_id):
        return application.app.test_client().post('/api/cupsy/assets/bulk-delete', json={'external_ids': [external_id]}).json
    with ThreadPoolExecutor(4) as pool:
        jobs = [pool.submit(send, external_id) for external_id in ids]
        finished(lambda: sum(job.done() for job in jobs) == 2)
        refused = [job.result()['failed'][0] for job in jobs if job.done()]
        gate.set()
        results = [job.result() for job in jobs]
    assert all(item['status'] == 503 and '其他删除' in item['error'] for item in refused)
    assert sum(result['success'] for result in results) == 2 and len(cupsy.accounts['key-a']) == 2


def test_a_cover_being_written_is_never_taken_for_the_file_itself(cupsy, monkeypatch):
    """封面编码期间目录里有临时文件。预览、下载和引用仍须得到原文件，两个素材不能串到同一条记录。"""
    profile('视频接口')
    content = {cupsy.add('key-a', name, content=png(color, (900, 700))): png(color, (900, 700))
               for name, color in (('n1', 'green'), ('n2', 'red'))}
    client, save = application.app.test_client(), Image.Image.save
    listed(client)
    # 封面按路径共用几把锁，两张同时编码可能互相等待，所以逐个处理。
    for external_id, original in content.items():
        writing, go = threading.Event(), threading.Event()

        def held(self, target, *args, **kwargs):
            if '.thumb.webp.' in str(target):
                Path(target).touch()
                writing.set()
                go.wait(10)
            return save(self, target, *args, **kwargs)
        monkeypatch.setattr(Image.Image, 'save', held)
        thumbnail = f'/api/cupsy/remote-assets/{external_id}/thumbnail'
        client.get(thumbnail)
        try:
            assert writing.wait(5)
            assert client.get(f'/api/cupsy/remote-assets/{external_id}/content').data == original
            asset = client.post('/api/cupsy/remote-assets/import', json={'external_ids': [external_id]}).json['assets'][external_id]
            row = task_db.get_provider_asset(asset['id'])
            assert row['external_asset_id'] == external_id and Path(row['local_path']).read_bytes() == original
            assert row['sha256'] == hashlib.sha256(original).hexdigest()
        finally:
            go.set()
        finished(lambda: client.get(thumbnail).status_code == 200)
