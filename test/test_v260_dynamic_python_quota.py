"""Publishing gate: real SQLite quota reservation, fake HTTP only; no B站 network."""
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('daily_dynamic_publish', ROOT / 'lib/daily-dynamic-publish.py')
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)

class FakeReply:
    def __enter__(self): return self
    def __exit__(self, *args): return False
    def read(self): return json.dumps({'code': 0, 'data': {'dyn_id_str': 'fake-only'}}).encode('utf8')

class QuotaSafetyTests(unittest.TestCase):
    def test_configured_limit_and_text_length_match_js(self):
        with tempfile.TemporaryDirectory() as temp:
            home = Path(temp)
            cred = home / 'bili_credential.json'
            cred.write_text(json.dumps({'bili_jct':'dummy', 'sessdata':'dummy'}), encoding='utf8')
            calls=[]
            def fake_urlopen(req, timeout=0):
                calls.append((req.full_url,timeout))
                return FakeReply()
            with patch.object(MODULE.urllib.request, 'urlopen', side_effect=fake_urlopen):
                # A 20-char draft was previously accepted by JS but rejected by Python.
                text = '这是鱼鱼的日常小动态呀，今天还挺开心的。'
                self.assertTrue(15 <= len(text) < 25)
                self.assertEqual(MODULE.publish(home,cred,text,2,True)['status'],'api_accepted_unverified')
                self.assertEqual(MODULE.publish(home,cred,text,2,True)['status'],'api_accepted_unverified')
                self.assertEqual(MODULE.publish(home,cred,text,2,True)['status'],'daily_limit')
                self.assertEqual(len(calls),2)
                # Lowering cap after two reservations does not reset the SQLite ledger.
                self.assertEqual(MODULE.publish(home,cred,text,1,True)['status'],'daily_limit')
                self.assertEqual(MODULE.publish(home,cred,text,0,True)['status'],'daily_limit')
                self.assertEqual(len(calls),2)

    def test_disabled_and_missing_credentials_never_send(self):
        with tempfile.TemporaryDirectory() as temp:
            home=Path(temp);cred=home/'missing.json'
            with patch.object(MODULE.urllib.request,'urlopen',side_effect=AssertionError('must not contact B站')):
                self.assertEqual(MODULE.publish(home,cred,'有真实经历支撑的合适动态内容哈哈哈哈哈哈',5,True)['status'],'missing_credentials')
                self.assertEqual(MODULE.publish(home,cred,'有真实经历支撑的合适动态内容哈哈哈哈哈哈',5,False)['status'],'disabled')

    def test_symlink_credential_rejected_before_reservation_or_network(self):
        with tempfile.TemporaryDirectory() as temp:
            home=Path(temp); target=home/'other-account.json'; cred=home/'bili_credential.json'
            target.write_text(json.dumps({'bili_jct':'dummy','sessdata':'dummy'}),encoding='utf8')
            try:
                cred.symlink_to(target)
            except OSError as exc:
                if getattr(exc,'winerror',None)==1314:
                    self.skipTest('Windows needs permission to create a test symlink')
                raise
            with patch.object(MODULE.urllib.request,'urlopen',return_value=FakeReply()) as network:
                result=MODULE.publish(home,cred,'这是鱼鱼的日常小动态呀，今天还挺开心的。',2,True)
                self.assertEqual(result['status'],'missing_credentials')
                network.assert_not_called()
            self.assertFalse((home/'daily-dynamic'/'publish-quota.sqlite3').exists())

    def test_pause_or_outbound_test_enabled_during_quota_reservation_never_posts(self):
        for marker, expected in [('.bili-duty-paused','disabled'),('.bili-duty-outbound-test','outbound-test-blocked')]:
            with self.subTest(marker=marker), tempfile.TemporaryDirectory() as temp:
                home=Path(temp);cred=home/'bili_credential.json'
                cred.write_text(json.dumps({'bili_jct':'dummy','sessdata':'dummy'}),encoding='utf8')
                original=MODULE.urllib.request.Request
                def prepare(*args,**kwargs):
                    # The real SQLite reservation has completed, but the HTTP request has not begun.
                    (home/marker).touch()
                    return original(*args,**kwargs)
                with patch.object(MODULE.urllib.request,'Request',side_effect=prepare), patch.object(MODULE.urllib.request,'urlopen') as network:
                    r=MODULE.publish(home,cred,'这是鱼鱼的日常小动态呀，今天还挺开心的。',2,True)
                    self.assertEqual(r['status'],expected);network.assert_not_called()
                with MODULE.closing(MODULE.sqlite3.connect(home/'daily-dynamic'/'publish-quota.sqlite3')) as db:
                    self.assertEqual(db.execute('SELECT COUNT(*) FROM attempts').fetchone()[0],1)

if __name__=='__main__': unittest.main()
