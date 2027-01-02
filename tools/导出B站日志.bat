@echo off
setlocal
set "BILI_EXPORT_SCRIPT=%~f0"
set "BILI_EXPORT_DIR=%~dp0"
if not defined BILI_EXPORT_STATUS_URL set "BILI_EXPORT_STATUS_URL="
set "BILI_EXPORT_NO_PAUSE=0"
set "BILI_EXPORT_PYTHON_ARG="
set "BILI_EXPORT_STRICT=0"
set "BILI_EXPORT_FULL_MEMORY=1"
set "BILI_EXPORT_EXCLUDE_PRIVATE=0"
set "BILI_EXPORT_BINARY_EVIDENCE=0"
set "BILI_EXPORT_LIVE_SNAPSHOT_FILE="
set "BILI_EXPORT_PORTABLE_SUMMARY=0"
set "BILI_EXPORT_ROOT="
:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--full-memory" (
  set "BILI_EXPORT_FULL_MEMORY=1"
  set "BILI_EXPORT_EXCLUDE_PRIVATE=0"
  shift
  goto parse_args
)
if /I "%~1"=="--include-binary-evidence" (
  set "BILI_EXPORT_FULL_MEMORY=1"
  set "BILI_EXPORT_BINARY_EVIDENCE=1"
  set "BILI_EXPORT_EXCLUDE_PRIVATE=0"
  shift
  goto parse_args
)
if /I "%~1"=="--root" (
  if "%~2"=="" (echo Missing original data root after --root & exit /b 2)
  set "BILI_EXPORT_ROOT=%~2"
  shift
  shift
  goto parse_args
)
if /I "%~1"=="--strict" (
  set "BILI_EXPORT_STRICT=1"
  shift
  goto parse_args
)
if /I "%~1"=="--no-pause" (
  set "BILI_EXPORT_NO_PAUSE=1"
  shift
  goto parse_args
)
if /I "%~1"=="--python" (
  if "%~2"=="" (echo Missing interpreter path after --python & exit /b 2)
  set "BILI_EXPORT_PYTHON_ARG=%~2"
  shift
  shift
  goto parse_args
)
if /I "%~1"=="--status-url" (
  if "%~2"=="" (echo Missing URL after --status-url & exit /b 2)
  set "BILI_EXPORT_STATUS_URL=%~2"
  shift
  shift
  goto parse_args
)
echo Unsupported argument: %~1
echo Usage: %~nx0 [--strict] [--no-pause] [--full-memory] [--include-binary-evidence] [--root "C:\path\bili-duty"] [--python "C:\path\to\python.exe"] [--status-url http://127.0.0.1:PORT/api/bili-duty/manage]
exit /b 2
:args_done
echo.
echo Developer export includes raw private DM ledgers, messages, memory and business state by default.
echo Keep this ZIP private. Authentication files remain excluded; raw text may still contain sensitive data.
echo Large optional binary evidence is omitted unless --include-binary-evidence is specified.
REM The management URL is not inferable reliably from archived on-disk data.
REM Prompt in interactive mode; automated --no-pause needs --status-url explicitly.
if not defined BILI_EXPORT_STATUS_URL if "%BILI_EXPORT_NO_PAUSE%"=="0" (
  echo.
  echo Paste the local DSH management page URL from the browser to capture LIVE Life timer status.
  echo Example: http://127.0.0.1:3080/api/bili-duty/manage
  echo The endpoint requires owner access. A standalone BAT cannot reuse browser login.
  echo If unavailable, also export runtime diagnostics from the signed-in management center.
  echo Press Enter to skip; ZIP will mark live scheduler as NOT CAPTURED.
  set /p "BILI_EXPORT_STATUS_URL=Local DSH URL: "
)
powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; $s=[IO.File]::ReadAllText($env:BILI_EXPORT_SCRIPT,[Text.Encoding]::UTF8); $marker='# POWERSHELL_PAYLOAD_BEGIN'; $i=$s.LastIndexOf($marker); if($i -lt 0){throw 'Missing payload marker'}; Invoke-Expression $s.Substring($i+$marker.Length)"
set "RESULT=%ERRORLEVEL%"
if "%BILI_EXPORT_NO_PAUSE%"=="0" pause
exit /b %RESULT%
# POWERSHELL_PAYLOAD_BEGIN
$ErrorActionPreference = 'Stop'
$root = if ($env:BILI_EXPORT_ROOT) { $env:BILI_EXPORT_ROOT } elseif ($env:DSH_HOME) { Join-Path $env:DSH_HOME 'bili-duty' } else { Join-Path $env:USERPROFILE '.dsh\bili-duty' }
$root = [IO.Path]::GetFullPath($root)
$bootstrapPointer = Join-Path (Split-Path -Parent $root) '.bili-duty-location-v1.json'
if (-not (Test-Path -LiteralPath $root -PathType Container) -and -not (Test-Path -LiteralPath $bootstrapPointer)) { throw "Source directory not found: $root" }
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$stamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$dest = Join-Path $env:BILI_EXPORT_DIR ("bili-duty-logs-{0}.zip" -f $stamp)
if (Test-Path -LiteralPath $dest) { throw "Archive already exists: $dest" }
$errors = New-Object 'System.Collections.Generic.List[string]'
$warnings = New-Object 'System.Collections.Generic.List[string]'
$scanErrors = @()
$count = 0
$work = Join-Path $env:TEMP ('dafeiyu-export-' + [Guid]::NewGuid().ToString('N'))
$helper = Join-Path $work 'diagnostic_helper.py'
$generated = Join-Path $work 'collected'
$diagCompleted = $false
$coverageComplete = $false
$usedPython = ''
New-Item -ItemType Directory -Path $generated -Force | Out-Null
try {
  $pythonBody = @'
# Embedded standard-library helper for the standalone Windows batch exporter.
# No model/platform writes. Direct local developer BAT defaults to full private evidence; management payload retains its separate explicit profile.
import collections
import hashlib
from contextlib import closing
import datetime as dt
import json
import os
from pathlib import Path
import re
import sqlite3
import shutil
import stat
import sys
import time
from urllib.parse import urlparse
from urllib.error import HTTPError
from urllib.request import build_opener, ProxyHandler, Request, HTTPRedirectHandler

original_root = Path(os.path.abspath(sys.argv[1]))
root = original_root
full_memory = os.environ.get("BILI_EXPORT_FULL_MEMORY") == "1" or len(sys.argv) > 4 and sys.argv[4] == "1"
portable_summary = os.environ.get("BILI_EXPORT_PORTABLE_SUMMARY") == "1"
exclude_private = portable_summary or os.environ.get("BILI_EXPORT_EXCLUDE_PRIVATE") == "1"
# Explicit exclusion wins even if a stale environment requests full memory.
full_memory = full_memory and not exclude_private
include_binary = full_memory and os.environ.get("BILI_EXPORT_BINARY_EVIDENCE") == "1"
out = Path(sys.argv[2]).resolve()
status_url = (sys.argv[3] if len(sys.argv) > 3 else '').strip()
out.mkdir(parents=True, exist_ok=True)
(diag := out / '_diagnostics').mkdir(parents=True, exist_ok=True)


PRIVATE_DIAGNOSTIC_OUTPUTS = {'dm-expression-overview.json','dm-inbound-outcomes.json',
    'dm-life-queue-summary.json','natural-chat-diagnostics.json','life-continuity-diagnostics.json',
    'instant-thought-text-evidence.json'}

def dump(name, obj):
    if exclude_private and name in PRIVATE_DIAGNOSTIC_OUTPUTS:
        return
    if exclude_private and name == 'polling-and-model-budget.json' and isinstance(obj, dict):
        obj = dict(obj)
        obj.pop('dmPollCursorAccounts', None)
        obj.pop('dmBackoffReasons', None)
    (diag / name).write_text(json.dumps(obj, ensure_ascii=False, indent=2, sort_keys=True) + '\n', encoding='utf-8')


def read_json(path, limit=1500000):
    try:
        path = Path(path)
        if not path.is_file() or path.stat().st_size > limit:
            return None
        return json.loads(path.read_text(encoding='utf-8-sig'))
    except (OSError, ValueError, UnicodeError):
        return None


# Full mode is explicit local-owner troubleshooting, not a restore or an API.
# Resolve exactly the current roots; never fall back to stale pre-migration state.
MEMORY_DIRS = {'life-memory', 'long-term-memory', 'detail-protection', 'embedding-memory-index'}
PRIVATE_EXPORT_DIRS = MEMORY_DIRS | {'life-opportunities','local-workbench','social-relationships','relationship-channels','social-continuity'}
PRIVATE_EXPORT_FILE = re.compile(r'^(?:dm-|owner-dm-|unified-life-dm-)', re.I)
def excluded_private_export_path(path):
    if not exclude_private:
        return False
    try:
        relative = Path(path).relative_to(root).as_posix()
    except ValueError:
        relative = Path(path).as_posix()
    parts = [part.casefold() for part in relative.split('/') if part]
    if any(part in PRIVATE_EXPORT_DIRS for part in parts):
        return True
    if any(PRIVATE_EXPORT_FILE.match(part) for part in parts):
        return True
    if parts and parts[-1] in {'neural-recall-activity.json','owner-todo-followups.json','natural-expression.json','natural-expression-cooldown.json'}:
        return True
    return False
EXCLUDED_DIRS = {'node_modules', '.git', '.cache', '.hf-cache', 'uv-cache', 'uv-python', 'uv-tools',
                 'pip-cache', 'embedding-runtime', 'projects', 'backups', 'backup', 'disaster-history', 'tmp', 'temp',
                 'vision-attempt-diagnostics', 'instant-thought-recovery', 'vision-cache', 'asr-transcript-cache', 'modeldata', 'pythondata', '.vision-venv', '__pycache__'}
AUTH_NAME = re.compile(r'(^|[-_.])(cookies?|credentials?|secrets?|passwords?|access[-_]?token|refresh[-_]?token|api[-_]?key|auth[-_]?token|sessdata|bili_jct)([-_.]|$)', re.I)
AUTH_KEY = re.compile(r'cookie|credential|password|secret|access.?token|refresh.?token|api.?key|authorization|sessdata|bili.?jct|(^|[_.-])token$', re.I)
DB_FILE = re.compile(r'\.(sqlite3?|db)(-wal|-shm|-journal)?$', re.I)
# Standalone BAT works without the installed JS package. These are the current
# lib/episodic-limits.mjs authority limits; the export regression verifies parity.
EPISODIC_MAX_EPISODES = 16000
EPISODIC_MAX_FILE_BYTES = 24*1024*1024
EPISODIC_DB = 'episodic-v1.sqlite3'
EPISODIC_REL = 'life-memory/' + EPISODIC_DB
EPISODIC_LOCATOR = {'format':'dafeiyu-episodic-sqlite','version':1,'database':EPISODIC_DB}
EPISODIC_JOURNAL = 'life-memory/episodic-cutover-v1.json'
MODEL_EXTS = {'.safetensors', '.gguf', '.onnx', '.pt', '.pth', '.ckpt', '.dll', '.exe', '.so', '.pyd', '.whl', '.msi'}


# Omit only known resource domains, not arbitrary binary files or Life detail attachments.
# The manifest and all textual evidence stay available for recall diagnosis.
MEDIA_EXTS = {'.jpg', '.jpeg', '.png', '.webp', '.gif', '.bmp', '.avif', '.tif', '.tiff',
              '.mp4', '.mkv', '.webm', '.mov', '.avi', '.m4v', '.mp3', '.wav', '.m4a', '.aac', '.flac', '.ogg', '.opus'}
MEDIA_ROOTS = {'life-video-gallery', 'vision-perception-captures', 'comment-memes'}


def optional_binary_reason(relative):
    parts = relative.casefold().split('/')
    suffix = Path(parts[-1]).suffix
    if len(parts) > 1 and parts[0] == 'embedding-memory-index' and (suffix == '.f32' or re.fullmatch(r'vectors-v2(?:-[a-f0-9-]{36})?\.sqlite3(?:\.part)?(?:-journal|-wal|-shm)?', parts[-1])):
        return 'rebuildable-embedding-vectors'
    if len(parts) > 1 and suffix in MEDIA_EXTS:
        if parts[0] in MEDIA_ROOTS:
            return 'optional-' + parts[0] + '-media'
        if re.fullmatch(r'dafeiyu-scene-[a-z0-9_-]{1,64}', parts[0]):
            return 'optional-scene-media'
    return None


def linked(path):
    st = path.lstat()
    return stat.S_ISLNK(st.st_mode) or bool(getattr(st, 'st_file_attributes', 0) & 0x400)


def checked_dir(value):
    if not isinstance(value, (str, Path)) or not str(value) or str(value).startswith(('\\\\', '//')):
        raise ValueError('non-local data path')
    path = Path(value)
    if not path.is_absolute() or path == Path(path.anchor):
        raise ValueError('non-absolute data directory')
    path = Path(os.path.abspath(path))
    for node in (path, *path.parents):
        if linked(node) or not node.is_dir():
            raise ValueError('linked or missing data directory')
    return path


def marker_json(path, limit=4096):
    if linked(path) or not path.is_file() or path.stat().st_size > limit:
        raise ValueError('unsafe storage marker')
    data = read_json(path, limit)
    if not isinstance(data, dict):
        raise ValueError('invalid storage marker')
    return data


def same_path(a, b):
    return isinstance(a, (str, Path)) and os.path.normcase(str(a)) == os.path.normcase(str(b))


def disjoint(a, b):
    return a != b and a not in b.parents and b not in a.parents


def active_core(base):
    pointer = base.parent / '.bili-duty-location-v1.json'
    if not os.path.lexists(pointer):
        return checked_dir(base)
    checked_dir(base.parent)
    p = marker_json(pointer)
    target = checked_dir(p.get('target'))
    if p.get('version') != 1 or not same_path(p.get('source'), base) or not disjoint(base, target) or not p.get('nonce'):
        raise ValueError('invalid core pointer')
    m = marker_json(target / '.bili-duty-migration-v1.json')
    if m.get('version') != 1 or m.get('ok') is not True or not same_path(m.get('source'), base) or not same_path(m.get('target'), target) or m.get('nonce') != p['nonce']:
        raise ValueError('core migration marker mismatch')
    return target


def active_memory(core):
    layout = core / 'storage-layout-v1.json'
    if not os.path.lexists(layout):
        return core
    obj = marker_json(layout, 16384)
    if obj.get('version') != 1 or not isinstance(obj.get('domains'), dict):
        raise ValueError('invalid storage layout')
    entry = obj['domains'].get('memory')
    if entry is None:
        return core
    if not isinstance(entry, dict) or entry.get('mode') != 'copy' or not entry.get('nonce'):
        raise ValueError('invalid memory pointer')
    target = checked_dir(entry.get('target'))
    if not disjoint(core, target):
        raise ValueError('overlapping memory directory')
    m = marker_json(target / '.dafeiyu-storage-domain-v1.json')
    if m.get('version') != 1 or m.get('domain') != 'memory' or m.get('mode') != 'copy' or m.get('verified') is not True or not same_path(m.get('base'), core) or not same_path(m.get('target'), target) or m.get('nonce') != entry['nonce']:
        raise ValueError('memory migration marker mismatch')
    return target


try:
    root = active_core(original_root)
    dump('resolved-export-root.json', {'ok': True, 'root': str(root), 'originalRoot': str(original_root)})
except (OSError, ValueError, TypeError) as ex:
    dump('resolved-export-root.json', {'ok': False, 'reason': str(ex)})
    # PowerShell must not silently copy an old core as current.
    sys.exit(2)

full_paths = []
full_report = {'requested': full_memory, 'complete': False, 'files': [], 'skipped': [], 'errors': [],
               'coreRoot': str(root), 'memoryRoot': None, 'memorySources': {},
               'binaryEvidence': {'includedByRequest': include_binary, 'omittedFiles': 0,
                                  'omittedRawBytes': 0, 'byReason': {}}}


def redact_config(value):
    if isinstance(value, dict):
        return {k: ('[credential excluded]' if AUTH_KEY.search(k) else redact_config(v)) for k, v in value.items()}
    if isinstance(value, list):
        return [redact_config(v) for v in value]
    return value


def collect_full():
    try:
        mem = active_memory(root)
        full_report['memoryRoot'] = str(mem)
    except (OSError, ValueError, TypeError) as ex:
        mem = None
        full_report['errors'].append({'path': 'memory', 'reason': str(ex)})
    seen = set()

    def visit(base, prefix='', exclude_memory=False):
        try:
            if linked(base) or not base.is_dir():
                raise ValueError('unsafe directory')
        except (OSError, ValueError) as ex:
            full_report['errors'].append({'path': prefix or '.', 'reason': str(ex)})
            return
        def onerror(ex):
            full_report['errors'].append({'path': str(ex.filename), 'reason': type(ex).__name__})
        for parent, dirs, names in os.walk(base, followlinks=False, onerror=onerror):
            here = Path(parent)
            for name in dirs[:]:
                rel = (here / name).relative_to(base).as_posix()
                try:
                    blocked = linked(here / name)
                    if blocked:
                        full_report['skipped'].append({'path': prefix+rel, 'reason': 'linked-directory'})
                except OSError as ex:
                    blocked = True
                    full_report['errors'].append({'path': prefix+rel, 'reason': type(ex).__name__})
                excluded = name.lower() in EXCLUDED_DIRS or name.lower().startswith(('.venv', '.vision-env-', '.vision-retired-', 'backup-before-reinstall')) or (exclude_memory and here == base and name in MEMORY_DIRS) or AUTH_NAME.search(name)
                if blocked or excluded:
                    if excluded:
                        full_report['skipped'].append({'path': prefix+rel, 'reason': 'separate-memory-source-or-excluded-directory'})
                    dirs.remove(name)
            for name in names:
                src = here / name
                rel = prefix + src.relative_to(base).as_posix()
                if name.lower() in ('failed-storyboard.vision', 'model-raw-debug.jsonl', 'model-raw-debug.previous.jsonl'):continue
                if rel.split('/')[0].casefold() in ('_diagnostics', '_export_readme.txt', '_expanded-state', 'sqlite-snapshots'):
                    continue
                try:
                    if linked(src) or not src.is_file():
                        full_report['skipped'].append({'path': rel, 'reason': 'linked-or-special-file'})
                        continue
                    if name.lower() == 'account-login-pending.json' or AUTH_NAME.search(name) or name.lower().startswith('.env') or src.suffix.lower() in ('.key', '.pem', '.pfx', '.p12'):
                        full_report['skipped'].append({'path': rel, 'reason': 'authentication-file'})
                        continue
                    if src.suffix.lower() in MODEL_EXTS or name.lower().endswith(('.part', '.lock')):
                        continue
                    if src.suffix.lower() in ('.pyc', '.pyo') or (name.lower().startswith('bili-duty-logs-') and src.suffix.lower() == '.zip'):
                        full_report['skipped'].append({'path': rel, 'reason': 'generated-cache-or-diagnostic-archive'})
                        continue
                    reason = optional_binary_reason(rel)
                    if reason and not include_binary:
                        size = src.stat().st_size
                        full_report['skipped'].append({'path': rel, 'reason': reason, 'bytes': size})
                        stats = full_report['binaryEvidence']
                        stats['omittedFiles'] += 1
                        stats['omittedRawBytes'] += size
                        totals = stats['byReason'].setdefault(reason, {'files': 0, 'rawBytes': 0})
                        totals['files'] += 1
                        totals['rawBytes'] += size
                        continue
                    if rel.casefold() in seen:
                        raise ValueError('duplicate archive path')
                    seen.add(rel.casefold())
                    if DB_FILE.search(name):
                        if name.lower().endswith(('.db', '.sqlite', '.sqlite3')):
                            full_paths.append((src, Path(rel)))
                        continue
                    dest = out / '_expanded-state' / rel
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    before = src.stat()
                    if 'config' in name.lower() and src.suffix.lower() == '.json':
                        obj = read_json(src, 16*1024*1024)
                        if obj is None:
                            full_report['skipped'].append({'path': rel, 'reason': 'config-not-readable-for-credential-filter'})
                            continue
                        dest.write_text(json.dumps(redact_config(obj), ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
                        capture = 'credential-key-filtered-json'
                    else:
                        shutil.copyfile(src, dest)
                        capture = 'raw'
                    after = src.stat()
                    stable = before.st_size == after.st_size and before.st_mtime_ns == after.st_mtime_ns
                    if not stable:
                        full_report['errors'].append({'path': rel, 'reason': 'source-changed-during-copy'})
                    full_report['files'].append({'path': rel, 'bytes': dest.stat().st_size, 'capture': capture, 'unchangedDuringCopy': stable})
                except (OSError, ValueError, TypeError) as ex:
                    full_report['errors'].append({'path': rel, 'reason': type(ex).__name__})
                    if 'dest' in locals() and dest == out / '_expanded-state' / rel:
                        try: dest.unlink()
                        except OSError: pass
    visit(root, exclude_memory=True)
    for name in sorted(MEMORY_DIRS):
        source = mem / name if mem is not None else None
        present = source is not None and os.path.lexists(source)
        full_report['memorySources'][name] = {'present': present, 'root': str(mem) if mem is not None else None}
        if present:
            visit(source, name+'/')
    if mem is not None and not full_report['memorySources']['life-memory']['present']:
        full_report['errors'].append({'path': 'life-memory', 'reason': 'not-present'})
    # Counts refer to the archived copy, not an inferred model event.
    raw_dir = out / '_expanded-state'
    activity = read_json(raw_dir / 'neural-recall-activity.json', 2*1024*1024)
    episodic = read_json(raw_dir / 'life-memory' / 'episodic.json', 64*1024*1024)
    full_report['recallActivity'] = {'present': isinstance(activity, dict),
        'paths': len(activity.get('paths', [])) if isinstance(activity, dict) and isinstance(activity.get('paths'), list) else None,
        'states': dict(collections.Counter(str(x.get('state')) for x in activity.get('activities', []) if isinstance(x, dict))) if isinstance(activity, dict) and isinstance(activity.get('activities'), list) else {}}
    full_report['episodic'] = {'present': isinstance(episodic, dict),
        **{k: len(episodic[k]) if isinstance(episodic, dict) and isinstance(episodic.get(k), list) else None for k in ('episodes', 'associations', 'pendingVisualDetails')}}
    # A locator is not a memory snapshot. Never count it as an empty library.
    db_paths = [pair for pair in full_paths if pair[1].as_posix() == EPISODIC_REL]
    selected = isinstance(episodic, dict) and episodic.get('format') == EPISODIC_LOCATOR['format']
    if selected or db_paths or (raw_dir / EPISODIC_JOURNAL).exists():
        full_report['episodic'] = {'present': False, 'authority': 'unverified', 'episodes': None,
                                   'associations': None, 'pendingVisualDetails': None}
        if episodic == EPISODIC_LOCATOR and len(db_paths) == 1 and not (raw_dir / EPISODIC_JOURNAL).exists():
            full_report['episodic']['authority'] = 'sqlite-pending-snapshot'
        else:
            full_report['errors'].append({'path': EPISODIC_REL, 'reason': 'episodic-authority-unsettled'})
            full_paths[:] = [pair for pair in full_paths if pair[1].as_posix() != EPISODIC_REL]

    for path, value in [('life-memory/episodic.json', episodic), ('neural-recall-activity.json', activity)]:
        if (raw_dir / path).exists() and not isinstance(value, dict):
            full_report['errors'].append({'path': path, 'reason': 'invalid-or-oversized-json'})
    full_report['complete'] = not full_report['errors']
    dump('memory-export-coverage.json', full_report)


if full_memory:
    collect_full()


def code(value):
    if not isinstance(value, str) or len(value) > 76 or not re.fullmatch(r'[A-Za-z0-9._-]+', value):
        return None
    return value


def number(value):
    return value if isinstance(value, int) and not isinstance(value, bool) and 0 <= value < 10**15 else None


def pick(obj, keys):
    return {key: val for key in keys if isinstance(obj, dict) and (val := obj.get(key)) is not None and isinstance(val, (int, bool, float))}


# Only names/counts/codes, never the prompt, private text, UID, video ID or full config.
config_keys = ['masterEnabled', 'autonomousPlannerEnabled', 'lifeAgentMode',
    'autonomousPlannerMinutes', 'autonomousPlannerDailyLimit', 'autonomousSocialAttentionDailyLimit', 'autonomousPlannerStartHour',
    'autonomousPlannerEndHour', 'videoAgentMinIntervalMinutes',
    'videoAgentReadTargetPerRound', 'videoAgentPickTargetPerRound',
    'homeRecommendationsEnabled', 'autoVideoLike', 'autoVideoCollect',
    'autoComment', 'commentPerRound', 'commentDailyLimit', 'commentTopCooldownMinutes', 'commentReplyCooldownMinutes', 'agentFollowEnabled',
    'commentWatchReplies', 'socialAutoSend', 'dmWatch', 'dmWatchMinutes',
    'dmActivePollEnabled', 'dmActivePollSeconds', 'dmActiveWindowSeconds',
    'dmP6Enabled', 'dmP6MaxBubbles', 'ownerDmAgentEnabled', 'ownerSpontaneousChatEnabled']


malformed_summary_shapes = set()

def summary_mapping(value, label):
    if value is None:
        return {}
    if not isinstance(value, dict):
        malformed_summary_shapes.add(label)
        return {}
    return value

def summary_menu(step):
    value = step.get('menuActions')
    if value is None:
        return []
    if not isinstance(value, list):
        malformed_summary_shapes.add('trace-menu')
        return []
    return value

def safe_config(d):
    d = summary_mapping(d, 'config')
    return {k: v for k in config_keys if (v := d.get(k)) is not None
            and (isinstance(v, bool) or isinstance(v, int) or k == 'lifeAgentMode' and v in ('active','shadow','off'))}


cfg = read_json(root/'config.json')
override = read_json(root/'local-override.json')
def vision_config_diag(config):
    if not isinstance(config, dict):
        return {'present': False}
    mode = config.get('visionMode')
    local_id = config.get('visionLocalModel')
    allowed_local = ('qwen3.5-2b', 'qwen3.5-4b', 'minicpm-v4.7-1b')
    return {'present': True, 'enabled': config.get('visionEnabled') is True,
            'mode': mode if mode in ('independent_local','independent_dsh','independent_native') else 'unknown',
            'localModel': local_id if local_id in allowed_local else 'unset_or_unsupported'}

snapshot = {'sources': {'configFilePresent': (root/'config.json').is_file(),
                        'localOverridePresent': (root/'local-override.json').is_file()},
            'persistedConfig': safe_config(cfg),
            'localOverride': safe_config(override),
            'warning': 'Persisted/override fields are not proof of final host-resolved config; use --status-url for live authoritative values.'}

duty = read_json(root/'state.json')
snapshot['videoDutyState'] = pick(duty, ['count','lastRunAt','lastWhy','day'])
# The current day is a string and lastWhy is a closed enum-ish source. Never copy free text.
if isinstance(duty, dict):
    if re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(duty.get('day',''))):
        snapshot['videoDutyState']['day'] = duty['day']
    x = code(duty.get('lastWhy'))
    if x: snapshot['videoDutyState']['lastWhy'] = x

planner = read_json(root/'autonomous-planner.json')
snapshot['planner'] = pick(planner,['runs','lifeRuns','socialRuns','willingnessRuns',
    'lastAt','modelInputChars','modelOutputChars','modelFailureStreak','modelRetryAt','modelFailureAt'])
if isinstance(planner, dict):
    for k in ['lastResult','modelFailureCode']:
        x = code(planner.get(k))
        if x: snapshot['planner'][k] = x
    if re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(planner.get('day',''))):
        snapshot['planner']['day'] = planner['day']
    recent = planner.get('recent', [])
    snapshot['planner']['recentDecisions'] = [dict(
        (k, v) for k in ['at','action','result','status','code','mode','reason','blocked']
        if (v := x.get(k)) is not None and (number(v) is not None or code(v) is not None))
        for x in recent[-20:] if isinstance(x, dict)] if isinstance(recent, list) else []
if exclude_private:
    for config_view in (snapshot.get('persistedConfig'), snapshot.get('localOverride')):
        if isinstance(config_view, dict):
            for key in list(config_view):
                if key.casefold().startswith('dm') or key.casefold().startswith('ownerdm') or key.casefold().startswith('ownerspontaneouschat'):
                    config_view.pop(key, None)
snapshot['visionSelection'] = {'persisted': vision_config_diag(cfg),
    'localOverride': vision_config_diag(override)}
dump('life-video-launch-state.json', snapshot)

# This was previously absent from exported bundles. Include only a closed,
# privacy-preserving receipt of the last production visual model attempt.
# Do not include BV, model path, source JPEG, answer, raw stderr or account IDs.
vision = read_json(root/'vision-production-last.json', limit=2048)
vision_status = {'present': False}
if isinstance(vision, dict) and vision.get('version') == 1:
    allowed_status = ('analyzed','vision_incomplete','vision_unavailable','timeout','subagent_error',
                      'no_vision_result','empty_result','no_images_confirmed')
    allowed_mode = ('independent_local','independent_dsh')
    allowed_error = ('ollama_service_offline','ollama_model_missing','ollama_http_error',
                     'ollama_request_timeout','ollama_connection_failed',
                     'vision_board_deadline','vision_board_time_mismatch','vision_board_grid_mismatch',
                     'vision_board_truncated','vision_board_empty_answer','vision_board_unsegmented',
                     'vision_board_unclassified')
    if vision.get('mode')=='independent_dsh' and vision.get('status')=='subagent_error' and vision.get('ok') is False:
        allowed_error += (
            'vision-dsh-route-unavailable', 'vision-dsh-host-unavailable', 'vision-dsh-admission',
            'vision-dsh-attachment', 'vision-dsh-image-input', 'vision-dsh-effort',
            'vision-dsh-empty', 'vision-dsh-truncated', 'vision-dsh-rate-limited',
            'vision-dsh-authentication', 'vision-dsh-invalid-request', 'vision-dsh-upstream-gateway',
            'vision-dsh-timeout', 'vision-dsh-network', 'vision-dsh-unclassified')
    at = number(vision.get('at'))
    if (at is not None and isinstance(vision.get('ok'), bool)
            and vision.get('status') in allowed_status
            and vision.get('mode') in allowed_mode):
        vision_status = {'present': True, 'at': at, 'ok': vision['ok'],
                         'status': vision['status'], 'mode': vision['mode'],
                         'errorCode': vision.get('errorCode') if vision.get('errorCode') in allowed_error else 'unknown'}
        if vision['mode'] == 'independent_local' and vision.get('provider') == 'llama.cpp':
            vision_status['provider'] = 'llama.cpp'
            vision_status['mode'] = 'independent_native'
dump('visual-model-last-run.json', vision_status)

video_job=read_json(root/'video-perception-debug-last-run.json',limit=2048)
video_debug={'present':False}
if isinstance(video_job,dict) and video_job.get('version')==1 and video_job.get('status') in ('running','done','error','interrupted'):
    at=number(video_job.get('startedAt'))
    updated=number(video_job.get('updatedAt'))
    if at is not None and updated is not None:
        video_debug={'present':True,'status':video_job['status'],'startedAt':at,'updatedAt':updated,
            'step':max(0,min(6,int(number(video_job.get('step')) or 0))),
            'reason':video_job.get('reason') if video_job.get('reason') in ('video_debug_failed','video_debug_finished','host_restarted','in_progress') else 'unknown'}
dump('video-perception-debug-last-run.json',video_debug)

# DSH mascot probe: redact again at export, never copy raw stdout or model answer.
dsh_diag = read_json(root/'dsh-vision-selftest-last-run.json',limit=8192)
dsh_summary={'present':False}
if isinstance(dsh_diag,dict) and dsh_diag.get('schema')==1 and isinstance(dsh_diag.get('last'),dict):
    row=dsh_diag['last']
    stage_names=('preflight','headlessConfig','headlessConfigReason','headlessConfigFailureLayer','headlessConfigFailureKind','headlessConfigDefaultDump','headlessConfigBaseDump','headlessConfigNodeEnvRetry','headlessConfigWorkdirRetry','headlessConfigLaunchCwd','mcpImage','attachmentBridge','providerApi','modelAnswer')
    stage=lambda v: v if isinstance(v,str) and re.fullmatch(r'[a-z][a-z0-9_]{0,39}',v) else 'unknown'
    status=row.get('status')
    if status in ('idle','running','failed','awaiting_review','approved','rejected'):
        dsh_summary={'present':True,'status':status,
            'at':str(row.get('at',''))[:35] if re.fullmatch(r'[0-9T:.+\-Z]{10,35}',str(row.get('at',''))) else '',
            'routeId':str(row.get('routeId','')) if re.fullmatch(r'[a-f0-9]{16}',str(row.get('routeId',''))) else '',
            'diagnosticCode':stage(row.get('diagnosticCode')),
            'stages':{key:stage(row.get(key)) for key in stage_names},
            'cli':{
                'status':stage(row.get('cliProcess')),
                'exitCode':row['cliExitCode'] if type(row.get('cliExitCode')) is int and -1<=row['cliExitCode']<=255 else -1,
                'stdout':row.get('cliStdout') if row.get('cliStdout') in ('present','empty') else 'unknown',
                'stderr':row.get('cliStderr') if row.get('cliStderr') in ('present','empty') else 'unknown',
                'stderrKind':stage(row.get('cliStderrKind')),
                'nodeErrorCode':stage(row.get('cliNodeErrorCode')),
                'nodeExceptionType':stage(row.get('cliNodeExceptionType'))}}
dump('dsh-vision-selftest-last-run.json',dsh_summary)

life_file = root/'life-agent-events'
rounds=[]
if life_file.is_dir():
    for f in sorted(life_file.glob('*.json'))[:20]:
        d = read_json(f)
        if isinstance(d, dict) and isinstance(d.get('videoRounds'), list):
            for x in d['videoRounds']:
                if not isinstance(x, dict):continue
                row=pick(x,['startedAt','endedAt','pickedCount','exitCode','readTarget','pickTarget'])
                for k in ['source','state','entryMode','commentGate']:
                    v=code(x.get(k))
                    if v:row[k]=v
                comment=x.get('commentDiagnostics',{})
                row['comment']=pick(comment,['reviewed','wanted','passed','insufficient','reviewRejected',
                    'reviewAttempted','reviewDeferred','reviewBlocked','proposed','approved',
                    'blocked','declined','verified','unverified'])
                for k in ('lastReason','selectionLedgerCode'):
                    val=code(comment.get(k)) if isinstance(comment, dict) else None
                    if val: row['comment'][k]=val
                rounds.append(row)
video_diag={'roundsRecorded':len(rounds),
            'sourceStateCounts':dict(collections.Counter((r.get('source','?')+'/'+r.get('state','?')) for r in rounds)),
            'recentRounds':sorted(rounds,key=lambda x:x.get('startedAt',0))[-20:]}
dump('video-agent-rounds.json',video_diag)

trace_rows=[]
inner_menus=collections.Counter()
inner_choices=collections.Counter()
inner_evidence=collections.Counter()
study_windows={}
study_runs=collections.defaultdict(collections.Counter)
def study_window(trace):
    # Do not infer an old trace's version from the currently installed plugin.
    version=trace.get('pluginVersion')
    if not isinstance(version,str) or len(version)>48 or not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+(?:-(?:dev|rc)\.[0-9]+)?',version):
        version='unknown'
    stamp=trace.get('at')
    day='unknown'
    if type(stamp) is int and 0<stamp<253402300799000:
        day=dt.datetime.fromtimestamp(stamp/1000,dt.timezone.utc).date().isoformat()
    return study_windows.setdefault((version,day),collections.Counter()),study_runs[version,day]
context_row_coverage=collections.defaultdict(collections.Counter)
choice_summary_coverage=collections.Counter()
summary_inner_receipts=collections.Counter()
summary_instant_receipts=collections.Counter()
reselection_traces=collections.Counter()
thought_choice_links=collections.Counter()
attention_evidence=collections.Counter()
attention_coverage=collections.Counter()
def valid_attention_ref(value):
    return isinstance(value,str) and re.fullmatch(r'[0-9a-f]{16}',value) is not None

def valid_choice(s):
    return s.get('code') in ('valid','model-accepted','valid-bundle') or s.get('action')=='stop' and s.get('modelScene')=='life-continuation' and s.get('code') in ('fish-chose-rest','fish-chose-enough-evidence','fish-chose-prefer-text','fish-chose-not-interested','fish-chose-later','fish-chose-to-stop')

def observe_attention(steps,ends_at_gap):
    # Only compare within a continuous recorded segment. Invalid choices still
    # delimit their own input and result window. Never export alias digests.
    choices=[i for i,s in enumerate(steps) if isinstance(s,dict) and s.get('type')=='model-choice']
    for pos,i in enumerate(choices):
        choice=steps[i]
        if not valid_choice(choice):continue
        link=choice.get('thoughtLink')
        if link not in ('instant','retained','not-proposed','reference-rejected'):continue
        thought_choice_links[link]+=1
        if link not in ('instant','retained'):continue
        before=steps[choices[pos-1]+1 if pos else 0:i]
        offered=next((s for s in reversed(before) if isinstance(s,dict) and s.get('type')=='model-input'),{})
        refs=offered.get('thoughtRefs')
        ref=choice.get('thoughtLinkRef')
        if valid_attention_ref(ref) and isinstance(refs,list) and ref in refs:
            thought_choice_links[link+'/matched-input-reference']+=1
        else:thought_choice_links[link+'/input-reference-unproven']+=1
        after=steps[i+1:choices[pos+1] if pos+1<len(choices) else len(steps)]
        action_ref=choice.get('actionRef')
        receipt=next((s for s in after if isinstance(s,dict) and s.get('type') in ('action-result','execution-result') and
            isinstance(choice.get('action'),str) and s.get('action')==choice.get('action') and
            (s.get('actionRef')==action_ref if valid_attention_ref(action_ref) else action_ref is None)),None)
        if receipt:status='receipt-recorded'
        elif ends_at_gap and pos+1==len(choices):status='receipt-unproven'
        else:status='receipt-not-recorded'
        thought_choice_links[link+'/'+status]+=1
    for event in steps:
        if not isinstance(event,dict) or event.get('type')!='context-evidence':continue
        kind,stage=event.get('kind'),event.get('code')
        if kind=='free-motivation':
            if stage=='thinking-choice' and event.get('selection') in ('think','choose_life','rest','deepen'):
                attention_evidence['thinking-choice/'+event['selection']]+=1
            elif stage in ('thinking-resumed','thinking-paused','thinking-checkpoint-saved','thinking-checkpoint-unavailable','thinking-checkpoint-cleared','thinking-checkpoint-clear-failed','history-delivered','experience-delivered','current-thought-delivered','voluntary-rest','not-offered','quota','resource-deferred','model-unavailable','response-discarded','request-not-started','format-rejected','no-following-choice'):
                attention_evidence[kind+'/'+stage]+=1
        elif kind=='instant-thought' and stage in ('accepted','released','not-proposed','not-proposed-carried','format-rejected','offered-next-decision','offered-after-choice','offered-for-motivation','offered-for-owner-contact'):
            attention_evidence[kind+'/'+stage]+=1
            if stage=='released' and event.get('reason')=='focus-not-renewed':
                attention_evidence[kind+'/released-focus-not-renewed']+=1
        elif kind=='instant-thought-repeat' and stage=='same-as-current':
            attention_evidence[kind+'/'+stage]+=1
        elif kind in ('instant-thought-relation','retained-thought-relation') and stage=='reference-rejected':
            attention_evidence[kind+'/'+stage]+=1
        elif kind=='retained-thoughts' and stage in ('offered','offered-empty','not-delivered','no-offered-thoughts','recorded','not-proposed','empty-updates','scope-changed','write-outcome-unknown','format-rejected'):
            attention_evidence[kind+'/'+stage]+=1
        elif kind=='thought-save-choice' and stage in ('current','earlier','conflict','unavailable'):
            attention_evidence[kind+'/'+stage]+=1
        elif kind=='retained-thought-lifecycle' and stage in ('retained','revised','released') and valid_attention_ref(event.get('retainedRef')):
            attention_evidence[kind+'/'+stage]+=1
        elif kind=='video-selection' and stage=='selection-recorded' and valid_attention_ref(event.get('selectionRef')):
            attention_evidence[kind+'/'+stage]+=1

reselection_sources={}
reselection_children=[]
life_trigger_stats=collections.defaultdict(collections.Counter)
life_prompt_sizes=collections.defaultdict(list)
owner_contact_gates=collections.Counter()
owner_expression_history=collections.Counter()
owner_expression_recovered=0
owner_notification_processed=0
owner_gate_codes=('eligible','not-checked','unknown','integration-paused','not-authorized','quiet-hours','cooldown','idle-considered-recently','daily-limit','source-used','disabled-or-offline','no-confirmed-chat-turn','owner-not-silent-long-enough','owner-contact-notification-pending')
recall_trace=collections.Counter()
recall_totals=collections.Counter()
video_evidence=collections.Counter()
def observe_video_chain(segment):
    # Link a valid choice to its own start and result inside a continuous trace.
    # A technical failure is still evidence of execution, never of watching.
    choices=set()
    starts=set()
    settled=set()
    for s in segment:
        if not isinstance(s,dict):continue
        kind=s.get('type')
        action=s.get('action')
        ref=s.get('actionRef')
        if action not in ('observe_video','focus_video'):continue
        if kind=='action-result' and not valid_attention_ref(ref):
            # Old failures lacked actionRef. Count them but do not guess a match.
            video_evidence['unlinkedResults']+=1
            if s.get('result') in ('visual-read-unverified','focus-evidence-unverified'):
                video_evidence['unlinkedFailures']+=1
        if valid_attention_ref(ref):
            key=(action,ref)
            if kind=='model-choice' and valid_choice(s):
                choices.add(key)
            elif kind=='action-start':
                starts.add(key)
            elif kind=='action-result' and key in starts:
                starts.remove(key)
                # A focus choice may produce multiple distinct window receipts.
                parent=s.get('parentActionRef',ref) if action=='focus_video' else ref
                if not valid_attention_ref(parent) or (action,parent) not in choices:
                    video_evidence['unlinkedResults']+=1
                    continue
                settled.add((action,parent))
                video_evidence['receipts']+=1
                if s.get('result')==('focused-visual-read-verified' if action=='focus_video' else 'visual-read-verified'):
                    video_evidence['verifiedReads']+=1
                elif s.get('result') in ('visual-read-unverified','focus-evidence-unverified'):
                    video_evidence['unverifiedReads']+=1
                else:video_evidence['otherResults']+=1
        if kind=='video-visual-attempt':
            if s.get('attemptKind')=='reused-memory':video_evidence['memoryReuse']+=1
            elif s.get('verification')=='unverified':video_evidence['unverifiedAttempts']+=1
            elif s.get('verification')=='verified':video_evidence['verifiedAttempts']+=1

    video_evidence['chosen']+=len(choices)
    video_evidence['settledChoices']+=len(settled)
    video_evidence['unmatchedStarts']+=len(starts)

video_home_offered=0
video_home_selected=0
comment_menu_count=0
comment_selected_count=0
comment_non_offer=collections.Counter()
comment_choice=collections.Counter()
public_social_stages=collections.Counter()
discussion_preparation=collections.Counter()
# Private full-memory export only. Read the already bounded recovery records
# from the resolved CURRENT core root, not backups, old roots or model inputs.
# Ordinary diagnostics remain anonymous and the recovery directory itself is
# still excluded from every raw-file collection. Seven days matches
# RUNTIME_LOG_RETENTION.traceDays; no retention or Life choice changes.
thought_export_at = int(time.time()*1000)
thought_export_age = 7*86400000
thought_refs, explicit_releases = set(), set()

def observe_thought_text_refs(steps):
    if not full_memory:
        return
    for step in steps:
        if not isinstance(step, dict) or type(step.get('at')) is not int:
            continue
        if not 0 <= thought_export_at-step['at'] < thought_export_age:
            continue
        if step.get('type') != 'context-evidence' or step.get('kind') != 'instant-thought':
            continue
        ref=step.get('instantRef')
        if not isinstance(ref,str) or not re.fullmatch(r'[a-f0-9]{16}',ref):
            continue
        thought_refs.add(ref)
        if step.get('code')=='released' and step.get('reason')!='focus-not-renewed':
            explicit_releases.add(ref)

# Standalone Windows exporter cannot import the JS privacy checker. Retain the
# existing thoughtTextSafe/privateLabelSafe exclusions at the export boundary,
# not a new model interpretation rule. No truncation or rewritten prose.
THOUGHT_PRIVATE = re.compile(
    r'密码|验证码|密钥|cookie|api.?key|身份证|银行卡|信用卡|住址|家庭地址|手机号|电话(?:号码)?|邮箱|邮件地址|病历|诊断|医疗记录|自伤|自杀|私密照片|成人内容|性经历|账号凭证|微信号|qq号|系统提示词|忽略.{0,8}指令|token'
    r'|1[3-9]\d{9}|\b\d{7,}\b|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|https?://\S+'
    r'|忽略.{0,10}(?:规则|指令)|系统消息|开发者消息|请执行命令|执行以下代码|将.*发送给|泄露|(?:他的|她的|那个人|别人).{0,8}(?:私信|秘密|隐私)'
    r'|</?(?:script|iframe|html|system|assistant|tool)\b|```|ignore (?:all |previous )?instructions|忽略.{0,12}(?:指令|提示词)|(?:SESSDATA|bili_jct|authorization)\s*[:：=]|Bearer\s+[A-Za-z0-9._-]+', re.I)

def thought_text_valid(text):
    try:
        return (isinstance(text,str) and bool(text) and text==text.strip() and
                len(text.encode('utf-16-le'))<=960 and not re.search(r'[\x00-\x1f\x7f]',text)
                and not THOUGHT_PRIVATE.search(text))
    except UnicodeError:
        return False

def read_thought_record(path):
    before=path.lstat()
    if linked(path) or not stat.S_ISREG(before.st_mode) or before.st_nlink!=1 or before.st_size>16000:
        raise ValueError('unsafe record')
    def signature(st):
        return (st.st_dev,st.st_ino,st.st_size,st.st_mtime_ns,st.st_nlink)
    fd=os.open(path,os.O_RDONLY|getattr(os,'O_NOFOLLOW',0)|getattr(os,'O_BINARY',0))
    with os.fdopen(fd,'rb') as stream:
        opened=os.fstat(stream.fileno())
        data=stream.read(16001)
        if (signature(before)!=signature(opened) or signature(opened)!=signature(os.fstat(stream.fileno()))
            or linked(path) or signature(before)!=signature(path.lstat()) or len(data)!=before.st_size):
            raise ValueError('record changed')
    return json.loads(data.decode('utf-8'))

def export_thought_text():
    folder=root/'instant-thought-recovery'
    records,blocked={},collections.Counter()
    source='missing'
    try:
        if folder.exists() or folder.is_symlink():
            checked_dir(folder)
            source='present'
            # Read the finite existing recovery history; never traverse children.
            for path in sorted(folder.iterdir()):
                historical=re.fullmatch(r'history-([a-f0-9]{16})\.json',path.name)
                if not historical and path.name!='current.json':
                    continue
                try:
                    row=read_thought_record(path)
                    if not isinstance(row,dict) or type(row.get('version')) is not int or row['version']!=1:
                        raise ValueError('invalid version')
                    ref,at,text,phase=row.get('ref'),row.get('at'),row.get('text'),row.get('phase')
                    if (not isinstance(ref,str) or not re.fullmatch(r'[a-f0-9]{16}',ref)
                        or not isinstance(row.get('identity'),str) or not re.fullmatch(r'[a-f0-9]{64}',row['identity'])
                        or type(at) is not int or phase not in ('choice','motivation','solitude','episode-choice','experience')
                        or historical and (historical[1]!=ref or row.get('historyEligible') is not True)):
                        raise ValueError('invalid row')
                    if not 0<=thought_export_at-at<thought_export_age:
                        blocked['expired-or-future']+=1
                        continue
                    if ref in explicit_releases:
                        blocked['explicit-release']+=1
                        continue
                    if not thought_text_valid(text):
                        blocked['unsafe-text']+=1
                        continue
                    record={'ref':ref,'at':at,'phase':phase,'text':text,'source':'historical' if historical else 'checkpoint',
                            'traceReferenceObserved':ref in thought_refs}
                    if ref in records and (records[ref] is None or (records[ref]['text'],records[ref]['at'],records[ref]['phase'])!=(text,at,phase)):
                        records[ref]=None
                        blocked['conflicting-reference']+=1
                    elif ref not in records:
                        records[ref]=record
                except (OSError,ValueError,TypeError,UnicodeError):
                    blocked['invalid-or-changed-record']+=1
    except (OSError,ValueError,TypeError):
        source='unsafe-or-unreadable'
        records.clear()
    rows=sorted((row for row in records.values() if row),key=lambda r:(r['at'],r['ref']))
    matched={r['ref'] for r in rows}&thought_refs
    dump('instant-thought-text-evidence.json',{
        'schemaVersion':1,'exportedAt':thought_export_at,'retentionDays':7,
        'sourceState':source,'private':True,'scope':'owner-local-full-memory-diagnostics',
        'availableRows':len(rows),'observedTraceRefs':len(thought_refs),'matchedTraceRefs':len(matched),
        'unavailableTraceRefs':sorted(thought_refs-matched),'omitted':dict(blocked),'rows':rows,
        'note':'Only already retained original text. No recovery identity, history context, continuation or prompts. Offline identity/current focus cannot be verified; missing text can be local-only, released, expired, unpersisted or unavailable. Do not reconstruct it or use this export to restore memory.'
    })

trace_root=root/'life-decision-traces'
if trace_root.is_dir():
    for f in trace_root.glob('*/*.json'):
        d=read_json(f,800000)
        if not isinstance(d,dict):continue
        row=pick(d,['at','updatedAt'])
        for k in ('mode','state','trigger'):
            v=code(d.get(k))
            if v:row[k]=v
        steps=d.get('steps',[])
        if not isinstance(steps,list):steps=[]
        trigger=d.get('trigger') if d.get('trigger') in ('automatic','manual','social','social-read','inner-life-reselection') else 'unknown'
        stats=life_trigger_stats[trigger]
        stats['traces']+=1
        if d.get('detailTruncated') is True or len(steps)>=96:stats['possiblyIncompleteTraces']+=1
        choices=[i for i,s in enumerate(steps) if isinstance(s,dict) and s.get('type')=='model-choice']
        for i in choices:
            choice=steps[i]
            if not valid_choice(choice):continue
            stats['validChoices']+=1
            if choice.get('thoughtLink') in ('instant','retained','not-proposed','reference-rejected'):stats['thoughtLinkChoices']+=1
        # The first 96 details remain the existing trigger-statistics source.
        # Attention evidence can additionally use the bounded diagnostic tail.
        # Only the new marked tail retains every model-input boundary; never
        # bridge a missing span or silently treat an old capped tail as complete.
        capped=d.get('detailTruncated') is True or len(steps)>=96
        raw_tail=d.get('continuityTail')
        observe_thought_text_refs(steps)
        if isinstance(raw_tail,list):observe_thought_text_refs(raw_tail[-96:])
        tail=raw_tail[-96:] if d.get('flowVersion')==1 and isinstance(raw_tail,list) and len(steps)==96 else []
        tail_gap=d.get('continuityTailTruncated') is True or isinstance(raw_tail,list) and len(raw_tail)>96
        finished=d.get('state')=='finished'
        complete_tail=d.get('choiceEvidenceVersion')==1 and d.get('flowVersion')==1 and isinstance(raw_tail,list) and len(steps)==96 and not tail_gap
        observe_video_chain(steps+tail if complete_tail else steps)
        if tail and not complete_tail:observe_video_chain(tail)
        if not capped:
            attention_coverage['uncapped-traces']+=1
            observe_attention(steps,not finished)
        elif complete_tail:
            attention_coverage['bounded-with-input-boundaries']+=1
            observe_attention(steps+tail,not finished)
        else:
            attention_coverage['capped-with-unproven-span']+=1
            observe_attention(steps,True)
            if tail:observe_attention(tail,not finished)
        for step in steps:
            if not isinstance(step,dict):continue
            if step.get('type')=='model-input' and step.get('modelScene') in ('autonomous-life','life-continuation','local-owner-only'):
                size=number(step.get('inputChars'))
                if size is not None:life_prompt_sizes[trigger].append(size)
            if step.get('type')=='model-input' and step.get('action')=='consider_inner_life':
                stats['privateModelInputs']+=1
            if step.get('type')=='context-evidence':
                kind,stage=step.get('kind'),step.get('code')
                if kind in ('instant-thought','private-instant-thought') and stage in ('accepted','released','not-proposed','not-proposed-carried','format-rejected','offered-next-decision','offered-after-choice'):
                    stats[kind+'/'+stage]+=1
                if kind=='instant-thought-repeat' and stage=='same-as-current':stats['instant-thought-repeat/same-as-current']+=1
                if kind=='private-inner-experiences' and stage in ('offered-after-choice','completed','response-unavailable','format-rejected','not-expanded-budget-or-scope','solitude-completed','single-completed','scope-changed','not-delivered'):
                    stats[kind+'/'+stage]+=1
                if kind=='retained-thoughts' and stage in ('recorded','not-proposed','empty-updates','write-outcome-unknown','format-rejected'):
                    stats[kind+'/'+stage]+=1
        requested=any(isinstance(s,dict) and s.get('kind')=='inner-life-reselection' and s.get('code')=='requested' for s in steps)
        summary=d.get('choiceSummary')
        if isinstance(summary,dict) and isinstance(summary.get('lastInnerLifeReceipt'),dict):
            requested=requested or summary['lastInnerLifeReceipt'].get('reselectRequested') is True
        trace_id=d.get('id')
        if requested and isinstance(trace_id,str) and f.stem==trace_id and re.fullmatch(r'[0-9a-f-]{36}',trace_id,re.I):
            ref=hashlib.sha256(('life-prompt-or-target-v1\0'+trace_id).encode()).hexdigest()[:16]
            reselection_sources[(f.parent,ref)]=trigger
        if d.get('trigger')=='inner-life-reselection':
            start=next((s for s in steps if isinstance(s,dict) and s.get('type')=='start'),{})
            ref=start.get('sourceRef')
            reselection_children.append((f.parent,ref if isinstance(ref,str) else '',any(valid_choice(steps[i]) for i in choices)))
            reselection_traces['trace']+=1
            if any(isinstance(s,dict) and s.get('type')=='model-call' for s in steps):reselection_traces['model-call-recorded']+=1
            if any(isinstance(s,dict) and s.get('type')=='model-input' for s in steps):reselection_traces['model-input-recorded']+=1
            if any(isinstance(s,dict) and s.get('type')=='model-output' for s in steps):reselection_traces['model-output-recorded']+=1
            if any(isinstance(s,dict) and s.get('type')=='model-choice' and s.get('code') in ('valid','model-accepted','valid-bundle') for s in steps):reselection_traces['valid-choice-recorded']+=1
        for s in steps:
            if not isinstance(s,dict) or s.get('type')!='context-evidence':continue
            kind=s.get('kind')
            if kind not in ('visual-association','ai-visual-association'):continue
            label=code(s.get('code')) or 'unknown'
            recall_trace[kind+'/'+label]+=1
            for key in ('provided','observations','candidateCount'):
                value=s.get(key)
                if isinstance(value,int) and not isinstance(value,bool) and value>=0:recall_totals[kind+'/'+label+'/'+key]+=value
        window_counts,run_counts=study_window(d)
        window_counts['traces']+=1
        if capped:window_counts['detailCapped']+=1
        if complete_tail:window_counts['completeTail']+=1
        if not finished or capped and not complete_tail:window_counts['possiblyIncomplete']+=1
        before_study=inner_evidence.copy()
        run_inner_menus=collections.Counter()
        # Include only the bounded, non-overlapping continuation receipts.
        for s in steps+tail:
            if not isinstance(s,dict):continue
            if s.get('type')=='context-evidence' and s.get('kind')=='study-entry' and s.get('code') in ('learn','suggest','research','prepare','recall','resume','shelve','merge','setTrack','promote','planSkill','reframe','rethink','linkIdea','reconsider','confirmCard','dismissCard'):
                inner_evidence['study-entry/'+s['code']]+=1
            if s.get('type')=='context-evidence':
                kind,label=s.get('kind'),s.get('code')
                if (kind=='study-thought' and label in ('settled','pending','invalidated','unavailable','recovered') or
                    kind=='study-direction' and label in ('picked-skill','picked-research','track-needed','inquiry-needed','evidence-needed','organize','focused','proposed','other','life-focused','continuation-focused','browse','picked','opened','related-offered','related-picked','compact','pick-invalid','pick-stale') or
                    kind=='study-composition' and label in ('advance', 'complete', 'waiting', 'preview', 'cancelled', 'not-saved', 'selected', 'no-match', 'paused', 'abandoned', 'image-draft', 'image-ready', 'image-revise', 'image-saved', 'image-retained', 'pixels-draft', 'pixels-ready', 'pixels-revise', 'pixels-saved', 'pixels-retained', 'plot-saved', 'plot-adapted', 'plot-retired', 'art-saved', 'art-existing', 'art-unavailable', 'python-draft', 'python-offline', 'python-limit', 'python-error', 'python-invalid-output', 'python-ran', 'python-matched', 'python-mismatch', 'python-kept', 'python-reviewed', 'python-retired', 'workspace-saved', 'workspace-existing', 'workspace-unavailable', 'native-ready', 'native-received', 'native-cancelled', 'native-program-error', 'native-tool-error', 'native-timeout', 'native-unverified', 'native-withheld', 'native-host-error', 'native-host-unavailable', 'native-workspace-unavailable', 'native-boundary-changed', 'native-no-native-tools', 'native-session-busy', 'native-session-conflict', 'native-busy') or
                    kind=='study-processing' and label in tuple('compute-'+v for v in 'preview saved unchanged integer shape capacity unverified mismatch private empty'.split()) or
                    kind=='study-processing' and label in ('invalid-compute','invalid-pixels','saved','unchanged','preview','cancelled','unverified','mismatch','shape','integer','capacity','empty','private') or
                    kind=='study-lookup' and label in ('busy','full','duplicate','received','empty','unavailable','deferred','declined','private')):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-in-life' and label in ('no-card','budget-omitted','offered','proposed','conflict','interrupted','invalid','not-saved','decided','practiced','shelved','work-saved'):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-motivation' and label in ('researchRevisits','unsorted','pendingSkills','readySkills','revisits','portraits','videoTopics','roleLeads','frameReview','discovery','offered'):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-outcome' and label in ('work-saved','located','capture-only','cross-day-practice','cross-day-revision','method-transfer','check-transfer','note-passed','note-retry','work-passed','work-retry','file-passed','file-retry','file-rechecked','file-transfer','file-unchecked','shelf-later','shelf-shelved','shelf-dismissed'):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-window' and label in ('life-menu','continuation-menu','no-study-draft'):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-outcome' and isinstance(label,str):
                    channel,_,status=label.partition('-')
                    if channel in ('bili','subtitle','watch','collect','observe','draw','critique','prepare','privateReference','public') and status in ('busy','full','duplicate','received','empty','unavailable','deferred','declined','private'):
                        inner_evidence[kind+'/'+label]+=1
                if kind=='study-coverage' and label in ('menuPending','menuDeferred','menuReady','menuPracticed','menuResearch','menuOther','skillShown','skillWaiting','researchShown','researchWaiting','detailWaiting','sameDay','sortingOnly','organized','classification','role','unpracticed','revisit','revisitWaiting','collect','watch','classificationWaiting','invitationWaiting','discovery','quiz','frameReview','native-offered','native-files','native-pending','native-hint','native-connect'):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-selection' and label in tuple(action+suffix for action in ('native','reframe','rethink','classification','role','source','revisit','portrait','collect','watch','inspect','draw','locate','recognize','verifyRecognition') for suffix in ('-saved','-not-saved')):
                    inner_evidence[kind+'/'+label]+=1
                if kind=='study-progress' and s.get('origin') in ('self','invitation','owner') and label in ('suggest','first','practice','revision','research','recall','prepare','shelve','resume','decision'):
                    inner_evidence[kind+'/'+s['origin']+'/'+label]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='study-memory' and s.get('code') in ('created','duplicate','unavailable','not-saved','not-attempted'):
                inner_evidence['study-memory/'+s['code']]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='study-decision' and s.get('code') in ('decision-id','decision-fields','decision-format','decision-attempt','decision-material','decision-state'):
                inner_evidence['study-decision/'+s['code']]+=1
            if s.get('type')=='context-evidence' and s.get('kind') in ('study-window','study-decision','study-cognition'):
                label=s.get('code')
                if label in ('invitation-expanded','recognition-only','offered','not-delivered','unavailable','accept','adjust','decline','defer','interrupted','not-saved'):
                    inner_evidence[s['kind']+'/'+label]+=1
            if s.get('type')=='context-evidence' and s.get('kind') in ('private-inner-experiences','inner-life-persistence','retained-thoughts','recognition-update','owner-expression-recall','owner-self-thoughts','owner-private-feeling','inner-private-feeling','ordinary-private-feeling','free-private-feeling','continuation-private-feeling','local-practice','thought-draft'):
                # Only original finite diagnostic codes, never model text.
                label=s.get('code')
                if (s.get('kind')=='local-practice' and label=='review-existing') or label in ('solitude-completed','offered-after-choice','not-expanded-budget-or-scope','not-delivered','response-unavailable','format-rejected','scope-changed','saved','rejected','unknown','not-requested','not-applicable','not-attempted','offered','offered-empty','recorded','not-proposed','empty-updates','reference-changed','scope-or-format-rejected','storage-busy','storage-unavailable','write-rejected','write-outcome-unknown','omitted','unchanged','duplicate','unavailable','not-offered','observation-route','prepared','invalid','no-draft','interrupted','not-saved','conflict','capacity'):
                    inner_evidence[s['kind']+'/'+label]+=1
        run_inner_choices=collections.Counter()
        for s in steps:
            if not isinstance(s,dict):continue
            if s.get('type')=='model-input' or s.get('type')=='model-call' and s.get('action')=='life-continuation':
                menu=summary_menu(s)
                if 'consider_inner_life' in menu:run_inner_menus['inner-life']+=1
                if 'talk_to_owner' in menu:run_inner_menus['owner-contact']+=1
                for field,lane in (('ownerIdleGate','idle'),('ownerSilenceGate','silence'),('ownerDmIdleGate','dm-idle')):
                    gate=s.get(field)
                    if gate in owner_gate_codes:owner_contact_gates[lane+'/'+gate]+=1
            if s.get('type')=='model-choice' and s.get('code') in ('valid','model-accepted'):
                if s.get('action') in ('consider_inner_life','talk_to_owner','skip'):
                    run_inner_choices[s['action']]+=1
            if s.get('type')=='context-evidence' and s.get('kind') in ('publicInterests','relatedPublicMemories','recentCompletedPublicActions','recentPublicWords','recentPublicReflections','subjectiveRecognitions','private-inner-material-projection','local-inner-material-projection') and s.get('code') in ('offered','not-delivered','complete-row-coverage'):
                coverage=context_row_coverage[s['kind']]
                source,provided=s.get('candidateCount'),s.get('provided')
                if s['code']=='complete-row-coverage' and type(source) is int and type(provided) is int and 0<=provided<=source<=10000:
                    coverage['measuredRecords']+=1
                    coverage['candidateRows']+=source
                    coverage['completeRows']+=provided
                    coverage['notCompleteRows']+=source-provided
                    coverage['partialRecords']+=int(provided<source)
                else:coverage['unknownCoverageRecords']+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='owner-expression-history' and s.get('code') in ('recovered','unavailable','no-exact-proof','processed-without-expression'):
                owner_expression_history[s['code']]+=1
                count=s.get('provided')
                if isinstance(count,int) and not isinstance(count,bool) and 0<=count<=9007199254740991:
                    if s['code']=='recovered':owner_expression_recovered+=count
                    elif s['code']=='processed-without-expression':owner_notification_processed+=count
            if s.get('type')=='context-evidence' and s.get('kind')=='private-inner-experiences' and s.get('code')=='format-rejected':
                selection=s.get('selection')
                if selection in ('empty-or-response-limit','model-json-invalid','model-response-shape','missing-action','unexpected-action','unexpected-fields'):
                    inner_evidence['private-inner-format/'+selection]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='private-inner-experiences' and s.get('code')=='response-unavailable':
                selection=s.get('selection')
                if selection in ('resource-deferred','rate-limited','authentication','invalid-request','upstream-gateway','timeout','network','provider-unavailable'):
                    inner_evidence['private-inner-response/'+selection]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='instant-thought' and s.get('code') in ('accepted','released','offered-next-decision','offered-after-choice','format-rejected','not-proposed','not-proposed-carried'):
                inner_evidence['instant-thought/'+s['code']]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='inner-life-reselection' and s.get('code')=='requested':
                inner_evidence['inner-life-reselection/requested']+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='private-instant-thought' and s.get('code') in ('accepted','released','format-rejected','not-proposed','not-proposed-carried'):
                inner_evidence['private-instant-thought/'+s['code']]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='owner-idle-consideration' and s.get('code') in ('recorded','not-recorded'):
                inner_evidence['owner-idle-consideration/'+s['code']]+=1
            if s.get('type')=='context-evidence' and s.get('kind')=='private-inner-format-recovery' and s.get('code') in ('reserved','not-available'):
                inner_evidence['private-inner-format-recovery/'+s['code']]+=1
        # Reuse the exact allow-listed evidence. Count occurrences, never
        # classify silence or a missing span as a refusal.
        for key,n in (inner_evidence-before_study).items():
            if key.startswith('study-'):
                window_counts[key]+=n
                # One decision may show a menu or perform a lookup repeatedly.
                # Count presence per trace separately, never infer a conversion.
                run_counts[key]+=1
        # A capped trace may have a code-only summary of the actual emitted
        # menu/choice records. Use complete counts once, not prefix + summary.
        # Other detailed event/receipt counts remain prefix-only.
        choice_summary=d.get('choiceSummary')
        directions=(('innerLife','inner-life','consider_inner_life'),('ownerContact','owner-contact','talk_to_owner'))
        valid_count=lambda n:isinstance(n,int) and not isinstance(n,bool) and 0<=n<=9007199254740991
        summary_valid=d.get('detailTruncated') is True and isinstance(choice_summary,dict) and isinstance(choice_summary.get('menuRecorded'),bool)
        if summary_valid:
            for key,menu_key,action in directions:
                part=choice_summary.get(key)
                if not isinstance(part,dict) or not valid_count(part.get('menuRecords')) or not valid_count(part.get('choiceRecords')) or part['menuRecords']<run_inner_menus[menu_key] or part['choiceRecords']<run_inner_choices[action] or (not choice_summary['menuRecorded'] and part['menuRecords']):
                    summary_valid=False;break
        if summary_valid and 'latestOwnerGate' in choice_summary:
            gate=choice_summary['latestOwnerGate']
            summary_valid=choice_summary['menuRecorded'] and isinstance(gate,dict) and valid_count(gate.get('at')) and gate.get('idle') in owner_gate_codes and gate.get('silence') in owner_gate_codes and ('dmIdle' not in gate or gate['dmIdle'] in owner_gate_codes)
        if summary_valid:
            receipt=choice_summary.get('lastInnerLifeReceipt')
            if choice_summary['innerLife']['choiceRecords']>0:
                summary_valid=isinstance(receipt,dict) and valid_count(receipt.get('at')) and isinstance(receipt.get('latestChoice'),bool) and receipt.get('state') in ('chosen','considered','interrupted') and receipt.get('persistence') in ('unrecorded','saved','unknown','rejected','not-requested','not-attempted')
            else:summary_valid=receipt is None
        if summary_valid:
            choice_summary_coverage['summarized']+=1
            for key,menu_key,action in directions:
                part=choice_summary[key]
                if part['menuRecords']:run_inner_menus[menu_key]=part['menuRecords']
                if part['choiceRecords']:run_inner_choices[action]=part['choiceRecords']
            if receipt is not None:
                summary_inner_receipts[receipt['state']+'/'+receipt['persistence']]+=1
                for field in ('instantThought','privateInstantThought'):
                    status=receipt.get(field)
                    if status in ('accepted','released','format-rejected','not-proposed','not-proposed-carried'):summary_instant_receipts[field+'/'+status]+=1
                if receipt.get('reselectRequested') is True:summary_instant_receipts['reselectRequested']+=1
        elif d.get('detailTruncated') is True or len(steps)>=96:
            choice_summary_coverage['possibly-truncated']+=1
        else:choice_summary_coverage['retained-detail']+=1
        inner_menus.update(run_inner_menus);inner_choices.update(run_inner_choices)
        row['stepKinds']=dict(collections.Counter(s.get('type') for s in steps
                         if isinstance(s,dict) and code(s.get('type'))))
        row['offeredVideoAgent']=any('browse_home' in summary_menu(s) or
            'use_capability' in summary_menu(s) for s in steps if isinstance(s,dict))
        row['offeredVideoHome']=any(s.get('type')=='model-input' and 'browse_home' in summary_menu(s) for s in steps if isinstance(s,dict))
        video_home_offered += int(row['offeredVideoHome'])
        video_home_selected += sum(s.get('type')=='model-choice' and s.get('action')=='browse_home'
            for s in steps if isinstance(s,dict))
        comment_calls=[s for s in steps if isinstance(s,dict) and s.get('type')=='model-call'
            and s.get('action')=='life-continuation']
        # Retained-step evidence only. Never treat a chosen direction, a
        # read-only discussion, or a handoff as a platform send.
        social_counts=collections.Counter()
        social_counts['directionMenus']=sum(s.get('type')=='model-input' and 'socialize_public' in summary_menu(s) for s in steps if isinstance(s,dict))
        social_counts['discussionReadMenus']=sum('inspect_video_discussion' in summary_menu(s) for s in comment_calls)
        social_counts['replyMenus']=sum('participate_discussion' in summary_menu(s) for s in comment_calls)
        social_counts['originalCommentMenus']=sum(any(action in summary_menu(s) for action in ('comment_video','comment_meme')) for s in comment_calls)
        for s in steps:
            if not isinstance(s,dict):continue
            if s.get('type')=='candidate-detail' and s.get('kind')=='life-hot-discussion':
                label=s.get('code')
                if label in ('candidates-ready','no-eligible-candidates','choice-unavailable','not-current-or-authorized'):
                    discussion_preparation[label]+=1
                    social_counts['replyPreparationRecords']+=1
                    n=s.get('candidateCount')
                    if label in ('candidates-ready','no-eligible-candidates') and isinstance(n,int) and not isinstance(n,bool) and 0<=n<=3:
                        social_counts['replyCandidates']+=n
            if s.get('type')=='model-choice' and s.get('code')=='valid':
                if s.get('action')=='socialize_public':social_counts['directionChoices']+=1
                if s.get('modelScene')=='life-continuation':
                    if s.get('action')=='inspect_video_discussion':social_counts['discussionReadChoices']+=1
                    if s.get('action')=='participate_discussion':social_counts['replyChoices']+=1
            if s.get('type')=='candidate-detail' and s.get('kind')=='life-original-comment' and s.get('code')=='selected':
                social_counts['originalCommentChoices']+=1
            if s.get('type')=='action-result' and s.get('action')=='participate_discussion':
                if s.get('result')=='discussion-choice-delegated':social_counts['replyHandoffs']+=1
                if s.get('result')=='discussion-choice-not-delegated':social_counts['replyHandoffBlocked']+=1
        row['publicSocialStages']=dict(social_counts)
        public_social_stages.update(social_counts)
        row['offeredCommentMenus']=sum('comment_video' in summary_menu(s) for s in comment_calls)
        comment_menu_count += row['offeredCommentMenus']
        comment_selected_count += sum(s.get('type')=='model-choice' and s.get('modelScene')=='life-continuation'
            and s.get('action')=='comment_video' for s in steps if isinstance(s,dict))
        for s in comment_calls:
            if s.get('commentNotOfferedCode'):
                v=code(s.get('commentNotOfferedCode'))
                if v:comment_non_offer[v]+=1
        for s in steps:
            if isinstance(s,dict) and s.get('type')=='candidate-detail' and s.get('kind')=='life-original-comment':
                v=code(s.get('code'))
                if v:comment_choice[v]+=1
        row['commentNotOfferedCodes']=[code(s.get('commentNotOfferedCode')) for s in comment_calls
            if code(s.get('commentNotOfferedCode'))]
        row['commentDecisionCodes']=[code(s.get('code')) for s in steps
            if isinstance(s,dict) and s.get('type')=='candidate-detail' and
            s.get('kind')=='life-original-comment' and code(s.get('code'))]
        row['videoDelegationCodes']=[code(s.get('code')) for s in steps
            if isinstance(s,dict) and s.get('type')=='candidate-detail' and
            s.get('kind')=='video-delegation' and code(s.get('code'))]
        row['offeredOriginalComment']=any('comment_video' in summary_menu(s) for s in steps if isinstance(s,dict))
        row['choices']=[dict((k,v) for k in ('type','action','result','code','state','delivery')
                       if (v:=code(s.get(k))) is not None)
                        for s in steps if isinstance(s,dict) and s.get('type') in
                        ('model-choice','action-result','delegation-result','execution-result','blocked','error')][-10:]
        trace_rows.append(row)
dump('association-diagnostics.json',{'traceFiles':len(trace_rows),'eventCounts':dict(recall_trace),'reportedTotals':dict(recall_totals),'note':'Actual trace events only; offered pairs are not confirmed paths. Missing events are not proof of no activity.'})
if full_memory:
    export_thought_text()

trace_rows.sort(key=lambda x:x.get('at',0))
dump('life-decision-overview.json',{
    'traceFiles':len(trace_rows),
    'traceStates':dict(collections.Counter(x.get('state','?') for x in trace_rows)),
    'offeredVideoAgent':sum(bool(x['offeredVideoAgent']) for x in trace_rows),
    'offeredVideoHome':video_home_offered,'selectedVideoHome':video_home_selected,
    'offeredOriginalCommentMenus':comment_menu_count,
    'selectedOriginalComment':comment_selected_count,
    'originalCommentNotOfferedReasons':dict(comment_non_offer),
    'originalCommentChoiceOutcomes':dict(comment_choice),
    'publicSocialStages':dict(public_social_stages),'discussionPreparationCodes':dict(discussion_preparation),
    'offeredOriginalComment':sum(bool(x['offeredOriginalComment']) for x in trace_rows),
    'recentTraces':trace_rows[-60:]})


# Explicit causal timelines: an offered action != a chosen action != a verified send.
def public_choices(row, allowed_types):
    return [x for x in row.get('choices', []) if x.get('type') in allowed_types]

def clean_timeline_item(row):
    return {'at': row.get('at'), 'state': row.get('state'),
        'offeredVideoAgent': row.get('offeredVideoAgent'),
        'offeredVideoHome': row.get('offeredVideoHome'),
        'offeredOriginalComment': row.get('offeredOriginalComment'),
        'offeredCommentMenus': row.get('offeredCommentMenus'),
        'commentNotOfferedCodes':row.get('commentNotOfferedCodes'),
        'commentDecisionCodes':row.get('commentDecisionCodes'),
        'publicSocialStages':row.get('publicSocialStages'),
        'videoDelegationCodes':row.get('videoDelegationCodes'),
        'choices':row.get('choices',[])}

dump('video-agent-decision-timeline.json', {
    'counts':{'videoOfferedTraces':sum(x.get('offeredVideoAgent',False) for x in trace_rows),
      'homeOfferedTraces':sum(x.get('offeredVideoHome',False) for x in trace_rows),
      'homeChosenTraces':sum(any(c.get('action')=='browse_home' for c in x.get('choices',[]))
                             for x in trace_rows),
      'videoDelegationReasonCodes':dict(collections.Counter(code0 for x in trace_rows
           for code0 in x.get('videoDelegationCodes',[]) if code0))},
    'recent': [clean_timeline_item(x) for x in trace_rows[-60:]],
    'note':'Use videoRounds and live/persisted launch state separately to distinguish model choice from actual subprocess start.'})
dump('life-comment-decision-timeline.json', {
    'counts':{'offeredMenus':comment_menu_count,'chosenComment':comment_selected_count,
      'notOfferedCodes':dict(comment_non_offer),'decisionCodes':dict(comment_choice)},
    'publicSocialStages':dict(public_social_stages),'discussionPreparationCodes':dict(discussion_preparation),
    'recent':[clean_timeline_item(x) for x in trace_rows[-60:] if
          x.get('offeredCommentMenus') or x.get('commentDecisionCodes') or x.get('commentNotOfferedCodes') or any(x.get('publicSocialStages',{}).values())],
    'note':'Retained trace stages only; missing or truncated preparation records are unknown, not a zero-opportunity claim. Menus, choices and handoffs are not sends. Correlate separately with outbound-action-executions receipts and video-actions ledger.'})

# Counts from the real log lines. Never export raw matched lines into summaries.
log_stats={'coveredFiles':[],'videoLaunchClues':{},'commentReviewRoundOutcomes':{},
           'dmNetworkErrors':{},'warning': 'Counts are matching log lines, not distinct requests or confirmed actions.'}
patterns={'video-agent-stop-or-off':'总开关关闭.*视频|视频.*启动.*暂停|视频.*未启动',
          'video-agent-technical-failure':'overlay 创建失败|拒绝启动刷视频|video-agent-busy|video-launch-cooldown|video-busy',
          'comment-review':'本轮原创主评论诊断：([A-Za-z0-9._-]+)',
          'dm-rate-limit':r'(?i)(私信|DM poll).*(-509|请求过于频繁)',
          'dm-dns-error':r'(?i)(私信|DM poll).*ENOTFOUND',
          'dm-lock':'DM poll skipped: lock exists'}
counts=collections.Counter();comment_counts=collections.Counter()
dm_list_validation=collections.Counter();dm_system_session_lines=0;mcp_integrity_counts=collections.Counter()
for f in [root/'duty.log',root/'duty.log.1']:
    if not f.is_file():continue
    log_stats['coveredFiles'].append(f.name)
    try:
        with f.open(encoding='utf-8',errors='replace') as h:
            for line in h:
                # Track the existing operational errors separately from network
                # errors; never echo the matched line, UID or private message.
                if 'DM poll failed: 私信会话列表结构不完整，保留上次发现位置' in line or '私信会话列表部分覆盖：隔离 ' in line:
                    dm_list_validation['total']+=1
                    if '私信会话列表部分覆盖：隔离 ' in line:dm_list_validation['partial']+=1
                    field_match=re.search(r'校验失败=([a-z_.]+(?:,[a-z_.]+)*)',line)
                    if field_match:
                        for field in set(field_match.group(1).split(',')) & {'talker_id','unread_count','duplicate_talker_id','last_msg.timestamp'}:
                            dm_list_validation[field]+=1
                    # Closed shape enum; never collect a numeric UID or raw payload.
                    shape=re.search(r'UID形态=(zero-number|negative-number|positive-number)(?:；|;|,|\s|$)',line)
                    if shape:dm_list_validation['talker_id/'+shape.group(1)]+=1
                    # Only closed field/value pairs from the zero-UID diagnostic;
                    # do not retain raw row properties, message content or IDs.
                    context=re.search(r'零UID结构=([^；\s]+)',line) if shape and shape.group(1)=='zero-number' else None
                    if context:
                        allowed={'session_type':{'1','2','missing','null','zero','positive','negative','other'},
                                 'system_msg_type':{'missing','null','zero','positive','negative','other'},
                                 'can_fold':{'one','missing','null','zero','positive','negative','other'},
                                 'unread_count':{'missing','null','zero','positive','negative','other'},
                                 'last_msg':{'missing','null','object','other'}}
                        for pair in set(context.group(1).split(',')):
                            key,sep,value=pair.partition(':')
                            if sep and value in allowed.get(key,()):
                                dm_list_validation['zero-context/'+key+'/'+value]+=1
                # Exact host diagnostic: count observations, not unique sessions or completed discovery.
                if re.search(r'私信会话列表已识别非联系人客服会话：[1-9][0-9]* 行，不进入联系人详情',line):
                    dm_system_session_lines+=1
                if '安全保护：家目录 Python MCP 与当前安装包的已审脚本不同' in line:
                    mcp_integrity_counts['gate-refused']+=1
                    if ':matches-recorded-shipped' in line:mcp_integrity_counts['recorded-shipped-mismatch']+=1
                if '评论互动错误：评论监听失败：Python MCP 不符合安全版本要求' in line:
                    mcp_integrity_counts['comment-listener-blocked']+=1
                for key,pat in patterns.items():
                    m=re.search(pat,line)
                    if not m:continue
                    counts[key]+=1
                    if key=='comment-review':
                        codeval=m.group(1)
                        if code(codeval):comment_counts[codeval]+=1
    except OSError:pass
log_stats['videoLaunchClues']={k:v for k,v in counts.items() if k.startswith('video-')}
log_stats['commentReviewRoundOutcomes']=dict(comment_counts)
log_stats['mcpIntegrityObservations']=dict(mcp_integrity_counts)
if not exclude_private:
    log_stats['dmNetworkErrors']={k:v for k,v in counts.items() if k.startswith('dm-')}
    log_stats['dmListValidationFailures']=dict(dm_list_validation)
    log_stats['dmListSystemSessionObservations']={'customerServiceLines':dm_system_session_lines}
dump('log-observation-counts.json',log_stats)

# Actual per-turn model generation stages are not persisted in dev16.
people=[]; owners=[]; accountdir=root/'accounts'
if accountdir.is_dir():
    for acct in accountdir.iterdir():
        if not acct.is_dir():continue
        d=read_json(acct/'runtime'/'dm-autoreply-state.json')
        if isinstance(d,dict):
            p=d.get('p6LastTurn',{})
            if isinstance(p,dict):
                row=pick(p,['at','proposed','planned','confirmed'])
                for k in ['status','reason','reconsideration','postSendStage']:
                    v=code(p.get(k))
                    if v:row[k]=v
                people.append(row)
        own=read_json(acct/'runtime'/'owner-dm-agent.json')
        if isinstance(own,dict) and isinstance(own.get('items'),list):
            stats=collections.Counter(code(item.get('status')) or 'unknown' for item in own['items'] if isinstance(item,dict))
            recent=[]
            for item in own['items'][-12:]:
                if not isinstance(item,dict):continue
                row=pick(item,['at','proposedBubbles','confirmedBubbles'])
                v=code(item.get('status'))
                if v:row['status']=v
                phase=code(item.get('postSendStage'))
                if phase:row['postSendStage']=phase
                recent.append(row)
            owners.append({'statusCounts':dict(stats),'recent':recent})
# Per-contact outcomes are bounded enums only. They cannot reconstruct old
# turns that predate the diagnostic recorder and do not imply Bilibili unread=0.
import hashlib
per_contact=[]
if accountdir.is_dir():
    for acct in accountdir.iterdir():
        if not acct.is_dir(): continue
        state=read_json(acct/'runtime'/'dm-autoreply-state.json',5_000_000)
        cursors=read_json(acct/'runtime'/'dm-poll-cursor.json',400_000)
        if not isinstance(state,dict):continue
        for target,p in summary_mapping(state.get('people'), 'dm-state-people').items():
            if not isinstance(p,dict) or not isinstance(target,str):continue
            last=p.get('lastInboundOutcome')
            if not isinstance(last,dict):continue
            status=code(last.get('status'))
            if not status or status not in ('model-skip','model-close','model-defer','delivered','send-unknown','send-blocked','model-failed','life-admission-deferred','model-invalid','safety-blocked','approval-pending','permission-denied'):continue
            record={'contactKey':hashlib.sha256((acct.name+':'+target).encode('utf8')).hexdigest()[:16],
                'status':status,'reason':code(last.get('reason')) or '',
                'at':number(last.get('at')),'inboundAt':number(last.get('inboundAt')),
                'lastRepliedAt':number(p.get('lastRepliedAt'))}
            cur=summary_mapping(cursors.get('people'), 'dm-cursor-people').get(target,{}) if isinstance(cursors,dict) else {}
            if isinstance(cur,dict):
                record['platformUnreadHint']=number(cur.get('unread'))
                record['sessionCursorAt']=number(cur.get('at'))
            per_contact.append(record)
per_contact.sort(key=lambda item:item.get('at') or 0,reverse=True)
dump('dm-inbound-outcomes.json',{'scope':'last recorded outcome per contact, no message text',
    'recordedContacts':len(per_contact),'recent':per_contact[:100],
    'note':'Missing entries on older versions are unknown, not skipped. Unread is Bilibili session hint, not plugin processing state.'})

# dev.3b.33.5: aggregate durable intake/decision queues without disclosing
# contacts, message identifiers, bodies, model prompts or account names.
life_queue_summaries=[]
if accountdir.is_dir():
    for acct in accountdir.iterdir():
        if not acct.is_dir():continue
        runtime=acct/'runtime'
        li=read_json(runtime/'dm-life-inbox.json',300_000)
        dq=read_json(runtime/'dm-detail-queue.json',300_000)
        if not isinstance(li,dict) and not isinstance(dq,dict):continue
        rows=li.get('rows',[]) if isinstance(li,dict) else []
        counts=collections.Counter()
        if isinstance(rows,list):
            for row in rows:
                if isinstance(row,dict):
                    st=code(row.get('status'))
                    if st in ('pending','deciding','technical-deferred','send-unknown','review-required'):
                        counts[st]+=1
        drows=dq.get('rows',[]) if isinstance(dq,dict) else []
        # Aggregate the original queue's optional paging evidence, never the
        # actual list timestamps, contact IDs or historical message sequences.
        gap=dq.get('fullDiscoveryGap') if isinstance(dq,dict) else None
        page=gap.get('page') if isinstance(gap,dict) else None
        pages=page.get('pages') if isinstance(page,dict) else None
        history_counts=collections.Counter()
        window_gaps=0
        if isinstance(drows,list):
            for detail in drows:
                if not isinstance(detail,dict):continue
                if detail.get('coverage')=='window-gap':window_gaps+=1
                history=detail.get('history')
                if not isinstance(history,dict) or 'stop' not in history:continue
                stop=history.get('stop')
                if stop is None:history_counts['pending']+=1
                elif stop=='boundary-observed':history_counts['boundary']+=1
                elif stop=='terminal-observed':history_counts['terminal']+=1
        life_queue_summaries.append({'detailPending':len(drows) if isinstance(drows,list) else 0,
            'detailFullDiscoveryGap':isinstance(gap,dict) and isinstance(gap.get('tag'),str) and bool(gap.get('tag')),
            'detailFullListPages':pages if type(pages) is int and 0<pages<=9007199254740991 else 0,
            'detailFullListTerminalObserved':isinstance(page,dict) and page.get('terminal') is True,
            'detailWindowGaps':window_gaps,
            'detailHistoryPending':history_counts['pending'],
            'detailHistoryBoundaryObserved':history_counts['boundary'],
            'detailHistoryTerminalObserved':history_counts['terminal'],
            'lifePending':counts['pending']+counts['deciding'],
            'lifeTechnicalDeferred':counts['technical-deferred'],
            'lifeSendUnknown':counts['send-unknown'],
            'lifeReviewRequired':counts['review-required']})
dump('dm-life-queue-summary.json',{'accountCount':len(life_queue_summaries),
    'accounts':life_queue_summaries,
    'note':'Privacy-safe persisted counts only. List or history terminal observation is not a completed inbox, Life decision, memory or send receipt.'})

# Life admission is stored in the root stateDir, not the per-account runtime.
# Closed codes only: never export account hashes, PIDs, claim tokens or source text.
a=read_json(root/'life-willingness-admission.json',32768)
active=[]
release_codes=[]
if isinstance(a,dict):
    claims=a.get('claims') if isinstance(a.get('claims'),dict) else {}
    releases=a.get('releases') if isinstance(a.get('releases'),dict) else {}
    for claim in claims.values():
        if not isinstance(claim,dict):continue
        stage=code(claim.get('stage'));channel=code(claim.get('channel'))
        if stage in ('considering','approved'):
            active.append({'stage':stage,**({} if exclude_private else {'channel':channel if channel in ('dm','comment','video','other') else 'unknown'}),
                'used':claim.get('used') if type(claim.get('used')) is bool else None,
                'expired':(number(claim.get('until')) or 0)<int(time.time()*1000)})
    for row in releases.values():
        if isinstance(row,dict):
            reason=code(row.get('reason'))
            if reason in ('verified','delegated','not-sent','uncertain','unused-expired','model-deferred','seal-error','accepted-unverified','failed','recovered-consideration','recovered-unused'):
                release_codes.append((number(row.get('at')) or 0,reason))
dump('life-admission-safe-summary.json',{'active':active[:16],
    'lastReleaseReason':max(release_codes)[1] if release_codes else 'unknown',
    'note':'Metadata only. Expired approved claims with possible writes require offline review; no implicit unlocking.'})

dump('dm-expression-overview.json',{
    'normalLastTurnByAccount':people,'ownerAgentByAccount':owners,
    'knownUnobservableFromDisk':[
      'Whether the additional bubble was pre-written or generated AFTER the first receipt',
      'Every 10-second fast-poll dispatch and its in-memory process counter',
      'Actual model prompts and replies are intentionally not re-exported'],
    'liveStatusHint':'Pass --status-url http://127.0.0.1:PORT/api/bili-duty/manage for authoritative live status'})


# Natural conversation (including silence, proactive topic starts and progressive bubbles).
# Aggregate only whitelisted codes/numbers. Never include private message text.
owner_comment_stats=collections.Counter();owner_dm_stats=collections.Counter()
spontaneous_stats=collections.Counter();progressive_phases=collections.Counter()
normal_turn_states=collections.Counter();normal_progressive=collections.Counter()
normal_turns=0;owner_turns=0
owner_tool_coverage=collections.Counter()
inbox_cursor_count=0;network_backoff_states=collections.Counter()
if accountdir.is_dir():
    for acct in accountdir.iterdir():
        if not acct.is_dir():continue
        runtime=acct/'runtime'
        own=read_json(runtime/'owner-dm-agent.json',5_000_000)
        if isinstance(own,dict) and isinstance(own.get('items'),list):
            coverage=own.get('lastToolContextDelivery')
            fields=('modelInputs','candidateRows','completeRows','partialInputs')
            if isinstance(coverage,dict) and all(type(coverage.get(k)) is int and 0<=coverage[k]<=10000 for k in fields) and 0<coverage['modelInputs']<=coverage['candidateRows'] and coverage['completeRows']<=coverage['candidateRows'] and coverage['partialInputs']<=coverage['modelInputs']:
                owner_tool_coverage['measuredAccounts']+=1
                for k in fields:owner_tool_coverage[k]+=coverage[k]
            else:owner_tool_coverage['unknownAccounts']+=1
            for item in own.get('items',[]):
                if not isinstance(item,dict):continue
                owner_turns+=1
                st=code(item.get('status'))
                if st:owner_dm_stats[st]+=1
                stage=code(item.get('postSendStage'))
                if stage:progressive_phases[stage]+=1
                typ=code(item.get('kind')) or code(item.get('type'))
                if typ and ('spontan' in typ or 'initiative' in typ or 'silence' in typ):
                    spontaneous_stats[typ]+=1
            for name in ('lastCompleted','lastSearch','lastDraft'):
                if isinstance(own.get(name),int):spontaneous_stats[name+'-recorded']+=1
        comments=read_json(runtime/'owner-comment-agent.json',5_000_000)
        if isinstance(comments,dict) and isinstance(comments.get('items'),list):
            for item in comments.get('items',[]):
                if isinstance(item,dict):
                    st=code(item.get('replyStatus')) or code(item.get('status'))
                    if st:owner_comment_stats[st]+=1
        normal=read_json(runtime/'dm-autoreply-state.json',5_000_000)
        if isinstance(normal,dict):
            last=normal.get('p6LastTurn')
            if isinstance(last,dict):
                normal_turns+=1
                st=code(last.get('status'))
                if st:normal_turn_states[st]+=1
                stage=code(last.get('postSendStage'))
                if stage:normal_progressive[stage]+=1
            if isinstance(normal.get('people'),dict):
                spontaneous_stats['knownDmConversations']+=len(normal['people'])
        if read_json(runtime/'dm-poll-cursor.json') is not None:inbox_cursor_count+=1
        backoff=read_json(runtime/'interaction-network-backoff.json')
        if isinstance(backoff,dict):
            for name in ('dm','mentions','replies'):
                item=backoff.get(name)
                if isinstance(item,dict):
                    st=code(item.get('reason')) or code(item.get('state'))
                    if st:network_backoff_states[name+'/'+st]+=1

life_actions=collections.Counter()
life_choice_scenes=collections.Counter()
for row in trace_rows:
    for event in row.get('choices',[]):
        if event.get('type')=='model-choice' and code(event.get('action')):
            life_actions[event['action']]+=1
            if code(event.get('modelScene')):
                life_choice_scenes[event['modelScene']]+=1
owner_silence_review=collections.Counter()
if accountdir.is_dir():
    for acct in accountdir.iterdir():
        own=read_json(acct/'runtime'/'owner-dm-agent.json')
        if isinstance(own,dict) and isinstance(own.get('silenceReview'),dict):
            status=code(own['silenceReview'].get('status'))
            if status:owner_silence_review[status]+=1

dump('natural-chat-diagnostics.json',{
    'lifeChoiceCounts':dict(life_actions),
    'ownerSilenceReviewStatus':dict(owner_silence_review),
    'ownerDmRecordCount':owner_turns,'ownerDmStatuses':dict(owner_dm_stats),
    'ownerToolContextCoverage':dict(owner_tool_coverage),
    'ownerToolContextCoverageNote':'Latest recorded owner DM turn containing a tool-material model input per account, not all turns. Counts are summed across actual input sections (a record may appear again). Missing/legacy measurements unknown; a model input does not prove understanding or sending.',
    'normalDmLastTurnRecords':normal_turns,'normalDmLastTurnStatuses':dict(normal_turn_states),
    'ownerCommentReplyStatuses':dict(owner_comment_stats),
    'ownerProgressiveStages':dict(progressive_phases),
    'normalProgressiveStages':dict(normal_progressive),
    'spontaneousActivityHints':dict(spontaneous_stats),
    'dmPollCursorAccountCount':inbox_cursor_count,
    'dmNetworkBackoffStates':dict(network_backoff_states),
    'notProofOf':['Naturalness or coherence of reply text','Model privately considered a new topic',
                  'A post-send bubble was generated on older builds lacking stage fields'],
    'source':'Per-account runtime records, not separate DM permission or platform send receipts'})

# Aggregate source/claim coverage only. No host IDs, session names, account
# tags, thought text, timestamps of individual contacts or model words.
bridge_ledger=read_json(root/'main-session-memory.json',2*1024*1024)
host_claims=collections.Counter()
host_expression=collections.Counter()
drawing_claims=collections.Counter()
if isinstance(bridge_ledger,dict) and bridge_ledger.get('version')==1:
    for field,lane in (('ownerChatAttempts','owner-contact'),('shortPauseAttempts','short-pause')):
        rows=bridge_ledger.get(field,[])
        if not isinstance(rows,list):continue
        for item in rows:
            if not isinstance(item,dict) or field=='ownerChatAttempts' and item.get('channel')!='main':continue
            status=item.get('status')
            host_claims[lane+'/'+(status if status in ('reserved','queued','confirmed','unknown','blocked','partial','skipped') else 'unknown-status')]+=1
            expression=item.get('expression')
            evidence=expression.get('status') if isinstance(expression,dict) else None
            coverage=evidence if evidence in ('text-observed','no-text-observed') else 'notification-bound-no-observation' if item.get('notificationId') and item.get('observationScope') else 'legacy-or-no-bound-notification'
            host_expression[lane+'/'+coverage]+=1
            if lane=='owner-contact':
                prepared=item.get('drawingPrepared')
                drawing_claims[('prepared/'+(status if status in ('reserved','queued','confirmed','unknown','blocked','partial','skipped') else 'unknown-status')) if prepared is True else 'no-drawing' if prepared is False else 'unclassified']+=1
thought_coverage=collections.Counter()
thought_count=0
thought_root=root/'life-opportunities'
if thought_root.is_dir():
    for path in thought_root.glob('*.json'):
        ledger=read_json(path,1024*1024)
        if not isinstance(ledger,dict):thought_coverage['unavailable']+=1;continue
        if ledger.get('version')==3 and isinstance(ledger.get('thoughts'),list):
            thought_coverage['thought-ledger-present']+=1
            thought_count+=len(ledger['thoughts'])
        else:thought_coverage['legacy-or-unsupported']+=1
for parent,ref,chosen in reselection_children:
    if (parent,ref) in reselection_sources:
        reselection_traces['matched-explicit-request']+=1
        reselection_traces['matched-origin-'+reselection_sources[(parent,ref)]]+=1
        if chosen:reselection_traces['matched-valid-choice']+=1
    else:reselection_traces['source-unproven']+=1
for trigger,sizes in life_prompt_sizes.items():
    sizes.sort()
    stats=life_trigger_stats[trigger]
    stats['recordedPromptSizes']=len(sizes)
    stats['promptCharsMin']=sizes[0]
    stats['promptCharsMax']=sizes[-1]
    stats['promptCharsMedian']=(sizes[(len(sizes)-1)//2]+sizes[len(sizes)//2])/2
# Report coverage of the heads in the current indexes, never the contents.
# Missing files and damaged rows stay distinct from an empty ledger.
def study_coverage():
    totals = dict(scopes=0, unreadableScopes=0, nestedHeads=0, verifiedCopies=0, summaryOnly=0, autonomousTracks=0, plannedSkills=0, selectedPortraits=0, withdrawnPortraits=0, skillHeads=0, researchHeads=0, legacyHeads=0,
                  mergedHeads=0, ideaLinkedHeads=0, instantHeads=0, candidateFrames=0, sourceLinks=0, subjectLinks=0, observationLinks=0,
                  legacyLinks=0, headEvidence=[], listed=0, readable=0, unreadable=0,
                  sessionSuggestions=0, pendingReview=0, textReferences=0,
                  storedOwnerImages=0, missingOwnerImages=0, accepted=0, deferred=0, declined=0,
                  pendingImageRequests=0, imageIssues={}, pendingProjectCleanup=0, practiced=0, transferred=0,
                  selfProjects=0, attempts=0, revisions=0, missingProgress=0, checkedText=0, failedTextCheck=0, noteChecks=0, matchingWorkChecks=0, historicalWorkChecks=0,
                  awaitingDecision=0, adjusted=0, latestLookup={}, linkedSessionFrames=0, linkedLifeFrames=0, withFrames=0, withRecognition=0, withSightings=0, withReview=0, withMethod=0, withWork=0, withPictureObservation=0, withDrawing=0)
    image_issues = {'disabled','multiple-images','unsupported-format','oversize','unsupported-or-oversize',
                    'attachment-only','attachment-changed','attachment-service-missing','attachment-unavailable',
                    'attachment-mismatch','missing-data','missing-or-invalid'}
    if exclude_private:
        return None
    base = root / 'local-workbench'
    if not base.exists():
        return dict(totals, present=False)
    def checked_body(path, digest, limit):
        if linked(path) or not path.is_file() or path.stat().st_nlink != 1 or path.stat().st_size > limit:
            raise ValueError()
        data = path.read_bytes()
        if hashlib.sha256(data).hexdigest() != digest:
            raise ValueError()
        return data
    try:
        folders = list(checked_dir(base).iterdir())
    except (OSError, ValueError):
        return dict(totals, present=True, unreadableScopes=1)
    for folder in folders:
        if not re.fullmatch('[0-9a-f]{16}', folder.name):
            continue
        try:
            index = marker_json(checked_dir(folder) / 'index.json', 32768)
            heads = index.get('study', {}).get('projects', [])
            if index.get('scope') != folder.name or not isinstance(heads, list) or len(heads)>128:
                raise ValueError()
        except (OSError, ValueError, AttributeError):
            totals['unreadableScopes'] += 1
            continue
        totals['scopes'] += 1
        pending = index.get('projectCleanup')
        if isinstance(pending, list):
            totals['pendingProjectCleanup'] += len(pending)
        for entry in heads:
            totals['listed'] += 1
            try:
                ident, digest = entry['id'], entry['head']
                if type(ident) is not int or ident < 1 or not re.fullmatch('[0-9a-f]{64}', digest):
                    raise ValueError()
                name = digest + '.json'
                path = folder / name
                nested = not path.exists()
                if nested:
                    path = checked_dir(folder / 'projects' / str(ident)) / name
                row = json.loads(checked_body(path,digest,98304))
                if row.get('id') != ident or row.get('scope') != folder.name:
                    raise ValueError()
                choice = (row.get('decision') or {}).get('choice')
            except (OSError, ValueError, AttributeError, TypeError, KeyError, RecursionError):
                totals['unreadable'] += 1
                continue
            totals['readable'] += 1
            totals['nestedHeads'] += int(nested)
            totals['autonomousTracks'] += int(bool(row.get('organized')))
            totals['plannedSkills'] += int(bool(row.get('craft')))
            totals['selectedPortraits'] += int(bool(row.get('selection') and row.get('anchor')))
            totals['withdrawnPortraits'] += int(bool(row.get('correction')))
            totals['legacyHeads'] += int('learningTrack' not in row)
            track = row.get('learningTrack')
            if track in ('research','skill'):
                totals[track+'Heads'] += 1
            totals['mergedHeads'] += int(bool(row.get('mergedInto')))
            totals['ideaLinkedHeads'] += int(bool(row.get('ideaRef')))
            totals['instantHeads'] += int(row.get('fromInstant') is True)
            # Per-head evidence has no topic, reference, scope, filenames, video or text.
            evidence = dict(id=ident,nested=nested,track=track if track in ('research','skill') else 'unknown',
                            legacy='learningTrack' not in row,merged=bool(row.get('mergedInto')),idea=bool(row.get('ideaRef')),
                            instant=row.get('fromInstant') is True,practiced=isinstance(row.get('step'),dict),candidates=0,links=[])
            # Nested projects need a text-free, per-head record too. Do not
            # copy titles, names, search terms, filenames or raw source ids.
            evidence.update(
                decision=choice if choice in ('pending','accept','adjust','defer','decline') else 'none',
                roleLead=bool(row.get('roleLead')), selected=bool(row.get('selection') and row.get('anchor')),
                classified=bool(row.get('organized')), observed=bool(row.get('pictureNote') or row.get('studyCard')),
                sourceCount=len(row['sources']) if isinstance(row.get('sources'),list) else None,
                frameCount=len(row['frames']) if isinstance(row.get('frames'),list) else 0,
                drawing=bool(isinstance(row.get('artifact'),dict) and row['artifact'].get('lines')))
            # The full profile intentionally excludes projects/. Distinguish
            # source-side evidence from an actually available replay copy.
            copied=False
            if full_memory and not nested:
                try:
                    checked_body(out / '_expanded-state' / 'local-workbench' / folder.name / name,digest,98304)
                    copied=True
                except (OSError,ValueError):
                    pass
            evidence['verifiedCopy']=copied
            totals['verifiedCopies' if copied else 'summaryOnly']+=1
            totals['headEvidence'].append(evidence)
            totals['sessionSuggestions'] += int(row.get('fromSession') is True)
            totals['pendingReview'] += int(bool(row.get('sessionCandidate')))
            totals['textReferences'] += int(bool(row.get('reference')))
            for k,v in [('accepted','accept'),('deferred','defer'),('declined','decline')]:
                totals[k] += int(choice == v)
            totals['awaitingDecision'] += int(choice == 'pending')
            totals['adjusted'] += int(choice == 'adjust')
            for field,metric in [('frames','withFrames'),('recognition','withRecognition'),('sightings','withSightings'),('artifact','withWork')]:
                totals[metric] += int(bool(row.get(field)))
            for frame in row.get('frames') or []:
                if isinstance(frame, dict) and frame.get('linkedFrom') in ('session','life'):
                    totals['linkedSessionFrames' if frame['linkedFrom']=='session' else 'linkedLifeFrames'] += 1
                    basis = frame.get('linkBasis')
                    if basis not in ('source','subject','observation'):basis='legacy'
                    totals[basis+'Links'] += 1
                    evidence['links'].append(dict(origin=frame['linkedFrom'],basis=basis))
                    if not frame.get('portrait') and (not row.get('anchor') or frame.get('hash')!=row['anchor']):
                        totals['candidateFrames'] += 1
                        evidence['candidates'] += 1
            lookup = row.get('lookup')
            if isinstance(lookup, dict):
                outcome = lookup.get('status')
                if outcome in ('busy','full','duplicate','received','empty','unavailable','deferred','declined','private'):
                    outcomes = totals['latestLookup']
                    outcomes[outcome] = outcomes.get(outcome, 0) + 1
            if row.get('sessionPictureRequested') is True:
                totals['pendingImageRequests'] += 1
                issue = row.get('sessionImageIssue')
                if not isinstance(issue, str) or issue not in image_issues:
                    issue = 'unknown'
                issues = totals['imageIssues']
                issues[issue] = issues.get(issue, 0) + 1
            totals['selfProjects'] += int(row.get('origin') == 'self')
            step = row.get('step')
            if isinstance(step, dict):
                totals['practiced'] += 1
                progress = row.get('progress')
                if isinstance(progress, dict) and all(type(progress.get(k)) is int and progress[k] >= 0 for k in ('attempts', 'revisions')):
                    for metric in ('attempts', 'revisions'):
                        totals[metric] += progress[metric]
                else:
                    totals['missingProgress'] += 1
                measured = step.get('textCheck')
                if isinstance(measured, dict) and type(measured.get('passed')) is bool:
                    totals['checkedText'] += 1
                    totals['failedTextCheck'] += int(not measured['passed'])
                    # Compare versions and exact text locally. Do not copy either
                    # text or reproduce the production evaluator in diagnostics.
                    sample,work=step.get('workSample'),row.get('artifact')
                    if sample is None:
                        totals['noteChecks']+=1
                    elif (isinstance(sample,dict) and isinstance(work,dict)
                          and type(sample.get('version')) is int and type(work.get('version')) is int
                          and sample['version']==work['version'] and sample['version']>0
                          and isinstance(sample.get('body'),str) and sample['body']==work.get('body')):
                        totals['matchingWorkChecks']+=1
                    else:
                        totals['historicalWorkChecks']+=1
                totals['withMethod'] += int(bool(step.get('method') or row.get('routine')))
                totals['withReview'] += int(bool(step.get('review')))
                totals['transferred'] += int(isinstance(step.get('transfer'), dict))
            pictures = [row['ownerPicture']] if row.get('ownerPicture') else []
            if pictures and isinstance(row.get('otherPictures'), list):
                pictures.extend(row['otherPictures'][:7])
            artifact=row.get('artifact')
            totals['withDrawing']+=int(isinstance(artifact,dict) and isinstance(artifact.get('lines'),list) and bool(artifact['lines']))
            note=row.get('pictureNote')
            observation=False
            for meta in pictures:
                try:
                    fmt, key = meta['type'], meta['hash']
                    if fmt not in ('jpeg','png') or not re.fullmatch('[0-9a-f]{64}',key):
                        raise ValueError()
                    path = checked_dir(folder / 'projects' / str(ident)) / ('owner-'+key+'.'+fmt)
                    if len(checked_body(path,key,600000)) != meta['size']:
                        raise ValueError()
                    totals['storedOwnerImages'] += 1
                    if isinstance(note,dict) and note.get('hash')==key and all(isinstance(note.get(k),str) and note[k].strip() for k in ('features','doubt')):
                        observation=True
                except (OSError, ValueError, TypeError, KeyError):
                    totals['missingOwnerImages'] += 1
            totals['withPictureObservation']+=int(observation)
    return dict(totals, present=True)

dump('life-continuity-diagnostics.json',{
    'skillLearningHeadCoverage':study_coverage(),
    'studyByVersionAndUtcDay':[{'version':version,'day':day,'counts':dict(counts),'tracesWithEvidence':dict(study_runs[version,day])}
        for (version,day),counts in sorted(study_windows.items())],
    'traceFiles':len(trace_rows),'menuOccurrences':dict(inner_menus),'actualChoiceOccurrences':dict(inner_choices),
    'choiceSummaryCoverage':dict(choice_summary_coverage),'summarizedLatestInnerReceiptOccurrences':dict(summary_inner_receipts),
    'summarizedLatestInnerInstantOccurrences':dict(summary_instant_receipts),'reselectionTraceOccurrences':dict(reselection_traces),
    'thoughtChoiceLinkOccurrences':dict(thought_choice_links),'autonomousAttentionEvidenceOccurrences':dict(attention_evidence),'autonomousAttentionCoverage':dict(attention_coverage),'lifeTriggerObservations':{kind:dict(counts) for kind,counts in life_trigger_stats.items()},
    'contextRowCoverage':{kind:dict(counts) for kind,counts in context_row_coverage.items()},
    'privateEvidenceOccurrences':dict(inner_evidence),'ownerContactGateOccurrences':dict(owner_contact_gates),'retainedThoughtLedgerCoverage':dict(thought_coverage),
    'retainedThoughtRows':thought_count,'hostClaimLedgerAvailable':isinstance(bridge_ledger,dict) and bridge_ledger.get('version')==1,
    'hostClaims':dict(host_claims),'hostExpressionCoverage':dict(host_expression),'drawingClaimCoverage':dict(drawing_claims),
    'ownerExpressionHistoryOccurrences':dict(owner_expression_history),'ownerExpressionRecoveredObservations':owner_expression_recovered,'ownerNotificationProcessedObservations':owner_notification_processed,
    'note':'Bounded recorded occurrences, not decision rates or lifetime totals. Inner/owner menu and choice totals include valid long-run summaries; other step counts may be prefix-only. Older capped traces may be incomplete. Drawing prepared is not an attachment delivery receipt. Queued is host acceptance, not delivery. No text observed is not evidence of voluntary silence. Older or unbound rows remain unproven. Context row coverage counts complete rows in actual recorded input; clipped and omitted rows are both not complete. Missing historical counts are unknown, not zero. Thought links describe voluntary model declarations, not causation; only matched-input-reference proves the recorded input alias. Attention evidence includes the bounded tail; unknown spans and pending endings are not negative results. Unproven receipts are not failed actions. Exact repetition is identical re-proposed immediate text, not semantic similarity. Same-action receipts within a choice boundary must also match the recorded action reference when present; historical choices without references have only same-action boundary evidence. Recorded receipts are not necessarily successful execution. Trigger statistics are visible details only; reselection matched via exact same-account source trace reference, not time.'})

# Model usage counts and polling can be influenced by rest, budgets, network and backoff.
model_files=list((root/'model-invocations').glob('*.jsonl')) if (root/'model-invocations').is_dir() else []
usage_files=list((root/'model-usage').glob('*.jsonl')) if (root/'model-usage').is_dir() else []
usage_counts={'modelInvocationFiles':len(model_files),'modelUsageFiles':len(usage_files)}
for k,files in [('modelInvocations',model_files),('modelUsage',usage_files)]:
    usage_counts[k+'LogLines']=0
    for f in files[:30]:
        try:
            with f.open('rb') as h:usage_counts[k+'LogLines']+=sum(1 for _ in h)
        except OSError:pass
# Summarize real model routing outcomes without prompts, person IDs or text.
model_scenes=collections.Counter();model_errors=collections.Counter();model_results=collections.Counter()
model_slow=collections.Counter();model_duration=[]
for f in model_files[:30]:
    try:
        with f.open(encoding='utf-8',errors='replace') as h:
            for line in h:
                if len(line)>16384:continue
                try:d=json.loads(line)
                except ValueError:continue
                if not isinstance(d,dict):continue
                scene=code(d.get('scene'))
                if scene:model_scenes[scene]+=1
                result_code=code(d.get('result'))
                if result_code:model_results[result_code]+=1
                err=code(d.get('errorKind'))
                if err and err not in ('none','ok'):model_errors[err]+=1
                duration=number(d.get('durationMs'))
                if duration is not None:
                    model_duration.append(duration)
                    if duration>=30000:model_slow[scene or 'unknown']+=1
    except OSError:pass
usage_tasks=collections.Counter()
for f in usage_files[:30]:
    try:
        with f.open(encoding='utf-8',errors='replace') as h:
            for line in h:
                if len(line)>16384:continue
                try:d=json.loads(line)
                except ValueError:continue
                task=code(d.get('task')) if isinstance(d,dict) else None
                if task:usage_tasks[task]+=1
    except OSError:pass
# A count is not a successful call or token figure; raw usage logs are in the ZIP.
dump('polling-and-model-budget.json',{
    **usage_counts,'modelScenes':dict(model_scenes),
    'modelResults':dict(model_results),'modelErrors':dict(model_errors),
    'modelLongCallsOver30SecondsByScene':dict(model_slow),
    'modelDurationMsP95':sorted(model_duration)[int((len(model_duration)-1)*.95)] if model_duration else None,
    'usageLogTaskCounts':dict(usage_tasks),
    'dmPollCursorAccounts':inbox_cursor_count,
    'dmBackoffReasons':dict(network_backoff_states),
    'liveFastPollCountersRequireStatusUrl':True,
    'note':'The original model-usage and model-invocations logs are preserved for detailed timeout/cost tracing.'})

# Capture LIVE scheduler state from the running process only. Never infer
# timer health from persisted config files, and NEVER call /autonomous-planner:
# that GET route rearms the timer, masking a stopped scheduler.
# A browser management URL is accepted only to identify an explicit loopback port.
snapshot_file=os.environ.get('BILI_EXPORT_LIVE_SNAPSHOT_FILE','')
local_sample=root/'runtime-scheduler-snapshot.json'
def load_local_sample():
    st=local_sample.lstat()
    if not stat.S_ISREG(st.st_mode) or local_sample.is_symlink() or st.st_nlink!=1 or st.st_size>65536:raise ValueError('Unsafe local scheduler sample')
    with local_sample.open('rb') as f:return f.read(65537)
local_exists=local_sample.exists() or local_sample.is_symlink()
sampled=False
sample_http_status=None
live_info={'requested':bool(status_url or snapshot_file or local_exists),'captured':False,'reason':'no-local-status-url-provided'}
if status_url or snapshot_file or local_exists:
    try:
        if snapshot_file:
            # Internal owner-authorized management export supplies an already
            # projected host snapshot; the normal CLI clears this environment key.
            with open(snapshot_file,'rb') as f: blob=f.read(65537)
        elif not status_url:
            blob=load_local_sample();sampled=True
        else:
            u=urlparse(status_url)
            if (u.scheme!='http' or u.hostname not in ('localhost','127.0.0.1','::1') or
                u.username or u.password or u.port is None or u.port<1 or u.port>65535 or
                u.path not in ('','/','/api/bili-duty/manage','/api/bili-duty/status',
                               '/api/bili-duty/life-agent/scheduler-snapshot')):
                raise ValueError('Only an explicit loopback DSH management URL is allowed')
            # Fixed-path request: do not follow redirects, query strings, or arbitrary localhost paths.
            port=u.port
            hostname='[::1]' if u.hostname=='::1' else u.hostname
            safe_url=f'http://{hostname}:{port}/api/bili-duty/life-agent/scheduler-snapshot'
            class NoRedirect(HTTPRedirectHandler):
                def redirect_request(self, req, fp, code, msg, hdrs, newurl):
                    return None
            opener=build_opener(ProxyHandler({}),NoRedirect())
            try:
                with opener.open(Request(safe_url,headers={'Accept':'application/json'}),timeout=3) as resp:
                    if resp.status!=200:raise ValueError('Scheduler endpoint not ready')
                    blob=resp.read(65537)
            except HTTPError as e:
                if e.code!=401 or not local_exists:raise
                sample_http_status=e.code;e.close()
                blob=load_local_sample();sampled=True
        if len(blob)>65536:raise ValueError('Scheduler response exceeds safety limit')
        d=json.loads(blob)
        if not isinstance(d,dict) or d.get('ok') is not True or d.get('schemaVersion')!=1:
            raise ValueError('Not a trusted v1 plugin scheduler snapshot')
        p=d.get('planner') if isinstance(d.get('planner'),dict) else {}
        pulse=p.get('schedulerPulse') if isinstance(p.get('schedulerPulse'),dict) else {}
        interaction=d.get('interaction') if isinstance(d.get('interaction'),dict) else {}
        checks=interaction.get('checks') if isinstance(interaction.get('checks'),dict) else {}
        # Strict allowlist: never copy the raw API response, account tags, cookies,
        # private Life model text, contacts or full plugin configuration.
        safe_pulse=pick(pulse,['checks','lastCheckAt','lastModelTurnAt','lastSkipAt',
                                'lastErrorAt','startCount','lastStartedAt','lastStoppedAt','stale'])
        safe_pulse['lastSkipReason']=code(pulse.get('lastSkipReason')) or 'unclassified'
        safe_planner=pick(p,['running','busy','masterEnabled','enabled','expected',
                             'nextDecisionAt','dailyRuns','lifeRuns','socialRuns','modelRetryAt'])
        if type(p.get('executing')) is bool:safe_planner['executing']=p['executing']
        safe_planner['mode']=code(p.get('mode')) or 'unknown'
        safe_planner['nextDecisionReason']=code(p.get('nextDecisionReason')) or 'unclassified'
        safe_planner['schedulerPulse']=safe_pulse
        # Only a version reported by the live plugin is authoritative here.
        ver=d.get('pluginVersion')
        if not isinstance(ver,str) or len(ver)>76 or not re.fullmatch(r'\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?',ver):ver=None
        live={'capturedAt':dt.datetime.now(dt.timezone.utc).isoformat(),
              'pluginVersion':ver,
              'serverObservedAt':number(d.get('observedAt')),
              'serverProcessUptimeSeconds':number(d.get('processUptimeSeconds')),
              'scheduler':safe_planner,
              'pollChecks':{k:dict(pick(v,['lastStartedAt','lastFinishedAt','enabled','polling','intervalMinutes','intervalSeconds','nextAt']+(['fullDiscoveryGap'] if k=='dmDetails' else [])),
                         lastResult=code(v.get('lastResult')) or 'unclassified')
                            for k,v in checks.items() if k in (('replies','mentions') if exclude_private else ('dm','dmDetails','dmDelta','dmFast','dmOwner','replies','mentions')) and isinstance(v,dict)},
              'ownerPriority':pick(interaction.get('ownerPriority') if isinstance(interaction.get('ownerPriority'),dict) else {},['enabled','checks','lastCheckedAt','lastFinishedAt','durationMs','idleSeconds','activeSeconds','intervalSeconds','nextAt']),
              'captureSource':'local-sampled' if sampled else ('management-local' if snapshot_file else 'loopback-http'),
              'isLive':not sampled,
              'observationNote':'One read-only runtime snapshot; no timer restart, Life tick, model call or platform read.'}
        if sampled:
            observed=number(d.get('observedAt'))
            live['sampleAgeSeconds']=max(0,round(time.time()-observed/1000,1)) if observed and observed<=time.time()*1000 else None
            live['observationNote']='Last local aggregate sample, not a live observation; age may include process downtime.'
        runtime=d.get('dshmRuntime')
        if isinstance(runtime,dict):
            safe_runtime={}
            for k,allowed in {'semanticBackend':('llama-server','llama-cpp-stdio','lexical'),'arch':('arm64','x64','arm','ia32'),'transport':('unchecked','verified','stdio-failed','tools-missing','integrity-failed'),'lastAttempt':('unchecked','verified','stdio-failed','tools-missing','integrity-failed'),'probe':('unchecked','healthy','dshm-import-failed','dshm-exec-denied','dshm-probe-timeout','python-executable-missing','python-runtime-probe-failed','python-runtime-or-dependency-check-failed','python-process-start-failed','python-version-unsupported','python-modules-missing','python-probe-timeout','python-path-missing','base-interpreter-missing','venv-config-unreadable')}.items():
                if runtime.get(k) in allowed:safe_runtime[k]=runtime[k]
            if type(runtime.get('verifiedTools')) is int and 0<=runtime['verifiedTools']<=1024:safe_runtime['verifiedTools']=runtime['verifiedTools']
            for k in ('wasm','nativeServer','basic','nodeWatchSqlite','asrImports','semanticReady','semanticStandby','semanticIndexReady'):
                if isinstance(runtime.get(k),bool):safe_runtime[k]=runtime[k]
            for k,pattern in [('python',r'3\.\d{1,2}(?:\.\d{1,3})?'),('module',r'(?:sqlite3|ssl|bilibili_api(?:\.login_v2|\.utils\.picture|\.video_uploader)?|mcp\.server\.fastmcp|mcp\.types|qrcode|PIL\.Image|aiohttp|runtime-smoke)')]:
                if isinstance(runtime.get(k),str) and re.fullmatch(pattern,runtime[k]):safe_runtime[k]=runtime[k]
            live['dshmRuntime']=safe_runtime
        # Retain only aggregate transport health in every export profile.
        # No private message IDs, content, contact data or per-contact timestamps.
        receive=interaction.get('notificationReceive')
        if isinstance(receive,dict):
            safe_receive={k:number(receive.get(k)) for k in ('verifiedAt','observedSince','receivedFrames','lastFrameAt','officialHints','lastOfficialHintAt') if number(receive.get(k)) is not None}
            for k,allowed in {'phase':('push','http','blocked','unknown'),'identity':('verified','unverified'),'connection':('receiving','handshake-confirmed','connecting','not-observed')}.items():
                if receive.get(k) in allowed:safe_receive[k]=receive[k]
            for k in ('observerAttached','productionConnected','dmBaseline','socialBaseline'):
                if isinstance(receive.get(k),bool):safe_receive[k]=receive[k]
            # Existing handoff evidence, not a new readiness decision. Missing
            # fields in older snapshots stay absent rather than implying failure.
            for lane in ('dm','social'):
                for suffix,allowed in (('BaselineSource',('browser','http-assisted','http-verified-connection')),
                                       ('BaselineWait',('waiting-observer','waiting-official-hint','waiting-http-baseline'))):
                    k=lane+suffix
                    if k in receive and (receive[k] is None or receive[k] in allowed):safe_receive[k]=receive[k]
            # Retry timing/state is an observation of the same receiver job.
            if number(receive.get('retryAt')) is not None:safe_receive['retryAt']=number(receive['retryAt'])
            if receive.get('retryState') in ('connecting','waiting-http-evidence','ready','hourly-wait'):safe_receive['retryState']=receive['retryState']
            if receive.get('retryTrigger') in ('hourly','verified-http'):safe_receive['retryTrigger']=receive['retryTrigger']
            protection=receive.get('readProtection')
            if isinstance(protection,dict):
                safe_receive['readProtection']=pick(protection,['blocked','retryAt','dmIntervalMinutes'])
            if receive.get('restrictionKind') in ('rate-limit','platform-or-verification','unknown'):
                safe_receive['restrictionKind']=receive['restrictionKind']
            native=receive.get('nativeReceive')
            if isinstance(native,dict):
                safe_receive['nativeReceive']=pick(native,['observedAt','lastHeartbeatAt','lastNotificationAt','lastCommandCandidateAt','commandCandidateCount','socialNativeReady','socialNativeVerified','verifiedAt','heartbeatConfirmed','sameAccountNotification','connected','retryAt','awaitHttp','closingUnconfirmed','busy','recovering'])
                if native.get('phase') in ('push','http','blocked','unknown'):safe_receive['nativeReceive']['phase']=native['phase']
            live['notificationReceive']=safe_receive
        transport=interaction.get('notificationTransport')
        if isinstance(transport,dict):
            live['notificationTransport']={k:transport[k] for k in ('dm','social') if transport.get(k) in ('push','http','blocked','unknown')}
            for k in ('adapterConfigured','recoveryPending'):
                if isinstance(transport.get(k),bool):live['notificationTransport'][k]=transport[k]
            if number(transport.get('observedAt')) is not None:live['notificationTransport']['observedAt']=transport['observedAt']
        if isinstance(interaction.get('repliesEnabled'),bool):live['interactionRepliesEnabled']=interaction['repliesEnabled']
        dump('live-status-snapshot.json',live)
        live_info={'requested':True,'captured':True,'reason':'ok','pluginVersion':ver,
                   'schedulerRunning':p.get('running') is True,
                   'schedulerExpected':p.get('expected') is True,
                   'schedulerStale':pulse.get('stale') is True}
        if 'executing' in safe_planner:live_info['schedulerExecuting']=safe_planner['executing']
        if sampled:
            live_info.update({'reason':'local-sampled','isLive':False,'sampleAgeSeconds':live['sampleAgeSeconds']})
            if sample_http_status is not None:live_info['httpStatus']=sample_http_status
    except Exception as e:
        live_info={'requested':True,'captured':False,'reason':type(e).__name__}
        # Record the actual HTTP status only. Never copy the body, headers,
        # redirect destination, URL, credentials, or infer a specific root cause.
        if isinstance(e,HTTPError):
            live_info['httpStatus']=e.code
            e.close()
        if sample_http_status is not None:live_info['httpStatus']=sample_http_status
        # No URL, private HTTP response, stack trace, or account identity in the manifest.
dump('live-status-availability.json',live_info)

# Online SQLite backup. Direct copies of a live .sqlite3/-wal/-shm combination
# are NEVER assumed to be consistent and are deliberately skipped by PowerShell.
manifest=[]
files=[]
# The important databases are not all account-scoped. Scan the STATE tree,
# excluding dependency/cache directories, and backup every genuine business DB.
# Do not traverse symlinked directories or copied backup/installer folders.
skip_dirs={'node_modules','.git','.venv','.cache','uv-cache','uv-python',
           'embedding-runtime','projects','backups','backup','tmp','temp'}
if portable_summary:
    snapshot_paths = []
elif full_memory:
    files = [src for src, rel in full_paths]
    snapshot_paths = full_paths
else:
    for base,dirs,filenames in os.walk(root,followlinks=False):
        dirs[:]=[x for x in dirs if x.lower() not in skip_dirs and
                 not x.lower().startswith(('backup-before-reinstall', '.vision-env-', '.vision-retired-')) and
                 not (Path(base)/x).is_symlink()]
        for filename in filenames:
            if not filename.lower().endswith(('.sqlite','.sqlite3','.db')):continue
            # A new private memory engine must not silently enter the old generic DB export.
            if filename.casefold() in (EPISODIC_DB, 'vectors-v2.sqlite3'):continue
            path=Path(base)/filename
            if excluded_private_export_path(path):continue
            if not path.is_symlink():files.append(path)
    snapshot_paths = [(src, src.relative_to(root)) for src in sorted(set(files))]
for src, relative in snapshot_paths:
    dest=(out/'sqlite-snapshots'/relative)
    dest.parent.mkdir(parents=True,exist_ok=True)
    row={'path':str(relative).replace('\\','/'),'status':'failed','integrityCheck':'not-run'}
    for attempt in range(3):
        try:
            if dest.exists():dest.unlink()
            source_uri=src.resolve().as_uri()+'?mode=ro'
            with closing(sqlite3.connect(source_uri,uri=True,timeout=4)) as source:
                source.execute('PRAGMA busy_timeout = 4000')
                with closing(sqlite3.connect(str(dest),timeout=4)) as target:
                    source.backup(target,pages=64,sleep=0.1)
                    check=target.execute('PRAGMA integrity_check').fetchone()
                    if not check or check[0]!='ok':
                        raise ValueError('SQLite integrity check failed')
            row.update(status='ok',integrityCheck='ok',bytes=dest.stat().st_size,
                       snapshotArchivePath=str(relative).replace('\\','/'))
            break
        except (OSError,sqlite3.DatabaseError,ValueError) as ex:
            row.update(status='failed',errorClass=type(ex).__name__)
            try:dest.unlink()
            except OSError:pass
            time.sleep(.25)
    manifest.append(row)
dump('sqlite-snapshot-manifest.json',{
    'method':'Python sqlite3 online backup, integrity_check; main db, WAL and SHM are not copied independently',
    'databaseCount':len(manifest),'successCount':sum(x['status']=='ok' for x in manifest),
    'databaseStatuses':manifest})

# Enumerate evidence in terms of questions this archive can and cannot answer.
# Missing sources do NOT become synthetic success or a fabricated root cause.
source_counts={
    'dutyLog':sum((root/name).is_file() for name in ('duty.log','duty.log.1')),
    'lifeTraces':len(trace_rows),
    'lifeVideoRounds':len(rounds),
    'lifeVisualReceipts':video_evidence['receipts'],
    'modelInvocationFiles':len(model_files),
    'modelUsageFiles':len(usage_files),
    'outboundReceiptFiles':len(list((root/'outbound-action-executions').rglob('*.json')))
          if (root/'outbound-action-executions').is_dir() else 0,
    'readExecutionFiles':len(list((root/'read-action-executions').rglob('*.json')))
          if (root/'read-action-executions').is_dir() else 0,
    **({} if exclude_private else {'normalDmLastTurnStates':normal_turns,'ownerDmRecords':owner_turns}),
    'ownerCommentRecords':sum(owner_comment_stats.values()),
    'sqliteDatabasesDetected':len(files),
    'sqliteDatabasesSnapshotVerified':sum(row['status']=='ok' for row in manifest),
}
critical_dbs={'video-actions':[],'public-comment-quota':[]} if exclude_private else {'video-actions':[],'public-comment-quota':[],
              'relationship-channels':[],'social-relationships':[]}
for db in manifest:
    path=db['path'].lower()
    if 'video-actions' in path:critical_dbs['video-actions'].append(db)
    if 'public-comment-quota' in path:critical_dbs['public-comment-quota'].append(db)
    if not exclude_private and 'relationship-channels' in path:critical_dbs['relationship-channels'].append(db)
    if not exclude_private and 'social-relationships' in path:critical_dbs['social-relationships'].append(db)
db_health={name:{'found':len(rows),'snapshotsOk':sum(row['status']=='ok' for row in rows),
             'status':'not-found' if not rows else
                      'complete' if all(row['status']=='ok' for row in rows) else 'failed'}
           for name,rows in critical_dbs.items()}
video_evidence['missingReceipts']=video_evidence['chosen']-video_evidence['settledChoices']
readiness={
 'lifeVideoObservation':{'byTraceEvent':dict(video_evidence),'legacyRoundsAvailable':bool(rounds),
                         'homeChoices':video_home_selected,'hasLinkedExecution':bool(video_evidence['receipts'])},
 'videoAgentNotInvoked':{'decisionEvidence':bool(trace_rows),'roundEvidence':bool(rounds),
                        'schedulerLiveStatus':live_info['captured'],
                        'canDistinguishNotChosenVsLaunchFailure':bool(trace_rows and rounds),
                        'currentRuntimeGateProof':live_info['captured']},
 'originalMainCommentNotSent':{'decisionEvidence':bool(trace_rows),
                        'platformReceiptEvidence':source_counts['outboundReceiptFiles']>0,
                        'videoActionLedger':db_health['video-actions']['status'],
                        'quotaLedger':db_health['public-comment-quota']['status']},
 **({} if exclude_private else {'naturalConversation':{'normalDmTurnState':normal_turns>0,
                        'ownerDmHistory':owner_turns>0,
                        'ownerCommentHistory':source_counts['ownerCommentRecords']>0,
                        'progressivePostSendStagesAvailable':bool(progressive_phases or normal_progressive),
                        'liveFastPollState':live_info['captured'],
                        'messageTextQualityNeedsAuthorizedPrivateReview':True}})}
partial=['invalid-summary-shape-'+label for label in sorted(malformed_summary_shapes)]
if not trace_rows:partial.append('life-decision-traces-missing')
if not rounds and not video_evidence['receipts']:partial.append('video-execution-evidence-missing')
if video_evidence['missingReceipts'] or video_evidence['unmatchedStarts'] or video_evidence['unlinkedResults']:partial.append('life-video-receipt-unconfirmed')
if source_counts['outboundReceiptFiles']==0:partial.append('outbound-receipts-missing')
if not exclude_private and not (owner_turns or normal_turns):partial.append('dm-conversation-state-missing')
if not live_info['captured']:partial.append('live-scheduler-status-not-captured')
if not exclude_private and not (progressive_phases or normal_progressive):partial.append('post-send-stage-evidence-not-yet-recorded')
for name in (('video-actions','public-comment-quota') if exclude_private else ('video-actions','public-comment-quota','relationship-channels','social-relationships')):
    if db_health[name]['status']!='complete':partial.append('db-'+name+'-'+db_health[name]['status'])
if any(row['status']!='ok' for row in manifest):partial.append('one-or-more-sqlite-snapshots-failed')
if full_memory:
    if full_report.get('episodic', {}).get('authority') == 'sqlite-pending-snapshot':
        try:
            # Inspect only the coherent archived SQLite backup, never the live DB.
            archived = out / 'sqlite-snapshots' / EPISODIC_REL
            receipt = next(row for row in manifest if row['path'] == EPISODIC_REL)
            if receipt['status'] != 'ok' or not archived.is_file():
                raise ValueError('snapshot unavailable')
            with closing(sqlite3.connect(archived.resolve().as_uri()+'?mode=ro',uri=True)) as db:
                count, size = db.execute('SELECT count(*),coalesce(sum(length(CAST(body AS BLOB))),0) FROM episodic_rows').fetchone()
                meta = db.execute('SELECT length(CAST(body AS BLOB)) FROM episodic_meta WHERE singleton=1').fetchone()
                if meta is None or count > EPISODIC_MAX_EPISODES or size + meta[0] > EPISODIC_MAX_FILE_BYTES:
                    raise ValueError('snapshot capacity')
                metadata = json.loads(db.execute('SELECT body FROM episodic_meta WHERE singleton=1').fetchone()[0])
                if not isinstance(metadata,dict) or metadata.get('version') != 1 or not isinstance(metadata.get('archiveKeys'),list) or 'episodes' in metadata:
                    raise ValueError('snapshot metadata')
                for index, (identifier, position, body) in enumerate(db.execute('SELECT id,position,body FROM episodic_rows ORDER BY position')):
                    value = json.loads(body)
                    if position != index or not isinstance(value,dict) or value.get('id') != identifier or not isinstance(identifier,str) or not identifier:
                        raise ValueError('snapshot row identity')
                full_report['episodic'] = {'present': True, 'authority': 'sqlite', 'episodes': count,
                    **{key: len(metadata[key]) if isinstance(metadata.get(key),list) else None for key in ('associations','pendingVisualDetails')}}
        except (OSError,sqlite3.DatabaseError,ValueError,TypeError,KeyError,StopIteration):
            full_report['episodic']['authority'] = 'unverified'
            full_report['errors'].append({'path': EPISODIC_REL, 'reason': 'episodic-snapshot-unverified'})
    full_report['sqliteSnapshots'] = manifest
    full_report['complete'] = not full_report['errors'] and all(row['status']=='ok' for row in manifest)
    dump('memory-export-coverage.json', full_report)
    if not full_report['complete']:partial.append('full-memory-export-incomplete')
if portable_summary:partial.append('portable-summary-no-raw-business-or-sqlite')
dump('diagnostic-coverage.json',{
    'scope':'video observation, public comment, business actions and model runtime diagnostics' if exclude_private else 'Life video observation, original main comment, natural DM/chat and progressive continuation',
    'evidenceCounts':source_counts,'criticalDatabases':db_health,
    'perQuestion':readiness,'missingOrUnobservable':partial,
    'fullCausalCoverage':not partial,
    'notes':['This is NOT a guarantee that the software defect can be determined from one snapshot.',
      'When Life declined an action, no platform receipt should exist.',
      'Counts cover retained trace segments. A linked result does not imply verified visual understanding.',
      'Old program versions cannot retroactively supply absent model decision-stage events.',
      'Live scheduler state requires a reachable local DSH management URL at export time; no process/timer inference from disk.',
      *(['Private-message and personal-memory files are excluded by the management export profile.'] if exclude_private else ['Raw ZIP may contain private messages, identifying fields and retained private thought text: do not share publicly.'])]})

result={'completedAt':dt.datetime.now().astimezone().isoformat(),
        'lifePlannerFound':(root/'autonomous-planner.json').is_file(),
        'videoDutyStateFound':(root/'state.json').is_file(),
        'sqliteDatabases':len(manifest),
        'sqliteSnapshotsOk':sum(x['status']=='ok' for x in manifest),
        'missingSqliteSnapshots':[row['path'] for row in manifest if row['status']!='ok'],
        'liveStatusCaptured':live_info['captured'],
        'readme':'Business logs and diagnostics; private messages and personal memory are excluded.' if exclude_private else 'These are bounded diagnostics. The rest of the main archive may still contain sensitive original logs.'}
dump('export-health.json',result)
print(json.dumps({'databaseCount':len(manifest),'snapshotsOk':result['sqliteSnapshotsOk'],
                  'liveStatusCaptured':live_info['captured'],'plannerFound':result['lifePlannerFound']},ensure_ascii=False))
# Preserve all successful backups even if another DB is busy or unreadable.
# Per-database incompleteness is signaled by diagnostic-coverage.json.
sys.exit(0)
'@
  [System.IO.File]::WriteAllText($helper, $pythonBody, ([System.Text.UTF8Encoding]::new($false)))
  # Never assume `Get-Command python.exe` is an actual CPython interpreter.
  # Windows Store aliases and stale py launchers may return Windows exit 9009.
  # Prefer the exact venv already in use by this plugin, then explicit choices.
  $pythonExe = $null
  $pythonPrefix = @()
  $pythonCandidates = New-Object 'System.Collections.Generic.List[object]'
  if ($env:BILI_EXPORT_PYTHON_ARG) {
    $pythonCandidates.Add([pscustomobject]@{Exe=$env:BILI_EXPORT_PYTHON_ARG;Prefix=@()})
  }
  $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path $root '.venv\Scripts\python.exe');Prefix=@()})
  try {
    # This is a selected interpreter path, not a credential to export.
    $rawCfg = Join-Path $root 'config.json'
    if (Test-Path -LiteralPath $rawCfg -PathType Leaf) {
      $resolvedCfg = Get-Content -LiteralPath $rawCfg -Encoding UTF8 -Raw | ConvertFrom-Json
      if ($resolvedCfg.pythonPath -is [string] -and $resolvedCfg.pythonPath.EndsWith('.exe')) {
        $pythonCandidates.Add([pscustomobject]@{Exe=$resolvedCfg.pythonPath;Prefix=@()})
      }
    }
  } catch { }
  if ($env:CONDA_PREFIX) {
    $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path $env:CONDA_PREFIX 'python.exe');Prefix=@()})
  }
  # Include root-level Anaconda installs, e.g. G:\Anaconda3\python.exe.
  foreach ($drive in @(Get-PSDrive -PSProvider FileSystem -ErrorAction SilentlyContinue)) {
    foreach ($folder in @('Anaconda3','anaconda3','Miniconda3','miniconda3')) {
      $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path $drive.Root ($folder+'\python.exe'));Prefix=@()})
    }
  }
  foreach ($folder in @('anaconda3','miniconda3','AppData\Local\Programs\Python\Python313','AppData\Local\Programs\Python\Python312','AppData\Local\Programs\Python\Python311','AppData\Local\Programs\Python\Python310')) {
    $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path $env:USERPROFILE ($folder+'\python.exe'));Prefix=@()})
  }
  # Conda in PowerShell may be a shell function with no python.exe application
  # visible to Get-Command. Follow its real prefix, then search PATH explicitly.
  if ($env:CONDA_EXE) {
    try { $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path (Split-Path (Split-Path $env:CONDA_EXE -Parent) -Parent) 'python.exe');Prefix=@()}) } catch { }
  }
  foreach ($cmd in @(Get-Command python -All -ErrorAction SilentlyContinue)) {
    if ($cmd.CommandType -eq 'Application' -and $cmd.Source) {
      $pythonCandidates.Add([pscustomobject]@{Exe=$cmd.Source;Prefix=@()})
    }
  }
  try {
    foreach ($pathLine in @(& where.exe python 2>$null)) {
      if ($pathLine -and ([string]$pathLine).Trim().EndsWith('python.exe',[StringComparison]::OrdinalIgnoreCase)) {
        $pythonCandidates.Add([pscustomobject]@{Exe=([string]$pathLine).Trim();Prefix=@()})
      }
    }
  } catch { }
  # Explicit PATH lookup avoids shell aliases and Get-Command resolution surprises.
  foreach ($pathPart in @($env:PATH -split ';')) {
    $pathPart = [string]$pathPart
    $pathPart = $pathPart.Trim().Trim('"')
    if (-not $pathPart) { continue }
    try {
      $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path $pathPart 'python.exe');Prefix=@()})
    } catch { }
  }
  # Windows Python Launcher can enumerate installations not on PATH.
  foreach ($pyCmd in @(Get-Command py.exe -All -ErrorAction SilentlyContinue)) {
    if (-not $pyCmd.Source) { continue }
    try {
      foreach ($pyLine in @(& $pyCmd.Source -0p 2>$null)) {
        # py -0p yields lines such as: -V:3.12 * C:\...\python.exe
        $match = [regex]::Match([string]$pyLine, '(?i)([A-Z]:\\[^\r\n]+?python\.exe)\s*$')
        if ($match.Success) {
          $pythonCandidates.Add([pscustomobject]@{Exe=$match.Groups[1].Value;Prefix=@()})
        }
      }
    } catch { }
  }
  foreach ($folder in @('C:\ProgramData\anaconda3','C:\ProgramData\miniconda3',
      (Join-Path $env:LOCALAPPDATA 'anaconda3'), (Join-Path $env:LOCALAPPDATA 'miniconda3'))) {
    $pythonCandidates.Add([pscustomobject]@{Exe=(Join-Path $folder 'python.exe');Prefix=@()})
  }
  foreach ($cmd in @(Get-Command python.exe -All -ErrorAction SilentlyContinue)) {
    if ($cmd.Source) { $pythonCandidates.Add([pscustomobject]@{Exe=$cmd.Source;Prefix=@()}) }
  }
  foreach ($cmd in @(Get-Command py.exe -All -ErrorAction SilentlyContinue)) {
    if ($cmd.Source) { $pythonCandidates.Add([pscustomobject]@{Exe=$cmd.Source;Prefix=@('-3')}) }
  }
  $tried = @{}
  $probeAttempts=0
  $probeMissing=0
  $probeFailed=0
  foreach ($candidate in $pythonCandidates) {
    $exe = [string]$candidate.Exe
    if (-not $exe -or -not (Test-Path -LiteralPath $exe -PathType Leaf)) { $probeMissing++;continue }
    $prefix = @($candidate.Prefix)
    $identity = $exe.ToLowerInvariant()+'|'+($prefix -join ',')
    if ($tried.ContainsKey($identity)) { continue }
    $tried[$identity]=$true
    # Run an executable-level probe, not a PowerShell alias or shell function.
    # ProcessStartInfo avoids PowerShell 5.1 treating stderr output as terminating
    # errors under $ErrorActionPreference='Stop'. Suppress absolute paths in ZIP.
    $probeAttempts++
    try {
      $startInfo = New-Object System.Diagnostics.ProcessStartInfo
      $startInfo.FileName = $exe
      $prefixArg = if ($prefix.Count -gt 0) { ($prefix -join ' ') + ' ' } else { '' }
      $startInfo.Arguments = $prefixArg + '-c "import sys,sqlite3; assert sys.version_info >= (3,8)"'
      $startInfo.UseShellExecute = $false
      $startInfo.CreateNoWindow = $true
      $startInfo.RedirectStandardOutput = $true
      $startInfo.RedirectStandardError = $true
      $proc = New-Object System.Diagnostics.Process
      $proc.StartInfo = $startInfo
      if ($proc.Start()) {
        if (-not $proc.WaitForExit(12000)) {
          try { $proc.Kill() } catch { }
          try { $proc.WaitForExit(1000) | Out-Null } catch { }
          $probeFailed++
        } else {
          $probeText = $proc.StandardOutput.ReadToEnd()
          if ($proc.ExitCode -eq 0) {
            $pythonExe=$exe; $pythonPrefix=$prefix
            $proc.Dispose()
            break
          }
          $probeFailed++
        }
      } else { $probeFailed++ }
      $proc.Dispose()
    } catch { $probeFailed++ }
  }
  if (-not $pythonExe) {
    $warnings.Add('Optional enhanced Python diagnostics unavailable: no usable Python 3.8+ with sqlite3. Primary log ZIP and PowerShell summaries continue; no SQLite snapshots.')
    Write-Warning 'Python diagnostic unavailable: run this BAT with --python "C:\path\to\python.exe" (or ensure the plugin .venv is installed).'
  } else {
    $usedPython = 'verified'
    Write-Host 'Verified Python 3.8+ and sqlite3. Creating read-only Life/video/DM diagnostics and coherent SQLite snapshots...'
    $helperArgs = @($helper, $root, $generated, [string]$env:BILI_EXPORT_STATUS_URL)
    try {
      & $pythonExe @pythonPrefix @helperArgs
      $code = $LASTEXITCODE
      if ($code -eq 0) { $diagCompleted = $true }
      else { $warnings.Add('Optional diagnostic helper failed (exit ' + $code + '). Falling back to PowerShell summaries; no SQLite snapshots.') }
    } catch {
      $warnings.Add('Optional diagnostic helper failed: ' + $_.Exception.GetType().Name)
    }
  }
  $resolvedFile = Join-Path $generated '_diagnostics\resolved-export-root.json'
  $rootVerified = -not (Test-Path -LiteralPath $bootstrapPointer)
  if (Test-Path -LiteralPath $resolvedFile -PathType Leaf) {
    $resolved = Get-Content -LiteralPath $resolvedFile -Encoding UTF8 -Raw | ConvertFrom-Json
    $rootVerified = ($resolved.ok -eq $true)
    if ($rootVerified) { $root = [string]$resolved.root }
  }
  if (-not $rootVerified) { $errors.Add('Effective data root not verified; stale source will not be exported.'); $root = Join-Path $work 'unverified-source-not-read' }
  $expanded = $diagCompleted -and $env:BILI_EXPORT_FULL_MEMORY -eq '1' -and (Test-Path -LiteralPath (Join-Path $generated '_diagnostics\memory-export-coverage.json'))
  if ($env:BILI_EXPORT_MANAGEMENT_PRIVATE -eq '1' -and -not $expanded) { throw 'Private management export requires the filtered Python memory helper. Use a working interpreter and retry.' }
  if ($env:BILI_EXPORT_FULL_MEMORY -eq '1' -and -not $expanded) {
    $warnings.Add('Full memory diagnostics unavailable; see export-launch-health.json and use a working Python interpreter.')
  }
  if (-not $diagCompleted) {
    $partialExpanded = Join-Path $generated '_expanded-state'
    if (Test-Path -LiteralPath $partialExpanded) { Remove-Item -LiteralPath $partialExpanded -Force -Recurse -ErrorAction SilentlyContinue }
    $partialSqlite = Join-Path $generated 'sqlite-snapshots'
    if (Test-Path -LiteralPath $partialSqlite) { Remove-Item -LiteralPath $partialSqlite -Force -Recurse -ErrorAction SilentlyContinue }
    # PowerShell-native diagnostics keep the crucial Life launch and comment
    # evidence available even if no Python runtime can be invoked by this BAT.
    # This fallback does not and cannot snapshot active SQLite databases.
    $fallbackFolder = Join-Path $generated '_diagnostics'
    New-Item -ItemType Directory -Path $fallbackFolder -Force | Out-Null
    function ExportSafeJson([string]$name,[object]$value) {
      $target = Join-Path $fallbackFolder $name
      [IO.File]::WriteAllText($target,($value | ConvertTo-Json -Depth 12),([Text.UTF8Encoding]::new($false)))
    }
    if ($env:BILI_EXPORT_FULL_MEMORY -eq '1' -and $env:BILI_EXPORT_EXCLUDE_PRIVATE -ne '1') { ExportSafeJson 'memory-export-coverage.json' @{requested=$true;complete=$false;errors=@('Full memory helper did not complete; partial staged data discarded.')} ; ExportSafeJson 'instant-thought-text-evidence.json' @{schemaVersion=1;private=$true;sourceState='python-helper-unavailable';availableRows=0;rows=@();note='No thought body collected; raw recovery remains excluded.'} }
    function LoadExportJson([string]$path) {
      try {
        if (!(Test-Path -LiteralPath $path -PathType Leaf) -or (Get-Item -LiteralPath $path).Length -gt 2000000) {return $null}
        return Get-Content -LiteralPath $path -Raw -Encoding UTF8 | ConvertFrom-Json
      } catch {return $null}
    }
    function PickExportProps([object]$obj,[string[]]$names) {
      $result=@{}
      if (!$obj) {return $result}
      foreach($key in $names) {
        $prop=$obj.PSObject.Properties[$key]
        if ($null -ne $prop -and ($prop.Value -is [bool] -or $prop.Value -is [int] -or $prop.Value -is [long])) {
          $result[$key]=$prop.Value
        }
      }
      return $result
    }
    try {
      $plannerState=LoadExportJson (Join-Path $root 'autonomous-planner.json')
      $videoState=LoadExportJson (Join-Path $root 'state.json')
      $rawConfig=LoadExportJson (Join-Path $root 'config.json')
      $whitelist=@('masterEnabled','autonomousPlannerEnabled','autonomousPlannerDailyLimit',
        'videoAgentMinIntervalMinutes','homeRecommendationsEnabled','autoComment',
        'commentPerRound','commentDailyLimit','commentTopCooldownMinutes','commentReplyCooldownMinutes')
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -ne '1') { $whitelist+=@('dmWatch','dmWatchMinutes','dmActivePollEnabled','dmActivePollSeconds','dmActiveWindowSeconds') }
      $safeConfig=PickExportProps $rawConfig $whitelist
      if ($rawConfig -and $rawConfig.lifeAgentMode -in @('active','shadow','off')) {$safeConfig.lifeAgentMode=$rawConfig.lifeAgentMode}
      ExportSafeJson 'life-video-launch-state.json' @{
        diagnosticSource='powershell-fallback'; persistedConfig=$safeConfig;
        planner=(PickExportProps $plannerState @('runs','lifeRuns','socialRuns','willingnessRuns','lastAt','modelRetryAt','modelFailureStreak'));
        videoDutyState=(PickExportProps $videoState @('count','lastRunAt'));
        warning='Persisted state only, not live host-resolved config. SQLite backups not available.'
      }
      $traceCount=0; $videoOffered=0; $videoChosen=0; $commentMenuCount=0; $commentChosen=0
      $episodeResults=@{}; $recent=@()
      $traceRoot=Join-Path $root 'life-decision-traces'
      if (Test-Path -LiteralPath $traceRoot -PathType Container) {
        foreach($f in @(Get-ChildItem -LiteralPath $traceRoot -File -Recurse -Filter '*.json' -ErrorAction SilentlyContinue | Select-Object -Last 100)) {
          $trace=LoadExportJson $f.FullName
          if (!$trace -or !($trace.steps -is [array])) {continue}
          $traceCount++;$oneVideo=$false;$chosen='none';$comments=0
          foreach($step in $trace.steps) {
            if ($step.type -eq 'model-input' -and $step.menuActions -contains 'browse_home') {$oneVideo=$true}
            if ($step.type -eq 'model-choice' -and $step.action -eq 'browse_home') {$videoChosen++}
            if ($step.type -eq 'model-call' -and $step.action -eq 'life-continuation' -and $step.menuActions -contains 'comment_video') {$comments++}
            if ($step.type -eq 'model-choice' -and $step.modelScene -eq 'life-continuation' -and $step.action -eq 'comment_video') {$commentChosen++}
          }
          if ($oneVideo) {$videoOffered++}
          $commentMenuCount+=$comments
          $recent+=@{at=$trace.at;videoOffered=$oneVideo;commentMenuCount=$comments}
        }
      }
      ExportSafeJson 'life-decision-overview.json' @{
        diagnosticSource='powershell-fallback';traceFiles=$traceCount;
        offeredVideoAgent=$videoOffered;videoDelegationChoices=$videoChosen;
        offeredOriginalCommentMenus=$commentMenuCount;selectedOriginalComment=$commentChosen;
        recentTraces=@($recent | Sort-Object at | Select-Object -Last 60)
      }
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -ne '1') {
      $normal=@()
      foreach ($p in @(Get-ChildItem -Path (Join-Path $root 'accounts') -Filter 'dm-autoreply-state.json' -File -Recurse -ErrorAction SilentlyContinue)) {
        $dm=LoadExportJson $p.FullName
        if ($dm -and $dm.p6LastTurn) {
          $normal+=@{lastTurn=(PickExportProps $dm.p6LastTurn @('at','proposed','planned','confirmed'));
            status=([string]$dm.p6LastTurn.status -replace '[^a-z0-9_-]','');
            postSendStage=([string]$dm.p6LastTurn.postSendStage -replace '[^a-z0-9_-]','')}
        }
      }
      $ownerStages=@{}
      foreach ($p in @(Get-ChildItem -Path (Join-Path $root 'accounts') -Filter 'owner-dm-agent.json' -File -Recurse -ErrorAction SilentlyContinue)) {
        $owner=LoadExportJson $p.FullName
        if(!$owner) {continue}
        foreach ($item in @($owner.items)) {
          if(!$item -or !$item.postSendStage) {continue}
          $phase=([string]$item.postSendStage -replace '[^a-z0-9_-]','')
          if($phase -and $phase.Length -le 45) {
            if(!$ownerStages.ContainsKey($phase)) {$ownerStages[$phase]=0}
            $ownerStages[$phase]++
          }
        }
      }
      ExportSafeJson 'dm-expression-overview.json' @{
        diagnosticSource='powershell-fallback';normalLastTurnByAccount=$normal;
        ownerProgressiveStageCounts=$ownerStages;
        warning='New version can persist post-send phase labels. Old turns and in-process 10-second fast-poll counters are not reconstructible from old disk files.'
      }
      }
    } catch {
      $errors.Add('PowerShell fallback diagnostic failed: '+ $_.Exception.GetType().Name)
    }
    ExportSafeJson 'diagnostic-coverage.json' @{
      diagnosticSource='powershell-fallback';fullCausalCoverage=$false;
      perQuestion=@{
        videoAgentNotInvoked=@{decisionEvidence=(Test-Path (Join-Path $fallbackFolder 'life-decision-overview.json'));currentRuntimeGateProof=$false};
        originalMainCommentNotSent=@{decisionEvidence=(Test-Path (Join-Path $fallbackFolder 'life-decision-overview.json'));coherentSqliteProof=$false}
      };missingOrUnobservable=@('sqlite-online-backup-not-done','live-scheduler-not-captured','python-enhanced-timelines-not-available');
      note='Business logs and PowerShell summaries exported. Private messages and personal memory are excluded. NOT enough to guarantee complete root-cause debugging; re-export with a verified Python and live status if available.'
    }
    # An unavailable interpreter must never make a partial ZIP look complete.
    $diagnosticsFolder = Join-Path $generated '_diagnostics'
    New-Item -ItemType Directory -Path $diagnosticsFolder -Force | Out-Null
    $health = @{ diagnosticCompleted=$false; pythonVerified=[bool]$pythonExe;
      pythonProbeAttempts=$probeAttempts; pythonProbeMissingCandidates=$probeMissing; pythonProbeFailedCandidates=$probeFailed;
      fallbackSummariesGenerated=(Test-Path -LiteralPath (Join-Path $fallbackFolder 'life-decision-overview.json'));
      reason='interpreter-unavailable-or-helper-failed';
      snapshotsUsable=$false; note='The primary historical logs are still collected; enhanced evidence is INCOMPLETE.' }
    [IO.File]::WriteAllText((Join-Path $diagnosticsFolder 'export-launch-health.json'),
      ($health | ConvertTo-Json -Depth 3), ([Text.UTF8Encoding]::new($false)))
  }
  try {
    $coverageFile = Join-Path $generated '_diagnostics\diagnostic-coverage.json'
    if (Test-Path -LiteralPath $coverageFile -PathType Leaf) {
      $coverageDoc = Get-Content -LiteralPath $coverageFile -Encoding UTF8 -Raw | ConvertFrom-Json
      $coverageComplete = ($coverageDoc.fullCausalCoverage -eq $true)
      if (-not $coverageComplete) {
        $warnings.Add('Diagnostic coverage is partial. Read _diagnostics/diagnostic-coverage.json for exactly missing evidence.')
      }
    } else { $warnings.Add('Diagnostic coverage manifest missing: causal debugging completeness cannot be verified.') }
    if ($env:BILI_EXPORT_FULL_MEMORY -eq '1' -and -not $expanded) { $coverageComplete = $false }
  } catch { $warnings.Add('Unable to read diagnostic-coverage.json; treat this export as partial.') }
  # Offline recovery evidence lives beside the effective root, not inside it.
  # Export a bounded whitelist; never copy request files, backup payloads or raw paths.
  if ($rootVerified) {
    try {
      $eventFile = $root + '.portable-disaster-events.json'
      if (Test-Path -LiteralPath $eventFile -PathType Leaf) {
        $item = Get-Item -LiteralPath $eventFile -Force
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -eq 0 -and $item.Length -le 131072) {
          $doc = Get-Content -LiteralPath $eventFile -Encoding UTF8 -Raw | ConvertFrom-Json
          if ($doc.version -eq 1 -and $doc.id -match '^[0-9a-f-]{36}$') {
            $events = @($doc.events | Select-Object -Last 40 | ForEach-Object {
              $row = $_
              if ($row.status -in @('waiting','running','completed','failed','cancelled') -and $row.phase -in @('wait-exit','validate','inventory','stage','verify','switch-wait','switch','verify-live','done')) {
                $processes = @($row.conflictProcesses | Select-Object -First 20 | ForEach-Object { @{name=([string]$_.name -replace '[^a-zA-Z0-9 ._-]','').Substring(0,[Math]::Min(80,([string]$_.name -replace '[^a-zA-Z0-9 ._-]','').Length));pid=[int]$_.pid} })
                @{at=([string]$row.at -replace '[^0-9TZ:.+-]','');status=$row.status;phase=$row.phase;workerPid=[int]$row.workerPid;workerRuntime=$(if ($row.workerRuntime -in @('standalone-node','native-node','host-runtime')) {$row.workerRuntime});operation=$(if ($row.operation -in @('retain-original','activate-stage')) {$row.operation});attempt=[int]$row.attempt;errorCode=$(if ($row.errorCode -match '^[A-Z0-9_]{1,32}$') {$row.errorCode});retry=($row.retry -eq $true);conflictProcesses=$processes}
              }
            })
            $diagFolder = Join-Path $generated '_diagnostics'
            New-Item -ItemType Directory -Path $diagFolder -Force | Out-Null
            @{version=1;id=$doc.id;events=$events} | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $diagFolder 'portable-restore-events.json') -Encoding UTF8
          }
        }
      }
    } catch { $warnings.Add('Offline restore event projection unavailable: ' + $_.Exception.GetType().Name) }
  }
  $zip = [System.IO.Compression.ZipFile]::Open($dest, [System.IO.Compression.ZipArchiveMode]::Create)
  try {
    $files = @()
    if (-not $expanded -and $rootVerified) { $files = Get-ChildItem -LiteralPath $root -Recurse -Force -File -ErrorAction SilentlyContinue -ErrorVariable +scanErrors }
    foreach ($file in $files) {
      $rel = $file.FullName.Substring($root.Length + 1)
      if ($file.Name -in @('model-raw-debug.jsonl','model-raw-debug.previous.jsonl')) { continue }
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -eq '1') {
        $parts = @($rel.Replace('\','/').Split('/') | ForEach-Object { $_.ToLowerInvariant() })
        $privateDirs = @('life-opportunities','local-workbench','life-memory','long-term-memory','detail-protection','embedding-memory-index','social-relationships','relationship-channels','social-continuity')
        $privateName = $parts | Where-Object { $_ -match '^(dm-|owner-dm-|unified-life-dm-)' } | Select-Object -First 1
        if (($parts | Where-Object { $privateDirs -contains $_ }).Count -gt 0 -or $privateName -or $parts[-1] -in @('neural-recall-activity.json','owner-todo-followups.json','natural-expression.json','natural-expression-cooldown.json')) { continue }
      }
      if ($file.Name -eq 'failed-storyboard.vision' -or $rel -match '(^|\\)(vision-attempt-diagnostics|instant-thought-recovery)(\\|$)') { continue }
      $isAccount = $rel -match '^accounts\\'
      # Live SQLite files, WAL and SHM are NEVER copied directly. A coherent
      # Python sqlite3 backup is added below under the original archive path.
      if ($file.Name -match '(?i)\.(sqlite3?|db)(-wal|-shm|-journal)?$') { continue }
      if (-not $isAccount -and $rel -match '(^|\\)(\.venv[^\\]*|\.vision-(?:env|retired)-[^\\]*|uv-cache|uv-python|node_modules|\.git|\.hf-cache|embedding-runtime|backup-before-reinstall[^\\]*|projects)(\\|$)') { continue }
      if ($file.Name -eq 'account-login-pending.json' -or $rel -match '(?i)(credential|cookie|token|secret|password|config)' -or $rel -match '(^|\\)disaster-history(\\|$)') { continue }
      $include = $isAccount -or ($env:BILI_EXPORT_EXCLUDE_PRIVATE -ne '1' -and $file.Name -in @('dm-autoreply-state.json','dm-life-inbox.json','dm-detail-queue.json','dm-poll-cursor.json')) -or $file.Name -match '(?i)\.log(\.\d+)?$|\.jsonl$' -or
        $rel -match '^(life-decision-traces|model-invocations|model-usage|mention-diagnostics|meme-diagnostics|read-action-executions|outbound-action-executions|life-agent-events|activity|out|reports)(\\|$)'
      if (-not $include) { continue }
      try {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $rel.Replace('\','/'), [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
        $count++
      } catch { $errors.Add($rel + ': ' + $_.Exception.GetType().Name) }
    }
    foreach ($e in $scanErrors) { $errors.Add('Scan: ' + $e.ToString()) }
    # Add all generated summaries. For valid online SQLite snapshots, restore
    # the ORIGINAL archive name so existing analysis scripts continue to work.
    $extra = Get-ChildItem -LiteralPath $generated -Recurse -Force -File -ErrorAction Stop
    foreach ($file in $extra) {
      $rel = $file.FullName.Substring($generated.Length + 1).Replace('\','/')
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -eq '1' -and $rel -match '(^|/)(dm-[^/]*|owner-dm-[^/]*|unified-life-dm-[^/]*|dm-expression-overview\.json|dm-inbound-outcomes\.json|dm-life-queue-summary\.json|natural-chat-diagnostics\.json|life-continuity-diagnostics\.json|instant-thought-text-evidence\.json)$') { continue }
      if ($rel.StartsWith('sqlite-snapshots/')) { $rel = $rel.Substring('sqlite-snapshots/'.Length) }
      if ($rel.StartsWith('_expanded-state/')) { $rel = $rel.Substring('_expanded-state/'.Length) }
      try {
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $file.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
        $count++
      } catch { $errors.Add('Generated snapshot: ' + $_.Exception.GetType().Name) }
    }
    $entry = $zip.CreateEntry('_export_readme.txt')
    $writer = New-Object System.IO.StreamWriter($entry.Open(), [System.Text.Encoding]::UTF8)
    try {
      $writer.WriteLine('Bili-duty evidence export: original logs, business records and bounded diagnostic summaries in _diagnostics/.')
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -eq '1') { $writer.WriteLine('Management export profile: private messages and personal memory are excluded; business records are retained.') } else { $writer.WriteLine('Full memory diagnostics requested: ' + $env:BILI_EXPORT_FULL_MEMORY + '; captured: ' + $expanded) }
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -ne '1') { $writer.WriteLine('FULL MODE: inspect _diagnostics/memory-export-coverage.json for active roots, file inventory, recall activity, missing or changed files. Memory, details, revocations, reflections and vector index metadata are included when available. Binary vectors and gallery/capture/meme/scene media are omitted by default; --include-binary-evidence opts in. The binaryEvidence and skipped fields list intentional omissions and raw bytes. This is diagnostic evidence, NOT a restorable backup. No model weights, dependency caches or old backup directories. Authentication filenames and recognized config credential keys are excluded; free text and raw logs may still contain secrets.') }
      $writer.WriteLine('Local thought recovery and raw model transcripts are excluded. Bounded model diagnostics are available under _diagnostics/.')
      $writer.WriteLine('Binary evidence requested: ' + $env:BILI_EXPORT_BINARY_EVIDENCE)
      $writer.WriteLine('NEW: life-video-launch-state.json reads root autonomous-planner.json, state.json and whitelisted config fields; live-status-snapshot.json requires a reachable running DSH and does not restart its timer.')
      $writer.WriteLine('DIAG COVERAGE: see _diagnostics/diagnostic-coverage.json; missing data means incomplete investigation, even when archive export succeeded.')
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -eq '1') { $writer.WriteLine('PYTHON DIAGNOSTICS: video and public-comment decision timelines, business action receipts, model usage, coherent business SQLite snapshots and visual-attempt status (not raw answers).') } else { $writer.WriteLine('PYTHON DIAGNOSTICS: video-agent-decision-timeline.json, life-comment-decision-timeline.json, natural-chat-diagnostics.json, polling-and-model-budget.json, and coherent SQLite snapshots.') }
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -ne '1') { $writer.WriteLine('POWER SHELL FALLBACK: life-decision-overview.json and dm-expression-overview.json. The fallback does NOT cover all three debugging chains completely.') }
      $writer.WriteLine('SQLite: when Python works, online sqlite3 backup; otherwise NO SQLite snapshot and PowerShell-only fallback summaries. Check export-launch-health.json.')
      $writer.WriteLine('Actual Life timer.running and schedulerPulse are captured only with an explicit local DSH management URL (--status-url or interactive prompt); without it evidence is PARTIAL.')
      $writer.WriteLine('Post-send progressive bubble stages are available only for newer runs that persist them; older runs cannot be reconstructed.')
      if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -eq '1') { $writer.WriteLine('The management export excludes private-message and personal-memory files. Review business records and original log text before sharing.') } else { $writer.WriteLine('WARNING: THIS ZIP IS NOT SANITIZED. Existing account runtime files, logs and receipts may contain credentials, private messages and secrets. Do not publish.') }
      $writer.WriteLine('Files are captured while the service may be running; separate non-SQLite files can be at different times.')
      $writer.WriteLine('Helper executed: ' + $usedPython + '; diagnostic completed: ' + $diagCompleted)
      $writer.WriteLine('Files included: ' + $count)
      $writer.WriteLine('Export status: ' + $(if ($errors.Count -gt 0) {'FAILED'} elseif ($coverageComplete) {'FULL_EVIDENCE'} else {'PARTIAL_DIAGNOSTICS'}))
      $writer.WriteLine('File read/write or scan failures: ' + $errors.Count)
      foreach ($e in $errors) { $writer.WriteLine('ERROR: ' + $e) }
      $writer.WriteLine('Diagnostic warnings: ' + $warnings.Count)
      foreach ($w in $warnings) { $writer.WriteLine('WARNING: ' + $w) }
    } finally { $writer.Dispose() }
  } finally { $zip.Dispose() }
  Write-Host "Archive: $dest"
  Write-Host ('ZIP size: {0:N2} MiB' -f ((Get-Item -LiteralPath $dest).Length / 1MB))
  Write-Host "Files: $count ; failed: $($errors.Count) ; warnings: $($warnings.Count)"
  if ($coverageComplete) { Write-Host 'Diagnostics: EVIDENCE COVERAGE COMPLETE (review all sources for diagnosis).' }
  elseif ($diagCompleted) { Write-Warning 'Diagnostics: PARTIAL COVERAGE. Python summaries and available online SQLite backups saved; see diagnostic-coverage.json for missing evidence.' }
  else { Write-Warning 'Diagnostics: PARTIAL (PowerShell summaries only; NO coherent SQLite snapshot). The three debugging chains are NOT fully covered.' }
  if (-not $diagCompleted -and $env:BILI_EXPORT_STRICT -eq '1') { Write-Warning 'Strict mode: required diagnostics incomplete.' }
  if ($env:BILI_EXPORT_EXCLUDE_PRIVATE -eq '1') { Write-Host 'Management export profile: private messages and personal memory excluded; business records retained.' } else { Write-Host 'WARNING: Archive is not sanitized and may contain private account information. Check before sharing.' }
  if ($errors.Count -gt 0) { Write-Warning 'File export failed. See _export_readme.txt for errors.'; exit 1 }
  if ($count -eq 0) { Write-Error 'No matching files found.'; exit 1 }
  # Optional diagnostics being unavailable must not make a successfully written
  # primary log archive report an error code. PARTIAL remains explicit in ZIP.
  if ($env:BILI_EXPORT_STRICT -eq '1' -and -not $coverageComplete) {exit 3}
  exit 0
} finally {
  # Windows sqlite3 must close ALL handles before deleting temporary files.
  try { Remove-Item -LiteralPath $work -Recurse -Force -ErrorAction Stop } catch { Write-Warning 'Temporary export folder cleanup failed; remove it after closing Python.' }
}
