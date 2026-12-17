"""Cross-process Bilibili read budget shared with lib/bili-read-budget.mjs.

Only the verified Node-adapter child skips a second debit. Standalone MCP calls
are recorded atomically in the same per-account JSON ledger. No credentials or
message content are persisted here. Unknown/corrupt state fails closed.
"""
import contextlib
from contextvars import ContextVar
import functools
import inspect
from urllib.parse import urlsplit
import json
import os
import re
import time
import uuid
from pathlib import Path

class ReadBudgetDeferred(Exception):
    def __init__(self, reason='ledger-busy'):
        super().__init__('B站共享读取保护中')
        self.reason=reason


def _is_alive(pid):
    if not isinstance(pid,int) or isinstance(pid,bool) or pid<=0:
        return True
    if os.name=='nt':
        try:
            import ctypes
            h=ctypes.windll.kernel32.OpenProcess(0x1000,False,pid)
            if not h:return True # Can't establish death => don't delete.
            try:
                code=ctypes.c_ulong(0)
                if not ctypes.windll.kernel32.GetExitCodeProcess(h,ctypes.byref(code)):
                    return True
                return code.value==259
            finally:ctypes.windll.kernel32.CloseHandle(h)
        except (OSError,AttributeError):return True
    try:os.kill(pid,0);return True
    except ProcessLookupError:return False
    except OSError:return True

@contextlib.contextmanager
def _lock(file):
    lock=Path(str(file)+'.read-lock')
    ident=uuid.uuid4().hex
    data={'pid':os.getpid(),'token':ident,'at':int(time.time()*1000)}
    def claim():
        with lock.open('x',encoding='utf8') as f:json.dump(data,f)
    try:claim()
    except FileExistsError:
        try:
            age=time.time()-lock.lstat().st_mtime
            previous=json.loads(lock.read_text(encoding='utf8')) if age>30 and not lock.is_symlink() and lock.is_file() else None
            if previous and re.fullmatch(r'[0-9a-f]{32}',str(previous.get('token',''))) and not _is_alive(previous.get('pid')):
                # Same exclusive stale-reclaim guard as Node. Do not recover a
                # crashed guard automatically: ambiguity requires manual review.
                guard=Path(str(lock)+'.reclaim')
                try:fd=os.open(guard,os.O_CREAT|os.O_EXCL|os.O_WRONLY,0o600)
                except OSError:raise ReadBudgetDeferred('ledger-busy') from None
                try:
                    if not lock.is_symlink() and lock.is_file() and time.time()-lock.lstat().st_mtime>30:
                        current=json.loads(lock.read_text(encoding='utf8'))
                        if current.get('token')==previous['token'] and not _is_alive(current.get('pid')):lock.unlink()
                finally:
                    os.close(fd)
                    try:guard.unlink()
                    except OSError:pass
        except (OSError,ValueError,TypeError):pass
        try:claim()
        except FileExistsError:raise ReadBudgetDeferred('ledger-busy') from None
    try:yield
    finally:
        try:
            if not lock.is_symlink() and lock.is_file() and json.loads(lock.read_text(encoding='utf8')).get('token')==ident:lock.unlink()
        except (OSError,ValueError,TypeError):pass


def assert_account_review_clear(root):
    # The presence of these existing markers is sufficient to block, even when
    # their payload or link target is damaged. Never treat an unknown entry as clear.
    for name in ('restore-freeze.json','account-login-pending.json'):
        try:(root/name).lstat()
        except FileNotFoundError:continue
        except OSError:raise ReadBudgetDeferred('account-unverified') from None
        raise ReadBudgetDeferred('account-unverified')


def _runtime(home, *, with_generation=False, create=True):
    root=Path(home).resolve()
    assert_account_review_clear(root)
    path=root/'account-binding.json'
    if path.is_symlink() or not path.is_file() or path.stat().st_size>20000:
        raise ReadBudgetDeferred('account-unverified')
    try:
        info=json.loads(path.read_text(encoding='utf8'))
        uid=str(info['activeUid'])
        if (not re.fullmatch(r'[1-9][0-9]{0,18}',uid)
            or info.get('reviewRequired') or info.get('restartRequired')):
            raise ValueError('account-review')
        cred=root/'bili_credential.json'
        if cred.is_symlink() or not cred.is_file() or cred.stat().st_size>32000:
            raise ValueError('credential-unavailable')
        current=json.loads(cred.read_text(encoding='utf8'))
        if str(current.get('dedeuserid'))!=uid:raise ValueError('credential-mismatch')
    except (OSError,ValueError,KeyError,TypeError):raise ReadBudgetDeferred('account-unverified') from None
    folder=root/'accounts'/uid/'runtime'
    if any(p.is_symlink() for p in (root/'accounts',root/'accounts'/uid,folder)):raise ReadBudgetDeferred('unsafe-account-runtime')
    if create: folder.mkdir(mode=0o700,parents=True,exist_ok=True)
    if with_generation:
        generation = info.get('generation')
        if type(generation) is not int or generation < 0:
            raise ReadBudgetDeferred('account-unverified')
        return folder, generation
    return folder


