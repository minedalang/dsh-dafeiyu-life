// Local owner CLI. No model, Session or HTTP route dispatches this tool.
import {createNativeWorkspace,openNativeWorkspace} from '../lib/study-native-workspace.mjs'
import {createWorkspace,auditWorkspace,exportProject,probeWorkspace} from '../lib/study-workspace.mjs'
import {programAllowed} from '../lib/study-project.mjs'
import {pythonBackend,runPython} from '../lib/study-python.mjs'
import {readdirSync} from 'node:fs'
import {join} from 'node:path'
import {validateLocalDataPath} from '../lib/storage-location.mjs'
import {createLifeSkillLearning} from '../lib/life-skill-learning.mjs'
import {createArtSpace,auditArtSpace,exportDrawing,exportableDrawing} from '../lib/study-art-space.mjs'
import {cropStudyImage} from '../lib/study-image-crop.mjs'

async function run([op,raw,path,extra,scopeArg,...rest]){
  if(op==='runner'&&!raw){
    const runner=pythonBackend()?.mode
    if(!runner)return {ok:false,reason:'runner-not-configured'}
    const test=await runPython("import math; print(math.factorial(int(files['n.txt'])))",{'n.txt':'5'},()=>true)
    if(test.status!=='ran'||test.output!=='120')return {ok:false,runner,reason:test.status}
    for(const code of ["open('/etc/passwd')","import socket; socket.socket()","import os; os.fork()"]){
      if((await runPython(code,{},()=>true)).hint!=='PermissionError:1')return {ok:false,runner,reason:'isolation-check'}
    }
    return {ok:true,runner,calculation:true,blocked:['open','socket','fork']}
  }
  const native=op?.startsWith('native-')
  if(native)op=op.slice(7)
  const project=op?.startsWith('project-')
  if(project)op=op.slice(8)
  if(!native&&!project&&op==='probe'&&raw&&path&&!extra){
    const {default:jpeg}=await import('jpeg-js')
    const bytes=jpeg.encode({width:8,height:8,data:Buffer.alloc(256,255)}).data
    process.env.DAFEIYU_STUDY_ROOT=raw
    let reason
    const result=await cropStudyImage(bytes,{box:[0,0,1000,1000],effects:['invert']},
      {python:path,onFailure:code=>{reason=code}})
    if(!result||jpeg.decode(result).data[0]>=10)return {ok:false,reason:reason||'render'}
    return {ok:true,pythonDirectory:true,render:true}
  }
  if(!(native?['init','check']:['init','sync','recover','check','copy',...(project?['probe']:[])]).includes(op)||!path||rest.length||op==='copy'&&!extra||op!=='copy'&&scopeArg)
    return {ok:false,reason:'usage'}
  const stateDir=validateLocalDataPath(raw)
  const root=validateLocalDataPath(join(stateDir,'local-workbench'))
  const scopes=readdirSync(root).filter(s=>/^[a-f0-9]{16}$/.test(s))
  const scope=(op==='copy'?scopeArg:extra)??(scopes.length===1?scopes[0]:null)
  if(!scopes.includes(scope))return {ok:false,reason:'select-one-local-workbench'}
  const book=createLifeSkillLearning({stateDir})
  const snapshot=book.inspect(scope)
  if(!snapshot.revision)return {ok:false,reason:'empty'}
  if(native)return {ok:true,scope,...(op==='init'?createNativeWorkspace:openNativeWorkspace)(stateDir,scope,path)}
  const audit=project?auditWorkspace:auditArtSpace
  const eligible=project?(state,r)=>r.program&&programAllowed(r,state):exportableDrawing
  if(op==='init')return {ok:true,...(project?{scope}:{}),path:(project?createWorkspace:createArtSpace)(stateDir,scope,path)}
  if(op==='copy')return {ok:true,...audit(stateDir,scope,path,extra)}
  const stats=audit(stateDir,scope,path)
  if(project&&op==='probe')return {ok:true,...stats,...probeWorkspace(stateDir,scope,path)}
  if(op==='check')return {ok:true,...stats}
  const {study}=snapshot
  if(!study.enabled||!project&&!study.sketch)return {ok:false,reason:'disabled'}
  let saved=0,existing=0,failed=0,excluded=0
  const current=()=>book.inspect(scope).revision===snapshot.revision
  function save(row){
    const status=(project?exportProject:exportDrawing)({stateDir,scope,path,state:study,row,current})
    if(status==='art-saved'||status==='workspace-saved')saved++
    else if(status==='art-existing'||status==='workspace-existing')existing++
    else if(status==='art-unavailable'||status==='workspace-unavailable')failed++
    else excluded++
  }
  for(const head of study.projects){
    if(head.unreadable){failed++;continue}
    if(!eligible(study,head)){excluded++;continue}
    if(op==='sync'){save(head);continue}
    // Explicit cold recovery only. A later note is not another edition.
    let before=head.number+1
    while(before>1){
      const page=book.studyHistory(scope,{id:head.id,before,revision:snapshot.revision},()=>true)
      if(!page.length||page[0].number!==before-1)throw Error('broken-history')
      for(const row of page)if(project?row.program?.entry===row.number||row.insight?.basis==='program'&&row.insight.entry===row.number:row.artifact?.entry===row.number)save(row)
      before=page.at(-1).number
    }
  }
  return {ok:failed===0&&current(),saved,existing,failed,excluded,...audit(stateDir,scope,path)}
}

try{
  const result=await run(process.argv.slice(2))
  console.log(JSON.stringify(result))
  if(!result.ok)process.exitCode=1
}catch{
  console.log(JSON.stringify({ok:false,reason:'check-directory-identity-permissions-and-integrity'}))
  process.exitCode=1
}
