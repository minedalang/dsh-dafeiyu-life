import test from 'node:test'
import assert from 'node:assert/strict'
import {deliverJsonContext,deliverTextContext,contextDeliveryNotice,completeContextRowCount,deliverRecentJsonRows} from '../lib/context-delivery.mjs'
import {continuationPrompt,deliveredObservation,deliveredFocusFeeling,deliveredEpisodeObservation,deliveredPublicRecallHistory,parseContinuationDecision} from '../lib/life-continuation.mjs'
import {ownerPublicMaterial} from '../lib/owner-contact-expression.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

const BV='BV1234567890',ID='a'.repeat(24)

test('actual model payload is bounded and partial evidence is explicitly disclosed without private text',()=>{
  const secret='PRIVATE_DM_CONTENT_DO_NOT_LOG'
  const source=Array.from({length:14},(_,n)=>({id:`candidate-${n}`,source:'video',verified:n%2===0,body:secret.repeat(35)}))
  const {text,report}=deliverJsonContext(source,850,{scene:'candidate-evidence'})
  assert.ok(text.length<=850)
  assert.doesNotThrow(()=>JSON.parse(text))
  assert.equal(report.schema,'life-context-delivery/v1')
  assert.equal(report.status,'partial')
  assert.equal(report.sourceCounts.items,14)
  assert.ok(report.includedCounts.items<=14)
  assert.equal(report.rawContentStored,false)
  assert.doesNotMatch(JSON.stringify(report),/PRIVATE_DM|candidate-13|BV123/)
  assert.match(contextDeliveryNotice([report]),/未进入本轮模型的内容未知/)
  assert.doesNotMatch(contextDeliveryNotice([report]),/PRIVATE_DM/)
  assert.equal(source[13].body,secret.repeat(35),'source is not changed or erased')
})

test('complete, unavailable, and source-unread status cannot be confused',()=>{
  const full=deliverJsonContext([{id:'a',verified:true}],500,{scene:'verified-experience'})
  assert.equal(full.report.status,'complete')
  assert.equal(contextDeliveryNotice([full.report]),'')
  const compact=deliverTextContext('重要的更正：'.repeat(450),150,{scene:'life-voice'})
  assert.equal(compact.report.status,'partial')
  assert.match(compact.text,/省略/)
  const invalid={};invalid.self=invalid
  const missing=deliverJsonContext(invalid,350,{scene:'read-only-world'})
  assert.equal(missing.report.status,'unavailable')
  assert.ok(missing.report.missingCriticalEvidence)
  assert.doesNotMatch(JSON.stringify(missing.report),/self/)
})

test('Life continuation reports clipped voice and verified read yield without new write permission',()=>{
  const voice='开头'.repeat(1000)+'隐藏重要否定'.repeat(2000)+'末尾'.repeat(1000)
  const events={ok:true,kind:'discussion',verified:true,description:'细节'.repeat(800),novel:false}
  const menu=[{action:'observe_video',id:ID,bvid:BV,viewDepths:['standard','deep']}]
  const prompt=continuationPrompt(menu,voice,{recentVerifiedReadYield:events})
  assert.match(prompt,/life-voice:partial/)
  assert.match(prompt,/recent-verified-read:partial/)
  assert.match(prompt,/不能据此推断|不得推断已阅读/)
  assert.match(prompt,/隐藏重要否定|省略/)
  assert.match(prompt,/当前合法行动菜单/)
  assert.match(prompt,/BV1234567890/)
  assert.ok(prompt.length<11000,'model context remains bounded')
})