# NET-01 passive diagnostics: the same 48h history horizon as the read budget,
# separate files, no quota or authorization decisions. Capture account before
# dispatch; never use a later account to attribute a completed request.
_HTTP_HOME_PATHS = frozenset(('/x/web-interface/nav',
    '/x/web-interface/wbi/index/top/feed/rcmd', '/x/web-interface/index/top/rcmd'))

# Media identifiers are deliberately synthetic: signed CDN URLs, hostnames,
# range offsets, video IDs and subtitle paths are not persisted.
_HTTP_MEDIA_PATHS = {
    'video-cdn': ('media.bilibili', '/video'),
    'preview-image': ('media.bilibili', '/preview-image'),
    'preview-index': ('media.bilibili', '/preview-index'),
    'subtitle': ('media.bilibili', '/subtitle'),
    # yt-dlp includes extractor/API calls as well as audio transfer.
    'asr-ytdlp': ('media.bilibili', '/asr-ytdlp'),
}
_HTTP_SDK_PAIR = ('sdk.bilibili', '/client-request')
_SDK_READ_SCOPE = ContextVar('sdk-read-http-scope', default=None)
_HTTP_PREVIEW_PATHS = frozenset(('/x/web-interface/view', '/x/player/videoshot',
    '/x/player/playurl', '/x/player/wbi/playurl'))

def begin_home_http_observation(path):
    return begin_http_observation('home-recommendations', 'api.bilibili.com', path)


def begin_media_http_observation(kind):
    pair = _HTTP_MEDIA_PATHS.get(kind)
    return begin_http_observation(kind, *pair) if pair else lambda **kwargs: None


def capture_asr_http_observer():
    """Pin the original verified account for a single ASR download task.

    If the binding becomes unavailable or changes, subsequent calls are not
    attributed to the new account. The transport remains entirely unchanged.
    """
    try:
        home = os.environ['BILI_DUTY_HOME']
        scope = _runtime(home, with_generation=True)
    except Exception:
        return lambda: (lambda **kwargs: None)
    def begin():
        return begin_http_observation('asr-ytdlp', *_HTTP_MEDIA_PATHS['asr-ytdlp'],
                                      expected_scope=scope)
    return begin


def begin_http_observation(kind, host, path, *, expected_scope=None):
    try:
        valid = ((kind == 'home-recommendations' and host == 'api.bilibili.com' and path in _HTTP_HOME_PATHS)
                 or (kind == 'preview-metadata' and host == 'api.bilibili.com' and path in _HTTP_PREVIEW_PATHS)
                 or _HTTP_MEDIA_PATHS.get(kind) == (host, path)
                 or (kind == 'sdk-read-http' and (host, path) == _HTTP_SDK_PAIR))
        if not valid or not os.environ.get('BILI_DUTY_HOME'):
            return lambda **kwargs: None
        home = os.environ['BILI_DUTY_HOME']
        if expected_scope is None:
            folder = _runtime(home)
        else:
            scope = _runtime(home, with_generation=True, create=False)
            if scope != expected_scope: return lambda **kwargs: None
            folder = scope[0]
        at = int(time.time()*1000)
    except Exception:
        return lambda **kwargs: None
    ended = False
    def finish(status=None, code=None):
        nonlocal ended
        if ended: return
        ended = True
        try:
            # Never follow a symlink in the diagnostic destination.
            if any(p.is_symlink() for p in (folder, *folder.parents)): return
            hour = at // 3600000
            file = folder / f'bili-http-python-{hour}.jsonl'
            if file.is_symlink() or (file.exists() and not file.is_file()): return
            row = dict(at=at, finishedAt=int(time.time()*1000), source='python',
                       kind=kind, host=host, path=path,
                       status=status if type(status) is int else None,
                       code=code if type(code) is int else None)
            fd = os.open(file, os.O_WRONLY | os.O_CREAT | os.O_APPEND | getattr(os,'O_NOFOLLOW',0), 0o600)
            try: os.write(fd, (json.dumps(row, ensure_ascii=True)+'\n').encode('utf8'))
            finally: os.close(fd)
            for old in folder.glob('bili-http-python-*.jsonl'):
                match = re.fullmatch(r'bili-http-python-(\d+)\.jsonl', old.name)
                if match and (int(match[1])+1)*3600000 <= int(time.time()*1000)-48*3600000:
                    if not old.is_symlink() and old.is_file(): old.unlink()
        except Exception:
            pass  # Observability never changes the original result.
    return finish


