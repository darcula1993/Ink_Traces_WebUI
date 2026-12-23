"""Cupsy 远端素材：账户里的真实列表与本机上传记录合并（CUPSY-REMOTE-LIB-20261222）。

`GET /v1/assets` 是账户内容的唯一依据，本机 `provider_assets` 只补充名称和本地文件。
同一账户可被多个接口配置或轮换过的密钥使用，因此归属按“当前密钥能否看到该素材 ID”判断，不按配置版本判断。
本模块只读取远端或按用户操作删除，不上传，不生成。密钥和签名地址不写入日志、错误信息或响应。

服务只有 8 个请求线程。对 Cupsy 的读取全部在后台线程进行，不自动重试并有总时限。请求线程只短暂等待，
同时等待的不超过 MAX_WAITERS 个，其余立即返回「仍在读取」，由页面稍后再取。
"""
from concurrent.futures import Future, wait as wait_futures
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import shutil
import threading
import time
import uuid

from flask import jsonify, request, send_file
import requests
from urllib3.exceptions import HTTPError

from http_client import HTTP, HTTP_ONCE
import profile_runtime
import storage
import tasks as task_db

DEFAULT_ENDPOINT = 'https://cupsy.io'
KINDS = {'image': '图片', 'video': '视频', 'audio': '音频'}
REMOTE_ID = re.compile(r'asset_[A-Za-z0-9_-]{1,120}')
READY = {'active', 'succeeded', 'ready'}
# 2026-12-22 实测：limit 不生效，一次返回全部且无 has_more。仍按官网列表页的参数请求，若以后分页则继续翻页。
PAGE_SIZE, MAX_PAGES = 25, 80
# 失败结果保留得比一次读取的总时限长，多个账户先后失败时页面才能得到完整结论。
# 引用、删除等需要结论的操作只沿用几秒内的失败。
LIST_TTL, FAILURE_TTL, RECHECK_AGE = 30, 30, 5
# 删除后，远端列表可能短时仍返回该素材。
REMOVED_TTL = 120
# (连接, 单次读取) 秒，以及整次读取的总时限。
LIST_TIMEOUT, LIST_DEADLINE = (5, 10), 20
DOWNLOAD_TIMEOUT, DOWNLOAD_DEADLINE, DOWNLOAD_MIN_RATE = (10, 20), 60, 500_000
# 请求线程的等待秒数：打开页面和预览较短，引用和删除需要明确结论，稍长。
PAGE_WAIT, ACTION_WAIT, MAX_WAITERS = 2.5, 8, 3
MAX_LIST_BYTES = 32 * 1024 * 1024
# 本机刚就绪的素材可能稍后才出现在列表中，在此之前不判断它已不在账户。
ABSENT_GRACE = timedelta(minutes=10)
MAX_DOWNLOAD_BYTES = 512 * 1024 * 1024
# 只为生成封面时不下载过大的视频。
MAX_COVER_BYTES = 64 * 1024 * 1024


class DaemonPool:
    """固定数量的守护线程。

    ThreadPoolExecutor 会让进程退出时等待未完成的任务。gunicorn 定期更换进程，等待期间没有进程接受请求。
    这里的读取都可以放弃重来，因此不阻塞退出。
    """
    def __init__(self, workers, name):
        self._jobs, self._free, self._name = queue.SimpleQueue(), workers, name
        self._lock = threading.Lock()

    def submit(self, function, *args):
        job = Future()
        self._jobs.put((job, function, args))
        with self._lock:
            if self._free:
                self._free -= 1
                threading.Thread(target=self._work, name=f'{self._name}-{self._free}', daemon=True).start()
        return job

    def _work(self):
        while True:
            job, function, args = self._jobs.get()
            try:
                job.set_result(function(*args))
            except BaseException as error:  # noqa: BLE001  交给读取结果的一方处理，线程继续服务
                job.set_exception(error)
            del job, function, args


class CupsyLibraryError(Exception):
    def __init__(self, message, status=502):
        super().__init__(message)
        self.status = status


class CupsyPending(CupsyLibraryError):
    """后台仍在读取，尚无结论。"""
    def __init__(self, message='Cupsy 响应较慢，仍在读取，请稍后再试'):
        super().__init__(message, 503)


@dataclass(frozen=True)
class Account:
    endpoint: str
    api_key: str = field(repr=False)
    label: str = 'Cupsy'
    profile: dict = field(default=None, repr=False, compare=False)

    @property
    def key(self):
        return hashlib.sha256(f'{self.endpoint}\n{self.api_key}'.encode()).hexdigest()[:16]

    @property
    def headers(self):
        return {'Authorization': f'Bearer {self.api_key}'}


