import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import {validatePackageIdentity,validateRelease} from '../scripts/check-release.mjs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))

test('manifest identity is version-independent, including future release cycles',()=>{
 validatePackageIdentity(pkg,lock);
 for(const version of ['2.8.4-dev.1','2.9.0','3.0.0-rc.1']){
  const p={...pkg,version},l={version,packages:{'':{version}}};
  assert.doesNotThrow(()=>validatePackageIdentity(p,l));
  assert.throws(()=>validatePackageIdentity(p,{...l,version:'0.0.1'}),/versions differ/);
 }
 assert.throws(()=>validatePackageIdentity({...pkg,version:'2.08.4'},lock),/Invalid/);
});

test('Tag 发行流水线强制全量测试并将开发版和稳定版严格分开', () => {
  const workflow = read('.github/workflows/release.yml')
  assert.match(workflow, /node scripts\/check-release\.mjs "\$GITHUB_REF_NAME"/)
  assert.match(workflow, /node --test[^\n]* test\/\*\.test\.mjs/)
  assert.match(workflow, /python -m unittest discover -s test/)
  assert.match(workflow, /node selfcheck\.mjs/)
  assert.match(workflow, /git merge-base --is-ancestor/)
  assert.match(workflow, /prerelease:/)
  assert.match(workflow, /make_latest:/)
  assert.doesNotMatch(workflow, /(?:^|\n)\s+npm publish\s/m)
})


test('release checks validate release material and identity without a manual acceptance switch',()=>{
 const version='2.9.0',base='docs/release/';
 const p={...pkg,version,files:['docs/release']},l={version,packages:{'':{version}}};
 const notes=base+'RELEASE_NOTES_v2.9.0.md',checklist=base+'2.9.0-release-checklist.md';
 const files={'README.md':'最近正式版：2.9.0','CHANGELOG.md':'## [2.9.0]',[notes]:'# New release',[checklist]:'- [ ] Record real-machine results',[base+'2.9.0-user-upgrade-guide.md']:'Upgrade',[base+'2.9.0-publish-commands.md']:'Publish'};
 const readFixture=name=>{if(!(name in files))throw Error('missing '+name);return files[name]};
 assert.doesNotThrow(()=>validateRelease(p,l,'v2.9.0',readFixture));
 assert.throws(()=>validateRelease(p,l,'v2.8.3',readFixture),/tag must equal/);
 assert.throws(()=>validateRelease(p,{...l,version:'2.8.3'},'v2.9.0',readFixture),/versions differ/);
 assert.throws(()=>validateRelease({...p,files:[]},l,'v2.9.0',readFixture),/not packaged/);
 for(const state of ['**状态：releaseReady:false。**','**状态：releaseReady:true。**']){
  files[checklist]=state;
  assert.doesNotThrow(()=>validateRelease(p,l,'v2.9.0',readFixture));
 }
 files[checklist]='  ';
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/Empty release material/);
 delete files[checklist];
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/missing/);
 files[checklist]='- [ ] Record real-machine results';
 files['README.md']='最近正式版：2.8.3';
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/latest stable/);
 files['README.md']='最近正式版：2.9.0；当前开发版本：2.9.0-dev.1';
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/README still identifies a preview/);
 files['README.md']='最近正式版：2.9.0';
 files[notes]='开发预览提醒';
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/notes still identify a preview/);
 files[notes]='# New release';files['CHANGELOG.md']='## [2.8.3]';
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/changelog entry missing/);
 files['CHANGELOG.md']='## [2.9.0]';delete files[notes];
 assert.throws(()=>validateRelease(p,l,'v2.9.0',readFixture),/missing/);
 const dev='2.9.0-dev.1';assert.doesNotThrow(()=>validateRelease({...p,version:dev},{version:dev,packages:{'':{version:dev}}},'v'+dev,()=>{throw Error('no release docs yet')}));
});

