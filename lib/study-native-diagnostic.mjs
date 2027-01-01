// Owner-only diagnostic. The real journal implementation is supplied by the
// workbench, with an isolated root. No model, user text or caller-selected paths.
import {createHash} from 'node:crypto'
import {lstatSync,mkdtempSync,readFileSync,rmdirSync,unlinkSync} from 'node:fs'
import {basename,dirname,join} from 'node:path'
import {validateLocalDataPath} from './storage-location.mjs'
import {nativeFilePath,withNativeOperation} from './study-native-workspace.mjs'
import {studyOffer,checkStudyText} from './life-study.mjs'
import {nativeWindow} from './study-native-window.mjs'
import {programAllowed} from './study-project.mjs'
import {currentInsight} from './study-understanding.mjs'

const check=(v,code='unverified')=>{if(!v)throw Error(code)}
const digest=b=>createHash('sha256').update(b).digest('hex')
function identity(dir){
  const s=lstatSync(dir,{bigint:true})
  check(s.isDirectory()&&!s.isSymbolicLink()&&s.ino>0n)
  return [s.dev,s.ino,s.birthtimeNs].join('/')
}
// Only known, unmodified diagnostic objects may be unlinked. Do not use a
// recursive removal on directories shared with another tool or local editor.
function scratch(parent,prefix){
  const root=mkdtempSync(join(validateLocalDataPath(parent),prefix)),key=identity(root)
  const files=new Map()
  function current(){
    try{return validateLocalDataPath(root)===root&&identity(root)===key}catch{return false}
  }
  function remove(){
    check(current())
    const dirs=new Set([root])
    for(const [file,hashes] of files){
      for(let p=dirname(file);p!==root;p=dirname(p)){
        check(p!==dirname(p)&&validateLocalDataPath(p)===p)
        dirs.add(p)
      }
      const st=lstatSync(file,{throwIfNoEntry:false})
      if(!st)continue
      check(st.isFile()&&st.nlink===1&&st.size<=98304&&hashes.includes(digest(readFileSync(file))))
      unlinkSync(file)
    }
    for(const p of [...dirs].sort((a,b)=>b.length-a.length))rmdirSync(p)
  }
  return {root,current,remove,record:(file,raw)=>files.set(file,[digest(raw)]),
    expect:(file,values)=>files.set(file,values.map(digest))}
}

// Decisions are sampled from the already scoped, bounded Life trace. Count
// runs, not calls. Old traces can have receipts without coverage markers.
export function nativeTrace(runs){
  if(!Array.isArray(runs))return {status:'unavailable'}
  const sample=runs.slice(0,60)
  const stats={status:'sample',runs:sample.length,incomplete:0,windows:0,offered:0,ready:0,pending:0,selected:0,
    unsaved:0,opened:0,received:0,errors:0,checks:0}
  for(const run of sample){
    if(!Array.isArray(run?.steps)||run.detailMayBeIncomplete)stats.incomplete++
    if(!Array.isArray(run?.steps))continue
    const seen=new Set()
    for(const step of run.steps){
      if(step?.type!=='context-evidence')continue
      const {kind,code}=step
      if(kind==='study-window'&&['offered','invitation-expanded'].includes(code))seen.add('windows')
      if(kind==='study-in-life'&&code==='budget-omitted')seen.add('omitted')
      if(kind==='study-motivation'&&code==='offered')seen.add('motivation')
      if(kind==='study-coverage'){
        if(code==='native-hint')seen.add('hinted')
        if(code==='native-connect')seen.add('connecting')
        if(code==='native-offered')seen.add('offered')
        if(code==='native-files')seen.add('ready')
        if(code==='native-pending')seen.add('pending')
      }
      if(kind==='study-selection'&&['native-saved','native-not-saved'].includes(code)){
        seen.add('selected')
        if(code==='native-not-saved')seen.add('unsaved')
      }
      if(kind==='study-composition'){
        if(code==='native-ready')seen.add('opened')
        if(code==='native-received')seen.add('received')
        if(typeof code==='string'&&/^native-(?:program-error|tool-error|timeout|unverified|withheld|host-error|host-unavailable|workspace-unavailable|boundary-changed|no-native-tools|session-conflict|session-busy|busy|cancelled)$/.test(code))seen.add('errors')
      }
      if(kind==='study-outcome'&&['file-passed','file-retry','file-rechecked','file-transfer'].includes(code))seen.add('checks')
    }
    for(const key of seen)stats[key]=(stats[key]||0)+1
  }
  return stats
}

