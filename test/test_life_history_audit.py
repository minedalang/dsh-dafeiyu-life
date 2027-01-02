import hashlib
import json
import sqlite3
from datetime import datetime
from pathlib import Path
import runpy
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZipFile, BadZipFile

audit = runpy.run_path(str(Path(__file__).parents[1]/'tools'/'life-history-audit.py'))['audit']


class LifeHistoryTest(unittest.TestCase):
    def test_short_session_block_and_study_receipts_are_distinct(self):
        coverage=runpy.run_path(str(Path(__file__).parents[1]/'tools'/'life-history-audit.py'))['trace_version_coverage']
        blocked=dict(type='blocked',code='planner-ledger-busy')
        tool=dict(type='context-evidence',kind='study-tool',code='write',text='secret')
        old='2.8.8-dev.87'
        new='2.8.8-dev.88'
        result=coverage([dict(pluginVersion=old,steps=[blocked,blocked]),
                         dict(pluginVersion=new,flowVersion=1,steps=[dict(type='model-input')],
                              continuityTail=[dict(tool,kind='study-request'),tool,dict(tool,code='secret')])])
        self.assertEqual(result[old]['affectedTraces'],{'blocked/planner-ledger-busy':1})
        self.assertEqual(result[new]['affectedTraces'],{'model-input':1,'study-request/write':1,'study-tool/write':1})
        self.assertNotIn('secret',json.dumps(result))

    def test_private_creative_evidence(self):
        coverage=runpy.run_path(str(Path(__file__).parents[1]/'tools'/'life-history-audit.py'))['trace_version_coverage']
        events=['study-coverage/menuPending','study-coverage/menuReady','study-coverage/menuResearch','study-coverage/skillShown',
                'study-direction/evidence-needed','study-direction/inquiry-needed','study-direction/picked-skill','study-direction/picked-research',
                'study-selection/native-saved','study-selection/native-not-saved','study-coverage/native-offered','study-coverage/native-files','study-coverage/native-pending','study-direction/related-offered','study-direction/related-picked',
                'study-composition/plot-saved','study-composition/plot-adapted','study-direction/compact','study-composition/plot-retired','study-composition/art-saved','study-composition/art-existing','study-composition/art-unavailable','study-composition/python-mismatch','study-composition/workspace-saved','study-composition/native-ready','study-composition/native-unverified','study-composition/native-program-error','study-composition/native-cancelled',
                'study-outcome/file-retry','study-outcome/file-passed','study-outcome/file-rechecked',
                'study-outcome/file-transfer','study-outcome/file-unchecked']
        rows=[dict(type='context-evidence',kind=k,code=c,text='secret') for k,c in
              (s.split('/') for s in events+['study-composition/secret'])]
        result=coverage([dict(steps=rows,state='finished')])
        self.assertEqual(result['unknown']['events'],dict.fromkeys(events,1))
        self.assertNotIn('secret',json.dumps(result))

    def test_prompt_usage_partitions_valid_parts_without_repeating_the_tail(self):
        usage=runpy.run_path(str(Path(__file__).parents[1]/'tools'/'life-history-audit.py'))['prompt_usage']
        b=dict(voice=1,material=2,study=3,skills=4,menu=0,selection=0,other=1,target=10,text='secret')
        item=dict(type='model-input',modelScene='life-motivation',inputChars=11,budget=b)
        result=usage([dict(flowVersion=1,pluginVersion='2.8.8-dev.50',steps=[item],
            continuityTail=[dict(item,inputChars=15)],choiceSummary=[item]),
            dict(steps=[dict(item,modelScene='secret'),dict(item,budget=None),dict(item,inputChars=True)])])
        self.assertNotIn('secret',json.dumps(result))
        self.assertEqual(result['unknown']['life-motivation']['measured'],0)
        r=result['2.8.8-dev.50']['life-motivation']
        self.assertEqual((r['n'],r['p95'],r['measured'],r['overTarget']),(2,15,1,1))
        self.assertEqual(r['parts']['skills']['max'],4)

    def test_exported_heads_are_checked_separately_from_device_counts(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'heads.zip'
            scope='a'*16
            base=f'local-workbench/{scope}/'
            heads=[]
            with ZipFile(path,'w') as z:
                for i in range(1,6):
                    body=json.dumps(dict(id=i,scope=scope if i!=4 else 'b'*16,title='private-topic',origin='self',step={'note':'private-note','method':'private-method'},**({'progress':{'attempts':3,'revisions':1}} if i==1 else {}))).encode()
                    digest=hashlib.sha256(body).hexdigest()
                    heads.append(dict(id=i,head=digest))
                    if i!=3:z.writestr(base+('projects/2/' if i==2 else '')+digest+'.json',body if i!=5 else b'{}')
                z.writestr(base+'index.json',json.dumps(dict(scope=scope,study=dict(projects=heads))))
                z.writestr('local-workbench/'+'c'*16+'/index.json','{')
                z.writestr('_diagnostics/life-continuity-diagnostics.json',json.dumps({'skillLearningHeadCoverage':{'readable':5}}))
            result=audit([path])['snapshots'][0]
            self.assertEqual(result['projectCoverage']['readable'],5)
            self.assertEqual(result['archiveHeadIntegrity'],dict(verified=2,missing=1,invalid=2,invalidIndexes=1))
            self.assertEqual(result['verifiedArchiveProjectCoverage'],dict(readable=2,selfProjects=2,practiced=2,attempts=4,missingProgress=1,revisions=1,withWork=0,withMethod=2,withReview=0,transferred=0,withRecognition=0))
            for secret in (digest,scope,'private-topic','private-note','private-method'):self.assertNotIn(secret,json.dumps(result))

    def test_culture_commit_windows_do_not_infer_old_source_counts_or_disclose_text(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            line='跨视频认知：提供线索 23 条，提议 3 项，通过初检 3 项，结算线索 9 条，新建 0 项，修订 0 项，补源 3 项'
            def log(hour,body):return f'2026-12-28T{hour}:00:00+08:00  {body}\n'
            start='大肥鱼 2.8.8-dev.26 统一互动后台已启动'
            with ZipFile(path,'w') as z:
                z.writestr('duty.log.1',log('08',line+'。')+log('09',start)+log('10',line+'。'))
                z.writestr('duty.log',log('11',start)+log('11',line+'，补入来源 6 条。')+
                    log('12',line+'，补入来源 99 条。')+log('13',line+'。private'))
                z.writestr('_diagnostics/live-status-snapshot.json',json.dumps({'pluginVersion':'2.8.8-dev.26','isLive':False}))
            data=audit([path])
            first,second=data['snapshots'][0]['versionWindows']
            self.assertIsNone(first['cultureReceipts']['supplementSources'])
            self.assertEqual(first['cultureReceipts']['runs'],1)
            self.assertEqual(second['cultureReceipts']['supplementSources'],6)
            self.assertEqual(second['cultureReceipts']['reviewed'],9)
            self.assertNotIn('private',json.dumps(data))

    def test_rotated_identical_records_keep_multiplicity_but_overlapping_exports_do_not_double_count(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            row=json.dumps(dict(at='2026-12-28T11:00:00Z',coverage='host-model-call',admitted=True,
                                tokenUsage='host-reported',totalTokens=5))
            filename='model-invocations/'+'b'*16+'.jsonl'
            with ZipFile(path,'w') as z:
                z.writestr(filename+'.old',row)
                z.writestr(filename,row+'\n'+row+'\n{"PRIVATE":')
            result=audit([path,path])
            self.assertEqual(result['usageCoverage']['reports'],3)
            self.assertEqual(result['usageCoverage']['tokens'],15)
            self.assertEqual(result['snapshots'][0]['invalidModelRows'],1)
            self.assertNotIn('PRIVATE',json.dumps(result))

    def test_log_only_window_is_bounded_anonymous_and_never_marks_a_runtime_version(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            starts=['2026-12-28T'+h+':00:00Z 大肥鱼 2.8.8-dev.'+v+' 统一互动后台已启动'
                    for h,v in [('09','20'),('11','21'),('14','23')]]
            def read(extra='',end='2026-12-28T12:00:00Z',runtime=None):
                with ZipFile(path,'w') as z:
                    z.writestr('duty.log','\n'.join(starts)+extra)
                    z.writestr('_diagnostics/export-health.json',json.dumps({'completedAt':end}))
                    if runtime:
                        z.writestr('_diagnostics/live-status-snapshot.json',json.dumps({'pluginVersion':runtime}))
                    z.writestr('model-invocations/'+'e'*16+'.jsonl','\n'.join(json.dumps({
                        'at':'2026-12-28T'+h+':00:00Z','scene':'PRIVATE','coverage':'host-model-call',
                        'admitted':True,'tokenUsage':'not-reported','usageGap':'absent'}) for h in ('10','11','12','13')))
                return audit([path])['snapshots'][0]
            sample=read()
            window=sample['observedLogWindow']
            self.assertFalse(window['runtimeVerified'])
            self.assertEqual(window['logVersion'],'2.8.8-dev.21')
            self.assertEqual(window['scopes'][0]['usage']['usageGaps'],{'absent':2})
            self.assertNotRegex(json.dumps(sample),'eeeeeeee|PRIVATE|runtimeVersion|versionWindows|lastObservedStart')
            self.assertNotIn('observedLogWindow',read(end=None))
            self.assertNotIn('observedLogWindow',read(runtime='2.8.8-dev.22'))
            conflict=read('\n'+starts[1].replace('dev.21','dev.19'),runtime='2.8.8-dev.21')
            self.assertTrue(conflict['startConflict'])
            self.assertNotIn('versionWindows',conflict)


    def test_gap_categories_require_an_admitted_host_record_and_never_echo_raw_fields(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            with ZipFile(path,'w') as z:
                records=[dict(coverage='host-model-call',admitted=value!='denied',usageGap=value,
                              tokenUsage='not-reported',at='2026-12-28T11:00:00Z',scene='memory')
                         for value in ('absent','invalid','no-callback','private-message','denied')]
                z.writestr('model-invocations/'+'a'*16+'.jsonl','\n'.join(map(json.dumps,records)))
            result=audit([path])
            self.assertEqual(result['usageCoverage']['usageGaps'],{'absent':1,'invalid':1,'no-callback':1})
            self.assertIsNone(result['usageCoverage']['tokens'])
            self.assertNotIn('private-message',json.dumps(result))


    def test_reconcile_missing_cost_by_result_without_guessing_or_disclosing(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            row=dict(coverage='host-model-call',admitted=True,scene='interaction',result='completed',
                     tokenUsage='not-reported',at='2026-12-29T10:00:00Z')
            data=[dict(row,usageGap='absent'),dict(row,usageGap='invalid'),
                  dict(row,usageGap='no-callback',result='failed'),row,
                  dict(row,tokenUsage='host-reported',totalTokens=0,result='failed'),
                  dict(row,tokenUsage='host-reported',totalTokens=True),
                  dict(row,tokenUsage='host-reported',totalTokens=2**53),
                  dict(row,scene='PRIVATE',result='PRIVATE',usageGap='PRIVATE'),
                  dict(row,admitted=False),dict(row,admitted=1),dict(row,coverage='PRIVATE')]
            with ZipFile(path,'w') as z:
                name='model-invocations/'+'d'*16+'.jsonl'
                z.writestr(name+'.old',json.dumps(data[0]))
                z.writestr(name,'\n'.join(map(json.dumps,data)))
            result=audit([path,path])
            groups=result['usageReconciliation']
            self.assertEqual(groups,{'interaction':{
                'completed':{'absent':2,'invalid':1,'malformed-report':2,'unclassified':1},
                'failed':{'no-callback':1,'reported':1}},'other':{'unknown':{'unclassified':1}}})
            self.assertEqual(sum(sum(r.values()) for s in groups.values() for r in s.values()),
                             result['usageCoverage']['admitted'])
            self.assertEqual(result['usageCoverage']['tokens'],0)
            self.assertEqual(result['usageCoverage']['failedWithUsage'],1)
            self.assertNotIn('PRIVATE',json.dumps(result))

    def test_paused_evidence_and_reported_usage_are_aggregate_only(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            with ZipFile(path,'w') as z:
                z.writestr('life-memory/candidates.json',json.dumps({'runs':[],'candidates':[
                    {'status':'pending','retryPaused':True,'recoveryRearmed':True,'visibility':'public-event','key':key}
                    for key in ('secret1','secret2','secret3')]}))
                z.writestr('life-memory/episodic.json',json.dumps({'format':'dafeiyu-episodic-sqlite','version':1,'database':'episodic-v1.sqlite3'}))
                db=sqlite3.connect(':memory:')
                db.execute('CREATE TABLE episodic_rows(position,body)')
                for n,key in enumerate(('secret1','secret1','secret2')):
                    db.execute('INSERT INTO episodic_rows VALUES(?,?)',(n,json.dumps({'key':key,'text':'private',
                        'stage':'clear' if n else 'forgotten','visibility':'public-event','kind':'watch'})))
                z.writestr('life-memory/episodic-v1.sqlite3',db.serialize())
                db.close()
                z.writestr('model-invocations/private.jsonl','\n'.join(json.dumps({'admitted':True,'coverage':'host-model-call',
                    'tokenUsage':'host-reported','totalTokens':n,'result':'completed'}) for n in (10,-1,None,True)))
            result=audit([path,path])
            self.assertEqual(result['retainedHostUsage'],{'reported':1,'unreported':3,'reportedTokens':10})
            sample=result['snapshots'][0]
            self.assertEqual(sample['pausedAlreadyRearmed'],3)
            self.assertEqual(sample['pausedSnapshot'],{'readable':True,'publicPointers':3,'clearPublic':1,'otherMatch':1,'unmatched':1})
            self.assertNotIn('secret',json.dumps(result))
            self.assertNotIn('"private"',json.dumps(result))

    def test_batch_window_and_bad_db(self):
        with TemporaryDirectory() as root:
            path = Path(root)/'logs.zip'
            with ZipFile(path,'w') as z:
                z.writestr('duty.log','2026-12-27T22:58:48+08:00  大肥鱼 2.8.8-dev.10 统一互动后台已启动')
                z.writestr('_diagnostics/live-status-snapshot.json',json.dumps({'pluginVersion':'2.8.8-dev.10'}))
                z.writestr('life-memory/candidates.json',json.dumps({'runs':[
                    {'at':1,'diagnosis':'technical-failure'}, {'at':1798416583778,'diagnosis':'model-no-insight','modelInput':8}],
                    'candidates':[]}))
                z.writestr('meme-memory.sqlite3',b'bad database')
                z.writestr('_diagnostics/life-continuity-diagnostics.json',json.dumps({
                    'privateEvidenceOccurrences':{'study-decision/decision-format':1,'local-practice/invalid':2,'private':9}}))
            sample=audit([path])['snapshots'][0]
            self.assertEqual(sample['reflectionSinceStart'],{'runs':1,'noProposal':1,'technicalFailures':0,'modelInput':8})
            self.assertEqual(sample['studyEvidence'],{'study-decision/decision-format':1,'local-practice/invalid':2})
            self.assertNotIn('private',json.dumps(sample))

    def test_current_version_window_includes_restarts_but_not_previous_version(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'logs.zip'
            ts=lambda h:int(datetime.fromisoformat(f'2026-12-28T{h}:00:00+08:00').timestamp()*1000)
            with ZipFile(path,'w') as z:
                z.writestr('duty.log','\n'.join(f'2026-12-28T{h}:00:00+08:00  大肥鱼 {v} 统一互动后台已启动'
                    for h,v in [('07','2.8.8-dev.14'),('08','2.8.8-dev.10'),('10','2.8.8-dev.14'),('12','2.8.8-dev.14')]))
                z.writestr('_diagnostics/live-status-snapshot.json',json.dumps({'pluginVersion':'2.8.8-dev.14','isLive':False}))
                z.writestr('life-memory/candidates.json',json.dumps({'runs':[
                    {'at':ts('09'),'diagnosis':'technical-failure'},
                    {'at':ts('11'),'diagnosis':'model-no-insight','modelInput':8,'recoveryRearmed':1},
                    {'at':ts('13'),'diagnosis':'model-no-insight','modelInput':11,'recoveryRearmed':2}], 'candidates':[]}))
                z.writestr('life-decision-traces/hidden.json',json.dumps({'id':'private','at':ts('09'),'steps':[
                    {'at':ts('09'),'kind':'study-decision','code':'not-saved'},
                    {'at':ts('11'),'kind':'study-decision','code':'accept'},
                    {'at':ts('13'),'kind':'local-practice','code':'saved'},
                    {'at':ts('13'),'kind':'local-practice','code':'unchanged'},
                    {'at':ts('13'),'kind':'local-practice','code':'hidden-private'}]}))
                db=sqlite3.connect(':memory:')
                db.execute('CREATE TABLE meme_observations (name,bvid,status,created_at)')
                z.writestr('life-shared-bili-links/hidden.json',json.dumps({'items':[
                    {'senderRole':'public','ref':{'kind':'video'},'title':'private'},
                    {'senderRole':'owner','ref':{'kind':'video'},'parentId':'hidden'}]}))
                db.execute('CREATE TABLE meme_learning_history (action,previous)')
                db.execute("INSERT INTO meme_learning_history VALUES('revise','private')")
                db.execute('CREATE TABLE memes (created_at)')
                db.execute('CREATE TABLE meme_sources (noted_at)')
                db.executemany('INSERT INTO meme_observations VALUES(?,?,?,?)',[
                    ('Ｐrivate','privateBV','pending','2026-12-28T11:00:00+08:00'),
                    ('private','privateBV','pending','2026-12-28T13:00:00+08:00')])
                db.commit()
                z.writestr('meme-memory.sqlite3',db.serialize());db.close()
            result=audit([path])['snapshots'][0]
            self.assertEqual(result['firstObservedStartOfCurrentVersionSequence'],'2026-12-28T10:00:00+08:00')
            self.assertEqual(result['reflectionSinceStart']['runs'],1)
            self.assertEqual(result['reflectionSinceVersionStart'],{'runs':2,'noProposal':2,'technicalFailures':0,'modelInput':19,'recoveryRearmed':3})
            self.assertEqual(result['retainedStudyEvidenceSinceVersionStart'],{'study-decision/accept':1,'local-practice/saved':1,'local-practice/unchanged':1})
            self.assertEqual(result['storedVideoMaterials'],{'public':1,'ownerOrFriend':0})
            self.assertEqual(result['culture']['retainedRevisions'],1)
            self.assertEqual(result['culture']['rawDuplicateNameVideoRows'],1)
            self.assertEqual(result['culture']['rawSingleVideoGroups'],1)
            self.assertEqual(result['culture']['observationsSinceVersionStart'],2)
            self.assertNotRegex(json.dumps(result),'private|hidden')

    def test_overlap_rotation_and_partial_evidence(self):
        with TemporaryDirectory() as root:
            files = [Path(root)/name for name in ('a.zip','b.zip')]
            for i, path in enumerate(files):
                with ZipFile(path,'w') as z:
                    raw = json.dumps({'id':'hidden','recordedAt':'2026-12-25T12:00:00Z',
                                      'event':{'kind':'watch','text':'private'}})
                    z.writestr('life-memory/archive/a.jsonl',raw)
                    z.writestr('life-agent-events/hidden.json',json.dumps({'timeline':[
                        {'at':1,'action':'browse_home'}, {'at':2,'action':'private'}]}))
                    z.writestr('life-decision-traces/scope/file.json',json.dumps({
                        'id':'hidden','at':1,'state':'finished' if i else 'running'}))
                    z.writestr('model-invocations/hidden.jsonl'+('.old' if i else ''),
                               json.dumps({'scene':'reflection','result':'failed'}))
                    z.writestr('life-episode-sessions/scope.json', json.dumps(
                        {'events':[{'at':k,'type':'decision'} for k in (i,i+1)]}))
                    for name, key, state in [('a','hidden','executing'), ('b','private','executing'),
                                             ('c','hidden','platform-confirmed')]:
                        z.writestr('outbound-action-executions/'+name+'.json', json.dumps({
                            'id':key, 'state':state, 'scopeHash':'hidden'}))
                    z.writestr('read-action-executions/'+str(i)+'.json',json.dumps({
                        'id':'hidden','state':'tool-returned' if i else 'tool-rejected'}))
                    z.writestr('life-episodes/a.json', json.dumps({'episodes':[
                        {'id':'hidden','kind':'exploration','status':'completed' if i else 'active'}]}))
                    z.writestr('life-memory/candidates.json',json.dumps({'runs':[
                        {'at':1,'status':'error','diagnosis':'technical-failure','error':'大肥鱼已暂停，不生成互动回复'}],
                        'candidates':[]}))
            out = audit(reversed(files))
            self.assertEqual(out['readRecords'],{'tool-returned':1,'tool-rejected':1})
            self.assertEqual(out['writeExecutions'],{'platform-confirmed':1,'no-terminal-observed':1})
            self.assertEqual(out['episodeLastObserved'],{'completed':1})
            self.assertEqual(out['archiveEvents'],1)
            self.assertEqual(out['episodeEvents'],{'decision':3})
            self.assertEqual(out['traces'],{'finished':1})
            self.assertEqual(out['modelFailures'],1)
            self.assertEqual(out['timeline'],2)
            self.assertEqual(out['pausedErrors'],1)
            self.assertEqual(out['snapshots'][0]['skillLearningIndexes'],0)
            self.assertNotRegex(json.dumps(out),'private|hidden')

    def test_study_decisions_and_entries_stay_separate(self):
        with TemporaryDirectory() as root:
            path = Path(root)/'receipts.zip'
            with ZipFile(path,'w') as z:
                z.writestr('_diagnostics/life-continuity-diagnostics.json',json.dumps({
                    'skillLearningHeadCoverage':{'selfProjects':1,'attempts':2,'revisions':1,
                        'checkedText':1,'failedTextCheck':0,'missingProgress':0,'private':1},
                    'privateEvidenceOccurrences':{'study-memory/created':1,'study-memory/private':1,
                        'study-motivation/roleLeads':1,'study-coverage/quiz':1,'study-window/no-study-draft':1,
                        'study-entry/rethink':1,'study-entry/reframe':2,'study-composition/pixels-saved':1,'study-processing/compute-integer':1,'study-selection/locate-saved':1,'study-outcome/cross-day-practice':1,'study-outcome/PRIVATE':1,'study-decision/accept':1,'study-entry/prepare':1,
                        'study-processing/saved':2,'study-processing/preview':1,'study-processing/cancelled':1,'study-processing/PRIVATE':1,'study-entry/learn':True,'study-decision/private':2,'study-window/recognition-only':3,
                        'local-practice/unchanged':2,'local-practice/review-existing':1,'local-practice/considering':3}}))
            sample = audit([path])['snapshots'][0]
            self.assertEqual(sample['projectCoverage'],{'selfProjects':1,'attempts':2,'revisions':1,
                'checkedText':1,'failedTextCheck':0,'missingProgress':0})
            self.assertEqual(sample['studyEvidence'],{'study-processing/saved':2,'study-processing/preview':1,'study-processing/cancelled':1,'study-memory/created':1,'study-decision/accept':1,
                'study-entry/prepare':1,'study-window/recognition-only':3,
                'study-motivation/roleLeads':1,'study-coverage/quiz':1,'study-window/no-study-draft':1,
                'study-entry/rethink':1,'study-entry/reframe':2,'study-composition/pixels-saved':1,'study-processing/compute-integer':1,'study-selection/locate-saved':1,'study-outcome/cross-day-practice':1,
                'local-practice/unchanged':2,'local-practice/review-existing':1,'local-practice/considering':3})

    def test_video_links_and_sticker_claims_do_not_print_content(self):
        with TemporaryDirectory() as root:
            path = Path(root)/'evidence.zip'
            with ZipFile(path,'w') as z:
                z.writestr('duty.log','视频课题关联 session linked\n视频课题关联 life ambiguous\n视频课题关联 life private\n')
                z.writestr('main-session-memory.json',json.dumps({'history':[],'queue':[],
                    'ownerChatAttempts':[{'stickerPrepared':True,'status':'queued','text':'private'}]}))
                z.writestr('_diagnostics/life-continuity-diagnostics.json',json.dumps({
                    'skillLearningHeadCoverage':{'linkedSessionFrames':1,'withFrames':1,'private':1}}))
            sample = audit([path])['snapshots'][0]
            self.assertEqual(sample['projectCoverage'],{'linkedSessionFrames':1,'withFrames':1})
            self.assertEqual(sample['videoStudyOutcomes'],{'session/linked':1,'life/ambiguous':1})
            self.assertEqual(sample['stickerAttempts'],{'queued':1})
            self.assertNotIn('private',json.dumps(sample))

    def test_invalid_zip_is_not_an_empty_history(self):
        with TemporaryDirectory() as root:
            path = Path(root)/'a.zip'
            path.write_bytes(b'broken')
            with self.assertRaises(BadZipFile):
                audit([path])

    def test_private_thought_coverage_and_legacy_skill_data_do_not_print_text(self):
        with TemporaryDirectory() as root:
            path = Path(root)/'private.zip'
            with ZipFile(path,'w') as z:
                z.writestr('_diagnostics/instant-thought-text-evidence.json', json.dumps({
                    'sourceState':'present','availableRows':2,'observedTraceRefs':3,'matchedTraceRefs':1,
                    'rows':[{'text':'DO NOT PRINT','ref':'PRIVATE_REF'}]}))
                z.writestr('_diagnostics/life-continuity-diagnostics.json', json.dumps({
                    'workbenchHeadCoverage':{'listed':4,'readable':3,'withDrawing':0},
                    'drawingClaimCoverage':{'prepared/queued':1,'PRIVATE_REF':4}}))
                z.writestr('_diagnostics/live-status-snapshot.json',json.dumps(
                    {'pluginVersion':'2.8.8-dev.2','isLive':False,'secret':'PRIVATE_REF'}))
            result=audit([path])['snapshots'][0]
            self.assertEqual(result['instantThoughtTextCoverage'],{'sourceState':'present','availableRows':2,'observedTraceRefs':3,'matchedTraceRefs':1})
            self.assertEqual(result['projectCoverage'],{'listed':4,'readable':3,'withDrawing':0})
            self.assertEqual(result['drawingClaimCoverage'],{'prepared/queued':1})
            self.assertEqual(result['runtimeVersion'],'2.8.8-dev.2')
            self.assertFalse(result['runtimeIsLive'])
            self.assertNotIn('withPictureObservation',result['projectCoverage'])
            self.assertNotRegex(json.dumps(result),'DO NOT PRINT|PRIVATE_REF')

    def test_focus_counts_do_not_double_count_overlapping_snapshots_or_echo_fields(self):
        with TemporaryDirectory() as root:
            files = [Path(root)/name for name in ('a.zip', 'b.zip')]
            for path in files:
                with ZipFile(path, 'w') as z:
                    z.writestr('life-decision-traces/x/1.json', json.dumps({
                        'id':'private','at':1000,'steps':[
                            {'kind':'instant-thought','code':'not-proposed-carried','reason':'focus-kept'},
                            {'kind':'instant-thought','code':'not-proposed-carried'},
                            {'kind':'instant-thought','code':'accepted','semanticEarlierRef':'private'}]}))
                    z.writestr('_diagnostics/instant-thought-text-evidence.json', json.dumps({
                        'rows':[{'at':ts,'text':'sensitive-body','phase':'untrusted-label'}
                                for ts in [1000, 86401000]]+[None]}))
            result = audit(files)
            self.assertEqual(result['visibleFocusSteps'], {
                'explicitKeep':1,'carryWithoutKeepMarker':1,'released':0,'notRenewed':0,
                'accepted':1,'linkedToEarlierFocus':1})
            self.assertEqual(result['snapshots'][1]['instantThoughtTextStats'],
                             {'readable':2,'extraExactCopies':1,'daysUTC8':2,'phases':{'other':2}})
            self.assertNotRegex(json.dumps(result),'sensitive-body|untrusted-label')

    def test_observed_boot_windows_scope_and_unreported_usage(self):
        import hashlib
        with TemporaryDirectory() as root:
            path=Path(root)/'run.zip'
            iso=lambda h:f'2026-12-28T{h}:00:00+08:00'
            stamp=lambda h:int(datetime.fromisoformat(iso(h)).timestamp()*1000)
            account='a'*16
            scope=hashlib.sha256(account.encode()).hexdigest()[:24]
            with ZipFile(path,'w') as z:
                z.writestr('duty.log','\n'.join(f'{iso(h)} 大肥鱼 2.8.8-dev.{v} 统一互动后台已启动'
                    for h,v in [('07',18),('08',19),('10',19)]))
                z.writestr('_diagnostics/live-status-snapshot.json',json.dumps({
                    'pluginVersion':'2.8.8-dev.19','capturedAt':iso('12'),'isLive':False}))
                z.writestr('life-memory/candidates.json',json.dumps({'runs':[
                    {'at':stamp('12'),'diagnosis':'model-no-insight'},
                    {'at':stamp('13'),'diagnosis':'technical-failure'}], 'candidates':[]}))
                row={'id':'not-for-output','flowVersion':1,'detailTruncated':True,'at':stamp('09'),
                    'steps':[{'at':stamp('09'),'type':'model-choice','code':'valid','thoughtLink':'retained'},
                             {'at':stamp('07'),'kind':'study-entry','code':'research'},
                             {'at':stamp('13'),'kind':'local-practice','code':'saved'}],
                    'continuityTail':[{'at':stamp('09'),'kind':'study-progress','origin':'self','code':'first'},
                                      {'at':stamp('09'),'kind':'study-progress','origin':'SENSITIVE','code':'first'}],
                    'choiceSummary':{'validChoices':100}}
                z.writestr(f'life-decision-traces/{scope}/run.json',json.dumps(row))
                z.writestr('life-decision-traces/'+'f'*24+'/other.json',json.dumps(dict(row,continuityTail=[])))
                z.writestr(f'model-invocations/{account}.jsonl','\n'.join(json.dumps(
                    {'at':iso(h),'scene':'SENSITIVE','result':'failed','coverage':'host-model-call',
                     'admitted':admit,'tokenUsage':'host-reported','totalTokens':tokens})
                    for h,admit,tokens in [('09',True,0),('10',True,13),('11',False,21),('11',True,False),('13',True,100)]))
            report=audit([path])
            one,two=report['snapshots'][0]['versionWindows']
            snapshot=report['snapshots'][0]
            self.assertEqual(snapshot['reflectionSinceStart']['runs'],1)
            self.assertEqual(snapshot['reflectionSinceVersionStart']['technicalFailures'],0)
            self.assertNotIn('local-practice/saved',snapshot['retainedStudyEvidenceSinceVersionStart'])
            self.assertEqual(len(one['scopes']),2)
            primary=next(x for x in one['scopes'] if x['usage']['records'])
            self.assertEqual(primary['validChoices'],1)
            self.assertEqual(primary['study'],{'study-progress/self/first':1})
            self.assertEqual(primary['usage']['tokens'],0)
            self.assertEqual(len(two['scopes']),1)
            self.assertEqual(two['scopes'][0]['usage'],{'records':3,'admitted':2,'notAdmitted':1,
                'unknownAdmission':0,'admittedWithoutUsage':1,'reports':1,'tokens':13,'failedWithUsage':1})
            self.assertNotRegex(json.dumps(report),scope+'|'+account+'|SENSITIVE|not-for-output')

class StudyPathTest(unittest.TestCase):
    def test_direct_study_counts_only_typed_receipts_once_per_trace(self):
        paths = audit.__globals__['study_paths']
        def event(code):
            return dict(type='context-evidence', kind='study-in-life', code=code, at=10)
        rows = [dict(flowVersion=1, steps=[event('offered'),event('offered'),event('proposed')],
                     continuityTail=[event('practiced'),event('work-saved'),event('PRIVATE')]),
                dict(steps=[event('offered'),event('interrupted'),dict(event('practiced'), at=20)]),
                dict(steps=[dict(event('practiced'), type='other')])]
        result = paths(rows, lambda at:at==10)
        self.assertEqual(result['inlineStudyTraces'],{'offered':2,'proposed':1,'interrupted':1,'practiced':1,'work-saved':1})
        self.assertEqual(result['studyTracePaths'],{})

    def test_browse_requires_order_and_never_counts_inline_work(self):
        paths = audit.__globals__['study_paths']
        def trace(*codes):
            return dict(steps=[dict(type='context-evidence', kind='study-direction', code=c, at=10) for c in codes])
        result = paths([trace('picked','opened','browse'),trace('browse','picked','pick-stale','opened'),
                        trace('browse','picked','opened','opened'),trace('private')],lambda at:at==10)
        self.assertEqual(result['privateBrowseTraces'],{'offered':3,'picked':2,'opened':1})
        self.assertNotIn('inlineStudyTraces',result)
        self.assertNotIn('private',str(result['privateBrowseTraces']))

    def test_count_ordered_stages_once_per_trace_and_ignore_untyped_data(self):
        paths = audit.__globals__['study_paths']
        def event(kind, code, **kw):
            return dict(type='context-evidence', kind='study-'+kind, code=code, at=10, **kw)
        menu = event('window','life-menu')
        choose = event('direction','life-focused')
        detail = event('window','offered')
        learn = event('progress','first',origin='self')
        trace = dict(flowVersion=1,steps=[menu,menu,choose],continuityTail=[detail,learn,learn])
        blocked = dict(type='blocked',action='focus_video',at=10,visualStatus='private-string')
        result = paths([trace,dict(steps=[learn,detail,choose,menu,blocked])],lambda t:t==10)
        self.assertEqual(result,dict(studyTracePaths=dict(life=dict(offered=2,focused=1,details=1,practiced=1)),focusBlockedStatus=dict(unknown=1)))

    def test_private_daily_audit_counts_live_and_archived_events_without_duplicate_or_version_guess(self):
        from io import BytesIO
        with TemporaryDirectory() as root:
            path=Path(root)/'archive.zip'
            base='life-decision-traces/'+'b'*24+'/'
            now=int(datetime.fromisoformat('2026-12-30T00:00:00+08:00').timestamp()*1000)
            def step(kind,code,t=now):
                return dict(type='context-evidence',kind=kind,code=code,at=t,text='PRIVATE')
            live=dict(id='a'*36,at=now-1,state='finished',pluginVersion='2.8.8-dev.47',
                      flowVersion=1,steps=[step('study-window','life-menu',now-1)],
                      continuityTail=[step('thought-save-choice','earlier'),step('retained-thought-lifecycle','retained'),
                                      step('instant-thought-relation','origin-offered'),step('instant-thought-relation','origin-offered'),
                                      step('study-outcome','method-transfer'),step('study-window','no-study-draft')])
            old=dict(id='c'*36,at=now-1,state='finished',pluginVersion='PRIVATE',
                     steps=[step('study-window','life-menu')]*2+[step('study-window','PRIVATE')])
            buf=BytesIO()
            with ZipFile(buf,'w') as inner:
                for r in (live,old):
                    inner.writestr(r['id']+'.json',json.dumps(r))
                inner.writestr('f'*36+'.json','{')
            with ZipFile(path,'w') as outer:
                outer.writestr(base+'b'*24+'.zip',buf.getvalue())
                outer.writestr(base+live['id']+'.json',json.dumps(live))
            result=audit([path,path])
            self.assertEqual(result['traces'],{'finished':2})
            sample=result['snapshots'][0]
            self.assertEqual([sample[k] for k in ('additionalArchivedTraces','invalidArchivedTraces','duplicateArchivedTraces')],[1,1,1])
            yesterday,today,unknown=sample['continuityByDay']['daysUTC8']
            self.assertEqual(yesterday['day'],'2026-12-29')
            self.assertEqual(today['events']['retained-thought-lifecycle/retained'],1)
            self.assertEqual(today['events']['study-outcome/method-transfer'],1)
            self.assertEqual(today['events']['instant-thought-relation/origin-offered'],2)
            self.assertEqual(today['affectedTraces']['instant-thought-relation/origin-offered'],1)
            self.assertEqual(unknown['version'],'unknown')
            self.assertEqual(unknown['events'],{'study-window/life-menu':2})
            self.assertEqual(unknown['affectedTraces'],{'study-window/life-menu':1})
            by_version=result['traceCoverageByVersion']
            self.assertEqual(by_version,sample['traceCoverageByVersion'])
            self.assertEqual(by_version['unknown']['traces'],1)
            version=by_version['2.8.8-dev.47']
            self.assertEqual(version['states'],{'finished':1})
            self.assertEqual(version['events']['instant-thought-relation/origin-offered'],2)
            self.assertEqual(version['affectedTraces']['instant-thought-relation/origin-offered'],1)
            self.assertEqual(result['promptCharsByVersion'],{},'version counts do not depend on model-input')
            self.assertNotRegex(json.dumps(result),'PRIVATE|'+'b'*24)

class StudyReceiptCoverageTest(unittest.TestCase):
    def test_versioned_inline_paths_count_traces_not_prompts(self):
        coverage = audit.__globals__['trace_version_coverage']
        def row(*codes, complete=True):
            def event(code):
                return dict(type='context-evidence',kind='study-in-life',code=code,text='PRIVATE')
            return dict(pluginVersion='2.8.8-dev.58',state='finished',detailTruncated=not complete,
                        flowVersion=1,steps=[event('offered')]*2,continuityTail=[event(c) for c in codes])
        result=coverage([row('shelved'),row('practiced','work-saved'),row('PRIVATE'),
                         row('proposed'),row('interrupted'),row(complete=False)])
        item=result['2.8.8-dev.58']
        self.assertEqual(item['inlineStudyByTrace'],dict(withReceipt=2,withIssue=1,
            incomplete=1,noProposalObserved=1,proposalWithoutReceipt=1))
        self.assertEqual(item['events']['study-in-life/offered'],12)
        self.assertNotIn('PRIVATE',json.dumps(result))

    def test_sampling_preserves_unknown_and_separates_copy_coverage(self):
        with TemporaryDirectory() as root:
            path=Path(root)/'snapshot.zip'
            for state in [True,False,None,1,'PRIVATE']:
                with ZipFile(path,'w') as z:
                    z.writestr('_diagnostics/live-status-snapshot.json',json.dumps(dict(
                        isLive=False,scheduler=dict(running=False,executing=state,secret='PRIVATE'))))
                    z.writestr('_diagnostics/life-continuity-diagnostics.json',json.dumps(dict(
                        skillLearningHeadCoverage=dict(summaryOnly=3,verifiedCopies=6,noteChecks=1,
                            matchingWorkChecks=1,historicalWorkChecks=2,secret='PRIVATE'),
                        privateEvidenceOccurrences={'study-outcome/work-retry':1,'study-outcome/shelf-dismissed':1,
                                                    'study-outcome/PRIVATE':1})))
                sample=audit([path])['snapshots'][0]
                self.assertFalse(sample['runtimeIsLive'])
                self.assertEqual(sample['scheduler'],dict(running=False,**({'executing':state} if type(state) is bool else {})))
                self.assertEqual(sample['projectCoverage']['summaryOnly'],3)
                self.assertEqual(sample['projectCoverage']['historicalWorkChecks'],2)
                self.assertEqual(len(sample['studyEvidence']),2)
                self.assertNotIn('PRIVATE',json.dumps(sample))
