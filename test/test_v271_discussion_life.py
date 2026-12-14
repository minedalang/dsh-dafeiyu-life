"""Isolated API-contract tests for the actual Python MCP read path (no B站 network)."""
import ast
import asyncio
import hashlib
import hmac
import json
import re
import unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

SOURCE = (Path(__file__).resolve().parents[1] / 'vendor/bilibili-mcp/mcp_server.py').read_text('utf-8')
NAMES = {'_discussion_account_tag', '_discussion_receipt', '_discussion_prompt_note', '_discussion_note_rejection',
         '_discussion_normalize_reaction',
         '_discussion_store_provisional', '_discussion_report_without_note_receipts',
         'bili_comments', 'bili_comment_thread', 'bili_discussion_note'}
TREE = ast.parse(SOURCE)
NODES = []
for node in TREE.body:
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) and node.name in NAMES:
        node.decorator_list = []
        NODES.append(node)
assert len(NODES) == len(NAMES), 'real MCP functions must exist'
CODE = compile(ast.fix_missing_locations(ast.Module(body=NODES, type_ignores=[])), '<v271-discussion>', 'exec')


class _Video:
    def __init__(self, bvid, credential):
        self.bvid = bvid

    async def get_info(self):
        return {'aid': 42}


class _Comment:
    def __init__(self, oid, type_, rpid, credential):
        self.rpid = rpid

    async def get_sub_comments(self, page_index, page_size):
        return {'root': {'rpid': self.rpid, 'member': {'uname': 'root author', 'mid': 999},
                         'content': {'message': 'private-looking third-party text'}},
                'replies': [{'rpid': 400 + self.rpid, 'member': {'uname': 'user', 'mid': 888},
                             'content': {'message': 'reply secret abc'}}]}