// Run the actual Node reporter in a child process, including intentional failures.
test('CI uses full native Node regression with compact failure reporting and retained TAP',()=>{
 for(const path of ['.github/workflows/ci.yml','.github/workflows/release.yml']){
   const workflow=read(path);
   assert.match(workflow,/node --test[^\n]*--test-reporter=\.\/scripts\/ci-test-reporter\.mjs[^\n]*--test-reporter=tap[^\n]*test\/\*\.test\.mjs/);
   assert.match(workflow,/node --test --test-concurrency=2 /);
   // Keep the Node 22 compatibility setup, and use the upstream-fixed LTS
   // only for the native test runner. No change to file discovery or isolation.
   const fullStep=workflow.indexOf('      - name: Full Node');
   const fixed=workflow.indexOf("          node-version: '24.20.0'");
   const restore=workflow.indexOf('      - name: Restore Node 22 for compatibility checks and packaging');
   const python=workflow.indexOf('      - name: Full Python');
   assert.ok(workflow.indexOf("          node-version: '22'") < fixed && fixed >= 0);
   assert.ok(fixed < fullStep && fullStep < restore && restore < python);
   assert.match(workflow.slice(restore,python),/node-version: '22'/);
   assert.doesNotMatch(workflow,/--test-(?:skip-pattern|name-pattern|isolation=none)|--experimental-test-isolation=none/);
   assert.match(workflow,/--test-reporter-destination=stdout --test-reporter-destination=test-results\/node-full\.tap/);
   assert.match(workflow,/if: \$\{\{ always\(\) \}\}[\s\S]*?uses: actions\/upload-artifact@v4[\s\S]*?path: test-results\/node-full\.tap/);
   assert.doesNotMatch(workflow,/continue-on-error: true/);
 }
});


test('compact CI reporter exposes real failures, summary, raw TAP and original exit status',()=>{
 const dir=mkdtempSync(join(tmpdir(),'dsh ci reporter-'));
 try {
  // Use the exact workflow module specifier. Windows drive-letter paths are
  // not ESM import specifiers (Node treats the drive letter as a URL scheme).
  const cwd=fileURLToPath(new URL('../',import.meta.url));
  const reporter='./scripts/ci-test-reporter.mjs';
  const env={...process.env,GITHUB_ACTIONS:'true',GITHUB_STEP_SUMMARY:join(dir,'summary.md')};
  delete env.NODE_TEST_CONTEXT;
  const run=(name,body,expectedStatus)=>{
   const fixture=join(dir,name+'.mjs'),tap=join(dir,name+'.tap');
   writeFileSync(fixture,body);writeFileSync(env.GITHUB_STEP_SUMMARY,'');
   const result=spawnSync(process.execPath,['--test','--test-reporter='+reporter,'--test-reporter=tap','--test-reporter-destination=stdout','--test-reporter-destination='+tap,fixture],{cwd,env,encoding:'utf8',timeout:15000});
   const diagnostic=`${name}: Node ${process.version} on ${process.platform}; status=${result.status}; signal=${result.signal}\n${result.error || ''}\n${result.stderr || ''}\n${result.stdout || ''}`;
   assert.equal(result.error,undefined,diagnostic);
   assert.equal(result.status,expectedStatus,diagnostic);
   return {...result,tap:readFileSync(tap,'utf8'),summary:readFileSync(env.GITHUB_STEP_SUMMARY,'utf8')};
  };
  const prefix="import test from 'node:test'; import assert from 'node:assert/strict';";
  const fail=run('mixed',prefix+"test('passing noise',()=>{});test('first failure',()=>assert.equal(1,2));test('parent suite',async t=>{await t.test('second failure',()=>{throw Error('distinct error')})});",1);
  assert.equal(fail.status,1);assert.match(fail.stdout,/first failure/);assert.match(fail.stdout,/second failure/);assert.match(fail.stdout,/distinct error/);assert.match(fail.stdout,/::error /);assert.doesNotMatch(fail.stdout,/passing noise|FAIL [^\n]*parent suite/);
  assert.match(fail.summary,/first failure/);assert.match(fail.summary,/second failure/);assert.match(fail.summary,/Failed: 3/);assert.match(fail.tap,/passing noise/);assert.match(fail.tap,/not ok/);
  const pass=run('pass',prefix+"test('passing noise',()=>{});",0);
  assert.equal(pass.status,0);assert.match(pass.stdout,/Passed: 1/);assert.doesNotMatch(pass.stdout,/passing noise|::error /);assert.match(pass.summary,/✅ Passed/);assert.match(pass.tap,/passing noise/);
  const crash=run('crash',"throw Error('startup failure');",1);
  assert.equal(crash.status,1);assert.match(crash.stdout,/FAIL/);assert.match(crash.stdout,/startup failure/);assert.match(crash.summary,/startup failure/);assert.match(crash.summary,/Failed: 1/);assert.match(crash.tap,/startup failure/);
 } finally {rmSync(dir,{recursive:true,force:true});}
});

