"""Offline SDK injection at the real metadata transport seam; real budget and reservation."""
import ast
import asyncio
import contextlib
import json
import os
from pathlib import Path
import sys
import tempfile
import types
import unittest
from unittest.mock import patch
from io import BytesIO
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'lib'))
sys.path.insert(0, str(ROOT/'vendor'/'bilibili-mcp'))
import preview_vision as pv
import adaptive_video as av
import shared_read_budget as budget
import read_action_gate as gate
from life_metadata_diagnostics import public_metadata_failure

BV = 'BV1234567890'

class FakeSDKError(Exception):
    def __init__(self, code):
        self.status_code = code
        super().__init__('secret transport details')

class MetadataStability(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.home = Path(self.temp.name)
        self.bind('42', 1)
        (self.home/'.bili-duty-video-vision.json').write_text(json.dumps({'enabled':True,'epoch':'test'}))
        self.env = patch.dict(os.environ, {'BILI_DUTY_HOME':str(self.home),'BILI_VIDEO_VISION_GUARD_REQUIRED':'1','BILI_VISION_ENABLED':'0','BILI_VISION_DEBUG':'0','BILI_VISION_PROVIDER':'ollama','BILI_VISION_FRAMES':'2'})
        self.env.start(); self.addCleanup(self.env.stop)
        self.calls = []
        self.remembered = []
        self.info = {'bvid':BV,'aid':23,'title':'sample','pages':[{'cid':12,'duration':60}]}
        self.error = None
        self.switch = False
        self.loop = None
        def credential():
            return json.loads((self.home/'bili_credential.json').read_text())['dedeuserid']
        def video(bvid, credential):
            async def get_info():
                self.assertIs(asyncio.get_running_loop(), self.loop)
                self.calls.append((bvid,credential))
                if self.switch: self.bind('43',2)
                if self.error: raise self.error
                return self.info
            return types.SimpleNamespace(get_info=get_info)
        # Execute the actual production helpers without importing the unavailable
        # third-party MCP server/SDK. All transport effects use deterministic fixtures.
        source=ROOT/'vendor'/'bilibili-mcp'/'mcp_server.py'
        names={'_gate_read','_read_video_metadata','_vision_sdk_metadata_scope','bili_video_info','_fetch_preview_frames_reserved','_manual_preview'}
        body=[n for n in ast.parse(source.read_text(encoding='utf8')).body if isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef)) and n.name in names]
        for n in body:
            if n.name=='bili_video_info': n.decorator_list=[]
        self.module={'asyncio':asyncio,'contextmanager':contextlib.contextmanager,'json':json,'re':__import__('re'),
            'os':os,'Path':Path,'__file__':str(source),'_DUTY_HOME':self.home,'get_cred':credential,'video':types.SimpleNamespace(Video=video),
            '_account_scope':gate._account_scope,'_host_session_current':lambda home:True,
            'sdk_read_http_observation':budget.sdk_read_http_observation,'public_metadata_failure':public_metadata_failure,
            '_remember_video_context':lambda *args:self.remembered.append(args),'shared_read_budget':budget.shared_read_budget,
            'ReadBudgetDeferred':budget.ReadBudgetDeferred,'public_read_reservation':gate.public_read_reservation,
            'ReadReservationHeld':gate.ReadReservationHeld}
        exec(compile(ast.Module(body=body,type_ignores=[]),str(source),'exec'),self.module)

    def bind(self, uid, gen):
        (self.home/'account-binding.json').write_text(json.dumps({'activeUid':uid,'generation':gen}))
        (self.home/'bili_credential.json').write_text(json.dumps({'dedeuserid':uid,'sessdata':'fixture-secret-'+uid}))

    def run_async(self, body):
        async def task():
            self.loop=asyncio.get_running_loop()
            return await body()
        return asyncio.run(task())

    def media(self, url):
        self.assertNotIn('/view?',url,'must never use anonymous metadata in a host scope')
        if '/videoshot?' in url:
            self.assertIn('cid=12',url)
            return {'image':['https://i0.hdslb.com/bfs/videoshot/sample.jpg'],'index':[0,1,10], 'img_x_len':2,'img_y_len':1,'img_x_size':160,'img_y_size':90}
        if '/playurl?' in url:
            self.assertIn('cid=12',url)
            return {'durl':[{'size':12000,'url':'https://a.bilivideo.com/upgcxcode/a.mp4'}]}
        raise AssertionError(url)

    def sample(self, mode='preview'):
        async def body():
            with pv.video_vision_scope(self.home),self.module['_vision_sdk_metadata_scope']():
                return await asyncio.to_thread(self.module['_fetch_preview_frames_reserved'],BV,perception_source=mode)
        return self.run_async(body)

    def test_real_preview_acquires_frames_using_same_sdk_as_normal_metadata(self):
        sprite=BytesIO();Image.new('RGB',(320,90),'purple').save(sprite,format='JPEG')
        async def details():return json.loads(await self.module['bili_video_info'](BV))
        self.assertEqual(self.run_async(details)['title'],'sample')
        with patch.object(pv,'_json_api',side_effect=self.media),patch.object(pv,'_safe_api_get',return_value=sprite.getvalue()):
            result=self.sample()
        self.assertTrue(result['ok'],result)
        self.assertTrue(result['frames'])
        self.assertEqual(self.calls,[(BV,'42'),(BV,'42')])

    def test_manual_preview_uses_sdk_and_one_shared_budget_without_model(self):
        sprite=BytesIO();Image.new('RGB',(320,90),'blue').save(sprite,format='JPEG')
        async def run():return await self.module['_manual_preview'](BV)
        with patch.object(pv,'_json_api',side_effect=self.media),patch.object(pv,'_safe_api_get',return_value=sprite.getvalue()),patch.object(pv,'_local_vision_infer',side_effect=AssertionError('no inference')):
            result=self.run_async(run)
        self.assertTrue(result['ok'],result)
        self.assertEqual(result['status'],'preview_only')
        self.assertEqual(self.calls,[(BV,'42')])
        row=json.loads((self.home/'accounts/42/runtime/bili-read-budget.json').read_text())
        self.assertEqual(len(row['attempts']),1)

    def test_metadata_is_reused_only_inside_same_sampling_scope(self):
        async def run():
            with pv.video_vision_scope(self.home),self.module['_vision_sdk_metadata_scope']():
                with budget.shared_read_budget(self.home,'bili_preview_frames'),gate.public_read_reservation('bili_preview_frames',{'bvid':BV},home=self.home):
                    first=await asyncio.to_thread(av._playurl,BV)
                    again=await asyncio.to_thread(av._playurl,BV)
                    return first,again
        with patch.object(pv,'_json_api',side_effect=self.media):
            first,again=self.run_async(run)
            self.assertEqual(first,again)
            self.assertEqual(len(self.calls),1)
            self.run_async(run)
        self.assertEqual(len(self.calls),2)

    def test_412_settles_shared_cooldown_and_stops_future_reads(self):
        self.error=FakeSDKError(412)
        with patch.object(pv,'_json_api',side_effect=AssertionError('no fallback or media request')):
            result=self.sample()
            self.assertEqual(result['status'],'platform_rate_limited')
            self.assertEqual(result['previewFailureStage'],'metadata')
            self.assertNotIn('secret',json.dumps(result))
            with self.assertRaises(budget.ReadBudgetDeferred) as denied:self.sample()
        self.assertEqual(denied.exception.reason,'platform-cooldown')
        self.assertEqual(self.calls,[(BV,'42')])
        row=json.loads((self.home/'accounts/42/runtime/bili-read-budget.json').read_text())
        self.assertEqual(row['backoffCount'],1)
        self.assertEqual(len(row['attempts']),1)

    def test_412_shapes_share_budget_across_metadata_and_visual(self):
        def errors():
            nested=Exception('private URL not diagnostic')
            nested.response=types.SimpleNamespace(status_code=412)
            chained=Exception('outer')
            chained.__cause__=nested
            return [FakeSDKError(412), Exception('HTTP 412'),
                    Exception('HTTP Error 412: Precondition Failed'), nested, chained]
        for error in errors():
            with self.subTest(error=type(error).__name__, shape=str(error)):
                # Independently reset only the synthetic test budget.
                file=self.home/'accounts/42/runtime/bili-read-budget.json'
                file.unlink(missing_ok=True)
                self.calls.clear()
                self.error=error
                read=self.module['_gate_read']('bili_video_info')(self.module['bili_video_info'])
                async def details():return json.loads(await read(BV))
                first=self.run_async(details)
                self.assertEqual(first['failureCode'],'metadata-rate-limited')
                self.assertEqual(first['httpStatus'],412)
                self.assertEqual(first['platformCode'],0)
                self.assertNotIn('private URL',json.dumps(first))
                with patch.object(pv,'_json_api',side_effect=AssertionError('no media')):
                    with self.assertRaises(budget.ReadBudgetDeferred):self.sample()
                self.assertEqual(len(self.calls),1)
                ledger=json.loads(file.read_text())
                self.assertEqual(ledger['backoffCount'],1)
                self.assertEqual(len(ledger['attempts']),1)

    def test_http_and_business_codes_remain_separate_and_bare_numbers_not_limits(self):
        explicit=FakeSDKError(412)
        explicit.code=-404
        row=public_metadata_failure(explicit)
        self.assertEqual((row['httpStatus'],row['platformCode'],row['failureCode']),
                         (412,-404,'metadata-rate-limited'))
        for error in (Exception('video 412'), Exception('HTTP 4123'), TimeoutError('412 seconds'),
                      FakeSDKError(404), Exception('code=-404')):
            with self.subTest(error=error):
                self.assertFalse(budget._limited(public_metadata_failure(error)))
        loop=Exception('cycle')
        loop.__cause__=loop
        self.assertFalse(budget._limited(public_metadata_failure(loop)))

    def test_adaptive_sdk_rejection_never_switches_to_videoshot(self):
        self.error=FakeSDKError(-352)
        with patch.object(av,'_ffmpeg_binary',return_value='ffmpeg'),patch.object(pv,'_json_api',side_effect=AssertionError('no fallback')):
            result=self.sample('adaptive')
        self.assertEqual(result['status'],'platform_rate_limited',result)
        self.assertEqual(result['previewFailureStage'],'metadata')
        self.assertEqual(len(self.calls),1)
        self.assertNotIn('adaptive_fallback',result)

    def test_account_changed_after_sdk_result_discards_before_media(self):
        self.switch=True
        with patch.object(pv,'_json_api',side_effect=AssertionError('no media under changed scope')):
            # The existing durable reservation checks account generation on exit.
            with self.assertRaises(ValueError): self.sample()
        self.assertEqual(self.calls,[(BV,'42')])
        self.assertFalse((self.home/'accounts/43/runtime/bili-read-budget.json').exists())

    def test_wrong_identity_blocks_both_metadata_routes(self):
        self.info['bvid']='BV0000000000'
        with patch.object(pv,'_json_api',side_effect=AssertionError('no media')):
            result=self.sample()
        self.assertEqual(result['status'],'video_identity_mismatch')

    def test_wrong_identity_never_populates_ordinary_comment_context(self):
        self.info['bvid']='BV0000000000'
        async def run():return json.loads(await self.module['bili_video_info'](BV))
        result=self.run_async(run)
        self.assertFalse(result['ok'],result)
        self.assertEqual(result['failureCode'],'metadata-bvid-mismatch')
        self.assertEqual(self.remembered,[])
        self.assertEqual(self.calls,[(BV,'42')])

    def test_host_missing_scoped_reader_does_not_use_anonymous_transport(self):
        with patch.object(pv,'_json_api',side_effect=AssertionError('no anonymous fallback')):
            with self.assertRaises(pv.PreviewSourceFailure):pv.read_video_metadata(BV)

    def test_structured_failures_use_existing_budget_and_ignore_ordinary_success(self):
        for code in (412,-412,-352,-509,429):
            self.assertTrue(budget._limited(public_metadata_failure(FakeSDKError(code))))
        self.assertTrue(budget._limited({'ok':False,'status':'platform_rate_limited'}))
        self.assertFalse(budget._limited({'ok':True,'status':'frames_ready','title':'rate limit'}))
        self.assertFalse(budget._limited({'ok':False,'status':'vision_execution_failed'}))

if __name__=='__main__':unittest.main()