@dataclass(frozen=True)
class Listing:
    items: dict
    fetched_at: datetime


_default_settings = dict
_guard = threading.Lock()
_listings, _list_jobs, _downloads, _thumbnail_jobs, _removed = {}, {}, {}, {}, {}
_waiters = threading.BoundedSemaphore(MAX_WAITERS)
# 删除在请求线程内进行，限制同时进行的数量。
_deleting = threading.BoundedSemaphore(2)
_list_pool = DaemonPool(4, 'cupsy-list')
_download_pool = DaemonPool(4, 'cupsy-file')
# 只有 3 个封面线程，各占一个下载线程，始终给用户主动打开的文件留出一个。
_thumbnail_pool = DaemonPool(3, 'cupsy-thumb')


def configure(default_settings):
    """`default_settings` 返回未选择接口配置时使用的 Cupsy 设置。"""
    global _default_settings
    _default_settings = default_settings


def reset():
    with _guard:
        for state in (_listings, _list_jobs, _downloads, _thumbnail_jobs, _removed):
            state.clear()


def _settled(futures, timeout):
    """在时限内等待后台任务，返回是否全部完成。等待名额用完时不等待。"""
    if all(future.done() for future in futures):
        return True
    if not _waiters.acquire(blocking=False):
        return False
    try:
        return not wait_futures(futures, timeout).not_done
    finally:
        _waiters.release()


def is_cupsy_provider(value):
    return value == 'cupsy' or str(value or '').startswith('cupsy:profile:')


def account_from(settings, label='Cupsy', profile=None):
    api_key = (settings or {}).get('api_key') or ''
    if not api_key:
        return None
    return Account((settings.get('endpoint') or DEFAULT_ENDPOINT).rstrip('/'), api_key, label, profile)


def current_accounts():
    """已启用的 Cupsy 接口配置，相同地址和密钥合并为一个账户。"""
    from provider_profiles import list_profiles, load_profile
    grouped = {}
    for public in list_profiles():
        if public['adapter'] != 'cupsy' or not public['enabled']:
            continue
        profile = load_profile(public['id'])
        account = account_from({**profile['settings'], 'api_key': profile['api_key']}, profile['name'], profile)
        if account:
            grouped.setdefault(account.key, []).append(account)
    if not grouped:
        with profile_runtime.profile_scope(None):
            account = account_from(_default_settings())
        return [account] if account else []
    return [Account(group[0].endpoint, group[0].api_key, '、'.join(dict.fromkeys(a.label for a in group)), group[0].profile)
            for group in grouped.values()]


def _failure(response):
    if response.status_code in (401, 403):
        return 'Cupsy 密钥无效或没有读取素材的权限'
    if response.status_code == 429:
        return 'Cupsy 请求过于频繁，请稍后重试'
    return f'Cupsy 返回错误 {response.status_code}'


def _timestamp(value):
    if isinstance(value, bool) or not isinstance(value, (int, float)) or value <= 0:
        return None
    try:
        return datetime.fromtimestamp(value / 1000 if value > 1e11 else value, timezone.utc)
    except (OverflowError, OSError, ValueError):
        return None


def _normalize(raw):
    if (not isinstance(raw, dict) or not isinstance(raw.get('type'), str) or raw['type'] not in KINDS
            or not isinstance(raw.get('id'), str) or not REMOTE_ID.fullmatch(raw['id'])):
        return None
    size = raw.get('size_bytes')
    created = _timestamp(raw.get('created_at'))
    return {
        'external_asset_id': raw['id'], 'kind': raw['type'],
        'usable': str(raw.get('status') or '').lower() in READY and raw.get('usable', True) is not False,
        'mime_type': raw.get('mime_type') if isinstance(raw.get('mime_type'), str) else None,
        'size_bytes': size if isinstance(size, int) and not isinstance(size, bool) and size > 0 else 0,
        'asset_uri': raw.get('asset_uri') if isinstance(raw.get('asset_uri'), str) else f"asset://{raw['id']}",
        'created_at': created.isoformat() if created else None,
    }


def _chunks(response, deadline):
    """逐段读取响应。每到一段数据检查一次总时限，慢速响应不能无限占用线程。"""
    while chunk := response.raw.read1(1024 * 1024, decode_content=True):
        if time.monotonic() > deadline:
            raise CupsyLibraryError('Cupsy 响应过慢，已停止读取')
        yield chunk


