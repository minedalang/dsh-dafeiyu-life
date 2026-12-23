"""Offline protocol tests. Stub server NEVER contacts Bilibili or a real Life bridge."""
import ast
import json
import sqlite3
from datetime import datetime
from unittest.mock import patch
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

SCRIPT=Path(__file__).resolve().parents[1]/'lib'/'life-continuation-write.py'
BV='BV1abcde1234'
STUB='''import json\nfrom types import SimpleNamespace\n_LIFE_WRITE_LAST_STATUS='verified'\ndef get_cred():return SimpleNamespace(dedeuserid='1234')\nasync def bili_video_like(bvid, reason):return json.dumps({'ok': True})\nasync def bili_follow_creator(bvid, reason):return json.dumps({'ok': True})\nasync def bili_video_collect(bvid, title, reason, visibility, motivation):\n assert visibility=='private'\n return json.dumps({'ok': True})\nasync def bili_reply(bvid, text, rpid, root, should_mention, mention_mode, sync_to_dynamic, **kwargs):\n assert (rpid,root,should_mention,mention_mode,sync_to_dynamic)==(0,0,False,'off',False)\n return json.dumps({'success': True})\nasync def bili_unfollow_creator(uid, reason):\n assert uid==4567\n return json.dumps({'ok':True})\nasync def bili_favorite_folder_delete(fid, reason):\n assert fid==7654\n return json.dumps({'ok':True})\n'''
TOOLS={'like_video':'bili_video_like','collect_video':'bili_video_collect','follow_creator':'bili_follow_creator','comment_video':'bili_reply'}
EXACT_TOOLS={'comment_meme':'bili_reply','unfollow_creator':'bili_unfollow_creator','delete_folder':'bili_favorite_folder_delete'}

