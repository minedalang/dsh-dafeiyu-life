import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,existsSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createDmDetailQueue} from '../lib/dm-detail-queue.mjs'
import {collectDmInbox} from '../lib/dm-inbox.mjs'
import {createDmAutoReply} from '../lib/dm-autoreply.mjs'
import {createDmPollCursor} from '../lib/dm-poll-cursor.mjs'
import {createInteractionScheduler} from '../lib/interaction-scheduler.mjs'
import {createBiliReadBudget} from '../lib/bili-read-budget.mjs'
const stamp=1800000000000
const sessions=Array.from({length:7},(_,i)=>({uid:String(2000+i),unread:1,lastTs:stamp}))
async function scope(fn){const dir=mkdtempSync(join(tmpdir(),'dafeiyu-dm-queue-'));try{return await fn(dir)}finally{rmSync(dir,{recursive:true,force:true})}}
const msg=[{key:'id-1',ts:stamp,kind:1,text:'测试消息',fromMe:false}]
test('normal DM scan persists overflow, serially fetches only three, then resumes across restarts',async()=>await scope(async dir=>{
 let queue=createDmDetailQueue({dataDir:dir,now:()=>stamp}),t=0,calls=[],waits=[]
 const fetch=async id=>{t++;calls.push(id);return msg}
 const read=()=>collectDmInbox({sessions,ownUid:'999',maxSessions:3,detailQueue:queue,
   readConversation:fetch,spacingMs:1500,wait:async ms=>{waits.push(ms)},now:()=>stamp,logger:{warn(){}}})
 assert.equal((await read()).length,3);assert.deepEqual(calls,['2000','2001','2002']);assert.deepEqual(waits,[1500,1500]);assert.equal(queue.status().pending,4)
 assert.equal(existsSync(join(dir,'dm-detail-queue.json')),true)
 const disk=readFileSync(join(dir,'dm-detail-queue.json'),'utf8')
 assert.equal(disk.includes('测试消息'),false)
 queue=createDmDetailQueue({dataDir:dir,now:()=>stamp+1000})
 await read();assert.deepEqual(calls.slice(3),['2003','2004','2005']);assert.equal(queue.status().pending,4) // prior 2000..2 are eligible again in this synthetic test
 // Real cursor shouldRead suppresses already consumed sessions, so overflow drains.
}))
test('normal cursor prevents prior completed conversations from re-entering the queue',async()=>await scope(async dir=>{
 const queue=createDmDetailQueue({dataDir:dir,now:()=>stamp});const observed=new Set(),calls=[]
 const read=()=>collectDmInbox({sessions,ownUid:'999',maxSessions:3,detailQueue:queue,
   shouldRead:s=>!observed.has(s.uid),onRead:s=>observed.add(s.uid),readConversation:async uid=>{calls.push(uid);return msg},
   spacingMs:1500,wait:async()=>{},now:()=>stamp,logger:{warn(){}}})
 await read();await read();await read()
 assert.deepEqual(calls,sessions.map(s=>s.uid));assert.equal(queue.status().pending,0)
}))
test('one failed contact rotates behind others without dropping it',async()=>await scope(async dir=>{
 const queue=createDmDetailQueue({dataDir:dir,now:()=>stamp}),calls=[]
 await collectDmInbox({sessions:sessions.slice(0,4),ownUid:'999',maxSessions:3,detailQueue:queue,
   readConversation:async uid=>{calls.push(uid);if(uid==='2000')throw Error('ECONNRESET');return msg},
   wait:async()=>{},logger:{warn(){}}})
 assert.deepEqual(calls,['2000','2001','2002'])
 assert.equal(queue.status().pending,2)
 let queue2=createDmDetailQueue({dataDir:dir})
 assert.deepEqual(queue2.select(sessions,2).map(s=>s.uid),['2003','2000'])
}))
test('platform -509 fails closed, keeps pending queue intact',async()=>await scope(async dir=>{
 const queue=createDmDetailQueue({dataDir:dir})
 await assert.rejects(collectDmInbox({sessions:sessions.slice(0,4),ownUid:'999',maxSessions:3,detailQueue:queue,
   readConversation:async()=>{throw Error('HTTP 200 code=-509')},wait:async()=>{},logger:{warn(){}}}),/-509/)
 assert.equal(createDmDetailQueue({dataDir:dir}).status().pending,4)
}))
test('base interval 20s is capped at 60s and default 10s at 30s',async()=>await scope(async dataDir=>{
 let time=stamp;const cfg={enabled:true,whitelist:['2000'],dmActivePollSeconds:20,dmActiveWindowSeconds:600}
 const raw=[{senderUid:'2000',messageId:'2000:1',timestampMs:stamp,text:'hi',incoming:true}]
 const engine=createDmAutoReply({dataDir,selfUid:'999',getConfig:()=>cfg,now:()=>time,
   fetchIncoming:async()=>raw,send:async()=>({ok:true,receiptId:'confirmed'}),generateReply:async()=>({action:'skip',messages:[]}),logger:{warn(){}}})
 await engine.poll();raw.push({senderUid:'2000',messageId:'2000:2',timestampMs:stamp+1,text:'new',incoming:true})
 await engine.poll();assert.equal(engine.status().fast.nextIntervalSeconds,20)
 for(const expected of [40,60,60]){
   time+=engine.status().fast.nextIntervalSeconds*1000
   const next=engine.nextFastUid();assert.equal(next,'2000')
   await engine.poll({fastUid:next})
   assert.equal(engine.status().fast.nextIntervalSeconds,expected)
 }
 cfg.dmActivePollSeconds=10;assert.equal(engine.status().fast.nextIntervalSeconds,30)
}))