def _fetch(account):
    items, seen, offset, started = {}, set(), 0, datetime.now(timezone.utc)
    deadline = time.monotonic() + LIST_DEADLINE
    for _ in range(MAX_PAGES):
        try:
            with HTTP_ONCE.get(f'{account.endpoint}/v1/assets', headers=account.headers, timeout=LIST_TIMEOUT, stream=True,
                               params={'limit': PAGE_SIZE, 'offset': offset, 'status': 'active'}) as response:
                if response.status_code != 200:
                    raise CupsyLibraryError(_failure(response))
                body = bytearray()
                for chunk in _chunks(response, deadline):
                    body += chunk
                    if len(body) > MAX_LIST_BYTES:
                        raise CupsyLibraryError('Cupsy 素材过多，未能读取完整列表')
            payload = json.loads(bytes(body))
        except (requests.RequestException, HTTPError, OSError) as error:
            raise CupsyLibraryError('暂时无法连接 Cupsy') from error
        except ValueError as error:
            raise CupsyLibraryError('Cupsy 返回的素材列表无法识别') from error
        page = payload.get('data') if isinstance(payload, dict) else None
        if not isinstance(page, list):
            raise CupsyLibraryError('Cupsy 返回的素材列表无法识别')
        fresh = [item for item in map(_normalize, page) if item and item['external_asset_id'] not in seen]
        for item in fresh:
            seen.add(item['external_asset_id'])
            items[item['external_asset_id']] = item
        if not payload.get('has_more') or not page:
            return Listing(items, started)
        offset += len(page)
        if time.monotonic() > deadline:
            raise CupsyLibraryError('Cupsy 响应过慢，已停止读取')
    raise CupsyLibraryError('Cupsy 素材过多，未能读取完整列表')


def _read_listing(account):
    try:
        value = _fetch(account)
    except CupsyLibraryError as error:
        value = error
    except Exception:  # noqa: BLE001  后台线程的任何意外都要变成页面可显示的结果
        value = CupsyLibraryError('读取 Cupsy 素材列表时出错')
    now = time.monotonic()
    with _guard:
        for external_id, moment in list(_removed.items()):
            if now - moment > REMOVED_TTL:
                del _removed[external_id]
            elif isinstance(value, Listing):
                value.items.pop(external_id, None)
        previous = _listings.get(account.key, (0, None, None))[2]
        _listings[account.key] = (now, value, value if isinstance(value, Listing) else previous)
        _list_jobs.pop(account.key, None)
    return value


def _cached_listing(account, max_age, failure_age=RECHECK_AGE):
    """缓存中仍有效的结果，可能是列表，也可能是失败。没有则为 None。"""
    saved, value, _ = _listings.get(account.key, (None, None, None))
    if saved is None:
        return None
    age = min(max_age, failure_age) if isinstance(value, CupsyLibraryError) else max_age
    return value if time.monotonic() - saved < age else None


def _start_listing(account):
    with _guard:
        if account.key not in _list_jobs:
            _list_jobs[account.key] = (_list_pool.submit(_read_listing, account), time.monotonic())
        return _list_jobs[account.key][0]


def _overdue(account):
    """读取已超过总时限仍未返回，例如响应头极慢。页面按失败处理，不再等待。"""
    started = _list_jobs.get(account.key, (None, None))[1]
    return started is not None and time.monotonic() - started > LIST_DEADLINE + LIST_TIMEOUT[1]


def last_listing(account):
    """上一次成功读取的列表，不论新旧。"""
    return _listings.get(account.key, (0, None, None))[2]


def listing(account, max_age=LIST_TTL, timeout=None):
    """一个账户的素材列表。短时缓存成功和失败结果，同一账户同时只读取一次。"""
    value = _cached_listing(account, max_age)
    if value is None:
        job = _start_listing(account)
        if not _settled([job], ACTION_WAIT if timeout is None else timeout):
            raise CupsyPending()
        value = job.result()
    if isinstance(value, CupsyLibraryError):
        raise value
    return value


def find(external_id, *, preview=False):
    """返回 (素材, 账户)。缓存里没有时重新读取一次；有账户读取失败时不能断言素材不存在。"""
    if not REMOTE_ID.fullmatch(str(external_id or '')):
        raise CupsyLibraryError('Cupsy 素材编号无效', 400)
    failure, accounts = None, current_accounts()
    if preview:
        # 预览不要求列表最新，避免缓存过期时每张封面都去等待一次读取。
        for account in accounts:
            known = last_listing(account)
            if known and external_id in known.items:
                return known.items[external_id], account
    for max_age in (LIST_TTL, RECHECK_AGE):
        failure = None
        for account in accounts:
            try:
                item = listing(account, max_age, PAGE_WAIT if preview else ACTION_WAIT).items.get(external_id)
            except CupsyLibraryError as error:
                failure = error
                continue
            if item:
                return item, account
        if failure:
            raise failure
    raise CupsyLibraryError('当前 Cupsy 账户中没有该素材', 404)


