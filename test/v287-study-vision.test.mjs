import test from 'node:test'
import assert from 'node:assert/strict'
import {createStudyActivity,videoActivity} from '../lib/study-session-activity.mjs'
import {withAvailableVision} from '../lib/scoped-native-vision-read.mjs'
import {VideoReadFailure} from '../lib/video-visual-failure.mjs'
import {localStudyVision} from '../lib/life-study-vision.mjs'
import {createLocalVisionModelManager} from '../lib/local-vision-model-manager.mjs'
import {attachVideoObservationReceipt} from '../lib/life-episode-video-visual.mjs'
const current=()=>true,bvid='BV1abc234567',account='a'.repeat(16),identity=()=> 'active'
const signal=new AbortController().signal,modelId='qwen3.5-4b'
const busy=()=>new VideoReadFailure('vision-native-runtime-busy','occupied')
test('真实视频与搜索投影独立于学习开关，忙碌、转写、缓存、部分观察和无回执分别呈现',async()=>{
 let hints=0
 const a=createStudyActivity(Date.now,()=>hints++),opts={current,name:'bili_watch_video',identity,bvid,account}
 const value={ok:true,bvid,speechAttempt:{status:'asr-success'},visualOutcome:{code:'vision-native-runtime-busy'},error:'secret',subtitle:{text:'secret'}}
 Object.defineProperty(value,'visionOccupied',{value:'视觉推理'})
 let release
 const pending=a.track(opts,()=>new Promise(resolve=>{release=resolve}))
 assert.equal(a.snapshot(identity())[0].state,'running')
 release(value);assert.equal(await pending,value)
 assert.equal(hints,2);assert.equal(a.snapshot(identity())[0].occupied,'视觉推理')
 assert.equal(a.snapshot(identity())[0].state,'busy')
 assert.equal(a.snapshot(identity())[0].speech,'asr-success')
 assert.equal(a.snapshot(identity())[0].replay,false)
 assert.deepEqual(a.snapshot('other'),[])
 await a.track({...opts,name:'bili_search',bvid:undefined},async()=>JSON.stringify({keyword:'secret',videos:[{bvid}]}))
 assert.equal(a.snapshot(identity())[0].state,'found')
 assert.doesNotMatch(JSON.stringify(a.snapshot(identity())),/secret/)
 assert.equal(videoActivity({...value,observationReceipt:{accountTag:account,bvid,phase:'global',frameTimesMs:[1]}},bvid,account).state,'busy')
 for(const [status,phase,want] of [['cached','global','cached'],['vision_incomplete','partial','partial'],['analyzed','global','seen']]){
   const v=attachVideoObservationReceipt({...value},{bvid,accountTag:account,phase,visual:{status},proof:{bvid},frameTimesMs:[15]})
   assert.equal(videoActivity(v,bvid,account).state,want)
   assert.equal(videoActivity(v,bvid,'other').replay,false)
 }
 await assert.rejects(a.track(opts,()=>{throw Error('secret')}),/secret/)
 assert.equal(a.snapshot(identity())[0].state,'unconfirmed')
 let live=true
 await a.track({...opts,current:()=>live},async()=>{live=false;return value})
 assert.equal(a.snapshot(identity()).length,3)
 a.suggestion(identity(),{ok:true,status:'instant'},{title:'速写',goal:'测试'})
 assert.equal(a.snapshot(identity())[0].kind,'instant')
 a.clearNotes(identity())
 assert.equal(a.snapshot(identity()).length,3)
 for(let i=0;i<20;i++)a.suggestion(identity(),{ok:true,id:i+1})
 assert.equal(a.snapshot(identity()).length,12)
})
test('共享视觉等待仅重试入场前争用，保持独占、超时、取消和换号语义',async()=>{
 let calls=0,consumed=0
 const runtime={withVisionRuntime(id,fn){calls++;if(calls===1)throw busy();return fn({model:id})}}
 assert.equal(await withAvailableVision(runtime,modelId,lease=>{consumed++;return lease.model},{isCurrent:current,waitMs:1000}),modelId)
 assert.equal(calls,2);assert.equal(consumed,1)
 await assert.rejects(withAvailableVision(runtime,modelId,()=>{throw busy()},{isCurrent:current}),{code:'vision-native-runtime-busy'})
 assert.equal(calls,3)
 const occupied={withVisionRuntime(){throw busy()}}
 await assert.rejects(withAvailableVision(occupied,modelId,assert.fail,{isCurrent:current,waitMs:0}),{code:'vision-native-runtime-busy'})
 const ac=new AbortController()
 const waiting=withAvailableVision(occupied,modelId,assert.fail,{isCurrent:current,signal:ac.signal})
 ac.abort();await assert.rejects(waiting,{name:'AbortError'})
 let live=true
 const pending=withAvailableVision(occupied,modelId,assert.fail,{isCurrent:()=>live,waitMs:10})
 live=false;await assert.rejects(pending,{code:'vision-scope-changed'})
})
const input={images:[Buffer.from('board'),Buffer.from('lines')],review:true,task:'critique',label:'示例',times:[1]}
const answer={review:'局部遮挡',next:'再看侧面'}
test('内置模型使用租约的多图请求，输出截断、模型错配及撤权不给结果',async()=>{
 let active=true,count=0,finish='stop',swap=false
 const runtime={withVisionRuntime(id,fn){return fn({model:id,signal,request:async body=>{
   assert.equal(body.model,modelId);assert.equal(body.stream,false)
   const blocks=body.messages[0].content
   assert.deepEqual(blocks.slice(1).map(b=>b.image_url.url),['data:image/jpeg;base64,Ym9hcmQ=','data:image/png;base64,bGluZXM='])
   if(swap)active=false
   return {choices:[{finish_reason:finish,message:{content:JSON.stringify(answer)}}]}
 }})}}
 const opts={mode:'independent_native',input,modelId,current:()=>active,runtime,signal,onDispatch:()=>count++}
 assert.deepEqual(await localStudyVision(opts),answer)
 finish='length';assert.equal(await localStudyVision(opts),null)
 assert.equal(await localStudyVision({...opts,runtime:{withVisionRuntime:(_,fn)=>fn({model:'wrong'})}}),null)
 finish='stop';swap=true;assert.equal(await localStudyVision(opts),null)
 assert.equal(count,3)
})
test('Ollama 只能复看已验收的固定模型，摘要变更即撤销结果，发送真实原始数据',async()=>{
 let digest='a'.repeat(64),change=false,count=0
 const ollama=createLocalVisionModelManager({fetchImpl:async(url,opts)=>{
   assert.ok(url.startsWith('http://127.0.0.1:11434/api/'));assert.equal(opts.redirect,'error')
   if(url.endsWith('/api/tags'))return Response.json({models:[{name:'qwen3.5:4b',digest:'sha256:'+digest}]})
   const data=JSON.parse(opts.body)
   if(data.format==='json'){
     assert.equal(data.model,'qwen3.5:4b')
     assert.deepEqual(data.messages[0].images,['Ym9hcmQ=','bGluZXM='])
     if(change)digest='b'.repeat(64)
   }
   return Response.json({done:true,done_reason:'stop',message:{content:JSON.stringify(answer)}})
 }})
 const opts={mode:'independent_local',input,modelId,current,ollama,signal,onDispatch:()=>count++}
 assert.equal(await localStudyVision(opts),null)
 assert.equal(count,0)
 const {reviewId}=await ollama.verifyId(modelId)
 await ollama.review(modelId,{reviewId,accepted:true})
 assert.deepEqual(await localStudyVision(opts),answer)
 change=true;assert.equal(await localStudyVision(opts),null)
 assert.equal(await localStudyVision(opts),null)
 assert.equal(count,2)
})

