import base64
import hashlib
import io
import json
import os
import zipfile

from flask import jsonify
from PIL import Image
import pytest
import requests
from werkzeug.datastructures import FileStorage

import app as application
import storage
import tasks as task_db
import worker as generation_worker


def _png_data_url():
    buffer = io.BytesIO()
    Image.new('RGB', (2, 2), (20, 40, 60)).save(buffer, format='PNG')
    return 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode()


def _png_bytes():
    return base64.b64decode(_png_data_url().split(',', 1)[1])


def _rgba_png_bytes(size=(2, 2)):
    buffer = io.BytesIO()
    image = Image.new('RGBA', size, (20, 40, 60, 255))
    image.putpixel((1, 0), (100, 120, 140, 64))
    image.save(buffer, format='PNG')
    return buffer.getvalue()


def test_uploaded_image_normalization_preserves_png_alpha(tmp_path):
    target = tmp_path / 'reference.png'
    upload = FileStorage(
        stream=io.BytesIO(_rgba_png_bytes()),
        filename='transparent-reference.png',
        content_type='image/png',
    )

    storage.save_uploaded_image(upload, str(target))

    with Image.open(target) as image:
        assert image.mode == 'RGBA'
        assert image.getpixel((1, 0))[3] == 64


def test_seedream_transparent_background_requires_one_alpha_png(monkeypatch):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key', 'endpoint': 'https://provider.invalid', 'model': 'test-model',
    })
    client = application.app.test_client()
    alpha_upload = client.post('/api/workspace/assets/img_tabs', data={
        'file': (io.BytesIO(_rgba_png_bytes()), 'alpha.png'),
    }).get_json()['asset']

    invalid_format = client.post('/api/generate', json={
        'prompt': 'transparent object', 'provider': 'ark', 'aspect_ratio': '1:1',
        'resolution': '1K', 'output_format': 'jpeg', 'background': 'transparent',
        'image_urls': [alpha_upload['url']],
    })
    assert invalid_format.status_code == 400
    assert 'PNG' in invalid_format.get_json()['error']

    valid = client.post('/api/generate', json={
        'prompt': 'transparent object', 'provider': 'ark', 'aspect_ratio': '1:1',
        'resolution': '1K', 'output_format': 'png', 'background': 'transparent',
        'image_urls': [alpha_upload['url']],
    })
    assert valid.status_code == 202
    valid_task_id = valid.get_json()['task_id']
    assert task_db.get_task(valid_task_id)['params']['background'] == 'transparent'

    observed = {}
    def fake_generate(*args, **_kwargs):
        observed['background'] = args[10]
        return {'success': True, 'images': [_png_data_url()]}, 200

    monkeypatch.setattr(application, '_generate_ark_image', fake_generate)
    assert task_db.claim_next_task('transparent-worker')['id'] == valid_task_id
    with application.app.app_context():
        _payload, status = application.execute_image_task(valid_task_id)
    assert status == 200
    assert observed['background'] == 'transparent'

    no_alpha = client.post('/api/workspace/assets/img_tabs', data={
        'file': (io.BytesIO(_png_bytes()), 'opaque.png'),
    }).get_json()['asset']
    rejected = client.post('/api/generate', json={
        'prompt': 'transparent object', 'provider': 'ark', 'aspect_ratio': '1:1',
        'resolution': '1K', 'output_format': 'png', 'background': 'transparent',
        'image_urls': [no_alpha['url']],
    })
    assert rejected.status_code == 400
    assert 'Alpha' in rejected.get_json()['error']


def test_layer_studio_project_decomposes_and_persists_document(monkeypatch):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key', 'endpoint': 'https://provider.invalid', 'model': 'test-model',
    })
    client = application.app.test_client()
    created = client.post('/api/layer/projects', data={
        'image': (io.BytesIO(_rgba_png_bytes((512, 512))), 'composition.png'),
        'prompt': 'separate foreground and background',
        'size': 'auto',
    })
    assert created.status_code == 202
    project_id = created.get_json()['project_id']
    task_id = created.get_json()['task_id']
    assert task_db.claim_next_task('layer-worker')['id'] == task_id

    layer_url = 'data:image/png;base64,' + base64.b64encode(_rgba_png_bytes()).decode()

    def fake_generate(*_args, **kwargs):
        assert kwargs['layer_decomposition'] is True
        return {
            'success': True,
            'images': [_png_data_url(), layer_url],
            'items': [
                {'data_url': _png_data_url(), 'z_index': 0, 'name': 'Base', 'size': '512x512', 'output_format': 'png'},
                {
                    'data_url': layer_url, 'z_index': 1, 'name': 'Subject',
                    'description': 'foreground subject', 'size': '256x384', 'output_format': 'png',
                    'bounding_box': {'absolute': [64, 32, 320, 416], 'normalized': [125, 63, 625, 813]},
                },
            ],
            'source_urls': ['https://media.invalid/base.png', 'https://media.invalid/layer.png'],
        }, 200

    monkeypatch.setattr(application, '_generate_ark_image', fake_generate)
    with application.app.app_context():
        payload, status = application.execute_layer_task(task_id)
    assert status == 200
    assert payload['success'] is True

    project = client.get(f'/api/layer/projects/{project_id}').get_json()['project']
    assert len(project['revisions']) == 1
    assert [layer['name'] for layer in project['document']['layers']] == ['Base', 'Subject']
    subject = project['document']['layers'][1]
    assert [subject['x'], subject['y'], subject['display_width'], subject['display_height']] == [64, 32, 256, 384]
    assert subject['bounding_box']['normalized'] == [125, 63, 625, 813]

    archive = client.get(f'/api/layer/projects/{project_id}/layers.zip')
    assert archive.status_code == 200
    with zipfile.ZipFile(io.BytesIO(archive.data)) as bundle:
        assert 'manifest.json' in bundle.namelist()
        manifest = json.loads(bundle.read('manifest.json'))
        assert [layer['name'] for layer in manifest['layers']] == ['Base', 'Subject']

    changed_document = project['document']
    changed_document['layers'][1]['x'] = 999
    saved = client.put(f'/api/layer/projects/{project_id}', json={
        'document': changed_document,
        'revision': project['document_revision'],
    })
    assert saved.status_code == 200
    restored = client.post(
        f'/api/layer/projects/{project_id}/revisions/{project["revisions"][0]["id"]}/restore'
    )
    assert restored.status_code == 200
    assert restored.get_json()['project']['document']['layers'][1]['x'] == 64

    source_path = task_db.get_layer_project(project_id)['source_path']
    deleted = client.delete(f'/api/layer/projects/{project_id}')
    assert deleted.status_code == 200
    assert task_db.get_layer_project(project_id) is None
    assert task_db.get_task(task_id) is None
    assert not os.path.exists(source_path)


def test_seedream_pro_accepts_auto_and_bounded_custom_sizes(monkeypatch):
    assert application.resolve_seedream_pro_size('auto', '2K') == '2K'
    assert application.resolve_seedream_pro_size('custom', '1K', 2048, 1024) == '2048x1024'
    assert application.resolve_seedream_pro_size('16:9', '2K') == '2816x1584'

    invalid_sizes = [
        (2040, 1024, '16 的倍数'),
        (512, 512, '总像素'),
        (4352, 256, '宽高比'),
    ]
    for width, height, message in invalid_sizes:
        with pytest.raises(ValueError, match=message):
            application.resolve_seedream_pro_size('custom', '1K', width, height)

    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
    })
    client = application.app.test_client()
    custom = client.post('/api/generate', json={
        'prompt': 'custom dimensions',
        'provider': 'ark',
        'aspect_ratio': 'custom',
        'resolution': '1K',
        'custom_width': 2048,
        'custom_height': 1024,
    })
    assert custom.status_code == 202
    custom_params = task_db.get_task(custom.get_json()['task_id'])['params']
    assert custom_params['size'] == '2048x1024'
    assert custom_params['custom_width'] == 2048
    assert custom_params['custom_height'] == 1024
    assert 'resolution' not in custom_params

    automatic = client.post('/api/generate', json={
        'prompt': 'automatic dimensions',
        'provider': 'ark',
        'aspect_ratio': 'auto',
        'resolution': '2K',
    })
    assert automatic.status_code == 202
    automatic_params = task_db.get_task(automatic.get_json()['task_id'])['params']
    assert automatic_params['size'] == '2K'
    assert 'custom_width' not in automatic_params

    invalid = client.post('/api/generate', json={
        'prompt': 'invalid dimensions',
        'provider': 'ark',
        'aspect_ratio': 'custom',
        'resolution': '1K',
        'custom_width': 512,
        'custom_height': 512,
    })
    assert invalid.status_code == 400
    assert '总像素' in invalid.get_json()['error']