def _recorded_account(asset):
    """登记时所用配置版本的账户。未选择配置时登记的记录没有这项信息，返回 None。"""
    from provider_profiles import ProfileError
    try:
        profile = profile_runtime.asset_selection(asset)
    except (ProfileError, ValueError):
        return None
    return account_from({**profile['settings'], 'api_key': profile['api_key']}) if profile else None


def usable_as_reference(asset, settings, *, explicit_profile=False):
    """素材能否用于当前请求的 Cupsy 账户。无法确认时抛出 CupsyLibraryError，调用方不得创建任务。"""
    account = account_from(settings)
    if profile_runtime.asset_provider_matches(asset.get('provider'), explicit_profile=explicit_profile):
        if asset.get('provider') != 'cupsy':
            return True
        # 没有记录账户的旧素材在默认视频账户里。音频可以有自己的默认账户，两者相同时才能直接使用。
        if account == _default_upload_account() and _uploaded_to_current_default(asset):
            return True
    if not account or not is_cupsy_provider(asset.get('provider')):
        return False
    recorded = _recorded_account(asset)
    if recorded and recorded.key == account.key:
        return True
    external_id = asset.get('external_asset_id')
    if not external_id:
        return False
    for max_age in (LIST_TTL, RECHECK_AGE):
        item = listing(account, max_age).items.get(external_id)
        if item:
            return item['usable'] and item['kind'] == asset.get('kind')
    return False


# ---- 合并列表 ----

def _remote_name(item):
    created = item['created_at'] and datetime.fromisoformat(item['created_at']).astimezone()
    stamp = created.strftime('%Y%m%d_%H%M%S') if created else item['external_asset_id'][-8:]
    extension = storage._workspace_asset_extension(item['mime_type'])
    return f"Cupsy{KINDS[item['kind']]}_{stamp}{'' if extension == '.bin' else extension}"


def _remote_urls(item):
    base = f"/api/cupsy/remote-assets/{item['external_asset_id']}"
    return {'content_url': f'{base}/content', 'thumbnail_url': f'{base}/thumbnail' if item['kind'] != 'audio' else None}


def _remote_json(item, account):
    external_id = item['external_asset_id']
    return {
        'id': external_id, 'provider': 'cupsy', 'external_asset_id': external_id, 'asset_uri': item['asset_uri'],
        'kind': item['kind'], 'status': 'active' if item['usable'] else 'processing', 'name': _remote_name(item),
        'mime_type': item['mime_type'], 'size_bytes': item['size_bytes'], 'error': None,
        'created_at': item['created_at'], 'updated_at': item['created_at'], 'last_used_at': None,
        **_remote_urls(item), 'local': False, 'remote_state': 'present', 'account': account.label,
    }


def _parsed(value):
    try:
        moment = datetime.fromisoformat(value or '')
    except ValueError:
        return datetime.min.replace(tzinfo=timezone.utc)
    return moment if moment.tzinfo else moment.replace(tzinfo=timezone.utc)


def _preferred(assets):
    """同一远端素材有多条本机记录时，优先可用且文件齐全的，其次可用的，再次较新的。"""
    return max(assets, key=lambda asset: (asset['status'] == 'active' and os.path.isfile(asset['local_path']),
                                          asset['status'] == 'active', asset['id']))


def _collect(accounts, refresh):
    """返回 (各账户的 (账户, 列表, 是否最新), 状态)。仍在读取的账户先用上一次的列表。"""
    jobs = {account.key: _start_listing(account) for account in accounts
            if account.key in _list_jobs or _cached_listing(account, 0 if refresh else LIST_TTL, FAILURE_TTL) is None}
    overdue = {account.key for account in accounts if account.key in jobs and _overdue(account)}
    _settled([job for key, job in jobs.items() if key not in overdue], PAGE_WAIT)
    collected, states = [], []
    for account in accounts:
        job = jobs.get(account.key)
        pending = job is not None and not job.done()
        if pending and account.key in overdue:
            pending, value = False, CupsyLibraryError('Cupsy 响应过慢，请稍后重试')
        else:
            value = None if pending else job.result() if job else (
                _cached_listing(account, LIST_TTL, FAILURE_TTL) or last_listing(account))
        if isinstance(value, Listing):
            collected.append((account, value, True))
            states.append({'label': account.label, 'ok': True, 'count': len(value.items)})
            continue
        if pending and last_listing(account):
            collected.append((account, last_listing(account), False))
        states.append({'label': account.label, 'ok': False, 'pending': True} if pending else
                      {'label': account.label, 'ok': False, 'error': str(value or '暂时无法读取')})
    return collected, states


