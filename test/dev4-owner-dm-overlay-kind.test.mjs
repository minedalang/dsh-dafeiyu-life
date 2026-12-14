import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { HEADLESS_DENY_TOOLS, writeSecureHeadlessOverlay, assertSafeHeadlessLaunch } from './fixtures/retired-headless/headless-security.mjs'

// Regression: generating the correct filename isn't enough. The write call must
// pass the matching 'ownerDmAgent' kind or the security guard refuses the file.
test('主人私信使用宿主模型及统一互动批处理，不启动退役 overlay', async () => {
  const source = readFileSync(new URL('../index.js', import.meta.url), 'utf8')
  assert.doesNotMatch(source,/headless-owner-dm-agent-overlay\.yml/)
  assert.match(source,/const interactionBatcher = createInteractionBatcher\(/)
  assert.match(source,/const native=hostModel\(\)[\s\S]*?return hostText\(native,promptText,actual,maxChars,120_000/)
  const {runHostModelText}=await import('../lib/host-model-call.mjs')
  const requests=[]
  const llm={listProviders:()=>[{id:'fixture'}],async *stream(req){requests.push(req);yield {type:'text-delta',text:'正常交流'};yield {type:'finish',reason:{kind:'stop'}}}}
  assert.equal(await runHostModelText({llm,custom:{provider:'fixture',model:'owner'},prompt:'私信交流'}),'正常交流')
  assert.deepEqual(requests[0].tools,[])
})

test('主人私信 Agent overlay 严格隔离工具，文件名与安全类型必须一致', () => {
  const dir = mkdtempSync(join(tmpdir(), 'owner-dm-overlay-regression-'))
  try {
    const file = join(dir, 'headless-owner-dm-agent-overlay.yml')
    const text = [
      ...HEADLESS_DENY_TOOLS.flatMap(id => [`- id: ${id}`, '  disabled: true', '']),
      ...['credentials', 'authorization', 'deepseek-account'].flatMap(id => [`- id: ${id}`, '  disabled: false', '']),
    ].join('\n')
    assert.throws(() => writeSecureHeadlessOverlay(file, text, { kind: 'dm', stateDir: dir }), /拒绝写入未知的 headless overlay 路径/)
    writeSecureHeadlessOverlay(file, text, { kind: 'ownerDmAgent', stateDir: dir })
    assertSafeHeadlessLaunch(['dsh', '--profile', 'headless', '--patch', file], file, { kind: 'ownerDmAgent', stateDir: dir })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
