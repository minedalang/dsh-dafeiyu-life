/** Versioned first-launch gate for both new and existing users. No data migration or reset. */
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,readFileSync,writeFileSync,mkdirSync,renameSync} from 'node:fs'
import {join} from 'node:path'
const VERSION=1
const hash=x=>createHash('sha256').update(x).digest('hex')
export function createFirstStart({stateDir,credentialPath,headlessSync,hostVerification,newInstall=false}){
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
  // 2.8.1 release onboarding: every existing installation must review the new
  // video perception guidance once, without revoking a previously completed
  // onboarding gate or interrupting Life while the informational review is pending.
  const QUICK_SETUP_REVISION=5
  const GUIDE_REVISION=6
  let hostObserved=false
  const observeHost=available=>{if(available===true)hostObserved=true}
  const requiresHost=()=>hostObserved||current()?.modelVerificationKind==='host'
  const status=()=>{
    const saved=current()||{}
    const credential=credentialDigest()
    const biliVerified=!!credential&&saved.biliCredentialHash===credential
    let headlessVerified=false
    let modelVerificationKind='headless',hostModelVerified=false
    let native=null
    try{native=hostVerification?.()}catch{}
    observeHost(native?.available===true)
    if(native?.available){
      hostModelVerified=native.verified===true
      // Existing completed installations retain their former onboarding proof
      // during migration; a new installation never borrows a CLI receipt.
      if(!hostModelVerified&&saved.completed===true&&saved.modelVerificationKind!=='host'){try{headlessVerified=headlessSync.hasAnyVerified()}catch{}}
      modelVerificationKind=hostModelVerified?'host':headlessVerified?'legacy-headless':'host'
      headlessVerified=hostModelVerified||headlessVerified // compatibility readiness field, not a CLI assertion
    }else if(requiresHost()){
      // A migrated installation must not become a legacy CLI installation
      // because the host service is temporarily absent. Keep the original
      // completion record and resume it when the real host proof is usable.
      modelVerificationKind='host'
    }else{try{headlessVerified=headlessSync.hasAnyVerified()}catch{}}
    const missing=[...(!biliVerified?['B站登录验证']:[]),...(!headlessVerified?[native?.available?'宿主模型文字验证':requiresHost()?'宿主模型服务暂不可用':'Headless 模型同步与验证']:[])]
    const requiredReady=missing.length===0
    // Existing users must see the wizard at least once after this upgrade.
    const welcomeSeen=!!saved.welcomeSeen
    const firstGuidePending=saved.completedGuideRevision!==GUIDE_REVISION&&(saved.firstGuidePending===true||saved.lifeSetupPending===true||(!saved.completedGuideRevision&&saved.lifeSetupPending===false))
    return {ok:true,version:VERSION,guideRevision:GUIDE_REVISION,guideRequired:saved.completedGuideRevision!==GUIDE_REVISION,quickSetupRevision:QUICK_SETUP_REVISION,quickSetupSeen:(Number(saved.quickSetupSeenRevision)||0)>=QUICK_SETUP_REVISION,welcomeSeen,lifeSetupPending:saved.lifeSetupPending===true,dmSetupPending:saved.dmSetupPending===true,biliVerified,hasCredential:!!credential,headlessVerified,hostModelVerified,modelVerificationKind,requiredReady,missing,
      firstGuidePending,runtimeReady:!!saved.completed&&requiredReady&&!firstGuidePending,completed:!!saved.completed&&requiredReady,welcomeCompleted:!!saved.completed,skipped:Array.isArray(saved.skipped)?saved.skipped:[]}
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
  const finishGuide=(body,{platform=true,semanticReady=false}={})=>{
    if(body?.revision!==GUIDE_REVISION||body?.confirm!=='FINISH_GUIDE')throw Error('新版配置引导需要明确完成确认')
    if(platform&&!status().completed)throw Error('必需配置尚未通过核验')
    if(semanticReady!==true)throw Error('本地语义回忆模型及索引尚未就绪，不能完成逐步配置')
    save({...current(),completedGuideRevision:GUIDE_REVISION,firstGuidePending:false,quickSetupSeenRevision:QUICK_SETUP_REVISION})
    return status()
  }
  const message=()=>{const s=status();return s.runtimeReady?'':s.firstGuidePending&&s.completed?'首次配置尚未最终完成，后台业务保持暂停。请完成引导。':s.requiredReady?'快速设置还需在大肥鱼管理中心确认完成，所有业务功能暂时锁定。':'快速设置未完成：'+s.missing.join('、')+'。请打开大肥鱼管理中心 → 快速设置。'}
  return {status,observeHost,requiresHost,recordHostMigration,verifyBili,markWelcome,finishLifeSetup,finishDmSetup,finishGuide,acknowledgeQuickSetup,validateComplete,complete,message,isReady:()=>status().runtimeReady}
}
