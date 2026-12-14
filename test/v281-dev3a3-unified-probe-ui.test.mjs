import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
const page=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const js=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
test('三条视觉路线只使用一个共享图片与人工验收面板',()=>{
  for(const id of ['vision-unified-probe-panel','vision-probe-image','vision-probe-source','vision-probe-route','vision-probe-answer','vision-probe-verify','vision-probe-approve','vision-probe-reject'])
    assert.equal((page.match(new RegExp('id="'+id+'"','g'))||[]).length,1,id)
  for(const removed of ['dsh-vision-probe-panel','local-vision-probe-panel','dsh-vision-probe-answer','local-vision-probe-answer'])assert.doesNotMatch(page,new RegExp(removed))
  assert.match(js,/visionIsLocal\(\)/)
  assert.match(js,/if\(visionIsNative\(\)\)\{[^\r\n]+throw Error\([^\r\n]+;await reviewNativeVision\(true\)\}else if\(visionIsLocal\(\)\)await reviewLocalVision\(true,record\);else await reviewDshVision\(true,remoteReviewId\)/)
  assert.match(js,/if\(visionIsLocal\(\)\)await reviewLocalVision\(false\);else await reviewDshVision\(false\)/)
})
test('本地识图方式禁用DSH模型填写区域而不改变保存值',()=>{
  assert.match(js,/fields\.querySelectorAll\('input,select,textarea'\)\.forEach\(el=>\{el\.disabled=!remote\}\)/)
  assert.match(js,/fields\.style\.opacity=remote/)
  assert.match(js,/\$\('local-vision-controls'\)\.hidden=!local/)
  assert.match(js,/payload\.visionMode=\$\('models-vision-mode'\)\.value/)
})
test('宿主视觉传输故障不冒充模型不支持图片，保留真实阶段且不泄漏错误原文',async()=>{
  const {probeHostVisionImage}=await import('../lib/dsh-vision-review.mjs')
  const {createDshVisionReview}=await import('../lib/dsh-vision-review.mjs')
  const route={provider:'fixture',model:'vision',execution:'host',complete:true}
  let requests=0
  const llm={async *stream(){requests++;throw Error('ECONNRESET PRIVATE_PROVIDER_PAYLOAD')}}
  const result=await probeHostVisionImage({llm,custom:route})
  assert.equal(result.ok,false);assert.equal(result.diagnosticCode,'network')
  assert.equal(result.diagnostics.providerApi.status,'failed')
  assert.equal(result.diagnostics.modelAnswer.status,'missing')
  assert.doesNotMatch(JSON.stringify(result),/PRIVATE_PROVIDER_PAYLOAD|不支持图片/)
  const review=createDshVisionReview({getRoute:()=>route,probe:()=>probeHostVisionImage({llm,custom:route})})
  await assert.rejects(review.verify());assert.equal(review.isVerified(),false)
  assert.equal(review.status().diagnostics.cliProcess.status,'not_run');assert.equal(requests,2)
})
