import test from 'node:test'
import assert from 'node:assert/strict'
import { collectDmInbox, parseDmWhitelist } from '../lib/dm-inbox.mjs'

test('白名单支持换行逗号且会清理非法 UID', () => {
  assert.deepEqual([...parseDmWhitelist('1234\n55,abc; 1234，99')], ['1234','55','99'])
})

test('把真实 dm.mjs 格式转换成私信引擎格式，忽略自己发出的消息', async () => {
  const messages = await collectDmInbox({
    ownUid: 999, now: () => 1_800_000_000_000,
    sessions: [{ uid: 101, unread: 1, lastTs: 1_800_000_000 }],
    readConversation: async () => [
      { key: '1', ts: 1_800_000_000, fromMe: true, text: '我自己发的', kind: 1 },
      { key: '2', ts: 1_800_000_001, fromMe: false, text: '你好', kind: 1 },
      { key: '3', ts: 1_800_000_002, fromMe: false, text: '[非文字消息]', kind: 1 },
      { key: '4', ts: 1_800_000_003, fromMe: false, text: '[分享视频] BV1234567890', kind: 7 },
    ],
  })
  assert.equal(messages.length, 2)
  assert.equal(messages[0].messageId, '101:2')
  assert.equal(messages[0].timestampMs, 1_800_000_001_000)
  assert.equal(messages[1].system, false)
})

test('无未读但近期活跃、以及旧白名单会话仍检查', async () => {
  const looked = []
  await collectDmInbox({
    ownUid: '1', now: () => 1_800_000_000_000, whitelist: ['30'],
    sessions: [
      {uid: 20, unread: 0, lastTs: 1_800_000_000},
      {uid: 30, unread: 0, lastTs: 1_700_000_000},
      {uid: 40, unread: 0, lastTs: 1_700_000_000},
    ],
    readConversation: async (uid) => { looked.push(uid); return [] },
  })
  assert.deepEqual(looked, ['30','20'])
})

test('一个私信接口异常不影响其他会话', async () => {
  const rows = await collectDmInbox({
    ownUid: '1', now: () => 1_800_000_000_000, logger: {warn(){}},
    sessions: [{uid: 2,unread: 1},{uid: 3,unread: 1}],
    readConversation: async uid => {
      if (uid === '2') throw new Error('temporarily down')
      return [{key: 3, ts: 1_800_000_000, fromMe: false, text: 'OK', kind: 1}]
    },
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].senderUid, '3')
})


test('B站分享动态/网页卡片进入普通入站上下文，系统类型不冒充分享', async () => {
  const rows = await collectDmInbox({
    ownUid: 999, now: () => 1_800_000_000_000,
    sessions: [{ uid: 101, unread: 1, lastTs: 1_800_000_000 }],
    readConversation: async () => [
      { key: 'dynamic', ts: 1_800_000_001, fromMe: false, text: '[分享动态] https://t.bilibili.com/1234567890123456', kind: 7 },
      { key: 'card', ts: 1_800_000_002, fromMe: false, text: '[网页卡片] https://t.bilibili.com/1234567890123456', kind: 13 },
      { key: 'legacy', ts: 1_800_000_003, fromMe: false, text: '[非文字消息]', kind: 8 },
    ],
  })
  assert.deepEqual(rows.map(x => x.messageId), ['101:dynamic','101:card'])
  assert.equal(rows.every(x => x.system === false), true)
})

 test('已交流联系人有新未读时优先，但历史关系不扩大权限',async()=>{const looked=[];await collectDmInbox({ownUid:'1',sessions:[{uid:2,unread:1,lastTs:1800000001},{uid:3,unread:1,lastTs:1800000000}],knownContactUids:['3'],maxSessions:1,readConversation:async uid=>{looked.push(uid);return []},logger:{warn(){}}});assert.deepEqual(looked,['3'])})


test('详情窗口不能证明停机历史完整，己方消息不能抵消未读入站缺口',async()=>{
 const observed=[],warnings=[]
 const rows=await collectDmInbox({ownUid:'1',sessions:[{uid:2,unread:2},{uid:3,unread:1}],now:()=>1800000000000,
 readConversation:async uid=>uid==='2'?[{fromMe:true,key:'a',ts:1800000000,text:'outgoing'},{fromMe:false,key:'b',ts:1800000000,text:'incoming'}]:Array.from({length:50},(_,i)=>({fromMe:false,key:String(i+1),ts:1800000000,text:'in'})),
 onRead:(s,coverage)=>observed.push([s.uid,coverage]),logger:{warn:m=>warnings.push(m)}})
 assert.equal(rows.length,51);assert.deepEqual(observed,[[3,{historyCoverage:'window-limit'}]]);assert.match(warnings.join(' '),/未推进游标/)
})

