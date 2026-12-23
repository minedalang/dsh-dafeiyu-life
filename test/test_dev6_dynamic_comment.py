"""dev.6 dynamic comments: actual Python function tests without network/API credentials."""
import ast
import asyncio
import json
import os
import re
import types
import hashlib, sqlite3, tempfile, uuid
from datetime import datetime
from contextlib import closing
from contextlib import contextmanager
import unittest
from pathlib import Path
from unittest.mock import patch

SERVER = Path(__file__).resolve().parents[1] / 'vendor' / 'bilibili-mcp' / 'mcp_server.py'
FUNC = {'_coordinated_send','_comment_platform_receipt','_checked_dynamic_id', '_dynamic_comment_area', '_get_dynamic_comment_area',
        '_safe_dynamic_reply','_find_dynamic_target','bili_dynamic_comment_context',
        'bili_dynamic_comment_manual','bili_dynamic_reply_inbox'}


def make_env(info=None, rows=None, response=None):
    writes, claims, finished = [], [], []
    did='1264976926524571648'
    base = info if info is not None else {'item':{'id_str':did,'type':'DYNAMIC_TYPE_WORD',
       'basic':{'comment_type':17,'comment_id_str':'1264976926524000000','rid_str':'1264976926524999999'}}}
    results = rows if rows is not None else [{'rpid_str':'1234567890123456789','member':{'mid':'900','uname':'朋友'},
       'content':{'message':'五条悟和宿傩谁强？'}}]

    class Dynamic:
        def __init__(self,dynamic_id,credential=None):
            assert dynamic_id==int(did)
        async def get_info(self):return base
    class Comment:
        def __init__(self,oid,type_,rpid,credential=None): pass
        async def get_sub_comments(self,page_index=1,page_size=20):return {'root':None,'replies':[]}
    async def get_comments(**kwargs):
        assert kwargs['oid']==1264976926524000000
        assert kwargs['type_']=='dynamic'
        return {'replies':results}
    async def send_comment(**kwargs):
        writes.append(kwargs)
        return response if response is not None else {'code':0,'data':{'rpid_str':'2234567890123456789'}}
    def claim(uid,kind,target,body,daily_limit):
        claims.append((uid,kind,target,body,daily_limit))
        return {'ok':True,'body_hash':'hashed','day':'2026-11-01'}
    def finish(*args):finished.append(args)
    def tool():return lambda fn:fn
    @contextmanager
    def mock_outbound(*args,**kwargs):
        class Claim:
            def confirm(self,proof):
                assert proof
        yield Claim()
    env={'Path':Path,'_DUTY_HOME':'/tmp/mock-dynamic', 'outbound_reservation':mock_outbound, '__name__':'__isolated_dynamic_test__','re':re,'os':os,'json':json,'tool':tool,
        'get_cred':lambda:types.SimpleNamespace(dedeuserid='12345'),
        'dynamic':types.SimpleNamespace(Dynamic=Dynamic),
        'comment':types.SimpleNamespace(Comment=Comment, get_comments=get_comments,
                 send_comment=send_comment,OrderType=types.SimpleNamespace(TIME='time'),
                 CommentResourceType=types.SimpleNamespace(DYNAMIC='dynamic',DYNAMIC_DRAW='draw')),
        '_gate_read':lambda name:(lambda fn:fn),
        '_guard':lambda name:'','_reserve_comment_quota':lambda lane:(True,''),'_claim_session_manual_action':claim,'_finish_session_manual_action':finish}
    root=ast.parse(SERVER.read_text(encoding='utf8'))
    nodes=[n for n in root.body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name in FUNC]
    code=compile(ast.fix_missing_locations(ast.Module(body=nodes,type_ignores=[])),str(SERVER),'exec')
    exec(code,env)
    return env,writes,claims,finished

