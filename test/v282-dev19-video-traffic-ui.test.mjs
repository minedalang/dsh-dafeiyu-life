import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const root=new URL('../',import.meta.url);
const read=path=>readFileSync(new URL(path,root),'utf8');

test('quota screen reads measured Python ledger, never estimates total bandwidth',()=>{
  const html=read('lib/management-console.html');
  const client=read('lib/management-console.js');
  const host=read('index.js');
  assert.match(html,/次数与额度/);
  assert.match(html,/并非每日流量上限/);
  assert.match(client,/每条 Episode 共享上限/);
  assert.match(html,/不含历史旧版、Whisper 音频和其他 B站请求/);
  assert.match(client,/request\('\/video-vision-traffic',undefined, \{pageScope\}\)/);
  assert.match(client,/视频视觉流量 · 今日/);
  assert.match(client,/视频视觉流量 · 累计/);
  assert.match(client,/traffic\.categories/);
  assert.match(host,/path === '\/api\/bili-duty\/video-vision-traffic'/);
  assert.match(host,/lib','video_traffic\.py'/);
  assert.doesNotMatch(host,/traffic.*secret|traffic.*Cookie/);
});

test('video traffic script is deployed and deployment consistency is guarded',async()=>{
  const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {fileURLToPath}=await import('node:url')
  const {ensureHomeFiles}=await import('../lib/state.mjs');const {mcpIntegrity}=await import('../lib/mcp-reviewed-repair.mjs')
  const pluginDir=fileURLToPath(root),stateDir=mkdtempSync(join(tmpdir(),'traffic-integrity-'))
  try{
    ensureHomeFiles(pluginDir,stateDir)
    assert.equal(mcpIntegrity({stateDir,pluginDir}).matched,true)
    assert.equal(readFileSync(join(stateDir,'video_traffic.py'),'utf8'),read('lib/video_traffic.py'))
    writeFileSync(join(stateDir,'video_traffic.py'),'# changed fixture')
    const mismatch=mcpIntegrity({stateDir,pluginDir});assert.equal(mismatch.matched,false)
    assert.equal(mismatch.files.find(f=>f.name==='video_traffic.py').matched,false)
    assert.equal(readFileSync(join(stateDir,'video_traffic.py'),'utf8'),'# changed fixture')
    assert.match(read('index.js'),/const integrity=mcpIntegrity\(\{stateDir,pluginDir\}\)\s*if\(integrity\.matched\)return true/)
    assert.match(read('index.js'),/if \(!assertSecureMcp\(\)\) throw new Error/)
  }finally{rmSync(stateDir,{recursive:true,force:true})}
  const python=read('lib/video_traffic.py');
  assert.match(python,/sqlite3\.connect/);
  assert.match(python,/count_bytes/);
  assert.doesNotMatch(python,/bvid|cookie|upsig|url\s*=/i);
});
