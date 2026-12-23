"""Kling 4.5 Preview (official API, https://kling.ai/document-api), read 2026-12-23.

Text to video and first/last frame to video. Pure rules and payloads only: requests,
task state and downloads stay in app.py.
"""
import base64
import io
import re

from PIL import Image

PROVIDER = 'kling'
LABEL = 'Kling'
KLING_45 = 'kling-4.5-preview'
MODELS = (KLING_45,)
DEFAULT_ENDPOINT = 'https://api-singapore.klingai.com'
RESOLUTIONS = ('480p', '1080p')
DEFAULT_RESOLUTION = '1080p'
RATIOS = ('adaptive', '16:9', '4:3', '1:1', '3:4', '9:16', '21:9')
OUTPUT_FORMAT = 'mp4'
AUTO_DURATION = -1
MIN_SECONDS, MAX_SECONDS = 3, 45
DEFAULT_SECONDS = 5
MAX_IMAGE_BYTES = 30 * 1024 * 1024
MAX_ENGLISH_CHARS, MAX_OTHER_CHARS = 52_000, 22_000
# USD per second of output video; official "Basic APIs Pricing - Video".
UNIT_PRICE_USD = {'480p': 0.066, '1080p': 0.246}

REFERENCE_ERROR = 'Kling 4.5 只支持首帧和尾帧图片，不支持参考视频、音频或全能参考'
FRAME_IDS = {'first_frame': 'image_1', 'last_frame': 'image_2'}

_ERROR_HINTS = {
    1000: 'API Key 无效', 1001: '未填写 API Key', 1002: 'API Key 无效', 1003: 'API Key 尚未生效', 1004: 'API Key 已过期',
    1100: '账户状态异常', 1101: '账户欠费', 1102: '资源包已用完或过期', 1103: '账户没有使用该模型的权限',
    1200: '请求参数无效', 1201: '请求参数无效', 1202: '接口地址有误', 1203: '模型或资源不存在',
    1300: '内容触发平台策略', 1301: '内容触发平台安全策略',
    1302: '请求过于频繁，请稍后再试', 1303: '同时进行的任务已达账户上限，请等其他任务完成后再提交',
    1304: '本机 IP 不在允许范围内', 1305: '本机 IP 不在该 API Key 的白名单中',
    5000: 'Kling 服务内部错误', 5001: 'Kling 服务暂不可用', 5002: 'Kling 服务内部超时',
}
# The provider states the service was unavailable, so no task was created.
_REJECTED_SERVER_CODES = {5001}


def capabilities():
    return {
        'resolutions': list(RESOLUTIONS), 'output_formats': [OUTPUT_FORMAT], 'ratios': list(RATIOS),
        'durations_seconds': [AUTO_DURATION, *range(MIN_SECONDS, MAX_SECONDS + 1)],
        'default_resolution': DEFAULT_RESOLUTION, 'default_duration_seconds': DEFAULT_SECONDS,
        'max_image_inputs': 2, 'max_video_inputs': 0, 'max_audio_inputs': 0,
        'video_modes': ['keyframe'], 'supports_generate_audio': False,
    }


def prompt_error(prompt):
    """Official limit: E / 52000 + N / 22000 <= 1 (E English characters, N all others)."""
    if not prompt.strip():
        return 'Kling 4.5 需要填写提示词'
    english = sum(1 for char in prompt if ord(char) < 128)
    if english / MAX_ENGLISH_CHARS + (len(prompt) - english) / MAX_OTHER_CHARS > 1:
        return f'提示词过长：Kling 4.5 最多 {MAX_OTHER_CHARS} 个中文字符或 {MAX_ENGLISH_CHARS} 个英文字符，混合时按比例折算'
    return ''


def settings_error(model, resolution, ratio, duration, output_format, video_mode, has_frames):
    if model not in MODELS:
        return f'Kling 不支持的视频模型: {model}'
    if resolution not in RESOLUTIONS:
        return f'Kling 4.5 不支持的视频分辨率: {resolution}'
    if duration != AUTO_DURATION and not MIN_SECONDS <= duration <= MAX_SECONDS:
        return f'Kling 4.5 的视频时长应为 {MIN_SECONDS}–{MAX_SECONDS} 秒或 Auto'
    if ratio not in RATIOS:
        return f'不支持的视频比例: {ratio}'
    if has_frames and ratio != 'adaptive':
        return 'Kling 4.5 使用首帧时画幅跟随首帧，请选择自动匹配'
    if output_format != OUTPUT_FORMAT:
        return f'Kling 4.5 不支持的输出格式: {output_format}'
    if video_mode not in ('keyframe', 'reference'):
        return f'不支持的视频模式: {video_mode}'
    return ''


