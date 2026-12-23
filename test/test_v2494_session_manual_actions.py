"""No-network tests for the v2.4.94 main-Session manual-action ledger and guards."""
import ast, hashlib, json, os, re, sqlite3, tempfile, unittest
from datetime import datetime
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
SOURCE=(ROOT/'vendor/bilibili-mcp/mcp_server.py').read_text('utf8')
TREE=ast.parse(SOURCE)
NAMES={'_action_conn','_claim_session_manual_action','_finish_session_manual_action','_release_unposted_comment_claim','_is_unposted_comment_quota_result','bili_session_watch_mark','bili_video_collect_manual','_claim_video_action','_finish_video_action','_folder_title','bili_follow_creator_manual'}
BODY=[]
for node in TREE.body:
    if isinstance(node,(ast.FunctionDef,ast.AsyncFunctionDef)) and node.name in NAMES:
        node.decorator_list=[]; BODY.append(node)
COMPILED=compile(ast.fix_missing_locations(ast.Module(body=BODY,type_ignores=[])),'<manual-actions>','exec')

class ManualActionLedgerTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.scope={'sqlite3':sqlite3,'datetime':datetime,'Path':Path,'hashlib':hashlib,'json':json,'os':os,
                    '_DUTY_HOME':Path(self.tmp.name).resolve(),'_ACTION_DB_NAME':'video-actions.sqlite3',
                    're':re,'_current_account_uid':lambda:'123','_guard':lambda name:'','_valid_bv':lambda value:value if re.fullmatch(r'BV[0-9A-Za-z]{10}',str(value or '')) else (_ for _ in ()).throw(ValueError('BV号格式错误')),
                    '_safe_line':lambda value,limit=150:str(value or '').replace('\n',' ')[:limit],
                    'get_cred':lambda:object()}
        exec(COMPILED,self.scope)
    def claim(self,kind='dm',target='456',body='hello',limit=5):
        return self.scope['_claim_session_manual_action']('123',kind,target,body,limit)
    def test_duplicate_same_day_is_blocked(self):
        first=self.claim();self.assertTrue(first['ok'])
        second=self.claim();self.assertFalse(second['ok']);self.assertTrue(second['already'])
    def test_quota_race_releases_current_pending_comment_only(self):
        release=self.scope['_release_unposted_comment_claim'];finish=self.scope['_finish_session_manual_action']
        row=self.claim('comment','target','body',1);self.assertTrue(row['ok'])
        self.assertFalse(release('456','comment','target',row))
        self.assertFalse(release('123','dm','target',row))
        self.assertFalse(release('123','comment','other',row))
        self.assertTrue(release('123','comment','target',row))
        fresh=self.claim('comment','target','body',1);self.assertTrue(fresh['ok'])
        self.assertFalse(release('123','comment','target',row))
        finish('123','comment','target',fresh['body_hash'],fresh['day'],'uncertain')
        self.assertFalse(release('123','comment','target',fresh))
        self.assertTrue(self.claim('comment','target','body',1)['already'])
    def test_only_typed_quota_denial_counts(self):
        check=self.scope['_is_unposted_comment_quota_result']
        row={'success':False,'notAttempted':True,'platformAttempted':False,'reason':'comment-quota-not-reserved'}
        self.assertTrue(check(row))
        for extra in ({'ok':True},{'attempted':True},{'rpid':'123'},{'data':{'rpid':'123'}},{'no_retry':True}):
            self.assertFalse(check({**row,**extra}))

    def test_daily_limit_is_atomic_and_separated_by_action(self):
        self.assertTrue(self.claim(body='one',limit=1)['ok'])
        self.assertTrue(self.claim(kind='comment',target='BV1pXHK6mE6z:0:0',body='one',limit=1)['ok'])
        blocked=self.claim(body='two',limit=1)
        self.assertFalse(blocked['ok']);self.assertTrue(blocked['limit'])
    def test_finish_persists_result_without_storing_message_body(self):
        row=self.claim(body='private text');self.assertTrue(row['ok'])
        self.scope['_finish_session_manual_action']('123','dm','456',row['body_hash'],row['day'],'uncertain','timeout no retry')
        con=sqlite3.connect(str(Path(self.tmp.name)/'video-actions.sqlite3'))
        try:
            record=con.execute('SELECT status,body_hash,detail FROM session_manual_actions').fetchone()
        finally:con.close()
        self.assertEqual(record[0],'uncertain');self.assertEqual(record[1],hashlib.sha256(b'private text').hexdigest())
        self.assertNotIn('private text',str(record))
    def test_manual_watch_record_is_idempotent_and_only_stores_public_metadata(self):
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            fn=self.scope['bili_session_watch_mark']
            first=json.loads(__import__('asyncio').run(fn('BV1pXHK6mE6z','公开视频','UP主甲')))
            second=json.loads(__import__('asyncio').run(fn('BV1pXHK6mE6z','公开视频','UP主甲')))
        self.assertTrue(first['recorded']);self.assertTrue(second['recorded'])
        data=json.loads((Path(self.tmp.name)/'session-watch-history.json').read_text('utf8'))
        self.assertEqual(len(data['entries']),1)
        self.assertEqual(data['entries'][0]['bvid'],'BV1pXHK6mE6z')
        self.assertNotIn('subtitle',str(data));self.assertNotIn('私信',str(data))
    def test_current_account_receipts_preserve_repeats_and_exact_gallery(self):
        import asyncio, runpy
        bv='BV1pXHK6mE6z'; a='a'*32; b='b'*32; c='c'*32; gallery_a='d'*32; gallery_b='e'*32
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            fn=self.scope['bili_session_watch_mark']
            def mark(ident, gallery, account='123'):
                return json.loads(asyncio.run(fn(bv,'公开视频','UP主',ident,gallery,account)))
            self.assertTrue(mark(a,gallery_a)['ok']);self.assertTrue(mark(b,gallery_b)['ok'])
            self.assertTrue(mark(a,gallery_a)['ok']);self.assertFalse(mark(a,gallery_b)['ok'])
            self.assertFalse(mark(c,'','456')['ok']);self.assertTrue(mark(c,'')['ok'])
            self.scope['_current_account_uid']=lambda:'456'
            self.assertTrue(mark(a,gallery_b,'456')['ok'])
        load=runpy.run_path(str(ROOT/'lib/video-owned-ledger-read.py'))['load']
        rows=load(self.tmp.name,'123',True)['ownerWatches']
        self.assertEqual({r['observationId']:r['visualGalleryId'] for r in rows},{a:gallery_a,b:gallery_b,c:''})
        self.assertEqual(load(self.tmp.name,'456',True)['ownerWatches'][0]['visualGalleryId'],gallery_b)
        self.assertNotIn('ownerWatches',load(self.tmp.name,'123'))
        self.assertEqual(load(self.tmp.name,'123')['rows'],[],'not selection authority')
    def test_focus_receipt_upgrades_existing_table_and_stays_distinct(self):
        import asyncio, runpy
        bv='BV1pXHK6mE6z'; ident='a'*32; focus='b'*32; gallery='c'*32
        con=self.scope['_action_conn']()
        with con:
            con.execute('DROP TABLE session_watch_receipts')
            con.execute("CREATE TABLE session_watch_receipts(account TEXT NOT NULL, observation_id TEXT NOT NULL, bvid TEXT NOT NULL, day TEXT NOT NULL, title TEXT NOT NULL, up TEXT NOT NULL, recorded_at_ms INTEGER NOT NULL, visual_gallery_id TEXT NOT NULL DEFAULT '', PRIMARY KEY(account,observation_id))")
            con.execute('INSERT INTO session_watch_receipts VALUES(?,?,?,?,?,?,?,?)',('123',ident,bv,'2026-11-30','旧记录','UP',1796020000000,gallery))
        con.close()
        load=runpy.run_path(str(ROOT/'lib/video-owned-ledger-read.py'))['load']
        self.assertEqual(load(self.tmp.name,'123',True)['ownerWatches'][0]['observationKind'],'watch')
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            fn=self.scope['bili_session_watch_mark']
            def mark(i,kind='watch',account='123'):
                return json.loads(asyncio.run(fn(bv,'视频','UP',i,gallery,account,kind)))
            self.assertTrue(mark(ident)['ok'])
            self.assertTrue(mark(focus,'focus')['ok'])
            self.assertTrue(mark(focus,'focus')['ok'])
            self.assertFalse(mark(focus,'watch')['ok'])
            self.assertFalse(mark('d'*32,'focus','456')['ok'])
            self.assertFalse(mark('e'*32,'unknown')['ok'])
        load=runpy.run_path(str(ROOT/'lib/video-owned-ledger-read.py'))['load']
        rows=load(self.tmp.name,'123',True)['ownerWatches']
        self.assertEqual({r['observationId']:r['observationKind'] for r in rows},{ident:'watch',focus:'focus'})
        self.assertEqual([r['visualGalleryId'] for r in rows],[gallery,gallery])
    def test_manual_collect_claim_precedes_folder_creation_and_no_retry(self):
        import asyncio
        from types import SimpleNamespace
        bv='BV1pXHK6mE6z'; effects=[]
        async def ensure(*args,**kwargs):
            effects.append('folder')
            raise TimeoutError('unknown folder result')
        self.scope.update(get_cred=lambda:SimpleNamespace(dedeuserid='123'),_ensure_ai_folder=ensure)
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            fn=self.scope['bili_video_collect_manual']
            def collect(target):return json.loads(asyncio.run(fn(target,'料理',create_folder=True,confirm=True)))
            first=collect(bv)
            self.assertFalse(first['ok']);self.assertTrue(first['no_retry']);self.assertEqual(effects,['folder'])
            self.assertTrue(collect(bv)['already']);self.assertEqual(effects,['folder'])
            for i in range(4):self.assertIsNone(self.scope['_claim_video_action']('123','BV'+str(i).zfill(10),'collect',5))
            self.assertTrue(collect('BV0000000009')['limit']);self.assertEqual(effects,['folder'])

    def test_follow_requires_same_verified_author_before_relation_or_write(self):
        import asyncio
        from types import SimpleNamespace
        effects=[]; bv='BV1pXHK6mE6z'
        class Video:
            def __init__(self, **kwargs): pass
            async def get_info(self): return {'owner':{'mid':456}}
        def relation(cred,target): effects.append(('relation',target));return 0
        async def coordinated(kind,target,cred,action): effects.append(('submit',target))
        self.scope.update(video=SimpleNamespace(Video=Video),get_cred=lambda:SimpleNamespace(dedeuserid='123'),
            _single_creator_relation=relation,_relation_claim=lambda *args,**kwargs:'claim',_coordinated_relation=coordinated,
            _relation_finish=lambda *args:effects.append(('finish',args[1])))
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_RELATIONS_ENABLED':'1'}):
            fn=self.scope['bili_follow_creator_manual']
            mismatch=json.loads(asyncio.run(fn(bv,confirm=True,expected_author_uid='789')))
            self.assertFalse(mismatch['ok']);self.assertEqual(effects,[])
            match=json.loads(asyncio.run(fn(bv,confirm=True,expected_author_uid='456')))
            self.assertTrue(match['ok']);self.assertEqual(match['uid'],456)
            self.assertEqual(effects,[('relation',456),('submit',456),('finish',456)])

    def test_source_guards_manual_tools_and_whitelist(self):
        for name in ['bili_video_collect_manual','bili_follow_creator_manual','bili_unfollow_creator_manual','bili_reply_manual','bili_send_message_manual']:
            match=next((n for n in TREE.body if isinstance(n,ast.AsyncFunctionDef) and n.name==name),None)
            self.assertIsNotNone(match,name)
            source=ast.get_source_segment(SOURCE,match)
            self.assertIn('confirm is not True',source,name)
            self.assertIn('BILI_SESSION_MANUAL_',source,name)
        self.assertIn('BILI_SESSION_DM_ALLOWED_UIDS',SOURCE)
        self.assertIn('只能取关大肥鱼通过本插件关注的 UP 主',SOURCE)
        self.assertIn('自主关注未满 7 天，不允许取关',SOURCE)

