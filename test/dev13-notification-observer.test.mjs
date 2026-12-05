import test from 'node:test'
import assert from 'node:assert/strict'
import { observeNotificationHar } from '../tools/dev13-notification-observer.mjs'
const start='2026-12-05T08:00:00.000Z', stamp=Date.parse(start)/1000
const entry=(url,extras={})=>({startedDateTime:start,request:{url,headers:[{name:'Cookie',value:'SECRET_COOKIE'}]},response:{status:200,content:{text:'SECRET_BODY'}},...extras})
test('offline observer reports only allowed labels and frame metadata, never private material',()=>{
  const har={log:{entries:[entry('https://api.vc.bilibili.com/x/im/web/msgfeed/unread?token=SECRET_QUERY'),entry('wss://broadcast.chat.bilibili.com:7826/sub?secret=SECRET_QUERY',{response:{status:101},_webSocketMessages:[{type:'send',opcode:2,time:stamp+1,data:'SECRET_FRAME'},{type:'receive',opcode:2,time:stamp+2,data:'SECRET_MESSAGE'}]}),entry('https://api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions?uid=SECRET_UID'),entry('https://example.test/SECRET_PATH')]}}
  const result=observeNotificationHar(har,[{kind:'dm',second:1.5}]);assert.equal(result.readOnly,true);assert.equal(result.wsConnections,1);assert.equal(result.frameCount,2);assert.equal(result.knownHttpCounts['msgfeed/unread'],1);assert.equal(result.knownHttpCounts.ack_sessions,1);assert.equal(result.elapsedSeconds,2)
  assert.equal(result.events.find(e=>e.kind==='manual-marker').category,'dm');assert.equal(result.events.at(-1).direction,'receive');assert.doesNotMatch(JSON.stringify(result),/SECRET|example\.test/)
})
test('does not fabricate frames or event meaning when browser omitted frame timestamps',()=>{
  const result=observeNotificationHar({log:{entries:[entry('wss://broadcast.chat.bilibili.com/sub',{_webSocketMessages:[{type:'receive',opcode:2,data:'SECRET'}]})]}})
  assert.equal(result.frameCount,1);assert.equal(result.missingFrameTime,1);assert.equal(result.events.filter(e=>e.kind==='websocket-frame').length,0)
  assert.throws(()=>observeNotificationHar({log:{entries:[]}}),/timestamps/)
  assert.throws(()=>observeNotificationHar({log:{entries:[entry('https://example.test')]}},[{kind:'SECRET',second:0}]),/marker/)
})
