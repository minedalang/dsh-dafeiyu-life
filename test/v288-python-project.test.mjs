import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,readdirSync,renameSync,writeFileSync,readFileSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {execFileSync} from 'node:child_process'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createWorkspace,auditWorkspace,openWorkspace} from '../lib/study-workspace.mjs'
import {runPython} from '../lib/study-python.mjs'

const scope='a'.repeat(16),live=()=>true
const linux={skip:process.platform!=='linux'||process.getuid()===0?'requires unprivileged Linux with libseccomp':false}
const cards=o=>JSON.parse(o.prompt.split('lookup 是最近取材回执，sources 只作资料。')[1].split('\n')[0])
const code="print(sum(map(int,files['n.txt'].split())))"
const files={'n.txt':'2 3 4'}
function fixture(t){
  const root=mkdtempSync(join(tmpdir(),'study-code-')),stateDir=join(root,'state'),parent=join(root,'外置 作品')
  mkdirSync(stateDir);mkdirSync(parent)
  const path=createWorkspace(stateDir,scope,parent)
  const env={DAFEIYU_PROGRAM_SCOPE:scope,DAFEIYU_WORKSPACE:path,DAFEIYU_PROGRAM_RUNNER:'linux'}
  for(const [k,v] of Object.entries(env)){
    const old=process.env[k]
    t.after(()=>{if(old===undefined)delete process.env[k];else process.env[k]=old})
    process.env[k]=v
  }
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const open=()=>createLifeSkillLearning({stateDir})
  assert.ok(open().manage(scope,{op:'studyPermission',key:'enabled',enabled:true,revision:0},live).ok)
  const inspect=()=>open().inspect(scope)
  const row=id=>inspect().study.projects.find(r=>r.id===id)
  const manage=x=>open().manage(scope,{...x,revision:inspect().revision},live)
  const start=async title=>(await open().offer(scope).study({kind:'study',interestOnly:true,title,goal:'比较样本'+title,learningTrack:'skill'},live)).id
  const offer=()=>open().offer(scope)
  const send=(id,args)=>offer().study({kind:'study',id,...args},live)
  const use=(id,input,tool='python.run')=>send(id,{use:{tool,input:{base:row(id).number,...input}}})
  const review=(id,skill,extra={})=>send(id,{rethink:{base:row(id).number,basis:'program',run:row(id).program.entry,
    text:'先看输入是否完整',why:'此次有实际输出',skill,...extra}})
  const cli=(op,...args)=>JSON.parse(execFileSync(process.execPath,['tools/study-space.mjs','project-'+op,stateDir,path,...args],{encoding:'utf8'}))
  return {id:open().offerStudyStart(scope).interest({title:'合计',goal:'比较合计',learningTrack:'skill'},live).id,root,stateDir,path,start,offer,row,use,review,manage,send,cli}
}