if __name__=='__main__': unittest.main()


class ExactManualCommentTests(unittest.IsolatedAsyncioTestCase):
    async def test_manual_sender_context_blocks_body_rewrite_and_resets(self):
        import asyncio
        from contextvars import ContextVar
        from types import SimpleNamespace
        tree=ast.parse(SOURCE)
        nodes=[n for n in tree.body if isinstance(n,(ast.AsyncFunctionDef,ast.FunctionDef)) and n.name in {'bili_reply','bili_reply_manual','_native_exact_detail','_is_unposted_comment_quota_result'}]
        for node in nodes:node.decorator_list=[]
        exact=ContextVar('exact',default=None);effects=[];settled=[]
        class Video:
            def __init__(self,**kwargs):pass
            async def get_info(self):return {'aid':123}
        def quota(*args):effects.append('quota');raise AssertionError('rewritten text must never enter quota/send')
        scope={'_EXACT_VIDEO_WRITE':ContextVar('native',default=None),'os':os,'json':json,'re':re,'_MANUAL_COMMENT_EXACT':exact,'_guard':lambda _: '',
               '_valid_bv':lambda v:v,'get_cred':lambda:SimpleNamespace(dedeuserid='123'),
               'video':SimpleNamespace(Video=Video),'_mention_settings':lambda *_:('off',[{'name':'朋友','uid':'42'}]),
               '_decorate_comment':lambda text,*_:(text.replace('@朋友','').strip(),False),
               '_comment_quota_preflight':quota,
               '_claim_session_manual_action':lambda *_:{'ok':True,'body_hash':'hash','day':'today'},
               '_finish_session_manual_action':lambda *args:settled.append(args)}
        exec(compile(ast.fix_missing_locations(ast.Module(body=nodes,type_ignores=[])),'<exact-sender>','exec'),scope)
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            result=json.loads(await scope['bili_reply_manual']('BV1abcde1234','原样 @朋友 正文',confirm=True))
        self.assertFalse(result['ok']);self.assertIn('正文',result['error']);self.assertEqual(effects,[]);self.assertIsNone(exact.get());self.assertEqual(len(settled),1)


