import test from 'node:test'
import assert from 'node:assert/strict'
import {createNotificationLifecycle} from '../tools/dev13-notification-lifecycle.mjs'
const scope={tag:'0123456789abcdef',generation:1}
const create=()=>createNotificationLifecycle({accountTag:scope.tag,generation:1})
const snapshot={dm:{followUnread:1},social:{replyCount:1,atCount:1}}
test('stale socket cannot publish or disconnect the current connection; snapshots remain until acknowledged',()=>{
  const life=create(),old=life.begin();life.ready(old);life.accept(old,snapshot);life.disconnect(old)
  const next=life.begin();life.ready(next);assert.equal(life.accept(old,snapshot),false);assert.equal(life.disconnect(old),false)
  assert.equal(life.accept(next,snapshot),true);assert.equal(life.source({...scope,generation:2}),null)
  const receipt=life.source(scope);assert.deepEqual(receipt.dm.snapshot,snapshot.dm)
  assert.deepEqual(life.source(scope).dm.snapshot,snapshot.dm);assert.equal(receipt.acknowledge(),true);assert.equal(receipt.acknowledge(),false);assert.equal(life.source(scope).dm.snapshot,null)
  life.close();assert.equal(life.accept(next,snapshot),false);assert.equal(life.source(scope),null)
})
test('expiry and explicit denial are separate from ordinary disconnect and reject stale authentication',()=>{
  const life=create(),old=life.begin();life.ready(old);life.expire();assert.equal(life.source(scope).dm.mode,'blocked')
  assert.equal(life.accept(old,snapshot),false);assert.equal(life.reverify({accountTag:scope.tag,generation:2,verified:true}),false)
  assert.equal(life.reverify({accountTag:scope.tag,generation:1,verified:false}),false)
  assert.equal(life.reverify({accountTag:scope.tag,generation:1,verified:true}),true);assert.equal(life.source(scope).social.mode,'http')
  life.deny();life.expire();assert.equal(life.reverify({accountTag:scope.tag,generation:1,verified:true}),false);assert.equal(life.status().reason,'platform-denied')
})

test('late acknowledgement cannot erase a newer snapshot or connection',()=>{
  const life=create(),first=life.begin();life.ready(first);life.accept(first,snapshot)
  const old=life.source(scope),newer={...snapshot,dm:{followUnread:2}}
  life.accept(first,newer);assert.equal(old.acknowledge(),false)
  const receipt=life.source(scope);assert.deepEqual(receipt.dm.snapshot,newer.dm)
  life.disconnect(first);const second=life.begin();life.ready(second);life.accept(second,snapshot)
  assert.equal(receipt.acknowledge(),false);assert.deepEqual(life.source(scope).dm.snapshot,snapshot.dm)
})

test('verified category hints coalesce without counts, retain across unacknowledged reads and reject stale receipts',()=>{
  const life=create(),first=life.begin()
  assert.equal(life.acceptHint(first,'dm'),false);life.ready(first)
  assert.equal(life.acceptHint(first,'heartbeat'),false)
  assert.equal(life.acceptHint(first,'replies'),true)
  const old=life.source(scope);assert.deepEqual(old.hints,{replies:true});assert.equal(old.dm.snapshot,null)
  assert.equal(life.acceptHint(first,'mentions'),true);assert.equal(old.acknowledge(),false)
  const receipt=life.source(scope);assert.deepEqual(receipt.hints,{replies:true,mentions:true})
  receipt.hints.replies=false;assert.equal(life.source(scope).hints.replies,true)
  assert.equal(receipt.acknowledge(),true);assert.equal(life.source(scope).hints,null)
  life.disconnect(first);const second=life.begin();life.ready(second)
  assert.equal(life.acceptHint(first,'dm'),false);assert.equal(life.acceptHint(second,'dm'),true)
  life.expire();assert.equal(life.source(scope).hints,null);assert.equal(life.acceptHint(second,'dm'),false)
})


test('connection catch-up is an optional retaining receipt and repeated ready or stale leases cannot recreate it',()=>{
 const life=create(),first=life.begin();assert.equal(life.source(scope).catchUp,undefined)
 life.ready(first,{requestCatchUp:true});const receipt=life.source(scope);assert.equal(receipt.catchUp,true)
 life.acceptHint(first,'dm');assert.equal(receipt.acknowledge(),false);assert.equal(life.source(scope).catchUp,true)
 assert.equal(life.source(scope).acknowledge(),true);assert.equal(life.source(scope).catchUp,undefined)
 life.ready(first,{requestCatchUp:true});assert.equal(life.source(scope).catchUp,undefined)
 life.disconnect(first);const second=life.begin();life.ready(second,{requestCatchUp:true});assert.equal(life.source(scope).catchUp,true);assert.equal(receipt.acknowledge(),false)
 life.deny();assert.equal(life.source(scope).catchUp,undefined);assert.equal(life.source(scope).dm.mode,'blocked')
})

test('independent counter lanes merge until the same receipt acknowledges them',()=>{
 const life=create(),lease=life.begin();life.ready(lease)
 try{
  assert.equal(life.accept(lease,{dm:snapshot.dm}),true)
  const stale=life.source(scope);assert.equal(stale.social.snapshot,null)
  assert.equal(life.accept(lease,{social:snapshot.social}),true)
  assert.equal(stale.acknowledge(),false)
  const both=life.source(scope);assert.deepEqual(both.dm.snapshot,snapshot.dm);assert.deepEqual(both.social.snapshot,snapshot.social)
  assert.equal(both.acknowledge(),true)
  life.accept(lease,{dm:snapshot.dm});assert.equal(life.source(scope).social.snapshot,null)
  life.disconnect(lease);assert.equal(life.source(scope).dm.snapshot,null)
 }finally{life.close()}
})

test('generic unread refresh obligations are independent, not acknowledged as message hints, and reject older completion receipts',()=>{
 const life=create(),lease=life.begin();life.ready(lease,{requestCatchUp:true});life.requestRefresh(lease,1)
 const first=life.source(scope);assert.deepEqual(first.refresh,{dm:1,social:1});assert.equal(first.hints,null);assert.equal(first.acknowledge(),true)
 assert.deepEqual(life.source(scope).refresh,{dm:1,social:1});assert.equal(first.completeRefresh('dm'),true)
 life.requestRefresh(lease,2);assert.equal(first.completeRefresh('social'),false)
 const next=life.source(scope);assert.equal(next.completeRefresh('social'),true);assert.deepEqual(life.source(scope).refresh,{dm:2,social:null})
 life.disconnect(lease);const second=life.begin();life.ready(second);life.requestRefresh(second,1);assert.equal(next.completeRefresh('dm'),false)
 life.deny();assert.equal(life.source(scope).refresh,undefined)
})


test('refresh receipts bind repeated revisions to the original connection and project isolated counters',()=>{
 const life=create(),first=life.begin();life.ready(first);life.accept(first,snapshot);life.requestRefresh(first,1)
 const old=life.source(scope);old.dm.snapshot.followUnread=99
 assert.equal(life.source(scope).dm.snapshot.followUnread,1)
 assert.ok(old.refreshKey);assert.equal(life.source(scope).refreshKey,old.refreshKey)
 life.disconnect(first);const second=life.begin();life.ready(second);life.requestRefresh(second,1)
 const next=life.source(scope);assert.notEqual(next.refreshKey,old.refreshKey);assert.deepEqual(next.refresh,old.refresh)
 assert.equal(old.completeRefresh('dm'),false);assert.equal(next.completeRefresh('dm'),true)
 life.close()
})
