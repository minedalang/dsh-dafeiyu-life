import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ensureHomeFiles } from '../lib/state.mjs'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const shippedHelper = join(root, 'vendor', 'bilibili-mcp', 'home_recommendations.py')

const withStateDir = (fn) => {
  const dir = mkdtempSync(join(tmpdir(), 'bili-home-staging-'))
  try { fn(dir) } finally { rmSync(dir, { recursive: true, force: true }) }
}

test('install stages the homepage recommendation helper next to mcp_server.py for Python imports', () => withStateDir((dir) => {
  ensureHomeFiles(root, dir)
  const dst = join(dir, 'home_recommendations.py')
  assert.ok(existsSync(dst), 'home_recommendations.py must exist in the Python MCP runtime folder')
  assert.equal(readFileSync(dst, 'utf8'), readFileSync(shippedHelper, 'utf8'))
  assert.ok(existsSync(join(dir, 'mcp_server.py')))
  assert.ok(existsSync(join(dir, '.shipped-home_recommendations.py.sha')))
}))

test('upgrade stages missing helper even when mcp_server.py was already present', () => withStateDir((dir) => {
  writeFileSync(join(dir, 'mcp_server.py'), readFileSync(join(root, 'vendor', 'bilibili-mcp', 'mcp_server.py')))
  ensureHomeFiles(root, dir)
  assert.ok(existsSync(join(dir, 'home_recommendations.py')))
}))

test('edited home recommendation helper is preserved, with new version staged separately', () => withStateDir((dir) => {
  ensureHomeFiles(root, dir)
  const dst = join(dir, 'home_recommendations.py')
  writeFileSync(dst, '# intentionally user-edited helper\n')
  ensureHomeFiles(root, dir)
  assert.equal(readFileSync(dst, 'utf8'), '# intentionally user-edited helper\n')
  assert.equal(readFileSync(dst + '.new', 'utf8'), readFileSync(shippedHelper, 'utf8'))
}))

test('dev146 未知来源的 MCP 文件保留，完整性检查覆盖实际辅助模块',async()=>withStateDir(dir=>{
  const original='# unknown user script\n',p=join(dir,'mcp_server.py')
  writeFileSync(p,original);ensureHomeFiles(root,dir)
  assert.equal(readFileSync(p,'utf8'),original)
  assert.equal(readFileSync(p+'.new','utf8'),readFileSync(join(root,'vendor','bilibili-mcp','mcp_server.py'),'utf8'))
}))
test('dev146 辅助模块被修改也阻断版本门禁',async()=>{
  const {mcpIntegrity}=await import('../lib/mcp-reviewed-repair.mjs')
  withStateDir(dir=>{ensureHomeFiles(root,dir);assert.equal(mcpIntegrity({stateDir:dir,pluginDir:root}).matched,true)
    for(const name of ['home_recommendations.py','preview_vision.py']){const p=join(dir,name),bytes=readFileSync(p);writeFileSync(p,'# changed');const s=mcpIntegrity({stateDir:dir,pluginDir:root});assert.equal(s.matched,false);assert.equal(s.files.find(x=>x.name===name).matched,false);writeFileSync(p,bytes)}
  })
})

test('recorded old runtime copy is diagnosed without trust or overwrite, then normal startup upgrades it',async()=>{
  const {mcpIntegrity}=await import('../lib/mcp-reviewed-repair.mjs')
  const {createHash}=await import('node:crypto')
  withStateDir(dir=>{
    ensureHomeFiles(root,dir)
    const name='mcp_server.py',p=join(dir,name),marker=join(dir,'.shipped-'+name+'.sha')
    const approved=readFileSync(p),old=Buffer.from('# old shipped version\n')
    const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
    writeFileSync(p,old);writeFileSync(marker,sha(old))
    const stale=mcpIntegrity({stateDir:dir,pluginDir:root})
    assert.equal(stale.matched,false)
    assert.match(stale.message,/先正常退出并重启宿主/)
    assert.match(stale.message,/仍不一致时需由电脑端人工确认备份并修复/)
    assert.deepEqual(stale.files.filter(x=>!x.matched),[{name,matched:false,present:true,mismatchReason:'matches-recorded-shipped'}])
    assert.deepEqual(readFileSync(p),old)
    assert.doesNotMatch(JSON.stringify(stale),new RegExp(sha(old)))
    ensureHomeFiles(root,dir)
    assert.equal(mcpIntegrity({stateDir:dir,pluginDir:root}).matched,true)
    assert.deepEqual(readFileSync(p),approved)
    // An actual edit must still be preserved, and cannot be executed.
    const edited=Buffer.from('# user edit\n');writeFileSync(p,edited)
    assert.equal(mcpIntegrity({stateDir:dir,pluginDir:root}).files.find(x=>x.name===name).mismatchReason,'unverified-local-copy')
    ensureHomeFiles(root,dir);assert.deepEqual(readFileSync(p),edited)
    assert.deepEqual(readFileSync(p+'.new'),approved)
    assert.equal(mcpIntegrity({stateDir:dir,pluginDir:root}).matched,false)
    rmSync(p);assert.equal(mcpIntegrity({stateDir:dir,pluginDir:root}).files.find(x=>x.name===name).mismatchReason,'missing')
  })
})