import {renderGitHubReleaseNotes} from '../scripts/render-github-release-notes.mjs'

test('historical real Release body is rendered against the tag, not main, and repository source remains relative',()=>{
 const noteFile='docs/release/RELEASE_NOTES_v2.8.6.md',source=read(noteFile),tag='v2.8.6-dev.1',repository='minedalang/dsh-dafeiyu-life'
 const result=renderGitHubReleaseNotes(source,{noteFile,tag,repository})
 assert.match(result,/https:\/\/raw\.githubusercontent\.com\/minedalang\/dsh-dafeiyu-life\/v2\.8\.6-dev\.1\/assets\/go-guide\/manage-guide\.jpg/)
 assert.match(result,/https:\/\/github\.com\/minedalang\/dsh-dafeiyu-life\/blob\/v2\.8\.6-dev\.1\/docs\/ROADMAP\.md/)
 assert.doesNotMatch(result,/\]\(\.\.\/|\/blob\/main\//)
 assert.equal(read(noteFile),source);assert.match(source,/\]\(\.\.\/\.\.\/assets\/go-guide\/manage-guide\.jpg\)/)
 const workflow=read('.github/workflows/release.yml');assert.match(workflow,/node scripts\/render-github-release-notes\.mjs "\$note_file" "\$GITHUB_REF_NAME" "\$GITHUB_REPOSITORY" "\$rendered"/);assert.match(workflow,/body_path=\$rendered/)
})

test('Release renderer preserves code, outside URLs, anchors and titles; resolves encoded names, directories and fragments',()=>{
 const opts={noteFile:'docs/release/notes.md',tag:'v2.8.7-dev.1',repository:'owner/repo',exists:x=>['docs/my file.md','docs/dir','assets/图.jpg'].includes(x),isDirectory:x=>x==='docs/dir'}
 const source='[doc](../my%20file.md#hello "title") ![image](../../assets/图.jpg) [dir](../dir) [external](https://example.org/a) [anchor](#here) `![code](x)`\n```md\n![example](does-not-exist)\n```\n'
 const result=renderGitHubReleaseNotes(source,opts)
 assert.match(result,/blob\/v2\.8\.7-dev\.1\/docs\/my%20file\.md#hello "title"/);assert.match(result,/tree\/v2\.8\.7-dev\.1\/docs\/dir/);assert.match(result,/raw\.githubusercontent\.com\/owner\/repo\/v2\.8\.7-dev\.1\/assets\/%E5%9B%BE\.jpg/)
 assert.ok(result.includes('[external](https://example.org/a) [anchor](#here) `![code](x)`'));assert.ok(result.includes('![example](does-not-exist)'))
 assert.throws(()=>renderGitHubReleaseNotes('[missing](not-found.md)',opts),/Missing repository Release reference/)
})