test('real Life willingness model receives delivery warning while exact candidate menu is preserved',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'v282-context-life-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  let modelInput='',trace=[]
  const entry={voice:'生活情绪'.repeat(1000),world:'公开环境'.repeat(700),
    experience:{summary:'历史更正'.repeat(1100),verified:true}}
  const life=createLifeWillingness({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),
    enabled:()=>true,getContext:async()=>entry,
    beginTrace:()=>({step:(kind,data)=>trace.push({kind,data}),finish:()=>{}}),
    invokeModel:async prompt=>{modelInput=prompt;return JSON.stringify({action:'skip',reason:'暂时想休息'})}})
  const result=await life.decide({sourceKey:'v282-context-delivery-case',trigger:'context-test',
    candidates:[{id:'candidate-a',kind:'reflect',label:'回顾今天'},
      {id:'candidate-b',kind:'rest',label:'暂停休息'}],
    evidence:{candidateEvidence:{'candidate-a':{id:'candidate-a',verified:true,details:'公开素材'.repeat(900)},
      'candidate-b':{id:'candidate-b',verified:true,details:'公开素材'.repeat(900)}}}})
  assert.equal(result.action,'skip')
  assert.ok(modelInput.includes('life-voice:partial'),'model prompt should include life-voice:partial')
  assert.ok(modelInput.includes('read-only-world:partial'),'model prompt should include read-only-world:partial')
  assert.ok(modelInput.includes('verified-experience:partial'),'model prompt should include verified-experience:partial')
  assert.ok(modelInput.includes('candidate-evidence:partial'),'model prompt should include candidate-evidence:partial')
  assert.ok(modelInput.includes('candidate-a'),'model prompt should include candidate-a')
  assert.ok(modelInput.includes('candidate-b'),'model prompt should include candidate-b')
  assert.ok(modelInput.includes('未进入本轮模型的内容未知'),'model prompt should include 未进入本轮模型的内容未知')
  assert.ok(trace.some(s=>s.kind==='journal'&&s.data.code==='life-context-partial'))
  assert.ok(trace.every(s=>!JSON.stringify(s).includes('历史更正')),'no model prose in trace')
})


test('CP4 exact delivered observation survives duplicate menu candidates; cross-section text is not proof',()=>{
 const notes=['木桌上的一架纸飞机慢慢地穿过橘色的灯光落到蓝色的布帘后面，小猫从门边探出脑袋看着它。']
 const candidates=[2,8,15].map(n=>({startSeconds:n,endSeconds:n+5,reason:notes[0].repeat(4)}))
 const source={bvid:BV,untrustedObservationNotes:notes,focusCandidates:candidates,initialFocusCandidates:candidates}
 const menu=[{action:'focus_video',id:ID,bvid:BV,candidates},{action:'abandon_exploration',id:ID}]
 const fields={},prompt=continuationPrompt(menu,'',{visualObservation:source},fields)
 assert.ok(prompt.includes(JSON.stringify(menu)))
 assert.ok(deliveredObservation(fields.visualObservation,source,'untrustedObservationNotes'))
 assert.equal(source.focusCandidates.length,3)
 assert.equal(deliveredObservation({...fields.visualObservation,bvid:'BV0000000000'},source,'untrustedObservationNotes'),false)
 const large={bvid:BV,untrustedObservationNotes:['观察摘要'.repeat(1000)]}
 const cross=continuationPrompt([...menu,{action:'write_dynamic',sources:[large]}],'',{visualObservation:large},fields)
 assert.ok(cross.includes(JSON.stringify(large.untrustedObservationNotes)))
 assert.equal(deliveredObservation(fields.visualObservation,large,'untrustedObservationNotes'),false)
 const view={observation_ref:'focus-one',untrustedObservationNotes:notes}
 assert.equal(deliveredFocusFeeling({bvid:BV,focusFeelingWindows:[view]},BV,view),true)
 assert.equal(deliveredFocusFeeling({bvid:BV,focusFeelingWindows:[{...view,untrustedObservationNotes:[]}]},BV,view),false)
 assert.equal(deliveredFocusFeeling({bvid:BV,focusFeelingWindows:[view]},'BV0000000000',view),false)
 assert.equal(parseContinuationDecision('{"action":"stop"}',menu).action,'stop')
})


