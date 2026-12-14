import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {validateCatalog, impactedTests} from '../scripts/test-governance.mjs';

const catalogPath='test/governance/catalog.json';
function fixture(run) {
 const root=mkdtempSync(join(tmpdir(),'fish-test-governance-'));
 try {
   mkdirSync(join(root,'test/governance'),{recursive:true});
   mkdirSync(join(root,'test/legacy'),{recursive:true});
   writeFileSync(join(root,'test','security-gate.test.mjs'),'// protected security behavior\n');
   writeFileSync(join(root,'test','feature.test.mjs'),"import '../lib/action.mjs'\n");
   writeFileSync(join(root,'test','test_security.py'),'# protected Python test\n');
   writeFileSync(join(root,'test/legacy','old-snapshot.test.mjs'),'// v1 snapshot\n');
   const c={schemaVersion:1,baselinePython:['test_security.py'],registeredPython:{},pythonProtected:['test_security.py'],retiredAssertions:[],baselineActive:['security-gate.test.mjs'],registeredActive:{'feature.test.mjs':{owner:'feature',kind:'behavior',intent:'Verify current user-visible product behavior.'}},protected:['security-gate.test.mjs'],archived:{'old-snapshot.test.mjs':{reason:'Only asserted the old release identity.',replacement:'The current release is asserted in current version contracts.',date:'2026-11-01'}}};
   writeFileSync(join(root,catalogPath),JSON.stringify(c,null,2));
   return run(root,c);
 } finally {rmSync(root,{recursive:true,force:true})}
}

test('native discovery accepts new tests but refuses missing safety anchors, without hiding current failures',()=>fixture((root,c)=>{
 assert.equal(validateCatalog(root).ok,true);
 writeFileSync(join(root,'test','unreviewed.test.mjs'),'// new\n');
 writeFileSync(join(root,'test','test_new.py'),'# new\n');
 assert.equal(validateCatalog(root).ok,true);
 assert.equal(validateCatalog(root).stats.active,3);assert.equal(validateCatalog(root).stats.python,2);
 rmSync(join(root,'test','unreviewed.test.mjs'));
 rmSync(join(root,'test','security-gate.test.mjs'));
 assert.match(validateCatalog(root).errors.join('\n'),/Protected security\/architecture/);
 rmSync(join(root,'test','test_security.py'));
 assert.match(validateCatalog(root).errors.join('\n'),/Protected Python safety test missing/);
}));

test('archiving must contain evidence, replacement coverage, and no security migration',()=>fixture((root,c)=>{
 c.archived['old-snapshot.test.mjs'].reason='';
 writeFileSync(join(root,catalogPath),JSON.stringify(c));
 assert.match(validateCatalog(root).errors.join('\n'),/requires reason/);
 c.archived['old-snapshot.test.mjs'].reason='Old release id differs from present published version.';
 c.archived['security-gate.test.mjs']={reason:'Old',replacement:'none',date:'2026-11-01'};
 writeFileSync(join(root,catalogPath),JSON.stringify(c));
 assert.match(validateCatalog(root).errors.join('\n'),/Cannot archive protected test/);
}));

test('retired assertion history allows only a chain ending in a present assertion',()=>fixture((root,c)=>{
 const first={file:'feature.test.mjs',oldCheck:'// obsolete invariant',newCheck:'// previous verified contract',reason:'The first check was rewritten to preserve behavior.',date:'2026-11-01'};
 const next={file:'feature.test.mjs',oldCheck:first.newCheck,newCheck:'// current verified contract',reason:'The second check replaces the first while retaining safety coverage.',date:'2026-11-19'};
 c.retiredAssertions=[first,next];
 writeFileSync(join(root,'test/feature.test.mjs'),'// current verified contract\n');
 writeFileSync(join(root,catalogPath),JSON.stringify(c));
 assert.equal(validateCatalog(root).ok,true);
 c.retiredAssertions=[first];
 writeFileSync(join(root,catalogPath),JSON.stringify(c));
 assert.match(validateCatalog(root).errors.join(' '),/Retired assertion replacement missing/);
 c.retiredAssertions=[first,next];
 writeFileSync(join(root,'test/feature.test.mjs'),'// unrelated statement\n');
 writeFileSync(join(root,catalogPath),JSON.stringify(c));
 assert.match(validateCatalog(root).errors.join(' '),/Retired assertion replacement missing/);
}));

test('impact report detects changed implementation references without requiring a commit',()=>fixture((root)=>{
 const report=impactedTests(root,['lib/action.mjs','docs/release/notes.md']);
 assert.deepEqual(report.changed,['lib/action.mjs']);
 assert.deepEqual(report.candidates.map(x=>x.test),['feature.test.mjs']);
}));

// Working-tree newline conversion is not a retirement or a new assertion.
test('retired assertion audit is identical for LF and Windows CRLF checkouts',()=>fixture((root,c)=>{
 const oldCheck='// obsolete line one\n// obsolete line two', newCheck='// current line one\n// current line two';
 c.retiredAssertions=[{file:'feature.test.mjs',oldCheck,newCheck,reason:'The old assertion is replaced with current equivalent coverage.',date:'2026-12-13'}];
 writeFileSync(join(root,catalogPath),JSON.stringify(c));
 const file=join(root,'test/feature.test.mjs');
 for(const newline of ['\n','\r\n']){
  writeFileSync(file,newCheck.replaceAll('\n',newline)+newline);
  assert.equal(validateCatalog(root).ok,true);
  writeFileSync(file,[oldCheck,newCheck].join('\n').replaceAll('\n',newline)+newline);
  assert.match(validateCatalog(root).errors.join(' '),/Retired assertion still active/);
  writeFileSync(file,'// unrelated'+newline);
  assert.match(validateCatalog(root).errors.join(' '),/Retired assertion replacement missing/);
 }
}));
