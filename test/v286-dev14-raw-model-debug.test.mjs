import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createModelRawDebug,readModelRawDebugEntries,MODEL_RAW_DEBUG_MAX_BYTES} from '../lib/model-raw-debug.mjs'
import {runHostModelText} from '../lib/host-model-call.mjs'
import {createRuntimeLogArchive} from '../lib/runtime-log-archive.mjs'
const lines=root=>readModelRawDebugEntries(root).flatMap(x=>x.data.toString().trim().split('\n').filter(Boolean).map(JSON.parse))
const mock=chunks=>({listProviders:()=>[{id:'test'}],async *stream(){for(const x of chunks)yield x}})
test('development raw input/output are exact visible texts, correlate by callId, preserve explicit and omitted effort',async t=>{
 const root=mkdtempSync(join(tmpdir(),'raw-model-debug-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const debug=createModelRawDebug({dataDir:root});const prompt='私信原文\n完整输入  ';const raw='  {"action":"skip"}  \n'
 const common={selection:{provider:'test',model:'model',apiKey:'TRANSPORT_SECRET_NOT_LOGGED'},prompt}
 const result=await runHostModelText({...common,llm:mock([{type:'reasoning-delta',text:'not-visible'},{type:'text-delta',text:raw},{type:'block-end',block:{type:'text',text:raw}},{type:'finish',reason:{kind:'stop'}}]),custom:{provider:'test',model:'model',reasoningEffort:'high'},debugObserver:debug.observer({scene:'behaviorDecision'})})
 assert.equal(result,raw.trim());const [req,res]=lines(root);assert.equal(req.callId,res.callId);assert.equal(req.phase,'request');assert.equal(req.messages[0].content[0].text,prompt);assert.equal(req.reasoningEffort,'high');assert.equal(req.promptHash,createHash('sha256').update('life-prompt-or-target-v1\0'+prompt).digest('hex').slice(0,16));assert.equal(res.promptHash,req.promptHash);assert.equal(res.rawText,raw);assert.equal(res.rawBlockText,raw);assert.equal(res.returnedText,result)
 await assert.rejects(runHostModelText({...common,llm:mock([{type:'text-delta',text:'partial'},{type:'finish',reason:{kind:'max-tokens'}}]),debugObserver:debug.observer({scene:'behaviorDecision'})}),/token 上限/)
 const all=lines(root);assert.equal(all[2].reasoningEffort,null);assert.equal(all[2].effortOmitted,true);assert.equal(all[3].rawText,'partial');assert.equal(all[3].returnedText,null);assert.equal(all[3].failed,true);assert.doesNotMatch(JSON.stringify(all),/TRANSPORT_SECRET_NOT_LOGGED|not-visible/)
 assert.equal(createModelRawDebug({dataDir:root,enabled:false}).observer(),undefined)
 assert.equal(createRuntimeLogArchive(root).bytes.includes(Buffer.from('model-raw-debug.jsonl')),false)
})
test('raw debug rotates within two bounded files and marks oversized records',t=>{
 const root=mkdtempSync(join(tmpdir(),'raw-model-rotate-'));t.after(()=>rmSync(root,{recursive:true,force:true}));const debug=createModelRawDebug({dataDir:root});const a=debug.observer();assert.equal(a('request',{text:'x'.repeat(MODEL_RAW_DEBUG_MAX_BYTES/2)}),true);assert.equal(a('response',{text:'y'.repeat(MODEL_RAW_DEBUG_MAX_BYTES/2)}),true);assert.equal(lines(root).length,2);assert.ok(existsSync(join(root,'model-raw-debug.previous.jsonl')));assert.ok(readModelRawDebugEntries(root).every(x=>x.data.length<=MODEL_RAW_DEBUG_MAX_BYTES));assert.equal(a('response',{text:'z'.repeat(MODEL_RAW_DEBUG_MAX_BYTES+1)}),true);assert.equal(lines(root).at(-1).omitted,'single-record-exceeds-debug-cap')
})