class LifeContinuationWriter(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='life-dev27-py-')
        self.home=Path(self.temp.name)
        (self.home/'bili_credential.json').write_text('{}',encoding='utf8')
        (self.home/'mcp_server.py').write_text(STUB,encoding='utf8')
    def tearDown(self):self.temp.cleanup()
    def run_writer(self,action='comment_video',**changes):
        payload={'action':action,'bvid':BV,'reason':'确实想了解并支持这部真实的公开作品',
                 'text':'公开视频资料确实有值得讨论的地方','folderTitle':'音乐作品'}
        payload.update(changes)
        env={**os.environ,'BILI_DUTY_HOME':str(self.home),'BILI_LIFE_ACTION_URL':'http://127.0.0.1:1234',
             'BILI_LIFE_ACTION_TOKEN':'f'*64,'BILI_LIFE_CONTINUATION_RUNNER':'1',
             'BILI_LIFE_EXPECT_UID':'1234','BILI_MCP_TOOLS':EXACT_TOOLS.get(action,TOOLS.get(action,'bili_reply')),'BILI_LIFE_PREAPPROVED_TICKET':'fixture'}
        result=subprocess.run([sys.executable,str(SCRIPT)],input=json.dumps(payload,ensure_ascii=False),
                              text=True,capture_output=True,env=env,timeout=8)
        self.assertEqual(result.returncode,0,result.stderr)
        return json.loads(result.stdout.strip())
    def test_comment_is_top_level_no_mentions_and_requires_verified_bridge(self):
        self.assertEqual(self.run_writer()['status'],'verified')
    def test_all_four_use_autonomous_tools(self):
        for action in TOOLS:
            with self.subTest(action=action):self.assertEqual(self.run_writer(action)['status'],'verified')
    def test_invalid_target_cannot_send(self):
        self.assertEqual(self.run_writer(bvid='BVnot-valid')['attempted'],False)
    def test_missing_account_fails_closed(self):
        r=self.run_writer()
        (self.home/'bili_credential.json').unlink()
        self.assertEqual(self.run_writer()['status'],'unavailable')
        self.assertEqual(r['status'],'verified')
    def test_no_bridge_token_means_no_send(self):
        # Injection of arbitrary actor parameters cannot become a sender.
        self.assertEqual(self.run_writer(uid='6789')['attempted'],False)
    def test_comment_target_is_root_only(self):
        self.assertEqual(self.run_writer(rpid=123)['attempted'],False)

    def test_real_read_only_quota_preflight_precedes_tool_entry(self):
        vendor=SCRIPT.parents[1]/'vendor'/'bilibili-mcp'/'mcp_server.py'
        source=vendor.read_text(encoding='utf8')
        helpers=[node for node in ast.parse(source).body if isinstance(node,ast.FunctionDef) and node.name in {'_comment_quota_cooldown','_comment_quota_check','_reserve_comment_quota','_comment_quota_preflight'}]
        marker=self.home/'called'
        with (self.home/'mcp_server.py').open('a',encoding='utf8') as f:
            f.write("\nimport sqlite3, os, json\nfrom datetime import datetime\nfrom contextlib import closing\nfrom pathlib import Path\n_DUTY_HOME=Path(os.environ['BILI_DUTY_HOME'])\n"+"\n\n".join(ast.get_source_segment(source,helper) for helper in helpers)+"\n_original_reply=bili_reply\nasync def bili_reply(*args,**kwargs):\n (_DUTY_HOME/'called').write_text('called')\n return await _original_reply(*args,**kwargs)\n")
        with sqlite3.connect(self.home/'public-comment-quota.sqlite3') as conn:
            conn.execute('CREATE TABLE public_comment_attempt(day TEXT NOT NULL, nonce TEXT PRIMARY KEY)')
            conn.execute('INSERT INTO public_comment_attempt VALUES(?,?)',(datetime.now().strftime('%Y-%m-%d'),'first'))
        with patch.dict(os.environ,{'BILI_COMMENT_DAILY_LIMIT':'1'}):
            for action,extra in [('comment_video',{}),('comment_meme',{'target':BV,'detail':{'type':'meme','name':'分类/笑','sha256':'a'*64}})]:
                with self.subTest(action=action):
                    self.assertEqual(self.run_writer(action,**extra),{'ok':False,'attempted':False,'status':'unavailable'})
                    self.assertFalse(marker.exists())
            self.assertEqual(self.run_writer('like_video')['status'],'verified')
        with patch.dict(os.environ,{'BILI_COMMENT_DAILY_LIMIT':'2'}):
            self.assertEqual(self.run_writer()['status'],'verified')
            self.assertTrue(marker.exists())
        with sqlite3.connect(self.home/'public-comment-quota.sqlite3') as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM public_comment_attempt').fetchone()[0],1)

    def test_final_quota_denial_requires_bridge_settlement(self):
        marker={'success':False,'notAttempted':True,'platformAttempted':False,'reason':'comment-quota-not-reserved'}
        for status,extra,expected in [('not-sent',{},'unavailable'),('uncertain',{},'unconfirmed'),('not-sent',{'rpid':'123'},'unconfirmed')]:
            with self.subTest(status=status,extra=extra):
                (self.home/'mcp_server.py').write_text(STUB+"\n_LIFE_WRITE_LAST_STATUS="+repr(status)+"\nasync def bili_reply(*args,**kwargs):return "+repr({**marker,**extra})+"\n",encoding='utf8')
                self.assertEqual(self.run_writer()['status'],expected)

    def test_native_exact_writer_requires_bound_shape(self):
        for action,target,detail in [('comment_meme',BV,{'type':'meme','name':'分类/笑','sha256':'a'*64}),('delete_folder','7654',{'type':'folder','title':'大肥鱼·主题','createdDay':'2026-12-01'}),('unfollow_creator','4567',{'type':'unfollow','followedAt':'2026-11-01T10:00:00'})]:
            with self.subTest(action=action):
                self.assertEqual(self.run_writer(action,target=target,detail=detail)['status'],'verified')
                self.assertEqual(self.run_writer(action,target=target)['attempted'],False)
                self.assertEqual(self.run_writer(action,target=target,detail={**detail,'unexpected':1})['attempted'],False)

if __name__=='__main__':unittest.main()
