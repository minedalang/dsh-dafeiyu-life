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
  assert.match(ps, /\[string\[\]\]\$regressionPythonFiles = @\(\)/)
  assert.match(ps, /\$regressionPythonFiles = \(ConvertFrom-Json -InputObject/)
  assert.doesNotMatch(ps, /\$regressionPythonFiles = @\(.*ConvertFrom-Json/)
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


// Exercise the actual PowerShell parser and production dispatch branch on Windows.
// The native-step fixture captures arguments instead of running the entire suite.
if (process.platform === 'win32') {
  test('Windows PowerShell 5.1 dispatches one exact Python discovery pattern per step', () => {
    const ps = read('run-tests.ps1')
    const start = ps.indexOf('# Validate the exact regression Python plan')
    const end = ps.indexOf('# Locate Python.', start)
    assert.ok(start >= 0 && end > start)
    const plan = ps.slice(start, end)
    const dispatch = ps.match(/\} elseif \(\$Mode -eq 'regression'\) \{\s*(foreach \(\$pattern in \$regressionPythonFiles\)[\s\S]*?)\n    \} elseif \(\$Mode -eq 'full'\)/)
    assert.ok(dispatch, 'production regression dispatch branch must exist')
    const quote = value => "'" + value.replaceAll("'", "''") + "'"
    const extra = 'test_v282_dev18_official_dynamic_stream.py'
    for (const requested of [[], [extra, pythonPreflight[0], pythonCore[0], extra]]) {
      const code = `
$ErrorActionPreference = 'Stop'
$Mode = 'regression'
$nodePath = ${quote(process.execPath)}
[string[]]$PythonTests = @(${requested.map(quote).join(',')})
${plan}
$pythonPath = 'fixture-python'
$pythonArgsPrefix = @()
$script:observed = @()
function Invoke-NativeStep {
    param([string]$Name, [string]$FilePath, [string[]]$Arguments)
    $script:observed += ,$Arguments
}
${dispatch[1]}
Write-Output ('PROFILE_ARGS:' + (ConvertTo-Json -InputObject $script:observed -Depth 4 -Compress))
`
      const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(code, 'utf16le').toString('base64')], { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 30000 })
      assert.ifError(result.error)
      assert.equal(result.status, 0, result.stdout + result.stderr)
      const marker = result.stdout.split(/\r?\n/).find(line => line.startsWith('PROFILE_ARGS:'))
      assert.ok(marker, result.stdout)
      const expected = [...pythonCore, ...(requested.length ? [extra] : [])]
      assert.deepEqual(JSON.parse(marker.slice('PROFILE_ARGS:'.length)), expected.map(name => ['-m', 'unittest', 'discover', '-s', 'test', '-p', name]))
    }
  })
}