test('CP6 branch evidence contains only the complete actually delivered observation, never previous projections',()=>{
 const notes=['木桌上有纸飞机缓慢滑过蓝色布帘']
 const focusWindow={startMs:5000,endMs:10000,frameCount:2,source:'decoded-public-video-focus',cid:'456',sourceAlignment:'different-source-cids-not-time-aligned',untrustedObservationNotes:['局部画面里纸飞机从左侧进入']},
   another={observation_ref:'focus-two',...focusWindow,startMs:15000,endMs:20000,untrustedObservationNotes:['独立局部画面中的窗户']},
   visual={bvid:BV,source:'low-resolution-preview',frameCount:2,fromMs:5000,toMs:10000,cid:'123',untrustedObservationNotes:notes,focusWindow,focusFeelingWindows:[another],focusCandidates:[{private:'DO_NOT_COPY_CANDIDATE'}]},
   speech={bvid:BV,source:'official-subtitles',textExcerpt:'这是一段独立字幕摘录'}
 const fields={},menu=[{action:'consider_inner_life'}]
 continuationPrompt(menu,'',{visualObservation:visual,speechObservation:speech,lifeSituation:{lifeState:{status:'unavailable'},private:'DO_NOT_COPY_HISTORY'}},fields)
 const next=deliveredEpisodeObservation(BV,fields,visual,speech)
 assert.deepEqual(next.visual.untrustedObservationNotes,notes);assert.equal(next.visual.overview.cid,'123')
 assert.deepEqual(next.focusWindow,focusWindow);const {observation_ref,...publicFocus}=another;assert.deepEqual(next.focusWindows,[publicFocus]);assert.deepEqual(next.speech,speech)
 assert.doesNotMatch(JSON.stringify(next),/DO_NOT_COPY|focusCandidates/)
 assert.equal(deliveredEpisodeObservation('BV0000000000',fields,visual,speech),null)
 next.focusWindow.untrustedObservationNotes[0]='mutation';assert.notEqual(next.focusWindow.untrustedObservationNotes[0],visual.focusWindow.untrustedObservationNotes[0])
 const focusOnly={...visual,untrustedObservationNotes:[],focusFeelingWindows:[]}
 continuationPrompt(menu,'',{visualObservation:focusOnly},fields)
 assert.deepEqual(deliveredEpisodeObservation(BV,fields,focusOnly,null).focusWindow,focusWindow)
 const largeSpeech={...speech,textExcerpt:'需保留但未完整交付的文字'.repeat(250)}
 const largeVisual={...visual,untrustedObservationNotes:['不完整视觉'.repeat(650)],focusWindow:null,focusFeelingWindows:[]}
 continuationPrompt(menu,'',{visualObservation:largeVisual,speechObservation:largeSpeech},fields)
 assert.equal(deliveredEpisodeObservation(BV,fields,largeVisual,largeSpeech),null)
 continuationPrompt(menu,'',null,fields)
 assert.equal(fields.visualObservation,null);assert.equal(fields.speechObservation,null);assert.equal(fields.lifeSituationWorld,null)
 assert.equal(deliveredEpisodeObservation(BV,fields,visual,speech),null)
})

test('CP6 complete recall group delivery, not clipped text, previous groups or misses',()=>{
 const found={status:'found',rows:[{memoryId:'internal-memory-id'}],evidence:[{bvid:BV,untrustedSceneNotes:['核验范围之内的完整观察']}]}
 const clipped={status:'found',rows:[{memoryId:'other-internal-id'}],evidence:[{bvid:'BV0000000000',untrustedSceneNotes:['需要截断的长观察'.repeat(700)]}]}
 const miss={status:'not-found',rows:[],evidence:[]}
 const menu=[{action:'consider_inner_life'}],fields={}
 continuationPrompt(menu,'',{publicRecallResults:[found,clipped,miss].map(({status,evidence})=>({status,evidence}))},fields)
 assert.ok(Array.isArray(fields.publicRecallResults))
 assert.deepEqual(deliveredPublicRecallHistory(fields.publicRecallResults,[found,clipped,miss]),[found])
 // A source row matching a different section or a previous model request
 // cannot count as delivery in this choice.
 continuationPrompt(menu,'',null,fields)
 assert.deepEqual(deliveredPublicRecallHistory(fields.publicRecallResults,[found]),[])
})

test('pre-projected authorized world reports omitted source while actual model rows stay unchanged',()=>{
 const row={action:'dynamic_post',summary:'核验过的公开行动'},missing={ownText:'未提供的长公开表达'.repeat(150)}
 const world={publicInterests:[],relatedPublicMemories:[],recentCompletedPublicActions:[row]}
 const source={...world,recentPublicWords:[missing]}
 const d=deliverJsonContext(world,1100,{scene:'read-only-world',source})
 assert.equal(d.text,JSON.stringify(world))
 assert.equal(d.report.status,'partial')
 assert.equal(d.report.sourceChars,JSON.stringify(source).length)
 assert.equal(d.report.includedChars,JSON.stringify(world).length)
 assert.doesNotMatch(JSON.stringify(d.report),/未提供的长公开表达/)
 const fields={},p=continuationPrompt([{action:'stop'}],'',{lifeSituation:world,lifeSituationWorldSource:source},fields)
 assert.deepEqual(fields.lifeSituationWorld,world)
 assert.match(p,/read-only-world:partial/)
 assert.ok(!p.includes(missing.ownText))
 assert.equal(completeContextRowCount([row,row,missing],[row,{...missing,ownText:'截断'}]),1)
 assert.equal(completeContextRowCount([row],[row,row]),1)
 assert.equal(completeContextRowCount([row],null),0)
 assert.equal(deliverJsonContext(world,1100,{scene:'read-only-world',source:world}).report.status,'complete')
})

