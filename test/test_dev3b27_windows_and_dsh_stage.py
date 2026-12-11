"""Offline regression; no Windows/DSH/Bilibili processes are started."""
import ast
import importlib.util
import json
import os
import subprocess
import sys
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
LIB=ROOT/'lib'
if str(LIB) not in sys.path: sys.path.insert(0,str(LIB))


def _load(name, path):
    spec=importlib.util.spec_from_file_location(name, ROOT/path)
    module=importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_ffmpeg_offline_decoder_requests_detached_windows_console():
    module=_load('adaptive_video_dev3b27', 'lib/adaptive_video.py')
    class Startup:
        dwFlags=0
        wShowWindow=1
    with patch.object(module.os,'name','nt'), patch.object(module.subprocess,'DETACHED_PROCESS',8,create=True), patch.object(module.subprocess,'STARTUPINFO',Startup,create=True), patch.object(module.subprocess,'STARTF_USESHOWWINDOW',1,create=True):
        flags=module._hidden_windows_child()
    assert flags['creationflags']==8
    assert flags['startupinfo'].dwFlags & 1
    assert flags['startupinfo'].wShowWindow==0
    assert module._hidden_windows_child()['creationflags']==0 if os.name!='nt' else True


def test_vendor_ffmpeg_launcher_requests_detached_but_mcp_stdio_is_not_detached():
    text=(ROOT/'vendor'/'bilibili-mcp'/'mcp_server.py').read_text(encoding='utf8')
    tree=ast.parse(text)
    safe=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='_hidden_windows_child')
    ffmpeg=next(n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name=='_detached_windows_ffmpeg_child')
    assert 'DETACHED_PROCESS' not in ast.unparse(safe)
    assert 'DETACHED_PROCESS' in ast.unparse(ffmpeg)
    assert text.count('**_detached_windows_ffmpeg_child()')==2
    adaptive=(ROOT/'lib'/'adaptive_video.py').read_text(encoding='utf8')
    assert adaptive.count('**_hidden_windows_child()')>=2
    vision=(ROOT/'lib'/'vision_dsh.py').read_text(encoding='utf8')
    assert 'DETACHED_PROCESS' not in vision, 'DSH stdout/stdio parent must keep its own existing policy'


def test_current_vision_fallback_receipt_contains_only_bounded_classification():
    vision=_load('vision_dsh_dev3b27','lib/vision_dsh.py')
    proof={'adaptive_fallback':{
        'reason':'private request secret',
        'attemptedStages':['durl-complete','untrusted-stage'],
        'previousFailure':'api_key=secret',
        'measuredOriginalBytes':1024,
        'stdout':'private request secret',
        'stderr':'api_key=secret'
    }}
    receipt=vision._verified_adaptive_fallback(proof)
    assert receipt=={'actual_source':'videoshot','reason':'fallback_reason_not_reported',
                     'measuredOriginalBytes':1024}
    safe=vision._verified_adaptive_fallback({'adaptive_fallback':{
        'reason':'fallback_failed','attemptedStages':['durl-complete','dash-indexed']}})
    assert safe['attemptedStages']==['durl-complete','dash-indexed']
    assert 'secret' not in json.dumps(receipt)


def test_retired_headless_overlay_is_not_recreated():
    source=(ROOT/'index.js').read_text(encoding='utf8')
    assert 'failOnStartupError: true' not in source
    assert 'headless-overlay.yml' not in source
    assert '旧模型同步已经退役' in source
