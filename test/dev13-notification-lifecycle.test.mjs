import test from 'node:test'
import assert from 'node:assert/strict'
import {createNotificationLifecycle} from '../tools/dev13-notification-lifecycle.mjs'
const scope={tag:'0123456789abcdef',generation:1}
const create=()=>createNotificationLifecycle({accountTag:scope.tag,generation:1})
const snapshot={dm:{followUnread:1},social:{replyCount:1,atCount:1}}
test('stale socket cannot publish or disconnect the current connection; snapshots consume once',()=>{
  const life=create(),old=life.begin();life.ready(old);life.accept(old,snapshot);life.disconnect(old)
  const next=life.begin();life.ready(next);assert.equal(life.accept(old,snapshot),false);assert.equal(life.disconnect(old),false)
  assert.equal(life.accept(next,snapshot),true);assert.equal(life.source({...scope,generation:2}),null)
  assert.deepEqual(life.source(scope).dm.snapshot,snapshot.dm);assert.equal(life.source(scope).dm.snapshot,null)
  life.close();assert.equal(life.accept(next,snapshot),false);assert.equal(life.source(scope),null)
})
test('expiry and explicit denial are separate from ordinary disconnect and reject stale authentication',()=>{
  const life=create(),old=life.begin();life.ready(old);life.expire();assert.equal(life.source(scope).dm.mode,'blocked')
  assert.equal(life.accept(old,snapshot),false);assert.equal(life.reverify({accountTag:scope.tag,generation:2,verified:true}),false)
  assert.equal(life.reverify({accountTag:scope.tag,generation:1,verified:false}),false)
  assert.equal(life.reverify({accountTag:scope.tag,generation:1,verified:true}),true);assert.equal(life.source(scope).social.mode,'http')
  life.deny();life.expire();assert.equal(life.reverify({accountTag:scope.tag,generation:1,verified:true}),false);assert.equal(life.status().reason,'platform-denied')
})
