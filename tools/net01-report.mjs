// Run from a checkout; does not contact Bilibili or write runtime data.
import {resolve} from 'node:path'
import {summarizeHttpDiagnostics} from '../lib/bili-http-diagnostics.mjs'
const [folder,mode,...rest]=process.argv.slice(2)
if(!folder||rest.length||mode&&mode!=='--before-latest-509'){
 console.error('用法: node tools/net01-report.mjs <当前账号 runtime 目录> [--before-latest-509]');process.exitCode=2
}else{
 try{console.log(JSON.stringify(summarizeHttpDiagnostics(resolve(folder),{beforeLatest509:mode==='--before-latest-509'}),null,2))}
 catch{console.error('诊断目录不可读取；未修改任何数据');process.exitCode=1}
}
