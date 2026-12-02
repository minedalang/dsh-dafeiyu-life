import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync,copyFileSync,chmodSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {validateStagedCatalog,commitReview} from '../scripts/auto-test-governance.mjs';
import {validateCatalog} from '../scripts/test-governance.mjs';
const run=(dir,...args)=>{
 const r=spawnSync('git',args,{cwd:dir,encoding:'utf8'});
 assert.equal(r.status,0,`git ${args.join(' ')}: ${r.stderr}`);return r.stdout.trim();
};
function sandbox(fn) {
 const root=mkdtempSync(join(tmpdir(),'fish-auto-gov-'));
 try {
  run(root,'init','-q');
  mkdirSync(join(root,'test/governance'),{recursive:true});
  mkdirSync(join(root,'test/legacy'),{recursive:true});
  mkdirSync(join(root,'.githooks'),{recursive:true});
  mkdirSync(join(root,'lib'),{recursive:true});
  writeFileSync(join(root,'test/current-core-tests.txt'),'security-gate.test.mjs\n');
  writeFileSync(join(root,'test/security-gate.test.mjs'),'// security gate\n');
  writeFileSync(join(root,'test/feature.test.mjs'),'// replacement-check\n');
  writeFileSync(join(root,'test/test_vision.py'),'# visual contract\n');
  writeFileSync(join(root,'test/legacy/old-snapshot.test.mjs'),'// historical\n');
  writeFileSync(join(root,'lib/action.mjs'),'export const x = 1;\n');
  const c={schemaVersion:1,baselineActive:['security-gate.test.mjs','feature.test.mjs'],registeredActive:{},baselinePython:['test_vision.py'],registeredPython:{},protected:['security-gate.test.mjs'],pythonProtected:['test_vision.py'],archived:{'old-snapshot.test.mjs':{reason:'This exact legacy API was removed.',replacement:'Current behavior contract remains covered.',date:'2026-11-01'}},retiredAssertions:[]};
  writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
  run(root,'add','.');
  return fn(root,c);
 }finally{rmSync(root,{recursive:true,force:true});}
}
test('new Node and Python tests require no catalog edit or commit hook',()=>sandbox(root=>{
 run(root,'config','--local','core.hooksPath','.githooks');
 run(root,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','base');
 const catalog=readFileSync(join(root,'test/governance/catalog.json'),'utf8');
 writeFileSync(join(root,'test/new-feature.test.mjs'),'// new test');
 writeFileSync(join(root,'test/test_new.py'),'# new Python test');
 run(root,'add','test/new-feature.test.mjs','test/test_new.py');
 assert.equal(validateStagedCatalog(root).ok,true);
 assert.equal(validateCatalog(root,{base:'HEAD'}).ok,true);
 run(root,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','add discovered tests');
 assert.equal(readFileSync(join(root,'test/governance/catalog.json'),'utf8'),catalog);
 run(root,'rm','test/new-feature.test.mjs','test/test_new.py');
 const errors=validateCatalog(root,{base:'HEAD'}).errors.join(' ');
 assert.match(errors,/Active Node test removed/);assert.match(errors,/Active Python test removed/);
}));
test('protected staged tests cannot be removed or archived',()=>sandbox((root,c)=>{
 run(root,'rm','-f','test/security-gate.test.mjs');
 assert.match(validateStagedCatalog(root).errors.join(' '),/Protected security\/architecture test must remain active/);
 writeFileSync(join(root,'test/security-gate.test.mjs'),'// security gate\n');
 run(root,'add','test/security-gate.test.mjs');
 c.archived['security-gate.test.mjs']={reason:'Outdated implementation no longer exists.',replacement:'Current gate still must be independently tested.',date:'2026-11-01'};
 writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
 run(root,'add','test/governance/catalog.json');
 assert.match(validateStagedCatalog(root).errors.join(' '),/Cannot archive protected test/);
}));
test('source-only commits get nonblocking impacted-test advice',()=>sandbox((root)=>{
 // First create an initial commit (fixture has no hook active).
 run(root,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','base');
 writeFileSync(join(root,'lib/action.mjs'),'export const x = 2;\n');
 run(root,'add','lib/action.mjs');
 const result=commitReview(root);
 assert.equal(result.ok,true);
 assert.equal(result.testsUpdated,false);
 assert.deepEqual(result.productionChanged,['lib/action.mjs']);
 assert.equal(result.stagedChecked,false);
}));
test('plain git apply adds tests without a catalog conflict or custom installer',()=>sandbox(root=>{
 run(root,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline');
 writeFileSync(join(root,'test/new-feature.test.mjs'),'// new test\n');
 run(root,'add','test/new-feature.test.mjs');
 const diff=spawnSync('git',['diff','--cached','--binary'],{cwd:root,encoding:'utf8'}).stdout;
 run(root,'rm','-f','test/new-feature.test.mjs');
 const patch=join(root,'feature.patch');writeFileSync(patch,diff);
 run(root,'apply','--check','--index',patch);run(root,'apply','--index',patch);
 assert.equal(validateStagedCatalog(root).ok,true);
 assert.equal(validateCatalog(root,{base:'HEAD'}).ok,true);
 assert.deepEqual(run(root,'diff','--cached','--name-only').split('\n'),['test/new-feature.test.mjs']);
}));
test('staged retired assertion history must be kept and must form a live forward-only chain',()=>sandbox((root,c)=>{
 const first={file:'feature.test.mjs',oldCheck:'// old feature check',newCheck:'// replacement check v1',reason:'First implementation was replaced but feature contract remains covered.',date:'2026-11-01'};
 c.retiredAssertions=[first];
 writeFileSync(join(root,'test/feature.test.mjs'),'// replacement check v1\n');
 writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
 run(root,'add','test/feature.test.mjs','test/governance/catalog.json');
 run(root,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline');

 writeFileSync(join(root,'test/feature.test.mjs'),'// replacement check v2\n');
 const next={file:'feature.test.mjs',oldCheck:first.newCheck,newCheck:'// replacement check v2',reason:'Second implementation replaces the previous check without removing its history.',date:'2026-11-19'};
 c.retiredAssertions=[{...first,newCheck:next.newCheck}];
 writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
 run(root,'add','test/feature.test.mjs','test/governance/catalog.json');
 assert.match(validateStagedCatalog(root).errors.join(' '),/Previous retired-assertion audit record was removed/);

 c.retiredAssertions=[first,next];
 writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
 run(root,'add','test/governance/catalog.json');
 assert.equal(validateStagedCatalog(root).ok,true);

 c.retiredAssertions=[first,{...next,oldCheck:'// disconnected from prior replacement'}];
 writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
 run(root,'add','test/governance/catalog.json');
 assert.match(validateStagedCatalog(root).errors.join(' '),/Retired assertion replacement missing/);
}));

test('a commit cannot erase protected anchors from its catalog',()=>sandbox((root,c)=>{
 run(root,'-c','user.name=fixture','-c','user.email=fixture@example.invalid','commit','-qm','baseline');
 c.protected=[];
 c.pythonProtected=[];
 writeFileSync(join(root,'test/governance/catalog.json'),JSON.stringify(c));
 run(root,'add','test/governance/catalog.json');
 const result=validateStagedCatalog(root);
 assert.equal(result.ok,false);
 assert.match(result.errors.join(' '),/Previously protected Node anchor removed/);
 assert.match(result.errors.join(' '),/Previously protected Python anchor removed/);
}));
