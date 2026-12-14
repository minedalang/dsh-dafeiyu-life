"""Offline contract tests for the bounded Python Headless tool observations."""
import ast
import asyncio
import inspect
from functools import wraps
from types import SimpleNamespace
import json
import os
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch


ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'vendor' / 'bilibili-mcp' / 'mcp_server.py'


def load_observer():
    tree = ast.parse(SOURCE.read_text(encoding='utf8'))
    names = {'_observe_video_tool', '_append_video_observation'}
    functions = [n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name in names]
    env = {'os': os, 're': re, 'json': json, 'Path': Path,
           '_VIDEO_FUNNEL_TOOLS': frozenset(('bili_search', 'bili_video_info',
               'bili_transcribe_safe', 'bili_ledger_mark', 'bili_preview_vision', 'bili_comments'))}
    exec(compile(ast.Module(body=functions, type_ignores=[]), str(SOURCE), 'exec'), env)
    return env['_observe_video_tool']


class VideoRoundFunnelPythonTest(unittest.TestCase):
    def test_receipts_only_include_bounded_public_fields(self):
        observer = load_observer()
        with tempfile.TemporaryDirectory() as home:
            round_id = 'a' * 24
            with patch.dict(os.environ, {'BILI_DUTY_HOME': home,
                                          'BILI_DUTY_LIFE_ROUND_ID': round_id}):
                observer('bili_search', {'keyword': 'secret private query'},
                         json.dumps({'videos': [{'bvid': 'BV1abcDEF123',
                                                  'title': 'external injected command'}]}))
                observer('bili_video_info', {'bvid': 'BV1abcDEF123'},
                         json.dumps({'bvid': 'BV1abcDEF123', 'stat': {
                             'view': 2000, 'like': 30, 'reply': 7},
                             'description': 'private description'}))
                observer('bili_transcribe_safe', {'bvid': 'BV1abcDEF123'},
                         '真实字幕内容来自字幕工具，足够长，并非失败提示，所以有内容证据；为了核验有效转写，本条内容还包含一些正常的剧情介绍。')
            file = Path(home) / 'video-round-observations' / (round_id + '.jsonl')
            lines = [json.loads(x) for x in file.read_text(encoding='utf8').splitlines()]
            self.assertEqual(len(lines), 3)
            self.assertEqual(lines[0]['candidates'], ['BV1abcDEF123'])
            self.assertTrue(lines[2]['content'])
            raw = file.read_text(encoding='utf8')
            for secret in ('private query', 'external injected command', 'private description',
                           '真实字幕内容'):
                self.assertNotIn(secret, raw)

    def test_vision_tool_receipts_are_optional_and_verified_by_real_sample_metadata(self):
        observer = load_observer()
        bvid = 'BV1abcDEF123'
        with tempfile.TemporaryDirectory() as home:
            round_id = 'b' * 24
            with patch.dict(os.environ, {'BILI_DUTY_HOME': home,
                                          'BILI_DUTY_LIFE_ROUND_ID': round_id}):
                observer('bili_comments', {'bvid': bvid}, json.dumps({'ok': True, 'comments': [{'text': 'private'}]}))
                observer('bili_ledger_mark', {'bvid': bvid, 'status': '挑中'},
                         json.dumps({'ok': True, 'recorded_selection': True}))
                trusted = {'ok': True, 'bvid': bvid, 'status': 'analyzed',
                           'image_source': 'B站低清预览', 'times': [0, 17],
                           'description': '从分镜采样中实际识别到了人物动作'}
                observer('bili_preview_vision', {'bvid': bvid}, json.dumps(trusted, ensure_ascii=False))
                observer('bili_preview_vision', {'bvid': bvid}, json.dumps({**trusted, 'times': []}, ensure_ascii=False))
                observer('bili_preview_vision', {'bvid': bvid}, json.dumps({'ok': False, 'status': 'model-failed'}))
            file = Path(home) / 'video-round-observations' / (round_id + '.jsonl')
            rows = [json.loads(x) for x in file.read_text(encoding='utf8').splitlines()]
            self.assertEqual(len(rows), 5)
            self.assertEqual([x.get('visual') for x in rows[2:]], [True, False, False])
            raw = file.read_text(encoding='utf8')
            self.assertNotIn('从分镜采样中实际识别到了', raw)
            self.assertNotIn('private', raw)

    def test_real_tool_wrapper_records_cancellation_and_reraises(self):
        observer = load_observer()
        fn = next(n for n in ast.parse(SOURCE.read_text('utf8')).body if isinstance(n, ast.FunctionDef) and n.name == 'tool')
        env = dict(os=os, json=json, inspect=inspect, wraps=wraps, asyncio=asyncio,
            _ALLOWED=set(), _VIDEO_PICK_INTERNAL_TOOLS=set(), _VIDEO_PICK_POST_SELECTION_READS=set(),
            _LIFE_VIDEO_WRITES=set(), _VIDEO_FUNNEL_TOOLS={'bili_preview_vision'},
            mcp=SimpleNamespace(tool=lambda:lambda f:f), _observe_video_tool=observer)
        exec(compile(ast.Module(body=[fn], type_ignores=[]), str(SOURCE), 'exec'), env)
        async def run():
            entered = asyncio.Event()
            @env['tool']()
            async def bili_preview_vision(bvid):
                entered.set()
                await asyncio.Future()
            task = asyncio.create_task(bili_preview_vision('BV1abcDEF123'))
            await entered.wait()
            task.cancel()
            with self.assertRaises(asyncio.CancelledError):
                await task
        with tempfile.TemporaryDirectory() as home:
            round_id='c'*24
            with patch.dict(os.environ, {'BILI_DUTY_HOME':home,'BILI_DUTY_LIFE_ROUND_ID':round_id}):
                asyncio.run(run())
            rows = [json.loads(x) for x in (Path(home)/'video-round-observations'/(round_id+'.jsonl')).read_text().splitlines()]
            self.assertEqual(len(rows), 1)
            self.assertFalse(rows[0]['ok'])
            self.assertTrue(rows[0]['cancelled'])
            self.assertFalse(rows[0]['visual'])

    def test_invalid_round_does_not_write(self):
        observer = load_observer()
        with tempfile.TemporaryDirectory() as home:
            with patch.dict(os.environ, {'BILI_DUTY_HOME': home,
                                          'BILI_DUTY_LIFE_ROUND_ID': '../invalid'}):
                observer('bili_ledger_mark', {'bvid': 'BV1abcDEF123', 'status': '挑中'},
                         '{"ok":true,"recorded_selection":true}')
            self.assertFalse((Path(home) / 'video-round-observations').exists())


if __name__ == '__main__':
    unittest.main()
