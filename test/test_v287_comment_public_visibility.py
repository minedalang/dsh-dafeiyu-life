"""No network: exercise the actual gated function's inner public observer."""
import ast
import asyncio
import json
import re
import unittest
from pathlib import Path
from types import SimpleNamespace

ROOT = Path(__file__).resolve().parents[1]
BV = 'BV1payKzDEd6'
RPID = 327806590704
RID = 323365764353
UID = 123456789

def load_reader(pages, calls):
    tree = ast.parse((ROOT/'vendor/bilibili-mcp/mcp_server.py').read_text(encoding='utf-8'))
    fn = next(n for n in tree.body if isinstance(n, ast.AsyncFunctionDef) and n.name=='bili_comment_thread')
    fn.decorator_list = []
    class NoLogin: pass
    class Video:
        def __init__(self, bvid, credential):
            assert bvid == BV and isinstance(credential, NoLogin)
        async def get_info(self): return {'aid': 123}
    class Comment:
        def __init__(self, oid, type_, rpid, credential):
            assert oid==123 and rpid==RID and isinstance(credential, NoLogin)
        async def get_sub_comments(self, page_index, page_size):
            calls.append((page_index,page_size))
            return pages[page_index-1]
    g = {'re':re,'json':json,'asyncio':asyncio,'Credential':NoLogin,'_DISCUSSION_VIDEO_ROUND':False,
         'video':SimpleNamespace(Video=Video),
         'comment':SimpleNamespace(Comment=Comment, CommentResourceType=SimpleNamespace(VIDEO=1)),
         'get_cred':lambda: (_ for _ in ()).throw(AssertionError('sender credential must not be read'))}
    exec(compile(ast.Module(body=[fn],type_ignores=[]),'visibility-fixture','exec'),g)
    return g['bili_comment_thread']

class PublicVisibility(unittest.TestCase):
    def verify(self, pages):
        calls=[]
        reader=load_reader(pages,calls)
        return json.loads(asyncio.run(reader(BV,RID,20,RPID,True))),calls
    def test_exact_reply_no_body_and_no_sender_credential(self):
        row={'rpid_str':str(RPID),'member':{'mid':UID},'content':{'message':'body must stay out'}}
        result,calls=self.verify([{'replies':[row]}])
        self.assertEqual(calls,[(1,20)])
        self.assertEqual(result['observed'],{'rpid':str(RPID),'mid':str(UID),'invisible':False})
        self.assertTrue(result['found'])
        self.assertNotIn('body must stay out',json.dumps(result))
    def test_invisible_and_missing_distinct(self):
        result,_=self.verify([{'replies':[{'rpid':RPID,'member':{'mid':UID},'invisible':1}]}])
        self.assertTrue(result['observed']['invisible'])
        result,_=self.verify([{'replies':[]}])
        self.assertFalse(result['found'])
        self.assertEqual(result['coverage'],'complete')
    def test_malformed_response_is_not_a_negative_readback(self):
        result,_=self.verify([{}])
        self.assertIn('error',result)
        self.assertNotIn('found',result)
if __name__=='__main__':unittest.main()
