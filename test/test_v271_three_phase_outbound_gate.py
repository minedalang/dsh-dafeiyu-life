import json
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import os
import subprocess

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'vendor'/'bilibili-mcp'))
from outbound_action_gate import outbound_reservation, OutboundHeld, outbound_status


class ThreePhaseOutboundSafety(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory(prefix='dev3-outbound-')
        self.home=Path(self.temp.name)
        (self.home/'account-binding.json').write_text(json.dumps({'activeUid':'12345','generation':1,'reviewRequired':False,'restartRequired':False}))
        (self.home/'bili_credential.json').write_text(json.dumps({'dedeuserid':'12345','sessdata':'secret-not-for-logs'}))

    def tearDown(self):
        self.temp.cleanup()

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
        names={'bili_send_message','_coordinated_send','_dm_platform_receipt'}
        funcs=[x for x in tree.body if isinstance(x,(ast.FunctionDef,ast.AsyncFunctionDef)) and x.name in names]
        for fn in funcs: fn.decorator_list=[]
        replies=[{'code':0,'data':{'msg_key':'12345'}},{'code':0,'data':{'msg_key':'invalid'}},{'code':-509},TimeoutError('private error')];sent=[]
        async def send_msg(**kwargs):
            sent.append(kwargs);raw=replies.pop(0)
            if isinstance(raw,Exception): raise raw
            return raw
        env={'json':json,'os':os,'re':re,'Path':Path,'_guard':lambda name:None,'get_cred':lambda:SimpleNamespace(dedeuserid='12345'),'_DUTY_HOME':self.home,'outbound_reservation':outbound_reservation,'session':SimpleNamespace(EventType=SimpleNamespace(TEXT=1),send_msg=send_msg)}
        exec(compile(ast.Module(body=funcs,type_ignores=[]),'production-text-adapter','exec'),env)
        with patch.dict(os.environ,{'BILI_MCP_TOOLS':''}):
            invoke=lambda uid:json.loads(asyncio.run(env['bili_send_message'](uid,'test message')))
            self.assertTrue(invoke(556677)['success'])
            self.assertEqual(invoke(556678)['failure_stage'],'receipt-missing')
            self.assertEqual(invoke(556678)['error_type'],'OutboundHeld');self.assertEqual(len(sent),2)
            self.assertEqual(invoke(556679)['platform_code'],-509)
            self.assertEqual(invoke(556680)['error_type'],'TimeoutError')
            self.assertEqual(outbound_status(self.home)['unresolved'],3)

if __name__=='__main__': unittest.main()