class DiscussionTests(unittest.TestCase):
    def setUp(self):
        self.calls = []
        self.records = []
        self.break_read = False
        self.empty = False
        self.account = '111'

        async def get_comments(**kwargs):
            self.calls.append(kwargs)
            if self.break_read:
                raise RuntimeError('B站 -412')
            if self.empty:
                return {'replies': []}
            return {'replies': [{'rpid': i + 1, 'member': {'uname': 'a', 'mid': 999},
                                'content': {'message': 'READ-THIRD-PARTY-SECRET'}, 'rcount': 2}
                                for i in range(10)]}

        scope = {
            'json': json, 're': re, 'hashlib': hashlib, 'hmac': hmac, 'datetime': datetime, 'asyncio': asyncio,
            '_DISCUSSION_VIDEO_ROUND': True, '_DISCUSSION_LIST_CACHE': {},
            '_DISCUSSION_ROOTS': {}, '_DISCUSSION_THREADS': {}, '_DISCUSSION_NOTED': set(),
            '_DISCUSSION_REPORT_UNNOTED': set(),
            '_ALLOWED': {'bili_discussion_note'},
            'load_credential': lambda: SimpleNamespace(dedeuserid=self.account, sessdata='FAKE_TEST_SECRET'),
            'get_cred': lambda: 'fake', '_guard': lambda name: '',
            '_append_home': lambda filename, text: self.records.append((filename, text)),
            '_remember_video_context': lambda *args: None,
            'video': SimpleNamespace(Video=_Video),
            'comment': SimpleNamespace(get_comments=get_comments, Comment=_Comment,
                                       CommentResourceType=SimpleNamespace(VIDEO=1),
                                       OrderType=SimpleNamespace(LIKE=1)),
        }
        scope['_guard'] = lambda name: '' if name in scope['_ALLOWED'] else json.dumps({'ok': False, 'blocked': True})
        exec(CODE, scope)
        self.s = scope
        self.bv = 'BV1234567890'

    def go(self, coro):
        return json.loads(asyncio.run(coro))

    def test_success_is_independent_read_and_thread_uses_actual_root(self):
        first = self.go(self.s['bili_comments'](self.bv, num=10))
        self.assertTrue(first['read_evidence']['verified'])
        self.assertEqual(first['count'], 10)
        self.assertIn('bili_discussion_note', first['optional_reflection'])
        self.assertIn('不要为记录而编造', first['optional_reflection'])
        self.assertEqual(len(self.calls), 1)
        again = self.go(self.s['bili_comments'](self.bv, num=10))
        self.assertEqual(again, first)
        self.assertEqual(len(self.calls), 1, 'same BV must not fetch again')
        self.assertEqual(self.go(self.s['bili_comment_thread'](self.bv, 50))['status'], 'unverified_root')
        self.assertEqual(self.go(self.s['bili_comment_thread']('BV0000000000', 1))['status'], 'unverified_root')
        thread = self.go(self.s['bili_comment_thread'](self.bv, 1, num=10))
        self.assertEqual(thread['read_evidence']['type'], 'comment_thread_read')
        self.assertEqual(thread['root'], '1')
        self.assertEqual(self.go(self.s['bili_comment_thread'](self.bv, 1)), thread)
        self.assertEqual(len(self.s['_DISCUSSION_THREADS']), 1)
        self.go(self.s['bili_comment_thread'](self.bv, 2))
        third = self.go(self.s['bili_comment_thread'](self.bv, 3))
        self.assertEqual(third['read_evidence']['type'], 'comment_thread_read')
        self.assertEqual(len(self.s['_DISCUSSION_THREADS']), 3)
        note = self.go(self.s['bili_discussion_note'](self.bv, 'curious', '这里为什么有不同意见？'))
        self.assertTrue(note['ok'])
        self.assertTrue(note['not_external_fact'])
        self.assertTrue(note['not_publicly_sent'])
        self.assertEqual(self.go(self.s['bili_discussion_note'](self.bv, 'amused'))['ok'], False)
        text = ''.join(r[1] for r in self.records)
        self.assertNotIn('READ-THIRD-PARTY-SECRET', text)
        self.assertNotIn('reply secret', text)
        # A raw substring check against the complete JSONL can match an ISO
        # timestamp's fractional seconds (e.g. ...611165), which is not a UID.
        # Verify instead that the real UID is not present in evidence fields,
        # and that account identity is represented only by a 16-hex pseudonym.
        records = [json.loads(payload) for _, payload in self.records]
        for receipt in records:
            if 'account' in receipt:
                self.assertRegex(receipt['account'], r'^[a-f0-9]{16}$')
                self.assertNotEqual(receipt['account'], self.account)
            for key in ('uid', 'mid', 'user_uid', 'sender_uid', 'author_uid'):
                self.assertNotIn(key, receipt)
        evidence_only = json.dumps([{k: v for k, v in r.items() if k not in ('at', 'account')}
                                    for r in records], ensure_ascii=False)
        self.assertNotIn(self.account, evidence_only)
        self.assertNotIn('FAKE_TEST_SECRET', text)
        self.assertIn('comment_thread_read', text)
        self.assertIn('provisional_fish_reaction', text)

    def test_api_failure_not_empty_and_cannot_record_thought(self):
        self.break_read = True
        result = self.go(self.s['bili_comments'](self.bv, 10))
        self.assertIn('-412', result['error'])
        self.assertEqual(result['count'], 0)
        self.assertFalse(result['read_evidence']['verified'])
        self.assertFalse(self.go(self.s['bili_discussion_note'](self.bv, 'curious'))['ok'])
        self.assertIn('missing_read', ''.join(x[1] for x in self.records))
        self.assertIn('partial_failure', ''.join(x[1] for x in self.records))
        self.assertEqual(self.go(self.s['bili_comment_thread'](self.bv, 1))['status'], 'unverified_root')

    def test_empty_success_is_not_api_failure(self):
        self.empty = True
        result = self.go(self.s['bili_comments'](self.bv, 10))
        self.assertEqual(result['count'], 0)
        self.assertNotIn('optional_reflection', result)
        self.assertNotIn('error', result)
        self.assertTrue(result['read_evidence']['verified'])
        self.assertTrue(self.go(self.s['bili_discussion_note'](self.bv, 'none'))['ok'])

    def test_removed_hidden_read_caps_keep_sensitive_note_rejected(self):
        for i in range(6):
            bv = f'BV{i:010d}'
            self.assertEqual(self.go(self.s['bili_comments'](bv, 10))['count'], 10)
        self.assertEqual(self.go(self.s['bili_comments']('BVaaaaaaaaaa', 10))['count'], 10)
        self.assertEqual(len(self.calls), 7)
        self.assertFalse(self.go(self.s['bili_discussion_note']('BV0000000000','curious','https://bad.example/'))['ok'])
        self.assertFalse(self.go(self.s['bili_discussion_note']('BV0000000000','curious','用户 123456789'))['ok'])
        self.assertFalse(self.go(self.s['bili_discussion_note']('BV0000000000','true', ''))['ok'])

    def test_exact_chinese_reaction_is_normalized_without_losing_subjective_question(self):
        self.go(self.s['bili_comments'](self.bv, 10))
        note = self.go(self.s['bili_discussion_note'](self.bv, ' 好奇 ', '为什么大家理解不同？'))
        self.assertTrue(note['ok'])
        self.assertEqual(note['reaction'], 'curious')
        events = [json.loads(raw) for _, raw in self.records if 'provisional_fish_reaction' in raw]
        self.assertEqual(len(events), 1)
        self.assertEqual(events[0]['reaction'], 'curious')
        self.assertEqual(events[0]['question'], '为什么大家理解不同？')
        self.assertNotIn(' 好奇 ', ''.join(raw for _, raw in self.records))

    def test_note_alias_normalizes_to_existing_canonical_value(self):
        self.go(self.s['bili_comments'](self.bv, 10))
        result = self.go(self.s['bili_discussion_note'](self.bv, '  SCEPTICAL  ', '这个来源真的可靠吗？'))
        self.assertTrue(result['ok'])
        events = [json.loads(raw) for _, raw in self.records if 'provisional_fish_reaction' in raw]
        self.assertEqual(events[0]['reaction'], 'skeptical')

    def test_unknown_category_is_rejected_without_guessing_or_echoing_input(self):
        self.go(self.s['bili_comments'](self.bv, 10))
        raw_category = '特别感动但很难归类'
        note = self.go(self.s['bili_discussion_note'](self.bv, raw_category, '我自己想继续了解吗？'))
        self.assertFalse(note['ok'])
        self.assertIn('curious', note['error'])
        self.assertNotIn(raw_category, note['error'])
        stored = '\n'.join(raw for _, raw in self.records)
        self.assertIn('invalid_reaction', stored)
        self.assertNotIn(raw_category, stored)
        self.assertNotIn('我自己想继续了解吗', stored)

    def test_failed_note_diagnostics_only_expose_reason_not_private_arguments(self):
        self.go(self.s['bili_comments'](self.bv, 10))
        private = 'https://dont-store.example/?user=11223344'
        result = self.go(self.s['bili_discussion_note'](self.bv, 'curious', private))
        self.assertFalse(result['ok'])
        result2 = self.go(self.s['bili_discussion_note'](self.bv, 'wrong', 'some feeling'))
        self.assertFalse(result2['ok'])
        serialized = ''.join(row[1] for row in self.records)
        self.assertIn('provisional_note_rejected', serialized)
        self.assertIn('invalid_question', serialized)
        self.assertIn('invalid_reaction', serialized)
        self.assertNotIn(private, serialized)
        self.assertNotIn('some feeling', serialized)

    def test_optional_real_note_is_independent_and_not_repeated(self):
        self.go(self.s['bili_comments'](self.bv, 10))
        self.assertFalse(any('provisional_fish_reaction' in x[1] for x in self.records))
        result = self.go(self.s['bili_discussion_note'](self.bv, 'curious', '不同意见为什么这么多？'))
        self.assertTrue(result['ok'])
        self.assertEqual(sum('provisional_fish_reaction' in x[1] for x in self.records), 1)
        self.assertFalse(any(x[0].startswith('out/') for x in self.records))
        self.assertNotIn('bili_report_append', {getattr(n, 'name', None) for n in TREE.body})
        again = self.go(self.s['bili_discussion_note'](self.bv, 'curious'))
        self.assertFalse(again['ok'], 'same BV should not double write')

    def test_optional_note_requires_verified_read_and_original_guard(self):
        out = self.go(self.s['bili_discussion_note'](self.bv, 'curious', '无阅读不能记录'))
        self.assertFalse(out['ok'])
        self.assertFalse(any('provisional_fish_reaction' in x[1] for x in self.records))
        self.go(self.s['bili_comments'](self.bv, 10))
        self.s['_ALLOWED'] = {'bili_comments'}
        gated = self.go(self.s['bili_discussion_note'](self.bv, 'curious'))
        self.assertTrue(gated['blocked'])
        self.assertEqual(sum('provisional_fish_reaction' in x[1] for x in self.records), 0)

    def test_legacy_missing_note_diagnostic_is_nonsubjective_and_once(self):
        # Historical helper, not an active report hook.
        self.go(self.s['bili_comments'](self.bv, 10))
        self.s['_discussion_report_without_note_receipts']()
        self.s['_discussion_report_without_note_receipts']()
        rows = [json.loads(r[1]) for r in self.records if 'provisional_note_not_provided' in r[1]]
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]['bvid'], self.bv)
        self.assertEqual(rows[0]['status'], 'not_provided')
        self.assertNotIn('question', rows[0])
        self.assertFalse(any('provisional_fish_reaction' in r[1] for r in self.records))

    def test_independent_note_rejects_private_payload_invalid_reaction_and_unread_bv(self):
        self.go(self.s['bili_comments'](self.bv, 10))
        bad = 'https://dont-store.example/?uid=9999999999'
        for bv, reaction, question in [(self.bv, 'curious', bad), (self.bv, 'invalid', 'test'),
                                        ('BV9999999999', 'curious', 'third')]:
            self.assertFalse(self.go(self.s['bili_discussion_note'](bv, reaction, question))['ok'])
        self.assertNotIn(bad, '\n'.join(x[1] for x in self.records))
        self.assertFalse(any('provisional_fish_reaction' in x[1] for x in self.records))

    def test_unselected_optional_note_does_not_generate_fake_event(self):
        out = self.go(self.s['bili_comments'](self.bv, 10))
        self.assertIn('optional_reflection', out)
        self.assertEqual(len(self.records), 1)
        self.assertNotIn('provisional_fish_reaction', self.records[0][1])

    def test_other_channels_keep_original_thread_behavior(self):
        self.s['_DISCUSSION_VIDEO_ROUND'] = False
        result = self.go(self.s['bili_comment_thread'](self.bv, 987))
        self.assertEqual(result['root'], '987')
        self.assertNotIn('read_evidence', result)
        self.assertEqual(self.records, [])


if __name__ == '__main__':
    unittest.main()
