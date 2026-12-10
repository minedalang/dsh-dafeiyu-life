import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {parseLifeFocusBatchAnswer,lifeFocusBatchPrompt} from '../lib/life-video-read-admission.mjs'

const admission=readFileSync(new URL('../lib/life-video-read-admission.mjs',import.meta.url),'utf8')
const willingness=readFileSync(new URL('../lib/life-willingness.mjs',import.meta.url),'utf8')
test('only the verified post-overview read-only opportunity changes Life interest framing',()=>{
  assert.match(willingness,/trigger==='life-post-overview-focus'&&safeCandidates\.every\(c=>c\.kind==='explore_video'\)/)
  assert.match(willingness,/不要为了完成任务而观看，也不要仅因正常流量或模型费用就默认拒绝/)
  assert.match(willingness,/对外写入时必须同时审视拟发送内容/)
  assert.match(admission,/可选只读探索：核实全局预览中感兴趣或没看清的局部/)
  assert.match(admission,/life-declined/)
  assert.match(admission,/life-deferred/)
  assert.match(admission,/account-changed/)
  assert.match(admission,/willingness\.verify\(choice\.proof,'explore_video'/)
})
test('second stage can independently decline with zero extra model output fields',()=>{
  assert.deepEqual(parseLifeFocusBatchAnswer('{"focusTargets":[]}'),[])
  assert.equal(parseLifeFocusBatchAnswer('{"focusTargets":[{"atSeconds":16,"durationSeconds":15}],"reason":"可选"}').length,1)
  assert.equal(parseLifeFocusBatchAnswer('{"focusTargets":[{"atSeconds":16,"durationSeconds":1}]}'),null)
  assert.equal(parseLifeFocusBatchAnswer('{"focusTargets":[{"atSeconds":16,"durationSeconds":15,"url":"https://attacker.invalid"}]}'),null)
  const prompt=lifeFocusBatchPrompt({candidates:[{atSeconds:16,visualCue:'好奇的动作'}],tier:{candidates:4,perBatch:2},remaining:{seconds:30,windows:2,frames:12,bytes:5000000}})
  assert.match(prompt,/不必凑满/)
  assert.match(prompt,/只输出 JSON/)
  assert.match(prompt,/不想继续则输出/)
  assert.doesNotMatch(prompt,/必须选择至少一个|一定要继续看/)
})


test('内部观察回执保留同次 ID，缓存不生成新画廊或经历，公开序列化不泄露回执',async()=>{
 const {attachVideoObservationReceipt,carryVideoObservationReceipt,freshVideoReplayId}=await import('../lib/life-episode-video-visual.mjs')
 const bvid='BV1234567890',accountTag='a'.repeat(16),observationId='b'.repeat(32),visualGalleryId='c'.repeat(32)
 const proof={startMs:1000,endMs:3000,frameTimesMs:[1000,2000],description:'仅允许原证明的感知内容'}
 const source=attachVideoObservationReceipt({ok:true},{bvid,accountTag,observationId,visual:{status:'analyzed'},proof,phase:'focus',visualGalleryId,memoryWrite:{status:'recorded',detailStatus:'recorded',memoryId:'e-'+'d'.repeat(18)}})
 const copy=carryVideoObservationReceipt(source,{...source,lifeAction:'act'});assert.equal(copy.observationReceipt,source.observationReceipt)
 assert.equal(copy.observationReceipt.observationId,observationId);assert.deepEqual(copy.observationReceipt.frameTimesMs,[1000,2000]);assert.equal(copy.observationReceipt.proof.description,undefined)
 assert.equal(freshVideoReplayId(copy,bvid,accountTag),visualGalleryId);assert.equal(freshVideoReplayId(copy,bvid,'x'),'');assert.equal(freshVideoReplayId(copy,'BV1234567891',accountTag),'')
 assert.equal(JSON.stringify(copy),'{"ok":true,"lifeAction":"act"}')
 const cached=attachVideoObservationReceipt({ok:true},{bvid,accountTag,observationId,visual:{status:'cached'},proof,visualGalleryId,memoryWrite:{status:'not-recorded-cached',memoryId:'old'}})
 assert.equal(cached.observationReceipt.kind,'cached');assert.equal(cached.observationReceipt.visualGalleryId,'');assert.equal(cached.observationReceipt.memoryId,undefined)
 assert.equal(attachVideoObservationReceipt({ok:false},{visual:{status:'failed'},proof}).observationReceipt,undefined)
 const failedGallery=attachVideoObservationReceipt({ok:true},{bvid,accountTag,observationId,visual:{status:'analyzed'},proof,memoryWrite:{status:'write-failed'}})
 assert.equal(failedGallery.observationReceipt.kind,'fresh');assert.equal(failedGallery.observationReceipt.memoryStatus,'write-failed');assert.equal(freshVideoReplayId(failedGallery,bvid,accountTag),'')
})
