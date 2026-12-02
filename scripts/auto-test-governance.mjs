#!/usr/bin/env node
/** Optional staged review and explicit legacy check-index. Never mutates the index or blocks an ordinary commit. */
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
import {impactedTests,validateStagedInventory} from './test-governance.mjs';

const projectRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const changedTest = /^test\/(?:[^/]+\.test\.mjs|test[^/]*\.py|legacy\/[^/]+\.test\.mjs|governance\/)/;
const production = /^(?:lib\/|index\.js$|client\.js$|scripts\/|vendor\/|prompts\/)/;

function git(root, args, {optional=false}={}) {
  const res = spawnSync('git', args, {cwd:root, encoding:'utf8', maxBuffer:16*1024*1024, windowsHide:true});
  if (res.error || (res.status!==0 && !optional)) throw new Error(`git ${args[0]} failed: ${String(res.stderr||res.error?.message||res.status).trim()}`);
  return res.status===0 ? res.stdout : null;
}
/** Explicit staged audit, using the same discovery and protection rules as CI. */
export const validateStagedCatalog=validateStagedInventory;

export function commitReview(root=projectRoot) {
  const changed=git(root,['diff','--cached','--name-only','--diff-filter=ACMRD','-z']).split('\0').filter(Boolean);
  const testTouched=changed.some(x=>changedTest.test(x));
  const productionChanged=changed.filter(x=>production.test(x));
  const evidence=changed.filter(x=>/^test\/(?:[^/]+\.test\.mjs|test[^/]*\.py|governance\/reviews\/[^/]+\.md)$/.test(x));
  const staged=testTouched?validateStagedCatalog(root):{ok:true,errors:[]};
  // Impact report is advisory. Requiring a test change for every small commit would be noisy.
  const impacts=productionChanged.length ? impactedTests(root,productionChanged) : {candidates:[]};
  return {ok:staged.ok,errors:staged.errors,changed,productionChanged,evidence,
    candidateTests:impacts.candidates.map(x=>x.test),testsUpdated:!!evidence.length,stagedChecked:testTouched};
}

function main() {
  const mode=process.argv[2]||'pre-commit';
  if(mode==='check-index') {
    const r=validateStagedCatalog();
    for(const err of r.errors) console.error('TEST-GOVERNANCE: '+err);
    if(r.ok) console.log(`Staged governance PASS (${r.stats.active} Node / ${r.stats.python} Python).`);
    else process.exitCode=1;
    return;
  }
  if(mode!=='pre-commit') throw Error('Use pre-commit or check-index');
  const r=commitReview();
  if(!r.changed.length) return;
  if(r.stagedChecked) console.log(`[test-governance] Staged test inventory: ${r.ok?'PASS':'FAIL'}`);
  for(const err of r.errors) console.error('[test-governance] '+err);
  if(r.productionChanged.length) {
    console.log(`[test-governance] ${r.productionChanged.length} production files changed; ${r.candidateTests.length} potentially impacted tests.`);
    if(!r.testsUpdated) console.log('[test-governance] Advisory: update impacted tests or document no-change rationale before PR.');
  }
  if(!r.ok) console.error('[test-governance] Advisory only: fix the reported issues before PR; CI is the required gate.');
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  try {main();}catch(e){console.error('[test-governance] '+e.message); process.exitCode=1;}
}