test('同一参考改稿对照使用两份 PNG，新场景检验第三张仍为 JPEG',async()=>{
 const types=[]
 const runtime={withVisionRuntime(id,fn){return fn({model:id,signal,request:async body=>{
   types.push(body.messages[0].content.slice(1).map(image=>image.image_url.url.split(';')[0]))
   return {choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}
 }})}}
 for(const task of ['critique','validateDrawing']){
   const triple={...input,task,compare:task==='critique',images:[...input.images,Buffer.from('old')]}
   assert.deepEqual(await localStudyVision({mode:'independent_native',input:triple,modelId,current:()=>true,runtime,signal,onDispatch(){}}),answer)
 }
 assert.deepEqual(types,[['data:image/jpeg','data:image/png','data:image/png'],['data:image/jpeg','data:image/png','data:image/jpeg']])
})

test('主会话参考图片只交给已绑定的内置视觉租约，拒绝其他路由',async()=>{
 const answer={features:'弧形轮廓',doubt:'角度不确定'}
 let count=0
 const opts={modelId,signal,current:()=>true,onDispatch:()=>count++,input:{task:'privateReference',type:'png',images:[Buffer.from('lines')]},
   runtime:{withVisionRuntime(id,fn){return fn({model:id,signal,request:async body=>{
     const blocks=body.messages[0].content
     assert.equal(blocks.length,2);assert.equal(blocks[1].image_url.url,'data:image/png;base64,bGluZXM=')
     assert.match(blocks[0].text,/非真人绘画主体/)
     return {choices:[{finish_reason:'stop',message:{content:JSON.stringify(answer)}}]}
   }})}},ollama:{reviewStudyImages:assert.fail}}
 for(const mode of ['independent_dsh','independent_local'])assert.equal(await localStudyVision({...opts,mode}),null)
 assert.equal(count,0)
 assert.deepEqual(await localStudyVision({...opts,mode:'independent_native'}),answer)
 assert.equal(count,1)
})
