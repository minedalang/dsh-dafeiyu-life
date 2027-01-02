import sqlite3,pathlib,sys,tempfile,unittest,subprocess,json

SCRIPT=pathlib.Path(__file__).resolve().parents[1]/'lib'/'meme-learning-admin.py'

def call(home,mode,data=None):
    cp=subprocess.run([sys.executable,str(SCRIPT),str(home),mode],input=json.dumps(data,ensure_ascii=False) if data else '',text=True,capture_output=True,timeout=7,check=True)
    return json.loads(cp.stdout)

class V2499MemeEvidence(unittest.TestCase):
    def test_verified_description_at_capacity_only_supports_a_prior_literal_title(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            with sqlite3.connect(pathlib.Path(home)/'meme-memory.sqlite3') as c:
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题','2026')",
                              [(f'旧词{i}',f'BV{i:010d}',f'【旧词{i}】') for i in range(300)])
            def add(n,title,desc):
                return call(home,'observe',{'videos':[{'bvid':f'BV{n:010d}','title':title,'verifiedDescription':desc}]})
            self.assertEqual(add(0,'【旧词0】','旧词0介绍')['upgraded'],0)
            self.assertEqual(add(301,'【全新线索】','全新线索介绍')['added'],0)
            self.assertEqual(add(301,'【旧词0】','不同简介')['added'],0)
            r=add(301,'【旧词0】','旧词0公开系列的创作手记')
            self.assertEqual((r['pending'],r['added'],r['parkedNow']),(300,1,1))
            self.assertEqual(add(301,'【旧词0】','旧词0另一次简介')['added'],0)
            snap=call(home,'list')
            rows=[x for x in snap['rows'] if x['name']=='旧词0']
            self.assertEqual([x['evidence_type'] for x in rows],['标题','核验简介'])
            proposal={'name':'旧词0','kind':'系列','meaning':'不同视频标题与简介都提到的系列，待核实。','observation_ids':[x['id'] for x in rows]}
            r=call(home,'commit',{'entries':[proposal],'observations':rows})
            self.assertEqual((r['created'],r['reviewed']),(1,2))
            self.assertEqual(call(home,'list')['parked'],0)

    def test_supplement_receipt_counts_inserted_sources_not_already_known_bvs(self):
        with tempfile.TemporaryDirectory() as home:
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            def settle(name,nums):
                videos=[{'bvid':f'BV{n:010d}','title':f'【{name}】公开演示'} for n in nums]
                call(home,'observe',{'videos':videos})
                rows=call(home,'list')['rows']
                return call(home,'commit',{'entries':[{'name':name,'kind':'系列',
                    'meaning':'多个视频标题均出现同样的系列名，具体用法仍需核验。',
                    'observation_ids':[r['id'] for r in rows]}],'observations':rows})
            self.assertEqual(settle('原系列',[1,2,3])['created'],1)
            with sqlite3.connect(db) as con:
                con.execute("UPDATE memes SET aliases='另一名,又一名'")
            duplicate=settle('另一名',[1,2,3])
            self.assertEqual((duplicate['reviewed'],duplicate['supplemented'],duplicate['supplementSources']),(3,0,0))
            mixed=settle('又一名',[1,4,5])
            self.assertEqual((mixed['reviewed'],mixed['supplemented'],mixed['supplementSources']),(3,1,2))
            with sqlite3.connect(db) as con:
                self.assertEqual(con.execute('SELECT count(*) FROM meme_sources').fetchone()[0],5)

    def test_full_pool_support_can_restore_an_older_singleton_without_losing_rows(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            original=[(f'待核名称{i}',f'BV{i:010d}',f'【待核名称{i}】') for i in range(300)]
            with sqlite3.connect(db) as c:
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题','2026-01-01')",original)
            add=lambda n,b:call(home,'observe',{'videos':[{'bvid':f'BV{b:010d}','title':f'【待核名称{n}】'}]})
            self.assertEqual(add(0,0)['duplicates'],1)
            self.assertEqual(add(301,301)['parkedNow'],1)
            self.assertEqual(add(0,500)['added'],1)
            self.assertEqual(call(home,'list')['parked'],2)
            self.assertEqual(add(1,501)['added'],1)
            snap=call(home,'list')
            self.assertEqual((snap['pending'],snap['parked']),(300,3))
            self.assertEqual([r['id'] for r in snap['rows'] if r['name']=='待核名称1'],[2,303])
            self.assertEqual(add(0,502)['added'],1)
            snap=call(home,'list')
            ids=[r['id'] for r in snap['rows'] if r['name']=='待核名称0']
            self.assertEqual(len(ids),3)
            data={'entries':[{'name':'待核名称0','observation_ids':ids,'meaning':'三个不同标题提到的名称，具体背景仍需核验。'}]}
            self.assertEqual(call(home,'commit',data)['reviewed'],3)
            self.assertEqual(call(home,'list')['parked'],1)
            self.assertEqual(call(home,'list')['shelf'][0]['name'],'待核名称301')
            hit=add(301,503)
            self.assertEqual((hit['added'],hit['restored']),(1,1))
            self.assertEqual(add(301,503)['duplicates'],1)
            self.assertEqual(len([r for r in call(home,'list')['rows'] if r['name']=='待核名称301']),2)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT name,bvid,evidence FROM meme_observations WHERE id<=300 ORDER BY id").fetchall(),original)
            self.assertEqual(add(0,500)['duplicates'],1)
    def test_no_evictable_title_or_storage_fault_does_not_damage_pool(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'字幕','2026-01-01')",
                              [(f'词名{i}',f'BV{i:010d}','字幕内容') for i in range(300)])
            payload={'videos':[{'bvid':'BV9999999999','title':'【词名1】'}]}
            admitted=call(home,'observe',payload)
            self.assertEqual((admitted['capacityBlocked'],admitted['added'],admitted['pending']),(0,1,301))
            page=call(home,'list')
            self.assertEqual(call(home,'list',{'after':page['nextAfter']})['rows'][0]['bvid'],'BV9999999999')
            payload['videos'][0]['bvid']='BV8888888888'
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT count(*) FROM meme_observations WHERE evidence_type='字幕' AND status='pending'").fetchone()[0],300)
                c.execute("UPDATE meme_observations SET evidence_type='标题',evidence='【词名0】' WHERE id=1")
                c.execute("CREATE TRIGGER fault BEFORE INSERT ON meme_observations BEGIN SELECT RAISE(ABORT,'test'); END")
            self.assertFalse(call(home,'observe',payload)['ok'])
            self.assertEqual(call(home,'list')['capacity']['used'],301)
            self.assertEqual(call(home,'list')['parked'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT COUNT(*) FROM meme_observations").fetchone()[0],301)
    def test_full_pool_protects_known_aliases_and_pages_parked_titles(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                c.execute("INSERT INTO memes(key,name,aliases,meaning,created_at,updated_at) VALUES('原名','原名','线索0','手动资料','2026','2026')")
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题','2026')",
                              [(f'线索{i}',f'BV{i:010d}',f'【线索{i}】') for i in range(300)])
            payload={'videos':[{'bvid':'BV9999999999','title':'【线索５】'}]}
            self.assertEqual(call(home,'observe',payload)['parkedNow'],1)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute('SELECT status FROM meme_observations WHERE id=1').fetchone()[0],'pending')
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at,status) VALUES(?,?,?,'标题','2026','parked-title')",
                              [(f'候选{i}',f'BV{i:010d}','原文') for i in range(299)])
            payload['videos'][0]['bvid']='BV8888888888'
            self.assertEqual(call(home,'observe',payload)['capacityBlocked'],0)
            first=call(home,'list')
            self.assertEqual(first['parked'],301)
            second=call(home,'list',{'after':first['nextAfter']})
            self.assertEqual(len(first['shelf'])+len(second['shelf']),301)
            self.assertEqual(first['available'],601)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute('SELECT status FROM meme_observations WHERE id=1').fetchone()[0],'pending')
                self.assertEqual(c.execute('SELECT COUNT(*) FROM meme_observations').fetchone()[0],601)
    def test_portable_backup_ceiling_rolls_back_all_new_rows(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                c.execute("CREATE TABLE padding(data BLOB)")
                c.execute("CREATE TRIGGER grow AFTER INSERT ON meme_observations BEGIN INSERT INTO padding VALUES(zeroblob(13000000)); END")
            videos=[{'bvid':f'BV{i:010d}','title':'【晴天记录】'} for i in range(2)]
            failed=call(home,'observe',{'videos':videos})
            self.assertFalse(failed['ok'])
            self.assertIn('24 MiB',failed['error'])
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("PRAGMA integrity_check").fetchone()[0],'ok')
                self.assertEqual(c.execute('SELECT count(*) FROM padding').fetchone()[0],0)
                self.assertEqual(c.execute('SELECT count(*) FROM meme_observations').fetchone()[0],0)
                c.execute('DROP TRIGGER grow')
            self.assertEqual(call(home,'observe',{'videos':videos})['added'],2)

    def test_real_selected_title_observations_are_persisted_across_videos(self):
        with tempfile.TemporaryDirectory() as folder:
            home=pathlib.Path(folder)
            data={'videos':[{'bvid':'BV19SJi6VEj1','title':'【奶蛙】二创混剪'},{'bvid':'BV1ab2345678','title':'今天也在看【奶蛙】'}, {'bvid':'BV1cd2345678','title':'【奶蛙】二创混剪'}]}
            result=call(home,'observe',data)
            self.assertEqual(result['added'],3)
            self.assertEqual(call(home,'list')['pending'],3)
            self.assertEqual(call(home,'observe',data)['added'],0)
            ids=[row['id'] for row in call(home,'list')['rows']]
            committed=call(home,'commit',{'entries':[{'name':'奶蛙','kind':'角色','meaning':'两条真实标题都使用了该名称，但具体形象和出处仍待核实。','observation_ids':ids}]})
            self.assertTrue(committed['ok'])
            self.assertEqual(committed['created'],1)
            self.assertEqual(call(home,'list')['pending'],0)
    def test_generic_day_and_column_titles_are_hints_not_knowledge(self):
        with tempfile.TemporaryDirectory() as folder:
            home=pathlib.Path(folder)
            data={'videos':[{'bvid':'BV19SJi6VEj1','title':'【Day 1】主人断我粮'}, {'bvid':'BV1ab2345678','title':'【Day 1】自述'}, {'bvid':'BV1cd2345678','title':'【经验开源】教程'}]}
            data['videos'].extend([{'bvid':'BV1r2HF64Emh','title':'【Day 4.5】观察'},{'bvid':'BV1jgx16WEXs','title':'【Day 10-3】观察'}])
            result=call(home,'observe',data)
            self.assertEqual(result['added'],0)
            self.assertEqual(call(home,'list')['rows'],[])
            db=home/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题','2026-01-01')",
                    [('Day 1',f'BV{i:010d}','【Day 1】普通标题') for i in range(299)]+[('Day9','BV1N6xL6HEsz','【Day9】人类观察日志：一碰到旧东西就刷"爷青回"')])
            self.assertEqual(call(home,'list')['pending'],0)
            committed=call(home,'commit',{'entries':[{'name':'Day 1','kind':'系列','meaning':'仅有同样的序号标题，没有证据证明相同系列','observation_ids':[1,2,3]}]})
            self.assertEqual(committed['created'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT count(*) FROM meme_observations WHERE status='pending'").fetchone()[0],300)
            result=call(home,'observe',{'videos':[{'bvid':'BV1eqx56eEiX','title':'【Day4】账上265块4'}, {'bvid':'BV12AxM6YEEE','title':'【Day8】人类观察【AI全民制作人】'}]})
            self.assertEqual((result['added'],result['recovered']),(1,1))
            self.assertEqual({r['name'] for r in call(home,'list')['rows']},{'爷青回','AI全民制作人'})
            self.assertEqual(call(home,'observe',data)['recovered'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT count(*) FROM meme_observations WHERE status='ignored-title'").fetchone()[0],300)
    def test_capacity_counts_raw_pending_and_reports_blocked_without_dropping_history(self):
        with tempfile.TemporaryDirectory() as home:
            self.assertEqual(call(home,'list')['capacity'],{'used':0,'limit':300,'remaining':300})
            initial=[{'bvid':f'BV{i:010d}','title':'【测试概念】作品'} for i in range(3)]
            self.assertEqual(call(home,'observe',{'videos':initial})['added'],3)
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                c.executemany("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES(?,?,?,'标题','2026-01-01')",
                    [(f'待核名称{i}',f'BV{i+3:010d}','旧标题') for i in range(296)])
            videos=[initial[0],{'bvid':'BV9999999990','title':'【新名称甲】【新名称乙】'}]
            r=call(home,'observe',{'videos':videos})
            self.assertEqual((r['added'],r['duplicates'],r['capacityBlocked']),(1,1,0))
            self.assertEqual(r['parkedNow'],1)
            self.assertEqual(r['capacity'],{'used':300,'limit':300,'remaining':0})
            again=call(home,'observe',{'videos':videos+videos})
            self.assertEqual((again['added'],again['capacityBlocked']),(0,0))
            self.assertEqual(call(home,'list')['capacity']['used'],300)
            rows=[r for r in call(home,'list')['rows'] if r['name']=='测试概念']
            result=call(home,'commit',{'entries':[{'name':'测试概念','kind':'系列','meaning':'三个不同标题都使用这个名称，仍然需要核对。',
                'observation_ids':[r['id'] for r in rows]}],'observations':rows})
            self.assertEqual((result['created'],result['reviewed']),(1,3))
            self.assertEqual(call(home,'list')['capacity']['remaining'],2)
            self.assertEqual(call(home,'observe',{'videos':videos})['added'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT COUNT(*) FROM meme_observations WHERE status='reflected'").fetchone()[0],3)
                self.assertEqual(c.execute("SELECT COUNT(*) FROM meme_sources").fetchone()[0],3)
    def test_capacity_is_actual_even_if_legacy_markers_are_projected_out(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                c.execute("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at) VALUES('Day 1','BV1234567890','旧标题','标题','2026-01-01')")
            before=call(home,'list')
            self.assertEqual(before['pending'],0)
            self.assertEqual(before['capacity'],{'used':1,'limit':300,'remaining':299})
            self.assertEqual(call(home,'list'),before)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT status FROM meme_observations").fetchone()[0],'pending')

    def test_straight_quotes_without_marker(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[{'bvid':'BV1N6xL6HEsz','title':'【Day9】一碰到旧东西就刷"爷青回"'}]})
            self.assertEqual([r['name'] for r in call(home,'list')['rows']],['爷青回'])
    def test_two_title_only_videos_are_insufficient(self):
        with tempfile.TemporaryDirectory() as folder:
            home=pathlib.Path(folder)
            call(home,'observe',{'videos':[{'bvid':'BV19SJi6VEj1','title':'【奶蛙】视频一'}, {'bvid':'BV1ab2345678','title':'【奶蛙】视频二'}]})
            ids=[x['id'] for x in call(home,'list')['rows']]
            committed=call(home,'commit',{'entries':[{'name':'奶蛙','kind':'角色','meaning':'两个视频标题都出现该名称，但未核实细节','observation_ids':ids}]})
            self.assertEqual(committed['created'],0)
    def test_title_is_not_visual_proof_and_invalid_bv_rejected(self):
        with tempfile.TemporaryDirectory() as folder:
            result=call(folder,'observe',{'videos':[{'bvid':'BVbad','title':'【奶蛙】'},{'bvid':'BV19SJi6VEj1','title':'【教程】普通教程'},{'bvid':'BV1ab2345678','title':'https://secret.example 【密码】'}]})
            self.assertEqual(result['added'],0)
    def test_cross_video_evidence_after_first_80_rows_can_be_reviewed(self):
        with tempfile.TemporaryDirectory() as folder:
            videos=[{'bvid':f'BV{i:010d}','title':f'【旧观察词{i+1}】旧观察'} for i in range(81)]
            videos.extend({'bvid':f'BV{i:010d}','title':'【柠檬兔】不同作品标题'} for i in range(81,84))
            for i in range(0,len(videos),15):
                call(folder,'observe',{'videos':videos[i:i+15]})
            result=call(folder,'list')
            self.assertEqual(len(result['rows']),84)
            rows=[r for r in result['rows'] if r['name']=='柠檬兔']
            self.assertEqual(len(rows),3)
            result=call(folder,'commit',{'entries':[{'name':'柠檬兔','kind':'角色','meaning':'三个公开标题同名，具体形象仍需核实。','observation_ids':[r['id'] for r in rows]}],'observations':rows})
            self.assertEqual(result['created'],1)
            self.assertEqual(result['reviewed'],3)
            self.assertEqual(call(folder,'list')['pending'],81)
    def test_literal_terms_ambiguity_aliases_and_rejections(self):
        with tempfile.TemporaryDirectory() as home:
            def item(n,name):
                return dict(bvid=f'BV{n:010d}',title=name,hint=name,discussionTerm=True)
            self.assertEqual(call(home,'observe',{'videos':[item(1,'Ｍoo'),item(1,'moo'),item(2,'moo'),item(3,'Moo'),
                dict(bvid='BV1234567890',title='并未出现',hint='捏造词') ]})['added'],3)
            rows=call(home,'list')['rows']
            e=dict(name='moo',kind='角色',meaning='三次讨论都出现这个短语，尚不确定具体出处',observation_ids=[r['id'] for r in rows])
            def apply(*entries):
                return call(home,'commit',dict(entries=entries,observations=rows))
            self.assertEqual(apply(e,dict(e,kind='梗'))['reviewed'],0)
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as con:
                con.execute("INSERT INTO memes(key,name,aliases,kind,meaning,created_at,updated_at,review_status) VALUES('旧称','旧称','别称、MOO','角色','原始意思','a','b','rejected')")
            self.assertNotIn('existingKind',call(home,'list')['rows'][0])
            self.assertEqual(apply(e)['reviewed'],0)
            with sqlite3.connect(db) as con:
                con.execute("UPDATE memes SET review_status='approved'")
            visible=call(home,'list')['rows']
            self.assertEqual([r['existingKind'] for r in visible],['角色']*3)
            self.assertNotIn('原始意思',str(visible))
            self.assertNotIn('旧称',str(visible))
            self.assertEqual(apply(dict(e,kind='梗'))['reviewed'],0)
            self.assertEqual(apply(e)['reviewed'],3)
            with sqlite3.connect(db) as con:
                self.assertEqual(con.execute('SELECT meaning FROM memes').fetchall(),[('原始意思',)])
                self.assertEqual(con.execute('SELECT count(*) FROM meme_sources').fetchone()[0],3)
    def test_duplicate_archive_is_reversible_and_ambiguous_senses_survive(self):
        with tempfile.TemporaryDirectory() as home:
            call(home,'observe',{'videos':[]})
            db=pathlib.Path(home)/'meme-memory.sqlite3'
            with sqlite3.connect(db) as c:
                for i,name in enumerate(['Ｍoon','Moon','星星Ａ','星星A'],1):
                    meaning='早期标题反复出现的系列名称，仍待核实。'+('另一个版本' if i==4 else '')
                    c.execute("INSERT INTO memes(id,key,name,kind,meaning,created_at,updated_at) VALUES(?,?,?,'系列',?,'t','t')",(i,name.lower(),name,meaning))
                    for n in range(3):
                        bv=f'BV{i:09d}{n}'
                        c.execute("INSERT INTO meme_sources VALUES(?,?,'标题',?,'t')",(i,bv,name))
                        c.execute("INSERT INTO meme_observations(name,bvid,evidence,evidence_type,created_at,status) VALUES(?,?,?,'标题','t','reflected')",(name,bv,name))
            self.assertEqual(call(home,'observe',{'videos':[]})['merged'],1)
            self.assertEqual(call(home,'observe',{'videos':[]})['merged'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT id FROM memes WHERE review_status='approved' ORDER BY id").fetchall(),[(1,),(3,),(4,)])
                self.assertEqual(c.execute('SELECT count(*) FROM meme_sources WHERE meme_id=1').fetchone()[0],6)
                self.assertEqual(c.execute('SELECT count(*) FROM meme_sources WHERE meme_id=2').fetchone()[0],3)
            result=subprocess.check_output([sys.executable,str(SCRIPT.with_name('meme-memory-admin.py')),home,'review',json.dumps({'id':2,'status':'approved'})])
            self.assertTrue(json.loads(result)['ok'])
            self.assertEqual(call(home,'observe',{'videos':[]})['merged'],0)
            with sqlite3.connect(db) as c:
                self.assertEqual(c.execute("SELECT count(*) FROM memes WHERE review_status='approved'").fetchone()[0],4)

if __name__=='__main__':unittest.main()
