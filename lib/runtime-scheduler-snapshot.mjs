// Local aggregate diagnostics only; never credentials, account tags or content.
import {randomUUID} from 'node:crypto'
import {writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {join} from 'node:path'
import {validateLocalDataPath,storagePathEntry} from './storage-location.mjs'
export const SCHEDULER_SAMPLE_FILE='runtime-scheduler-snapshot.json'
const pick=(x,keys)=>Object.fromEntries(keys.filter(k=>typeof x?.[k]==='boolean'||Number.isSafeInteger(x?.[k])&&x[k]>=0).map(k=>[k,x[k]]))
const code=v=>typeof v==='string'&&/^[a-zA-Z0-9._-]{1,64}$/.test(v)?v:'unclassified'
export function publishSchedulerSample(dir,d){
  validateLocalDataPath(dir,{allowMissing:false})
  const file=join(dir,SCHEDULER_SAMPLE_FILE),st=storagePathEntry(file)
  if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1))throw Error('unsafe-scheduler-sample')
  const p=d.planner||{},i=d.interaction||{},n=i.notificationReceive?.nativeReceive||{},t=i.notificationTransport||{}
  const safe={ok:true,schemaVersion:1,...pick(d,['observedAt','processUptimeSeconds']),pluginVersion:/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(d.pluginVersion||'')?d.pluginVersion:null,
    planner:{...pick(p,['running','busy','masterEnabled','enabled','expected','nextDecisionAt','dailyRuns','lifeRuns','socialRuns','modelRetryAt']),mode:code(p.mode),nextDecisionReason:code(p.nextDecisionReason),schedulerPulse:{...pick(p.schedulerPulse,['checks','lastCheckAt','lastModelTurnAt','lastSkipAt','lastErrorAt','startCount','lastStartedAt','lastStoppedAt','stale']),lastSkipReason:code(p.schedulerPulse?.lastSkipReason)}},
    interaction:{...pick(i,['repliesEnabled']),checks:Object.fromEntries(['dm','dmDetails','dmDelta','dmFast','dmOwner','replies','mentions'].filter(k=>i.checks?.[k]).map(k=>[k,{...pick(i.checks[k],['enabled','polling','lastStartedAt','lastFinishedAt','intervalMinutes','intervalSeconds','nextAt',...(k==='dmDetails'?['fullDiscoveryGap']:[])]),lastResult:code(i.checks[k].lastResult)}])),ownerPriority:pick(i.ownerPriority,['enabled','checks','lastCheckedAt','lastFinishedAt','durationMs','idleSeconds','activeSeconds','intervalSeconds','nextAt']),notificationReceive:{nativeReceive:{...pick(n,['observedAt','lastHeartbeatAt','lastNotificationAt','lastCommandCandidateAt','commandCandidateCount','socialNativeReady','socialNativeVerified','verifiedAt','heartbeatConfirmed','sameAccountNotification','connected','retryAt','awaitHttp','closingUnconfirmed','busy','recovering']),phase:['push','http','blocked','unknown'].includes(n.phase)?n.phase:'unknown'}},notificationTransport:{...pick(t,['observedAt','adapterConfigured','recoveryPending']),dm:['push','http','blocked','unknown'].includes(t.dm)?t.dm:'unknown',social:['push','http','blocked','unknown'].includes(t.social)?t.social:'unknown'}}}
  const tmp=file+'.'+randomUUID()+'.tmp'
  try{writeFileSync(tmp,JSON.stringify(safe)+'\n',{mode:0o600,flag:'wx'});renameSync(tmp,file)}finally{try{unlinkSync(tmp)}catch{}}
  return safe
}
