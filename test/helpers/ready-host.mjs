/**
 * Business-route integration tests need a completed First Start fixture.
 * This is test-only setup: the production gate and its verification rules stay intact.
 * Do NOT use in onboarding tests, which must exercise the real locked state.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { apply as productionApply } from '../../index.js'
import {hostSourceFingerprint} from '../../lib/host-model-verification.mjs'
import {resolveHostModelRoute,hostLlmService} from '../../lib/host-model-call.mjs'

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
const read = path => existsSync(path) ? readFileSync(path) : Buffer.alloc(0)

export function seedCompletedFirstStart(home,route={provider:'fixture',model:'fixture-model'}) {
  if (typeof home !== 'string' || !home) throw Error('Missing test-only DSH home')
  const stateDir = join(home, 'bili-duty')
  const source = join(home, 'profiles', 'desktop', 'cordis.patch.yml')
  const credential = join(stateDir, 'bili_credential.json')
  mkdirSync(stateDir, {recursive:true})
  mkdirSync(join(home, 'profiles', 'desktop'), {recursive:true})
  if (!existsSync(source)) writeFileSync(source, '[]\n')
  if (!existsSync(credential)) writeFileSync(credential, '{"fixture":"test-only"}')
  const fingerprint=hostSourceFingerprint(home,route)
  // Fixture receipt only; production verifies the live route and source digest.
  writeFileSync(join(stateDir,'host-model-verified-v1.json'),JSON.stringify({version:1,verified:[{...route,fingerprint,checkedAt:new Date().toISOString()}]}))
  writeFileSync(join(stateDir, 'first-start-v1.json'), JSON.stringify({
    version:1, welcomeSeen:true, completed:true, skipped:[], biliCredentialHash:sha(read(credential))
  }))
}

export function apply(ctx, config = {}) {
  const homePath = ctx?.get?.('dshHomePath')
  if (typeof homePath !== 'function') throw Error('Business-route test must provide dshHomePath')
  const originalGet=ctx.get.bind(ctx)
  const fixtureHost={stream(){throw Error('ready-host fixture does not execute models')}}
  const fallbackSelection={provider:'fixture',model:'fixture-model'}
  const selected=originalGet('agentDefaultModel')||{currentSelection:()=>fallbackSelection}
  const llm=hostLlmService(ctx)||fixtureHost
  const route=resolveHostModelRoute(selected.currentSelection?.()||fallbackSelection,{provider:config.pluginDefaultModelProvider,model:config.pluginDefaultModelId,reasoningEffort:config.pluginDefaultModelReasoningEffort})
  seedCompletedFirstStart(homePath(),route)
  return productionApply({...ctx,get:k=>k==='llm'?llm:k==='agentDefaultModel'?selected:originalGet(k)}, config)
}