def test_image_generation_is_queued_and_result_is_lightweight(monkeypatch):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
    })

    def fake_generate(*_args, **_kwargs):
        return jsonify({
            'success': True,
            'images': [_png_data_url()],
            'source_urls': ['https://media.invalid/generated.png'],
            'thinking': 'done',
        })

    monkeypatch.setattr(application, '_generate_ark_image', fake_generate)
    client = application.app.test_client()
    response = client.post('/api/generate', json={
        'prompt': 'test',
        'provider': 'ark',
        'aspect_ratio': '1:1',
        'resolution': '1K',
    })
    assert response.status_code == 202
    task_id = response.get_json()['task_id']

    claimed = task_db.claim_next_task('test-worker')
    assert claimed['id'] == task_id
    with application.app.app_context():
        payload, status_code = application.execute_image_task(task_id)

    assert status_code == 200
    assert payload['images'] == [f'/api/tasks/{task_id}/file/image_0.png']
    task = task_db.get_task(task_id)
    assert task['status'] == 'succeeded'
    assert 'prompt_optimization' not in task['params']
    assert 'images' not in task['result']
    assert task['result']['local_images'] == payload['images']
    assert task['result']['local_thumbnails'] == [f'/api/tasks/{task_id}/file/thumb_0.webp']
    assert task['result']['source_urls'] == ['https://media.invalid/generated.png']
    assert os.path.isfile(os.path.join(task['output_dir'], 'image_0.png'))
    thumbnail_path = os.path.join(task['output_dir'], 'thumb_0.webp')
    assert os.path.isfile(thumbnail_path)
    with Image.open(thumbnail_path) as thumbnail:
        assert thumbnail.format == 'WEBP'
        assert max(thumbnail.size) <= 512
    assets = task_db.list_assets(task_id)
    assert [asset['kind'] for asset in assets] == ['output_image', 'output_thumbnail']

    media = client.get(task['result']['local_images'][0])
    assert media.status_code == 200
    assert media.cache_control.public is True
    assert media.cache_control.immutable is True
    assert media.cache_control.max_age == 31536000


def test_image_reference_files_keep_numeric_material_order(monkeypatch):
    task_id = task_db.create_task(
        'image', 'ordered references',
        {'provider': 'ark', 'aspect_ratio': '1:1', 'resolution': '1K'},
        provider='ark',
    )
    output_dir = storage.task_output_dir('image', task_id)
    task_db.update_task(task_id, output_dir=output_dir)
    for index in range(12):
        path = os.path.join(output_dir, f'ref_{index}.png')
        with open(path, 'wb') as handle:
            handle.write(str(index).encode())
        storage.register_file(task_id, 'input_image', path, 'image/png')

    observed_order = []

    def fake_generate(_prompt, _ratio, _resolution, parts, *_args, **_kwargs):
        observed_order.extend(
            base64.b64decode(part['inlineData']['data']).decode()
            for part in parts if 'inlineData' in part
        )
        return jsonify({'success': True, 'images': [_png_data_url()]})

    monkeypatch.setattr(application, '_generate_ark_image', fake_generate)
    task_db.claim_next_task('ordered-reference-worker')
    with application.app.app_context():
        _payload, status_code = application.execute_image_task(task_id)

    assert status_code == 200
    assert observed_order == [str(index) for index in range(12)]


def test_workspace_upload_is_reused_by_image_task(monkeypatch):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
    })
    client = application.app.test_client()

    upload = client.post('/api/workspace/assets/img_tabs', data={
        'file': (io.BytesIO(_rgba_png_bytes()), 'reference.png'),
    })
    assert upload.status_code == 201
    asset = upload.get_json()['asset']
    assert asset['url'].startswith('/api/workspace/assets/img_tabs/')
    assert asset['mime_type'] == 'image/png'
    stored_workspace_path = storage.resolve_workspace_asset_url('img_tabs', asset['url'])
    with Image.open(io.BytesIO(client.get(asset['url']).data)) as image:
        assert image.size == (2, 2)
        assert image.mode == 'RGBA'
        assert image.getpixel((1, 0))[3] == 64

    response = client.post('/api/generate', json={
        'prompt': 'reuse workspace reference',
        'provider': 'ark',
        'aspect_ratio': '1:1',
        'resolution': '1K',
        'image_urls': [asset['url']],
    })
    assert response.status_code == 202
    task_id = response.get_json()['task_id']
    reference_url = f'/api/tasks/{task_id}/file/ref_0.png'
    detail_task = client.get(f'/api/tasks/{task_id}').get_json()['task']
    assert detail_task['status'] == 'pending'
    assert detail_task['result']['local_refs'] == [reference_url]
    listed_task = next(
        task for task in client.get('/api/tasks?type=image').get_json()['tasks']
        if task['id'] == task_id
    )
    assert listed_task['summary'] is True
    assert 'local_refs' not in (listed_task.get('result') or {})
    assert client.get(reference_url).status_code == 200

    input_assets = [asset for asset in task_db.list_assets(task_id) if asset['kind'] == 'input_image']
    assert len(input_assets) == 1
    assert os.stat(input_assets[0]['path']).st_ino == os.stat(stored_workspace_path).st_ino
    with Image.open(input_assets[0]['path']) as image:
        assert image.size == (2, 2)
        assert image.mode == 'RGBA'
        assert image.getpixel((1, 0))[3] == 64


def test_png_download_embeds_only_reusable_generation_metadata():
    task_id = task_db.create_task(
        'image', '带有细节的测试 Prompt', {
            'aspect_ratio': '9:16',
            'resolution': '2K',
            'output_format': 'png',
            'watermark': False,
            'provider': 'ark',
            'model': 'private-model-name',
            'session_id': 'private-session',
            'api_key': 'private-key',
        },
        provider='ark',
    )
    output_dir = storage.task_output_dir('image', task_id)
    path = os.path.join(output_dir, 'image_0.png')
    with open(path, 'wb') as handle:
        handle.write(_png_bytes())
    original_digest = hashlib.sha256(_png_bytes()).hexdigest()
    storage.register_file(task_id, 'output_image', path, 'image/png')
    task_db.complete_task(task_id, {'local_images': [f'/api/tasks/{task_id}/file/image_0.png']}, output_dir)

    client = application.app.test_client()
    response = client.get(f'/api/tasks/{task_id}/download/image_0.png')

    assert response.status_code == 200
    assert response.headers['Content-Disposition'].startswith(
        f'attachment; filename="ink-traces-image-task-{task_id}-'
    )
    assert response.headers['Content-Disposition'].endswith('-output-01.png"')
    with Image.open(io.BytesIO(response.data)) as image:
        embedded = json.loads(image.text['ink_traces'])
        readable = image.text['parameters']
        assert image.size == (2, 2)
    assert embedded == {
        'schema': 'ink-traces/png-info/v1',
        'prompt': '带有细节的测试 Prompt',
        'params': {
            'aspect_ratio': '9:16',
            'resolution': '2K',
            'output_format': 'png',
            'watermark': False,
        },
    }
    assert 'provider' not in readable
    assert 'private-model-name' not in readable

    raw = client.get(f'/api/tasks/{task_id}/download/image_0.png?raw=1')
    assert raw.status_code == 200
    assert raw.headers['Content-Disposition'].rstrip('"').endswith('-output-01-original.png')
    assert hashlib.sha256(raw.data).hexdigest() == original_digest
    with Image.open(io.BytesIO(raw.data)) as image:
        assert 'ink_traces' not in image.text
        assert 'parameters' not in image.text

    inline = client.get(f'/api/tasks/{task_id}/file/image_0.png?png_info=1')
    assert inline.status_code == 200
    assert inline.headers['Content-Disposition'].startswith(
        f'inline; filename="ink-traces-image-task-{task_id}-'
    )
    assert inline.headers['Content-Disposition'].endswith('-output-01.png"')
    with Image.open(io.BytesIO(inline.data)) as image:
        assert json.loads(image.text['ink_traces']) == embedded

    with open(path, 'rb') as handle:
        assert hashlib.sha256(handle.read()).hexdigest() == original_digest

    info = client.post('/api/png-info', data={
        'file': (io.BytesIO(response.data), 'metadata-image.png'),
    })
    assert info.status_code == 200
    payload = info.get_json()
    assert payload['metadata']['source'] == 'ink_traces'
    assert payload['metadata']['prompt'] == '带有细节的测试 Prompt'
    assert payload['metadata']['params']['aspect_ratio'] == '9:16'
    assert payload['image']['width'] == 2
    assert payload['image']['height'] == 2

