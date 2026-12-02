import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))

test('正式版与后续 dev 开发版都遵循 SemVer 并与锁文件、README 同步', () => {
  assert.match(pkg.version, /^2\.8\.(?:0|1|2|3)(?:-dev\.[0-9A-Za-z.-]+)?$/)
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  const readme = read('README.md')
  assert.match(readme, /一个 Life/)
  if (pkg.version.startsWith('2.8.0-dev.')) {
    assert.match(read('docs/release/archive/RELEASE_NOTES_v2.8.0.md'), /开发预览提醒|正式发布前/)
    assert.match(read('CHANGELOG.md'), new RegExp('2\\.8\\.0-dev\\.16'))
    assert.ok(pkg.files.includes('docs/release/archive/RELEASE_NOTES_v2.8.0.md'))
  } else if (pkg.version === '2.8.0') {
    assert.match(read('CHANGELOG.md'), /^## \[2\.8\.0\] · 正式版/m)
    assert.match(read('docs/release/archive/RELEASE_NOTES_v2.8.0.md'), /^# 大肥鱼 2\.8\.0 · 正式版更新说明/m)
    assert.doesNotMatch(readme,/关于当前.*预览版/)
    assert.ok(pkg.files.includes('docs/release/archive/RELEASE_NOTES_v2.8.0.md'))
  } else if (pkg.version.startsWith('2.8.1-dev.')) {
    assert.match(readme, /当前开发(?:分支|基线).*2\.8\.1-dev/)
    assert.match(read('CHANGELOG.md'), new RegExp('^## '+pkg.version.replaceAll('.', '\\.'), 'm'))
    assert.match(read('docs/architecture/2.8.1-video-perception-dev3b6.md'), /正式版门禁（尚未完成）/)
  } else if (pkg.version.startsWith('2.7.1-dev.')) {
    assert.match(readme, /当前开发预览：\*\*`2\.7\.1-dev\.[1-9]\d*`/)
    assert.match(read('CHANGELOG.md'), /^## \[2\.7\.1-dev\.[1-9]\d*\]/m)
    assert.match(read('docs/release/archive/RELEASE_NOTES_v2.7.1.md'), /开发预览，尚未发布/)
    assert.ok(pkg.files.includes('docs/release/archive/RELEASE_NOTES_v2.7.1.md'))
  } else if (pkg.version.startsWith('2.7.0-dev.')) {
    assert.match(readme, /开发预览，尚未正式发布/)
    assert.match(read('CHANGELOG.md'), new RegExp(`^## \\[${pkg.version.replaceAll('.', '\\.')}\\]`, 'm'))
    assert.match(read('docs/release/archive/RELEASE_NOTES_v2.7.0.md'), /开发预览，尚未发布/)
    assert.ok(pkg.files.includes('docs/release/archive/RELEASE_NOTES_v2.7.0.md'))
  } else if (pkg.version === '2.7.0') {
    assert.match(readme, /^当前版本：\*\*`2\.7\.0`\*\*/m)
    assert.doesNotMatch(readme, /^当前开发版本：|开发预览，尚未正式发布/m)
    assert.match(read('CHANGELOG.md'), /^## \[2\.7\.0\] · 正式版/m)
    assert.match(read('docs/release/archive/RELEASE_NOTES_v2.7.0.md'), /^# 大肥鱼 2\.7\.0 · 正式版/m)
    assert.doesNotMatch(read('docs/release/archive/RELEASE_NOTES_v2.7.0.md'), /开发预览，尚未发布/)
    assert.ok(pkg.files.includes('docs/release/archive/RELEASE_NOTES_v2.7.0.md'))
  } else if (pkg.version === '2.8.2') {
    assert.match(readme,/当前版本源码：2\.8\.2/);
    assert.match(read('CHANGELOG.md'),/^## \[2\.8\.2\] · 视频感知体验优化/m);
    assert.ok(pkg.files.includes('docs/release/RELEASE_NOTES_v2.8.2.md'));
    assert.doesNotMatch(readme,/尚未正式发布|开发预览/);
  } else if (pkg.version === '2.8.3') {
    assert.match(readme,/当前版本源码：2\.8\.3/);
    assert.match(read('CHANGELOG.md'),/^## \[2\.8\.3\] · 让经历成为记忆/m);
    assert.match(read('docs/release/2.8.3-release-checklist.md'),/状态：releaseReady:true/);
    assert.doesNotMatch(readme,/尚未正式发布|开发预览/);
  } else if (pkg.version.startsWith('2.8.3-dev.')) {
    assert.match(readme,new RegExp('当前版本源码：'+pkg.version.replaceAll('.', '\\.')))
    assert.match(readme,/尚未正式发布/)
    assert.match(read('CHANGELOG.md'),new RegExp('^## '+pkg.version.replaceAll('.', '\\.'),'m'))
  } else if (pkg.version.startsWith('2.8.2-dev.')) {
    assert.match(readme,new RegExp('当前版本源码：'+pkg.version.replaceAll('.', '\\.')))
    assert.match(readme,new RegExp(pkg.version.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')))
    assert.match(read('CHANGELOG.md'),new RegExp('^## '+pkg.version.replaceAll('.', '\\.'),'m'))
  } else if (pkg.version.includes('-dev.')) {
    assert.match(readme, /尚未正式发布/)
    assert.match(read('CHANGELOG.md'), new RegExp(`^## \\[${pkg.version.replaceAll('.', '\\.')}\\]`, 'm'))
    assert.match(read('docs/release/archive/RELEASE_NOTES_v2.6.2.md'), /开发预览，尚未发布/)
  } else {
    assert.doesNotMatch(readme, /^当前开发版本：/m)
    assert.doesNotMatch(read('docs/release/archive/RELEASE_NOTES_v2.6.2.md'), /开发预览，尚未发布/)
  }
})

test('Tag 发行流水线强制全量测试并将开发版和稳定版严格分开', () => {
  const workflow = read('.github/workflows/release.yml')
  assert.match(workflow, /GITHUB_REF_NAME.*package\.json/)
  assert.match(workflow, /node --test[^\n]* test\/\*\.test\.mjs/)
  assert.match(workflow, /python -m unittest discover -s test/)
  assert.match(workflow, /node selfcheck\.mjs/)
  assert.match(workflow, /git merge-base --is-ancestor/)
  assert.match(workflow, /prerelease:/)
  assert.match(workflow, /make_latest:/)
  assert.doesNotMatch(workflow, /(?:^|\n)\s+npm publish\s/m)
})


test('2.8.3 current docs and release scope are included in npm and aligned with candidate status',()=>{
 if(!pkg.version.startsWith('2.8.3'))return;
 for(const name of ['docs/release/RELEASE_NOTES_v2.8.3.md','docs/release/2.8.3-user-upgrade-guide.md','docs/release/2.8.3-publish-commands.md','docs/release/2.8.3-release-checklist.md']){assert.ok(pkg.files.includes(name),name);assert.ok(read(name).includes('2.8.3'));}
 assert.ok(pkg.files.includes('docs/architecture'));assert.match(read('docs/README.md'),/2\.8\.3-current-architecture\.md/);
 assert.match(read('docs/release/RELEASE_NOTES_v2.8.3.md'),/^# 大肥鱼 2\.8\.3 · 正式版功能说明/m);
 if(pkg.version.includes('-dev.'))assert.match(read('docs/release/2.8.3-release-checklist.md'),/状态：releaseReady:false/);
})

// Run the actual Node reporter in a child process, including intentional failures.
test('CI uses full native Node regression with compact failure reporting and retained TAP',()=>{
 for(const path of ['.github/workflows/ci.yml','.github/workflows/release.yml']){
   const workflow=read(path);
   assert.match(workflow,/node --test[^\n]*--test-reporter=\.\/scripts\/ci-test-reporter\.mjs[^\n]*--test-reporter=tap[^\n]*test\/\*\.test\.mjs/);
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
