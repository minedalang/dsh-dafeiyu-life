import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,readFileSync,writeFileSync,copyFileSync,rmSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync,spawnSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

test('runtime packaging rejects a bad source, falls back to pinned bytes, and keeps old bundles on failure',t=>{
 const root=mkdtempSync(join(tmpdir(),'runtime-package-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const folder=join(root,'asset'),bundle=join(root,'vendor','embedding-runtime'),old=join(bundle,'linux-x64'),other=join(bundle,'win32-x64')
 for(const p of [folder,old,other,join(root,'scripts'),join(root,'lib')])mkdirSync(p,{recursive:true})
 writeFileSync(join(folder,'llama-server'),'new');writeFileSync(join(old,'old-marker'),'old');writeFileSync(join(other,'other-marker'),'other')
 const archive=join(root,'fixture.tar.gz')
 execFileSync('tar',['-czf',archive,'-C',folder,'llama-server'])
 const sha256=createHash('sha256').update(readFileSync(archive)).digest('hex')
 const script=join(root,'scripts','prepare-embedding-runtime.mjs')
 copyFileSync(new URL('../scripts/prepare-embedding-runtime.mjs',import.meta.url),script)
 // Only the asset catalogue is synthetic. The script's candidate function,
 // SHA verification, archive validation, extraction and directory writes are real.
 const manager=new URL('../lib/embedding-runtime-manager.mjs',import.meta.url).href
 writeFileSync(join(root,'lib','embedding-runtime-manager.mjs'),`export {runtimeDownloadUrls,__test} from ${JSON.stringify(manager)}; export const getEmbeddingRuntimeAsset=()=>(${JSON.stringify({file:'fixture.tar.gz',sha256,maxBytes:1000000,url:'https://upstream.invalid/fixture.tar.gz'})})`)
 const preload=join(root,'fetch.mjs')
 writeFileSync(preload,`import {readFileSync} from 'node:fs'; import fs from 'node:fs/promises'; import {syncBuiltinESMExports} from 'node:module'; import {basename} from 'node:path'; const rename=fs.rename; fs.rename=async(from,to)=>{if(process.env.FIXTURE_RENAME_FAIL==='1'&&basename(from)==='package'){const error=new Error('EXDEV fixture');error.code='EXDEV';throw error}return rename(from,to)}; syncBuiltinESMExports(); globalThis.fetch=async url=>{console.log('FETCH '+url);return new Response(process.env.FIXTURE_FAIL==='1'||url.includes('mirror.invalid')?'corrupt':readFileSync(${JSON.stringify(archive)}))}`)
 const run=(fail,renameFail=false)=>spawnSync(process.execPath,['--import',pathToFileURL(preload).href,script,'--target=linux-x64'],{encoding:'utf8',env:{...process.env,DSH_EMBEDDING_RUNTIME_MIRROR_BASE:'https://mirror.invalid',DSH_MODEL_ASSET_MIRROR_BASE:'',FIXTURE_FAIL:fail?'1':'0',FIXTURE_RENAME_FAIL:renameFail?'1':'0'}})
 const failed=run(true)
 assert.notEqual(failed.status,0);assert.match(failed.stderr,/SHA-256/)
 assert.equal(readFileSync(join(old,'old-marker'),'utf8'),'old')
 assert.equal(readFileSync(join(other,'other-marker'),'utf8'),'other')
 const renameFailed=run(false,true)
 assert.notEqual(renameFailed.status,0);assert.match(renameFailed.stderr,/EXDEV fixture/)
 assert.equal(readFileSync(join(old,'old-marker'),'utf8'),'old');assert.equal(readFileSync(join(other,'other-marker'),'utf8'),'other')
 const good=run(false)
 assert.equal(good.status,0,good.stderr);assert.match(good.stdout,/来源：https:\/\/upstream.invalid/)
 assert.match(good.stdout,/FETCH https:\/\/mirror.invalid\/fixture.tar.gz[\s\S]*FETCH https:\/\/upstream.invalid\/fixture.tar.gz/)
 assert.equal(readFileSync(join(old,'runtime','llama-server'),'utf8'),'new')
 assert.equal(JSON.parse(readFileSync(join(old,'dsh-runtime-manifest.json'),'utf8')).sha256,sha256)
 assert.equal(existsSync(join(old,'old-marker')),false);assert.equal(existsSync(other),false)
})