def _sdk_observed_url(value):
    # Classify only known Bilibili hosts. The URL and its parameters never
    # reach disk or the diagnostic result; this is not a network access gate.
    if not isinstance(value, str): return False
    try:
        parsed = urlsplit(value)
        host = parsed.hostname or ''
        return parsed.scheme in ('http', 'https') and any(host == suffix or host.endswith('.' + suffix)
            for suffix in ('bilibili.com', 'bilibili.cn', 'hdslb.com', 'bilivideo.com', 'bilivideo.cn'))
    except ValueError:
        return False


def _install_sdk_read_observer(client):
    """Optional per-instance SDK request adapter, never a global transport hook.

    Probe the actual async URL-bearing request contract; leave unsupported
    clients untouched. No backend switch, retry or response body inspection.
    """
    try:
        original = client.request
        if getattr(original, '_dsh_net01_sdk_read', False): return True
        if not inspect.iscoroutinefunction(original): return False
        signature = inspect.signature(original)
        if 'url' not in signature.parameters: return False
        @functools.wraps(original)
        async def observed(*args, **kwargs):
            finish = None
            try:
                scope = _SDK_READ_SCOPE.get()
                if scope and scope['active']:
                    url = signature.bind(*args, **kwargs).arguments.get('url')
                    if _sdk_observed_url(url):
                        finish = begin_http_observation('sdk-read-http', *_HTTP_SDK_PAIR,
                                                        expected_scope=scope['account'])
            except Exception:
                pass
            status = None
            try:
                result = await original(*args, **kwargs)
                if finish:
                    try:
                        # Only explicit HTTP status attributes. SDK's generic
                        # code may mean a platform code; never assume HTTP.
                        for attr in ('status', 'status_code'):
                            value = getattr(result, attr, None)
                            if type(value) is int and 100 <= value <= 599:
                                status = value
                                break
                    except Exception:
                        pass
                return result
            finally:
                if finish:
                    try: finish(status=status)
                    except Exception: pass
        observed._dsh_net01_sdk_read = True
        client.request = observed
        return True
    except Exception:
        return False


@contextlib.contextmanager
def sdk_read_http_observation(get_client=None):
    """Activate only during an already authorized MCP read operation.

    Pin the account generation at entry, then use a ContextVar so parallel
    calls never borrow a different task's binding. An unverified or unavailable
    SDK simply has no observations; the original read proceeds unchanged.
    """
    token = _SDK_READ_SCOPE.set(None)
    scope = None
    try:
        home = os.environ.get('BILI_DUTY_HOME')
        if home:
            account = _runtime(home, with_generation=True)
            if get_client is None:
                from bilibili_api import get_client
            if _install_sdk_read_observer(get_client()):
                scope = {'account': account, 'active': True}
                _SDK_READ_SCOPE.set(scope)
    except Exception:
        pass
    try:
        yield
    finally:
        if scope is not None: scope['active'] = False
        _SDK_READ_SCOPE.reset(token)


# Same policy as lib/bili-read-budget.mjs; shared persisted deadline/marker.
_SOCIAL_OBSERVATION_MS = 2 * 60 * 60_000
_SOCIAL_INTERVAL_MS = 5 * 60_000
_LEGACY_SOCIAL_OBSERVATION_MS = 6 * 60 * 60_000


def _ledger(file):
    try:entry=file.lstat()
    except FileNotFoundError:entry=None
    except OSError:raise ReadBudgetDeferred('ledger-invalid') from None
    if entry is None:
        return {'version':1,'attempts':[],'blockedUntil':0,'backoffCount':0,
                'lastReason':'','lastErrorAt':0,'lastDmListAttemptAt':0,
                'lastDmMessagesAttemptAt':0,'dmListRateLevel':0,'lastDmRateLimitAt':0,
                'lastDmRateDecayAt':0,'socialProtectionUntil':0,'socialSafeUntil':0,
                'socialObservationMs':_SOCIAL_OBSERVATION_MS,'lastReadAtByKind':{}}
    if file.is_symlink() or not file.is_file() or file.stat().st_size>600000:
        raise ReadBudgetDeferred('ledger-invalid')
    try:
        data=json.loads(file.read_text(encoding='utf8'))
        if (data.get('version')!=1 or not isinstance(data.get('attempts'),list)
           or not isinstance(data.get('blockedUntil'),int) or not isinstance(data.get('backoffCount'),int)):
            raise ValueError()
        until=data.get('socialSafeUntil',0)
        if not isinstance(until,int):raise ValueError()
        if data.get('socialObservationMs') is None:
            until=max(0,until-(_LEGACY_SOCIAL_OBSERVATION_MS-_SOCIAL_OBSERVATION_MS))
        data.update(socialProtectionUntil=0,socialSafeUntil=until,socialObservationMs=_SOCIAL_OBSERVATION_MS)
        return data
    except (OSError,ValueError,TypeError):raise ReadBudgetDeferred('ledger-invalid') from None