test('正常停机后，即使其他设备清空未读，旧会话变化仍进入原详情队列',async()=>{
 const at=1800000000000,looked=[]
 const rows=await collectDmInbox({ownUid:'1',now:()=>at,sessions:[{uid:2,unread:0,lastTs:at/1000-3*86400},{uid:3,unread:0,lastTs:at/1000-4*86400}],
   isDiscovered:s=>s.uid===2,readConversation:async uid=>{looked.push(uid);return [{fromMe:false,key:'offline-new',ts:at/1000-3*86400,text:'new'}]}})
 assert.deepEqual(looked,['2']);assert.equal(rows[0].messageId,'2:offline-new')
})

test('50条窗口比持久游标更新且无重叠，即使未读为零也留历史缺口',async()=>{
 const at=1800000000000,observed=[],deferred=[]
 const queue={hasPending:()=>true,select:rows=>rows,defer:(uid,reason)=>deferred.push([uid,reason]),complete:()=>assert.fail('不得完成缺口')}
 const rows=await collectDmInbox({ownUid:'1',now:()=>at,sessions:[{uid:2,unread:0,lastTs:at/1000}],coverageBoundary:()=>at/1000-50,
  detailQueue:queue,readConversation:async()=>Array.from({length:50},(_,i)=>({fromMe:false,key:'valid-'+i,ts:at/1000-i,text:'in'})),
  onRead:s=>observed.push(s),logger:{warn(){}}})
 assert.equal(rows.length,50);assert.deepEqual(observed,[]);assert.deepEqual(deferred,[['2',{coverage:'window-gap'}]])
})
test('重复消息身份的详情窗口不得提交游标或进入 Life',async()=>{
 const observed=[],deferred=[]
 const queue={hasPending:()=>true,select:rows=>rows,defer:(uid,reason)=>deferred.push([uid,reason])}
 const rows=await collectDmInbox({ownUid:'1',sessions:[{uid:2,unread:1}],detailQueue:queue,readConversation:async()=>[
  {fromMe:false,key:'same',ts:1800000000,text:'one'},{fromMe:false,key:'same',ts:1800000001,text:'two'}],
  onRead:s=>observed.push(s),logger:{warn(){}}})
 assert.deepEqual(rows,[]);assert.deepEqual(observed,[]);assert.deepEqual(deferred,[['2',{coverage:'invalid-window'}]])
})


test('持久会话边界之前的历史消息不因消息 ID 变化重新进入 Life',async()=>{
 const at=1800000000000,looked=[]
 const rows=await collectDmInbox({ownUid:'1',now:()=>at,sessions:[{uid:2,unread:0,lastTs:at/1000}],
   coverageBoundary:()=>at/1000-50,
   readConversation:async uid=>{looked.push(uid);return [
     {fromMe:false,key:'legacy-key',ts:at/1000-90,text:'旧话题'},
     {fromMe:false,key:'new-seq-key',ts:at/1000-1,text:'真正的新消息'},
   ]}})
 assert.deepEqual(looked,['2'])
 assert.equal(rows.length,1)
 assert.equal(rows[0].text,'真正的新消息')
})

test('没有可信会话边界时首轮详情只建立基线，不把历史窗口当新私信',async()=>{
 const at=1800000000000,observed=[]
 const rows=await collectDmInbox({ownUid:'1',now:()=>at,sessions:[{uid:2,unread:0,lastTs:at/1000}],
   coverageBoundary:()=>0,
   readConversation:async()=>[{fromMe:false,key:'old-window',ts:at/1000-10,text:'可能是旧历史'}],
   onRead:s=>observed.push(s.uid)})
 assert.deepEqual(rows,[])
 assert.deepEqual(observed,[2])
})

test('定向读取失败只向上层报告，分散会话失败仅汇总数量，保留未完成游标',async()=>{
  const warnings=[],read=[],sessions=[123456,234567,345678].map(uid=>({uid,unread:1,lastTs:1800000000}))
  const input={ownUid:'1',sessions,logger:{warn:x=>warnings.push(x)},onRead:s=>read.push(s.uid),
    readConversation:async uid=>{if(uid!=='345678')throw Error('private-proxy');return [{fromMe:false,ts:1800000000,text:'ok',key:'1'}]}}
  await assert.rejects(collectDmInbox({...input,failClosed:true}),/私信读取暂停/)
  assert.deepEqual(warnings,[])
  assert.deepEqual(read,[])
  await collectDmInbox(input)
  assert.deepEqual(read,[345678])
  assert.equal(warnings.length,1)
  assert.match(warnings[0],/2 个私信会话/)
  assert.doesNotMatch(warnings[0],/123456|234567|private-proxy/)
})
