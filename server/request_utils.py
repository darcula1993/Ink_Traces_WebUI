"""Shared request value normalization."""
import json


def positive_id(value):
    """Parse an ID without truncating floats or treating booleans as IDs."""
    if isinstance(value, bool) or not isinstance(value, (int, str)):
        raise ValueError('ID must be a positive integer')
    parsed = int(value)
    if parsed <= 0:
        raise ValueError('ID must be a positive integer')
    return parsed


def as_bool(value, default=False):
    if value is None:
        return default
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)):
        return value != 0
    normalized = str(value).strip().lower()
    if normalized in ('true', '1', 'yes', 'on'):
        return True
    if normalized in ('false', '0', 'no', 'off', ''):
        return False
    return default


def normalize_newlines(value):
    """Unify CRLF / lone CR to LF; multipart form fields arrive as CRLF."""
    if not isinstance(value, str):
        return value
    return value.replace('\r\n', '\n').replace('\r', '\n')


BROKEN_TEXT = '含有无法保存的字符（通常是只剩一半的表情符号），请删除后重试'
_TEXT_FIELDS = {'title': '标题', 'name': '名称', 'description': '描述', 'text': '文本', 'payload': '模板内容'}


def encodable(value):
    """JSON 可以带单个 UTF-16 代理字符，UTF-8 和 SQLite 都无法保存。value 可以是任意 JSON 值。"""
    try:
        (value if isinstance(value, str) else json.dumps(value, ensure_ascii=False)).encode('utf-8')
    except UnicodeEncodeError:
        return False
    except RecursionError:
        return True  # 嵌套过深由各接口自己的校验拒绝
    return True


def broken_text_error(data, skip=()):
    """返回请求中第一个无法保存的字段的提示，没有则返回 None。"""
    for key, value in data.items():
        if key not in skip and not encodable(value):
            return f'{_TEXT_FIELDS.get(key, "内容")}{BROKEN_TEXT}'
    return None
