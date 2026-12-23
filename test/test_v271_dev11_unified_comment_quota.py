"""Offline tests of the actual MCP shared quota functions; no Bilibili access."""
import ast
import json
import os
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
import tempfile
import threading
import unittest
import uuid
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

SOURCE = Path(__file__).resolve().parents[1] / 'vendor' / 'bilibili-mcp' / 'mcp_server.py'
TEXT = SOURCE.read_text(encoding='utf-8')
MODULE = ast.parse(TEXT)


class Clock:
    current = datetime(2026, 1, 12, 12, 0, 0)

    def now(self):
        return self.current

    def advance(self, **kwargs):
        self.current += timedelta(**kwargs)


class SharedCommentQuotaTests(unittest.TestCase):
    def setUp(self):
        self.clock = Clock()
        self.env = patch.dict(os.environ, {'BILI_COMMENT_DAILY_LIMIT': '1000',
            'BILI_COMMENT_TOP_COOLDOWN_MINUTES': '5', 'BILI_COMMENT_REPLY_COOLDOWN_MINUTES': '5'})
        self.env.start()
        self.addCleanup(self.env.stop)
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.home = Path(directory.name)
        self.db = self.home / 'public-comment-quota.sqlite3'

    def quota(self):
        names = ('_comment_quota_cooldown', '_comment_quota_check', '_reserve_comment_quota', '_comment_quota_preflight')
        selected = [node for node in MODULE.body if isinstance(node, ast.FunctionDef) and node.name in names]
        self.assertEqual(len(selected), len(names))
        env = {'os': os, 'json': json, 'sqlite3': sqlite3, 'datetime': self.clock, 'uuid': uuid,
               'closing': closing, '_DUTY_HOME': self.home}
        exec(compile(ast.Module(body=selected, type_ignores=[]), str(SOURCE), 'exec'), env)
        return env['_reserve_comment_quota'], env['_comment_quota_preflight']

    def rows(self):
        with closing(sqlite3.connect(str(self.db))) as db:
            return db.execute('SELECT day,lane,attempt_at_ms FROM public_comment_attempt ORDER BY rowid').fetchall()

    def test_atomic_global_attempt_limit(self):
        os.environ['BILI_COMMENT_DAILY_LIMIT'] = '3'
        reserve, preflight = self.quota()
        self.assertTrue(preflight()[0]); self.assertFalse(self.db.exists())
        self.assertTrue(reserve('top')[0])
        self.assertTrue(reserve('reply')[0])
        self.clock.advance(minutes=5)
        self.assertTrue(reserve('top')[0])
        self.assertIn('硬上限 3', reserve('reply')[1])
        self.assertFalse(preflight('reply')[0])
        self.assertEqual(len(self.rows()), 3)

    def test_lane_independence_exact_boundary_and_restart(self):
        reserve, preflight = self.quota()
        self.assertTrue(reserve('top')[0])
        self.assertTrue(reserve('reply')[0])
        self.assertFalse(preflight('top')[0]); self.assertFalse(reserve('reply')[0])
        self.assertEqual(len(self.rows()), 2)
        self.clock.advance(minutes=4, seconds=59)
        reserve2, preflight2 = self.quota()  # independent MCP module instance
        self.assertIn('等待 1 秒', reserve2('top')[1])
        self.assertFalse(preflight2('reply')[0])
        self.clock.advance(seconds=1)
        self.assertTrue(preflight2('top')[0])
        self.assertTrue(reserve2('top')[0]); self.assertTrue(reserve2('reply')[0])
        self.assertEqual([row[1] for row in self.rows()], ['top','reply','top','reply'])

    def test_real_child_process_restart_uses_same_persisted_lane(self):
        child = """import ast,json,os,sqlite3,sys,uuid
from contextlib import closing
from datetime import datetime
from pathlib import Path
source=Path(sys.argv[1])
_DUTY_HOME=Path(sys.argv[2])
names={'_comment_quota_cooldown','_comment_quota_check','_reserve_comment_quota','_comment_quota_preflight'}
nodes=[x for x in ast.parse(source.read_text(encoding='utf8')).body if isinstance(x,ast.FunctionDef) and x.name in names]
exec(compile(ast.Module(body=nodes,type_ignores=[]),str(source),'exec'))
print(json.dumps(_reserve_comment_quota(sys.argv[3])))
"""
        def run(lane):
            return json.loads(subprocess.check_output([sys.executable,'-c',child,str(SOURCE),str(self.home),lane], timeout=15))
        self.assertTrue(run('top')[0])
        self.assertFalse(run('top')[0])
        self.assertTrue(run('reply')[0])
        self.assertEqual(len(self.rows()),2)

    def test_settings_floor_and_independent_higher_intervals(self):
        os.environ['BILI_COMMENT_TOP_COOLDOWN_MINUTES'] = '1'
        os.environ['BILI_COMMENT_REPLY_COOLDOWN_MINUTES'] = '15'
        reserve, preflight = self.quota()
        self.assertTrue(reserve('top')[0]); self.assertTrue(reserve('reply')[0])
        self.clock.advance(minutes=4)
        self.assertFalse(preflight('top')[0])
        self.clock.advance(minutes=1)
        self.assertTrue(preflight('top')[0]); self.assertFalse(preflight('reply')[0])
        self.clock.advance(minutes=10)
        self.assertTrue(reserve('reply')[0])

    def test_saved_higher_setting_protects_inflight_stale_env(self):
        reserve, preflight = self.quota()
        self.assertTrue(reserve('top')[0]); self.assertTrue(reserve('reply')[0])
        (self.home/'config.json').write_text(json.dumps({'commentTopCooldownMinutes':20}), encoding='utf8')
        self.clock.advance(minutes=5)
        self.assertIn('20 分钟', reserve('top')[1]); self.assertTrue(reserve('reply')[0])
        self.clock.advance(minutes=15)
        self.assertTrue(preflight('top')[0])
        self.assertTrue(reserve('top')[0])

    def test_midnight_clock_rollback_and_daily_disable(self):
        self.clock.current = datetime(2026, 1, 12, 23, 59, 0)
        reserve, preflight = self.quota()
        self.assertTrue(reserve('top')[0])
        self.clock.advance(minutes=2)
        self.assertFalse(reserve('top')[0]); self.assertTrue(reserve('reply')[0])
        self.clock.advance(hours=-1)
        self.assertFalse(preflight('top')[0]); self.assertFalse(preflight('reply')[0])
        self.clock.advance(hours=1, minutes=5)
        os.environ['BILI_COMMENT_DAILY_LIMIT'] = '0'
        self.assertFalse(reserve('top')[0]); self.assertFalse(preflight('reply')[0])
        self.assertEqual(len(self.rows()), 2)

    def test_old_schema_is_read_only_until_reserve_and_preserves_daily_rows(self):
        with sqlite3.connect(str(self.db)) as db:
            db.execute('CREATE TABLE public_comment_attempt(day TEXT NOT NULL, nonce TEXT PRIMARY KEY)')
            db.execute('INSERT INTO public_comment_attempt VALUES (?,?)', (self.clock.now().strftime('%Y-%m-%d'),'legacy'))
        reserve, preflight = self.quota()
        self.assertTrue(preflight('top')[0])
        with sqlite3.connect(str(self.db)) as db:
            self.assertEqual([r[1] for r in db.execute('PRAGMA table_info(public_comment_attempt)')], ['day','nonce'])
        os.environ['BILI_COMMENT_DAILY_LIMIT'] = '2'
        self.assertTrue(reserve('reply')[0]); self.assertFalse(reserve('top')[0])
        self.assertEqual(len(self.rows()), 2)
        self.assertEqual(self.rows()[0][1:], (None,None))

    def test_simultaneous_writers_same_lane_each_only_one(self):
        count=12
        barrier=threading.Barrier(count)
        def run(i):
            reserve,_=self.quota()
            barrier.wait(timeout=8)
            lane='top' if i%2==0 else 'reply'
            return lane,reserve(lane)[0]
        with ThreadPoolExecutor(max_workers=count) as pool:
            results=list(pool.map(run,range(count)))
        self.assertEqual(sorted(lane for lane,ok in results if ok), ['reply','top'])
        self.assertEqual(len(self.rows()), 2)

    def test_unreadable_ledger_and_config_fail_closed(self):
        reserve, preflight = self.quota()
        self.db.write_bytes(b'not sqlite')
        self.assertFalse(reserve('top')[0]); self.assertFalse(preflight('reply')[0])
        self.db.unlink()
        (self.home/'config.json').write_text('{bad', encoding='utf8')
        self.assertFalse(reserve('top')[0]); self.assertFalse(preflight('reply')[0])
        self.assertFalse(self.db.exists())
        self.assertFalse(reserve('unknown')[0])

    def test_all_comment_api_branches_reserve_from_same_ledger(self):
        expected = {
            'bili_dynamic_comment_life': ['"top"'],
            'bili_dynamic_comment_manual': ['"reply" if target else "top"'],
            'bili_dynamic_reply_inbox': ['"reply"'],
            'bili_reply': ['comment_lane']*3,
        }
        for name, args in expected.items():
            nodes = [n for n in MODULE.body if isinstance(n, ast.AsyncFunctionDef) and n.name == name]
            self.assertEqual(len(nodes), 1, name)
            calls = [n for n in ast.walk(nodes[0]) if isinstance(n, ast.Call) and
                     isinstance(n.func, ast.Name) and n.func.id == '_reserve_comment_quota']
            self.assertEqual([ast.get_source_segment(TEXT,c.args[0]) for c in calls], args, name)
        self.assertIn('comment_lane = "top" if rpid == 0 else "reply"', TEXT)
        self.assertIn('"1000"', TEXT)


if __name__ == '__main__':
    unittest.main()
