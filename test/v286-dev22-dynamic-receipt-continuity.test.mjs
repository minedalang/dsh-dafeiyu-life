import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs'
import {EventEmitter} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDailyDynamic} from '../lib/daily-dynamic.mjs'
import * as own from '../lib/own-published-dynamics.mjs'
import {createOwnerDmPublicTools,isOwnerPublicRead} from '../lib/owner-dm-public-tools.mjs'
import {createInteractionBatcher} from '../lib/interaction-batch.mjs'
import {ownerRecentLifeSnapshot} from '../lib/owner-recent-life.mjs'
import {validDynamicId,validCommentId} from '../lib/bili-content-ref.mjs'
const A='a'.repeat(16),B='b'.repeat(16),D='1265224900757422087',D2='1265224900757422088',D3='1265224900757422089',BV='BV1234567890',T=Date.now(),stamp=new Date(T).toISOString(),day=new Date(T).toLocaleDateString('sv-SE')
const body='忽然想起那一小段温柔的画面，心里软乎乎的，想把这份温柔留久一点。'
const draft={id:'d1',day,createdAt:stamp,status:'draft',accountTag:A,text:body,source_bvids:[BV],source_memory_ids:[],evidence_claims:[{type:'selected_video',bvid:BV}]}
const prior={id:'d0',day,createdAt:stamp,attemptedAt:stamp,status:'published',accountTag:A,text:'另一条真实动态已经发出',dynamicId:D2}
function fixture(t,rows=[]){
 const dir=mkdtempSync(join(tmpdir(),'dsh-dynamic-continuity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));mkdirSync(join(dir,'daily-dynamic'))
 const file=join(dir,'daily-dynamic','drafts.json'),read=()=>JSON.parse(readFileSync(file,'utf8')),write=value=>writeFileSync(file,JSON.stringify(value))
 write({drafts:rows});return {dir,read,write}
}
const config=()=>({masterEnabled:true,dailyDynamicEnabled:true,dailyDynamicDailyLimit:5,dailyDynamicDraftOnly:false,accountTag:A})
const engine=(f,opts={})=>createDailyDynamic({dataDir:f.dir,getConfig:config,getPublicVideos:()=>[{bvid:BV,title:'画面',experience:'温暖的画面'}],invokeModel:async()=>'',publish:async()=>({status:'api_accepted_unverified',dynamic_id:D}),...opts})
test('published -> confirmed retains exact current-account dynamic identity and public text; drafts, unknown and other accounts stay excluded',t=>{
 const f=fixture(t,[{...prior,status:'confirmed',dynamicId:D},{...prior,id:'other',status:'confirmed',dynamicId:D2,accountTag:B},{...prior,id:'draft',status:'draft',dynamicId:D3}]);
 assert.deepEqual(own.ownPublishedDynamics(f.dir,A),[D]);assert.equal(own.ownPublishedDynamicText(f.dir,D,A),prior.text);assert.equal(own.ownPublishedDynamicText(f.dir,D2,A),'');assert.equal(own.ownPublishedDynamicText(f.dir,D3,A),'');assert.deepEqual(own.ownPublishedDynamics(f.dir,''),[])
})
test('publishing completion merges only its original reservation, preserving other confirmation, deletion and newly created rows',async t=>{
 const f=fixture(t,[prior,draft,{...draft,id:'delete-me'}]);let finish,started;const entered=new Promise(r=>{started=r})
 const sender=engine(f,{publish:()=>{started();return new Promise(r=>{finish=r})}})
 const pending=sender.sendDraft('d1',{manual:true});await entered
 const verifier=engine(f,{verifyPublished:async()=>({verified:true,source:'platform-read-after-write'}),onVerifiedPublished:()=>true});await verifier.verifyPending()
 assert.equal(sender.deleteDraft('delete-me').ok,true)
 const data=f.read();data.drafts.push({...draft,id:'new-draft',text:'并行保存的另一份草稿'});data.lastAutoDay=day;data.autoAttemptsToday=2;f.write(data)
 finish({status:'api_accepted_unverified',dynamic_id:D});assert.equal((await pending).ok,true)
 const final=f.read();assert.equal(final.drafts.find(x=>x.id==='d0').status,'confirmed');assert.equal(final.drafts.find(x=>x.id==='d0').lifeCueRecorded,true);assert.ok(final.drafts.some(x=>x.id==='new-draft'));assert.ok(!final.drafts.some(x=>x.id==='delete-me'));assert.equal(final.autoAttemptsToday,2);assert.equal(final.drafts.find(x=>x.id==='d1').dynamicId,D)
})
test('known not-sent restores only its original reservation, while unknown never undoes other rows or becomes a draft',async t=>{
 for(const status of ['disabled','uncertain_no_retry']){
  const f=fixture(t,[draft]);let finish,started;const entered=new Promise(r=>{started=r});const sender=engine(f,{publish:()=>{started();return new Promise(r=>{finish=r})}})
  const pending=sender.sendDraft('d1',{manual:true});await entered;const data=f.read();data.drafts.push({...draft,id:'new-draft'});f.write(data);finish({status});await pending
  assert.equal(f.read().drafts.find(x=>x.id==='d1').status,status==='disabled'?'draft':'uncertain');assert.ok(f.read().drafts.some(x=>x.id==='new-draft'))
 }
})
test('independent platform verification does not promote a changed canonical body while waiting',async t=>{
 const f=fixture(t,[prior]);const verifier=engine(f,{verifyPublished:async()=>{const data=f.read();data.drafts[0].text='另一个正文';f.write(data);return {verified:true,source:'platform-read-after-write'}}})
 assert.equal((await verifier.verifyPending()).confirmed,0);assert.equal(f.read().drafts[0].status,'published')
})
test('owner voluntary recent activity includes only original current-account confirmed posts, not pending or old-scope receipts',t=>{
 const f=fixture(t,[{...prior,status:'confirmed',dynamicId:D},{...prior,id:'pending',dynamicId:D2},{...prior,id:'other',status:'confirmed',accountTag:B,dynamicId:D3}]);
 const receipts=own.ownConfirmedDynamicReceipts?.(f.dir,A)||[];const result=ownerRecentLifeSnapshot({accountVerified:true,now:T,dynamics:receipts});assert.deepEqual(result.dynamics?.map(x=>x.dynamicId),[D]);assert.match(result.dynamics[0].meaning,/已独立回查/);assert.equal(ownerRecentLifeSnapshot({accountVerified:true,now:T,oldestAt:T+1,dynamics:receipts}).dynamics,undefined);assert.equal(ownerRecentLifeSnapshot({accountVerified:false,now:T,dynamics:receipts}).dynamics,undefined)
})
// Run the actual host callback (only the lexical dependencies are offline fixtures).
function hostContext(f,{switchOnRead=false}={}){
 const code=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=code.indexOf('getDynamicContext: async (notice) => {'),end=code.indexOf('\n    onIncoming:',start)
 const expression=code.slice(start+'getDynamicContext: '.length,end).trim().replace(/,$/,'');let tag=A,generation=1,calls=[]
 const call=async(tool,args,opts)=>{calls.push(args.dynamic_id);if(switchOnRead){tag=B;generation++}return {ok:true,dynamicId:args.dynamic_id,oid:'1000099',target:{rpid:'123456',uid:'321',content:'公开评论'},authorUid:'123',root:'123456'}}
 const fn=new Function('stateDir','trustedLifeAccountTag','accountBinding','validDynamicId','validCommentId','ownPublishedDynamics','ownPublishedDynamicText','call','parseMaybeJson','boundedText','dmCred',`return (${expression})`)(f.dir,()=>tag,{generation:()=>generation,status:()=>({blocked:false})},validDynamicId,validCommentId,own.ownPublishedDynamics,own.ownPublishedDynamicText,call,x=>x,x=>x,()=>({dedeuserid:'123'}))
 return {fn,calls}
}
test('real host resolves oid-only comment through confirmed receipt and provides actual same-account public text',async t=>{
 const f=fixture(t,[{...prior,status:'confirmed',dynamicId:D},{...prior,id:'other',status:'confirmed',accountTag:B,dynamicId:D2}]);const h=hostContext(f)
 const r=await h.fn({aid:'1000099',rpid:'123456',uid:'321'});assert.equal(r.usable,true);assert.equal(r.dynamicId,D);assert.equal(r.ownedLocal,true);assert.equal(r.ownDynamicText,prior.text);assert.deepEqual(h.calls,[D,D])
})
test('real host cannot complete old dynamic read after account generation changes',async t=>{
 const f=fixture(t,[{...prior,dynamicId:D}]);const h=hostContext(f,{switchOnRead:true});const r=await h.fn({dynamicId:D,rpid:'123456',uid:'321'});assert.equal(r.usable,false);assert.equal(r.ownDynamicText,undefined)
})

test('current account verification cannot be starved by older-account pending rows',async t=>{
 const f=fixture(t,[prior,...Array.from({length:8},(_,i)=>({...prior,id:'other'+i,accountTag:B,dynamicId:String(1265224900757422000n+BigInt(i))}))]);const read=[];
 const sender=engine(f,{verifyPublished:async row=>{read.push(row.accountTag);return {verified:true,source:'platform-read-after-write'}},onVerifiedPublished:()=>true});
 assert.equal((await sender.verifyPending()).confirmed,1);assert.deepEqual(read,[A]);assert.equal(f.read().drafts[0].status,'confirmed');assert.ok(f.read().drafts.slice(1).every(x=>x.status==='published'))
})
test('owner voluntary recent-life tool actually brings the confirmed dynamic into the next model context, without platform calls or granting a write',async t=>{
 const f=fixture(t,[{...prior,status:'confirmed',dynamicId:D},{...prior,id:'pending',dynamicId:D2,text:'仅接受尚未核验的内容'}]);let calls=0,n=0,live=true;
 const tools=createOwnerDmPublicTools({isCurrent:()=>live,call:async()=>{calls++;throw Error('unexpected')},recentActions:()=>ownerRecentLifeSnapshot({accountVerified:true,now:T,dynamics:own.ownConfirmedDynamicReceipts?.(f.dir,A)||[]})});
 const answer=x=>JSON.stringify({items:[{id:'0',action:'skip',reply:'',todoDisposition:'none',futureReadCommitment:false,mood:'neutral',intensity:0,...x}]});
 const batch=createInteractionBatcher({requireVoluntaryReads:true,delayMs:0,getPersona:()=> '同一 Life',logger:{warn(){},info(){}},captureReadScope:()=>()=>live,prepareContexts:async rows=>rows.map(()=>({availableContexts:[]})),loadRequestedContexts:async(rows,kinds)=>Promise.all(rows.map(async(row,i)=>{const kind=kinds[i].find(isOwnerPublicRead);return kind?{ownerPublicReceipt:await row.ownerPublicTools.read(kind,row.ownerPublicChoice,row.queuedScope)}:{}})),invoke:async prompt=>{
   if(++n===1)return answer({contextRequests:['owner_recent_actions']});assert.match(prompt,new RegExp(D));assert.match(prompt,/另一条真实动态已经发出/);assert.doesNotMatch(prompt,/仅接受尚未核验的内容/);return answer({action:'reply',reply:'之前那条动态曾经核验成功。'})
 }});t.after(()=>batch.stop());
 const result=await batch.generate({kind:'dm',uid:'111',role:'owner',trigger:'incoming',messageId:'owner-turn',text:'最近发表过什么动态？',socialAutonomy:true,threadKey:'dm:111',ownerPublicTools:tools});assert.deepEqual(result.messages,['之前那条动态曾经核验成功。']);assert.equal(n,2);assert.equal(calls,0)
})

test('actual host independent dynamic verification rejects a same-account generation change during the Python read',async t=>{
 const f=fixture(t,[prior]);const code=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=code.indexOf('verifyPublished:({dynamicId,text,accountTag})=>new Promise'),b=code.indexOf('\n    onVerifiedPublished:',a);
 const expression=code.slice(a+'verifyPublished:'.length,b).trim().replace(/,$/,'');let epoch=1;
 const spawn=()=>{const child=new EventEmitter();child.stdout=new EventEmitter();child.stdin=new EventEmitter();child.stdin.end=()=>{epoch++;child.stdout.emit('data',JSON.stringify({verified:true,source:'platform-read-after-write'}));child.emit('close',0)};return child};
 const verify=new Function('trustedLifeAccountTag','accountBinding','spawn','cfg','join','pluginDir','stateDir','storagePyEnv',`return (${expression})`)(()=>A,{status:()=>({blocked:false,activeUid:'123'}),generation:()=>epoch},spawn,{},join,f.dir,f.dir,()=>({}));
 assert.deepEqual(await verify({dynamicId:D,text:prior.text,accountTag:A}),{verified:false})
})

test('explicit outbound test preflight restores only original draft, uncertain lookalike still freezes',async t=>{
 for(const proof of [true,false]){
  const f=fixture(t,[draft]);const sender=engine(f,{publish:async()=>({status:'outbound-test-blocked',notAttempted:proof,platformAttempted:false})});const r=await sender.sendDraft('d1',{manual:true})
  assert.equal(r.status,proof?'not-sent':'uncertain');assert.equal(f.read().drafts[0].status,proof?'draft':'uncertain')
 }
})
test('send result never borrows a replacement row after asynchronous independent readback',async t=>{
 const f=fixture(t,[draft]);const sender=engine(f,{verifyPublished:async()=>{const data=f.read();data.drafts[0]={...data.drafts[0],text:'替换后的另一个正文',dynamicId:D2,status:'confirmed'};f.write(data);return {verified:true,source:'platform-read-after-write'}}})
 const r=await sender.sendDraft('d1',{manual:true});assert.equal(r.ok,false);assert.equal(r.status,'uncertain');assert.equal(r.verified,false);assert.equal(f.read().drafts[0].dynamicId,D2)
})
function hostPublisher(spawn){
 const code=readFileSync(new URL('../index.js',import.meta.url),'utf8'),start=code.indexOf('publish:(text,limit)=>new Promise'),end=code.indexOf('\n    logger:',start)
 const expression=code.slice(start+'publish:'.length,end).trim().replace(/,$/,'');let active=0
 const fn=new Function('automaticSession','accountBinding','join','pluginDir','stateDir','cfg','storagePyEnv','spawn',`return (${expression})`)({current:()=>true},{enterPlatformOperation:()=>{active++;let released=false;return ()=>{assert.equal(released,false);released=true;active--}}},join,'/fixture','/fixture/state',{},()=>({}),spawn)
 return {fn,active:()=>active}
}
test('real dynamic host publisher releases account reservation even if spawning throws synchronously',async()=>{
 const h=hostPublisher(()=>{throw Error('spawn failed')});await assert.rejects(h.fn(body,2),/spawn failed/);assert.equal(h.active(),0)
})
test('real dynamic host publisher settles pipe failure only after actual child close; successful child still works',async()=>{
 for(const pipeError of [true,false]){
  const child=new EventEmitter();child.stdin=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();let killed=0;child.kill=()=>{killed++};child.stdin.end=text=>assert.equal(text,body)
  const h=hostPublisher(()=>child),pending=h.fn(body,2);assert.equal(h.active(),1)
  if(pipeError){const rejected=assert.rejects(pending,/pipe failed/);child.stdin.emit('error',Error('pipe failed'));assert.equal(h.active(),1);assert.equal(killed,1);child.emit('close',1);await rejected}
  else{child.stdout.emit('data',JSON.stringify({status:'api_accepted_unverified',dynamic_id:D}));child.emit('close',0);assert.equal((await pending).dynamic_id,D)}
  assert.equal(h.active(),0)
 }
})


test('independent confirmation refuses a replacement reservation even with identical body and dynamic ID',async t=>{
 const f=fixture(t,[prior]);let cues=0
 const verifier=engine(f,{verifyPublished:async()=>{const data=f.read();data.drafts[0].attemptedAt=new Date(T+1000).toISOString();f.write(data);return {verified:true,source:'platform-read-after-write'}},onVerifiedPublished:()=>{cues++;return true}})
 assert.equal((await verifier.verifyPending()).confirmed,0);assert.equal(f.read().drafts[0].status,'published');assert.equal(cues,0)
})
test('read permission and account scope must survive independent verification; existing receipts are preserved',async t=>{
 for(const mode of ['pause','switch']){
  const f=fixture(t,[prior,{...prior,id:'second',dynamicId:D3}]);let live=true,tag=A,cues=0,calls=0
  const verifier=engine(f,{getConfig:()=>({...config(),accountTag:tag}),verifyPublished:async()=>{calls++;if(mode==='pause')live=false;else tag=B;return {verified:true,source:'platform-read-after-write'}},onVerifiedPublished:()=>{cues++;return true}})
  assert.equal((await verifier.verifyPending({canRead:()=>live})).confirmed,0);assert.equal(calls,1);assert.equal(cues,0);assert.ok(f.read().drafts.every(x=>x.status==='published'))
  live=true;tag=A
  const resumed=engine(f,{verifyPublished:async()=>({verified:true,source:'platform-read-after-write'}),onVerifiedPublished:()=>true})
  assert.equal((await resumed.verifyPending()).confirmed,2);assert.ok(f.read().drafts.every(x=>x.status==='confirmed'))
 }
})
test('actual dynamic readback host handles stdin error without an unhandled event or positive receipt',async()=>{
 const code=readFileSync(new URL('../index.js',import.meta.url),'utf8'),a=code.indexOf('verifyPublished:({dynamicId,text,accountTag})=>new Promise'),b=code.indexOf('\n    onVerifiedPublished:',a)
 const expression=code.slice(a+'verifyPublished:'.length,b).trim().replace(/,$/,'');let kills=0
 const child=new EventEmitter();child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.stdin=new EventEmitter();child.stdin.end=()=>{child.stdin.emit('error',Error('pipe failed'))};child.kill=()=>{kills++;child.emit('close',1)}
 const verify=new Function('trustedLifeAccountTag','accountBinding','spawn','cfg','join','pluginDir','stateDir','storagePyEnv',`return (${expression})`)(()=>A,{status:()=>({blocked:false,activeUid:'123'}),generation:()=>1},()=>child,{},join,'/fixture','/fixture',()=>({}))
 assert.deepEqual(await verify({dynamicId:D,text:prior.text,accountTag:A}),{verified:false});assert.equal(kills,1)
})
