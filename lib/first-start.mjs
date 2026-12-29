/** First-launch completion and live prerequisites are independent of guide copy revisions. */
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {join} from 'node:path'
const VERSION=1
const hash=x=>createHash('sha256').update(x).digest('hex')
export function createFirstStart({stateDir,credentialPath,hostVerification,newInstall=false}){
  const stateFile=join(stateDir,'first-start-v1.json')
  const current=()=>{
    try{const obj=JSON.parse(readFileSync(stateFile,'utf8'));return obj?.version===VERSION?obj:null}catch{return null}
  }
  const save=object=>{
    mkdirSync(stateDir,{recursive:true});const tmp=stateFile+'.'+randomUUID()+'.tmp'
    writeFileSync(tmp,JSON.stringify({version:VERSION,...object},null,2),{mode:0o600});renameSync(tmp,stateFile)
  }
  // The host determines pristine installation before allocating any files.
  // Persist only a UI recommendation, never a runtime enable or grant.
  if(newInstall===true&&!existsSync(stateFile))save({lifeSetupPending:true,firstGuidePending:true,dmSetupPending:true})
  const finishLifeSetup=()=>{const saved=current();if(saved?.lifeSetupPending===true)save({...saved,firstGuidePending:status().firstGuidePending,lifeSetupPending:false})}
  const finishDmSetup=()=>{const saved=current();if(saved?.dmSetupPending===true)save({...saved,dmSetupPending:false})}
  const credentialDigest=()=>{
    try{if(!existsSync(credentialPath))return '';const bytes=readFileSync(credentialPath);return bytes.length&&bytes.length<131072?hash(bytes):''}catch{return ''}
  }
  // Quick Setup revision is independent of the security onboarding gate.
  // Existing installations keep all permissions and runtime readiness.
  // Guide revisions identify the current completion protocol, not a reason to
  // repeat a completed setup. Actual login/model checks remain independent.
  const QUICK_SETUP_REVISION=5
  const GUIDE_REVISION=6
  const observeHost=()=>{} // retained for existing caller compatibility
  const requiresHost=()=>true
  const status=()=>{
    const saved=current()||{}
    const credential=credentialDigest()
    const biliVerified=!!credential&&saved.biliCredentialHash===credential
    let native=null
    try{native=hostVerification?.()}catch{}
    const hostModelVerified=native?.available===true&&native.verified===true
    const headlessVerified=hostModelVerified // old management response field; host proof only
    const hostModelProofStatus=hostModelVerified?'verified':native?.available!==true?'unavailable':native?.proofStatus==='other-effort'?'other-effort':native?.proofStatus==='unconfigured'?'unconfigured':'unverified'
    const hostModelProofReason=!hostModelVerified&&native?.available===true&&['catalog-invalid','source-mismatch','source-unavailable'].includes(native.proofReason)?native.proofReason:''
    const modelVerificationKind='host'
    const missing=[...(!biliVerified?['B站登录验证']:[]),...(!hostModelVerified?[native?.available?'宿主模型文字验证':'宿主模型服务暂不可用']:[])]
    const requiredReady=missing.length===0
    const welcomeSeen=!!saved.welcomeSeen
    // Older explicit guide completion (including standalone memory) remains
    // valid. Keep genuine first-install progress and legacy incomplete markers.
    const guideCompleted=Number.isInteger(saved.completedGuideRevision)&&saved.completedGuideRevision>0
    const firstGuidePending=!guideCompleted&&(saved.firstGuidePending===true||saved.lifeSetupPending===true||saved.lifeSetupPending===false)
    const guideRequired=!guideCompleted&&(firstGuidePending||saved.completed!==true)
    return {ok:true,version:VERSION,guideRevision:GUIDE_REVISION,guideRequired,quickSetupRevision:QUICK_SETUP_REVISION,quickSetupSeen:(Number(saved.quickSetupSeenRevision)||0)>=QUICK_SETUP_REVISION,welcomeSeen,lifeSetupPending:saved.lifeSetupPending===true,dmSetupPending:saved.dmSetupPending===true,biliVerified,hasCredential:!!credential,headlessVerified,hostModelVerified,hostModelProofStatus,hostModelProofReason,modelVerificationKind,requiredReady,missing,
      firstGuidePending,platformChoiceAvailable:firstGuidePending&&!saved.completedGuideRevision&&(!saved.completed||typeof saved.guidePlatformChoice==='boolean'),guidePlatformChoice:typeof saved.guidePlatformChoice==='boolean'?saved.guidePlatformChoice:null,runtimeReady:!!saved.completed&&requiredReady&&!firstGuidePending,completed:!!saved.completed&&requiredReady,welcomeCompleted:!!saved.completed,skipped:Array.isArray(saved.skipped)?saved.skipped:[]}
  }
  const verifyBili=()=>{
    const credential=credentialDigest()
    if(!credential)throw Error('尚无 B站登录凭据，请先扫码登录')
    save({...current(),biliCredentialHash:credential})
    return status()
  }
  // Once an existing completed installation actually verifies its saved
  // default host route, the old CLI proof must not return after a restart.
  const recordHostMigration=()=>{
    const saved=current()
    if(saved?.completed!==true||saved.modelVerificationKind==='host'||!status().hostModelVerified)return false
    save({...saved,modelVerificationKind:'host'})
    return true
  }
  // Standalone memory can verify a native route without completing B站 onboarding.
  // This marker is NOT a model proof, credential verification or platform readiness.
  const recordHostMemoryMigration=()=>{
    const saved=current()
    if(saved?.hostMemoryMigration===true)return false
    save({...saved,hostMemoryMigration:true})
    return true
  }
  // This is an onboarding navigation receipt, never a platform authorization or proof.
  const choosePlatform=value=>{
    if(typeof value!=='boolean'||!status().platformChoiceAvailable)throw Error('当前不处于首次选择接入分支的引导')
    save({...current(),guidePlatformChoice:value});return status()
  }
  const markWelcome=()=>{save({...current(),welcomeSeen:true});return status()}
  const acknowledgeQuickSetup=()=>{save({...current(),quickSetupSeenRevision:QUICK_SETUP_REVISION});return status()}
  const validateComplete=skipped=>{
    if(!status().requiredReady)throw Error('请先完成 B站登录验证和模型文字验证，不能跳过必需配置')
    const allowed=['main-session','life-memory','personality','social-preferences']
    if(!Array.isArray(skipped)||skipped.some(x=>!allowed.includes(x)))throw Error('未知的可选步骤')
  }
  const complete=skipped=>{
    validateComplete(skipped)
    save({...current(),completed:true,modelVerificationKind:status().modelVerificationKind,firstGuidePending:current()?.completed!==true||status().firstGuidePending,welcomeSeen:true,quickSetupSeenRevision:QUICK_SETUP_REVISION,skipped:[...new Set(skipped)]});return status()
  }
  const finishGuide=(body,{platform=true,semanticReady=false,lexicalCompatibility=false}={})=>{
    if(body?.revision!==GUIDE_REVISION||body?.confirm!=='FINISH_GUIDE')throw Error('新版配置引导需要明确完成确认')
    if(platform&&!status().completed)throw Error('必需配置尚未通过核验')
    if(semanticReady!==true&&lexicalCompatibility!==true)throw Error('本地语义回忆模型及索引尚未就绪，不能完成逐步配置')
    save({...current(),completedGuideRevision:GUIDE_REVISION,firstGuidePending:false,quickSetupSeenRevision:QUICK_SETUP_REVISION})
    return status()
  }
  const message=()=>{const s=status();return s.runtimeReady?'':s.firstGuidePending&&s.completed?'首次配置尚未最终完成，后台业务保持暂停。请完成引导。':s.requiredReady?'快速设置还需在大肥鱼管理中心确认完成，所有业务功能暂时锁定。':'快速设置未完成：'+s.missing.join('、')+'。请打开大肥鱼管理中心 → 快速设置。'}
  return {status,observeHost,requiresHost,recordHostMigration,recordHostMemoryMigration,verifyBili,markWelcome,choosePlatform,finishLifeSetup,finishDmSetup,finishGuide,acknowledgeQuickSetup,validateComplete,complete,message,isReady:()=>status().runtimeReady}
}