class ExactManualCommentReceiptTests(unittest.IsolatedAsyncioTestCase):
    async def test_existing_string_id_preserves_integer_precision_without_changing_acceptance(self):
        from contextvars import ContextVar
        from types import SimpleNamespace
        node=next(n for n in ast.parse(SOURCE).body if isinstance(n,ast.AsyncFunctionDef) and n.name=='bili_reply_manual');node.decorator_list=[]
        raw={'success':True,'rpid':9007199254740993};settled=[]
        async def reply(**kwargs):return json.dumps(raw)
        scope={'os':os,'json':json,'_MANUAL_COMMENT_EXACT':ContextVar('exact',default=None),'_guard':lambda _: '',
               '_valid_bv':lambda v:v,'get_cred':lambda:SimpleNamespace(dedeuserid='123'),'bili_reply':reply,
               '_claim_session_manual_action':lambda *_:{'ok':True,'body_hash':'hash','day':'today'},
               '_finish_session_manual_action':lambda *args:settled.append(args)}
        exec(compile(ast.fix_missing_locations(ast.Module(body=[node],type_ignores=[])),'<exact-receipt>','exec'),scope)
        with patch.dict(os.environ,{'BILI_SESSION_MANUAL_ACTIONS_ENABLED':'1'}):
            for data,want in [({'success':True,'rpid':9007199254740993},'9007199254740993'),({'success':True,'rpid':9007199254740993,'rpid_str':'9007199254740995'},'9007199254740995'),({'success':True},None),({'success':True,'rpid':True},None)]:
                raw=data
                out=json.loads(await scope['bili_reply_manual']('BV1abcde1234','fixture',confirm=True))
                self.assertTrue(out['ok']);self.assertEqual(out['receipt'].get('rpid_str'),want);self.assertIn('公开可见性',out['message'])
        self.assertEqual(len(settled),4)
