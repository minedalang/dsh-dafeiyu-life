/** Temporary development-only host text diagnostics. Never used as model input,
 * memory or authorization. Separate from the safe runtime summary. */
import {lstatSync,openSync,fstatSync,closeSync,writeSync,readFileSync,renameSync,constants} from 'node:fs'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {withRuntimeLogLock} from './runtime-log-retention.mjs'
export const MODEL_RAW_DEBUG_FILES=['model-raw-debug.previous.jsonl','model-raw-debug.jsonl']
export const MODEL_RAW_DEBUG_MAX_BYTES=8*1024*1024
function safe(path){const s=lstatSync(path,{throwIfNoEntry:false});if(s&&(!s.isFile()||s.isSymbolicLink()||s.nlink!==1||s.size>MODEL_RAW_DEBUG_MAX_BYTES))throw Error('unsafe raw model log');return s}
export function createModelRawDebug({dataDir,enabled=true,logger=console,now=Date.now}={}){
  const write=row=>{try{return withRuntimeLogLock(dataDir,()=>{
    let line=JSON.stringify({at:new Date(now()).toISOString(),...row})+'\n'
    if(Buffer.byteLength(line)>MODEL_RAW_DEBUG_MAX_BYTES)line=JSON.stringify({at:new Date(now()).toISOString(),callId:row.callId,phase:row.phase,omitted:'single-record-exceeds-debug-cap'})+'\n'
    const [old,current]=MODEL_RAW_DEBUG_FILES.map(n=>join(dataDir,n))
    const st=safe(current);safe(old)
    if(st&&st.size+Buffer.byteLength(line)>MODEL_RAW_DEBUG_MAX_BYTES)renameSync(current,old)
    const fd=openSync(current,constants.O_WRONLY|constants.O_CREAT|constants.O_APPEND|(constants.O_NOFOLLOW||0),0o600)
    try{if(!fstatSync(fd).isFile()||fstatSync(fd).nlink!==1)throw Error('unsafe raw model log');writeSync(fd,line)}finally{closeSync(fd)}
    return true
  })}catch{try{logger.warn?.('模型原文临时日志写入失败（不影响模型调用）')}catch{};return false}}
  return {observer(meta={}){if(!enabled)return undefined;const callId=randomUUID();return (phase,data)=>write({callId,...meta,phase,...data})}}
}
export function readModelRawDebugEntries(dataDir){
  return withRuntimeLogLock(dataDir,()=>MODEL_RAW_DEBUG_FILES.flatMap(name=>{
    const path=join(dataDir,name),s=safe(path);if(!s)return []
    const fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));try{
      const opened=fstatSync(fd);if(opened.ino!==s.ino||opened.dev!==s.dev||opened.size!==s.size||opened.nlink!==1)throw Error('raw model log changed')
      const data=readFileSync(fd);if(data.length!==s.size)throw Error('raw model log changed')
      return [{name,data,mtimeMs:s.mtimeMs}]
    }finally{closeSync(fd)}
  }))
}