test('real bounded inbox, cursor, budget, scheduler and DM engine drain partial baseline without replay, then finish hinted arrivals without a second hint',async()=>await scope(async dir=>{
 let clock=stamp,initial=true,receipt=true,failedUid='',cursor,queue,engine,scheduler
 const now=()=>clock,contacts=sessions.slice(0,3).map(s=>({...s})),remote=new Map(contacts.map(s=>[s.uid,[{...msg[0],ts:stamp-1000}]])),sent=[],incoming=[],lists=[],details=[]
 const budget=createBiliReadBudget({dataDir:dir,now,logger:{warn(){}}})
 const config={masterEnabled:true,dmWatch:true,dmReconciliationMinutes:30,dmActivePollEnabled:false,commentWatchReplies:false,commentAtEnabled:false}
 const setup=()=>{
  cursor=createDmPollCursor({dataDir:dir,now,getPriority:()=> 'friend'});queue=createDmDetailQueue({dataDir:dir,now})
  engine=createDmAutoReply({dataDir:dir,selfUid:'999',now,getConfig:()=>({enabled:true,whitelist:contacts.map(s=>s.uid),whitelistCooldownSeconds:0,p6Enabled:false}),
   fetchIncoming:async({probeOnly,forceUid,initializing,onScanProgress}={})=>{
    if(probeOnly)return (remote.get(forceUid)||[]).map(m=>({senderUid:forceUid,messageId:forceUid+':'+m.key,timestampMs:m.ts,text:m.text,incoming:true}))
    cursor.discard();budget.acquire('dm-list');lists.push(clock)
    return collectDmInbox({sessions:contacts,ownUid:'999',now,detailQueue:queue,maxSessions:1,onScanProgress,shouldRead:(s,{continuing,queued})=>queued||cursor.shouldRead(s,{initializing:initializing||continuing}),onRead:cursor.observed,
      readConversation:async uid=>{budget.acquire('dm-messages');details.push(uid);if(failedUid===uid)throw Error('fixture unavailable');return remote.get(uid)},logger:{warn(){}}})
   },onScanSettled:()=>cursor.commit(),onIncoming:async m=>incoming.push(m.messageId),generateReply:async()=>({action:'reply',messages:['收到']}),
   send:async req=>{sent.push(req.uid);return {ok:true,receiptId:'fixture-'+sent.length}},logger:{warn(){},error(){}}})
  scheduler=createInteractionScheduler({dataDir:dir,dm:engine,comments:{poll:async()=>({ok:true})},getConfig:()=>config,now,readBudget:budget,getAccountTag:()=> '0123456789abcdef',
    notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot:initial&&receipt?{followUnread:3,unfollowUnread:0,dustbinUnread:0}:null},social:{mode:'push'},hints:!initial&&receipt?{dm:true}:{},acknowledge(){receipt=false;return true}}),
    readPrivateUnread:async()=>{throw Error('unexpected regular counter poll')},logger:{error(){}}})
 }
 const waitIdle=async()=>{for(let i=0;i<100&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5));assert.equal(scheduler.status().working,false)}
 try{
  setup();scheduler.start();await waitIdle();assert.deepEqual(details,['2000']);assert.equal(scheduler.status().sentinels.private.pending,true);assert.equal(scheduler.status().checks.dmDetails.lastDetails.scanRemaining,2);assert.equal(await engine.needsBootstrap(),true);assert.deepEqual(sent,[])
  await scheduler.tick();assert.equal(lists.length,1,'same floor remains')
  await scheduler.closeAndWait();clock+=1800001;setup();scheduler.start();await waitIdle();assert.deepEqual(details,['2000','2001']);assert.equal(await engine.needsBootstrap(),true)
  clock+=1800001;await scheduler.tick();assert.deepEqual(details,['2000','2001','2002']);assert.equal(await engine.needsBootstrap(),false);assert.equal(scheduler.status().sentinels.private.pending,false);assert.deepEqual(sent,[]);assert.deepEqual(incoming,[])
  initial=false;receipt=true;clock+=1800001
  for(const s of contacts.slice(0,2)){s.lastTs=clock;s.unread=2;remote.get(s.uid).push({...msg[0],key:'fresh',ts:clock,text:'新消息'})}
  failedUid='2000';await scheduler.tick();assert.equal(scheduler.status().sentinels.private.pending,true);assert.equal(scheduler.status().checks.dmDetails.lastDetails.scanRemaining,3);assert.equal(sent.length,0)
  failedUid='';clock+=1800001;await scheduler.tick();assert.equal(scheduler.status().sentinels.private.pending,true);assert.equal(sent.length,1)
  clock+=1800001;await scheduler.tick();assert.equal(scheduler.status().sentinels.private.pending,true);assert.equal(sent.length,1)
  clock+=1800001;await scheduler.tick();assert.equal(scheduler.status().sentinels.private.pending,false);assert.deepEqual([...sent].sort(),['2000','2001']);assert.deepEqual([...incoming].sort(),['2000:fresh','2001:fresh']);assert.equal(receipt,false)
  await scheduler.tick();assert.equal(sent.length,2);assert.equal(budget.status().byKind.some(r=>r.kind==='dm-unread'),false)
 }finally{await scheduler?.closeAndWait()}
}))


