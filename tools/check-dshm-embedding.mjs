// Offline real-weight acceptance. Only synthetic episodes, no account/network.
// DSHM_SANDBOX_HOME must point to a trusted host layout. Optional second
// argument is a trusted desktop llama-server for cross-runtime comparison.
import assert from 'node:assert/strict'
import {mkdtemp,copyFile,mkdir,rm} from 'node:fs/promises'
import {join,dirname,isAbsolute} from 'node:path'
import {tmpdir} from 'node:os'
import {createEmbeddingRuntimeManager} from '../lib/embedding-runtime-manager.mjs'
import {probeDshmEmbedding} from '../lib/dshm-embedding.mjs'
import {createEmbeddingMemoryIndex} from '../lib/embedding-memory-index.mjs'
import {buildVideoExplorationEvent} from '../lib/video-experience.mjs'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'
import {createMemoryRetriever} from '../lib/memory-retriever.mjs'
import {createLifeOpportunities,retainedThoughtReference} from '../lib/life-opportunities.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {streamFetch} from '../lib/host-network.mjs'

const [file,desktop]=process.argv.slice(2)
assert.ok(file&&isAbsolute(file)&&(!desktop||isAbsolute(desktop)),'Supply absolute GGUF and optional desktop server paths')
const hostEmbedding=probeDshmEmbedding()
assert.ok(hostEmbedding,'No host llama_cpp binding')
const dir=await mkdtemp(join(tmpdir(),'life-semantic-'))
const create=(server='')=>createEmbeddingRuntimeManager({dataDir:dir,hostOnly:true,cpuOnly:true,
  hostRuntime:server,hostEmbedding:server?null:hostEmbedding,fetchImpl:(url,options)=>{
    assert.equal(new URL(url).hostname,'127.0.0.1')
    return streamFetch(url,options)
  }})
const A='a'.repeat(16),B='b'.repeat(16),bvid='BV1234567890',at=Date.now()-5000
const query='下雨时用来挡水的物品',detail='朱红雨伞靠在玻璃门旁边，人物缓慢转身。'
const cfg=()=>({mainSessionMemoryEnabled:true,mainSessionMemoryEmbeddingEnabled:true,mainSessionMemoryHalfLifeDays:1})
let scope=A,clock=at+2000,manager,gate
const live=()=>scope===A
const book=()=>createLifeSkillLearning({stateDir:dir})
const thoughts=()=>createLifeOpportunities({stateDir:dir,getCredential:()=>({}),getAccountTag:()=>scope})
function open(){
  gate=createLifeMemoryGateway({dataDir:dir,getAccountTag:()=>scope,getConfig:cfg,now:()=>clock,admitMemoryDetails:()=>true})
  const index=createEmbeddingMemoryIndex({dataDir:dir,provider:manager})
  const retriever=createMemoryRetriever({getMemories:()=>[],getConfig:cfg,
    getEpisodes:(q,o)=>gate.recall({query:q,...o}),getEpisodeCandidates:o=>gate.semanticCandidates(o),
    getVisualExperiences:o=>gate.recentVisualExperienceContext(o),getVisualDetailCandidates:o=>gate.visualDetailCandidates(o),
    groupVideoEpisodes:(rows,o)=>gate.videoRecallGroups(rows,o),semanticSearch:(q,c,o)=>index.search(q,c,o)})
  return {index,retriever}
}
try{
  manager=create(desktop)
  await mkdir(dirname(manager.paths.modelPath),{recursive:true})
  await copyFile(file,manager.paths.modelPath)
  await manager.start()
  const first=open()
  const event=buildVideoExplorationEvent({bvid,operationId:'evidence-timeline-abc',at,source:'bili-life',accountTag:A,autonomousSelected:true,
    info:{ok:true,bvid,title:'室内场景'},visual:{ok:true,bvid,status:'analyzed',image_source:'B站低清预览',times:[2,8,15],description:'一段室内人物的静态展示。'}})
  assert.equal(gate.recordEvents([event]).added,1)
  const id=gate.videoEvidenceTrace({accountTag:A,bvid})[0].memoryId
  assert.equal(gate.attachMemoryDetails({memoryId:id,accountTag:A,fragments:[{fragmentId:'frame-0001',type:'observed-scene',
    sourceRef:'verified:frame:0001',certainty:'model-observation',content:detail,timeAnchorMs:[2000,2000]}]}).ok,true)
  const corpus=first.retriever.embeddingCorpus()
  const key='visual-fragment:'+id+':frame-0001'
  assert.ok(corpus.some(x=>x.id===key))
  await first.index.initialize()
  assert.ok((await first.index.sync(corpus)).ok)
  const previous=await manager.embedQuery(query)
  const store=thoughts(),text='想了解雨伞在室内场景中的色彩搭配'
  assert.ok(store.updateThoughts({accountTag:A,offered:[],updates:[{op:'retain',text}],isCurrent:live}).ok)
  const ref=retainedThoughtReference(A,store.retainedThoughts(A)[0].id)
  const skills=book()
  assert.ok(skills.manage(A,{op:'studyPermission',key:'enabled',enabled:true,revision:skills.inspect(A).revision},live).ok)
  const offer=skills.offer(A,{existingOnly:true,studyOnly:true,ideaCandidates:[{ref,text}]})
  const topic=await offer.study({kind:'study',interestOnly:true,title:'室内配色',goal:'练习雨伞与背景的颜色搭配',newReason:'当前没有静物配色练习的课题',learningTrack:'skill',ideaRef:ref},live)
  assert.ok(topic.ok,JSON.stringify(topic))
  gate.close();gate=null;await manager.shutdown()
  manager=create();await manager.start()
  const restarted=open(),{index,retriever}=restarted
  assert.ok(await index.initialize())
  const sync=await index.sync(retriever.embeddingCorpus())
  assert.ok(sync.ok);assert.equal(sync.embedded,0);assert.equal(sync.removed,0)
  assert.equal(book().inspect(A).study.projects.find(x=>x.id===topic.id)?.ideaRef,ref)
  assert.equal(retainedThoughtReference(A,thoughts().retainedThoughts(A)[0].id),ref)
  const next=await manager.embedQuery(query)
  const cosine=next.reduce((s,x,i)=>s+x*previous[i],0)/Math.hypot(...next)/Math.hypot(...previous)
  assert.ok(cosine>.99,'Cross-runtime mismatch')
  const match=await index.search(query,corpus,{readOnly:true})
  assert.ok(match.items.some(x=>x.id===key))
  const rows=await retriever.contextualVisualRecall({accountTag:A,queries:[query],limit:2,recentFallback:false})
  assert.equal(rows[0]?.memoryId,id)
  assert.deepEqual(rows[0]?.detailCue?.part?.timeAnchorMs,[2000,2000])
  const valid=()=>retriever.validateContextualVisualRecall({accountTag:A,rows})
  assert.ok(valid());scope=B;assert.equal(valid(),false);assert.equal(book().inspect(B).study.projects.length,0)
  scope=A;clock+=14*86400000;assert.equal(valid(),false)
  assert.ok(!retriever.embeddingCorpus().some(x=>x.id===key))
  console.log(JSON.stringify({from:desktop?'desktop':'stdio',to:'stdio',cosine,dimension:next.length,
    reused:sync.indexed,regenerated:sync.embedded,anchorMs:2000,ideaSkillLink:true,accountAndDecayChecked:true}))
}finally{
  gate?.close()
  await manager?.shutdown()
  await rm(dir,{recursive:true,force:true})
}
