/** Development foundation for no-platform-write testing. No production switch
 * is exported. A blocked/draft receipt is deliberately NOT a platform receipt.
 * Test processing state is limited to the original social processors' local
 * bookkeeping, not a fork of Life memory, emotions or the account system.
 */
import {createHash} from 'node:crypto'
import {lstatSync,mkdirSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createDmPollCursor} from './dm-poll-cursor.mjs'
import {createDmDetailQueue} from './dm-detail-queue.mjs'

// Only a host-created journal can attach this capability; a model or message
// cannot enable it by emitting an ordinary JSON field.
const requestScope=Symbol('outbound-test-social-scope')
const validScopes=new WeakSet()
export function outboundTestScope(input){
  const scope=input?.[requestScope]
  return scope&&validScopes.has(scope)&&scope.actor===String(input.uid||'')&&scope.kind===input.kind?scope:null
}
export const OUTBOUND_TEST_MARKER='.bili-duty-outbound-test'
// Marker presence, including a malformed/link entry, means block. An I/O
// failure must not silently turn a test write into a real one.
export function outboundTestBlocked(home){
  try{lstatSync(join(home,OUTBOUND_TEST_MARKER));return true}
  catch(error){return error?.code!=='ENOENT'}
}
export const outboundTestDenial=()=>({ok:false,success:false,blocked:true,notAttempted:true,
  platformAttempted:false,reason:'outbound-test-blocked'})
const sha=value=>createHash('sha256').update(value).digest('hex')
function ensureDirectory(path){
  try{mkdirSync(path,{mode:0o700})}catch(error){if(error?.code!=='EEXIST')throw error}
  const st=lstatSync(path)
  if(!st.isDirectory()||st.isSymbolicLink())throw Error('unsafe outbound test directory')
}

// In-memory private preview only. The existing processors persist their own
// test-only dedupe state below this account directory. No draft bodies are
// written to a normal log, verified-fact ledger or long-term memory.
export function createOutboundTestJournal({dataDir,accountUid,now=Date.now,getPriority}={}){
  const uid=String(accountUid||'')
  if(typeof dataDir!=='string'||!dataDir||!/^\d{1,19}$/.test(uid)||uid==='0')throw Error('outbound test requires a verified account')
  const base=resolve(dataDir),root=join(base,'outbound-test-social')
  ensureDirectory(base);ensureDirectory(root)
  const stateDir=join(root,sha('outbound-test-account\0'+uid));ensureDirectory(stateDir)
  // Reuse the production cursor and FIFO implementation, never its files.
  const dmReadState=Object.freeze({stateDir,cursor:createDmPollCursor({dataDir:stateDir,now,getPriority}),detailQueue:createDmDetailQueue({dataDir:stateDir,now})})
  const records=[]
  const session=Object.freeze({})
  const current=value=>String(value||'')===uid
  const conversation=(channel,actorUid,threadKey)=>sha(JSON.stringify([uid,channel,String(actorUid||''),String(threadKey||'')]))
  function modelRequest(account,channel,request){
    if(!current(account)||!['dm','comment','at'].includes(channel)||!request?.uid||!request.threadKey)throw Error('invalid outbound test model scope')
    const kind=channel==='dm'?'dm':'comment',actor=String(request.uid),key=conversation(channel,actor,request.threadKey)
    const context=records.filter(row=>row.conversation===key).slice(-8).map(({incoming,action,messages,at})=>Object.freeze({incoming:Object.freeze([...incoming]),action,messages:Object.freeze([...messages]),at,delivered:false}))
    const scope=Object.freeze({session,kind,actor,conversation:key,context:Object.freeze(context)})
    validScopes.add(scope)
    return {...request,kind,[requestScope]:scope}
  }
  function record({account,channel,sourceIds,action,messages=[],actorUid,threadKey,incoming=[]}){
    if(!current(account)||!['dm','comment','at'].includes(channel)||!['reply','skip','close','defer'].includes(action)||
      !Array.isArray(sourceIds)||!sourceIds.length||sourceIds.some(id=>typeof id!=='string'||!id||id.length>300)||
      !Array.isArray(messages)||messages.some(text=>typeof text!=='string'))throw Error('invalid outbound test decision scope')
    const id=sha(JSON.stringify([uid,channel,[...new Set(sourceIds)].sort()]))
    if(!records.some(row=>row.id===id)){
      records.push({id,at:now(),channel,action,conversation:actorUid&&threadKey?conversation(channel,actorUid,threadKey):'',incoming:Array.isArray(incoming)?incoming.map(text=>String(text).slice(0,500)).slice(-12):[],messages:action==='reply'?messages.slice(0,3).map(text=>text.slice(0,450)):[],
        status:action==='reply'?'simulated-draft':'simulated-decision',platformAttempted:false,productionHandled:false})
      if(records.length>100)records.shift()
    }
    return {...outboundTestDenial(),simulated:true,decisionId:id}
  }
  return Object.freeze({stateDir,dmReadState,current,record,modelRequest,snapshot:()=>structuredClone(records.map(({conversation,...row})=>row))})
}
