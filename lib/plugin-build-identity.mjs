import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

// Fixed source inventory, identical for a checkout and its installed package.
// Normalize line endings only. Do not hash credentials, state or dependencies.
const receiveCore=Object.freeze([
  'package.json','index.js','client.js','lib/plugin-build-identity.mjs',
  'lib/historical-notification-endpoints.mjs','lib/dm-delta.mjs','lib/notification-receive-protection.mjs',
  'lib/notification-receive-lifecycle.mjs','lib/native-notification-probe.mjs','lib/native-notification-receive.mjs',
  'lib/bili-read-budget.mjs','lib/bili-http-diagnostics.mjs','lib/dm.mjs','lib/dm-autoreply.mjs',
  'lib/social-policy-gate.mjs','lib/dm-contact-recheck.mjs','lib/interaction-scheduler.mjs','lib/dm-inbox.mjs','lib/dm-detail-queue.mjs','lib/dm-poll-cursor.mjs','lib/management-console.html','lib/management-console.js',
])
// Separate startup sample for the Life decision path. Do not change the
// receive-core-v2 inventory/meaning or use either digest for authorization.
const lifeCore=Object.freeze([
  'package.json','index.js','lib/autonomous-planner.mjs','lib/life-decision-trace.mjs',
  'lib/instant-thought-recovery.mjs','lib/life-continuation.mjs','lib/life-agent-read-runtime.mjs',
  'lib/context-delivery.mjs','lib/life-resource-scheduler.mjs',
])
const digestSources=(root,files,version)=>{
  const hash=createHash('sha256')
  for(const file of files){
    let text=readFileSync(join(root,file),'utf8').replace(/\r\n/g,'\n')
    // Package metadata can be injected by npm; only the declared version is common.
    if(file==='package.json')text=String(version||'')
    hash.update(file+'\0'+Buffer.byteLength(text)+'\0').update(text)
  }
  return hash.digest('hex')
}
export function capturePluginBuild(root,{now=Date.now}={}){
  const observedAt=now();let version=null,gitHead=null,fingerprint=null
  try{
    const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
    if(typeof manifest.version==='string')version=manifest.version
    // npm may inject gitHead. It is package metadata, not proof of a Git tree.
    if(typeof manifest.gitHead==='string'&&/^[a-f0-9]{40}$/i.test(manifest.gitHead))gitHead=manifest.gitHead.toLowerCase()
    fingerprint=digestSources(root,receiveCore,version)
  }catch{/* unknown is preferable to a partial or guessed identity */}
  let lifeFingerprint=null
  try{if(version!==null)lifeFingerprint=digestSources(root,lifeCore,version)}catch{/* no partial Life fingerprint */}
  return Object.freeze({version,gitHead,fingerprint,observedAt,scope:'receive-core-v2',lifeFingerprint,lifeScope:'life-core-v1'})
}
