"""Meme approval/migration/edit cycles without Bilibili access."""
import importlib.util, json, os, sqlite3, subprocess, sys, tempfile, unittest
from datetime import datetime
from contextlib import closing
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
SCRIPT=ROOT/'lib/meme-memory-admin.py'
class MemeAdminTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.addCleanup(self.tmp.cleanup)
        self.home=Path(self.tmp.name);self.db=self.home/'meme-memory.sqlite3'
        self.conn=sqlite3.connect(str(self.db));self.conn.execute('''CREATE TABLE memes (
          id INTEGER PRIMARY KEY AUTOINCREMENT,key TEXT UNIQUE NOT NULL,name TEXT NOT NULL,aliases TEXT NOT NULL DEFAULT '',
          kind TEXT NOT NULL DEFAULT '梗',meaning TEXT NOT NULL,confidence TEXT NOT NULL DEFAULT '待核实',
          created_at TEXT NOT NULL,updated_at TEXT NOT NULL)''')
        self.conn.execute('''CREATE TABLE meme_sources (meme_id INTEGER,bvid TEXT,evidence_type TEXT,evidence TEXT,noted_at TEXT,PRIMARY KEY(meme_id,bvid))''')
        self.conn.execute("INSERT INTO memes(key,name,aliases,kind,meaning,confidence,created_at,updated_at) VALUES ('奶蛙','奶蛙','奶娃','角色','人物造型不明','待核实','t','t')")
        self.conn.execute("INSERT INTO meme_sources VALUES (1,'BV1pXHK6mE6z','字幕','奶蛙','t')")
        self.conn.commit();self.conn.close()
    def call(self,action,value):
        x=json.loads(subprocess.check_output([sys.executable,str(SCRIPT),str(self.home),action,json.dumps(value,ensure_ascii=False) if isinstance(value,dict) else str(value)]))
        return x
    def test_one_home_and_full_editor(self):
        self.assertTrue(self.call('add',dict(name='圈内玩笑',kind='梗',meaning='文字依据',confidence='待核实'))['ok'])
        self.assertTrue(self.call('add',dict(name='系列漫画',kind='系列',meaning='漫画作品',confidence='待核实'))['ok'])
        def view(key):
            return {e['name'] for e in self.call('catalog',{'view':key})['entries']}
        self.assertEqual(view('roles'),{'奶蛙'})
        self.assertEqual(view('culture'),{'圈内玩笑'})
        self.assertEqual(view('works'),{'系列漫画'})
        self.assertEqual(view('all'),{'系列漫画','奶蛙','圈内玩笑'})
        self.call('review',{'id':1,'status':'rejected'})
        self.assertNotIn('奶蛙',view('roles'))
        self.assertIn('奶蛙',view('all'))
    def test_legacy_upgrades_to_approved_without_loss(self):
        a=self.call('list','')
        self.assertTrue(a['ok']);self.assertEqual(a['counts']['approved'],1)
        self.assertEqual(a['entries'][0]['sources'][0]['bvid'],'BV1pXHK6mE6z')
    def test_review_reject_approve_and_edit(self):
        self.assertEqual(self.call('review',{'id':1,'status':'rejected'})['status'],'rejected')
        self.assertEqual(self.call('review',{'id':1,'status':'approved'})['status'],'approved')
        p={'id':1,'name':'奶蛙二创','aliases':'奶娃','meaning':'修正后的解释','kind':'角色','confidence':'有文字依据'}
        self.assertTrue(self.call('edit',p)['updated'])
        row=self.call('list','奶蛙二创')['entries'][0]
        self.assertEqual(row['meaning'],'修正后的解释');self.assertEqual(len(row['sources']),1)
        self.assertEqual(row['review_status'],'approved')
    def test_secret_or_duplicate_name_edit_blocked(self):
        x={'id':1,'name':'奶蛙','aliases':'','meaning':'cookie=secret','kind':'梗','confidence':'待核实'}
        self.assertFalse(self.call('edit',x)['ok'])
        self.assertEqual(self.call('list','')['entries'][0]['meaning'],'人物造型不明')
        self.assertFalse(self.call('review',{'id':1,'status':'invalid'})['ok'])
    def test_json_is_utf8_readable_even_with_legacy_windows_output_codepage(self):
        # The CP936 stdout previously produced bytes that json.loads cannot read as UTF-8.
        env={**os.environ,'PYTHONIOENCODING':'cp936'}
        raw=subprocess.check_output([sys.executable,str(SCRIPT),str(self.home),'list',''],env=env)
        data=json.loads(raw)
        self.assertEqual(data['entries'][0]['name'],'奶蛙')
        self.assertEqual(data['entries'][0]['meaning'],'人物造型不明')

    def test_delete_source_and_meme(self):
        self.assertTrue(self.call('delete',1)['deleted'])
        self.assertEqual(self.call('list','')['total'],0)
        with closing(sqlite3.connect(self.db)) as conn:
            self.assertEqual(conn.execute('SELECT COUNT(*) FROM meme_sources').fetchone()[0],0)
