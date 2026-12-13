import importlib.util,json,sqlite3,tempfile,unittest,os,subprocess,sys
from contextlib import closing
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]

def load(path,name):
    spec=importlib.util.spec_from_file_location(name,path)
    mod=importlib.util.module_from_spec(spec);spec.loader.exec_module(mod);return mod

class V2485Test(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.home=Path(self.temp.name)
        self.meme=load(ROOT/'lib'/'meme-learning-admin.py','meme_learning_admin')
        self.daily=load(ROOT/'lib'/'daily-dynamic-publish.py','daily_dynamic_publish')
        db=self.home/'meme-memory.sqlite3'
        with closing(sqlite3.connect(db)) as c, c:
            c.execute('CREATE TABLE memes(id INTEGER PRIMARY KEY AUTOINCREMENT,key TEXT UNIQUE,name TEXT,aliases TEXT,kind TEXT,meaning TEXT,confidence TEXT,created_at TEXT,updated_at TEXT,review_status TEXT)')
            c.execute('CREATE TABLE meme_sources(meme_id INTEGER,bvid TEXT,evidence_type TEXT,evidence TEXT,noted_at TEXT,PRIMARY KEY(meme_id,bvid))')
            c.execute('CREATE TABLE meme_observations(id INTEGER PRIMARY KEY,name TEXT,bvid TEXT,evidence TEXT,evidence_type TEXT,created_at TEXT,status TEXT DEFAULT "pending",UNIQUE(name,bvid))')
            c.execute('INSERT INTO meme_observations(id,name,bvid,evidence,evidence_type,created_at) VALUES(1,"奶蛙","BV1234567890","奶蛙来了","字幕","2026-10-27")')
            c.execute('INSERT INTO meme_observations(id,name,bvid,evidence,evidence_type,created_at) VALUES(2,"奶蛙","BV0987654321","奶蛙在这里","评论","2026-10-27")')
    def tearDown(self):self.temp.cleanup()
    def test_two_sources_commit(self):
        r=self.meme.operate(self.home,'commit',{'entries':[{'name':'奶蛙','kind':'角色','meaning':'不同视频中出现的网络二创形象，具体背景待核实。','observation_ids':[1,2]}]})
        self.assertEqual(r['created'],1)
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM meme_sources').fetchone()[0],2)
            self.assertEqual(c.execute('SELECT confidence FROM memes').fetchone()[0],'待核实')
    def test_one_source_rejected(self):
        r=self.meme.operate(self.home,'commit',{'entries':[{'name':'奶蛙','kind':'角色','meaning':'不同视频中出现的网络二创形象，具体背景待核实。','observation_ids':[1]}]})
        self.assertEqual(r['created'],0)
        self.assertEqual(r['reviewed'],0)
    def test_wrong_name_or_unknown_ids_rejected(self):
        r=self.meme.operate(self.home,'commit',{'entries':[{'name':'其他','kind':'角色','meaning':'不同视频中出现的网络二创形象，具体背景待核实。','observation_ids':[1,2]},{'name':'奶蛙','kind':'角色','meaning':'不同视频中出现的网络二创形象，具体背景待核实。','observation_ids':[1,99]}]})
        self.assertEqual(r['created'],0)
    def seed_memes(self, count):
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c, c:
            c.executemany('INSERT INTO memes(key,name,meaning,review_status) VALUES(?,?,?,?)',
                [(f'existing-{i}',f'旧条目{i}','真实历史释义','approved') for i in range(count)])
    def commit_with_capacity(self, cap, ids=(1,2)):
        payload={'entries':[{'name':'奶蛙','kind':'角色','meaning':'不同视频中出现的网络二创形象，具体背景待核实。','observation_ids':list(ids)}]}
        result=subprocess.run([sys.executable,str(ROOT/'lib'/'meme-learning-admin.py'),str(self.home),'commit'],
            input=json.dumps(payload),encoding='utf-8',capture_output=True,check=True,timeout=10,
            env={**os.environ,'BILI_MEME_MAX_ENTRIES':str(cap)})
        return json.loads(result.stdout)
    def test_configured_capacity_blocks_new_entry_without_losing_pending_evidence(self):
        self.seed_memes(10)
        r=self.commit_with_capacity(10)
        self.assertEqual((r['created'],r['reviewed']),(0,0))
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM memes').fetchone()[0],10)
            self.assertEqual(c.execute("SELECT COUNT(*) FROM meme_observations WHERE status='pending'").fetchone()[0],2)
        r=self.commit_with_capacity(11)
        self.assertEqual((r['created'],r['reviewed']),(1,2))
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c, c:
            c.execute("INSERT INTO meme_observations(id,name,bvid,evidence,evidence_type,created_at) VALUES(3,'奶蛙','BV1111111111','奶蛙出现','字幕','2026-10-28')")
            c.execute("INSERT INTO meme_observations(id,name,bvid,evidence,evidence_type,created_at) VALUES(4,'奶蛙','BV2222222222','奶蛙出现','评论','2026-10-28')")
        r=self.commit_with_capacity(10,(3,4))
        self.assertEqual((r['created'],r['reviewed']),(0,2))
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM memes').fetchone()[0],11)
            self.assertEqual(c.execute('SELECT COUNT(*) FROM meme_sources').fetchone()[0],4)
    def test_configured_capacity_above_legacy_300_allows_new_entry(self):
        self.seed_memes(300)
        r=self.commit_with_capacity(301)
        self.assertEqual((r['created'],r['reviewed']),(1,2))
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c:
            self.assertEqual(c.execute('SELECT COUNT(*) FROM memes').fetchone()[0],301)
    def test_stale_observation_snapshot_cannot_commit(self):
        rows=self.meme.operate(self.home,'list')['rows']
        entry={'name':'奶蛙','kind':'角色','meaning':'不同视频中出现的网络二创形象，具体背景待核实。','observation_ids':[1,2]}
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c, c:
            c.execute("UPDATE meme_observations SET evidence='新证据' WHERE id=2")
        r=self.meme.operate(self.home,'commit',{'entries':[entry],'observations':rows})
        self.assertEqual((r['created'],r['reviewed']),(0,0))
        self.assertEqual(self.meme.operate(self.home,'list')['pending'],2)
        rows=self.meme.operate(self.home,'list')['rows']
        r=self.meme.operate(self.home,'commit',{'entries':[entry],'observations':rows})
        self.assertEqual((r['created'],r['reviewed']),(1,2))
    def test_list_reports_full_pending_count_without_expanding_model_batch(self):
        with closing(sqlite3.connect(self.home/'meme-memory.sqlite3')) as c, c:
            c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,?,?)",[(f'名称{i}',f'BV{i:010d}','真实标题','标题','2026-12-13') for i in range(90)])
        r=self.meme.operate(self.home,'list')
        self.assertEqual(r['pending'],92);self.assertEqual(len(r['rows']),80)
    def test_dynamic_disabled_no_publish(self):
        self.assertEqual(self.daily.publish(self.home,self.home/'no.json','今天又刷到美食视频，想分享一点感受。',1,False)['status'],'disabled')
        self.assertEqual(self.daily.publish(self.home,self.home/'no.json','今天又刷到美食视频，想分享一点感受。',1,True)['status'],'missing_credentials')

if __name__=='__main__':unittest.main()