test('real push scheduler keeps a recently replied contact responsive before the thirty-minute list floor, without idle owner scans',async()=>await scope(async dir=>{
 let clock=stamp,receipt=true,initial=true;const now=()=>clock,raw=[],sent=[],lists=[],fastReads=[]
 const budget=createBiliReadBudget({dataDir:dir,now,logger:{warn(){}}})
 const cfg={masterEnabled:true,enabled:true,dmWatch:true,dmReconciliationMinutes:30,dmActivePollEnabled:true,dmActivePollSeconds:60,dmActiveWindowSeconds:180,whitelist:['2000'],whitelistCooldownSeconds:0,p6Enabled:false,commentWatchReplies:false,commentAtEnabled:false}
 const engine=createDmAutoReply({dataDir:dir,selfUid:'999',now,getConfig:()=>cfg,
   fetchIncoming:async({probeOnly,forceUid,fastUid}={})=>{if(probeOnly){assert.equal(forceUid,'2000');return raw}if(fastUid){assert.equal(fastUid,'2000');budget.acquire('dm-messages');fastReads.push(clock)}else{budget.acquire('dm-list');lists.push(clock)}return raw},
   generateReply:async()=>({action:'reply',messages:['收到']}),send:async req=>{sent.push(req.uid);return {ok:true,receiptId:'fixture-'+sent.length}},logger:{warn(){},error(){}}})
 const scheduler=createInteractionScheduler({dataDir:dir,dm:engine,comments:{poll:async()=>({ok:true})},getConfig:()=>cfg,now,readBudget:budget,getAccountTag:()=> '0123456789abcdef',
   notificationSource:({tag,generation})=>({accountTag:tag,generation,dm:{mode:'push',snapshot:initial&&receipt?{followUnread:0,unfollowUnread:0,dustbinUnread:0}:null},social:{mode:'push'},hints:!initial&&receipt?{dm:true}:{},acknowledge(){receipt=false;return true}}),
   readPrivateUnread:async()=>{throw Error('unexpected regular counter poll')},logger:{error(){}}})
 const add=id=>raw.push({senderUid:'2000',messageId:'2000:'+id,timestampMs:clock,text:'新消息',incoming:true})
 try{
  scheduler.start();for(let i=0;i<100&&scheduler.status().working;i++)await new Promise(r=>setTimeout(r,5));assert.equal(await engine.needsBootstrap(),false);assert.equal(lists.length,1);assert.deepEqual(sent,[])
  initial=false;clock+=1800001;receipt=true;add('one');await scheduler.tick();assert.equal(sent.length,1);assert.equal(lists.length,2)
  clock+=60000;await scheduler.tick();assert.equal(fastReads.length,0,'idle healthy push with active contact must not read detail')
  // Real event drives the existing targeted lane; a second message may arrive
  // before the expensive list becomes available again.
  receipt=true;add('two');await scheduler.tick();assert.equal(sent.length,2);assert.equal(lists.length,2);assert.equal(fastReads.length,1);assert.equal(scheduler.status().sentinels.private.pending,true)
  await scheduler.tick();assert.equal(sent.length,2);assert.equal(fastReads.length,1)
  clock+=180000;await scheduler.tick();assert.equal(fastReads.length,1);assert.equal(lists.length,2)
  clock+=1560001;await scheduler.tick();assert.equal(lists.length,3);assert.equal(sent.length,2);assert.equal(scheduler.status().sentinels.private.pending,false);assert.equal(budget.status().byKind.some(r=>r.kind==='dm-unread'),false)
 }finally{await scheduler.closeAndWait()}
}))