def merged(asset_json, *, kind=None, search='', limit=None, offset=0, refresh=False):
    accounts = current_accounts()
    collected, states = _collect(accounts, refresh)
    complete = bool(accounts) and len(collected) == len(accounts) and all(current for _, _, current in collected)
    remote = {}
    for account, result, _ in collected:
        for external_id, item in list(result.items.items()):
            remote.setdefault(external_id, (item, account))
    read_from = min((result.fetched_at for _, result, _ in collected), default=None)
    records, by_remote = [], {}
    for asset in task_db.list_cupsy_assets():
        if asset.get('external_asset_id'):
            by_remote.setdefault(asset['external_asset_id'], []).append(asset)
        else:
            records.append(asset)
    records.extend(map(_preferred, by_remote.values()))
    entries = []
    for asset in records:
        external_id = asset.get('external_asset_id')
        found = remote.get(external_id) if external_id else None
        state = 'present' if found else 'unknown'
        if (not found and external_id and complete and asset['status'] == 'active'
                and _parsed(asset.get('updated_at')) + ABSENT_GRACE < read_from):
            state = 'absent'
        entry = {**asset_json(asset), 'local': os.path.isfile(asset['local_path']), 'remote_state': state,
                 'account': found[1].label if found else None}
        if found:
            entry['created_at'] = found[0]['created_at'] or entry['created_at']
            if asset['status'] == 'failed' and found[0]['usable']:
                # 本机登记失败但远端可用，以远端为准。引用前会恢复本机记录。
                entry.update(status='active', error=None, local=False)
            if not entry['local']:
                entry.update(_remote_urls(found[0]))
        entries.append(entry)
    entries.extend(_remote_json(item, account) for external_id, (item, account) in remote.items() if external_id not in by_remote)
    entries.sort(key=lambda entry: (_parsed(entry['created_at']), str(entry['id'])), reverse=True)
    needle = search.casefold()
    matched = [entry for entry in entries if not needle or needle in (entry['name'] or '').casefold()
               or needle in (entry['external_asset_id'] or '').casefold()]
    counts = {name: sum(entry['kind'] == name for entry in matched) for name in KINDS}
    chosen = [entry for entry in matched if not kind or entry['kind'] == kind]
    page = chosen[offset:offset + limit] if limit is not None else chosen
    failed = [state for state in states if not state['ok']]
    status = ('unconfigured' if not accounts else 'pending' if any(state.get('pending') for state in states)
              else 'ok' if not failed else 'partial' if len(failed) < len(states) else 'unavailable')
    return {
        'assets': page, 'total': len(chosen), 'kind_counts': counts,
        'has_more': limit is not None and offset + len(page) < len(chosen),
        'remote': {'state': status, 'accounts': states,
                   'fetched_at': read_from.isoformat() if read_from else None},
    }


# ---- 远端文件：只在预览、下载或引用时读取，缓存由工作区清理回收 ----

def _cache_dir(account):
    return Path(storage.WORKSPACE_ASSET_DIR).absolute() / 'cupsy_assets' / 'remote_cache' / account.key


def _cached(account, external_id):
    for path in _cache_dir(account).glob(f'{external_id}.*'):
        # 原文件名只有一个点。封面及生成中的临时文件在原文件名后追加，不能当成原文件。
        if path.name.count('.') == 1 and path.is_file():
            return path
    return None


def _start_download(item, account):
    """同一素材同时只下载一次。刚失败的下载保留几秒，让下一次询问能得到原因。"""
    key = (account.key, item['external_asset_id'])

    def run():
        try:
            return _cached(account, item['external_asset_id']) or _download(item, account)
        finally:
            finished[0] = time.monotonic()

    with _guard:
        for other, (job, moment) in list(_downloads.items()):
            if job.done() and (not job.exception() or time.monotonic() - moment[0] > RECHECK_AGE):
                del _downloads[other]
        if key not in _downloads:
            finished = [0]
            _downloads[key] = (_download_pool.submit(run), finished)
        return _downloads[key][0]


