import {createStudyActivity} from '../lib/study-session-activity.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync,writeFileSync,cpSync,symlinkSync,mkdirSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import vm from 'node:vm'
import {createNativeStudyHost} from '../lib/study-native-host.mjs'
import {hostDouble} from './helpers/native-study-host-fixture.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createColdSnapshot,verifyColdSnapshot} from '../lib/cold-state-snapshot.mjs'
import {collectBackupFiles} from '../lib/data-backup.mjs'
import {explicitManagementIntent} from '../lib/management-host-auth.mjs'

const scope='b'.repeat(16),other='c'.repeat(16),live=()=>true
const draft={kind:'text',title:'风',body:'从树梢到水面',method:'先远后近',review:'顺序清楚',next:'试写声音'}
const drawing={kind:'drawing',title:'小舟',body:[[[0,0],[128,64],[256,0]]]}
async function enableFromConsole(post,revision){
 const request=async(action,args={})=>{
  const result=await post({op:'nativeWorkspace',action,revision,setup:true,previewOnly:false,...args})
  assert.equal(result.status,200,JSON.stringify(result.body))
  return result.body
 }
 const {workspace:{token,suggestedParent}}=await request('status')
 const pick={token,parent:suggestedParent,path:''}
 const {folder}=await request('browse',pick)
 const saved=await request('initialize',{...pick,proof:folder.proof})
 const current={token:saved.workspace.token}
 assert.equal((await request('probe',current)).status,'ready')
 assert.equal((await request('activate',{...current,mode:'isolated'})).status,'activated')
}
function setup(t,withHost=false){
 const parent=mkdtempSync(join(tmpdir(),'life-works-')),stateDir=join(parent,'core')
 mkdirSync(stateDir)
 t.after(()=>rmSync(parent,{force:true,recursive:true}))
 let nativeHost
 if(withHost){
  const {ctx,state}=hostDouble(parent)
  ctx.workingDirectory.get=session=>state.cwd=session.header.cwd
  nativeHost=createNativeStudyHost({stateDir,ctx})
  t.after(()=>nativeHost.close())
 }
 const w=createLifeSkillLearning({stateDir,nativeHost})
 const read=()=>w.inspect(scope),grant=(kind='text',enabled=true)=>w.manage(scope,{op:'permission',kind,enabled,revision:read().revision},live)
 return {parent,stateDir,w,read,grant}
}
test('independent grants, version comparison, method transfer and restoration create real new revisions',t=>{
 const {w,read,grant,stateDir}=setup(t)
 assert.ok(read().works.every(x=>!x.enabled))
 assert.ok(grant('drawing',false).ok)
 assert.ok(grant().ok)
 assert.equal(w.offer(scope).save(drawing,live).ok,false)
 assert.ok(w.offer(scope).save(draft,live).ok)
 assert.ok(grant('drawing').ok)
 const stale=w.offer(scope)
 assert.ok(stale.save(drawing,live).ok)
 assert.equal(stale.save(draft,live).reason,'conflict')
 assert.equal(w.offer(scope).save(draft,live).reason,'unchanged')
 const reopened=createLifeSkillLearning({stateDir})
 assert.ok(reopened.offer(scope).prompt.includes(draft.method))
 assert.ok(reopened.offer(scope).save({...draft,title:'一节物理课',body:'先解释波，再看水面',useMethodFrom:1},live).ok)
 assert.equal(read().works[0].latest.appliedMethod,1)
 assert.match(read().works[1].latest.svg,/points="0,0 128,64 256,0"/)
 assert.ok(grant('drawing',false).ok)
 assert.ok(!w.offer(scope).prompt.includes(drawing.title))
 assert.equal(w.inspect(other).revision,0)
 assert.ok(w.inspect(other).works.every(x=>!x.latest))
 const restore=number=>w.manage(scope,{op:'restore',kind:'text',revision:read().revision,number},live)
 assert.ok(!restore(91).ok)
 assert.ok(restore(1).ok)
 assert.equal(read().works[0].latest.number,3)
 assert.equal(read().works[0].latest.body,draft.body)
 assert.equal(read().works[0].earlier.length,2)
 assert.ok(restore(2).ok)
 assert.equal(read().works[0].latest.appliedMethod,undefined)
})
test('invalid work, forged evidence, stale grants, damaged objects and foreign paths cannot become new work',t=>{
 const {w,read,grant,stateDir}=setup(t)
 grant();grant('drawing')
 for(const bad of [null,[],{...drawing,body:'<svg/>'},{...drawing,body:[[[2,0],[257,0]]]},{...draft,body:'别抄我的密码'},{...draft,path:'../../x'},{...draft,mood:{mood:'warm'}},{...draft,body:'字'.repeat(1201)}]){
   assert.equal(w.offer(scope).save(bad,live).ok,false)
 }
 assert.equal(w.offer(scope).save(draft,()=>false).reason,'revoked')
 const old=w.offer(scope);grant('text',false);grant()
 assert.equal(old.current(),false)
 assert.equal(old.save(draft,live).reason,'conflict')
 assert.throws(()=>w.inspect('../bad'))
 assert.ok(w.offer(scope).save({...draft,useMethodFrom:7},live).ok)
 assert.equal(read().works[0].latest.appliedMethod,undefined)
 const dir=join(stateDir,'local-workbench',scope),head=JSON.parse(readFileSync(join(dir,'index.json'))).heads.text
 const offered=w.offer(scope)
 assert.equal(offered.current(),true)
 writeFileSync(join(dir,head+'.json'),'{}')
 assert.equal(offered.current(),false,'same index cannot authorize dispatch of damaged draft')
 assert.equal(read().works[0].unreadable,true)
 assert.doesNotMatch(w.offer(scope).prompt,/kind=text/)
 assert.match(w.offer(scope).prompt,/kind=drawing/)
 assert.ok(w.manage(scope,{op:'permission',kind:'text',enabled:false,revision:5},live).ok)
 assert.doesNotMatch(w.offer(scope).prompt,/从树梢/)
})
test('a redirected work directory never receives drafts',t=>{
 const {stateDir,parent,w}=setup(t)
 symlinkSync(parent,join(stateDir,'local-workbench'),'junction')
 assert.throws(()=>w.inspect(scope),/damaged/)
 assert.ok(!w.manage(scope,{op:'permission',kind:'text',enabled:true,revision:0},live).ok)
})
test('private versions survive verified full cold image and stay outside general and memory exports',t=>{
 const {stateDir,parent,w,grant}=setup(t)
 grant();w.offer(scope).save(draft,live)
 assert.ok(w.manage(scope,{op:'suggest',revision:2,title:'潮汐课题',goal:'找规律'},live).ok)
 for(const options of [{},{includePrivate:true,memoryOnly:true}]){
   const data=collectBackupFiles(stateDir,options)
   assert.doesNotMatch(JSON.stringify(data),/local-workbench|从树梢|潮汐课题/)
 }
 const destination=join(parent,'snapshot')
 assert.ok(createColdSnapshot({root:stateDir,destination,stoppedConfirmed:true,checkStopped:()=>({ok:true})}).ok)
 assert.ok(verifyColdSnapshot(destination).ok)
 const copy=join(parent,'fixture-copy')
 cpSync(join(destination,'payload','local-workbench'),join(copy,'local-workbench'),{recursive:true})
 assert.equal(createLifeSkillLearning({stateDir:copy}).inspect(scope).works[0].latest.body,draft.body)
 assert.equal(createLifeSkillLearning({stateDir:copy}).inspect(scope).study.projects[0].title,'潮汐课题')
})
test('management route requires explicit loopback intent, same identity after body and current revision',async t=>{
 const {w,stateDir}=setup(t,true)
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf("    if(path==='/api/bili-duty/local-skill-learning')"),end=source.indexOf('    const localThoughtAccess=',start)
 let identity=scope,generation=1
 const handler=vm.runInNewContext('(async(path,req,res)=>{'+source.slice(start,end)+'})',{
   explicitManagementIntent,url:new URL('http://localhost/'),studyActivity:createStudyActivity(),localSkillLearning:w,autonomousPlanner:{inspectLocalPractice:()=>null},refreshCfg:()=>{},localOwnerThoughtReadScope:()=>identity,
   integrationAvailable:live,accountBinding:{generation:()=>generation},localOwnerThoughtReadiness:s=>({localLifePlansRevision:s+'-rev'}),
   cfg:{},isLocalLifeScope:live,readBody:req=>req.body(),sendJson:(_,status,body,headers)=>({status,body,headers})})
 const api=(body,extra={})=>handler('/api/bili-duty/local-skill-learning',{method:body?'POST':'GET',body,headers:{host:'localhost','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:'127.0.0.1'},...extra})
 const change=()=>({op:'permission',kind:'text',enabled:true,revision:0,localLifePlansRevision:scope+'-rev'})
 assert.equal((await api()).headers['cache-control'],'no-store')
 assert.equal((await api(change,{headers:{host:'localhost'}})).status,403)
 assert.equal((await api(change,{socket:{remoteAddress:'10.0.0.1'}})).status,403)
 assert.equal((await api(()=>{generation++;return change()})).status,409)
 assert.equal((await api(()=>{identity=other;return change()})).status,409)
 assert.equal(w.inspect(scope).revision,0)
 identity=scope
 assert.equal((await api(change)).status,200)
 assert.equal((await api(change)).status,409)
 assert.equal(w.inspect(other).revision,0)
 assert.ok(w.inspect(other).works.every(x=>!x.latest))
 const post=body=>api(()=>({localLifePlansRevision:scope+'-rev',...body}))
 for(const key of ['bili','creativeTools','platformSources','commonPlatform','restorePlatformCreativity'])assert.equal((await post({op:'studyPermission',key,enabled:true,revision:1})).status,409)
 const result=await post({op:'suggest',revision:1,title:'潮汐',goal:'画一张潮汐表'})
 assert.equal(result.status,200)
 const id=result.body.study.projects[0].id
 assert.equal((await post({op:'studyHistory',id,revision:2})).body.rows[0].title,'潮汐')
 assert.equal((await post({op:'studyHistory',id,revision:1})).status,409)
 assert.equal((await post({op:'guide',id,revision:2,guidance:'换一天试试',term:''})).status,200)
 const data='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGl8AAAAASUVORK5CYII='
 for(const key of ['enabled','autonomy'])assert.equal((await post({op:'studyPermission',revision:3,key,enabled:true})).status,409)
 await enableFromConsole(post,3)
 assert.equal((await post({op:'studyPermission',revision:4,key:'sessionImages',enabled:true})).status,200)
 assert.equal((await post({op:'ownerImage',revision:5,id,data})).status,200)
 assert.doesNotMatch(JSON.stringify((await api()).body),/iVBOR/)
 const readImage={op:'readOwnerImage',revision:6,id}
 assert.equal((await post(readImage)).body.data,data)
 assert.equal((await post({...readImage,revision:5})).status,409)
 assert.equal((await post({...readImage,localLifePlansRevision:'other'})).status,409)
 assert.equal((await post({op:'removeOwnerImage',revision:6,id})).status,200)
 assert.equal((await post({...readImage,revision:7})).status,409)
 const file=join(stateDir,'local-workbench',scope,'projects',String(id),'other')
 writeFileSync(file,'external')
 const cleared=await post({op:'clear',revision:7,id})
 assert.equal(cleared.status,200)
 assert.equal(cleared.body.study.cleanupPending,1)
 assert.deepEqual(cleared.body.study.projects,[])
 const retry={op:'retryCleanup',revision:cleared.body.revision}
 assert.equal((await post({...retry,localLifePlansRevision:'other'})).status,409)
 rmSync(file)
 assert.equal((await post(retry)).body.study.cleanupPending,0)
 assert.equal((await post(retry)).status,409)
 const answer=await w.offer(scope).study({kind:'study',title:'逐行记录',goal:'保留不同记录',note:'准备',next:'去重',
   work:{name:'时段',body:'清晨\n傍晚\n清晨'}},live)
 const allowed=await post({op:'processingPermission',id:answer.id,enabled:true,revision:answer.revision})
 assert.equal(allowed.status,200)
 const offer=w.offer(scope),workRef=offer.prompt.match(/"workRef":"([^"]+)"/)[1]
 const staged=await offer.study({kind:'study',id:answer.id,use:{tool:'workbench.process',input:{
   workRef,preview:true,steps:['unique'],check:{required:['清晨','傍晚']}}}},live)
 assert.equal(staged.processingOutcome,'preview')
 const save={op:'resolvePreview',id:answer.id,entry:staged.number,revision:staged.revision,action:'save'}
 assert.equal((await api(()=>save,{socket:{remoteAddress:'10.0.0.1'}})).status,403)
 assert.equal((await post({...save,body:'替换'})).status,409)
 assert.equal((await post({...save,localLifePlansRevision:'old'})).status,409)
 assert.equal((await api(()=>{generation++;return {...save,localLifePlansRevision:scope+'-rev'}})).status,409)
 assert.equal((await api()).body.study.projects[0].artifact.version,1)
 const accepted=await post(save)
 assert.equal(accepted.status,200)
 assert.equal(accepted.body.study.projects[0].artifact.body,'清晨\n傍晚')
 assert.equal((await post(save)).status,409)
})
test('clearing a study project removes the project from the indexed workspace',t=>{
 const {w,read,stateDir}=setup(t)
 assert.ok(w.manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:read().revision},live).ok)
 const suggested=w.manage(scope,{op:'suggest',title:'奶蛙参考',goal:'练习圆肚子',revision:read().revision},live)
 assert.ok(suggested.ok)
 const tiny='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aGl8AAAAASUVORK5CYII='
 assert.ok(w.manage(scope,{op:'ownerImage',id:suggested.id,data:tiny,revision:read().revision},live).ok)
 const row=read().study.projects[0]
 const ownerPath=join(stateDir,'local-workbench',scope,'projects',String(row.id),'owner-'+row.ownerPicture.hash+'.png')
 assert.equal(existsSync(ownerPath),true)
 const cleared=w.manage(scope,{op:'clear',id:row.id,revision:read().revision},live)
 assert.equal(cleared.ok,true)
 assert.equal(cleared.removedProject.id,row.id)
 assert.equal(read().study.projects.length,0)
 assert.equal(existsSync(ownerPath),false)
})