def test_image_task_rejects_non_workspace_reference_url(monkeypatch):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
    })
    response = application.app.test_client().post('/api/generate', json={
        'prompt': 'invalid reference',
        'provider': 'ark',
        'aspect_ratio': '1:1',
        'resolution': '1K',
        'image_urls': ['https://example.com/reference.png'],
    })

    assert response.status_code == 400
    assert '不属于当前工作区' in response.get_json()['error']


def test_running_image_cancellation_discards_provider_result(monkeypatch):
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
    })
    task_id = task_db.create_task(
        'image', 'cancel me',
        {'provider': 'ark', 'aspect_ratio': '1:1', 'resolution': '1K'},
        provider='ark',
    )
    task_db.update_task(task_id, output_dir=storage.task_output_dir('image', task_id))
    task_db.claim_next_task('worker-a')

    def fake_generate(*_args, **_kwargs):
        assert task_db.request_task_cancel(task_id) == 'cancel_requested'
        return jsonify({'success': True, 'images': [_png_data_url()]})

    monkeypatch.setattr(application, '_generate_ark_image', fake_generate)
    with application.app.app_context():
        payload, status_code = application.execute_image_task(task_id)

    assert status_code == 409
    assert payload['cancelled'] is True
    task = task_db.get_task(task_id)
    assert task['status'] == 'cancelled'
    assert task['result'] is None
    assert task_db.list_assets(task_id) == []


def test_failed_image_retry_clones_reference_inputs():
    source_id = task_db.create_task(
        'image', 'retry me',
        {'provider': 'ark', 'aspect_ratio': '1:1', 'resolution': '1K'},
        provider='ark', status='failed',
    )
    source_dir = storage.task_output_dir('image', source_id)
    reference = os.path.join(source_dir, 'ref_0.png')
    with open(reference, 'wb') as handle:
        handle.write(base64.b64decode(_png_data_url().split(',', 1)[1]))
    storage.register_file(source_id, 'input_image', reference, 'image/png')

    response = application.app.test_client().post(f'/api/tasks/{source_id}/retry')
    assert response.status_code == 202
    retry_id = response.get_json()['task_id']
    retried = task_db.get_task(retry_id)
    assert retried['status'] == 'pending'
    assert retried['retry_of'] == source_id
    assets = task_db.list_assets(retry_id)
    assert len(assets) == 1
    assert assets[0]['kind'] == 'input_image'
    assert os.path.isfile(assets[0]['path'])


def test_ark_read_timeout_is_longer_and_not_retryable(monkeypatch):
    observed = {}

    def fake_post(_url, **kwargs):
        observed['timeout'] = kwargs['timeout']
        raise requests.exceptions.ReadTimeout('provider still processing')

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    provider = {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
        'upload_timeout_seconds': 123,
        'request_timeout_seconds': 321,
    }

    with application.app.app_context():
        response = application._generate_ark_image(
            'test', '1:1', '1K', [{'text': 'test'}], provider_config=provider
        )
        payload, status_code = application._response_payload(response)

    assert observed['timeout'] == (123, 321)
    assert status_code == 504
    assert payload['error_type'] == 'upstream_timeout'
    assert payload['retryable'] is False
    assert payload['result_unknown'] is True


def test_ark_write_timeout_is_reported_as_ambiguous_and_not_retryable(monkeypatch):
    observed = {}

    def fake_post(_url, **kwargs):
        observed['timeout'] = kwargs['timeout']
        raise requests.exceptions.ConnectionError(
            "('Connection aborted.', TimeoutError('The write operation timed out'))"
        )

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    provider = {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
        'upload_timeout_seconds': 135,
        'request_timeout_seconds': 360,
    }

    with application.app.app_context():
        response = application._generate_ark_image(
            'test', '1:1', '1K', [{'text': 'test'}], provider_config=provider
        )
        payload, status_code = application._response_payload(response)

    assert observed['timeout'] == (135, 360)
    assert status_code == 504
    assert payload['error_type'] == 'upload_timeout'
    assert payload['retryable'] is False
    assert payload['result_unknown'] is True


