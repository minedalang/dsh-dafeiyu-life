import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import subprocess

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'))
from outbound_action_gate import outbound_reservation, OutboundHeld, outbound_status, dm_restriction_status, record_dm_restriction
from read_action_gate import _account_scope


class ThreePhaseOutboundSafety(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='dev3-outbound-')
        self.home=Path(self.temp.name)
        (self.home/'account-binding.json').write_text(json.dumps({'activeUid':'12345','generation':1,'reviewRequired':False,'restartRequired':False}))
        (self.home/'bili_credential.json').write_text(json.dumps({'dedeuserid':'12345','sessdata':'secret-not-for-logs'}))

    def tearDown(self):
        self.temp.cleanup()

    def test_explicit_dm_ban_persists_for_same_account_not_other_channels(self):
        scope = _account_scope(self.home)
        notice = '您的账号因多次违反社区规范，私信功能已被禁止使用，预计2026年12月11日20:00恢复私信功能。'
        self.assertIsNone(record_dm_restriction(self.home, scope, {'code':137014,'message':'原因未明'}))
        self.assertIsNone(record_dm_restriction(self.home, scope, {'code':0,'message':notice}))
        self.assertIsNone(dm_restriction_status(self.home))
        row = record_dm_restriction(self.home, scope, {'code':137014,'message':notice})
        self.assertEqual(row['estimatedRecoveryAt'],1796990400000)
        self.assertEqual(row['reason'],'platform-explicit-dm-ban')
        with patch('outbound_action_gate.time.time',return_value=1900000000):
            with self.assertRaisesRegex(OutboundHeld,'平台已明确限制'):
                with outbound_reservation('dm','556677','new message',home=self.home):self.fail('must not send')
        with outbound_reservation('comment','BV1abcde1234:0:0','allowed comment',home=self.home) as claim:claim.confirm('100')
        (self.home/'account-binding.json').write_text(json.dumps({'activeUid':'12345','generation':2}))
        (self.home/'bili_credential.json').write_text(json.dumps({'dedeuserid':'12345','sessdata':'renewed-token'}))
        self.assertEqual(dm_restriction_status(self.home),row)
        (self.home/'account-binding.json').write_text(json.dumps({'activeUid':'99999','generation':3}))
        (self.home/'bili_credential.json').write_text(json.dumps({'dedeuserid':'99999','sessdata':'other-token'}))
        self.assertIsNone(dm_restriction_status(self.home))
        self.assertNotIn(notice,json.dumps(row,ensure_ascii=False))
        self.assertNotIn('12345',json.dumps(row,ensure_ascii=False))

    def test_confirmed_delivery_blocks_same_day_duplicate_and_redacts_secrets(self):
        with outbound_reservation('dm','556677','private-body-secret',home=self.home) as action:
            action.confirm('123456789000')
        with self.assertRaises(OutboundHeld):
            with outbound_reservation('dm','556677','private-body-secret',home=self.home):
                pass
        summary=outbound_status(self.home)
        self.assertEqual(summary['unresolved'],0)
        logs=' '.join(x.read_text() for x in (self.home/'outbound-action-executions').rglob('*.json'))
        self.assertNotIn('private-body-secret',logs)
        self.assertNotIn('secret-not-for-logs',logs)
        self.assertNotIn('556677',logs)

    def test_crashed_or_unverified_write_remains_blocked(self):
        with self.assertRaisesRegex(OSError,'network disappeared'):
            with outbound_reservation('comment','BV1abcde1234:0:0','important-comment',home=self.home):
                raise OSError('network disappeared')
        with self.assertRaises(OutboundHeld):
            with outbound_reservation('comment','BV1abcde1234:0:0','important-comment',home=self.home):
                pass
        self.assertEqual(outbound_status(self.home)['unresolved'],1)

    def test_no_receipt_is_not_success_and_blocks_retry(self):
        with outbound_reservation('dynamic-comment','dynamic:666','a-comment',home=self.home):
            pass
        self.assertEqual(outbound_status(self.home)['unresolved'],1)
        with self.assertRaises(OutboundHeld):
            with outbound_reservation('dynamic-comment','dynamic:666','a-comment',home=self.home):pass

    def test_account_switch_never_completes_old_account_claim(self):
        binding=self.home/'account-binding.json'
        with self.assertRaisesRegex(ValueError,'作用域'):
            with outbound_reservation('follow','554433','',home=self.home) as action:
                action.confirm('relation-readback:2')
                binding.write_text(json.dumps({'activeUid':'99999','generation':2}))
        binding.write_text(json.dumps({'activeUid':'12345','generation':1,'reviewRequired':False,'restartRequired':False}))
        self.assertEqual(outbound_status(self.home)['unresolved'],1)

    def test_different_targets_and_outbound_kinds_do_not_conflict(self):
        with outbound_reservation('dm','9988','hi',home=self.home) as a:a.confirm('123')
        with outbound_reservation('dm','9989','hi',home=self.home) as a:a.confirm('124')
        with outbound_reservation('comment','9988','hi',home=self.home) as a:a.confirm('125')
        self.assertEqual(outbound_status(self.home)['unresolved'],0)

    def test_incomplete_write_is_still_blocked_next_day(self):
        with patch('outbound_action_gate.time.strftime',return_value='2026-11-05'):
            with outbound_reservation('dm','4411','repeatable',home=self.home):
                pass  # Timed out, no confirmed receipt.
        with patch('outbound_action_gate.time.strftime',return_value='2026-11-06'):
            with self.assertRaises(OutboundHeld):
                with outbound_reservation('dm','4411','repeatable',home=self.home):pass

    def test_confirmed_message_can_be_intentionally_repeated_next_day(self):
        with patch('outbound_action_gate.time.strftime',return_value='2026-11-05'):
            with outbound_reservation('dm','4411','good morning',home=self.home) as claim:
                claim.confirm('111000111')
        with patch('outbound_action_gate.time.strftime',return_value='2026-11-06'):
            with outbound_reservation('dm','4411','good morning',home=self.home) as claim:
                claim.confirm('222000222')
        self.assertEqual(outbound_status(self.home)['unresolved'],0)

    def test_other_python_process_cannot_send_same_outbound_action_concurrently(self):
        code="""from outbound_action_gate import outbound_reservation,OutboundHeld
try:
 with outbound_reservation('dm','7788','hello',home=__import__('sys').argv[1]):print('SENT')
except OutboundHeld:print('HELD')"""
        env={**os.environ,'PYTHONPATH':str(Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp')}
        with outbound_reservation('dm','7788','hello',home=self.home):
            result=subprocess.run([sys.executable,'-c',code,str(self.home)],text=True,capture_output=True,env=env,timeout=6)
            self.assertEqual(result.returncode,0,result.stderr)
            self.assertIn('HELD',result.stdout)

    def test_fails_closed_on_missing_account_binding(self):
        (self.home/'account-binding.json').unlink()
        with self.assertRaises((ValueError,OSError)):
            with outbound_reservation('dm','111','text',home=self.home):pass

    def test_invalid_confirmation_cannot_release_unknown(self):
        with self.assertRaises(ValueError):
            with outbound_reservation('dm','7711','hello',home=self.home) as a:
                a.confirm('')
        self.assertEqual(outbound_status(self.home)['unresolved'],1)


class ObservationImageAdapterSafety(unittest.TestCase):
    setUp=ThreePhaseOutboundSafety.setUp
    tearDown=ThreePhaseOutboundSafety.tearDown
    # Execute the actual production function + durable outbound transaction,
    # substituting only the platform transport/credential and image API.
    def test_owner_exact_jpeg_and_real_receipt(self):
        import ast, asyncio, base64, hashlib, io, re
        from types import SimpleNamespace
        from PIL import Image
        tree=ast.parse((Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'/'mcp_server.py').read_text(encoding='utf8'))
        names={'bili_send_observation_image','_coordinated_send','_dm_platform_receipt'}
        funcs=[x for x in tree.body if isinstance(x,(ast.FunctionDef,ast.AsyncFunctionDef)) and x.name in names]
        for fn in funcs: fn.decorator_list=[]
        buf=io.BytesIO();Image.new('RGB',(2,2),(12,34,56)).save(buf,format='JPEG');raw=buf.getvalue();digest=hashlib.sha256(raw).hexdigest();sent=[]
        async def send_msg(**kwargs):
            self.assertEqual(kwargs['content'],raw);self.assertEqual(kwargs['receiver_id'],556677);sent.append(kwargs);return {'msg_key':'12345678'}
        env={'json':json,'os':os,'re':re,'Path':Path,'tempfile':tempfile,'_guard':lambda name:None,'_ALLOWED':[],
             'get_cred':lambda:SimpleNamespace(dedeuserid='12345'),'_DUTY_HOME':self.home,'outbound_reservation':outbound_reservation,
             'Picture':SimpleNamespace(from_file=lambda path:Path(path).read_bytes()),'session':SimpleNamespace(EventType=SimpleNamespace(PICTURE=2),send_msg=send_msg)}
        exec(compile(ast.Module(body=funcs,type_ignores=[]),'production-observation-adapter','exec'),env)
        invoke=lambda uid=556677,sha=digest:json.loads(asyncio.run(env['bili_send_observation_image'](uid,'12345',base64.b64encode(raw).decode(),sha)))
        with patch.dict(os.environ,{'BILI_JS_MCP_ADAPTER':'1','BILI_OBSERVATION_OWNER_UID':'556677'}):
            self.assertFalse(invoke(556678)['success']);self.assertFalse(invoke(sha='0'*64)['success'])
            (self.home/'.bili-duty-replies-paused').touch();self.assertFalse(invoke()['success']);(self.home/'.bili-duty-replies-paused').unlink();self.assertEqual(len(sent),0)
            result=invoke();self.assertTrue(result['success']);self.assertEqual(result['data']['msg_key'],'12345678');self.assertEqual(len(sent),1)
            self.assertFalse(invoke()['success']);self.assertEqual(len(sent),1)


class DmTransportReceiptSafety(unittest.TestCase):
    setUp=ThreePhaseOutboundSafety.setUp
    tearDown=ThreePhaseOutboundSafety.tearDown
    def test_actual_text_adapter_preserves_unknown_claim_and_reports_reason(self):
        import ast, asyncio, re
        from types import SimpleNamespace
        tree=ast.parse((Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'/'mcp_server.py').read_text(encoding='utf8'))
        names={'bili_send_message','_coordinated_send','_dm_platform_receipt','_observed_dm_text_send','_dm_wire_form','_dm_wire_snapshot','_install_dm_wire_observer'}
        funcs=[x for x in tree.body if isinstance(x,(ast.FunctionDef,ast.AsyncFunctionDef)) and x.name in names]
        for fn in funcs: fn.decorator_list=[]
        from contextvars import ContextVar
        from functools import wraps
        import inspect, urllib.parse
        class ResponseCodeException(Exception):
            code=137014
        replies=[{'code':0,'data':{'msg_key':9223372036854775807}},{'code':0,'data':{'msg_key':'invalid'}},{'code':-509},TimeoutError('private error'),ResponseCodeException('private platform text'),ResponseCodeException('private preflight text')];sent=[]
        class Client:
            async def request(self, method, url, **kwargs):
                return SimpleNamespace(status_code=200,raw=json.dumps({'code':getattr(self,'platform_code',0),'message':getattr(self,'platform_message','private platform prose')}).encode())
        client=Client()

        async def send_msg(**kwargs):
            sent.append(kwargs);raw=replies.pop(0)
            self.assertEqual(kwargs['msg_type'],1)
            self.assertEqual(kwargs['content'],'test message')
            if kwargs['receiver_id']==556682:  # SDK failure before the send POST
                raise raw
            client.platform_code=getattr(raw,'code',raw.get('code',0) if isinstance(raw,dict) else 0)
            await client.request('POST','https://api.vc.bilibili.com/web_im/v1/web_im/send_msg',data={
                'msg[sender_uid]':'12345','msg[receiver_id]':kwargs['receiver_id'], 'msg[receiver_type]':1,
                'msg[msg_type]':1,'msg[content]':json.dumps({'content':kwargs['content']}),
                'csrf':'secret-csrf','csrf_token':'secret-csrf','msg[timestamp]':'123','msg[dev_id]':'secret-device'},params={'w_rid':'secret-signature','wts':'123'})
            if isinstance(raw,Exception): raise raw
            return raw
        env={'json':json,'os':os,'re':re,'Path':Path,'_guard':lambda name:None,'get_cred':lambda:SimpleNamespace(dedeuserid='12345',bili_jct='secret-csrf',sessdata='secret-cookie',buvid3='secret-device'),'_DUTY_HOME':self.home,'outbound_reservation':outbound_reservation,'record_dm_restriction':record_dm_restriction,'_account_scope':_account_scope,'session':SimpleNamespace(EventType=SimpleNamespace(TEXT=1),send_msg=send_msg),'inspect':inspect,'urllib':urllib,'wraps':wraps,'_DM_WIRE_SCOPE':ContextVar('test-wire',default=None)}
        exec(compile(ast.Module(body=funcs,type_ignores=[]),'production-text-adapter','exec'),env)
        with patch.dict(os.environ,{'BILI_MCP_TOOLS':''}), patch.dict(sys.modules,{'bilibili_api':SimpleNamespace(get_client=lambda:client)}):
            invoke=lambda uid:json.loads(asyncio.run(env['bili_send_message'](uid,'test message')))
            first=invoke(556677)
            self.assertTrue(first['success'])
            self.assertEqual(first['msg_key'],'9223372036854775807')
            self.assertEqual(first['data']['data']['msg_key'],9223372036854775807)
            diagnostic=first['send_diagnostic']
            self.assertEqual(diagnostic['wire'],'form-observed')
            self.assertEqual(diagnostic['post_count'],1)
            self.assertEqual(diagnostic['http_status'],200)
            for field in ('sender_matches','receiver_matches','content_matches','csrf_matches','receiver_type_matches','message_type_matches','wbi_present'):
                self.assertTrue(diagnostic[field],field)
            for private in ('secret','test message','556677','12345'):
                self.assertNotIn(private,json.dumps(diagnostic))
            self.assertEqual(invoke(556678)['failure_stage'],'receipt-missing')
            self.assertEqual(invoke(556678)['error_type'],'OutboundHeld');self.assertEqual(len(sent),2)
            self.assertEqual(invoke(556679)['platform_code'],-509)
            self.assertEqual(invoke(556680)['error_type'],'TimeoutError')
            self.assertEqual(outbound_status(self.home)['unresolved'],3)
            unknown=invoke(556681)
            self.assertEqual(unknown['platform_code'],137014)
            self.assertEqual(unknown['failure_stage'],'send-exception')
            self.assertFalse(unknown['success'])
            self.assertEqual(unknown['send_diagnostic']['post_count'],1)
            self.assertEqual(unknown['send_diagnostic']['response_platform_code'],137014)
            self.assertTrue(unknown['send_diagnostic']['response_message_present'])
            self.assertNotIn('private platform prose',json.dumps(unknown['send_diagnostic']))
            self.assertTrue(unknown['send_diagnostic']['content_matches'])
            self.assertEqual(outbound_status(self.home)['unresolved'],4)
            self.assertEqual(len(sent),5)
            self.assertEqual(invoke(556681)['error_type'],'OutboundHeld')
            self.assertEqual(len(sent),5)
            preflight=invoke(556682)
            self.assertEqual(preflight['platform_code'],137014)
            self.assertEqual(preflight['send_diagnostic']['wire'],'not-observed')
            self.assertEqual(preflight['send_diagnostic']['post_count'],0)
            self.assertNotIn('response_platform_code',preflight['send_diagnostic'])
            self.assertEqual(outbound_status(self.home)['unresolved'],5)
            # Observation is optional and scoped; malformed payloads are reported,
            # never rewritten or used to approve another send.
            diag={'wire':'not-observed','post_count':0}
            scope={'diagnostic':diag,'credential':env['get_cred'](),'receiver':556677,'text':'test message'}
            self.assertFalse(env['_dm_wire_snapshot']({'url':'https://api.vc.bilibili.com.evil.example/web_im/v1/web_im/send_msg','method':'POST'},scope))
            self.assertTrue(env['_dm_wire_snapshot']({'url':'https://api.vc.bilibili.com/web_im/v1/web_im/send_msg','method':'POST','data':{'msg[receiver_id]':'wrong','msg[content]':'bad-json','csrf':'wrong'}},scope))
            self.assertFalse(diag['receiver_matches']);self.assertFalse(diag['content_matches']);self.assertFalse(diag['csrf_matches'])
            self.assertEqual(diag['post_count'],1)
            self.assertTrue(env['_dm_wire_snapshot']({'url':'https://api.vc.bilibili.com/web_im/v1/web_im/send_msg','method':'POST'},scope))
            self.assertEqual(diag['post_count'],2)
            self.assertEqual(diag['wire'],'form-unavailable')
            self.assertNotIn('receiver_matches',diag)
            self.assertIsNone(dm_restriction_status(self.home))
            # Actual observed POST carries the explicit notice; code alone above did not ban.
            replies.append(ResponseCodeException('platform refusal'))
            client.platform_message='您的账号因多次违反社区规范，私信功能已被禁止使用，预计2026年12月11日20:00恢复私信功能。'
            blocked=invoke(556683)
            self.assertTrue(blocked['send_diagnostic']['platform_dm_restricted'])
            self.assertEqual(dm_restriction_status(self.home)['platformCode'],137014)
            self.assertEqual(invoke(556684)['error_type'],'OutboundHeld')
            self.assertEqual(len(sent),7)


if __name__=='__main__': unittest.main()
