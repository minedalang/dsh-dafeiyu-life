import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { regressionPythonFiles, pythonCore, pythonPreflight } from '../scripts/test-profile.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const read = name => readFileSync(join(root, name), 'utf8')

test('regression Python plan retains all mandatory files and deduplicates exact additions', t => {
  const dir = mkdtempSync(join(tmpdir(), 'fish-test-profile-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  for (const name of [...pythonPreflight, ...pythonCore, 'test_extra.py']) writeFileSync(join(dir, name), '')
  assert.deepEqual(regressionPythonFiles(dir), [...pythonCore])
  assert.deepEqual(regressionPythonFiles(dir, ['test_extra.py', pythonPreflight[0], pythonCore[0], 'test_extra.py']), [...pythonCore, 'test_extra.py'])
  for (const name of ['test_missing.py', 'test*.py', '../test_extra.py', 'TEST_EXTRA.py', 'test_extra.py\n', '']) {
    assert.throws(() => regressionPythonFiles(dir, [name]), /Unknown or missing/)
  }
  rmSync(join(dir, pythonPreflight[0]))
  assert.throws(() => regressionPythonFiles(dir), /Unknown or missing/)
})

test('actual selector CLI rejects missing files and does not auto-expand glob patterns', () => {
  const run = (...args) => spawnSync(process.execPath, ['scripts/test-profile.mjs', ...args], { cwd: root, encoding: 'utf8', windowsHide: true })
  const good = run('regression', pythonPreflight[0], pythonCore[0])
  assert.equal(good.status, 0, good.stderr)
  assert.deepEqual(JSON.parse(good.stdout), [...pythonCore])
  for (const args of [['regression', 'test*.py'], ['regression', 'test_no_such_file.py'], ['full']]) {
    const bad = run(...args)
    assert.equal(bad.status, 1)
    assert.equal(bad.stdout, '')
  }
})

test('Windows regression keeps native discovery and full remains unfiltered in Windows and CI', () => {
  const ps = read('run-tests.ps1'), bat = read('run-tests.bat')
  assert.match(ps, /ValidateSet\('quick','regression','full','legacy'\)/)
  assert.match(ps, /\$Mode -ne 'regression' -and \$PythonTests\.Count -gt 0/)
  assert.match(ps, /scripts\/test-profile\.mjs' 'regression' @PythonTests/)
  assert.ok(ps.indexOf('scripts/test-profile.mjs') < ps.indexOf('Python 字幕视觉证据专项（必须通过）'))
  assert.match(ps, /else \{\s*\$testFiles = @\(\$allCurrentFiles\)/)
  assert.match(ps, /elseif \(\$Mode -eq 'regression'\) \{\s*foreach \(\$pattern in \$regressionPythonFiles\)/)
  assert.match(ps, /elseif \(\$Mode -eq 'full'\) \{[\s\S]*?'-m', 'unittest', 'discover', '-s', 'test', '-p', 'test\*\.py'/)
  for (const file of [...pythonPreflight, ...pythonCore]) assert.ok(ps.includes(file))
  assert.match(ps, /\$global:LASTEXITCODE = \$null[\s\S]*?if \(\$null -eq \$exitCode\) \{\s*\$exitCode = 1/)
  assert.match(ps, /\$Mode -eq 'full' -and \$script:SecurityFixtureSkipped/)
  assert.match(bat, /if \/I "%~1"=="regression" set "TEST_MODE=regression"/)
  assert.match(bat, /Python full suite was NOT RUN/)
  for (const file of ['.github/workflows/ci.yml', '.github/workflows/release.yml']) {
    const yaml = read(file)
    assert.match(yaml, /node --test[^\n]*test\/\*\.test\.mjs/)
    assert.match(yaml, /python -m unittest discover -s test -p 'test\*\.py'/)
    assert.doesNotMatch(yaml, /continue-on-error: true/)
  }
})