test('restore is limited to the verified recent chain and does not replay a feeling',t=>{
 const {w,grant,read}=setup(t)
 grant()
 for(let i=1;i<=10;i++)assert.ok(w.offer(scope,{withMood:true}).save({...draft,title:'稿件'+i},live,{}, {mood:'warm',intensity:2}).ok)
 assert.equal(read().works[0].earlier.length,7)
 assert.ok(!w.manage(scope,{op:'restore',kind:'text',number:2,revision:11},live).ok)
 assert.ok(w.manage(scope,{op:'restore',kind:'text',number:3,revision:11},live).ok)
 assert.equal(read().works[0].latest.restoredFrom,3)
 assert.equal(read().works[0].latest.mood,undefined)
 assert.equal(read().works[0].earlier[0].mood.mood,'warm')
})

test('management projection joins only live current-scope thought and respects disabled emotion without changing saved work',async t=>{
 const {w,stateDir,grant}=setup(t)
 const {createLifeOpportunities,retainedThoughtReference}=await import('../lib/life-opportunities.mjs')
 const ledger=createLifeOpportunities({stateDir,getCredential:()=>null,getAccountTag:()=>'',getThoughtScope:()=>scope})
 const text='想多观察风和云'
 assert.ok(ledger.updateThoughts({accountTag:scope,offered:[],updates:[{op:'retain',text}],isCurrent:live}).ok)
 const item=ledger.retainedThoughts(scope)[0]
 grant()
 assert.ok(w.offer(scope,{withMood:true}).save(draft,live,{thoughtLink:'retained',retainedRef:retainedThoughtReference(scope,item.id)},{mood:'curious',intensity:2}).ok)
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const start=source.indexOf("    if(path==='/api/bili-duty/local-skill-learning')"),end=source.indexOf('    const localThoughtAccess=',start)
 const cfg={emotionSystemEnabled:true}
 const handler=vm.runInNewContext('(async(path,req,res)=>{'+source.slice(start,end)+'})',{
  explicitManagementIntent,url:new URL('http://localhost/'),studyActivity:createStudyActivity(),localSkillLearning:w,lifeOpportunities:ledger,retainedThoughtReference,
  autonomousPlanner:{inspectLocalPractice:()=>null},refreshCfg:()=>{},localOwnerThoughtReadScope:()=>scope,
  integrationAvailable:live,accountBinding:{generation:()=>1},localOwnerThoughtReadiness:s=>({localLifePlansRevision:s+'-rev'}),
  cfg,isLocalLifeScope:live,sendJson:(_,status,body)=>({status,body})})
 const read=async()=>{const r=await handler('/api/bili-duty/local-skill-learning',{method:'GET',headers:{host:'localhost','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:'127.0.0.1'}})
  assert.equal(r.status,200);return r.body.works[0].latest}
 let version=await read()
 assert.equal(version.thought,text);assert.equal(version.thoughtRef,undefined);assert.equal(version.mood.mood,'curious')
 cfg.emotionSystemEnabled=false
 assert.equal((await read()).mood,undefined)
 assert.ok(ledger.updateThoughts({accountTag:scope,offered:[item],updates:[{op:'release',id:item.id}],isCurrent:live}).ok)
 version=await read()
 assert.equal(version.thought,undefined);assert.equal(version.thoughtRef,undefined);assert.equal(version.body,draft.body)
 assert.equal(w.inspect(scope).works[0].latest.mood.mood,'curious','read projection never rewrites saved work')
})

test('verified history compares content to the current head without leaking changes into offers or storage',t=>{
 const {w,grant,read}=setup(t)
 grant();grant('drawing')
 const save=d=>assert.equal(w.offer(scope).save(d,live).ok,true)
 save(draft);save({...draft,title:'晨风',next:'尝试更短的句子'})
 save(drawing);save({...drawing,body:[[[0,0],[128,65],[256,0]]]})
 const {works,revision}=read()
 assert.deepEqual(works[0].earlier[0].changedFields,['title','next'])
 assert.deepEqual(works[1].earlier[0].changedFields,['body'])
 assert.equal(w.inspect(other).works[0].earlier.length,0)
 assert.equal(w.manage(scope,{op:'restore',kind:'text',revision,number:1},live).ok,true)
 assert.deepEqual(read().works[0].earlier[1].changedFields,[])
 assert.equal(read().works[0].latest.changedFields,undefined)
 assert.doesNotMatch(w.offer(scope).prompt,/changedFields/)
 assert.equal(read().revision,revision+1)
})

test('two months of alternating private work survive daily reopen, independent revocation and a restore at the history boundary',t=>{
 const {stateDir,grant}=setup(t)
 grant();grant('drawing')
 for(let day=1;day<=60;day++){
  const w=createLifeSkillLearning({stateDir,now:()=>Date.UTC(2026,0,day)})
  const text={...draft,title:'风'+day}
  const art={...drawing,body:[[[0,0],[day,day],[256,0]]]}
  assert.ok(w.offer(scope).save(text,live).ok)
  const held=w.offer(scope)
  if(day===30){
   assert.ok(grant('drawing',false).ok)
   assert.equal(held.current(),false)
   assert.equal(held.save(art,live).ok,false)
   assert.equal(w.inspect(scope).works[1].latest.number,29)
   assert.doesNotMatch(w.offer(scope).prompt,/小舟/)
   assert.ok(grant('drawing').ok)
   assert.equal(held.current(),false)
  }
  assert.ok(w.offer(scope).save(art,live).ok)
  for(const row of w.inspect(scope).works){
   assert.equal(row.latest.number,day)
   assert.equal(row.earlier.length,Math.min(day-1,7))
   if(day>1)assert.deepEqual(row.earlier[0].changedFields,[row.kind==='text'?'title':'body'])
  }
 }
 const w=createLifeSkillLearning({stateDir})
 const revision=w.inspect(scope).revision
 const restore=number=>w.manage(scope,{op:'restore',kind:'text',number,revision},live)
 assert.equal(restore(52).ok,false)
 assert.equal(restore(53).ok,true)
 assert.equal(restore(54).reason,'conflict')
 const [text,art]=w.inspect(scope).works
 assert.equal(text.latest.title,'风53')
 assert.equal(text.latest.number,61)
 assert.equal(art.latest.number,60)
 assert.deepEqual(w.inspect(other).works.map(row=>row.latest),[null,null])
})

test('platform skills uses the real account projection, independent grants and stale response guards',async t=>{
 const {createHash}=await import('node:crypto')
 const {w,grant}=setup(t,true)
 assert.ok(grant().ok)
 assert.ok(w.offer(scope).save(draft,live).ok)
 let account=scope,epoch=1,revision=10,ready=true
 const source=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const between=(a,b)=>source.slice(source.indexOf(a),source.indexOf(b,source.indexOf(a)))
 const ctx={createHash,explicitManagementIntent,url:new URL('http://localhost/'),studyActivity:createStudyActivity(),localSkillLearning:w,autonomousPlanner:{inspectLocalPractice:()=>null},
  cfg:{masterEnabled:true,autonomousPlannerEnabled:true,lifeAgentMode:'active',mainSessionMemoryEnabled:true},
  isLocalLifeScope:()=>false,platformReady:()=>ready,sessionIntegration:{getCapabilities:()=>({autonomous:true})},trustedLifeAccountTag:()=>account,
  accountBinding:{generation:()=>epoch},automaticSession:{capture:()=>({revision}),current:live},
  integrationAvailable:live,getSessionIntegration:()=>({mode:'autonomous-life'}),disasterPending:()=>false,migrationPending:()=>false,
  refreshCfg:()=>{},localOwnerThoughtReadScope:()=>'',readBody:req=>req.body(),sendJson:(_,status,body)=>({status,body})}
 const js=between('  const platformSkillLearningScope=','  const isLocalOwnerContactScope=')+
  '\n;({revision:platformSkillLearningRevision,'+between('    getStudyStart:','    studyAvailable:')+between('    getPlatformPractice:','    getLocalPractice:')+
  'handle:async(path,req,res)=>{'+between("    if(path==='/api/bili-duty/local-skill-learning')",'    const localThoughtAccess=')+'}})'
 const api=vm.runInNewContext(js,ctx)
 const call=(body,ip='127.0.0.1')=>api.handle('/api/bili-duty/local-skill-learning',{method:body?'POST':'GET',body,
  headers:{host:'localhost','x-dafeiyu-management-intent':'1'},socket:{remoteAddress:ip}})
 ctx.url.searchParams.set('activity','1')
 const activity=await call()
 assert.equal(activity.status,200)
 assert.deepEqual(Object.keys(activity.body).sort(),['localLifePlansRevision','ok','recentActivity','revision'])
 ctx.url.searchParams.delete('activity')
 const initial=await call()
 assert.equal(initial.status,200)
 assert.equal(initial.body.localLifePlansRevision,api.revision())
 assert.equal(initial.body.works[0].latest,null)
 assert.ok(initial.body.works.every(w=>!w.enabled))
 assert.equal(await api.getPlatformPractice(account,{isCurrent:live}),null)
 assert.equal((await call(null,'10.0.0.2')).status,403)
 const enable={kind:'text',op:'permission',revision:0,enabled:true,localLifePlansRevision:api.revision()}
 assert.equal((await call(()=>enable)).status,200)
 const first=await api.getPlatformPractice(account,{isCurrent:live})
 assert.ok(first.current());assert.ok(!first.prompt.includes(draft.body))
 assert.ok(first.save({...draft,body:'秋日里一只小船。'},live).ok)
 const next=await api.getPlatformPractice(account,{isCurrent:live})
 assert.ok(next.prompt.includes('一只小船'))
 assert.equal((await call(()=>{account=other;return {...enable,revision:2}})).status,409)
 assert.equal(next.current(),false)
 assert.equal(next.save(draft,live).ok,false)
 assert.equal((await call()).body.works[0].latest,null)
 assert.equal((await call(()=>enable)).status,409)
 account=scope;epoch++
 assert.equal((await call(()=>({...enable,revision:2}))).status,409)
 assert.equal((await call()).body.works[0].latest.body,'秋日里一只小船。')
 const active=await api.getPlatformPractice(account,{isCurrent:live})
 revision++
 assert.equal(active.current(),false)
 const permission={op:'studyPermission',key:'enabled',enabled:true,localLifePlansRevision:api.revision(),revision:2}
 assert.equal((await call(()=>permission)).status,409)
 await enableFromConsole(body=>call(()=>({...body,localLifePlansRevision:api.revision()})),2)
 const setting=async(key,enabled)=>{const state=(await call()).body;return call(()=>({op:'studyPermission',key,enabled,revision:state.revision,localLifePlansRevision:api.revision()}))}
 assert.equal((await call()).body.study.ownerVision,true)
 assert.equal((await call()).body.study.ownerShowcase,true)
 assert.equal((await setting('ownerVision',false)).body.study.ownerVision,false)
 assert.equal((await setting('ownerVision',true)).body.study.ownerVision,true)
 const retired=await setting('ownerShowcase',false)
 assert.equal(retired.status,409);assert.match(retired.body.error,/并入主会话联动/)
 const malformed=await setting('ownerVision','true')
 assert.equal(malformed.status,409);assert.match(malformed.body.error,/学习设置/)
 assert.doesNotMatch(malformed.body.error,/公开检索词/)
 assert.equal((await setting('ownerShowcase',true)).status,200)
 const start=api.getStudyStart(scope)
 assert.equal(api.getStudyStart(other),null)
 const note={title:'晨雾',goal:'观察色彩',learningTrack:'skill',note:'近处颜色更浓',next:'再次观察'}
 assert.equal(start.empty,true)
 revision++
 assert.equal(start.save(note,live).ok,false)
 assert.equal(api.getStudyStart(scope).save(note,live).ok,true)
 assert.equal((await call()).body.study.projects[0].step.note,note.note)
 const context={thought:note.title}
 assert.equal(api.getStudyStart(scope,{context}).window,undefined)
 const preview=async()=> (await api.getStudyStart(scope,{preview:true,context})).window
 const stale=await preview()
 const submit=w=>w.apply({ref:JSON.parse(w.prompt.split('\n')[1])[0].ref,note:'远处颜色更淡',next:'对比黄昏'},live)
 assert.equal(stale.current(),true)
 epoch++
 assert.equal(stale.current(),false)
 assert.equal((await submit(stale)).ok,false)
 const expired=await preview()
 revision++
 assert.equal((await submit(expired)).ok,false)
 assert.equal((await submit(await preview())).ok,true)
 assert.equal((await call()).body.study.projects[0].progress.attempts,2)
 ctx.cfg.mainSessionMemoryEnabled=false
 assert.equal((await call()).status,409)
 ctx.cfg.mainSessionMemoryEnabled=true;ready=false
 assert.equal((await call()).status,409)
 assert.equal(w.inspect(scope).works[0].latest.body,draft.body)
})

test('清理受阻后重启仍可重试，旧版根目录历程随题清理，独立稿与其他课题保留',t=>{
 const {w,read,stateDir,grant}=setup(t)
 grant()
 assert.ok(w.offer(scope).save(draft,live).ok)
 const manage=body=>w.manage(scope,{revision:read().revision,...body},live)
 const dir=join(stateDir,'local-workbench',scope)
 const {id}=manage({op:'suggest',title:'旧课题',goal:'练习'})
 const head=()=>JSON.parse(readFileSync(join(dir,'index.json'))).study.projects[0].head
 const first=head()
 assert.ok(manage({op:'guide',id,term:'',guidance:'第二版'}).ok)
 const second=head()
 const keep=manage({op:'suggest',title:'另一本',goal:'保留'})
 const folder=join(dir,'projects',String(id)),blocked=join(folder,'本机其他文件')
 mkdirSync(folder,{recursive:true});writeFileSync(blocked,'不应删除')
 const result=manage({op:'clear',id})
 assert.ok(result.ok&&result.cleanupPending)
 assert.equal(readFileSync(blocked,'utf8'),'不应删除')
 const restarted=createLifeSkillLearning({stateDir}),check=()=>restarted.inspect(scope)
 const {revision,study}=check()
 assert.equal(study.cleanupPending,1);assert.deepEqual(study.projects.map(p=>p.id),[keep.id])
 assert.throws(()=>restarted.studyHistory(scope,{id,revision},live))
 const retry={op:'retryCleanup',revision}
 assert.equal(restarted.manage(scope,{...retry,id:keep.id},live).ok,false)
 assert.equal(restarted.manage(scope,retry,()=>false).ok,false)
 assert.equal(restarted.manage(scope,{...retry,revision:revision-1},live).ok,false)
 rmSync(blocked)
 assert.ok(restarted.manage(scope,retry,live).ok)
 assert.equal(check().study.cleanupPending,0);assert.equal(existsSync(folder),false)
 for(const hash of [first,second])assert.equal(existsSync(join(dir,hash+'.json')),false)
 assert.equal(check().works[0].latest.title,draft.title)
 assert.equal(check().study.projects[0].title,'另一本')
 assert.equal(restarted.manage(scope,{...retry,revision:check().revision},live).ok,false)
})

test('项目父目录被替换为链接时不会跟随清理，修复后可恢复',t=>{
 const {w,stateDir,read,parent}=setup(t)
 const manage=body=>w.manage(scope,{revision:read().revision,...body},live)
 const {id}=manage({op:'suggest',title:'旧题',goal:'结构'})
 const dir=join(stateDir,'local-workbench',scope),root=join(dir,'projects')
 const elsewhere=join(parent,'unrelated')
 mkdirSync(join(elsewhere,String(id)),{recursive:true})
 const untouched=join(elsewhere,String(id),'1'.repeat(64)+'.jpg')
 writeFileSync(untouched,'untouched')
 symlinkSync(elsewhere,root,'junction')
 assert.equal(manage({op:'clear',id}).cleanupPending,true)
 assert.equal(read().study.projects.length,0)
 assert.equal(readFileSync(untouched,'utf8'),'untouched')
 rmSync(root)
 assert.equal(manage({op:'retryCleanup'}).cleanupPending,false)
 assert.equal(readFileSync(untouched,'utf8'),'untouched')
})
