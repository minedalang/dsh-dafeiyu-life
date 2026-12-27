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
