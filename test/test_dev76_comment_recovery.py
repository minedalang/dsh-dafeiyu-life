"""Offline SQLite tests: neither Bilibili nor a model is imported."""
import ast,os,sqlite3,tempfile,unittest
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace
from subprocess import check_output
SRC=Path(__file__).resolve().parents[1]/'vendor/bilibili-mcp/mcp_server.py'
READER=Path(__file__).resolve().parents[1]/'lib/video-owned-ledger-read.py'
BV='BV1abcde1234'
def load(home):
    names={'_action_conn','_record_owned_selection','_comment_review_state','_set_comment_review_state','_comment_review_recovery_eligible','_owned_comment_exists'}
    nodes=[n for n in ast.parse(SRC.read_text(encoding='utf8')).body if isinstance(n,ast.FunctionDef) and n.name in names]
    ns={'sqlite3':sqlite3,'datetime':datetime,'_DUTY_HOME':Path(home),'_ACTION_DB_NAME':'video-actions.sqlite3',
        '_current_account_uid':lambda:'1234567','get_cred':lambda:SimpleNamespace(dedeuserid='1234567'),
        'os':os}
    exec(compile(ast.Module(body=nodes,type_ignores=[]),str(SRC),'exec'),ns)
    return ns
class RecoveryTest(unittest.TestCase):
    def test_pending_is_account_scoped_and_only_past_24h(self):
        with tempfile.TemporaryDirectory() as home:
            ns=load(home);old=os.environ.get('BILI_DUTY_LIFE_ROUND_ID');os.environ['BILI_DUTY_LIFE_ROUND_ID']='a'*24
            try:
                self.assertTrue(ns['_record_owned_selection'](BV))
            finally:
                if old is None: os.environ.pop('BILI_DUTY_LIFE_ROUND_ID',None)
                else: os.environ['BILI_DUTY_LIFE_ROUND_ID']=old
            self.assertTrue(ns['_set_comment_review_state'](BV,'pending'))
            self.assertTrue(ns['_comment_review_recovery_eligible'](BV))
            import json
            snapshot=json.loads(check_output(['python',str(READER),home,'1234567']))
            self.assertEqual(snapshot['rows'][0]['reviewState'],'pending')
            self.assertEqual(json.loads(check_output(['python',str(READER),home,'987654']))['rows'],[])
            self.assertTrue(ns['_set_comment_review_state'](BV,'passed'))
            self.assertFalse(ns['_set_comment_review_state'](BV,'pending'))
            self.assertFalse(ns['_comment_review_recovery_eligible'](BV))
    def test_unknown_send_never_recovers_and_legacy_missing_state_is_unknown(self):
        with tempfile.TemporaryDirectory() as home:
            ns=load(home);ns['_action_conn']().close()
            self.assertEqual(ns['_comment_review_state'](BV),'')
            ns['_set_comment_review_state'](BV,'uncertain')
            self.assertFalse(ns['_set_comment_review_state'](BV,'pending'))
            self.assertFalse(ns['_comment_review_recovery_eligible'](BV))
    def test_recovery_checks_current_account_receipts_and_fails_closed_on_read_error(self):
        with tempfile.TemporaryDirectory() as home:
            ns=load(home)
            self.assertTrue(ns['_record_owned_selection'](BV))
            self.assertTrue(ns['_set_comment_review_state'](BV,'pending'))
            con=ns['_action_conn']()
            try:
                with con:con.execute('INSERT INTO comment_receipts VALUES(?,?,?,?)',('99999',BV,'1','2026-12-06'))
                self.assertTrue(ns['_comment_review_recovery_eligible'](BV))
                with con:con.execute('INSERT INTO comment_receipts VALUES(?,?,?,?)',('1234567',BV,'2','2026-12-06'))
                self.assertFalse(ns['_comment_review_recovery_eligible'](BV))
                with con:con.execute('DROP TABLE comment_receipts')
                self.assertFalse(ns['_comment_review_recovery_eligible'](BV))
            finally:con.close()
    def test_reader_retains_newest_same_day_pending_selection_within_existing_limit(self):
        import json
        with tempfile.TemporaryDirectory() as home:
            ns=load(home);con=ns['_action_conn']()
            now=int(datetime.now().timestamp()*1000);day=datetime.now().strftime('%Y-%m-%d')
            ids=['BV'+str(i).zfill(10) for i in range(2001)]
            try:
                with con:
                    con.executemany('INSERT INTO selected_videos VALUES(?,?,?,?,?,?)',
                        [('1234567',bv,day,'a'*24,'挑中',now-2001+i) for i,bv in enumerate(ids)])
                    con.executemany('INSERT INTO seen_observations VALUES(?,?,?,?,?,?,?)',
                        [('1234567',bv,day,'title '+str(i),'up','挑中',now-2001+i) for i,bv in enumerate(ids)])
                    con.execute('INSERT INTO video_comment_reviews VALUES(?,?,?,?)',('1234567',ids[-1],'pending',now))
                snapshot=json.loads(check_output(['python',str(READER),home,'1234567']))
                self.assertTrue(snapshot['ok']);self.assertEqual(len(snapshot['rows']),2000)
                latest=snapshot['rows'][0]
                self.assertEqual(latest['bvid'],ids[-1]);self.assertEqual(latest['title'],'title 2000')
                self.assertEqual(latest['reviewState'],'pending')
                self.assertEqual(latest['selectedAt'],now-1)
                self.assertNotIn(ids[0],{r['bvid'] for r in snapshot['rows']})
            finally:con.close()
    def test_reader_distinguishes_missing_old_review_table_from_damaged_table(self):
        import json
        with tempfile.TemporaryDirectory() as home:
            ns=load(home)
            self.assertTrue(ns['_record_owned_selection'](BV))
            con=ns['_action_conn']()
            try:
                with con:con.execute('DROP TABLE video_comment_reviews')
                snapshot=json.loads(check_output(['python',str(READER),home,'1234567']))
                self.assertTrue(snapshot['ok'])
                self.assertEqual(snapshot['rows'][0]['reviewState'],'')
                with con:con.execute('CREATE TABLE video_comment_reviews(account TEXT,bvid TEXT)')
                snapshot=json.loads(check_output(['python',str(READER),home,'1234567']))
                self.assertFalse(snapshot['ok'])
                self.assertEqual(snapshot['code'],'selection-ledger-unavailable')
            finally:con.close()
    def test_reader_uses_one_sqlite_snapshot_during_concurrent_settlement(self):
        import importlib.util
        from unittest.mock import patch
        spec=importlib.util.spec_from_file_location('owned_ledger_reader', READER)
        reader=importlib.util.module_from_spec(spec);spec.loader.exec_module(reader)
        with tempfile.TemporaryDirectory() as home:
            ns=load(home)
            self.assertTrue(ns['_record_owned_selection'](BV))
            self.assertTrue(ns['_set_comment_review_state'](BV,'pending'))
            db=Path(home)/'video-actions.sqlite3'
            connect=sqlite3.connect
            with connect(db) as con:con.execute('PRAGMA journal_mode=WAL').fetchone()
            con.close()
            settled=[]
            class InterleavedRead(sqlite3.Connection):
                def execute(self,sql,parameters=()):
                    if 'SELECT bvid,state FROM video_comment_reviews' in sql and not settled:
                        # Commit while the reader is between its receipt and review queries.
                        with connect(db) as writer:
                            writer.execute("UPDATE video_comment_reviews SET state='approved' WHERE account=? AND bvid=?",('1234567',BV))
                            writer.execute('INSERT INTO comment_receipts VALUES(?,?,?,?)',('1234567',BV,'1234567','2026-12-06'))
                        writer.close();settled.append(True)
                    return super().execute(sql,parameters)
            with patch.object(reader.sqlite3,'connect',side_effect=lambda *a,**kw:connect(*a,**kw,factory=InterleavedRead)):
                snapshot=reader.load(home,'1234567')
            self.assertEqual(settled,[True])
            self.assertTrue(snapshot['ok'])
            self.assertEqual(snapshot['rows'][0]['reviewState'],'pending')
            self.assertFalse(snapshot['rows'][0]['delivered'])
            latest=reader.load(home,'1234567')['rows'][0]
            self.assertEqual(latest['reviewState'],'approved')
            self.assertTrue(latest['delivered'])
if __name__=='__main__':unittest.main()
