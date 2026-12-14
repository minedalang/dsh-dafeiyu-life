// Developer-only test selection. This is not an impact oracle or a release gate.
import { readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
export const pythonPreflight = Object.freeze([
  'test_v271_subtitle_visual_evidence.py',
  'test_v271_three_phase_outbound_gate.py',
])
export const pythonCore = Object.freeze([
  'test_dev37_episode_comment_review.py',
  'test_v271_dev11_unified_comment_quota.py',
])

// The two preflight files run before Node in run-tests.ps1. Return only
// the remaining exact files; mandatory tests are never silently dropped.
export function regressionPythonFiles(testDir, requested = []) {
  const current = new Set(readdirSync(testDir, { withFileTypes: true })
    .filter(entry => entry.isFile() && /^test[A-Za-z0-9_-]*\.py$/.test(entry.name))
    .map(entry => entry.name))
  const selected = [...new Set([...pythonPreflight, ...pythonCore, ...requested])]
  for (const name of selected) {
    if (!current.has(name)) throw Error('Unknown or missing exact Python test file: ' + name)
  }
  return selected.filter(name => !pythonPreflight.includes(name))
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv[2] !== 'regression') throw Error('Usage: node scripts/test-profile.mjs regression [test_name.py ...]')
    console.log(JSON.stringify(regressionPythonFiles(join(root, 'test'), process.argv.slice(3))))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
