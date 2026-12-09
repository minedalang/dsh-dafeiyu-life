import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, chmodSync, rmSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { validateVisionBridgePacket, launchVisionBridge } from './fixtures/retired-headless/dsh-vision-node-bridge.mjs';

const setup = () => {
  const dir=mkdtempSync(join(tmpdir(), 'dsh-vision-bridge-test-'));
  const home=join(dir,'home'), root=join(dir,'desktop');
  mkdirSync(home); mkdirSync(join(root,'resources'),{recursive:true});
  const asar=join(root,'resources','app.asar');mkdirSync(asar,{recursive:true});
  // A shebang pretending to be an .exe only runs on Unix. Copy the actual Node
  // executable to exercise shell:false on both Windows and Unix without DSH.
  const exe=join(root,'DeepSeek Harness.exe');
  copyFileSync(process.execPath,exe);chmodSync(exe,0o755);
  const entry=join(asar,'dsh','node_modules','@deepseek-ai','dsh-desktop-host','lib','cli.js');
  mkdirSync(join(entry,'..'),{recursive:true});
  writeFileSync(entry,'console.log("SAFE_BRIDGE_PROBE_OK")\n');
  const patch=join(home,'vision-proof.yml');writeFileSync(patch,'test');
  const env={BILI_DUTY_HOME:home,BILI_VISION_DSH_WORKDIR:dir};
  const packet={exe,argv:['--expose-internals',entry,'--profile','headless','--patch',patch,'--dump-config'],cwd:home,timeoutMs:15000};
  return {dir,home,exe,entry,patch,env,packet};
};

test('Node bridge accepts only trusted Desktop Host + headless/patch', () => {
  const s=setup();
  try {
    assert.equal(validateVisionBridgePacket(s.packet,s.env).argv.at(-1),'--dump-config');
    const malicious = {...s.packet,argv:[...s.packet.argv.slice(0,-1),'--shell']};
    assert.throws(() => validateVisionBridgePacket(malicious,s.env),/bad_operation/);
    assert.throws(() => validateVisionBridgePacket({...s.packet,exe:'/usr/bin/sh'},s.env),/bad_executable/);
    assert.throws(() => validateVisionBridgePacket({...s.packet,cwd:tmpdir()},s.env),/untrusted_workdir/);
    assert.throws(() => validateVisionBridgePacket({...s.packet,argv:[...s.packet.argv,'hello']},s.env),/bad_operation/);
    assert.throws(() => validateVisionBridgePacket({...s.packet,argv:['--expose-internals',s.entry,'--profile','headless','--patch','/tmp/outside.yml','--dump-config']},s.env),/bad_patch/);
  } finally { rmSync(s.dir,{recursive:true,force:true}); }
});

test('Node bridge works without shell and using a fixed, shell-free child command', async () => {
  const s=setup();
  try { assert.equal(await launchVisionBridge(s.packet,{...process.env,...s.env}),0); }
  finally { rmSync(s.dir,{recursive:true,force:true}); }
});

// Exercise the actual CLI stdin protocol, rather than passing a pre-decoded
// JS object straight to launchVisionBridge. A real stream may split a codepoint.
test('CLI bridge preserves UTF-8 split across writes and retains the byte limit', async () => {
  const s=setup();
  try {
    const text='鱼鱼观察星空';
    writeFileSync(s.entry,'console.log(JSON.stringify(process.argv.at(-1)))\n');
    const packet=Buffer.from(JSON.stringify({...s.packet,argv:[...s.packet.argv.slice(0,-1),text]}));
    const split=packet.indexOf(Buffer.from(text))+1;
    assert.ok(split>0);
    const run=async (chunks)=>{
      const child=spawn(process.execPath,[fileURLToPath(new URL('./fixtures/retired-headless/dsh-vision-node-bridge.mjs',import.meta.url))],{env:{...process.env,...s.env},stdio:['pipe','pipe','pipe']});
      const closed=once(child,'close');let stdout='',stderr='';
      child.stdout.setEncoding('utf8');child.stdout.on('data',x=>stdout+=x);
      child.stderr.setEncoding('utf8');child.stderr.on('data',x=>stderr+=x);
      // The oversized case may close stdin before the parent finishes writing.
      child.stdin.on('error',()=>{});
      for (const chunk of chunks.slice(0,-1)) {
        child.stdin.write(chunk);await new Promise(r=>setTimeout(r,100));
      }
      child.stdin.end(chunks.at(-1));
      const [code]=await closed;
      return {code,stdout,stderr};
    };
    const valid=await run([packet.subarray(0,split),packet.subarray(split)]);
    assert.equal(valid.code,0,valid.stderr);
    assert.equal(JSON.parse(valid.stdout.trim()),text);
    const oversized=await run([Buffer.alloc(65001,0x20)]);
    assert.equal(oversized.code,126);
    assert.equal(oversized.stdout,'');
  } finally {rmSync(s.dir,{recursive:true,force:true});}
});
