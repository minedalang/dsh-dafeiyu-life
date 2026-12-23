import json
import os
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'))
import home_recommendations as hr

class Net01HttpDiagnostics(unittest.TestCase):
    def test_production_home_gate_distinguishes_native_reservations_from_legacy_round(self):
        import ast, asyncio
        from contextlib import contextmanager, nullcontext
        from types import SimpleNamespace
        tree=ast.parse((Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'/'mcp_server.py').read_text(encoding='utf8'))
        funcs=[f for f in tree.body if isinstance(f,(ast.FunctionDef,ast.AsyncFunctionDef)) and f.name in {'_gate_read','bili_home_recommendations'}]
        for f in funcs:
            if f.name=='bili_home_recommendations': f.decorator_list=f.decorator_list[1:]
        state={'proof':True,'current':True,'credential':True,'fail':False}; calls=[]
        class Deferred(Exception):
            def __init__(self,reason): self.reason=reason
        @contextmanager
        def reservation(name,args,**kw):
            self.assertEqual(name,'bili_home_recommendations')
            yield state['proof']
        env=dict(os=os,Path=Path,json=json,asyncio=asyncio,_ALLOWED=set(),_HOME_RECOMMEND_REQUESTED=False,
                 _guard=lambda name:None,_host_session_current=lambda path:state['current'],
                 public_read_reservation=reservation,shared_read_budget=lambda *a:nullcontext(lambda r:None),
                 sdk_read_http_observation=nullcontext,ReadBudgetDeferred=Deferred,ReadReservationHeld=Deferred,
                 load_credential=lambda:SimpleNamespace(sessdata='test') if state['credential'] else None)
        exec(compile(ast.Module(body=funcs,type_ignores=[]),'home-adapter','exec'),env)
        def read(cookie):
            calls.append(cookie)
            if state['fail']: raise TimeoutError('PRIVATE')
            return {'ok':True,'videos':[]}
        invoke=lambda:json.loads(asyncio.run(env['bili_home_recommendations']()))
        with patch.object(hr,'get_home_recommendations',read),patch.dict(os.environ,{'BILI_JS_MCP_ADAPTER':'1','BILI_DUTY_HOME':'fixture'}):
            # Same long-lived native process: a missing credential and
            # a real provider exception cannot consume its lifetime opportunity.
            state['credential']=False
            self.assertEqual(invoke()['status'],'login_required')
            self.assertEqual(calls,[])
            state['credential']=True;state['fail']=True
            failure=invoke()
            self.assertEqual(failure['status'],'unavailable')
            self.assertNotIn('PRIVATE',json.dumps(failure))
            state['fail']=False
            self.assertTrue(invoke()['ok']);self.assertTrue(invoke()['ok'])
            state['proof']=False;self.assertTrue(invoke()['blocked'])
            state['proof']=True;state['current']=False;self.assertTrue(invoke()['blocked'])
            self.assertEqual(len(calls),3)
            state['current']=True
            env['_ALLOWED']={'bili_home_recommendations'}
            self.assertTrue(invoke()['ok']);self.assertEqual(invoke()['status'],'round_limit')
            self.assertEqual(len(calls),4)
            env['_HOME_RECOMMEND_REQUESTED']=False
            os.environ['BILI_JS_MCP_ADAPTER']='0'
            self.assertTrue(invoke()['ok']);self.assertEqual(invoke()['status'],'round_limit')
            self.assertEqual(len(calls),5)

    def test_home_requests_and_fallback_have_numeric_outcomes_only(self):
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'BILI_DUTY_HOME':tmp}):
            root=Path(tmp)
            (root/'account-binding.json').write_text(json.dumps({'activeUid':'42'}),encoding='utf8')
            (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':'42','sessdata':'secret-cookie'}),encoding='utf8')
            class Reply:
                status=200
                def __enter__(self): return self
                def __exit__(self,*args): pass
                def read(self,n): return b'{"code":-509,"message":"secret-content"}'
            class Opener:
                calls=0
                def open(self,request,timeout):
                    self.calls+=1
                    if self.calls==1:return Reply()
                    raise HTTPError(request.full_url,429,'secret-error',{},None)
            opener=Opener()
            with patch.object(hr,'build_opener',return_value=opener):
                result=hr.get_home_recommendations('secret-cookie')
            self.assertFalse(result['ok']);self.assertEqual(opener.calls,2)
            files=list((root/'accounts'/'42'/'runtime').glob('bili-http-python-*.jsonl'))
            self.assertEqual(len(files),1)
            text=files[0].read_text(encoding='utf8');rows=[json.loads(r) for r in text.splitlines()]
            self.assertEqual([(r['status'],r['code']) for r in rows],[(200,-509),(429,None)])
            self.assertEqual([r['path'] for r in rows],['/x/web-interface/nav','/x/web-interface/index/top/rcmd'])
            self.assertNotIn('secret',text);self.assertNotIn('?',text)
    def test_unverified_scope_does_not_record_or_block(self):
        from shared_read_budget import begin_home_http_observation
        with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{'BILI_DUTY_HOME':tmp}):
            begin_home_http_observation('/x/web-interface/nav')(status=200,code=0)
            self.assertEqual(list(Path(tmp).rglob('*.jsonl')),[])

    def test_media_transport_records_each_handler_invocation_and_scope_at_dispatch(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'lib'))
        import adaptive_video as av
        from shared_read_budget import begin_media_http_observation
        from types import SimpleNamespace
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'BILI_DUTY_HOME':tmp}):
            root=Path(tmp)
            def bind(uid):
                (root/'account-binding.json').write_text(json.dumps({'activeUid':uid}),encoding='utf8')
                (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':uid}),encoding='utf8')
            bind('42')
            h=av._PinnedCDNHandler()
            req=av.request.Request('https://secret-host.example/private/secret-video.mp4?signature=secret-token')
            with patch.object(h,'do_open',side_effect=[SimpleNamespace(status=302),SimpleNamespace(status=206),TimeoutError('secret-error')]) as transport:
                self.assertEqual(h.https_open(req).status,302)
                self.assertEqual(h.https_open(req).status,206)
                with self.assertRaises(TimeoutError):h.https_open(req)
                self.assertEqual(transport.call_count,3)
            finish=begin_media_http_observation('subtitle')
            bind('43');finish(status=200);finish(status=500)
            lines=''.join(p.read_text(encoding='utf8') for p in (root/'accounts'/'42'/'runtime').glob('*.jsonl'))
            rows=[json.loads(r) for r in lines.splitlines()]
            self.assertEqual([(r['kind'],r['status']) for r in rows],[('video-cdn',302),('video-cdn',206),('video-cdn',None),('subtitle',200)])
            self.assertTrue(all(r['host']=='media.bilibili' for r in rows))
            self.assertNotIn('secret',lines);self.assertFalse((root/'accounts'/'43'/'runtime').exists())

    def test_preview_metadata_records_platform_code_without_changing_error(self):
        sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'lib'))
        import preview_vision as pv
        with tempfile.TemporaryDirectory() as tmp,patch.dict(os.environ,{'BILI_DUTY_HOME':tmp}):
            root=Path(tmp)
            (root/'account-binding.json').write_text(json.dumps({'activeUid':'42'}),encoding='utf8')
            (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':'42'}),encoding='utf8')
            class Response:
                status=200;headers={}
                def __enter__(self):return self
                def __exit__(self,*args):pass
                def read(self,n):return b'{"code":-509,"message":"secret-content"}'
            class Opener:
                def open(self,req,timeout):return Response()
            with patch.object(pv.urllib.request,'build_opener',return_value=Opener()):
                with self.assertRaises(pv.PreviewSourceFailure) as error:pv._json_api('https://api.bilibili.com/x/player/videoshot?bvid=secret-id')
            self.assertEqual(error.exception.code,'platform_rate_limited')
            lines=''.join(p.read_text(encoding='utf8') for p in (root/'accounts'/'42'/'runtime').glob('*.jsonl'))
            row=json.loads(lines);self.assertEqual((row['kind'],row['status'],row['code']),('preview-metadata',200,-509));self.assertNotIn('secret',lines)

    def test_asr_ytdlp_boundary_preserves_returns_errors_and_original_account(self):
        import importlib.util
        import types
        root_dir = Path(__file__).resolve().parents[1]
        spec = importlib.util.spec_from_file_location('net01_asr', root_dir/'lib'/'asr.py')
        asr = importlib.util.module_from_spec(spec)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'BILI_DUTY_HOME':tmp,'DSH_MEDIA_CACHE_HOME':tmp}), patch.object(tempfile,'tempdir',tempfile.tempdir):
            spec.loader.exec_module(asr)
            root = Path(tmp)
            generation=0
            def bind(uid):
                nonlocal generation
                generation+=1
                (root/'account-binding.json').write_text(json.dumps({'activeUid':uid,'generation':generation}),encoding='utf8')
                (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':uid,'sessdata':'secret-cookie'}),encoding='utf8')
            bind('42')
            class Response:
                status=206
                def read(self,*args): raise AssertionError('diagnostics must not read a response')
            response=Response()
            class HttpError(Exception):
                status=429
            err=HttpError('secret-error')
            timeout=TimeoutError('secret-timeout')
            class FakeYoutubeDL:
                def __init__(self,opts): self.opts=opts
                def __enter__(self): return self
                def __exit__(self,*args): pass
                def urlopen(self,req):
                    url=req if isinstance(req,str) else req.url
                    if url.endswith('/rate-limit'): raise err
                    if url.endswith('/timeout'): raise timeout
                    if url.endswith('/switch'): bind('43')
                    if url.endswith('/switch-back'): bind('42')
                    return response
                def extract_info(self,url,download):
                    self_test.assertTrue(download)
                    self_test.assertEqual(self.opts['retries'],2)
                    self_test.assertEqual(self.opts['fragment_retries'],2)
                    self_test.assertIs(self.urlopen(types.SimpleNamespace(url='https://secret.example/secret-BV?token=secret')),response)
                    self_test.assertIs(self.urlopen('data:text/plain,secret'),response)
                    for key,error in [('rate-limit',err),('timeout',timeout)]:
                        with self_test.assertRaises(type(error)) as caught: self.urlopen('https://secret.example/'+key)
                        self_test.assertIs(caught.exception,error)
                    self_test.assertIs(self.urlopen('https://secret.example/switch'),response)
                    self_test.assertIs(self.urlopen('https://secret.example/after-switch'),response)
                    self_test.assertIs(self.urlopen('https://secret.example/switch-back'),response)
                    self_test.assertIs(self.urlopen('https://secret.example/after-switch-back'),response)
                    return {'file':'audio'}
                def prepare_filename(self,info): return info['file']
            self_test=self
            with patch.dict(sys.modules,{'yt_dlp':types.SimpleNamespace(YoutubeDL=FakeYoutubeDL)}):
                self.assertEqual(asr.fetch_audio('https://www.bilibili.com/video/secret-BV',tmp,'tag',observe=True),'audio')
                old_lines=''.join(p.read_text(encoding='utf8') for p in (root/'accounts'/'42'/'runtime').glob('*.jsonl'))
                rows=[json.loads(line) for line in old_lines.splitlines()]
                self.assertEqual([(r['kind'],r['status'],r['code']) for r in rows],[('asr-ytdlp',206,None),('asr-ytdlp',429,None),('asr-ytdlp',None,None),('asr-ytdlp',206,None)])
                self.assertNotIn('secret',old_lines)
                self.assertEqual(list((root/'accounts'/'43'/'runtime').glob('*.jsonl')),[])
                bind('42')
                self.assertEqual(asr.fetch_audio('https://example.com/secret',tmp,'tag'),'audio')
                self.assertEqual(''.join(p.read_text(encoding='utf8') for p in (root/'accounts'/'42'/'runtime').glob('*.jsonl')),old_lines)

    def test_asr_observer_unverified_scope_does_not_adopt_later_account(self):
        from shared_read_budget import capture_asr_http_observer
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'BILI_DUTY_HOME':tmp}):
            begin=capture_asr_http_observer()
            root=Path(tmp)
            (root/'account-binding.json').write_text(json.dumps({'activeUid':'42'}),encoding='utf8')
            (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':'42'}),encoding='utf8')
            begin()(status=200)
            self.assertEqual(list(root.rglob('*.jsonl')),[])

    def test_sdk_observer_scoped_client_preserves_result_error_and_account(self):
        import asyncio
        from types import SimpleNamespace
        from shared_read_budget import sdk_read_http_observation
        class Client:
            def __init__(self): self.calls = []
            async def request(self, method, url, **kwargs):
                self.calls.append((method, url, kwargs))
                if kwargs.get('fail'): raise RuntimeError('private-error')
                return SimpleNamespace(status=206, code=-509, raw='private-body')
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'BILI_DUTY_HOME':tmp}):
            root=Path(tmp)
            def bind(uid, generation):
                (root/'account-binding.json').write_text(json.dumps({'activeUid':uid,'generation':generation}),encoding='utf8')
                (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':uid,'sessdata':'private-cookie'}),encoding='utf8')
            def records(uid):
                return [json.loads(line) for p in (root/'accounts'/uid/'runtime').glob('bili-http-python-*.jsonl') for line in p.read_text(encoding='utf8').splitlines()]
            bind('42',1);client=Client();url='https://api.bilibili.com/x/secret?token=private-url'
            async def run():
                with sdk_read_http_observation(lambda:client):
                    reply=await client.request('GET',url,headers={'cookie':'private-cookie'})
                    self.assertEqual(reply.raw,'private-body')
                    with self.assertRaisesRegex(RuntimeError,'private-error'):
                        await client.request('GET',url,fail=True)
                    await client.request('GET','https://bilibili.com.evil.example/private')
                    # A nested unsupported scope must not borrow the outer scope.
                    with sdk_read_http_observation(lambda:None):
                        await client.request('GET',url)
                    # New generation must not inherit the original request scope.
                    bind('43',2);await client.request('GET',url)
                    bind('42',3);await client.request('GET',url)
                await client.request('GET',url)
                with sdk_read_http_observation(lambda:client):
                    await client.request('GET',url)
            asyncio.run(run())
            self.assertEqual(len(client.calls),8)
            rows=records('42');self.assertEqual([(r['kind'],r['status'],r['code']) for r in rows],[('sdk-read-http',206,None),('sdk-read-http',None,None),('sdk-read-http',206,None)])
            self.assertEqual(records('43'),[])
            self.assertNotIn('private',json.dumps(rows));self.assertTrue(all(r['path']=='/client-request' for r in rows))

    def test_sdk_unavailable_or_incompatible_never_changes_original_operation(self):
        from shared_read_budget import sdk_read_http_observation
        class Incompatible:
            def request(self,url): return 'original'
        with tempfile.TemporaryDirectory() as tmp, patch.dict(os.environ, {'BILI_DUTY_HOME':tmp}):
            root=Path(tmp)
            (root/'account-binding.json').write_text(json.dumps({'activeUid':'42','generation':1}),encoding='utf8')
            (root/'bili_credential.json').write_text(json.dumps({'dedeuserid':'42'}),encoding='utf8')
            client=Incompatible()
            with sdk_read_http_observation(lambda:client): self.assertEqual(client.request('local'),'original')
            def unavailable(): raise ImportError('sdk missing')
            with sdk_read_http_observation(unavailable): pass
            self.assertEqual(list(root.rglob('*.jsonl')),[])