def _save(file,data):
    tmp=file.with_name(file.name+'.'+str(os.getpid())+'.'+uuid.uuid4().hex+'.tmp')
    with tmp.open('x',encoding='utf8') as f:json.dump(data,f,ensure_ascii=True,separators=(',',':'))
    try:os.replace(tmp,file)
    finally:
        try:tmp.unlink()
        except FileNotFoundError:pass


def _limits():
    def bound(key,fallback,low,high):
        try:return min(high,max(low,int(os.environ.get(key, fallback))))
        except (ValueError,TypeError):return fallback
    minute=bound('BILI_SHARED_READ_MINUTE_LIMIT',30,5,180)
    return minute,bound('BILI_SHARED_READ_HOUR_LIMIT',450,minute,6000)


def _acquire(file,kind):
    at=int(time.time()*1000)
    with _lock(file):
        data=_ledger(file)
        attempts=[a for a in data.get('attempts',[]) if isinstance(a,dict) and
                  isinstance(a.get('at'),int) and at-3600000<a['at']<=at+60000]
        minute,hour=_limits()
        fresh=[a for a in attempts if at-a['at']<60000]
        if data.get('blockedUntil',0)>at:raise ReadBudgetDeferred('platform-cooldown')
        if len(fresh)>=minute or len(attempts)>=hour:raise ReadBudgetDeferred('shared-budget')
        # Same existing notification protection window and endpoint spacing as Node.
        social_tools={'social-unread','mcp:bili_unread_messages','mcp:bili_received_replies','mcp:bili_received_at_and_likes','mcp:bili_dynamic_reply_inbox'}
        if kind in social_tools and data.get('socialSafeUntil',0)>at:
            last=max([data.get('lastReadAtByKind',{}).get(kind,0)]+[a['at'] for a in attempts if a.get('kind')==kind])
            if last and last+_SOCIAL_INTERVAL_MS>at:
                raise ReadBudgetDeferred('social-rate-protection')
        attempts.append({'kind':kind[:35],'at':at})
        data['attempts']=attempts[-6000:]
        data.setdefault('lastReadAtByKind',{})[kind[:35]]=at
        _save(file,data)


def _note_limit(file,kind):
    at=int(time.time()*1000)
    with _lock(file):
        data=_ledger(file)
        count=min(7,int(data.get('backoffCount',0))+1)
        data.update({'backoffCount':count,'blockedUntil':max(data.get('blockedUntil',0),at+min(1800000,300000*2**(count-1))),
                    'lastReason':'B站拒绝请求或要求验证','lastErrorAt':at,'lastRateLimitKind':kind[:35],
                    'socialProtectionUntil':0,
                    'socialSafeUntil':max(data.get('socialSafeUntil',0),at+_SOCIAL_OBSERVATION_MS)})
        _save(file,data)


def _limited(result):
    if isinstance(result,dict):
        return (result.get('code') in (-509,-412,-352,429)
                or result.get('status') in (403,412,429,'platform_rate_limited')
                or result.get('failureCode') == 'metadata-rate-limited')
    if isinstance(result,str):
        try:return _limited(json.loads(result))
        except (TypeError,ValueError):return bool(re.search(r'code\s*[=:：]\s*-(?:509|412|352)|请求过于频繁|rate.?limit',result[:500],re.I))
    return False

@contextlib.contextmanager
def shared_read_budget(home,tool,*,node_owned=False):
    if node_owned:
        yield lambda result:None
        return
    if not home:raise ReadBudgetDeferred('account-unverified')
    file=_runtime(home)/'bili-read-budget.json'
    kind='mcp:'+tool
    _acquire(file,kind)
    def receipt(result):
        if _limited(result):_note_limit(file,kind)
    try:yield receipt
    except Exception as exc:
        if _limited(str(exc)):
            _note_limit(file,kind)
        raise
