import test from 'node:test'
import assert from 'node:assert/strict'
import {
  AUTONOMY_AUTHORITIES,IMMUTABLE_LIFE_DOMAINS,LIFE_AUTONOMY_CONTRACT_VERSION,
  canApplyEmotionUpdate,memoryDomainFor,normalizeLifeAutonomyIntent,normalizeMemoryProvenance
} from '../lib/life-autonomy-contract.mjs'
import {createEmotionalState} from '../lib/emotional-state.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

test('open learning intent accepts an unknown topic and method while keeping Life as authority',()=>{
  const result=normalizeLifeAutonomyIntent({choice:'act',topic:'研究潮汐里的微小周期',purpose:'弄清自己好奇的现象',method:'先查资料再做一个小实验',pace:'分几次慢慢来',continuation:'new'})
  assert.equal(result.ok,true)
  assert.equal(result.authority,AUTONOMY_AUTHORITIES.life)
  assert.equal(result.topic,'研究潮汐里的微小周期')
})

test('intent cannot mutate emotion, permissions or identity',()=>{
  for(const field of IMMUTABLE_LIFE_DOMAINS){
    const result=normalizeLifeAutonomyIntent({choice:'act',[field]:'改成我想要的值'})
    assert.equal(result.ok,false,field)
    assert.equal(result.reason,'intent-crosses-authority-boundary',field)
  }
})

test('emotion updates require the state controller authority',()=>{
  assert.equal(canApplyEmotionUpdate({source:'life-reflection'}),true)
  assert.equal(canApplyEmotionUpdate({source:'life-reflection',authority:AUTONOMY_AUTHORITIES.life}),false)
  assert.equal(canApplyEmotionUpdate({source:'user-setting'}),false)
})

test('emotional state rejects a direct model or user authority without touching storage',t=>{
  const dir=mkdtempSync(join(tmpdir(),'stage1-emotion-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const state=createEmotionalState({dataDir:dir})
  assert.deepEqual(state.update({mood:'joyful',source:'main-session',authority:AUTONOMY_AUTHORITIES.life}),{ok:false,skipped:'emotion-authority-denied'})
  assert.equal(state.snapshot().history.length,0)
  assert.equal(state.update({mood:'joyful',source:'main-session'}).ok,true)
})

test('memory provenance is bounded and points to the canonical store',()=>{
  const row=normalizeMemoryProvenance({domain:'skill',source:'study-attempt',authority:AUTONOMY_AUTHORITIES.memory,visibility:'account',eventRef:'study:42',at:1700000000000})
  assert.equal(row.version,LIFE_AUTONOMY_CONTRACT_VERSION)
  assert.equal(row.authority,'canonical-memory-store')
  assert.equal(normalizeMemoryProvenance({...row,visibility:'all-data'}),null)
  assert.equal(normalizeMemoryProvenance({...row,authority:'skill-agent'}),null)
})

test('existing canonical rows map to shared domains without a second ledger',()=>{
  assert.equal(memoryDomainFor({kind:'experience',memoryKind:'skill'}),'skill')
  assert.equal(memoryDomainFor({kind:'private-social',visibility:'friend-private'}),'relationship')
  assert.equal(memoryDomainFor({kind:'action'}),'action')
  assert.equal(memoryDomainFor({kind:'watch'}),'experience')
  assert.equal(memoryDomainFor({kind:'unknown'}),'unknown')
})
