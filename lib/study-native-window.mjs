// Private, per-offer native capability binding. Durable receipts contain no
// session ID, absolute path, command, credentials or raw error.
import {createHash} from 'node:crypto'
import {practiceWindow,validPractice} from './study-native-practice.mjs'
import {programAllowed} from './study-project.mjs'
import {nativeRelativePath} from './study-native-workspace.mjs'
const materialLimit=8
const fileKey=path=>process.platform==='win32'?path.toLowerCase():path
const digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)
const names=['open','read','write','edit','bash','pwsh','shell']
const statuses=['ready','no-native-tools','host-unavailable','workspace-unavailable','boundary-changed','session-busy','session-conflict','busy','host-error','timeout','revoked','unverified','tool-error','withheld','received','program-error','cancelled']
const exact=(v,keys)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).every(k=>keys.includes(k))
const check=v=>{if(!v)throw Error('invalid')}
const positive=n=>Number.isSafeInteger(n)&&n>0
const reference=v=>exact(v,['id','number','entry'])&&positive(v.id)&&positive(v.number)&&
  positive(v.entry)&&v.entry<=v.number
const receiptSource=v=>exact(v,['id','number','entry','grant','generation'])&&
  reference({id:v.id,number:v.number,entry:v.entry})&&Number.isSafeInteger(v.grant)&&v.grant>=0&&digest(v.generation)
