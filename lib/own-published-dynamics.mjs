/** Authoritative local receipts for this plugin's own published dynamics. */
import {existsSync,lstatSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {validDynamicId} from './bili-content-ref.mjs'
function publishedRows(dataDir,accountTag){
 const path=join(dataDir,'daily-dynamic','drafts.json')
 try{
  if(!existsSync(path))return []
  const st=lstatSync(path)
  if(!st.isFile()||st.isSymbolicLink()||st.size>400000)return []
  const data=JSON.parse(readFileSync(path,'utf8'))
  if(!Array.isArray(data?.drafts))return []
  // A read-after-write confirmation strengthens rather than retires the
  // original publish receipt. Production always supplies the verified scope.
  // Unscoped diagnostic callers retain legacy compatibility, never authority.
  if(accountTag!==undefined&&!/^[a-f0-9]{16}$/.test(String(accountTag)))return []
  return data.drafts.filter(d=>['published','confirmed'].includes(d?.status)&&validDynamicId(d.dynamicId)&&
    (accountTag===undefined||d.accountTag===accountTag))
 }catch{return []}
}
export function ownPublishedDynamics(dataDir,accountTag){
 return [...new Set(publishedRows(dataDir,accountTag).map(d=>String(d.dynamicId)))].slice(-60).reverse()
}

/** Only use after the B站 dynamic identity/author was independently verified.
 * The original text is public already; never pull old private data or archives.
 */
export function ownPublishedDynamicText(dataDir,dynamicId,accountTag){
 if(!validDynamicId(dynamicId))return ''
 const row=publishedRows(dataDir,accountTag).findLast(d=>String(d.dynamicId)===dynamicId)
 return typeof row?.text==='string'?row.text.trim().slice(0,650):''
}

// Owner-only recent activity uses independently confirmed posts, not drafts or
// merely accepted writes. The caller applies the existing recent-window policy.
export function ownConfirmedDynamicReceipts(dataDir,accountTag){
 if(!/^[a-f0-9]{16}$/.test(String(accountTag||'')))return []
 return publishedRows(dataDir,accountTag).filter(d=>d.status==='confirmed').map(d=>({dynamicId:String(d.dynamicId),time:d.attemptedAt||d.createdAt,text:d.text}))
}
