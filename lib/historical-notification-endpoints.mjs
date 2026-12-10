// Static endpoint allowlist for validating historical HTTP telemetry. No browser runtime.
const endpoints = new Map([
  ['api.vc.bilibili.com/session_svr/v1/session_svr/ack_sessions','ack_sessions'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/get_sessions','get_sessions'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/new_sessions','new_sessions'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/fetch_session_msgs','fetch_session_msgs'],
  ['api.vc.bilibili.com/session_svr/v1/session_svr/single_unread','single_unread'],
  ['api.vc.bilibili.com/web_im/v1/web_im/ack_sessions','ack_sessions'],
  ['api.vc.bilibili.com/web_im/v1/web_im/get_sessions','get_sessions'],
  ['api.vc.bilibili.com/web_im/v1/web_im/fetch_session_msgs','fetch_session_msgs'],
  ['api.vc.bilibili.com/web_im/v1/web_im/single_unread','single_unread'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/unread','msgfeed/unread'],
  ['api.bilibili.com/x/msgfeed/reply','msgfeed/reply'],
  ['api.bilibili.com/x/msgfeed/at','msgfeed/at'],
  ['api.bilibili.com/x/msgfeed/like','msgfeed/like'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/reply','msgfeed/reply'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/at','msgfeed/at'],
  ['api.vc.bilibili.com/x/im/web/msgfeed/like','msgfeed/like'],
  ['api.vc.bilibili.com/web_im/v1/web_im/send_msg','send_msg'],
])
const kinds=Object.freeze({
  single_unread:'dm-unread','msgfeed/unread':'social-unread',get_sessions:'dm-list',new_sessions:'dm-delta',
  fetch_session_msgs:'dm-messages',ack_sessions:'browser-ack-sessions',
  'msgfeed/reply':'mcp:bili_received_replies','msgfeed/at':'mcp:bili_received_at_and_likes','msgfeed/like':'mcp:bili_received_at_and_likes',
})
export function historicalNotificationReadKind(raw){
  try{const url=new URL(raw);if(url.protocol!=='https:'||url.port||url.username||url.password)return null
    // Reuse the observer's established exact endpoint identities. The actual
    // historical DM endpoint is also the one used by lib/dm.mjs.
    if(url.origin==='https://api.vc.bilibili.com'&&url.pathname==='/svr_sync/v1/svr_sync/fetch_session_msgs')return 'dm-messages'
    const label=endpoints.get(url.hostname+url.pathname);return Object.hasOwn(kinds,label)?kinds[label]:null
  }catch{return null}
}
