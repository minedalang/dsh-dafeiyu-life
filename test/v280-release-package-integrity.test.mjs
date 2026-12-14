import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {validateRelease} from '../scripts/check-release.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const pkg=JSON.parse(readFileSync(resolve(root,'package.json'),'utf8'))
const included=new Set(pkg.files||[])

test('npm package includes linked roadmap and correctly named Windows diagnostic exporter',()=>{
  assert.ok(included.has('docs/ROADMAP.md'),'README future roadmap must be shipped')
  assert.ok(included.has('tools/导出B站日志.bat'),'Windows diagnostic exporter must be packaged')
  assert.match(readFileSync(resolve(root,'README.md'),'utf8'),/\]\(docs\/ROADMAP\.md\)/)
  const bats=readdirSync(resolve(root,'tools')).filter(name=>name.endsWith('.bat'))
  assert.ok(bats.includes('导出B站日志.bat'),'existing diagnostic exporter must remain available')
  const bat=readFileSync(resolve(root,'tools/导出B站日志.bat'))
  assert.equal(bat.subarray(0,11).toString('ascii'),'@echo off\r\n')
  assert.equal(bat.subarray(0,3).equals(Buffer.from([0xef,0xbb,0xbf])),false)
  assert.match(bat.toString('utf8'),/diagnostic-coverage/i)
})

test('official release uses the same explicit guard for every version',()=>{
  const workflow=readFileSync(resolve(root,'.github/workflows/release.yml'),'utf8');
  assert.match(workflow,/node scripts\/check-release\.mjs "\$GITHUB_REF_NAME"/);
  assert.match(workflow,/git merge-base --is-ancestor/);
  const guard=readFileSync(resolve(root,'scripts/check-release.mjs'),'utf8');
  assert.match(guard,/releaseReady:true/);
  assert.match(guard,/Stable release README still identifies a preview build/);
  assert.match(guard,/Stable release notes still identify a preview build/);
});


test('candidate upgrade and memory rescue guide is included in the npm package manifest',()=>{
  const guide='docs/release/2.8.6-user-upgrade-guide.md';
  assert.ok(included.has(guide));
  assert.match(readFileSync(resolve(root,'README.md'),'utf8'),/2\.8\.6-user-upgrade-guide\.md/);
  const text=readFileSync(resolve(root,guide),'utf8');
  assert.match(text,/本指南适用于 2\.8\.6 正式版/);
  assert.match(text,/tools\/migrate-memory\.mjs status/);
});


test('2.8.6 release preparation ships both release notes and publish instructions',()=>{
  for(const file of ['docs/release/RELEASE_NOTES_v2.8.6.md','docs/release/2.8.6-publish-commands.md']){
    assert.ok(included.has(file),file);
    assert.ok(readFileSync(resolve(root,file),'utf8').trim(),file);
  }
});


test('RC guide is shipped and stable release guard follows the unique actual acceptance state',()=>{
 const file='docs/release/2.8.6-rc-acceptance.md';
 assert.ok(included.has(file));
 const guide=readFileSync(resolve(root,file),'utf8');
 for(const marker of ['run-tests.bat full','FULL_EXIT','B09','C01','D05','check-market-handoff.mjs','releaseReady:false'])assert.ok(guide.includes(marker),marker);
 const gate='docs/release/2.8.6-release-checklist.md';
 const read=name=>readFileSync(resolve(root,name),'utf8');
 const states=[...read(gate).matchAll(/^\*\*状态：releaseReady:(true|false)。\*\*$/gm)];
 assert.equal(states.length,1,'exactly one authoritative release acceptance state');
 const lock=JSON.parse(read('package-lock.json'));
 if(pkg.version==='2.8.6'){
   if(states[0][1]==='true')assert.doesNotThrow(()=>validateRelease(pkg,lock,'v2.8.6',read));
   else assert.throws(()=>validateRelease(pkg,lock,'v2.8.6',read),/maintainer acceptance/);
   assert.throws(()=>validateRelease(pkg,lock,'v2.8.6',name=>name===gate?read(name).replace(states[0][0],'**状态：releaseReady:false。**'):read(name)),/maintainer acceptance/);
 }
});


test('current packaged release documents do not link to excluded developer-only ledgers',()=>{
  const docs=['README.md','2.8.6-release-checklist.md','2.8.6-release-scope.md','RELEASE_NOTES_v2.8.6.md','2.8.6-publish-commands.md'].map(f=>'docs/release/'+f);
  const devOnly=['2.8.6-current-status.md','2.8.6-dev22-real-machine-acceptance.md'];
  for(const file of docs){
    assert.ok(included.has(file),file);
    const content=readFileSync(resolve(root,file),'utf8');
    for(const target of devOnly){
      assert.equal(included.has('docs/release/'+target),false,'developer ledger should not enter npm');
      for(const match of content.matchAll(/\]\(([^)]+)\)/g)){
        assert.notEqual(match[1].split('#')[0],target,file+' has a dangling local link');
      }
    }
  }
});