def test_ark_request_omits_prompt_optimization(monkeypatch):
    observed = {}

    def fake_post(_url, **kwargs):
        observed['body'] = kwargs['json']
        return FakeResponse(payload={
            'data': [{'url': 'https://media.invalid/generated.png', 'output_format': 'png'}],
        })

    def fake_get(url, **kwargs):
        observed['download_url'] = url
        observed['download_timeout'] = kwargs['timeout']
        return FakeResponse(content=_png_bytes(), headers={'Content-Type': 'image/png'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    provider = {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
        'model': 'test-model',
    }

    with application.app.app_context():
        response = application._generate_ark_image(
            'test', '1:1', '1K', [{'text': 'test'}], provider_config=provider
        )
        payload, status_code = application._response_payload(response)

    assert status_code == 200
    assert payload['success'] is True
    assert 'optimize_prompt_options' not in observed['body']
    assert observed['body']['response_format'] == 'url'
    assert observed['download_url'] == 'https://media.invalid/generated.png'
    assert observed['download_timeout'] == (10, application.DOWNLOAD_TIMEOUT)
    assert payload['source_urls'] == ['https://media.invalid/generated.png']

    with application.app.app_context():
        application._generate_ark_image(
            'test', 'auto', '2K', [{'text': 'test'}], provider_config=provider,
        )
    assert observed['body']['size'] == '2K'

    with application.app.app_context():
        application._generate_ark_image(
            'test', 'custom', '1K', [{'text': 'test'}], provider_config=provider,
            custom_width=2048, custom_height=1024,
        )
    assert observed['body']['size'] == '2048x1024'


def test_worker_does_not_replay_ambiguous_ark_timeout(monkeypatch):
    rescheduled = []
    monkeypatch.setattr(
        application,
        'execute_image_task',
        lambda _task_id: ({'success': False, 'retryable': False, 'error': 'unknown'}, 504),
    )
    monkeypatch.setattr(task_db, 'reschedule_task', lambda *args, **kwargs: rescheduled.append((args, kwargs)))

    generation_worker.Worker()._process_image({
        'id': 99,
        'type': 'image',
        'provider': 'ark',
        'attempt_count': 1,
    })

    assert rescheduled == []


class FakeResponse:
    def __init__(self, status_code=200, payload=None, content=b'', headers=None):
        self.status_code = status_code
        self._payload = payload or {}
        self.content = content
        self.headers = headers or {}
        self.text = 'payload' if payload is not None else ''

    def json(self):
        return self._payload

    def iter_content(self, chunk_size=None):
        yield self.content

    def __enter__(self):
        return self

    def __exit__(self, *_args):
        return False


def test_unknown_image_provider_is_rejected_without_fallback(monkeypatch):
    posts = []
    monkeypatch.setattr(application.HTTP, 'post', lambda *a, **k: posts.append(a) or FakeResponse(payload={}))
    client = application.app.test_client()
    before = task_db.list_task_ids()

    response = client.post('/api/generate', json={
        'provider': 'acme', 'prompt': 'unsupported', 'aspect_ratio': '1:1', 'resolution': '1K',
    })
    assert response.status_code == 400 and '未知 provider' in response.get_json()['error']
    switched = client.post('/api/provider', json={'provider': 'acme'})
    assert switched.status_code == 400
    assert task_db.list_task_ids() == before and posts == []

    # Model selection and in-memory chat session endpoints do not exist.
    assert client.get('/api/model').status_code in {404, 405}
    assert client.post('/api/model', json={'model': 'any-model'}).status_code in {404, 405}
    assert client.post('/api/chat/session').status_code in {404, 405}
    assert set(application.API_PROVIDERS) == {'ark', 'cupsy'}


def test_retired_provider_and_generation_endpoints_are_unavailable():
    client = application.app.test_client()

    assert client.post('/api/generate/text-to-image', json={'prompt': 'test'}).status_code in {404, 405}
    assert client.post('/api/generate/image-to-image', json={'prompt': 'test'}).status_code in {404, 405}
    assert client.get('/api/video/task?task_id=retired').status_code == 404
    assert client.post('/api/video/provider', json={'provider': 'ark'}).status_code == 405

    image_providers = client.get('/api/provider').get_json()['providers']
    assert set(image_providers) == {'ark', 'cupsy'}
    assert client.post('/api/provider', json={'provider': 'vertex'}).status_code == 400
    assert client.post('/api/provider', json={'provider': 'ai_studio'}).status_code == 400

    response = client.post('/api/video/generate', json={
        'provider': 'jiekou',
        'prompt': 'test',
    })
    assert response.status_code == 400
    assert '不支持的视频 provider' in response.get_json()['error']


def test_cupsy_asset_lifecycle_uses_signed_local_source(monkeypatch):
    assert application._cupsy_source_ready({'source_base_url': 'http://203.0.113.10:5000'})
    assert application._cupsy_source_ready({'source_base_url': 'https://203.0.113.10'})
    assert not application._cupsy_source_ready({'source_base_url': ''})
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-test-key',
        'endpoint': 'https://cupsy.invalid',
        'model': 'seedance-2.5',
        'source_base_url': 'https://studio.example',
        'asset_token_ttl_seconds': 3600,
    })
    client = application.app.test_client()
    response = client.post('/api/cupsy/assets', data={
        'file': (io.BytesIO(_png_bytes()), 'reference.png'),
    }, content_type='multipart/form-data')
    assert response.status_code == 202
    asset_id = response.get_json()['asset']['id']
    asset = task_db.get_provider_asset(asset_id)
    assert asset['status'] == 'pending'

    observed = {}
    def fake_post(url, **kwargs):
        observed['url'] = url
        observed['body'] = kwargs['json']
        return FakeResponse(status_code=202, payload={
            'id': 'asset_remote_1', 'asset_uri': 'asset://asset_remote_1', 'status': 'pending',
        })

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    assert application.process_cupsy_asset_once(asset_id)['state'] == 'pending'
    assert observed['body']['type'] == 'image'
    source_path = observed['body']['source_url'].split('https://studio.example', 1)[1]
    source = client.get(source_path)
    assert source.status_code == 200
    assert source.data == _png_bytes()

    monkeypatch.setattr(application.HTTP, 'get', lambda *_args, **_kwargs: FakeResponse(payload={
        'id': 'asset_remote_1', 'asset_uri': 'asset://asset_remote_1',
        'status': 'active', 'usable': True, 'mime_type': 'image/png',
    }))
    assert application.process_cupsy_asset_once(asset_id)['state'] == 'active'
    assert task_db.get_provider_asset(asset_id)['status'] == 'active'
    monkeypatch.setattr(
        application.HTTP, 'delete',
        lambda *_args, **_kwargs: FakeResponse(status_code=200, payload={'status': 'deleted'}),
    )
    deleted = client.delete(f'/api/cupsy/assets/{asset_id}')
    assert deleted.status_code == 200
    assert task_db.get_provider_asset(asset_id)['status'] == 'deleted'


def test_cupsy_bulk_delete_reports_partial_results(monkeypatch):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-test-key',
        'endpoint': 'https://cupsy.invalid',
        'source_base_url': 'https://studio.example',
    })
    assets = []
    for index, name in enumerate(('deletable.png', 'in-use.png')):
        path = os.path.join(storage.WORKSPACE_ASSET_DIR, name)
        with open(path, 'wb') as handle:
            handle.write(_png_bytes())
        asset = task_db.create_provider_asset(
            'cupsy', 'image', hashlib.sha256(name.encode()).hexdigest(), name,
            'image/png', len(_png_bytes()), path,
        )
        task_db.update_provider_asset(
            asset['id'], external_asset_id=f'asset_remote_{index}',
            asset_uri=f'asset://asset_remote_{index}', status='active', next_run_at=None,
        )
        assets.append(asset)

    active_task_id = task_db.create_task(
        'video', 'active task', {'video_mode': 'reference'}, provider='cupsy',
    )
    task_db.link_task_provider_asset(active_task_id, assets[1]['id'], 'reference_image', 0)
    deleted_remote_ids = []

    def fake_delete(url, **_kwargs):
        deleted_remote_ids.append(url.rsplit('/', 1)[-1])
        return FakeResponse(status_code=204)

    monkeypatch.setattr(application.HTTP, 'delete', fake_delete)
    client = application.app.test_client()
    response = client.post('/api/cupsy/assets/bulk-delete', json={
        'ids': [assets[0]['id'], assets[1]['id'], 999999, assets[0]['id']],
    })

    assert response.status_code == 200
    payload = response.get_json()
    assert payload['success'] is False
    assert payload['deleted_ids'] == [assets[0]['id']]
    assert payload['missing_ids'] == [999999]
    assert payload['failed'] == [{
        'id': assets[1]['id'], 'status': 409, 'error': '素材正被进行中的任务使用',
    }]
    assert deleted_remote_ids == ['asset_remote_0']
    assert task_db.get_provider_asset(assets[0]['id'])['deleted_at'] is not None
    assert task_db.get_provider_asset(assets[1]['id'])['deleted_at'] is None
    assert client.post('/api/cupsy/assets/bulk-delete', json={'ids': []}).status_code == 400
    assert client.post('/api/cupsy/assets/bulk-delete', json={'ids': [1.5]}).status_code == 400


def test_cupsy_asset_retry_reuses_source_url_and_idempotency_key(monkeypatch):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-test-key',
        'endpoint': 'https://cupsy.invalid',
        'source_base_url': 'https://studio.example',
    })
    asset = task_db.create_provider_asset(
        'cupsy', 'image', hashlib.sha256(_png_bytes()).hexdigest(), 'reference.png',
        'image/png', len(_png_bytes()), str(storage.WORKSPACE_ASSET_DIR + '/reference.png'),
    )
    source_calls = []

    def source_url(_asset):
        source_calls.append(_asset['id'])
        return 'https://studio.example/api/cupsy/source/stable-token'

    requests_seen = []

    def post(_url, **kwargs):
        requests_seen.append({
            'body': dict(kwargs['json']),
            'key': kwargs['headers']['Idempotency-Key'],
        })
        if len(requests_seen) == 1:
            raise requests.Timeout('response lost')
        return FakeResponse(status_code=202, payload={
            'id': 'asset_retry_1', 'asset_uri': 'asset://asset_retry_1', 'status': 'pending',
        })

    monkeypatch.setattr(application, '_cupsy_source_url', source_url)
    monkeypatch.setattr(application.HTTP, 'post', post)

    assert application.process_cupsy_asset_once(asset['id'])['state'] == 'retry'
    assert application.process_cupsy_asset_once(asset['id'])['state'] == 'pending'
    assert source_calls == [asset['id']]
    assert requests_seen[0] == requests_seen[1]
    assert requests_seen[0]['body']['source_url'].endswith('/stable-token')
    assert task_db.get_provider_asset(asset['id'])['create_source_url'].endswith('/stable-token')


