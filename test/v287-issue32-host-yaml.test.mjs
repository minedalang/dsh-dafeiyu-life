import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {createRequire} from 'node:module'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {hostSourceFingerprint,createHostModelVerification,createHostSourceIdentity} from '../lib/host-model-verification.mjs'

const YAML=createRequire(import.meta.url)('yaml')
const route={provider:'fixture',model:'text',reasoningEffort:'high'}
const stable=value=>JSON.stringify(value,(_key,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b,'en'))):v)
const digest=value=>createHash('sha256').update(stable(value)).digest('hex')
const fixture=t=>{
 const home=mkdtempSync(join(tmpdir(),'dsh-issue32-yaml-'))
 t.after(()=>rmSync(home,{recursive:true,force:true}))
 const desktop=join(home,'profiles','desktop'),web=join(home,'profiles','web'),stateDir=join(home,'state')
 for(const dir of [desktop,web,stateDir])mkdirSync(dir,{recursive:true})
 const files=[home,desktop,web].map(dir=>join(dir,'cordis.patch.yml'))
 const host={}
 const fingerprint=r=>hostSourceFingerprint(home,r)
 const verification=createHostModelVerification({stateDir,getHost:()=>host,fingerprint})
 const identity=createHostSourceIdentity({getHost:()=>host,fingerprint})
 const warnings=[]
 const listener=w=>warnings.push(w)
 process.on('warning',listener);t.after(()=>process.off('warning',listener))
 return {files,stateDir,fingerprint,verification,identity,warnings}
}
const afterWarnings=()=>new Promise(resolve=>setImmediate(resolve))

test('Issue 32: Cordis scalar !!js support preserves legacy v1 source digest, persisted proof and vision identity',async t=>{
 const x=fixture(t)
 const expression='globalThis.__dafeiyuIssue32FixtureExecuted = true'
 assert.equal(globalThis.__dafeiyuIssue32FixtureExecuted,undefined)
 t.after(()=>delete globalThis.__dafeiyuIssue32FixtureExecuted)
 const global=`- id: dsh-dafeiyu-life
  config: {unrelated: !!js false}
- id: llm-pi-ai
  config:
    callback: !!js "${expression}"
    providers:
      fixture:
        plain: !!js 123
        bool: !!js true
        nil: !!js null
        block: !!js |
          () => "hello"
      other: {ignored: !!js 5}
`
 const desktop='- id: fixture\n  config: {callback: !!js "false"}\n'
 const web='- id: unrelated\n  config: {callback: !!js "ignored"}\n'
 const raw=[global,desktop,web]
 raw.forEach((value,i)=>writeFileSync(x.files[i],value))
 // Reproduce the previous parser's unresolved-tag behavior without globally
 // emitting its warnings. The value was an opaque string, not evaluated code.
 const oldDocs=raw.map(value=>YAML.parseDocument(value,{strict:true,uniqueKeys:true}))
 assert.ok(oldDocs.every(doc=>doc.errors.length===0&&doc.warnings.some(w=>w.code==='TAG_RESOLVE_FAILED')))
 const provider={plain:'123',bool:'true',nil:'null',block:'() => "hello"\n'}
 assert.deepEqual(oldDocs[0].toJS()[1].config.providers.fixture,provider)
 const oldFingerprint=digest(['host-source-v1',route,[
  [{id:'llm-pi-ai',config:{callback:expression,provider}}],
  [{id:'fixture',config:{callback:'false'}}],
  []
 ]])
 // Seed an actual old-format source proof, rather than creating a new one
 // from the parser under test, and verify the original on-disk bytes survive.
 const proofFile=join(x.stateDir,'host-model-verified-v1.json')
 const receipt=JSON.stringify({version:1,verified:[{...route,checkedAt:'2026-01-01T00:00:00Z',fingerprint:oldFingerprint}]})
 writeFileSync(proofFile,receipt)
 assert.equal(x.fingerprint(route),oldFingerprint)
 assert.equal(x.identity(route),'source:'+oldFingerprint)
 assert.equal(x.verification.has(route),true)
 assert.equal(x.verification.has({...route,reasoningEffort:'low'}),false)
 assert.equal(globalThis.__dafeiyuIssue32FixtureExecuted,undefined)
 assert.equal(readFileSync(proofFile,'utf8'),receipt)
 assert.deepEqual(x.files.map(file=>readFileSync(file,'utf8')),raw)
 await afterWarnings()
 assert.deepEqual(x.warnings,[])
 // Plugin-only and other-provider changes do not invalidate the receipt.
 writeFileSync(x.files[0],global.replace('!!js false','!!js true').replace('!!js 5','!!js 6'))
 assert.equal(x.verification.has(route),true)
 // Selected source bytes are still checked immediately on every admission.
 writeFileSync(x.files[0],global.replace('!!js 123','!!js 456'))
 assert.equal(x.verification.has(route),false)
 assert.notEqual(x.identity(route),'source:'+oldFingerprint)
 await afterWarnings()
 assert.deepEqual(x.warnings,[])
})

test('Issue 32: other unresolved YAML tags still warn; strict parse and malformed-source rejection remain',async t=>{
 const x=fixture(t)
 const good='- id: fixture\n  config: {callback: !!js hello}\n'
 writeFileSync(x.files[0],good)
 await x.verification.verify(route,async()=>{})
 assert.equal(x.verification.has(route),true)
 writeFileSync(x.files[0],good+'- id: irrelevant\n  config: {value: !unrelated hello}\n')
 assert.equal(x.verification.has(route),true,'unrelated config remains excluded from the source digest')
 await afterWarnings()
 assert.equal(x.warnings.length,1)
 assert.equal(x.warnings[0].code,'TAG_RESOLVE_FAILED')
 assert.match(x.warnings[0].message,/!unrelated/)
 for(const bad of ['- id: fixture\n  config: [unterminated','- id: fixture\n  id: fixture\n','not-a-sequence']){
  writeFileSync(x.files[0],bad)
  assert.throws(()=>x.fingerprint(route))
  assert.equal(x.verification.has(route),false)
 }
 rmSync(x.files[0])
 mkdirSync(x.files[0])
 assert.throws(()=>x.fingerprint(route),/不可核验/)
 assert.equal(x.verification.has(route),false)
 rmSync(x.files[0],{recursive:true})
 writeFileSync(x.files[0],good)
 assert.equal(x.verification.has(route),true)
})