test('one account generation owns ephemeral list metadata, never private message bodies',async()=>await scope(async dir=>{
 const queue=createDmDetailQueue({dataDir:dir}),account={tag:'a',generation:1};const snap=queue.setSnapshot(account,4,[{...sessions[0],text:'private',lastMessage:'private'}]);
 assert.equal(snap.revision,4);assert.doesNotMatch(JSON.stringify(snap),/private/);assert.equal(queue.getSnapshot(account),snap);
 assert.equal(queue.getSnapshot({...account,generation:2}),null);assert.equal(queue.getSnapshot(account),null);
}))
 test('fresh list preserves pending metadata and prioritizes familiar unread without repeating failed jumps',async()=>await scope(async dir=>{
 const queue=createDmDetailQueue({dataDir:dir,now:()=>stamp}),account={tag:'a',generation:1};let snapshot=queue.setSnapshot(account,1,sessions.slice(0,3));queue.select(snapshot.sessions,1);
 const fresh={uid:'2100',unread:1,lastTs:stamp+1000};snapshot=queue.setSnapshot(account,2,[fresh]);assert.equal(snapshot.revision,2);assert.deepEqual(snapshot.sessions.map(x=>x.uid),['2100','2000','2001','2002']);
 const calls=[];const run=()=>collectDmInbox({sessions:snapshot.sessions,ownUid:'999',knownContactUids:['2100'],preferKnown:true,priorityTried:snapshot.priorityTried,maxSessions:1,detailQueue:queue,readConversation:async uid=>{calls.push(uid);if(uid==='2100')throw Error('temporarily down');return msg},now:()=>stamp,logger:{warn(){}}});
 await run();assert.deepEqual(calls,['2100']);snapshot=queue.setSnapshot(account,3,[fresh]);await run();assert.deepEqual(calls,['2100','2000']);assert.equal(queue.hasPending('2100'),true);assert.equal(queue.hasPending('2001'),true)
 }))


test('failed durable queue insertion never permits detail reads or phantom pending rows',async()=>scope(async dir=>{
 const q=createDmDetailQueue({dataDir:dir}),file=join(dir,'dm-detail-queue.json');let calls=0
 mkdirSync(file)
 const run=()=>collectDmInbox({sessions:sessions.slice(0,2),ownUid:'999',maxSessions:3,detailQueue:q,readConversation:async()=>{calls++;return msg},wait:async()=>{},logger:{warn(){}}})
 await assert.rejects(run());assert.equal(q.status().pending,0);assert.equal(calls,0)
 await assert.rejects(run());assert.equal(calls,0)
 rmSync(file,{recursive:true});await run();assert.equal(calls,2)
}))
test('failed queue rotation preserves original in-memory FIFO order',()=>scope(dir=>{
 const q=createDmDetailQueue({dataDir:dir}),file=join(dir,'dm-detail-queue.json');q.select(sessions.slice(0,3),3)
 const before=readFileSync(file,'utf8');rmSync(file);mkdirSync(file)
 assert.throws(()=>q.defer('2000'));assert.deepEqual(q.select(sessions.slice(0,3),3).map(s=>s.uid),['2000','2001','2002'])
 rmSync(file,{recursive:true});writeFileSync(file,before);q.defer('2000');assert.deepEqual(createDmDetailQueue({dataDir:dir}).select(sessions.slice(0,3),3).map(s=>s.uid),['2001','2002','2000'])
}))
test('capacity overflow leaves no partially inserted rows',()=>scope(dir=>{
 const q=createDmDetailQueue({dataDir:dir});const existing=Array.from({length:3999},(_,i)=>({uid:String(10000+i)}));q.select(existing,1)
 assert.throws(()=>q.select([{uid:'90001'},{uid:'90002'}],1));assert.equal(q.status().pending,3999);assert.equal(q.hasPending('90001'),false);assert.equal(createDmDetailQueue({dataDir:dir}).status().pending,3999)
}))