def _image_base64(data_url):
    """Raw Base64 (Kling rejects a ``data:`` prefix), at most 30 MB per image."""
    encoded = data_url.split(',', 1)[1]
    if len(encoded) * 3 // 4 <= MAX_IMAGE_BYTES:
        return encoded
    with Image.open(io.BytesIO(base64.b64decode(encoded))) as image:
        buffer = io.BytesIO()
        image.convert('RGB').save(buffer, format='JPEG', quality=95)
    if buffer.tell() > MAX_IMAGE_BYTES:
        raise ValueError('单张参考图片必须小于 30 MB')
    return base64.b64encode(buffer.getvalue()).decode('ascii')


def build_request(prompt, resolution, ratio, duration, frames, request_id):
    """(path, body). ``frames`` maps first_frame/last_frame to image data URLs."""
    settings = {'resolution': resolution}
    if duration != AUTO_DURATION:
        settings['duration'] = duration
    options = {'external_task_id': request_id, 'watermark_info': {'enabled': False}}
    if not frames.get('first_frame'):
        return f'/text-to-video/{KLING_45}', {
            'prompt': prompt, 'settings': {**settings, 'aspect_ratio': ratio}, 'options': options,
        }
    contents = []
    for number, role in enumerate(FRAME_IDS, 1):
        if frames.get(role):
            # The prompt box numbers references @图片N; Kling reads them by the id given here.
            prompt = re.sub(rf'@图片{number}(?![0-9])', f'@{FRAME_IDS[role]} ', prompt)
            contents.append({'type': role, 'url': _image_base64(frames[role]), 'id': FRAME_IDS[role]})
    return f'/image-to-video/{KLING_45}', {
        'contents': [{'type': 'prompt', 'text': prompt}, *contents], 'settings': settings, 'options': options,
    }


def error_message(payload, status_code):
    """Readable reason for a non-successful answer, keeping the official code and text."""
    code = payload.get('code') if isinstance(payload.get('code'), int) else None
    message = str(payload.get('message') or '').strip()
    hint = _ERROR_HINTS.get(code, '')
    if not hint and not message:
        return f'Kling API 错误 {status_code}'
    detail = '，'.join(part for part in (f'代码 {code}' if code else '', message) if part)
    return f'{hint}（{detail}）' if hint and detail else hint or f'Kling：{detail}'


def is_success(status_code, payload):
    return status_code == 200 and payload.get('code') == 0


def is_rejection(payload):
    """True when the answer proves that no task was created."""
    # An official code is required: a bare 408 or 409 may come from a gateway after the request went through.
    code = payload.get('code')
    return isinstance(code, int) and (1000 <= code < 2000 or code in _REJECTED_SERVER_CODES)


def task_of(payload, key, value):
    """The entry of a query answer whose ``key`` equals ``value``, or None."""
    data = payload.get('data')
    entries = data if isinstance(data, list) else [data]
    return next((item for item in entries if isinstance(item, dict) and str(item.get(key) or '') == str(value)), None)


def video_output(entry):
    outputs = entry.get('outputs')
    return next((item for item in outputs if isinstance(item, dict) and item.get('type') == 'video' and item.get('url')), None) \
        if isinstance(outputs, list) else None


def result_details(entry, output):
    """What to keep of a finished task: no signed URLs. A 480p output is a draft that Kling
    can turn into a 1080p final cut until ``expires_at`` (milliseconds)."""
    details = {}
    usage = entry.get('usage') if isinstance(entry.get('usage'), dict) else {}
    if usage.get('output_duration'):
        details['billed_seconds'] = str(usage['output_duration'])
    if output.get('expires_at') and output.get('id'):
        details['draft'] = {'id': str(output['id']), 'expires_at': output['expires_at']}
    billing = [
        {key: str(item[key]) for key in ('charge_type', 'amount', 'currency', 'package_type') if item.get(key)}
        for item in entry.get('billing') or [] if isinstance(item, dict)
    ]
    if billing:
        details['billing'] = billing
    return details
