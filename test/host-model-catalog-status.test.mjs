import test from 'node:test'
import assert from 'node:assert/strict'
import {readHostModelCatalog,mergeObservedModel} from '../lib/model-catalog.mjs'

test('host model catalog distinguishes unavailable, failed, invalid and genuinely empty provider directories',async()=>{
  assert.deepEqual(await readHostModelCatalog({},{}),{
    rows:[],status:{state:'unsupported',code:'provider-list-unavailable',providerCount:0,failedProviderIds:[],emptyProviderIds:[]}
  })
  const failed=await readHostModelCatalog({listProviders:async()=>{throw Error('api_key=secret-upstream-detail')}},{})
  assert.equal(failed.status.state,'failed')
  assert.equal(failed.status.code,'provider-list-failed')
  assert.equal(JSON.stringify(failed).includes('secret-upstream-detail'),false)
  const invalid=await readHostModelCatalog({listProviders:async()=>({unexpected:true})},{})
  assert.equal(invalid.status.state,'invalid')
  const empty=await readHostModelCatalog({listProviders:async()=>[]},{})
  assert.equal(empty.status.state,'empty')
})

test('one provider model-list failure preserves other registered providers and marks selected model as observed-only',async()=>{
  const llm={
    listProviders:async()=>[{id:'official'},{id:'custom-without-api'}],
    listModels:async id=>{
      if(id==='official')return [{id:'text-model',input:['text']}]
      throw Error('provider response may contain private credentials')
    },
    resolveModelInfo:async(provider,model)=>({id:model,provider,inputModalities:['text']})
  }
  const result=await readHostModelCatalog(llm,{provider:'custom-without-api',model:'saved-model'})
  assert.equal(result.status.state,'partial')
  assert.equal(result.status.code,'model-list-partial')
  assert.deepEqual(result.status.failedProviderIds,['custom-without-api'])
  assert.deepEqual(result.rows.map(x=>x.id),['official','custom-without-api'])
  assert.equal(result.rows[0].kind,'registered')
  assert.equal(result.rows[0].modelDetails[0].discoverySource,'host-provider-catalog')
  assert.equal(result.rows[1].kind,'registered')
  assert.equal(result.rows[1].modelCatalogState,'failed')
  assert.deepEqual(result.rows[1].models,['saved-model'])
  assert.equal(result.rows[1].modelDetails[0].discoverySource,'host-current-selection')
  assert.equal(JSON.stringify(result).includes('private credentials'),false)
})

test('a saved current model never fabricates provider registration when the directory fails',async()=>{
  const catalog=await readHostModelCatalog({listProviders:async()=>{throw Error('unavailable')}},{provider:'saved-provider',model:'saved-model'})
  const rows=mergeObservedModel(catalog.rows,{provider:'saved-provider',model:'saved-model'})
  assert.equal(rows.length,1)
  assert.equal(rows[0].kind,'observed-only')
  assert.deepEqual(rows[0].models,['saved-model'])
  assert.deepEqual(rows[0].observedModels,['saved-model'])
  assert.equal(catalog.status.state,'failed')
})

test('an empty model list is not a provider failure and a saved model remains explicitly observed',async()=>{
  const result=await readHostModelCatalog({listProviders:async()=>['custom'],listModels:async()=>[]},{provider:'custom',model:'current'})
  assert.equal(result.status.state,'ok')
  assert.deepEqual(result.status.emptyProviderIds,['custom'])
  assert.equal(result.rows[0].kind,'registered')
  assert.equal(result.rows[0].modelCatalogState,'ok')
  assert.deepEqual(result.rows[0].observedModels,['current'])
  assert.equal(result.rows[0].modelDetails[0].discoverySource,'host-current-selection')
})

test('custom DSH Provider without an api field remains discoverable from the host registry',async()=>{
  const result=await readHostModelCatalog({
    listProviders:async()=>[{id:'custom-provider',name:'Custom Provider',maxTokens:8192}],
    listModels:async()=>[{id:'custom-model',maxTokens:8192,input:['text']}],
    resolveModelInfo:async(provider,model,fallback)=>({provider,id:model,inputModalities:fallback?.input||[]})
  },{})
  assert.equal(result.status.state,'ok')
  assert.deepEqual(result.rows.map(x=>x.id),['custom-provider'])
  assert.deepEqual(result.rows[0].models,['custom-model'])
  assert.equal(result.rows[0].modelDetails[0].discoverySource,'host-provider-catalog')
})

// Issue #30: a native registered YAML provider need not expose its transport
// configuration; a bad neighbor must not hide either working provider.
test('Issue 30 missing api and maxTokens coexist with official route and a failed neighbor',async()=>{
 const result=await readHostModelCatalog({
  listProviders:async()=>[{id:'opencode-go',maxTokens:8192},{id:'dsh-llm-deepseek-api-key'},{id:'broken'}],
  listModels:async id=>{if(id==='broken')throw Error('private upstream configuration');return id==='opencode-go'?[{id:'deepseek-v4.1-flash',maxTokens:8192,input:['text']},{id:'glm-5.3',maxTokens:4096}]:[{id:'deepseek-flash',input:['text']}]},
  resolveModelInfo:async()=>{throw Error('private model metadata')}
 },{provider:'opencode-go',model:'deepseek-v4.1-flash'})
 assert.equal(result.status.state,'partial')
 assert.deepEqual(result.status.failedProviderIds,['broken'])
 assert.deepEqual(result.rows[0].models,['deepseek-v4.1-flash','glm-5.3'])
 assert.deepEqual(result.rows[1].models,['deepseek-flash'])
 assert.ok(result.rows.slice(0,2).every(row=>row.kind==='registered'&&row.modelCatalogState==='ok'))
 assert.doesNotMatch(JSON.stringify(result),/private upstream|private model metadata/)
})

test('stalled provider directory has a bounded failure without claiming registration',async()=>{
 const result=await readHostModelCatalog({listProviders:()=>new Promise(()=>{})},{},{timeoutMs:40,lookupTimeoutMs:10})
 assert.equal(result.status.state,'failed');assert.equal(result.status.code,'provider-list-timeout');assert.deepEqual(result.rows,[])
})

test('stalled neighbor and exact metadata do not hide already enumerated models or loop through timed-out metadata',async()=>{
 let exactCalls=0
 const result=await readHostModelCatalog({listProviders:()=>['slow','good'],listModels:id=>id==='slow'?new Promise(()=>{}):[{id:'one',input:['text']},{id:'two',input:['text']}],resolveModelInfo:()=>{exactCalls++;return new Promise(()=>{})}}, {},{timeoutMs:100,lookupTimeoutMs:10})
 assert.equal(result.status.state,'partial');assert.equal(result.status.code,'model-list-timeout');assert.deepEqual(result.status.failedProviderIds,['slow','good'])
 assert.deepEqual(result.rows[1].models,['one','two']);assert.deepEqual(result.rows[1].modelDetails[1].input,['text']);assert.equal(exactCalls,1)
})

test('directory budget prevents starting further reads once exhausted',async()=>{
 let calls=0
 const result=await readHostModelCatalog({listProviders:()=>['slow','other'],listModels:()=>{calls++;return new Promise(()=>{})}}, {},{timeoutMs:15,lookupTimeoutMs:100})
 assert.equal(result.status.code,'model-list-timeout');assert.equal(calls,1);assert.equal(result.rows.length,2)
})