def test_cupsy_idempotency_conflict_is_requeued_during_migration():
    asset = task_db.create_provider_asset(
        'cupsy', 'image', hashlib.sha256(_png_bytes()).hexdigest(), 'reference.png',
        'image/png', len(_png_bytes()), str(storage.WORKSPACE_ASSET_DIR + '/reference.png'),
    )
    task_db.update_provider_asset(
        asset['id'], status='failed', attempt_count=5,
        create_source_url='https://old.example/source/token',
        error='Idempotency key was already used for a different request.',
        next_run_at=None,
    )

    task_db.init_db()

    recovered = task_db.get_provider_asset(asset['id'])
    assert recovered['status'] == 'pending'
    assert recovered['error'] is None
    assert recovered['attempt_count'] == 0
    assert recovered['create_source_url'] is None
    assert recovered['next_run_at'] is not None


def test_cupsy_api_key_only_comes_from_config(monkeypatch):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'configured-cupsy-key',
        'endpoint': 'https://cupsy.invalid',
        'source_base_url': 'https://configured.example',
    })
    monkeypatch.setenv('CUPSY_API_KEY', 'environment-cupsy-key')
    monkeypatch.setenv('CUPSY_SOURCE_BASE_URL', 'https://environment.example')

    assert application._cupsy_settings()['api_key'] == 'configured-cupsy-key'
    assert application._cupsy_settings()['source_base_url'] == 'https://configured.example'
    assert application._cupsy_audio_settings()['api_key'] == 'configured-cupsy-key'


def test_cupsy_output_source_keeps_legacy_fallbacks_scoped_to_provider():
    assert application._cupsy_output_source(
        {'content_url': '/v1/videos/video_legacy/content'},
        'https://cupsy.invalid', 'video', '/unused',
    ) == (
        'https://cupsy.invalid/v1/videos/video_legacy/content', None, True,
    )
    assert application._cupsy_output_source(
        {'content_url': 'https://objects.invalid/output.mp4'},
        'https://cupsy.invalid', 'video', '/unused',
    ) == (
        'https://objects.invalid/output.mp4', None, False,
    )
    assert application._cupsy_output_source(
        {}, 'https://cupsy.invalid', 'video', '/v1/videos/video_legacy/content',
    ) == (
        'https://cupsy.invalid/v1/videos/video_legacy/content', None, True,
    )


def test_cupsy_video_queues_assets_and_sends_only_declared_fields(monkeypatch):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-test-key',
        'endpoint': 'https://cupsy.invalid',
        'model': 'seedance-2.5',
        'source_base_url': 'https://studio.example',
    })
    provider_info = application.app.test_client().get('/api/video/provider').get_json()
    assert provider_info['providers']['cupsy']['models'] == [
        'seedance-2.5', 'seedance-2.5-moderated', 'seedance-2.6',
    ]
    local_path = os.path.join(storage.WORKSPACE_ASSET_DIR, 'reference.png')
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    with open(local_path, 'wb') as handle:
        handle.write(_png_bytes())
    asset = task_db.create_provider_asset(
        'cupsy', 'image', hashlib.sha256(_png_bytes()).hexdigest(), 'reference.png',
        'image/png', len(_png_bytes()), local_path,
    )
    task_db.update_provider_asset(
        asset['id'], external_asset_id='asset_remote_2', asset_uri='asset://asset_remote_2',
        status='active', next_run_at=None,
    )

    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy',
        'model': 'seedance-2.5-moderated',
        'prompt': 'A slow cinematic camera move',
        'ratio': '16:9',
        'duration': 4,
        'resolution': '1080p',
        'generate_audio': True,
        'video_mode': 'reference',
        'cupsy_assets': [{'id': asset['id'], 'role': 'reference_image'}],
    })
    assert response.status_code == 202
    task_id = response.get_json()['db_task_id']
    queued_task = task_db.get_task(task_id)
    assert queued_task['params']['model'] == 'seedance-2.5-moderated'
    detail = application.app.test_client().get(f'/api/tasks/{task_id}').get_json()['task']
    assert detail['result']['local_refs'] == [f'/api/cupsy/assets/{asset["id"]}/content']
    assert detail['result']['local_ref_types'] == ['image']
    assert detail['result']['local_ref_roles'] == ['reference_image']
    assert detail['result']['local_ref_names'] == ['reference.png']
    assert detail['result']['local_ref_asset_ids'] == [asset['id']]
    assert task_db.claim_next_task('cupsy-worker')['id'] == task_id

    observed = {}
    def fake_post(url, **kwargs):
        observed['url'] = url
        observed['headers'] = kwargs['headers']
        observed['body'] = kwargs['json']
        return FakeResponse(status_code=202, payload={'id': 'video_remote_1', 'status': 'queued'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    outcome = application.poll_video_task_once(task_id)
    assert outcome['state'] == 'pending'
    assert observed['url'] == 'https://cupsy.invalid/v1/videos'
    assert observed['headers']['Idempotency-Key'] == f'nanobanana-video-{task_id}'
    assert set(observed['body']) == {
        'model', 'content', 'ratio', 'duration', 'resolution', 'output_format', 'generate_audio', 'watermark', 'omni_reference_task_type',
    }
    assert observed['body']['model'] == 'seedance-2.5-moderated'
    assert observed['body']['resolution'] == '1080p'
    assert observed['body']['output_format'] == 'mp4'
    assert observed['body']['content'][1] == {
        'type': 'image_url', 'image_url': {'url': 'asset://asset_remote_2'},
        'role': 'reference_image',
    }
    assert task_db.list_task_provider_assets(task_id)[0]['id'] == asset['id']

    downloaded_urls = []
    video_bytes = b'cupsy-video'

    def fake_get(url, **_kwargs):
        if '/v1/artifacts/' in url:
            downloaded_urls.append(url)
            return FakeResponse(content=b'cupsy-video')
        return FakeResponse(payload={
            'id': 'video_remote_1', 'status': 'succeeded',
            'content_url': '/v1/videos/video_remote_1/content',
            'artifacts': [{
                'id': 'artifact/video 1', 'kind': 'video', 'mime_type': 'video/mp4',
                'size_bytes': len(video_bytes) + 1,
            }],
        })

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    outcome = application.poll_video_task_once(task_id)
    assert outcome['state'] == 'retry'
    assert 'download incomplete' in outcome['error']
    assert not os.path.exists(os.path.join(storage.OUTPUT_DIR, 'video', str(task_id), 'video.mp4'))

    def complete_get(url, **_kwargs):
        if '/v1/artifacts/' in url:
            downloaded_urls.append(url)
            return FakeResponse(content=video_bytes)
        return FakeResponse(payload={
            'id': 'video_remote_1', 'status': 'succeeded',
            'content_url': '/v1/videos/video_remote_1/content',
            'artifacts': [{
                'id': 'artifact/video 1', 'kind': 'video', 'mime_type': 'video/mp4',
                'size_bytes': len(video_bytes),
            }],
        })

    monkeypatch.setattr(application.HTTP, 'get', complete_get)
    outcome = application.poll_video_task_once(task_id)
    assert outcome['state'] == 'succeeded'
    assert downloaded_urls == [
        'https://cupsy.invalid/v1/artifacts/artifact%2Fvideo%201/content',
        'https://cupsy.invalid/v1/artifacts/artifact%2Fvideo%201/content',
    ]
    task = task_db.get_task(task_id)
    assert task['result']['local_video'] == f'/api/tasks/{task_id}/file/video.mp4'
    assert task['result']['artifacts'][0]['id'] == 'artifact/video 1'
    assert task_db.list_provider_assets('cupsy')[0]['external_asset_id'] == 'asset_remote_2'

    invalid = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy', 'model': 'seedance-2.0', 'prompt': 'invalid model',
        'ratio': '16:9', 'duration': 4, 'resolution': '480p',
    })
    assert invalid.status_code == 400

    invalid_resolution = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy', 'model': 'seedance-2.5', 'prompt': 'invalid resolution',
        'ratio': '16:9', 'duration': 4, 'resolution': '8k',
    })
    assert invalid_resolution.status_code == 400
    assert '仅支持 480p、720p、1080p 或 4k' in invalid_resolution.get_json()['error']

    auto_response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'cupsy', 'model': 'seedance-2.5', 'prompt': 'automatic duration',
        'ratio': 'adaptive', 'duration': -1, 'resolution': '1080p',
    })
    assert auto_response.status_code == 202
    auto_task_id = auto_response.get_json()['db_task_id']
    assert task_db.get_task(auto_task_id)['params']['duration'] == -1
    assert task_db.claim_next_task('cupsy-auto-worker')['id'] == auto_task_id
    auto_submission = {}

    def fake_auto_post(_url, **kwargs):
        auto_submission.update(kwargs['json'])
        return FakeResponse(status_code=202, payload={'id': 'video_auto_1', 'status': 'queued'})

    monkeypatch.setattr(application.HTTP, 'post', fake_auto_post)
    assert application.poll_video_task_once(auto_task_id)['state'] == 'pending'
    assert auto_submission['duration'] == -1


