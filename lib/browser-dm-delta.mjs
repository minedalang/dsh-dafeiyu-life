// Normalize only the observed official new_sessions response. This is a
// discovery hint, not a complete inbox, received message, permission or receipt.
// Never pass message content, browser credentials, or the page's signed cursor.
const uid=value=>typeof value==='number'&&!Number.isSafeInteger(value)?'':(/^[1-9]\d{0,18}$/.test(String(value??''))?String(value):'')
export function normalizeBrowserDmDelta(body,ownUid){
  const own=uid(ownUid),list=body?.data?.session_list
  if(!own||body?.code!==0||!Array.isArray(list))return null
  const rows=new Map()
  for(const item of list){
    if(item?.session_type!==1)continue
    const target=uid(item.talker_id),msg=item.last_msg,unread=item.unread_count,lastTs=msg?.timestamp
    // Changes to read state or outgoing messages are not inbound discoveries.
    // A group or another recipient must not become a DM target. Unknown or
    // incomplete rows stay covered by the original full reconciliation.
    if(!target||target===own||uid(msg?.sender_uid)!==target||uid(msg?.receiver_id)!==own||
       !Number.isSafeInteger(unread)||unread<0||!Number.isSafeInteger(lastTs)||lastTs<=0)continue
    const previous=rows.get(target)
    if(!previous||lastTs>=previous.lastTs)rows.set(target,{uid:target,unread,lastTs})
  }
  return [...rows.values()]
}