class DynamicTests(unittest.TestCase):
    def test_type_and_oid_are_from_verified_detail(self):
        env,*_=make_env()
        area=env['_dynamic_comment_area']({'item':{'id_str':'1264976926524571648',
            'type':'DYNAMIC_TYPE_WORD','basic':{'comment_type':17,'comment_id_str':'1264976926524000000',
            'rid_str':'1264976926524999999'}}},'1264976926524571648')
        self.assertEqual(area['oid'],'1264976926524000000')
        self.assertEqual(area['resource_type'],'dynamic')
        with self.assertRaises(ValueError):env['_dynamic_comment_area']({'item':{'id_str':'other','basic':{'comment_type':17}}},'1264976926524571648')
        with self.assertRaises(ValueError):env['_dynamic_comment_area']({'item':{'id_str':'1264976926524571648','type':'DYNAMIC_TYPE_AV','basic':{'comment_type':1,'rid_str':'121'}}},'1264976926524571648')
        with self.assertRaises(ValueError):env['_dynamic_comment_area']({'item':{'id_str':'1264976926524571648','type':'DYNAMIC_TYPE_WORD','basic':{'comment_type':11,'comment_id_str':'123'}}},'1264976926524571648')
        with self.assertRaises(ValueError):env['_checked_dynamic_id']('1264976926524571648.0')

    def test_read_then_reply_honors_target_and_confirm(self):
        env,writes,claims,finished=make_env()
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1','BILI_COMMENT_DAILY_LIMIT':'5'}):
            ctx=json.loads(asyncio.run(env['bili_dynamic_comment_context']('1264976926524571648','1234567890123456789')))
            self.assertTrue(ctx['ok']);self.assertEqual(ctx['oid'],'1264976926524000000')
            rejected=json.loads(asyncio.run(env['bili_dynamic_comment_manual']('1264976926524571648','我觉得五条悟更强','1234567890123456789',confirm=False)))
            self.assertFalse(rejected['ok']);self.assertEqual(len(writes),0)
            result=json.loads(asyncio.run(env['bili_dynamic_comment_manual']('1264976926524571648','我觉得五条悟更强','1234567890123456789',confirm=True)))
        self.assertEqual(result['sentRpid'],'2234567890123456789')
        self.assertEqual(result['action'],'dynamic-reply')
        self.assertEqual(writes[0]['oid'],1264976926524000000)
        self.assertEqual(writes[0]['root'],1234567890123456789)
        self.assertIsNone(writes[0]['parent'])
        self.assertEqual(claims[0][1],'comment')
        self.assertEqual(finished[0][5],'ok')

    def test_missing_target_and_uncertain_receipt_never_blind_send(self):
        env,writes,claims,finished=make_env(rows=[])
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            result=json.loads(asyncio.run(env['bili_dynamic_comment_manual']('1264976926524571648','回复','1234567890123456789',confirm=True)))
        self.assertFalse(result['ok']);self.assertEqual(writes,[])
        env,writes,claims,finished=make_env(response={'code':-403})
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            result=json.loads(asyncio.run(env['bili_dynamic_comment_manual']('1264976926524571648','顶层评论',confirm=True)))
        self.assertFalse(result['ok']);self.assertTrue(result['no_retry'])
        self.assertEqual(len(writes),1)
        self.assertEqual(finished[0][5],'uncertain')

    def test_inbox_final_quota_race_releases_only_current_claim(self):
        did='1264976926524571648';rid='1234567890123456789'
        info={'item':{'id_str':did,'type':'DYNAMIC_TYPE_WORD','basic':{'comment_type':17,'comment_id_str':'1264976926524000000'},'modules':{'module_author':{'mid':'12345'}}}}
        env,writes,*_=make_env(info=info)
        with tempfile.TemporaryDirectory() as home, patch.dict(os.environ,{'BILI_DYNAMIC_INBOX_REPLY_ENABLED':'1','BILI_COMMENT_DAILY_LIMIT':'1'}):
            env.update(_DUTY_HOME=Path(home),_ACTION_DB_NAME='video-actions.sqlite3',sqlite3=sqlite3,datetime=datetime,hashlib=hashlib,uuid=uuid,closing=closing,json=json)
            names={'_action_conn','_claim_session_manual_action','_finish_session_manual_action','_release_unposted_comment_claim','_comment_quota_cooldown','_comment_quota_check','_reserve_comment_quota','_comment_quota_preflight'}
            nodes=[n for n in ast.parse(SERVER.read_text('utf8')).body if isinstance(n,ast.FunctionDef) and n.name in names]
            exec(compile(ast.Module(body=nodes,type_ignores=[]),str(SERVER),'exec'),env)
            reserve=env['_reserve_comment_quota']
            def race(lane):
                self.assertTrue(reserve("top")[0]) # another writer wins after preflight
                return reserve(lane)
            env['_reserve_comment_quota']=race
            def send():return json.loads(asyncio.run(env['bili_dynamic_reply_inbox'](did,rid,text='合成回复',expected_uid='900')))
            first=send();self.assertEqual(first.get('reason'),'comment-quota-not-reserved',first);self.assertIs(first['platformAttempted'],False);self.assertEqual(writes,[])
            with closing(env['_action_conn']()) as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM session_manual_actions').fetchone()[0],0)
            env['_reserve_comment_quota']=reserve;os.environ['BILI_COMMENT_DAILY_LIMIT']='2'
            self.assertTrue(send()['ok']);self.assertEqual(len(writes),1)
            os.environ['BILI_COMMENT_DAILY_LIMIT']='3'
            # After the cooldown, the original exact-action duplicate guard still applies.
            with sqlite3.connect(Path(home)/'public-comment-quota.sqlite3') as db:db.execute("UPDATE public_comment_attempt SET attempt_at_ms=attempt_at_ms-300001 WHERE lane='reply'")
            self.assertTrue(send()['already']);self.assertEqual(len(writes),1)

    def test_inbox_cooldown_race_releases_claim_without_platform_call(self):
        did='1264976926524571648';rid='1234567890123456789'
        info={'item':{'id_str':did,'type':'DYNAMIC_TYPE_WORD','basic':{'comment_type':17,'comment_id_str':'1264976926524000000'},'modules':{'module_author':{'mid':'12345'}}}}
        env,writes,*_=make_env(info=info)
        with tempfile.TemporaryDirectory() as home, patch.dict(os.environ,{'BILI_DYNAMIC_INBOX_REPLY_ENABLED':'1','BILI_COMMENT_DAILY_LIMIT':'1000','BILI_COMMENT_REPLY_COOLDOWN_MINUTES':'5'}):
            env.update(_DUTY_HOME=Path(home),_ACTION_DB_NAME='video-actions.sqlite3',sqlite3=sqlite3,datetime=datetime,hashlib=hashlib,uuid=uuid,closing=closing,json=json)
            names={'_action_conn','_claim_session_manual_action','_finish_session_manual_action','_release_unposted_comment_claim','_comment_quota_cooldown','_comment_quota_check','_reserve_comment_quota','_comment_quota_preflight'}
            nodes=[n for n in ast.parse(SERVER.read_text('utf8')).body if isinstance(n,ast.FunctionDef) and n.name in names]
            exec(compile(ast.Module(body=nodes,type_ignores=[]),str(SERVER),'exec'),env)
            reserve=env['_reserve_comment_quota']
            def race(lane):
                self.assertTrue(reserve('reply')[0])
                return reserve(lane)
            env['_reserve_comment_quota']=race
            def send():return json.loads(asyncio.run(env['bili_dynamic_reply_inbox'](did,rid,text='合成回复',expected_uid='900')))
            result=send()
            self.assertEqual(result.get('reason'),'comment-quota-not-reserved',result)
            self.assertIn('冷却中',result['error']);self.assertIs(result['platformAttempted'],False)
            self.assertEqual(writes,[])
            with closing(env['_action_conn']()) as db:self.assertEqual(db.execute('SELECT COUNT(*) FROM session_manual_actions').fetchone()[0],0)
            env['_reserve_comment_quota']=reserve
            with sqlite3.connect(Path(home)/'public-comment-quota.sqlite3') as db:db.execute("UPDATE public_comment_attempt SET attempt_at_ms=attempt_at_ms-300001 WHERE lane='reply'")
            self.assertTrue(send()['ok']);self.assertEqual(len(writes),1)

    def test_nested_dynamic_target_on_later_page_keeps_exact_parent_author(self):
        env,*_=make_env()
        topid='319798167777'; targetid='319847247793'; parentid='323612080800'
        pages=[]
        def comment_row(rpid,uid,parent='',root=topid):
            return {'rpid_str':rpid,'parent':parent,'root':root,
                'member':{'mid':uid},'content':{'message':'实际评论'}}
        head=comment_row(topid,'382440088')
        parent=comment_row(parentid,'3747574597028931',topid)
        target=comment_row(targetid,'382440088',parentid)
        class Thread:
            def __init__(self,oid,type_,rpid,credential=None):
                self.rpid=str(rpid)
            async def get_sub_comments(self,page_index=1,page_size=20):
                pages.append(page_index)
                replies=[comment_row(str(318000000000+page_index*100+i),'771',topid)
                    for i in range(20)]
                if page_index==2:replies[0]=parent
                if page_index==5:replies[10]=target
                return {'root':head,'replies':replies}
        env['comment'].Comment=Thread
        result=asyncio.run(env['_find_dynamic_target'](
            {'oid':'414465057','resource_type':'dynamic'},env['get_cred'](),targetid,topid))
        self.assertEqual(result['target']['rpid'],targetid)
        self.assertEqual(result['replyToUid'],'3747574597028931')
        self.assertEqual(result['replyToRpid'],parentid)
        self.assertEqual(result['root'],topid)
        self.assertEqual(result['rootComment']['rpid'],topid)
        self.assertEqual(result['parentComment']['rpid'],parentid)
        self.assertTrue(any(row['rpid']==targetid for row in result['threadReplies']))
        self.assertLessEqual(len(result['threadReplies']),6)
        self.assertEqual(pages,[1,2,3,4,5])

if __name__=='__main__':unittest.main()
