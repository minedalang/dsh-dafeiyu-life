import {createHash} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'

// Fixed source inventory, identical for a checkout and its installed package.
// Normalize line endings only. Do not hash credentials, state or dependencies.
const receiveCore=Object.freeze([
  'package.json','index.js','client.js','lib/plugin-build-identity.mjs',
  'lib/browser-read-admission.mjs','lib/browser-dm-delta.mjs','lib/browser-login-management.mjs',
  'lib/browser-notification-handoff.mjs','lib/notification-receive-lifecycle.mjs','lib/native-notification-probe.mjs','lib/native-notification-receive.mjs',
  'lib/bili-read-budget.mjs','lib/bili-http-diagnostics.mjs','lib/dm.mjs','lib/dm-autoreply.mjs',
  'lib/social-policy-gate.mjs','lib/dm-contact-recheck.mjs','lib/interaction-scheduler.mjs','lib/dm-inbox.mjs','lib/dm-detail-queue.mjs','lib/dm-poll-cursor.mjs','lib/management-console.html','lib/management-console.js',
  'tools/dev13-managed-browser-receive.mjs','tools/dev13-notification-observer.mjs',
])
export function capturePluginBuild(root,{now=Date.now}={}){
  const observedAt=now();let version=null,gitHead=null,fingerprint=null
  try{
    const manifest=JSON.parse(readFileSync(join(root,'package.json'),'utf8'))
    if(typeof manifest.version==='string')version=manifest.version
    // npm may inject gitHead. It is package metadata, not proof of a Git tree.
    if(typeof manifest.gitHead==='string'&&/^[a-f0-9]{40}$/i.test(manifest.gitHead))gitHead=manifest.gitHead.toLowerCase()
    const hash=createHash('sha256')
    for(const file of receiveCore){
      let text=readFileSync(join(root,file),'utf8').replace(/\r\n/g,'\n')
      // Package manager metadata can be added on installation. Only the
      // declared version is common across the source tree and npm manifest.
      if(file==='package.json')text=String(version||'')
      hash.update(file+'\0'+Buffer.byteLength(text)+'\0').update(text)
    }
    fingerprint=hash.digest('hex')
  }catch{/* unknown is preferable to a partial or guessed identity */}
  return Object.freeze({version,gitHead,fingerprint,observedAt,scope:'receive-core-v2'})
}