def remote_file(item, account):
    """本机缓存的远端文件。未下载完时抛出 CupsyPending，下载在后台继续。"""
    cached = _cached(account, item['external_asset_id'])
    if cached:
        return cached
    job = _start_download(item, account)
    if not _settled([job], PAGE_WAIT):
        raise CupsyPending('正在从 Cupsy 读取文件，请稍候')
    return job.result()


def _download(item, account):
    import canvas_store
    external_id = item['external_asset_id']
    if item['size_bytes'] > MAX_DOWNLOAD_BYTES:
        raise CupsyLibraryError('素材超过 512 MB，请在 Cupsy 网站下载', 413)
    directory = _cache_dir(account)
    directory.mkdir(parents=True, exist_ok=True)
    temporary = directory / f'.{external_id}.{uuid.uuid4().hex}.tmp'
    try:
        # 该地址会跳转到带签名的对象存储。requests 跨域跳转时自动移除 Authorization。
        deadline = time.monotonic() + DOWNLOAD_DEADLINE + item['size_bytes'] / DOWNLOAD_MIN_RATE
        with HTTP_ONCE.get(f'{account.endpoint}/v1/assets/{external_id}/content', headers=account.headers,
                           timeout=DOWNLOAD_TIMEOUT, stream=True) as response:
            if response.status_code == 404:
                raise CupsyLibraryError('Cupsy 上已没有该素材的文件', 404)
            if response.status_code != 200:
                raise CupsyLibraryError(_failure(response))
            size = 0
            with temporary.open('wb') as handle:
                for chunk in _chunks(response, deadline):
                    size += len(chunk)
                    if size > MAX_DOWNLOAD_BYTES:
                        raise CupsyLibraryError('素材超过 512 MB，请在 Cupsy 网站下载', 413)
                    handle.write(chunk)
            expected = response.headers.get('Content-Length', '')
            if expected.isdigit() and not response.headers.get('Content-Encoding') and int(expected) != size:
                raise CupsyLibraryError('素材下载不完整，请重试')
        try:
            mime, extension = canvas_store._detect_media(temporary)
        except canvas_store.CanvasError as error:
            raise CupsyLibraryError(f'无法使用该 Cupsy 素材：{error}', 415) from error
        if mime.split('/')[0] != item['kind']:
            raise CupsyLibraryError('Cupsy 素材的文件类型与登记不符', 415)
        target = directory / f'{external_id}{extension}'
        os.replace(temporary, target)
        return target
    except (requests.RequestException, HTTPError, OSError) as error:
        # 异常文本可能带签名地址，只返回固定说明。
        raise CupsyLibraryError('Cupsy 素材下载失败，请重试') from error
    finally:
        temporary.unlink(missing_ok=True)


def cover(path, kind):
    """本机文件的 320px 封面，视频取第一帧。"""
    if kind == 'image':
        return storage.cached_image_thumbnail(path)
    from media_library import video_cover
    target = video_cover(Path(path), Path(f'{path}.thumb.webp'))
    if target is None:
        raise ValueError('video cover unavailable')
    return target


def _prepare_thumbnail(item, account):
    key = (account.key, item['external_asset_id'])
    try:
        # 已在后台线程，等到下载结束为止。
        source = _cached(account, item['external_asset_id']) or _start_download(item, account).result()
        cover(str(source), item['kind'])
        outcome = None
    except Exception:  # noqa: BLE001  后台线程只记录失败，接口返回固定说明
        outcome = time.monotonic()
    with _guard:
        if outcome is None:
            _thumbnail_jobs.pop(key, None)
        else:
            _thumbnail_jobs[key] = outcome


def thumbnail(item, account):
    """已生成时返回路径；否则交给后台生成并返回 None，不占用请求线程。"""
    source = _cached(account, item['external_asset_id'])
    if source and Path(f'{source}.thumb.webp').is_file():
        return cover(str(source), item['kind'])
    if not source and item['kind'] == 'video' and item['size_bytes'] > MAX_COVER_BYTES:
        raise CupsyLibraryError('视频较大，未生成封面', 422)
    key = (account.key, item['external_asset_id'])
    with _guard:
        job = _thumbnail_jobs.get(key)
        if isinstance(job, float):
            if time.monotonic() - job < 60:
                raise CupsyLibraryError('素材预览不可用', 422)
            job = None
        if job is None:
            _thumbnail_jobs[key] = 'running'
            _thumbnail_pool.submit(_prepare_thumbnail, item, account)
    return None