// Keep the newest write in the dev.72 slot. Older writes share the same
// generation and descend by receipt number. No file content is archived.
function materials(row){
  return row.nativeMaterial!==undefined?[row.nativeMaterial,...(row.nativeMaterials??[])]:[]
}
// Removing a visible receipt must not turn a private path into an
// unclaimed file. Only a denial marker survives eviction or reclassification.
const reservedKey=path=>createHash('sha256').update(fileKey(path)).digest('hex')
export function retireNative(prior,row){
  const kept=new Set(materials(row).map(m=>reservedKey(m.path)))
  const reserved=new Set(prior.nativeReserved)
  for(const m of materials(prior))reserved.add(reservedKey(m.path))
  for(const key of kept)reserved.delete(key)
  if(reserved.size)row.nativeReserved=[...reserved]
  else delete row.nativeReserved
  if(row.nativePractice&&!materials(row).some(m=>m.path===row.nativePractice.path&&m.generation===row.nativePractice.generation))
    delete row.nativePractice
  if(row.event==='rethink'&&row.insight?.basis==='withdraw'&&row.nativePractice?.review){
    const {review,...trial}=row.nativePractice
    row.nativePractice=trial
  }
  if(row.event==='processingPermission'||row.event==='pause'||row.event==='reframe'||row.mergedInto||row.mergedProjects?.length){
    for(const key of ['nativeWork','nativeObservation','nativePractice'])delete row[key]
    for(const m of materials(row)){
      delete m.match
      delete m.checked
      delete m.observedDigest
      delete m.observedGrant
    }
  }
}
export function validNative(row,safe,checkText){
  if(!validPractice(row,safe,checkText))return false
  const reserved=row.nativeReserved
  if(reserved!==undefined&&(!Array.isArray(reserved)||!reserved.every(digest)||new Set(reserved).size!==reserved.length))return false
  if(row.nativeMaterials!==undefined&&(!row.nativeMaterial||!Array.isArray(row.nativeMaterials)||
    !row.nativeMaterials.length||row.nativeMaterials.length>=materialLimit))return false
  const r=row.nativeWork,items=materials(row),seen=new Set()
  for(const [i,m] of items.entries()){
    if(!exact(m,['entry','generation','path','digest','checked','match','observedDigest','observedGrant'])||
      !positive(m.entry)||m.entry>row.number||i>0&&m.entry>=items[i-1].entry||
      !nativeRelativePath(m.path)||!safe(m.path,240)||seen.has(fileKey(m.path))||
      !digest(m.generation)||m.generation!==items[0].generation||!digest(m.digest)||
      m.observedDigest!==undefined&&!digest(m.observedDigest)||
      m.observedGrant!==undefined&&(!m.observedDigest||!Number.isSafeInteger(m.observedGrant)||m.observedGrant<0))return false
    seen.add(fileKey(m.path))
    if(m.checked===undefined?m.match!==undefined:!positive(m.checked)||m.checked<=m.entry||
      m.checked!==r?.entry||r.tool!=='read'||r.status!=='received'||!nativeRelativePath(r.path)||
      fileKey(r.path)!==fileKey(m.path)||typeof m.match!=='boolean')return false
  }
  // Legacy capacity-only observations remain readable. New observations
  // also bind the directory generation even when no file was written yet.
  const observation=row.nativeObservation
  if(observation!==undefined&&!(
    (digest(observation)&&items.length===materialLimit||
      exact(observation,['digest','generation'])&&digest(observation.digest)&&digest(observation.generation)&&
      (!items.length||observation.generation===items[0].generation))&&
    r?.tool==='read'&&r.status==='received'&&!r.source&&nativeRelativePath(r.path)&&!seen.has(fileKey(r.path))))return false
  if(r===undefined)return true
  return exact(r,['entry','tool','status','path','output','digest','exitCode','tools','issue','source','generation','grant','unchecked'])&&
    (r.generation===undefined?r.grant===undefined:digest(r.generation)&&Number.isSafeInteger(r.grant)&&r.grant>=0)&&
    (r.unchecked===undefined||r.unchecked===true&&r.tool==='read'&&r.status==='received')&&
    (r.issue===undefined||r.issue==='stale-material'&&r.status==='tool-error'&&(['write','edit'].includes(r.tool)||r.tool==='read'&&r.source)&&nativeRelativePath(r.path))&&
    (r.source===undefined||r.tool==='read'&&nativeRelativePath(r.path)&&receiptSource(r.source)&&r.source.id!==row.id)&&
    positive(r.entry)&&r.entry<=row.number&&names.includes(r.tool)&&statuses.includes(r.status)&&
    (r.tool!=='shell'||(r.path===undefined?r.digest===undefined:nativeRelativePath(r.path)&&digest(r.digest))&&
      (r.status!=='program-error'||Number.isSafeInteger(r.exitCode)&&r.exitCode!==0))&&
    (r.path===undefined||['read','write','edit','shell'].includes(r.tool)&&safe(r.path,240))&&
    (r.output===undefined||['read','bash','pwsh','shell'].includes(r.tool)&&['received','program-error'].includes(r.status)&&safe(r.output,1500))&&
    (r.digest===undefined||['write','edit','shell'].includes(r.tool)&&r.status==='received'&&/^[a-f0-9]{64}$/.test(r.digest))&&
    (r.exitCode===undefined||['bash','pwsh','shell'].includes(r.tool)&&['received','program-error'].includes(r.status)&&Number.isSafeInteger(r.exitCode))&&
    (r.tools===undefined||r.tool==='open'&&r.status==='ready'&&Array.isArray(r.tools)&&r.tools.length>0&&
      new Set(r.tools).size===r.tools.length&&r.tools.every(n=>names.includes(n)&&n!=='open'))&&
    (r.tool==='open'?r.status!=='received'&&r.status!=='program-error'&&(r.status==='ready')===!!r.tools:
      r.status!=='ready'&&r.status!=='no-native-tools'&&(r.status==='cancelled'||r.status!=='received'||(
        r.tool==='read'?!!r.output&&!!r.path:['write','edit'].includes(r.tool)?!!r.digest&&!!r.path:r.exitCode===0)))
}
export function nativeWindow(host,grant,visible,state,safe,allRows=visible,grantRevision=0,checkText){
  const ticket=host&&grant?.nativePath?host.capture(grant):undefined
  const view=ticket?.view
  const rows=view?visible.slice(0,2).filter(r=>programAllowed(r,state)):[]
  const allowed=r=>rows.includes(r)
  const available=name=>rows.length>0&&(name==='open'?view.status!=='busy'&&(view.status!=='ready'||view.refresh===true):view.tools.includes(name))
  // Offers never touch disk or disclose version hashes to the model.
  const current=row=>row.nativeMaterial?.generation===grant?.nativeGeneration?materials(row):[]
  // Only the current, explicitly expanded peer can supply a new reference.
  // Other heads are consulted only to detect collisions, not to expose data.
  const claims=path=>allRows.flatMap(r=>current(r).filter(m=>fileKey(m.path)===fileKey(path)).map(m=>({row:r,material:m})))
  const blocked=(row,path)=>allRows.some(r=>r!==row&&(r.unreadable||
    r.nativeReserved?.includes(reservedKey(path))||materials(r).some(m=>fileKey(m.path)===fileKey(path))))
  const resolve=(from,path,candidates)=>{
    const source=candidates.find(r=>r.id===from.id&&r.number===from.number)
    if(!source||!programAllowed(source,state)||blocked(source,path))return
    const owners=claims(path)
    if(owners.length!==1||owners[0].row!==source||owners[0].material.entry!==from.entry)return
    return owners[0].material
  }
  const trials=practiceWindow({rows,allRows,current,resolve,generation:grant?.nativeGeneration,grant:grantRevision,checkText})
  function describe(row){
    if(!allowed(row))return
    const items=current(row),shown={...view}
    const source=row.nativeWork?.source
    const work=row.nativeWork
    const bound=work?.generation===grant.nativeGeneration&&work?.grant===grantRevision
    if(work&&bound&&(!work.output||view.tools.includes(work.tool))&&(!work.path||source||!blocked(row,work.path))&&(!source||
      source.grant===grantRevision&&source.generation===grant.nativeGeneration&&resolve(source,row.nativeWork.path,allRows))){
      const {digest,source,generation,grant,...last}=row.nativeWork
      shown.last=source?{...last,from:{id:source.id,number:source.number,entry:source.entry}}:last
    }
    if(view.tools.includes('read')){
      const practice=trials.describe(row)
      if(practice){
        shown.practice=practice
        const peer=rows.find(r=>r!==row)
        const other=peer&&trials.describe(peer)
        if(other?.from?.id===row.id&&other.from.entry===practice.entry&&other.sameVersion)
          shown.feedback={id:peer.id,entry:other.entry,passed:other.result.passed}
      }
      const references=rows.filter(r=>r!==row).flatMap(r=>current(r).filter(m=>
        !blocked(r,m.path)&&claims(m.path).length===1&&m.match!==false&&(!m.observedDigest||m.observedDigest===m.digest)).map(m=>({id:r.id,number:r.number,entry:m.entry,path:m.path})))
      if(references.length)shown.references=references
    }
    if(items.length&&view.tools.includes('read')){
      const hints=items.map(({path,entry,checked,match})=>({path,written:entry,...(checked?{checked,match}:{})}))
      shown.material=hints[0]
      if(hints.length>1)shown.materials=hints
    }
    return shown
  }
  async function execute(row,name,a,live,now){
    check(allowed(row)&&available(name)&&exact(a,name==='open'?['base']:name==='read'?['base','args','from','check','retry','reuse']:['base','args'])&&a.base===row.number&&live())
    let items=current(row).map(({checked,match,...m})=>m)
    let sources
    if(['bash','pwsh'].includes(name))check(grant.hostShell&&exact(a.args,['command']))
    if(name==='shell'){
      check(grant.shell&&exact(a.args,['command','files','save']))
      const paths=a.args.files===undefined?[]:a.args.files
      check(Array.isArray(paths)&&paths.length<=materialLimit&&new Set(paths.map(fileKey)).size===paths.length)
      sources=paths.map(path=>{
        check(nativeRelativePath(path)&&!blocked(row,path))
        const m=items.find(v=>v.path===path)
        check(m&&m.match!==false&&(!m.observedDigest||m.digest===m.observedDigest))
        return {path,digest:m.digest}
      })
      if(a.args.save!==undefined)check(nativeRelativePath(a.args.save)&&!blocked(row,a.args.save)&&
        !items.some(m=>fileKey(m.path)===fileKey(a.args.save)))
    }
    const path=name==='shell'?a.args.save:a.args?.file_path
    const index=nativeRelativePath(path)?items.findIndex(m=>fileKey(m.path)===fileKey(path)):-1
    const m=items[index]
    let expected,borrowed
    if(Object.hasOwn(a,'from')){
      check(name==='read'&&reference(a.from)&&a.from.id!==row.id&&nativeRelativePath(path))
      borrowed=resolve(a.from,path,rows)
      check(borrowed&&borrowed.match!==false&&(!borrowed.observedDigest||borrowed.observedDigest===borrowed.digest))
      expected=borrowed.digest
    }else if(nativeRelativePath(path)){
      // An existing receipt from another topic is not writable authority,
      // nor is a paused/revoked source an invitation to bypass its reference.
      check(!blocked(row,path))
      if(m)expected=name==='read'||m.observedGrant!==grantRevision?m.digest:m.observedDigest||m.digest
      else if(grant.nativeGeneration){
        const observation=row.nativeObservation
        const basis=row.nativeWork?.grant===grantRevision&&
          observation?.generation===grant.nativeGeneration&&observation.digest
        expected=name!=='read'&&basis&&fileKey(row.nativeWork.path)===fileKey(path)?basis:null
      }
    }
    const measure=name==='read'?trials.prepare(row,a,m):undefined
    const result=name==='open'?await host.open(grant,live):await host.call(grant,name,a.args,live,safe,ticket,expected,{readOnlyReference:!!borrowed,measure,sources})
    // A caller may cancel while the provider is still draining. Preserve the
    // explicit cancellation receipt when the scope itself remains current.
    check(live()&&result.status!=='revoked')
    // A losing caller must not publish a new head and invalidate the owner.
    if(result.status==='busy')return {notCaptured:true,lookup:{provider:'nativeWorkspace',status:'busy',at:now()}}
    const p={entry:row.number+1,tool:name,status:result.status,generation:grant.nativeGeneration,grant:grantRevision}
    if(measure&&result.status==='received'&&!result.practice)p.unchecked=true
    if(result.status==='ready')p.tools=result.tools
    if(name==='shell'&&result.digest)p.path=path
    if(['read','write','edit'].includes(name)&&safe(a.args?.file_path,240)&&
      ['received','tool-error','unverified','withheld','cancelled'].includes(result.status))p.path=a.args.file_path
    for(const key of ['output','digest','exitCode'])if(result[key]!==undefined)p[key]=result[key]
    if(result.issue==='stale-material')p.issue=result.issue
    if(borrowed&&p.path)p.source={...a.from,grant:grantRevision,generation:grant.nativeGeneration}
    let nativeObservation
    if(p.digest&&grant.nativeGeneration){
      if(m)items.splice(index,1)
      items.unshift({entry:p.entry,path:p.path,digest:p.digest,generation:grant.nativeGeneration})
      items=items.slice(0,materialLimit)
    }else if(name==='read'&&p.status==='received'&&!borrowed){
      if(m&&typeof result.match==='boolean'){
        delete m.observedDigest
        delete m.observedGrant
        Object.assign(m,{checked:p.entry,match:result.match,...(result.observedDigest?{observedDigest:result.observedDigest,observedGrant:grantRevision}:{})})
      }else if(expected===null&&result.observedDigest)nativeObservation={digest:result.observedDigest,generation:grant.nativeGeneration}
    }
    const records={nativeWork:p,nativeMaterial:items[0],nativeMaterials:items.length>1?items.slice(1):undefined,nativeObservation}
    if(result.practice)records.nativePractice=result.practice
    check(validNative({id:row.id,number:p.entry,...records},safe,checkText))
    return {event:'research',...records,lookup:{provider:'nativeWorkspace',
      status:['received','ready'].includes(p.status)?'received':['host-unavailable','workspace-unavailable','boundary-changed','no-native-tools','session-busy','session-conflict'].includes(p.status)?'unavailable':p.status==='busy'?'busy':'empty',at:now()}}
  }
  return {allowed,available,execute,describe}
}
export const nativeGuide='DSH 专属工作空间：nativeWorkspace 是本次实际宿主清单，不是主 Session。dsh.open 只连接或恢复本专用 Session；dsh.read/write/edit 分别使用 args:{file_path,offset?,limit?}、{file_path,content}、{file_path,old_string,new_string,replace_all?}。file_path 用工作目录内相对路径，可用子目录，不用绝对路径、隐藏文件或链接。每步 input:{base:number,args:参数}，open 仅 base。有 dsh.shell 时用 args:{command,files?,save?} 在全新内存 /work 运行 Bash 兼容脚本、管道、awk、lua，languages 含 js 时可运行 QuickJS。files 是本题已写且未变的相对路径数组，按需载入。例 {"command":"cat data.txt | lua calc.lua > result.txt && cat result.txt","files":["calc.lua","data.txt"],"save":"result.txt"}。lua 和 js 可接文件名或 -e 源码，后续参数用 Lua arg[1] 或 JS argv[0] 取。stdin 读管道，files[相对路径] 读本次初始文本，print 输出。用 ls /bin 查看命令，可组合 csv2json、tsv2json、jq、json2csv、json2tsv、json2md、html-to-markdown。无宿主文件、网络和系统程序。仅成功时 save 指定的一个新文本文件可回写，其他临时修改会消失。只将真实 received 当成功回执，ready 仅表示 Session 就绪，program-error 依真实退出码复盘，cancelled 表示已请求取消，busy 时仍在排空，恢复后先核对文件，timeout/unverified 表示结果不明，先读文件核对而非重试写入。可用 rethink:{base,basis:"native",run:最近非 open 回执 entry,text,why} 修正当前理解；keepSteps 可保留已收回执的操作组合，不自动运行。material 是本题最近写改，materials 按写改顺序从新到旧列出最多八份资料。stale-material 表示版本不符或需先读回；用 dsh.read 复核该文件再决定是否修改。改写本题记录表外的已有文件前须先主动读回，未确认的新文件才可直接新建。references 是本轮另一展开题允许只读引用的现行资料，按 dsh.read 的 input:{base,args:{file_path:引用的path},from:{id,number,entry}} 读取；只复用该版内容，不继承写改权限。原题暂停、撤权、换题、改版、同名冲突或目录更换后须重新核对，不得绕过引用直接访问仍登记在其他题下的资料。checked 和 match 只表示该次读前后与 written 那版的字节是否一致，不能证明当前未变或程序运行正确。工作目录文件独立于课题版本，不能当自动备份。'+
  '想检验自己写改的短文本，可给 dsh.read 的 input 加 check（与文字练习同样的 required、avoid、maxChars、sequence、lineLengths，按需选）。仅本题当前写改版、完整安全 UTF-8 文本至多1200字；按文件全篇核对，不以工具节选判定。last.unchecked 表示此次没能核验。'+
  'practice 是上次实测，sameVersion 只对照账本，result 的 missing、unexpected、over、outOfOrder 为缺失、多余、超长、未按序匹配数量，lineMismatch 表示行格式差异。按结果决定改稿或放下。改写同一文件后读回可用 retry:practice.entry 沿用原条件，与 previous 比较。'+
  '可在这次实测的 rethink 里同时写 method 和 next（各240字内）留给下次。用 rethink 的 withdraw 同时撤回本题当前理解和留存的文件练法。另一展开题有同版、已复盘且未借用的 practice 时，可用 reuse:{id,number,entry:该practice.entry} 在本题不同稿件上试原条件。feedback 只表示另一展开题在其样本上用这套条件得到的结果，可用来思考方法的适用范围。check、retry、reuse、from 互斥。满足文本条件不证明内容正确、程序能运行或已经掌握。'

export const hostCommandGuide='仅当清单实际提供 dsh.bash 或 dsh.pwsh 时，才可用 args:{command} 调用对应本机前台工具。优先用隔离 shell。原生命令可读目录外数据，写入直接生效，partial 表示部分隔离。只取本题所需且获准的资料，不读取凭据、不外发、不提权、不启动后台任务。'