// Snapshot only current authorized heads. Count projects, not lifetime calls.
// Use the same projection as an expanded topic, including source revocation.
export function nativeActivity(study,host,grant,revision){
  const rows=study.rows(),eligible=rows.filter(r=>!r.unreadable&&programAllowed(r,study.state))
  const summary={projects:rows.length,unreadable:rows.filter(r=>r.unreadable).length,eligible:eligible.length,
    withReceipt:0,withFile:0,checked:0,rechecked:0,transferred:0,reviewed:0,latestFailure:0}
  const ticket=host.capture(grant)
  if(!ticket?.view)return {...summary,status:'unavailable'}
  for(const row of eligible){
    const view=nativeWindow({capture:()=>ticket},grant,[row],study.state,null,rows,revision,checkStudyText).describe(row)
    const {last,practice}=view
    if(last&&last.tool!=='open'){
      summary.withReceipt++
      if(last.status!=='received')summary.latestFailure++
    }
    if(view.material)summary.withFile++
    if(!practice?.sameVersion)continue
    summary.checked++
    if(practice.previous)summary.rechecked++
    if(practice.from)summary.transferred++
    if(practice.review)summary.reviewed++
  }
  return {...summary,status:'snapshot'}
}

export async function diagnosticPractice({scope,stateDir,study,grant,grantRevision,valid,nativeHost,open,now}){
  const steps=[],report={status:'not-completed',steps,journal:'temporary-disk',model:'not-executed',
    cleanup:'not-created',journalCleanup:'not-created'}
  if(!study.state.enabled||!study.state.processSelf){
    report.status='not-authorized'
    report.stage=!study.state.enabled?'autonomy':'self-processing'
    return report
  }
  let sample,ledger,stage='temporary-file',issue
  const active=()=>valid()&&sample.current()&&ledger.current()
  const reopen=()=>{check(active(),'revoked');return open(scope,ledger)}
  // The issue belongs to this invocation, never to another caller's last
  // outcome. Do not project canary operations as Life's last real activity.
  const host={capture:g=>nativeHost.capture(g),call:async(g,name,args,live,safe,ticket,expected,opts)=>{
    const began=Date.now()
    const r=await nativeHost.call(g,name,args,live,safe,ticket,expected,{...opts,diagnostic:true})
    if(r.status==='timeout'){
      report.timeoutMs=Date.now()-began
      await nativeHost.drainDiagnostic?.()
    }
    issue=r.issue
    return r
  }}
  const done=()=>steps.push({stage,status:'ready'})
  try{
    await withNativeOperation(stateDir,scope,()=>{
      check(valid()&&!nativeHost.isBusy(),'busy')
      sample=scratch(grant.nativePath,'life-study-diagnostic-')
    })
    const file=name=>basename(sample.root)+'/'+name+'.txt'
    const initial='首\n错',final='首\n尾',other='首\n异\n尾'
    sample.expect(nativeFilePath(grant.nativePath,file('sample')),[initial,final])
    sample.expect(nativeFilePath(grant.nativePath,file('transfer')),[other])
    stage='journal-create'
    ledger=scratch(stateDir,'life-check-')
    const first=reopen()
    Object.assign(first.study.state,{...study.state,projects:[]})
    const {id}=first.study.interest({title:'临时文字练习',goal:'核对修订效果',learningTrack:'skill'},active)
    first.commit(active)
    stage='topic'
    const get=id=>reopen().study.rows().find(r=>r.id===id)
    check(get(id)?.number===1,'damaged')
    done()
    const offer=book=>studyOffer(book.study,false,{projectGrant:grant,nativeHost:host,nativeCurrent:active,
      grantRevision,existingOnly:true,reviewNew:true,clock:now})
    const run=async(label,key,draft,verify)=>{
      stage=label;issue=undefined
      const book=reopen(),row=key&&book.study.rows().find(r=>r.id===key)
      check(!key||row&&!row.unreadable,'damaged')
      const window=offer(book)
      check(window&&window.current(book.study))
      const update=await window.prepare({kind:'study',...(key?{id:key}:{}),...draft(row)},active,undefined,now)
      if(update.notCaptured){steps.push({stage,status:update.lookup.status});throw Error('stop')}
      if(update.nativeWork&&update.nativeWork.status!=='received'){
        steps.push({stage,status:update.nativeWork.status,...(issue?{issue}:{})})
        throw Error('stop')
      }
      stage=label+'-commit'
      check(active()&&window.current(reopen().study),'revoked')
      const receipt=book.study.append(key,update,active)
      book.commit(active)
      stage=label+'-reopen'
      const fresh=get(receipt.id)
      check(fresh&&!fresh.unreadable&&fresh.number===(row?.number||0)+1,'damaged')
      stage=label
      check(verify(fresh))
      done()
      return fresh
    }
    const tool=(name,args,more={})=>r=>({use:{tool:'dsh.'+name,input:{base:r.number,args,...more}}})
    const file_path=file('sample')
    await run('write',id,tool('write',{file_path,content:initial}),r=>r.nativeWork?.tool==='write')
    const mismatch=await run('check-mismatch',id,tool('read',{file_path},{check:{required:['尾'],avoid:['错'],sequence:['首','尾']}}),
      r=>r.nativePractice?.result.passed===false&&r.nativePractice.result.missing===1&&r.nativePractice.result.unexpected===1)
    const prior=mismatch.nativePractice.entry
    await run('edit',id,tool('edit',{file_path,old_string:'错',new_string:'尾'}),r=>r.nativeWork?.tool==='edit')
    await run('retry',id,tool('read',{file_path},{retry:prior}),r=>r.nativePractice?.result.passed===true&&
      r.nativePractice.previous?.entry===prior&&r.nativePractice.previous.result.passed===false)
    const source=await run('reflect',id,r=>({rethink:{base:r.number,basis:'native',run:r.nativeWork.entry,text:'修改后满足原定文字条件',
      why:'按实际读回结果比较',method:'逐项核对',next:'换样本再试'}}),
      r=>!!currentInsight(r,reopen().study.state,true)&&!!r.nativePractice?.review)
    stage='journal-reopen'
    const history=reopen().study.history(id)
    check(history.length===6&&history.every((r,i)=>r.number===6-i)&&history[0].insight?.sourceEntry===source.nativePractice.entry,'damaged')
    done()
    const peer=await run('transfer-topic',null,()=>({interestOnly:true,title:'临时分段练习',goal:'对照另一份样本',
      newReason:'验证独立样本的顺序与段落',learningTrack:'skill'}),r=>r.id!==id)
    await run('transfer-write',peer.id,tool('write',{file_path:file('transfer'),content:other}),r=>r.nativeWork?.tool==='write')
    const reuse={id,number:source.number,entry:source.nativePractice.entry}
    const target=await run('transfer-check',peer.id,tool('read',{file_path:file('transfer')},{reuse}),
      r=>r.nativePractice?.from?.id===id&&r.nativePractice.result.passed===true)
    const project=()=>{
      const book=reopen(),rows=book.study.rows()
      const projection=nativeWindow(host,grant,rows,book.study.state,null,rows,grantRevision,checkStudyText)
      return key=>projection.describe(rows.find(r=>r.id===key))
    }
    stage='feedback'
    const before=project()
    check(before(id)?.feedback?.id===peer.id&&before(peer.id)?.practice?.sameVersion)
    done()
    await run('withdraw',id,r=>({rethink:{base:r.number,basis:'withdraw',why:'验证撤回后不再引用'}}),
      r=>!r.nativePractice?.review&&r.insight?.basis==='withdraw')
    stage='invalidate'
    const after=project()
    check(after(peer.id)&&!after(peer.id).practice&&!after(id)?.feedback&&get(peer.id).number===target.number)
    done()
    report.status='verified'
  }catch(e){
    if(steps.at(-1)?.stage!==stage)steps.push({stage,status:e?.code==='LEDGER_BUSY'?'busy':
      ['busy','revoked','unverified','invalid','damaged'].includes(e?.message)?e.message:'not-completed'})
    report.status='failed';report.stage=stage
  }finally{
    if(ledger){
      report.journalCleanup='retained'
      try{ledger.remove();report.journalCleanup='removed'}catch{}
    }
    if(sample){
      report.cleanup='retained'
      try{await withNativeOperation(stateDir,scope,()=>{
        check(valid()&&!nativeHost.isBusy(),'busy')
        sample.remove();report.cleanup='removed'
      })}catch{}
    }
  }
  if(report.status==='verified'&&(report.cleanup!=='removed'||report.journalCleanup!=='removed')){
    report.status='failed';report.stage='cleanup';steps.push({stage:'cleanup',status:'retained'})
  }
  return report
}