def _place(source, target):
    """优先硬链接，不可用时复制，写完才改为正式文件名。"""
    temporary = target.with_name(f'.{uuid.uuid4().hex}.tmp')
    try:
        try:
            os.link(source, temporary)
        except OSError:
            shutil.copyfile(source, temporary)
        os.replace(temporary, target)
    finally:
        temporary.unlink(missing_ok=True)


def import_asset(external_id):
    """把远端素材登记为本机记录，供引用使用。只下载，不重新上传。"""
    asset = _import(external_id)
    if asset['status'] != 'active':
        raise CupsyLibraryError('该素材或同内容的素材正在处理，请稍后重试', 409)
    return asset


def _import(external_id):
    records = [asset for asset in task_db.list_cupsy_assets() if asset.get('external_asset_id') == external_id]
    known = _preferred(records) if records else None
    if known and known['status'] == 'active' and os.path.isfile(known['local_path']):
        return known
    if known and known['status'] not in ('active', 'failed'):
        return known
    item, account = find(external_id)
    if not item['usable']:
        raise CupsyLibraryError('Cupsy 素材尚未就绪', 409)
    if known and os.path.isfile(known['local_path']):
        return task_db.restore_cupsy_asset(known['id'], asset_uri=item['asset_uri'])
    source = remote_file(item, account)
    digest = hashlib.sha256()
    with source.open('rb') as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b''):
            digest.update(chunk)
    with profile_runtime.profile_scope(account.profile):
        provider = profile_runtime.asset_provider()
    directory = Path(storage.WORKSPACE_ASSET_DIR).absolute() / 'cupsy_assets'
    if account.profile:
        directory = directory / provider.replace(':', '_')
    directory.mkdir(parents=True, exist_ok=True)
    target = directory / f'{digest.hexdigest()}{source.suffix}'
    if not target.is_file():
        _place(source, target)
    if known:
        # 本机记录还在但文件丢失或登记失败：只补回文件和状态，名称和任务关联不变。
        return task_db.restore_cupsy_asset(known['id'], asset_uri=item['asset_uri'], local_path=str(target),
                                           size_bytes=target.stat().st_size)
    row = task_db.register_remote_cupsy_asset(
        provider, item['kind'], digest.hexdigest(), external_id, item['asset_uri'], _remote_name(item),
        item['mime_type'], target.stat().st_size, str(target),
    )
    if row['status'] == 'active' and row['external_asset_id'] != external_id and row['external_asset_id'] not in listing(account).items:
        # 同内容的旧记录指向已不存在的远端素材，改为指向当前这一个。
        task_db.update_provider_asset(row['id'], external_asset_id=external_id, asset_uri=item['asset_uri'])
        row = task_db.get_provider_asset(row['id'])
    return row


# ---- 删除 ----

def _removed_remotely(external_id):
    """远端删除成功后从已读列表移除，并清掉预览缓存。"""
    with _guard:
        _removed[external_id] = time.monotonic()
        for _, _, known in _listings.values():
            if known:
                known.items.pop(external_id, None)
    for account in current_accounts():
        for path in _cache_dir(account).glob(f'{external_id}.*'):
            path.unlink(missing_ok=True)


def _delete_from(account, external_id):
    """返回 'deleted'、'absent' 或失败说明。"""
    try:
        response = HTTP.delete(f'{account.endpoint}/v1/assets/{external_id}', headers=account.headers, timeout=(10, 30))
    except requests.RequestException:
        return 'Cupsy 素材删除失败：暂时无法连接 Cupsy'
    if response.status_code in (200, 204):
        return 'deleted'
    return 'absent' if response.status_code == 404 else f'Cupsy 素材删除失败：{_failure(response)}'


def _default_upload_account():
    """没有选择配置时上传所用的账户，即默认视频配置。"""
    with profile_runtime.profile_scope(None):
        return account_from(_default_settings())


def _uploaded_to_current_default(asset):
    """没有记录账户的旧素材，上传时用的是当时的默认视频配置。

    该配置从素材登记以来一直启用、账户没有变过时，才能说素材属于当前默认账户。
    """
    from provider_profiles import load_profile, load_source_profile
    source = load_source_profile('video', 'cupsy')
    if source is None:
        return True  # 只有 config.json 一份配置
    current = account_from({**source['settings'], 'api_key': source['api_key']})
    # 原默认配置删除后会改用其他配置，那不是上传时的账户。
    if not source.get('source_key') or not source['enabled'] or not current:
        return False
    registered = _parsed(asset.get('created_at'))
    for revision in range(source['revision'], 0, -1):
        profile = load_profile(source['id'], revision)
        account = account_from({**profile['settings'], 'api_key': profile['api_key']})
        if not account or account.key != current.key:
            return False
        if _parsed(profile.get('updated_at')) <= registered:
            return True
    return False