test('owner tool receipts keep the newest whole records, with a valid bounded fallback and explicit omitted source',()=>{
 const records=[{action:'search',summary:'较早结果'.repeat(200)},{action:'memory_search',items:[{summary:'最近找到的一条完整经历'.repeat(45)}]},{action:'watch',summary:'当轮最后的核验结果'}]
 const delivery=deliverRecentJsonRows(records,1000)
 assert.deepEqual(JSON.parse(delivery.text),records.slice(1))
 assert.equal(delivery.report.status,'partial');assert.equal(delivery.report.sourceCounts.items,3);assert.equal(delivery.report.includedCounts.items,2)
 assert.match(contextDeliveryNotice([delivery.report]),/owner-tool-results:partial/)
 const latest={action:'watch',ok:true,summary:'最后单条非常长'.repeat(800)}
 const clipped=deliverRecentJsonRows([...records,latest],1000)
 assert.ok(clipped.text.length<=1000);assert.equal(JSON.parse(clipped.text)[0].action,'watch');assert.equal(JSON.parse(clipped.text)[0].ok,true)
 assert.equal(JSON.parse(clipped.text).length,1);assert.equal(clipped.report.status,'partial')
 assert.equal(deliverRecentJsonRows(records,12000).text,JSON.stringify(records))
 assert.doesNotMatch(JSON.stringify(delivery.report),/较早结果|最近找到/)
})

test('selected owner public material reports clipping without changing the authorized source fields',()=>{
 const marker='合成私人原话不允许进入公开材料'
 const context={publicWords:[{ownText:'真实公开表达'.repeat(900)}],privateInnerExperiences:[{summary:marker}]}
 const p=ownerPublicMaterial(context)
 assert.match(p,/read-only-world:partial/);assert.doesNotMatch(p,new RegExp(marker))
 const json=p.split('\n')[0].slice(p.indexOf('：{')+1)
 assert.ok(json.length<=2400);assert.equal(JSON.parse(json).privateInnerExperiences,undefined)
 assert.equal(ownerPublicMaterial({privateInnerExperiences:[{summary:marker}]}),'')
})

test('original video willingness counts complete delivered historical rows only and never observes a clipped pair',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'v282-owner-recall-coverage-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 let observations=0,offers=0,modelCalls=0,trace=[]
 const historical=[{bvid:BV,route:'association',untrustedSceneNotes:['长历史观察'.repeat(400)]},{bvid:'BV0000000000',route:'recent',untrustedSceneNotes:['短历史观察']}]
 const life=createLifeWillingness({dataDir:dir,getAccountTag:()=> 'a'.repeat(16),enabled:()=>true,
  getContext:()=>({voice:'本人',world:{optionalPastVideoAssociations:historical},validateRecall:()=>true,observeRecall:()=>observations++,offerRecallAssociation:()=>{offers++;return null}}),
  beginTrace:()=>({step:(kind,data)=>trace.push({kind,data}),finish:()=>{}}),
  invokeModel:async p=>{modelCalls++;assert.match(p,/public-video:partial/);return '{"action":"skip","reason":"暂不留言"}'}})
 const result=await life.decide({scene:'comment',trigger:'video-comment-consideration',sourceKey:'historical-coverage',candidates:[{id:'comment_video',kind:'video_comment',label:'原创评论'}]})
 assert.equal(result.action,'skip');assert.equal(modelCalls,1);assert.equal(observations,0);assert.equal(offers,0)
 const coverage=trace.find(s=>s.kind==='context-evidence'&&s.data.kind==='visual-association')
 assert.equal(coverage.data.candidateCount,2);assert.ok(coverage.data.provided<2);assert.equal(coverage.data.observations,0)
 assert.doesNotMatch(JSON.stringify(trace),/长历史观察|短历史观察/)
})