def test_task_reuse_silently_skips_deleted_provider_assets():
    available_path = os.path.join(storage.WORKSPACE_ASSET_DIR, 'available.png')
    deleted_path = os.path.join(storage.WORKSPACE_ASSET_DIR, 'deleted.png')
    os.makedirs(os.path.dirname(available_path), exist_ok=True)
    with open(available_path, 'wb') as handle:
        handle.write(_png_bytes())
    with open(deleted_path, 'wb') as handle:
        handle.write(_png_bytes())

    available = task_db.create_provider_asset(
        'cupsy', 'image', 'available-sha', 'available.png',
        'image/png', len(_png_bytes()), available_path,
    )
    deleted = task_db.create_provider_asset(
        'cupsy', 'image', 'deleted-sha', 'deleted.png',
        'image/png', len(_png_bytes()), deleted_path,
    )
    task_db.update_provider_asset(deleted['id'], deleted_at='2026-08-22T12:00:00+00:00')
    task_id = task_db.create_task(
        'video', 'reuse available references',
        {'video_mode': 'reference'}, provider='cupsy',
    )
    task_db.link_task_provider_asset(task_id, available['id'], 'reference_image', 0)
    task_db.link_task_provider_asset(task_id, deleted['id'], 'reference_image', 1)

    response = application.app.test_client().get(f'/api/tasks/{task_id}')

    assert response.status_code == 200
    result = response.get_json()['task']['result']
    assert result['local_refs'] == [f'/api/cupsy/assets/{available["id"]}/content']
    assert result['local_ref_names'] == ['available.png']
    assert result['local_ref_asset_ids'] == [available['id']]


def test_cupsy_audio_queues_references_polls_and_downloads(monkeypatch):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'cupsy-test-key',
        'endpoint': 'https://cupsy.invalid',
        'source_base_url': 'https://studio.example',
    })
    monkeypatch.setattr(application, 'CUPSY_AUDIO_CONFIG', {
        'endpoint': 'https://cupsy.invalid',
        'model': 'seed-audio-1.0',
    })
    info = application.app.test_client().get('/api/audio/provider').get_json()
    assert info['current'] == 'cupsy'
    assert info['capabilities']['max_audio_references'] == 3

    local_path = os.path.join(storage.WORKSPACE_ASSET_DIR, 'voice.wav')
    os.makedirs(os.path.dirname(local_path), exist_ok=True)
    with open(local_path, 'wb') as handle:
        handle.write(b'wave-reference')
    asset = task_db.create_provider_asset(
        'cupsy', 'audio', hashlib.sha256(b'wave-reference').hexdigest(), 'voice.wav',
        'audio/wav', len(b'wave-reference'), local_path,
    )
    task_db.update_provider_asset(
        asset['id'], external_asset_id='asset_audio_1', asset_uri='asset://asset_audio_1',
        status='active', next_run_at=None,
    )

    response = application.app.test_client().post('/api/audio/generate', json={
        'prompt': 'Use @Audio1 for a calm host over a quiet ambient score.',
        'model': 'seed-audio-1.0',
        'output_format': 'wav',
        'sample_rate': 48000,
        'enable_subtitle': True,
        'watermark': False,
        'reference_mode': 'audio',
        'cupsy_assets': [{'id': asset['id']}],
    })
    assert response.status_code == 202
    task_id = response.get_json()['task_id']
    assert task_db.claim_next_task('audio-worker')['id'] == task_id

    observed = {}
    def fake_post(url, **kwargs):
        observed['url'] = url
        observed['headers'] = kwargs['headers']
        observed['body'] = kwargs['json']
        return FakeResponse(status_code=202, payload={'id': 'audio_remote_1', 'status': 'queued'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    assert application.poll_audio_task_once(task_id)['state'] == 'pending'
    assert observed['url'] == 'https://cupsy.invalid/v1/audio/generations'
    assert observed['headers']['Idempotency-Key'] == f'nanobanana-audio-{task_id}'
    assert observed['body']['references'] == [
        {'audio_url': 'asset://asset_audio_1'},
    ]
    assert observed['body']['audio_config'] == {
        'format': 'wav', 'sample_rate': 48000, 'enable_subtitle': True,
    }

    audio_downloads = []

    def fake_get(url, **_kwargs):
        if '/v1/artifacts/' in url:
            audio_downloads.append(url)
            return FakeResponse(content=b'generated-wave')
        return FakeResponse(payload={
            'id': 'audio_remote_1', 'status': 'succeeded', 'duration_seconds': 12.4,
            'artifacts': [{
                'id': 'artifact_audio_1', 'kind': 'audio', 'mime_type': 'audio/wav',
                'size_bytes': len(b'generated-wave'),
            }],
        })

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    assert application.poll_audio_task_once(task_id)['state'] == 'succeeded'
    task = task_db.get_task(task_id)
    assert task['result']['local_audio'] == f'/api/tasks/{task_id}/file/audio.wav'
    assert task['result']['duration_seconds'] == 12.4
    assert audio_downloads == ['https://cupsy.invalid/v1/artifacts/artifact_audio_1/content']
    output = next(item for item in task_db.list_assets(task_id) if item['kind'] == 'output_audio')
    assert output['mime_type'] == 'audio/wav'
    detail = application.app.test_client().get(f'/api/tasks/{task_id}').get_json()['task']
    assert detail['result']['local_ref_types'] == ['audio']

    invalid = application.app.test_client().post('/api/audio/generate', json={
        'prompt': 'Invalid mixed references', 'reference_mode': 'image', 'speaker': 'vivi',
    })
    assert invalid.status_code == 400


def test_seedance_25_submission_reuses_ark_key_and_endpoint(monkeypatch):
    observed = {}
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'shared-seedance-key',
        'endpoint': 'https://provider.invalid',
        'model': 'seedance-20-endpoint',
        'seedance_2_5_model': 'ep-test-seedance-25',
    })

    def fake_post(url, **kwargs):
        observed['url'] = url
        observed['headers'] = kwargs['headers']
        observed['body'] = kwargs['json']
        return FakeResponse(payload={'id': 'seedance-25-task'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark',
        'model': 'seedance-2.5',
        'prompt': 'A continuous cinematic shot',
        'ratio': '21:9',
        'duration': 30,
        'resolution': '720p',
        'output_format': 'mov',
        'generate_audio': True,
        'return_last_frame': True,
        'video_mode': 'keyframe',
    })

    assert response.status_code == 200
    payload = response.get_json()
    assert payload['task_id'] == 'seedance-25-task'
    assert observed['url'].endswith('/api/v3/contents/generations/tasks')
    assert observed['headers']['Authorization'] == 'Bearer shared-seedance-key'
    assert observed['body']['model'] == 'ep-test-seedance-25'
    assert observed['body']['duration'] == 30
    assert observed['body']['output_format'] == 'mov'
    task = task_db.get_task(payload['db_task_id'])
    assert task['params']['model'] == 'seedance-2.5'
    assert task['params']['output_format'] == 'mov'


