"""Offline exact public reply ACK projection, no platform requests."""
import ast
import json
from pathlib import Path
import unittest

SRC = Path(__file__).resolve().parents[1] / 'vendor/bilibili-mcp/mcp_server.py'
tree = ast.parse(SRC.read_text(encoding='utf8'))
reply = next(x for x in tree.body if isinstance(x, ast.AsyncFunctionDef) and x.name == 'bili_reply')
result = next(x for x in reply.body if isinstance(x, ast.FunctionDef) and x.name == '_result')
code = compile(ast.Module(body=[result],type_ignores=[]),str(SRC),'exec')

class ActualPublicReceipt(unittest.TestCase):
    def adapter(self, binding):
        ctx = dict(receipt_bvid=binding,text='实际发送的文字',meme_image_name='',meme_image_reason='',
                   no_meme_image_reason='',root=0,sync_dynamic_ai_decision=False,sync_to_dynamic=False,
                   sync_dynamic_reason='',verified_recipient=None,
                   _record_meme_event=lambda *a:None,
                   _comment_result=lambda payload,*a,**kw:json.dumps(payload))
        exec(code,ctx)
        return ctx
    def test_exact_large_identifier_and_actual_processed_words(self):
        scope=self.adapter('BV1abc234567')
        scope['text']='经过实际发送处理的文字'
        row=json.loads(scope['_result']({'success':True,'rpid':12345678901234567890},'BV1abc234567',0))
        self.assertEqual(row['rpid_str'],'12345678901234567890')
        self.assertEqual(row['receipt_bvid'],'BV1abc234567')
        self.assertEqual(row['receipt_text'],scope['text'])
    def test_no_attribution_without_binding_or_success(self):
        for binding,ok in [('',True),('BV1abc234567',False)]:
            scope=self.adapter(binding);row=json.loads(scope['_result']({'success':ok,'rpid':123},'BV1abc234567',0))
            self.assertNotIn('receipt_bvid',row)
            self.assertNotIn('receipt_text',row)