def delete_remote(external_id, asset=None):
    """见 _delete_remote。同时进行的删除过多时直接拒绝，不占用请求线程排队。"""
    if not _deleting.acquire(blocking=False):
        return False, 503, '正在处理其他删除，请稍后重试'
    try:
        return _delete_remote(external_id, asset)
    finally:
        _deleting.release()


def _delete_remote(external_id, asset):
    """从素材所在账户删除。返回 (是否成功, 状态码, 说明)。

    成功只有两种：远端确认已删除，或能确定归属的账户确认素材已不存在。其余情况一律保留本机记录。
    """
    try:
        accounts, certain = [find(external_id)[1]], True
    except CupsyLibraryError as error:
        if not asset:
            return False, error.status, str(error)
        recorded = _recorded_account(asset)
        # 没有记录账户的旧素材只能逐个账户尝试，全部确认不存在才算已删除。
        accounts, certain = ([recorded], True) if recorded else (current_accounts(), _uploaded_to_current_default(asset))
    if not accounts:
        return False, 409, '没有启用的 Cupsy 接口配置，无法删除远端素材'
    outcomes = []
    for account in accounts:
        outcomes.append(_delete_from(account, external_id))
        if outcomes[-1] == 'deleted':
            break
    if outcomes[-1] != 'deleted':
        problem = next((outcome for outcome in outcomes if outcome != 'absent'), None)
        if problem:
            return False, 502, problem
        if not certain:
            return False, 409, '现有账户中没有该素材，它可能属于更换前或已停用的 Cupsy 账户，本机记录已保留'
    _removed_remotely(external_id)
    return True, 200, None


def register_routes(app, asset_json):
    def located(external_id):
        # 只服务当前账户列表里的素材，不能借此读取任意远端 ID。
        return find(external_id, preview=True)

    def refused(error):
        response = jsonify(success=False, pending=isinstance(error, CupsyPending), error=str(error))
        response.headers['Cache-Control'] = 'no-store'
        return response, error.status

    @app.route('/api/cupsy/remote-assets/<external_id>/prepare', methods=['POST'])
    def cupsy_remote_prepare(external_id):
        """预览和下载前调用。返回 pending 时页面稍后再问，下载在后台继续。"""
        try:
            remote_file(*located(external_id))
        except CupsyPending:
            return jsonify(success=True, pending=True), 202
        except CupsyLibraryError as error:
            return refused(error)
        return jsonify(success=True, pending=False)

    @app.route('/api/cupsy/remote-assets/<external_id>/content', methods=['GET', 'HEAD'])
    def cupsy_remote_content(external_id):
        try:
            path = remote_file(*located(external_id))
        except CupsyLibraryError as error:
            return refused(error)
        return send_file(path, conditional=True)

    @app.route('/api/cupsy/remote-assets/<external_id>/thumbnail', methods=['GET', 'HEAD'])
    def cupsy_remote_thumbnail(external_id):
        try:
            item, account = located(external_id)
            if item['kind'] == 'audio':
                raise CupsyLibraryError('素材不存在', 404)
            path = thumbnail(item, account)
        except CupsyPending:
            path = None
        except CupsyLibraryError as error:
            return refused(error)
        except (OSError, ValueError):
            return jsonify(success=False, error='素材预览不可用'), 422
        if path is None:
            response = jsonify(success=True, pending=True)
            response.headers['Cache-Control'] = 'no-store'
            return response, 202
        return send_file(path, mimetype='image/webp', conditional=True, max_age=3600)

    @app.route('/api/cupsy/remote-assets/import', methods=['POST'])
    def cupsy_remote_import():
        ids = (request.get_json(silent=True) or {}).get('external_ids')
        if (not isinstance(ids, list) or not 1 <= len(ids) <= 100
                or any(not isinstance(value, str) or not REMOTE_ID.fullmatch(value) for value in ids)):
            return jsonify(success=False, error='请选择 1 至 100 个有效的 Cupsy 素材'), 400
        try:
            assets = {value: asset_json(import_asset(value)) for value in dict.fromkeys(ids)}
        except CupsyPending:
            return jsonify(success=True, pending=True), 202
        except CupsyLibraryError as error:
            return refused(error)
        return jsonify(success=True, assets=assets)