@pytest.mark.parametrize('mapping', ['', 'ep-your-endpoint-id', 'EP-YOUR-ENDPOINT-ID'])
def test_seedance_25_placeholder_endpoint_is_rejected_before_any_request(monkeypatch, mapping):
    posts = []
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'test-key', 'endpoint': 'https://provider.invalid',
        'model': 'seedance-20-endpoint', 'seedance_2_5_model': mapping,
    })
    # The deployment-wide fallback is the shipped placeholder too.
    monkeypatch.setitem(application.config['providers']['byteplus']['endpoint_ids'], 'seedance_2_5', 'ep-your-endpoint-id')
    monkeypatch.setattr(application.HTTP, 'post', lambda *a, **k: posts.append(a) or FakeResponse(payload={'id': 'x'}))
    client = application.app.test_client()
    before = task_db.list_task_ids()
    for model in ('seedance-2.5', 'ep-your-endpoint-id'):
        response = client.post('/api/video/generate', json={
            'provider': 'ark', 'model': model, 'prompt': 'placeholder', 'ratio': '16:9',
            'duration': 5, 'resolution': '720p', 'video_mode': 'keyframe',
        })
        assert response.status_code == 400
        error = response.get_json()['error']
        assert ('接入点ID' in error) if model == 'seedance-2.5' else ('不支持的视频模型' in error)
    assert posts == [] and task_db.list_task_ids() == before
    info = client.get('/api/video/provider').get_json()['providers']['ark']
    assert info['seedance_2_5_configured'] is False


def test_seedance_25_profile_without_mapping_uses_deployment_mapping(monkeypatch):
    observed = {}
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'test-key', 'endpoint': 'https://provider.invalid', 'model': 'seedance-20-endpoint',
    })
    monkeypatch.setitem(application.config['providers']['byteplus']['endpoint_ids'], 'seedance_2_5', 'ep-test-deployment-25')
    monkeypatch.setattr(application.HTTP, 'post', lambda url, **k: observed.update(body=k['json']) or FakeResponse(payload={'id': 'ok-25'}))
    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark', 'model': 'seedance-2.5', 'prompt': 'fallback', 'ratio': '16:9',
        'duration': 5, 'resolution': '720p', 'video_mode': 'keyframe',
    })
    assert response.status_code == 200
    assert observed['body']['model'] == 'ep-test-deployment-25'


def test_seedance_25_reference_video_preserves_explicit_output_settings(monkeypatch):
    observed = {}
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'shared-seedance-key',
        'endpoint': 'https://provider.invalid',
        'seedance_2_5_model': 'ep-test-seedance-25',
    })

    def fake_post(_url, **kwargs):
        observed['body'] = kwargs['json']
        return FakeResponse(payload={'id': 'seedance-25-edit-task'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark',
        'model': 'seedance-2.5',
        'prompt': 'Use video 1 as a motion reference to create a new neon city scene',
        'ratio': '16:9',
        'duration': 28,
        'resolution': '480p',
        'output_format': 'mp4',
        'video_mode': 'reference',
        'ref_video_urls': ['https://media.invalid/reference.mp4'],
    })

    assert response.status_code == 200
    assert observed['body']['duration'] == 28
    assert observed['body']['ratio'] == '16:9'
    task = task_db.get_task(response.get_json()['db_task_id'])
    assert task['params']['duration'] == 28
    assert task['params']['ratio'] == '16:9'


def test_ark_video_task_reuse_restores_persisted_image_and_audio_references(monkeypatch):
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'shared-seedance-key',
        'endpoint': 'https://provider.invalid',
        'seedance_2_5_model': 'ep-test-seedance-25',
    })
    monkeypatch.setattr(
        application.HTTP, 'post',
        lambda *_args, **_kwargs: FakeResponse(payload={'id': 'seedance-reference-task'}),
    )

    response = application.app.test_client().post('/api/video/generate', data={
        'provider': 'ark',
        'model': 'seedance-2.5',
        'prompt': 'Reuse an image and audio reference',
        'ratio': '16:9',
        'duration': '8',
        'resolution': '480p',
        'video_mode': 'reference',
        'ref_images': (io.BytesIO(_rgba_png_bytes((512, 512))), 'subject.png'),
        'ref_audios': (io.BytesIO(b'wave-reference'), 'rhythm.wav'),
    }, content_type='multipart/form-data')

    assert response.status_code == 200
    task_id = response.get_json()['db_task_id']
    detail = application.app.test_client().get(f'/api/tasks/{task_id}').get_json()['task']
    assert detail['result']['local_ref_types'] == ['image', 'audio']
    assert detail['result']['local_ref_roles'] == ['reference_image', 'reference_audio']
    assert detail['result']['local_ref_names'] == ['reference_image_1.png', 'reference_audio_1.wav']
    assert all(
        application.app.test_client().get(url).status_code == 200
        for url in detail['result']['local_refs']
    )


def test_seedance_25_uses_documented_auto_duration_when_omitted(monkeypatch):
    observed = {}
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'shared-seedance-key',
        'endpoint': 'https://provider.invalid',
        'seedance_2_5_model': 'ep-test-seedance-25',
    })

    def fake_post(_url, **kwargs):
        observed['body'] = kwargs['json']
        return FakeResponse(payload={'id': 'seedance-25-auto-task'})

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark',
        'model': 'seedance-2.5',
        'prompt': 'A cinematic reference-to-video scene',
        'ratio': '16:9',
        'resolution': '480p',
        'video_mode': 'reference',
        'ref_video_urls': ['https://media.invalid/reference.mp4'],
    })

    assert response.status_code == 200
    assert observed['body']['duration'] == -1
    assert observed['body']['ratio'] == '16:9'
    task = task_db.get_task(response.get_json()['db_task_id'])
    assert task['params']['duration'] == -1


def test_seedance_ark_write_timeout_uses_shared_upload_timeout(monkeypatch):
    observed = {}
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'upload_timeout_seconds': 135,
        'request_timeout_seconds': 360,
    })
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'shared-seedance-key',
        'endpoint': 'https://provider.invalid',
        'model': 'seedance-20-endpoint',
        'seedance_2_5_model': 'ep-test-seedance-25',
    })

    def fake_post(_url, **kwargs):
        observed['timeout'] = kwargs['timeout']
        raise requests.exceptions.ConnectionError(
            "('Connection aborted.', TimeoutError('The write operation timed out'))"
        )

    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    response = application.app.test_client().post('/api/video/generate', json={
        'provider': 'ark',
        'model': 'seedance-2.5',
        'prompt': 'A continuous cinematic shot',
        'ratio': 'adaptive',
        'duration': 28,
        'resolution': '480p',
        'output_format': 'mp4',
        'video_mode': 'reference',
    })

    assert observed['timeout'] == (135, 360)
    assert response.status_code == 504
    payload = response.get_json()
    assert payload['error_type'] == 'upload_timeout'
    assert payload['retryable'] is False
    assert payload['result_unknown'] is True
    assert payload['error_details']['timeout_seconds'] == 135
    task = task_db.get_task(payload['db_task_id'])
    assert task['status'] == 'failed'
    assert '135 秒' in task['error']


def test_seedance_model_specific_constraints():
    spec_20 = application.VIDEO_MODEL_SPECS[application.SEEDANCE_20]
    spec_25 = application.VIDEO_MODEL_SPECS[application.SEEDANCE_25]

    assert application._validate_video_settings(
        application.SEEDANCE_25, spec_25, '16:9', 30, '720p', 'mov',
        'reference', False, {'ref_audios': ['data:audio/wav;base64,AA==']},
    ) is None
    assert '还必须提供参考图片或视频' in application._validate_video_settings(
        application.SEEDANCE_20, spec_20, '16:9', 15, '720p', 'mp4',
        'reference', False, {'ref_audios': ['data:audio/wav;base64,AA==']},
    )
    assert '仅支持 adaptive' in application._validate_video_settings(
        application.SEEDANCE_25, spec_25, '16:9', 8, '720p', 'mp4',
        'keyframe', False, {'first_frame': 'data:image/png;base64,AA=='},
    )
    assert application._validate_video_settings(
        application.SEEDANCE_25, spec_25, 'adaptive', 8, '1080p', 'mp4',
        'keyframe', False, {},
    ) is None
    assert '不支持的视频分辨率' in application._validate_video_settings(
        application.SEEDANCE_25, spec_25, 'adaptive', 8, '4k', 'mp4',
        'keyframe', False, {},
    )
    assert '不支持的视频时长' in application._validate_video_settings(
        application.SEEDANCE_25, spec_25, 'adaptive', 31, '720p', 'mp4',
        'keyframe', False, {},
    )


