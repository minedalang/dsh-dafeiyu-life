#!/usr/bin/env node
// Offline read-only diagnostic, not a production migration or rollback tool.
import {probeEpisodicMigration} from '../lib/episodic-sqlite-migration.mjs'
try{
 const opts={},flags={'--root':'dataDir','--python':'pythonExecutable','--engine':'engine'}
 const argv=process.argv.slice(2)
 if(argv.length===1&&argv[0]==='--help'){console.log('用法：node tools/probe-memory-migration.mjs --root <当前bili-duty根目录> [--disk] [--engine auto|native|python] [--python <可信解释器路径>]\n仅预检，不迁移、不切换。退出码：0 预检通过；1 预检失败；2 磁盘导入成功但宿主读写未通过。');process.exit(0)}
 for(let i=0;i<argv.length;i++){if(argv[i]==='--disk'&&!opts.disk){opts.disk=true;continue}const key=flags[argv[i]];if(!key||Object.hasOwn(opts,key)||!argv[i+1]||argv[i+1].startsWith('--'))throw Error('INVALID_ARGUMENTS');opts[key]=argv[++i]}
 const result=probeEpisodicMigration(opts);console.log(JSON.stringify(result));if(!result.ok)process.exitCode=1;else if(opts.disk&&result.runtimeValidated!==true)process.exitCode=2
}catch(e){console.error('记忆迁移预检未完成：'+(e.code||'INVALID_OR_UNREADABLE_SOURCE'));process.exitCode=1}
