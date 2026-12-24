import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,writeFileSync,readFileSync,cpSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {capturePluginBuild} from '../lib/plugin-build-identity.mjs'
const root=fileURLToPath(new URL('..',import.meta.url))
test('startup fingerprint distinguishes same-version receive source and does not invent Git commit or build time',t=>{
 const dir=mkdtempSync(join(tmpdir(),'build-identity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 for(const p of ['package.json','index.js','client.js','lib','tools'])cpSync(join(root,p),join(dir,p),{recursive:true})
 const first=capturePluginBuild(dir,{now:()=>1});assert.match(first.fingerprint,/^[a-f0-9]{64}$/);assert.equal(first.scope,'receive-core-v2');assert.equal(first.observedAt,1)
 const pkg=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));pkg.gitHead='a'.repeat(40);writeFileSync(join(dir,'package.json'),JSON.stringify(pkg));const withMetadata=capturePluginBuild(dir,{now:()=>2});assert.equal(withMetadata.gitHead,'a'.repeat(40));assert.equal(withMetadata.fingerprint,first.fingerprint)
 const path=join(dir,'lib/notification-receive-protection.mjs'),source=readFileSync(path,'utf8').replace(/\r\n/g,'\n');writeFileSync(path,source.replace(/\n/g,'\r\n'));assert.equal(capturePluginBuild(dir).fingerprint,first.fingerprint)
 writeFileSync(path,source+'\n// different same-version source');const changed=capturePluginBuild(dir,{now:()=>3});assert.equal(changed.version,first.version);assert.notEqual(changed.fingerprint,first.fingerprint);assert.equal(first.observedAt,1)
 const queuePath=join(dir,'lib/dm-detail-queue.mjs');writeFileSync(queuePath,readFileSync(queuePath,'utf8')+'\n// changed DM queue');assert.notEqual(capturePluginBuild(dir).fingerprint,changed.fingerprint)
 const policy=join(dir,'lib/social-policy-gate.mjs'),beforePolicy=capturePluginBuild(dir).fingerprint;writeFileSync(policy,readFileSync(policy,'utf8')+'\n// changed permission policy');assert.notEqual(capturePluginBuild(dir).fingerprint,beforePolicy)
 rmSync(path);assert.equal(capturePluginBuild(dir).fingerprint,null)
 assert.equal(capturePluginBuild(join(dir,'missing')).fingerprint,null)
})


test('separate Life fingerprint detects same-version Planner changes without conflating receive code or leaking local state',t=>{
 const dir=mkdtempSync(join(tmpdir(),'life-build-identity-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 for(const p of ['package.json','index.js','client.js','lib'])cpSync(join(root,p),join(dir,p),{recursive:true})
 const first=capturePluginBuild(dir);assert.match(first.lifeFingerprint,/^[a-f0-9]{64}$/);assert.equal(first.lifeScope,'life-core-v1')
 const planner=join(dir,'lib/autonomous-planner.mjs'),source=readFileSync(planner,'utf8').replace(/\r\n/g,'\n')
 writeFileSync(planner,source.replace(/\n/g,'\r\n'));assert.equal(capturePluginBuild(dir).lifeFingerprint,first.lifeFingerprint)
 writeFileSync(join(dir,'autonomous-planner.json'),'private fixture state');assert.equal(capturePluginBuild(dir).lifeFingerprint,first.lifeFingerprint)
 writeFileSync(planner,source+'\n// changed same-version Planner')
 const changed=capturePluginBuild(dir);assert.notEqual(changed.lifeFingerprint,first.lifeFingerprint);assert.equal(changed.fingerprint,first.fingerprint)
 rmSync(planner);assert.equal(capturePluginBuild(dir).lifeFingerprint,null);assert.equal(capturePluginBuild(dir).fingerprint,first.fingerprint)
})