def test_ark_fast_model_requires_a_distinct_endpoint():
    with pytest.raises(ValueError, match='fast_model'):
        application._resolve_video_model(
            'seedance-2.0', {'model': 'ep-standard'}, fast=True,
        )

    model_key, model_id, _spec = application._resolve_video_model(
        'seedance-2.0', {
            'model': 'ep-standard',
            'fast_model': 'ep-fast',
        }, fast=True,
    )
    assert model_key == application.SEEDANCE_20
    assert model_id == 'ep-fast'

    _model_key, canonical_fast_id, _spec = application._resolve_video_model(
        'seedance-2.0', {'model': 'dreamina-seedance-2-0-260128'}, fast=True,
    )
    assert canonical_fast_id == 'dreamina-seedance-2-0-fast-260128'


def test_video_poll_downloads_once_and_completes(monkeypatch):
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
    })
    task_id = task_db.create_task(
        'video', 'prompt', {}, provider='ark', external_task_id='external-1', status='processing'
    )
    output_dir = storage.task_output_dir('video', task_id)
    task_db.update_task(task_id, output_dir=output_dir)

    status_payload = {
        'status': 'succeeded',
        'content': {
            'video_url': 'https://media.invalid/video.mp4',
            'last_frame_url': 'https://media.invalid/frame.png',
        },
    }

    def fake_get(url, **_kwargs):
        if '/tasks/' in url:
            return FakeResponse(payload=status_payload)
        if url.endswith('.mp4'):
            return FakeResponse(content=b'video-bytes')
        return FakeResponse(content=_png_bytes())

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    outcome = application.poll_video_task_once(task_id)

    assert outcome['state'] == 'succeeded'
    task = task_db.get_task(task_id)
    assert task['status'] == 'succeeded'
    assert task['result']['local_video'] == f'/api/tasks/{task_id}/file/video.mp4'
    assert task['result']['local_last_frame'] == f'/api/tasks/{task_id}/file/last_frame.png'
    assert task['result']['local_thumbnail'] == f'/api/tasks/{task_id}/file/thumbnail.webp'
    assert os.path.isfile(os.path.join(output_dir, 'thumbnail.webp'))
    assert os.path.getsize(os.path.join(output_dir, 'video.mp4')) == len(b'video-bytes')


def test_video_poll_preserves_seedance_25_mov_output(monkeypatch):
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'test-key',
        'endpoint': 'https://provider.invalid',
    })
    task_id = task_db.create_task(
        'video', 'prompt', {'model': 'seedance-2.5', 'output_format': 'mov'},
        provider='ark', external_task_id='external-mov', status='processing',
    )
    output_dir = storage.task_output_dir('video', task_id)
    task_db.update_task(task_id, output_dir=output_dir)

    def fake_get(url, **_kwargs):
        if '/tasks/' in url:
            return FakeResponse(payload={
                'status': 'succeeded',
                'content': {'video_url': 'https://media.invalid/video-output'},
            })
        return FakeResponse(content=b'mov-video-bytes')

    monkeypatch.setattr(application.HTTP, 'get', fake_get)
    outcome = application.poll_video_task_once(task_id)

    assert outcome['state'] == 'succeeded'
    task = task_db.get_task(task_id)
    assert task['result']['local_video'] == f'/api/tasks/{task_id}/file/video.mov'
    asset = next(asset for asset in task_db.list_assets(task_id) if asset['kind'] == 'output_video')
    assert asset['mime_type'] == 'video/quicktime'
    assert os.path.isfile(os.path.join(output_dir, 'video.mov'))


@pytest.mark.parametrize('task_type', ['auto', 'reference', 'edit', 'extend', 'invalid'])
@pytest.mark.parametrize('form', [False, True])
def test_cupsy_omni_task_type(monkeypatch, task_type, form):
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {'api_key': 'test', 'endpoint': 'https://cupsy.invalid'})
    payload = {'provider': 'cupsy', 'model': 'seedance-2.5', 'prompt': 'test', 'video_mode': 'reference', 'omni_reference_task_type': task_type}
    response = application.app.test_client().post('/api/video/generate', **({'data': payload, 'content_type': 'multipart/form-data'} if form else {'json': payload}))
    assert response.status_code == (400 if task_type == 'invalid' else 202)
    if task_type != 'invalid':
        task_id = response.get_json()['db_task_id']
        assert task_db.get_task(task_id)['params']['omni_reference_task_type'] == task_type
        observed = {}
        def post(url, **kwargs):
            observed.update(kwargs['json'])
            return FakeResponse(status_code=202, payload={'id': 'mock-video', 'status': 'queued'})
        monkeypatch.setattr(application.HTTP, 'post', post)
        application.poll_video_task_once(task_id)
        assert observed['omni_reference_task_type'] == task_type


@pytest.mark.parametrize('provider', ['ark', 'cupsy'])
@pytest.mark.parametrize('count', [0, 1, 2, 3])
def test_canvas_keyframe_requires_one_or_two_images(monkeypatch, provider, count):
    from test_canvas_generate_audio import canvas, node_fields
    workflow = canvas(provider)
    monkeypatch.setattr(application, 'ARK_VIDEO_CONFIG', {
        'api_key': 'test', 'endpoint': 'https://provider.invalid',
        'model': 'test-model', 'seedance_2_5_model': 'test-model',
    })
    monkeypatch.setattr(application, 'CUPSY_VIDEO_CONFIG', {
        'api_key': 'test', 'endpoint': 'https://provider.invalid',
        'model': 'seedance-2.5', 'source_base_url': 'https://studio.example',
    })
    calls = []
    def fake_post(*args, **kwargs):
        calls.append(1)
        return FakeResponse(payload={'id': 'synthetic-task'})
    monkeypatch.setattr(application.HTTP, 'post', fake_post)
    body = {'provider': provider, 'model': 'seedance-2.5', 'prompt': 'test',
            'video_mode': 'keyframe', 'ratio': 'adaptive', 'duration': '5',
            **{key: str(value) for key, value in node_fields(workflow).items()}}
    if count:
        body['image'] = (io.BytesIO(_rgba_png_bytes((320, 320))), 'first.png')
    if count >= 2:
        body['last_image'] = [(io.BytesIO(_rgba_png_bytes((320, 320))), f'last-{i}.png') for i in range(count - 1)]
    response = application.app.test_client().post('/api/video/generate', data=body, content_type='multipart/form-data')
    if count in (0, 3):
        assert response.status_code == 400
        assert calls == []
        if count == 0:
            assert '必须提供首帧' in response.json['error']
    else:
        assert response.status_code == (200 if provider == 'ark' else 202), response.json


def test_layer_source_only_project_is_listed_without_task(monkeypatch):
    # Loading a source creates and lists the project at once; no task or provider call yet.
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': '', 'endpoint': 'https://provider.invalid', 'model': 'test-model',
    })
    client = application.app.test_client()
    before = task_db.list_task_ids(task_type='layer', deleted=None)
    created = client.post('/api/layer/projects', data={
        'image': (io.BytesIO(_rgba_png_bytes((512, 512))), 'source-only.png'),
        'decompose': '0',
    })
    assert created.status_code == 201, created.get_json()
    body = created.get_json()
    assert body['task_id'] is None and body['project']['current_task'] is None
    assert task_db.list_task_ids(task_type='layer', deleted=None) == before
    listed = client.get('/api/layer/projects').get_json()['projects']
    assert body['project_id'] in [item['id'] for item in listed]
    assert client.get(f"/api/layer/projects/{body['project_id']}/source").status_code == 200

    # Decomposition later still requires a configured key and then queues one task.
    rejected = client.post(f"/api/layer/projects/{body['project_id']}/decompose", json={'size': 'auto'})
    assert rejected.status_code == 400
    monkeypatch.setitem(application.API_PROVIDERS, 'ark', {
        'api_key': 'test-key', 'endpoint': 'https://provider.invalid', 'model': 'test-model',
    })
    queued = client.post(f"/api/layer/projects/{body['project_id']}/decompose", json={'size': 'auto'})
    assert queued.status_code == 202
    assert client.get(f"/api/layer/projects/{body['project_id']}").get_json()['project']['current_task']['id'] == queued.get_json()['task_id']
