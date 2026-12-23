"""Authenticated canvas endpoints; application-wide auth guards this blueprint."""
import json

from flask import Blueprint, jsonify, request, send_file
from werkzeug.exceptions import BadRequest, RequestEntityTooLarge

import canvas_store as store
from request_utils import broken_text_error
from task_public import public_workflow

canvas_api = Blueprint('canvas_api', __name__)
PREFIX = '/api/canvas/workflows'


@canvas_api.errorhandler(store.CanvasError)
def canvas_error(error):
    payload = {'success': False, 'error': str(error)}
    if getattr(error, 'code', None):
        payload['code'] = error.code  # media_library.MediaError (e.g. 410 media_deleted on old routes)
    if getattr(error, 'media', None):
        payload['media'] = error.media
    return jsonify(payload), error.status


def send_legacy_media(row):
    """S9 (QA D1): an old asset URL whose item entered the library is read from the media file."""
    import media_library
    try:
        response = send_file(media_library.media_path(row), mimetype=row['mime_type'], download_name=row['name'], conditional=True)
    except FileNotFoundError:
        media_library.get_media(row['id'])
        raise media_library.MediaError('素材文件不可读取', 409, 'file_missing') from None
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Cache-Control'] = 'private, no-cache'
    return response


@canvas_api.errorhandler(BadRequest)
def invalid_json(error):
    return jsonify(success=False, error='请求数据格式无效'), 400


@canvas_api.errorhandler(RequestEntityTooLarge)
def too_large(error):
    return jsonify(success=False, error='请求数据超过大小限制'), 413


def body():
    if request.content_length and request.content_length > store.MAX_DOCUMENT_BYTES + 4096:
        raise store.CanvasError('请求文档过大', 413)
    raw = request.stream.read(store.MAX_DOCUMENT_BYTES + 4097)
    if len(raw) > store.MAX_DOCUMENT_BYTES + 4096:
        raise store.CanvasError('请求文档过大', 413)
    try:
        data = json.loads(raw)
    except (ValueError, RecursionError):
        raise store.CanvasError('请求必须为JSON对象')
    if not isinstance(data, dict):
        raise store.CanvasError('请求必须为JSON对象')
    # 画布文档由 validate_document 检查，那里能指出是哪个节点。
    broken = broken_text_error(data, skip=('document',))
    if broken:
        raise store.CanvasError(broken)
    return data


@canvas_api.route('/api/canvas/projects', methods=['GET', 'POST'])
def projects():
    if request.method == 'GET':
        return jsonify(success=True, projects=store.list_projects())
    return jsonify(success=True, project=store.create_project(body().get('title', '未命名项目'))), 201


@canvas_api.route('/api/canvas/projects/<project_id>', methods=['GET', 'PATCH'])
def project_detail(project_id):
    if request.method == 'GET':
        return jsonify(success=True, project=store.get_project(project_id))
    return jsonify(success=True, project=store.rename_project(project_id, body().get('title')))


@canvas_api.route('/api/canvas/projects/<project_id>/workflows', methods=['GET', 'POST'])
def workflows(project_id):
    if request.method == 'GET':
        return jsonify(success=True, workflows=store.list_workflows(project_id))
    data = body()
    return jsonify(success=True, workflow=public_workflow(store.create_workflow(project_id, data.get('title', '未命名画布'), data.get('document')))), 201


@canvas_api.route(PREFIX + '/<workflow_id>', methods=['GET', 'PUT'])
def workflow_detail(workflow_id):
    if request.method == 'GET':
        return jsonify(success=True, workflow=public_workflow(store.workflow(workflow_id)))
    data = body()
    saved, merged = store.update_workflow(workflow_id, data.get('title'), data.get('document'), data.get('revision'), with_merge=True)
    saved = public_workflow(saved)
    if merged:
        # CANVAS-WRITEBACK C: the stale base only missed server write-backs.
        return jsonify(success=True, merged=True, revision=saved['revision'], document=saved['document'], workflow=saved)
    return jsonify(success=True, merged=False, workflow=saved)


@canvas_api.route(PREFIX + '/<workflow_id>/duplicate', methods=['POST'])
def duplicate_workflow_route(workflow_id):
    data = body() if (request.content_length or 0) > 0 else {}
    return jsonify(success=True, workflow=public_workflow(store.duplicate_workflow(workflow_id, data.get('title')))), 201


@canvas_api.route(PREFIX + '/<workflow_id>/assets', methods=['POST'])
def upload_asset(workflow_id):
    store.workflow(workflow_id)
    upload = request.files.get('file')
    if upload is None:
        raise store.CanvasError('请选择素材文件')
    from canvas_catalog import record_origin
    with store.write_transaction():
        asset = store.save_asset(workflow_id, upload.stream, upload.filename)
        record_origin('workflow', asset['id'], 'uploaded')
    return jsonify(success=True, asset=asset), 201


@canvas_api.route(PREFIX + '/<workflow_id>/assets/<asset_id>', methods=['GET'])
def read_asset(workflow_id, asset_id):
    asset = store.get_asset(workflow_id, asset_id, allow_archived=True)
    from media_library import legacy_media
    row = legacy_media('workflow', asset_id)  # deleted in the library -> 410
    if row is not None:
        return send_legacy_media(row)
    response = send_file(store.asset_path(asset), mimetype=asset['mime_type'],
                         download_name=asset['name'], conditional=True)
    response.headers['X-Content-Type-Options'] = 'nosniff'
    response.headers['Cache-Control'] = 'private, no-cache'
    return response


@canvas_api.route(PREFIX + '/<workflow_id>/task-results', methods=['POST'])
def import_task_results(workflow_id):
    store.workflow(workflow_id)
    task_id = body().get('task_id')
    if type(task_id) is not int or task_id < 1:
        raise store.CanvasError('task_id 必须为正整数')
    from canvas_writeback import import_task_assets
    return jsonify(success=True, assets=import_task_assets(workflow_id, task_id))


@canvas_api.route(PREFIX + '/<workflow_id>/task-sync', methods=['POST'])
def sync_task_results(workflow_id):
    # CANVAS-WRITEBACK B: idempotent compensation; never calls a provider or changes a task.
    from canvas_writeback import sync_tasks
    return jsonify(success=True, **sync_tasks(workflow_id, body().get('task_ids')))


@canvas_api.route(PREFIX + '/<workflow_id>/version-snapshots', methods=['POST'])
def workflow_version_snapshots(workflow_id):
    # VERSION-SNAPSHOT-20261123: fallback lookup for historical candidates without inline snapshots.
    from canvas_writeback import lookup_version_snapshots
    return jsonify(success=True, snapshots=lookup_version_snapshots(workflow_id, body().get('media_ids')))


from canvas_library import register_library_routes
register_library_routes(canvas_api, body)

from canvas_cleanup import register_cleanup_routes
register_cleanup_routes(canvas_api, body)

from canvas_catalog import register_routes as register_catalog_routes
register_catalog_routes(canvas_api, body)

from canvas_image_params import register_routes as register_image_param_routes
register_image_param_routes(canvas_api)

from characters import register_routes as register_character_routes
register_character_routes(canvas_api, body)

from canvas_group_run_api import register_routes as register_group_run_routes
register_group_run_routes(canvas_api, body)

from canvas_templates import register_routes as register_template_routes
register_template_routes(canvas_api, body)

from canvas_export_pack import register_routes as register_export_pack_routes
register_export_pack_routes(canvas_api, body)
