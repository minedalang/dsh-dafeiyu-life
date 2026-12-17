#!/usr/bin/env node
/** Offline, local and unencrypted. Never submit these snapshots to AI or B站. */
import {runPortableDisasterJob,cancelPortableDisaster,rollbackPortableDisasterJob} from '../lib/portable-disaster-queue.mjs'
import {runColdMaintenance} from '../lib/cold-maintenance.mjs'
const [command,...argv]=process.argv.slice(2)
const flags=new Map([['--root','root'],['--to','destination'],['--snapshot','snapshot'],['--memory','memory'],['--job-id','jobId'],['--confirm','confirm'],['--stopped','stoppedConfirmed']])
try{
  const args={}
  for(let i=0;i<argv.length;i++){
    const key=flags.get(argv[i]);if(!key||Object.hasOwn(args,key))throw Error('未知或重复参数')
    if(key==='stoppedConfirmed'){args[key]=true;continue}
    if(!argv[i+1]||argv[i+1].startsWith('--'))throw Error('缺少参数值')
    args[key]=argv[++i]
  }
  if(command==='restore-portable-overwrite')args.progress=stage=>console.error('灾难恢复阶段：'+stage)
  if(command==='cancel-portable-overwrite-request'&&args.confirm!=='STOP_PORTABLE_RESTORE')throw Error('缺少明确取消确认')
  const result=command==='rollback-portable-request'?rollbackPortableDisasterJob(args):command==='cancel-portable-overwrite-request'?cancelPortableDisaster(args.root,args.jobId):command==='run-portable-overwrite-request'?await runPortableDisasterJob(args):await runColdMaintenance(command,args)
  console.log(JSON.stringify(result))
}catch(error){console.error('停机维护未完成：'+String(error?.message||error));process.exitCode=1}
