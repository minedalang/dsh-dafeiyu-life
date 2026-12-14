#!/usr/bin/env node
// Local, stopped DSH only. The same journal and lock as startup; no SQL input.
import {runOfflineEpisodicMaintenance} from '../lib/episodic-startup.mjs'
const usage=`用法（先完全退出 DSH）：\nnode tools/migrate-memory.mjs status --root <bili-duty根目录> --stopped\nnode tools/migrate-memory.mjs migrate --root <bili-duty根目录> --stopped --confirm MIGRATE_EPISODIC_SQLITE [--engine auto|native|python] [--python <本机可信Python绝对路径>]\nnode tools/migrate-memory.mjs recover --root <bili-duty根目录> --stopped --confirm RECOVER_EPISODIC_SQLITE\nmigrate 仅准备候选库，须重启 DSH，由宿主校验并提交。\nrecover 仅结算原事务/校验已提交库，不回退至陈旧 JSON。请勿删除数据库、定位记录或迁移日志。`
try{
 const [command,...args]=process.argv.slice(2)
 if(command==='--help'||!command){console.log(usage);process.exit(0)}
 const flags={'--root':'root','--confirm':'confirm','--python':'pythonExecutable','--engine':'engine'},options={}
 for(let i=0;i<args.length;i++){
  if(args[i]==='--stopped'&&!options.stoppedConfirmed){options.stoppedConfirmed=true;continue}
  const key=flags[args[i]]
  if(!key||Object.hasOwn(options,key)||!args[i+1]||args[i+1].startsWith('--'))throw Error('INVALID_ARGUMENTS')
  options[key]=args[++i]
 }
 const result=runOfflineEpisodicMaintenance(command,options)
 // No memory contents, hashes, local rescue path or interpreter path in stdout.
 const {ok,authority,published,prepared,reason,backend,pending,recovered,already}=result
 console.log(JSON.stringify({ok,authority,published,prepared,reason,backend,pending,recovered,already}))
 if(!ok||pending)process.exitCode=1
}catch(e){console.error('记忆维护未完成：'+(e.code||'AUTHORITY_OR_ENVIRONMENT_UNVERIFIED'));process.exitCode=1}
