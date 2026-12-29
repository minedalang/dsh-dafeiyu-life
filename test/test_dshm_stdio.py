"""Exercise the private stdio protocol using the actual registration adapter."""
import ast
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
SERVER = ROOT / 'vendor' / 'bilibili-mcp' / 'mcp_server.py'
TREE = ast.parse(SERVER.read_text('utf8'))
ADAPTER = next(n for n in TREE.body if isinstance(n, ast.If) and 'BILI_DSHM_INTERNAL_STDIO' in ast.unparse(n.test))
SOURCE = """import asyncio, inspect, json, os, re, sys
os.environ['BILI_DSHM_INTERNAL_STDIO']='1'
""" + ast.unparse(ADAPTER) + """
server = _InternalStdio('fixture')
@server.tool()
async def fixture(uid: int, confirm: bool=False, tags: list[str] | None=None):
    return CallToolResult(content=[TextContent(type='text',text=json.dumps([uid,confirm,tags])),
                                   ImageContent(type='image',mimeType='image/png',data='YWJj')])
server.run(transport='stdio')
"""


def rpc(key, method, params=None):
    msg = dict(jsonrpc='2.0', method=method, params=params or {})
    if key is not None:
        msg['id'] = key
    return json.dumps(msg) + '\n'


def call(key, name='fixture', **args):
    return rpc(key, 'tools/call', dict(name=name, arguments=args))


class StdioTest(unittest.TestCase):
    def test_handshake_concurrent_results_types_and_error_redaction(self):
        identifier = '999999999999999991'
        data = (call(1, uid=42) + rpc(2, 'initialize') + rpc(3, 'tools/list') +
                rpc(None, 'notifications/initialized') + rpc(4, 'tools/list') +
                call(5, uid=identifier, tags=['海']) + call(6, uid=1, confirm=True) +
                call(7, uid=True) + call(8, uid=2, confirm='false') +
                call(9, 'not_registered', private='PRIVATE_FIXTURE') +
                call(10, uid=4, tags=[None]) + call(11, uid=7, extra='PRIVATE_FIXTURE') +
                call(None, uid=3) + call(12, uid=5))
        with tempfile.TemporaryDirectory() as cwd:
            out = subprocess.run([sys.executable, '-I', '-c', SOURCE], input=data, text=True,
                                 cwd=cwd, check=True, capture_output=True, timeout=12)
        self.assertNotIn('PRIVATE_FIXTURE', out.stdout)
        rows = {r['id']: r for r in map(json.loads, out.stdout.splitlines())}
        self.assertEqual(set(rows), set(range(1, 13)))
        self.assertEqual(rows[4]['result']['tools'], [{'name': 'fixture'}])
        for key in [1, 3, 7, 8, 9, 10, 11]:
            self.assertIn('error', rows[key])
        for key, expected in [(5, [int(identifier), False, ['海']]), (6, [1, True, None]), (12, [5, False, None])]:
            blocks = rows[key]['result']['content']
            self.assertEqual(json.loads(blocks[0]['text']), expected)
            self.assertEqual(blocks[1], dict(type='image', mimeType='image/png', data='YWJj'))

    def test_study_selectors_round_trip_without_permission_or_number_coercion(self):
        script = SOURCE.replace("server.run(transport='stdio')", """
@server.tool()
async def preview(part: int | None=None, expected_cid: str | None=None):
    return [part, expected_cid]
server.run(transport='stdio')
""")
        cid = '9007199254740993'
        messages = (rpc(1, 'initialize') + rpc(None, 'notifications/initialized') +
                    call(2, 'preview', part=2, expected_cid=cid) + call(3, 'preview', part=None) +
                    call(4, 'preview', part=True) + call(5, 'preview', part='2') +
                    call(6, 'preview', expected_cid=456) + call(7, 'preview'))
        run = subprocess.run([sys.executable, '-I', '-c', script], input=messages, text=True,
                             check=True, capture_output=True, timeout=12)
        rows = {r['id']: r for r in map(json.loads, run.stdout.splitlines())}
        for i, expected in [(2, [2, cid]), (3, [None, None]), (7, [None, None])]:
            self.assertEqual(json.loads(rows[i]['result']['content'][0]['text']), expected)
        for i in [4, 5, 6]:
            self.assertIn('error', rows[i])

    def test_current_tools_have_supported_signatures(self):
        # New parameter types need an explicit transport contract.
        allowed = {'str', 'int', 'float', 'bool', 'int | None', 'str | None', 'list[str] | None', 'list[dict] | None'}
        for fn in TREE.body:
            if isinstance(fn, ast.AsyncFunctionDef) and any(ast.unparse(d) == 'tool()' for d in fn.decorator_list):
                for arg in fn.args.args + fn.args.kwonlyargs:
                    self.assertIn(ast.unparse(arg.annotation), allowed, fn.name)
