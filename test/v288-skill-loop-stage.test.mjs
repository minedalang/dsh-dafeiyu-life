import test from 'node:test'
import assert from 'node:assert/strict'
import {learningStage} from '../lib/life-study.mjs'

test('skill learning stage is a read-only projection of verified ledger evidence',()=>{
  assert.deepEqual(learningStage({status:'active',decision:{choice:'pending'},sources:[]}),{
    code:'decide',label:'等待自主决定',next:'接受、调整、延期或放下'})
  assert.deepEqual(learningStage({status:'active',sources:[{title:'公开摘要'}]}),{
    code:'research',label:'资料已收集',next:'做一次可检查的尝试'})
  assert.deepEqual(learningStage({status:'active',progress:{attempts:1,checks:0},step:{note:'试了一次',next:'换一个条件',review:'发现边界'},sources:[]}),{
    code:'reviewed',label:'已尝试并复盘',next:'换一个条件'})
  assert.deepEqual(learningStage({status:'active',progress:{attempts:1,checks:0},step:{note:'试了一次',next:'再试一次'},sources:[]}),{
    code:'practiced',label:'已有尝试',next:'再试一次',attempts:1,checks:0})
})

test('paused, shelved, recall and unreadable records keep distinct user-visible stages',()=>{
  assert.equal(learningStage({status:'paused'}).code,'paused')
  assert.equal(learningStage({status:'shelved',revisit:true}).code,'shelved')
  assert.equal(learningStage({status:'active',quiz:{question:'?'}}).code,'recall')
  assert.equal(learningStage({unreadable:true}).code,'unreadable')
})

test('真实活动投影区分检索失败、私人看图和练习，不投影原图描述',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const src=readFileSync(new URL('../index.js',import.meta.url),'utf8')
 const entries=[]
 const record=runInNewContext('({'+src.slice(src.indexOf('    onStudyActivity:'),src.indexOf('    canInspectOwner:'))+'})',
   {longTermMemory:{recordAutonomousActivity:e=>entries.push(e)}}).onStudyActivity
 const apply=entry=>record({scope:'fixture',proposal:{},entry,result:{ok:true,revision:1,number:1}})
 for(const status of ['private','unavailable','empty','deferred','busy','duplicate','declined'])apply({event:'research',lookup:{provider:'web',status}})
 assert.equal(entries.length,0)
 apply({event:'prepare',pictureNote:{features:'不应泄露'}})
 apply({event:'research',lookup:{status:'received',provider:'web'}})
 apply({event:'learn'})
 assert.equal(entries.length,3)
 assert.match(entries[0].text,/本机参考图/);assert.doesNotMatch(entries[0].text,/不应泄露/)
 assert.match(entries[1].text,/查阅资料/);assert.match(entries[2].text,/完成练习/)
})