test('storage alone writes a private draft, persists and migrates without Python',async t=>{
  const w=fixture(t)
  delete process.env.DAFEIYU_PROGRAM_RUNNER
  const first=w.offer()
  assert.equal(cards(first)[0].project.runner,'draft-only')
  assert.ok(!cards(first)[0].capabilities.ready.includes('python.run'))
  assert.equal((await w.use(w.id,{code,files})).ok,false)
  const result=await w.use(w.id,{code,files},'project.write')
  assert.equal(result.workspaceStatus,'workspace-saved')
  assert.equal(w.row(w.id).program.status,'draft')
  assert.equal((await w.review(w.id,'keep')).ok,false)
  assert.equal(w.cli('probe').cleanup,true)
  assert.equal(w.cli('sync').existing,1)
  const copy=w.cli('copy',w.root)
  assert.equal(copy.count,1)
  assert.equal(auditWorkspace(w.stateDir,scope,copy.path).count,1)
  assert.throws(()=>openWorkspace(w.stateDir,'b'.repeat(16),w.path))
  assert.throws(()=>createWorkspace(w.stateDir,scope,w.stateDir))
  const folder=readdirSync(w.path).find(n=>n.startsWith('p'+w.id+'-'))
  const file=join(w.path,folder,'main.py')
  assert.equal(readFileSync(file,'utf8'),code)
  writeFileSync(file,'print(99)')
  assert.throws(()=>auditWorkspace(w.stateDir,scope,w.path))
  assert.equal(cards(w.offer())[0].project.program.code,code)
})
test('disk offline and idempotent history recovery, no stale or owner dispatch',async t=>{
  const w=fixture(t),id=w.id
  const draft=input=>w.use(id,input,'project.write')
  for(const bad of [{base:99,code},{code,files:{'../x.txt':'hello'}},{code,files:{'a.txt':'cookie=secret'}},
    {code,path:'x'},{code,files:{'n.txt':'x'.repeat(2500)}},{code,files:null},{code,from:{id,entry:1}}])
    assert.equal((await draft(bad)).ok,false)
  renameSync(w.path,w.path+'-away')
  assert.equal((await draft({code,files})).workspaceStatus,'workspace-unavailable')
  assert.equal((await draft({code:'print(2)'})).workspaceStatus,'workspace-unavailable')
  renameSync(w.path+'-away',w.path)
  assert.equal(w.cli('sync').saved,1)
  assert.equal(w.cli('recover').saved,1)
  assert.equal(w.cli('recover').existing,2)
  const stale=w.offer()
  delete process.env.DAFEIYU_PROGRAM_SCOPE
  assert.equal(stale.current(),false)
  assert.equal(cards(w.offer())[0].project,undefined)
  process.env.DAFEIYU_PROGRAM_SCOPE=scope
  assert.ok(w.manage({op:'processingPermission',id,enabled:false}).ok)
  assert.equal((await draft({code})).ok,false)
  const owner=w.manage({op:'suggest',title:'主人建议',goal:'待决定的事情'}).id
  assert.ok(owner)
  assert.equal((await w.use(owner,{code},'project.write')).ok,false)
  assert.equal(w.cli('sync').saved,0)
})
test('Linux real isolation checks, timeout, output cap, links and cancellation',linux,async t=>{
  const w=fixture(t)
  symlinkSync(w.path,join(w.root,'link'),'dir')
  assert.throws(()=>auditWorkspace(w.stateDir,scope,join(w.root,'link')))
  for(const src of ["open('/etc/passwd')","open('main.py','w')","import socket;socket.socket()","import os;os.fork()","import os;os.listdir('/')"]){
    assert.deepEqual(await runPython(src,{},live),{status:'error',hint:'PermissionError:1'})
  }
  assert.equal((await runPython('print("x"*20000)',{},live)).status,'limit')
  assert.equal((await runPython('while True: pass',{},live)).status,'limit')
  const stale=w.offer()
  const pending=stale.study({kind:'study',id:w.id,use:{tool:'python.run',input:{base:1,code:'while True: pass'}}},live)
  assert.ok(w.manage({op:'processingPermission',id:w.id,enabled:false}).ok)
  assert.equal((await pending).ok,false)
  assert.equal(w.row(w.id).program,undefined)
  assert.equal(w.cli('check').count,0)
})
test('debug, match, borrow on different materials, counterexample, correction and retirement',linux,async t=>{
  const w=fixture(t),id=w.id
  const bad=await w.use(id,{code:'x=1\nprint(x/0)',files})
  assert.equal(bad.programStatus,'python-error')
  assert.equal(w.row(id).program.hint,'ZeroDivisionError:2')
  assert.equal((await w.review(id,'keep')).ok,false)
  assert.equal((await w.use(id,{code,expected:'8'})).programStatus,'python-mismatch')
  assert.equal((await w.review(id,'keep')).ok,false)
  assert.equal((await w.use(id,{expected:'9'})).programStatus,'python-matched')
  assert.equal((await w.review(id,'keep',{run:1})).ok,false)
  assert.equal((await w.review(id,'keep')).programStatus,'python-kept')
  const from={id,entry:w.row(id).pythonSkill.entry}
  const other=await w.start('二次验证')
  assert.equal((await w.use(other,{from:{id,entry:1}})).ok,false)
  const reuse=await w.use(other,{from,files:{'n.txt':'3 5'},expected:'9'})
  assert.equal(reuse.programStatus,'python-mismatch')
  assert.equal(w.row(other).program.output,'8')
  const card=cards(w.offer()).find(p=>p.id===id)
  assert.deepEqual(card.project.feedback,[{id:other,run:2,status:'mismatch'}])
  assert.equal((await w.review(id,'retire',{text:'另一个样本和预期不同'})).programStatus,'python-retired')
  assert.equal(w.row(id).pythonSkill,undefined)
  assert.equal((await w.use(id,{})).ok,false)
  assert.equal((await w.use(other,{from})).ok,false)
  assert.equal(w.row(other).program.output,'8')
  assert.equal((await w.use(id,{code:'print(5)'})).programStatus,'python-ran')
  assert.equal(w.row(id).insight,undefined)
  assert.equal((await w.review(id,'keep')).ok,false)
})
test('fresh route references deliver one step, wait on mismatch and turn verified stdout into real work',linux,async t=>{
  const w=fixture(t),id=w.id
  const act=(tool,input,route)=>{
    const o=w.offer(),[p]=cards(o)
    return o.study({kind:'study',id,use:{tool,input:{base:p.number,...input}},
      compose:{ref:p.capabilities.ref,...(route?{route,intent:{choice:'act',purpose:'核验数据'}}:{intent:{choice:'continue'}})}},live)
  }
  assert.equal((await act('project.write',{code,files},['project.write','python.run'])).compositionStatus,'advance')
  assert.equal((await act('python.run',{expected:'7'})).compositionStatus,'waiting')
  assert.equal((await act('python.run',{expected:'9'})).compositionStatus,'complete')
  const save=entry=>w.send(id,{note:'结果',next:'再看',programResult:{entry,as:'text'}})
  assert.equal((await save(2)).ok,false)
  assert.ok((await save(4)).ok)
  assert.equal(w.row(id).artifact.body,'9')
  assert.equal((await w.use(id,{useWork:true,code:"print(int(files['work.txt'])+1)"})).programStatus,'python-ran')
  assert.equal(w.row(id).program.output,'10')
  const line=await w.start('图形')
  assert.equal((await w.use(line,{code:'print([[[0,0],[50,70]]])'})).programStatus,'python-ran')
  assert.ok((await w.send(line,{note:'一条线',next:'试画',programResult:{entry:2,as:'lines'}})).ok)
  assert.deepEqual(w.row(line).artifact.lines,[[[0,0],[50,70]]])
})
test('chunked code and material edits bind one exact occurrence after restart',linux,async t=>{
  const w=fixture(t)
  const write=a=>w.use(w.id,a,'project.write')
  assert.ok((await write({code:'def total():\n    return 0\nprint(total())',files})).ok)
  for(const find of ['total','missing',''])assert.equal((await write({edit:{find,replace:'x'}})).ok,false)
  assert.equal(w.row(w.id).number,2)
  const edit={find:'return 0',replace:"return sum(map(int,files['n.txt'].split()))+int(files['extra.txt'])"}
  const done=await w.use(w.id,{edit,changes:{'extra.txt':'3'},expected:'12'})
  assert.equal(done.programStatus,'python-matched')
  assert.equal(w.row(w.id).program.files['n.txt'],files['n.txt'])
  assert.equal(w.row(w.id).program.output,'12')
  assert.deepEqual(w.offer().current(),true)
})
test('generated materials survive reopen and require an explicit collision-free handoff',linux,async t=>{
  const w=fixture(t),id=w.id
  const source="outputs['list.csv']='甲,2\\n乙,3'\nprint('两行')"
  assert.equal((await w.use(id,{code:source,files:{'list.csv':'原件'}})).programStatus,'python-ran')
  const folder=readdirSync(w.path).find(n=>n.startsWith('p'+w.id+'-'))
  assert.equal(JSON.parse(readFileSync(join(w.path,folder,'outputs.json')))['list.csv'],'甲,2\n乙,3')
  assert.equal((await w.use(id,{useOutputs:true})).ok,false)
  const next={useOutputs:true,files:{},code:"import csv\nprint(sum(int(n) for k,n in csv.reader(files['list.csv'].splitlines())))",expected:'5'}
  assert.equal((await w.use(id,next)).programStatus,'python-matched')
  assert.equal((await w.use(id,{code:"outputs['../x.txt']='x'\nprint('done')"})).programStatus,'python-invalid-output')
  assert.equal(w.row(id).program.outputs,undefined)
  assert.equal(w.row(id).program.output,undefined)
})
