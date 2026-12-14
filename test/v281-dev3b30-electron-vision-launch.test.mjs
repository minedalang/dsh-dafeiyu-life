import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const src = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8')

test('固定图片验收直接使用原生宿主，不依赖 Electron 子会话或旧 CLI', async () => {
  const {probeHostVisionImage}=await import('../lib/dsh-vision-review.mjs')
  const {getLocalVisionTestImage}=await import('../lib/local-vision-model-manager.mjs')
  const requests=[]
  const llm={async *stream(req){requests.push(req);yield {type:'text-delta',text:'真实测试图夹具'};yield {type:'finish',reason:{kind:'stop'}}}}
  const r=await probeHostVisionImage({llm,custom:{provider:'fixture',model:'vision'}})
  assert.equal(r.ok,true);assert.equal(requests.length,1);assert.deepEqual(requests[0].tools,[])
  assert.equal(requests[0].messages[0].content[1].data,getLocalVisionTestImage().toString('base64'))
  assert.match(src('index.js'),/return instanceWork\.run\(\(\)=>probeHostVisionImage/)
  assert.doesNotMatch(src('index.js'),/BILI_VISION_DSH_RUN_AS_NODE:/)
})

test('生产视觉 worker 只能使用核验后的宿主路线，不重启 DSH、不向普通 MCP 泄漏临时能力', async () => {
  const {callScopedHostVision}=await import('../lib/scoped-host-vision-read.mjs')
  let starts=0,closed=0
  const opts={custom:{provider:'fixture',model:'vision'},command:'python',script:'mcp_server.py',home:'.',isCurrent:()=>true}
  await assert.rejects(callScopedHostVision({...opts,makeClient:()=>{starts++}}),/宿主模型服务尚未就绪/)
  assert.equal(starts,0)
  const llm={async *stream(){throw Error('no model for failed sampler')}}
  const result=await callScopedHostVision({...opts,llm,env:{BILI_VISION_DSH_ARGV:'old-cli',BILI_MCP_TOOLS:'untrusted',BILI_JS_READ_GATE_TOKEN:'old-token'},makeClient:cfg=>{
    starts++
    assert.equal(cfg.env.BILI_VISION_DSH_ARGV,'');assert.equal(cfg.env.BILI_MCP_TOOLS,'bili_preview_vision');assert.equal(cfg.env.BILI_JS_READ_GATE_TOKEN,'')
    assert.equal(cfg.env.BILI_VISION_DSH_PROVIDER,'fixture');assert.equal(cfg.env.BILI_VISION_DSH_MODEL,'vision')
    assert.match(cfg.env.BILI_HOST_VISION_TOKEN,/^[a-f0-9]{64}$/)
    return {call:async(name,args,guard)=>{assert.equal(name,'bili_preview_vision');assert.equal(guard.beforeRequest(),true);return {ok:false,status:'no_images_confirmed'}},stopAndWait:async()=>closed++}
  }})
  assert.deepEqual(result,{ok:false,status:'no_images_confirmed'});assert.equal(starts,1);assert.equal(closed,1)
  const code=src('lib/vision_dsh.py')
  assert.match(code,/def infer_via_host\(prompt, images\)/);assert.doesNotMatch(code,/subprocess\.(?:run|Popen)|_vision_dsh_child_env/)
})

test('Ollama 只读诊断只输出安全分类，不导出原始日志行', () => {
  const script=src('tools/diagnose-ollama-runner.ps1')
  assert.match(script,/Get-Content -LiteralPath \$path -Tail \$Tail/)
  assert.match(script,/Export-Csv -LiteralPath \$outFile/)
  assert.doesNotMatch(script,/Export-Csv[^\n]*\$lines/)
  assert.match(script,/runner_exited_or_crashed/)
  const bat=src('tools/diagnose-ollama-runner.bat')
  assert.match(bat,/diagnose-ollama-runner\.ps1/)
  assert.ok([...bat].every(c=>c.charCodeAt(0)<128))
})
