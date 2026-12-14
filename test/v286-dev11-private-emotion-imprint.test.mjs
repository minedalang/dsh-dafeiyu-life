import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {join} from 'node:path'
import {createLifeMemoryGateway,episodeHalfLife} from '../lib/life-memory-gateway.mjs'
import {createLifeMemoryCoordinator} from '../lib/life-memory-coordinator.mjs'
import {createPrivateConversationExperiences} from '../lib/private-conversation-experiences.mjs'
import {createBackup,createLifeMemoryBackup,restoreLifeMemoryBackup} from '../lib/data-backup.mjs'
const DAY=86400000,tag='a'.repeat(16),start=1800000000000
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'fish-private-imprint-'));let clock=start,imprint,scope=tag
 const gateway=createLifeMemoryGateway({dataDir:root,now:()=>clock,getAccountTag:()=>scope,getConfig:()=>({mainSessionMemoryHalfLifeDays:30}),logger:{warn(){}}})
 const coordinator=createLifeMemoryCoordinator({dataDir:root,memoryGateway:gateway,lifeReflection:{addEvents(){return {added:1}}},getAccountTag:()=>scope,now:()=>clock,logger:{warn(){}}})
 const worker=createPrivateConversationExperiences({dataDir:root,getAccountTag:()=>scope,now:()=>clock,invokeModel:async prompt=>{
  assert.match(prompt,/"emotion_imprint":0\.4/);assert.match(prompt,/不是默认值/);const rows=JSON.parse(prompt.match(/<conversation_data>(\[.*?\])<\/conversation_data>/s)[1]);return JSON.stringify({experiences:[{kind:'mutual',text:'我和对方这次认真讨论了学习方法，交流让我感到温暖。',evidence:rows.map(x=>x.id),...(imprint===undefined?{}:{emotion_imprint:imprint})}]})
 },recordEvents:(...args)=>coordinator.recordEvents(...args),logger:{warn(){}}})
 t.after(()=>{worker.stop?.();coordinator.stop();gateway.close();rmSync(root,{recursive:true,force:true})})
 return {root,gateway,coordinator,worker,rows:()=>JSON.parse(readFileSync(gateway.file,'utf8')).episodes,setClock:n=>clock=n,scope:s=>scope=s,async exchange(role,value,event){imprint=value;assert.equal((await worker.observe({uid:'123',role,eventId:event,text:'今天的学习方法很有趣',at:clock})).ok,true);assert.equal((await worker.observe({uid:'123',role,direction:'outgoing',eventId:event+'-out',text:'和你一起讨论学习真开心',at:clock+1})).ok,true);clock+=21*60000;return worker.tick()}}
}
test('trusted DM extraction passes independent imprint through real coordinator and gateway; backup and forgetting preserve privacy',async t=>{
 const s=setup(t);assert.equal((await s.exchange('owner',1,'strong')).created,1);assert.equal((await s.exchange('friend',undefined,'legacy')).created,1)
 const strong=s.rows().find(e=>e.visibility==='owner-private'),plain=s.rows().find(e=>e.visibility==='friend-private');assert.equal(strong.emotionImprint,1);assert.equal(plain.emotionImprint,undefined);assert.equal(strong.importance,plain.importance);assert.equal(episodeHalfLife(strong,30),episodeHalfLife(plain,30)*1.6)
 assert.equal(JSON.parse(createBackup({root:s.root,config:{},sqlite:{}}).files['life-memory/episodic.json']).episodes.length,0)
 const backup=createLifeMemoryBackup(s.root),name='life-memory/episodic.json',old=structuredClone(backup),data=JSON.parse(old.files[name]);delete data.episodes.find(e=>e.id===strong.id).emotionImprint;old.files[name]=JSON.stringify(data);old.hashes[name]=createHash('sha256').update(JSON.stringify(old.files[name])).digest('hex');restoreLifeMemoryBackup(s.root,old);assert.equal(s.rows().find(e=>e.id===strong.id).emotionImprint,1)
 // Original archive has no imprint or DM-derived prose.
 const archive=readFileSync(join(s.root,'life-memory','archive',new Date(start).toISOString().slice(0,7)+'.jsonl'),'utf8');assert.doesNotMatch(archive,/emotionImprint|交流让我感到温暖/)
 s.setClock(start+1000*DAY);s.gateway.decay();assert.ok(s.rows().every(e=>e.stage==='forgotten'&&e.emotionImprint===undefined));restoreLifeMemoryBackup(s.root,backup);assert.ok(s.rows().every(e=>e.stage==='forgotten'&&e.emotionImprint===undefined))
})
test('malformed optional DM imprint cannot be admitted or fabricate a memory',async t=>{
 const s=setup(t);const result=await s.exchange('friend','1','invalid');assert.equal(result.ok,false);assert.equal(result.reason,'retry-pending');assert.deepEqual(s.rows(),[]);assert.ok(s.worker.status().pendingMessages>0)
})
