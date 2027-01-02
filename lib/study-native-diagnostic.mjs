// Owner-only diagnostic. The real journal implementation is supplied by the
// workbench, with an isolated root. No model, user text or caller-selected paths.
import {basename} from 'node:path'
import {scratch} from './study-native-scratch.mjs'
import {createHash} from 'node:crypto'
import {nativeFilePath,withNativeOperation} from './study-native-workspace.mjs'
import {studyOffer,checkStudyText} from './life-study.mjs'
import {nativeWindow} from './study-native-window.mjs'
import {programAllowed} from './study-project.mjs'
import {currentInsight} from './study-understanding.mjs'

const check=(v,code='unverified')=>{if(!v)throw Error(code)}
const digest=b=>createHash('sha256').update(b).digest('hex')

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
    // The bounded prefix may end before an operation is selected.
    // The existing continuity projection includes its retained suffix.
    // A Set counts each observation at most once, even across both views.
    const events=Array.isArray(run.thoughtFlow?.events)?run.thoughtFlow.events:[]
    for(const step of [...run.steps,...events]){
      if(step?.type!=='context-evidence')continue
      const {kind,code}=step
      if(kind==='study-window'&&['offered','invitation-expanded'].includes(code))seen.add('windows')
      if(kind==='study-in-life'&&['practiced','decided','shelved'].includes(code))seen.add('inlineSaved')
      if(kind==='study-in-life'&&['invalid','not-saved','interrupted'].includes(code))seen.add('inlineIssue')
      if(kind==='study-in-life'&&code==='budget-omitted')seen.add('omitted')
      if(kind==='study-motivation'&&code==='offered')seen.add('motivation')
      if(kind==='study-coverage'){
        if(code==='native-hint')seen.add('hinted')
        if(code==='native-connect')seen.add('connecting')
        if(code==='native-offered')seen.add('offered')
        if(code==='native-files')seen.add('ready')
        if(code==='native-pending')seen.add('pending')
        if(code==='native-host')seen.add('hostOffered')
        if(code==='native-isolated')seen.add('isolatedOffered')
        if(['menuPending', 'menuDeferred', 'menuReady', 'menuPracticed', 'menuResearch', 'menuOther', 'skillShown', 'skillWaiting', 'researchShown'].includes(code))seen.add(code)
        if(code==='researchWaiting')seen.add('researchWaiting')
        if(code==='cognition-input')seen.add('materialOffered')
      }
      if(kind==='study-direction'&&['picked-skill','picked-research','track-needed','inquiry-needed','evidence-needed'].includes(code))seen.add(code)
      if(kind==='study-cognition'&&code==='input-used')seen.add('materialUsed')
      if(kind==='study-cognition'&&code==='input-failed')seen.add('materialFailed')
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
    // Never infer refusal by subtracting totals from unrelated turns.
    if(seen.has('ready')){
      const split=stats.readyEvidence??={selected:0,activityOnly:0,incomplete:0,noRecord:0}
      const action=['received','opened','errors','checks'].some(k=>seen.has(k))
      split[seen.has('selected')?'selected':action?'activityOnly':run.detailMayBeIncomplete?'incomplete':'noRecord']++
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

export async function diagnosticPractice({scope,stateDir,study,grant,grantRevision,valid,nativeHost,open,now,program=false}){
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
  let progress=steps
  const done=()=>progress.push({stage,status:'ready'})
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
      if(update.notCaptured){progress.push({stage,status:update.lookup.status});throw Error('stop')}
      if(update.nativeWork&&update.nativeWork.status!=='received'){
        progress.push({stage,status:update.nativeWork.status,...(issue?{issue}:{})})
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
    if(program){
      const native=grant.hostShell===true
      const drill=report.program={status:'failed',mode:native?'native':'isolated',steps:[]}
      progress=drill.steps
      stage='program-admission'
      check(grant.shell&&grant.consent&&grant.ownerSelected&&active())
      const tools=host.capture(grant)?.view?.tools||[]
      const toolName=tools.find(n=>n==='bash'||n==='pwsh')
      check(tools.includes('shell')&&(!native||toolName))
      const exercise=async(name,command,save,expected,files)=>{
        sample.expect(nativeFilePath(grant.nativePath,save),[expected])
        const hash=digest(expected)
        await run(name+'-save',peer.id,tool(name,{command,save,...(files?{files}:{})}),
          r=>r.nativeWork?.tool===name&&r.nativeWork.exitCode===0&&r.nativeWork.digest===hash&&
            r.nativeMaterial?.digest===hash&&r.nativeMaterial.path===save)
        await run(name+'-check',peer.id,tool('read',{file_path:save},{check:{required:[expected.trim()]}}),
          r=>r.nativePractice?.result.passed===true&&r.nativePractice.digest===hash&&r.nativeMaterial?.match===true)
      }
      const input=file('native'),output=file('isolated')
      if(native){
        const command=toolName==='bash'?"set -C; printf '%s' \"$((6*7))\" > '"+input+"'":
          "$f=[IO.File]::Open((Join-Path $PWD.Path '"+input+"'),[IO.FileMode]::CreateNew); try { $b=[Text.Encoding]::UTF8.GetBytes([string](6*7)); $f.Write($b,0,$b.Length) } finally { $f.Dispose() }"
        await exercise(toolName,command,input,'42')
      }
      // The native drill must consume the exact registered material, never
      // stdout or an independently reconstructed copy of the calculation.
      const command=native?"lua -e 'print(tonumber(stdin)*2)' < "+input:
        "mkdir -p "+basename(sample.root)+" && lua -e 'print(6*7)'"
      await exercise('shell',command+' > '+output,output,native?'84\n':'42\n',native?[input]:undefined)
      drill.status='verified'
    }
    report.status='verified'
  }catch(e){
    if(progress.at(-1)?.stage!==stage)progress.push({stage,status:e?.code==='LEDGER_BUSY'?'busy':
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
