import test from 'node:test'
import assert from 'node:assert/strict'
import {resolveLifeWillingnessScope,isLocalLifeWillingnessScope} from '../lib/life-willingness-scope.mjs'

const account='a'.repeat(16),local='b'.repeat(16)

test('a ready platform uses only its trusted account scope',()=>{
  const input={platformReady:true,trustedAccountTag:account,localSessionScope:local}
  assert.equal(resolveLifeWillingnessScope(input),account)
  assert.equal(isLocalLifeWillingnessScope(account,input),false)
  assert.equal(isLocalLifeWillingnessScope(local,input),false)
})

test('a disabled platform selects the isolated local Session scope even when a stale account binding remains',()=>{
  const input={platformReady:false,trustedAccountTag:account,localSessionScope:local}
  assert.equal(resolveLifeWillingnessScope(input),local)
  assert.equal(isLocalLifeWillingnessScope(local,input),true)
  assert.equal(isLocalLifeWillingnessScope(account,input),false)
})

test('a first-time local installation can use its local scope without an account tag',()=>{
  const input={platformReady:false,trustedAccountTag:'',localSessionScope:local}
  assert.equal(resolveLifeWillingnessScope(input),local)
  assert.equal(isLocalLifeWillingnessScope(local,input),true)
})

test('an invalid account tag never becomes a platform scope',()=>{
  const input={platformReady:true,trustedAccountTag:'not-an-account',localSessionScope:local}
  assert.equal(resolveLifeWillingnessScope(input),local)
  assert.equal(isLocalLifeWillingnessScope(local,input),true)
})
