"""半个表情（单个 UTF-16 代理字符）无法存入数据库：写接口返回 400 并说明原因，不留下任何内容。"""
import io
import json

import pytest
from PIL import Image

import app as application
import tasks as task_db
from request_utils import encodable

HALF, MEDIA = '雨夜\ud83d', '/api/canvas/media'


@pytest.fixture
def client():
    return application.app.test_client()


def send(client, method, url, payload):
    # 浏览器的写法：JSON 里是 \\ud83d 转义。
    return client.open(url, method=method, data=json.dumps(payload).encode('ascii'), content_type='application/json')


def rows():
    db = task_db.get_db()
    return {table: [tuple(row) for row in db.execute(f'SELECT * FROM {table}')] for table in (
        'characters', 'canvas_group_templates', 'media_folders', 'media_groups', 'media', 'prompts', 'favorite_groups', 'workspace_state')}


def template(name='模板', group='组', **node):
    return {'name': name, 'include_prompts': True, 'payload': {'groupTitle': group, 'edges': [], 'nodes': [
        {'type': 'image', 'title': '画面', 'text': '', 'dx': 0, 'dy': 0, 'params': {}, **node}]}}


def test_half_an_emoji_is_refused_everywhere_and_stores_nothing(client):
    character = send(client, 'POST', '/api/characters', {'name': '林默'}).json['character']['id']
    folder = send(client, 'POST', MEDIA + '/folders', {'title': '夹子'}).json['folder']['id']
    picture = io.BytesIO()
    Image.new('RGB', (8, 8), (1, 2, 3)).save(picture, 'PNG')
    picture.seek(0)
    media = client.post(MEDIA, data={'file': (picture, 'a.png')}, content_type='multipart/form-data').json['media']['id']
    group = send(client, 'POST', MEDIA + '/groups', {'title': '组', 'media_ids': [media]}).json['group']['id']
    prompt = send(client, 'POST', '/api/prompts', {'text': '提示'}).json['prompt']['id']
    favorite = send(client, 'POST', '/api/favorite-groups', {'name': '收藏'}).json['group']['id']
    assert send(client, 'POST', '/api/canvas/templates', template()).status_code == 201
    before = rows()
    for method, url, payload, where in (
            ('POST', '/api/characters', {'name': HALF}, '名称'),
            ('POST', '/api/characters', {'name': '小雨', 'description': HALF}, '描述'),
            ('PATCH', f'/api/characters/{character}', {'name': HALF}, '名称'),
            ('PATCH', f'/api/characters/{character}', {'description': HALF}, '描述'),
            ('POST', '/api/canvas/templates', template(name=HALF), '名称'),
            ('POST', '/api/canvas/templates', template(group=HALF), '模板内容'),
            ('POST', '/api/canvas/templates', template(title=HALF), '模板内容'),
            ('POST', '/api/canvas/templates', template(text=HALF), '模板内容'),
            ('POST', MEDIA + '/folders', {'title': HALF}, '标题'),
            ('PATCH', f'{MEDIA}/folders/{folder}', {'title': HALF}, '标题'),
            ('POST', MEDIA + '/groups', {'title': HALF, 'media_ids': [media]}, '标题'),
            ('PATCH', f'{MEDIA}/groups/{group}', {'title': HALF}, '标题'),
            ('PATCH', f'{MEDIA}/{media}', {'name': HALF}, '名称'),
            ('POST', '/api/prompts', {'text': HALF}, '提示词'),
            ('PUT', f'/api/prompts/{prompt}', {'text': HALF}, '提示词'),
            ('POST', '/api/favorite-groups', {'name': HALF}, '分组名称'),
            ('PATCH', f'/api/favorite-groups/{favorite}', {'name': HALF}, '分组名称'),
            ('PUT', '/api/workspace/state/img_tabs', {'value': [{'prompt': HALF}]}, '表单')):
        response = send(client, method, url, payload)
        assert response.status_code == 400, (method, url, response.status_code)
        assert response.json['error'].startswith(f'{where}含有无法保存的字符'), response.json
    assert rows() == before


def test_whole_emoji_are_still_stored(client):
    for url, payload, name in (('/api/characters', {'name': '小雨😀', 'description': '👩‍🚀'}, 'character'),
                               ('/api/canvas/templates', template(name='雨夜😀', group='组👩‍🚀', text='𠮷野家'), 'template'),
                               (MEDIA + '/folders', {'title': '夜景😀'}, 'folder'),
                               ('/api/favorite-groups', {'name': '精选😀'}, 'group')):
        response = send(client, 'POST', url, payload)
        assert response.status_code == 201, (url, response.json)
        assert '😀' in (response.json[name].get('name') or response.json[name].get('title'))
    assert send(client, 'PUT', '/api/workspace/state/img_tabs', {'value': [{'prompt': '夜😀'}]}).status_code == 200


def test_a_deeply_nested_value_is_left_to_the_validation_of_its_route(client):
    nested = value = []
    for _ in range(900):
        value.append([])
        value = value[0]
    assert encodable(nested)
    payload = template()
    payload['payload']['nodes'] = nested
    assert send(client, 'POST', '/api/canvas/templates', payload).status_code == 400
