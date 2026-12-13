import test from 'node:test'
import {mkdtempSync,mkdirSync,copyFileSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {readNpmLatest} from '../lib/npm-update-source.mjs'
import {discoverTrustedVisionRevision,parseTrustedVisionMetadata,trustedVisionModel} from '../lib/trusted-vision-revision.mjs'
import {getLlamaVisionModel} from '../lib/llama-vision-catalog.mjs'
import {installAsrPythonPackages,normalizeAsrMirrors} from '../lib/asr-install.mjs'

test('npm checks official first, uses domestic fallback only after failure and rejects incorrect identity',async()=>{
  const calls=[];const fetchImpl=async url=>{calls.push(url);return Response.json({name:'dsh-dafeiyu-life',version:'2.8.6'})}
  assert.equal((await readNpmLatest({fetchImpl})).official,true);assert.equal(calls.length,1)
  calls.length=0
  const result=await readNpmLatest({fetchImpl:async url=>{calls.push(url);if(url.includes('npmjs.org'))return new Response('',{status:503});return Response.json({name:'dsh-dafeiyu-life',version:'2.8.5'})}})
  assert.deepEqual(result,{latest:'2.8.5',registry:'registry.npmmirror.com',official:false});assert.equal(calls.length,2)
  await assert.rejects(readNpmLatest({fetchImpl:async()=>Response.json({name:'other-package',version:'2.8.6'})}))
})
test('ASR mirror fallback has bounded concurrency, observed runner/output and official PyPI backup',async()=>{
  const attempts=[],outputs=[],mirrors=normalizeAsrMirrors(),calls=[]
  const result=await installAsrPythonPackages({mirrors,uvCmd:'uv',python:'python',packages:['faster-whisper'],onAttempt:a=>attempts.push(a),onOutput:()=>outputs.push(1),spawnTo:async(cmd,args,opts)=>{calls.push({cmd,args,opts});opts.sink('download event');return args.includes('https://pypi.org/simple')?0:124}})
  assert.equal(result.ok,true);assert.equal(result.mirror,'https://pypi.org/simple');assert.equal(attempts.length,mirrors.length);assert.equal(outputs.length,mirrors.length);assert.ok(calls.every(c=>c.opts.env.UV_CONCURRENT_DOWNLOADS==='2'))
})
for(const id of ['qwen3.5-2b','qwen3.5-4b'])test('trusted metadata must identify canonical repo, pinned pair and complete LFS hashes: '+id,async()=>{
  const m=getLlamaVisionModel(id),row={id:m.repo,sha:'a'.repeat(40),siblings:[m.weights,m.mmproj].map((asset,i)=>({rfilename:asset.file,size:123+i,lfs:{size:123+i,sha256:String(i+1).repeat(64)}}))}
  const result=await discoverTrustedVisionRevision(id,{fetchImpl:async(url,opts)=>{assert.equal(url,`https://huggingface.co/api/models/${m.repo}/revision/main?blobs=true`);assert.equal(opts.redirect,'error');return Response.json(row)}})
  assert.equal(result.approved,false);assert.equal(trustedVisionModel(result).revision,row.sha)
  for(const mutate of [r=>r.id='unknown/unknown',r=>r.sha='main',r=>r.siblings.pop(),r=>r.siblings.push(r.siblings[0]),r=>delete r.siblings[0].lfs.sha256,r=>r.siblings[0].size++]){const wrong=structuredClone(row);mutate(wrong);assert.throws(()=>parseTrustedVisionMetadata(id,wrong))}
  await assert.rejects(discoverTrustedVisionRevision(id,{fetchImpl:async()=>new Response('',{status:429})}))
})

test('ASR large wheel read timeout is shared by uv and pip without dropping bounded attempts',async()=>{
  const calls=[],logs=[]
  const result=await installAsrPythonPackages({mirrors:['https://pypi.org/simple'],uvCmd:'uv',python:'python',packages:['av>=12,<17'],sink:s=>logs.push(s),spawnTo:async(cmd,args,opts)=>{calls.push({cmd,args,opts});return cmd==='uv'?1:0}})
  assert.equal(result.ok,true);assert.equal(result.runner,'pip')
  assert.equal(calls[0].opts.env.UV_HTTP_TIMEOUT,'60');assert.equal(calls[0].opts.env.UV_HTTP_CONNECT_TIMEOUT,'10')
  assert.equal(calls[1].args[calls[1].args.indexOf('--timeout')+1],'60')
  assert.ok(calls.every(c=>c.opts.idleTimeoutMs===180000&&c.opts.totalTimeoutMs===900000))
  assert.ok(logs.some(s=>s.includes('uv 下载/安装 Python 依赖失败')))
})

test('official vision API route fallback and package-trusted snapshot preserve exact pair and never query download mirrors',async()=>{
  const id='qwen3.5-2b',m=getLlamaVisionModel(id)
  const row={id:m.repo,sha:'b'.repeat(40),siblings:[m.weights,m.mmproj].map((asset,i)=>({rfilename:asset.file,lfs:{size:123+i,sha256:String(i+1).repeat(64)}}))}
  const receipt=parseTrustedVisionMetadata(id,row),snapshot={schema:1,models:{[id]:{capturedAt:'2026-12-08T00:00:00Z',receipt}}}
  const calls=[]
  const result=await discoverTrustedVisionRevision(id,{snapshot,fetchImpl:async url=>{calls.push(url);return calls.length===1?new Response('',{status:404}):Response.json(row)}})
  assert.equal(result.metadataSource,'official-api');assert.equal(calls.length,2);assert.equal(calls[1],`https://huggingface.co/api/models/${m.repo}?blobs=true`)
  const unreachable=async url=>{assert.equal(new URL(url).hostname,'huggingface.co');throw Error('offline')}
  const fallback=await discoverTrustedVisionRevision(id,{snapshot,fetchImpl:unreachable})
  assert.equal(fallback.metadataSource,'bundled-official-snapshot');assert.equal(fallback.revision,receipt.revision);assert.deepEqual(fallback.weights,receipt.weights);assert.deepEqual(fallback.mmproj,receipt.mmproj);assert.equal(fallback.approved,false)
  assert.equal((await discoverTrustedVisionRevision(id,{snapshot:null,cached:receipt,fetchImpl:unreachable})).metadataSource,'previously-verified')
  await assert.rejects(discoverTrustedVisionRevision(id,{snapshot:null,fetchImpl:unreachable}),/暂无已核验备用版本/)
  const invalid=structuredClone(snapshot);invalid.models[id].receipt.mmproj.sha256='bad';await assert.rejects(discoverTrustedVisionRevision(id,{snapshot:invalid,fetchImpl:unreachable}),/暂无已核验备用版本/)
  const current={id:m.repo,sha:m.revision,siblings:[m.weights,m.mmproj].map(asset=>({rfilename:asset.file,lfs:{size:asset.bytes,sha256:asset.sha256}}))}
  await assert.rejects(discoverTrustedVisionRevision(id,{snapshot,fetchImpl:async()=>Response.json(current)}),/仍是已有固定资源/)
  const abort=new AbortController();abort.abort();await assert.rejects(discoverTrustedVisionRevision(id,{snapshot,signal:abort.signal,fetchImpl:async()=>assert.fail('aborted request')}),{name:'AbortError'})
})


test('release snapshot preparer captures official metadata, retains it on outage and drops it if official assets equal fixed catalogue',()=>{
  const root=mkdtempSync(join(tmpdir(),'fish-vision-metadata-'))
  try{
    for(const dir of ['lib','scripts'])mkdirSync(join(root,dir))
    for(const name of ['lib/trusted-vision-revision.mjs','lib/llama-vision-catalog.mjs','scripts/prepare-trusted-vision-snapshot.mjs'])copyFileSync(new URL('../'+name,import.meta.url),join(root,name))
    const preload=join(root,'fixture.mjs'),path=join(root,'lib','trusted-vision-snapshot.json')
    const rows={},fixed={}
    for(const id of ['qwen3.5-2b','qwen3.5-4b']){
      const m=getLlamaVisionModel(id)
      rows[m.repo]={id:m.repo,sha:'f'.repeat(40),siblings:[m.weights,m.mmproj].map((a,i)=>({rfilename:a.file,lfs:{size:100+i,sha256:String(i+1).repeat(64)}}))}
      fixed[m.repo]={id:m.repo,sha:m.revision,siblings:[m.weights,m.mmproj].map(a=>({rfilename:a.file,lfs:{size:a.bytes,sha256:a.sha256}}))}
    }
    writeFileSync(preload,`const rows=${JSON.stringify(rows)},fixed=${JSON.stringify(fixed)};globalThis.fetch=async url=>{const parsed=new URL(url);if(parsed.hostname!=='huggingface.co')throw Error('unexpected host');if(process.env.FIXTURE_MODE==='offline')throw Error('offline');const repo=parsed.pathname.split('/').slice(3,5).join('/');return Response.json((process.env.FIXTURE_MODE==='fixed'?fixed:rows)[repo])}`)
    const prepare=mode=>{const r=spawnSync(process.execPath,['--import',pathToFileURL(preload).href,join(root,'scripts','prepare-trusted-vision-snapshot.mjs')],{encoding:'utf8',env:{...process.env,FIXTURE_MODE:mode}});assert.equal(r.status,0,r.stderr);return JSON.parse(readFileSync(path,'utf8'))}
    const captured=prepare('new');assert.equal(Object.keys(captured.models).length,2);assert.equal(captured.models['qwen3.5-2b'].receipt.revision,'f'.repeat(40));assert.equal(captured.models['qwen3.5-2b'].receipt.approved,false)
    assert.deepEqual(prepare('offline'),captured);assert.deepEqual(prepare('fixed'),{schema:1,models:{}})
  }finally{rmSync(root,{recursive:true,force:true})}
})
