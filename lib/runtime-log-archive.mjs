/**
 * Export only the four bounded runtime log files. This is deliberately separate
 * from the business-diagnostics exporter: no account state, private messages,
 * memory, databases, reports, model prompts or attachments are traversed.
 */
import {
  constants as fsConstants, closeSync, fstatSync, lstatSync, openSync, readSync, writeFileSync, unlinkSync
} from 'node:fs'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {deflateRawSync} from 'node:zlib'
import {RUNTIME_LOG_RETENTION,RUNTIME_LOG_SOURCES} from './runtime-log-retention.mjs'

const MAX_TOTAL_BYTES=RUNTIME_LOG_RETENTION.maxBytes*RUNTIME_LOG_SOURCES.length
const same=(a,b)=>Boolean(a&&b&&a.dev===b.dev&&a.ino===b.ino&&a.size===b.size&&a.mtimeMs===b.mtimeMs)
const crcTable=(()=>{
  const table=new Uint32Array(256)
  for(let n=0;n<256;n++){
    let c=n
    for(let k=0;k<8;k++)c=(c&1)?(0xedb88320^(c>>>1)):(c>>>1)
    table[n]=c>>>0
  }
  return table
})()
function crc32(buffer){
  let crc=0xffffffff
  for(const byte of buffer)crc=crcTable[(crc^byte)&0xff]^(crc>>>8)
  return (crc^0xffffffff)>>>0
}
function dosDateTime(ms){
  const d=new Date(ms),year=Math.max(1980,Math.min(2107,d.getFullYear()))
  return {date:((year-1980)<<9)|((d.getMonth()+1)<<5)|d.getDate(),
    time:(d.getHours()<<11)|(d.getMinutes()<<5)|Math.floor(d.getSeconds()/2)}
}
function assertSafeRoot(root){
  const path=resolve(root),st=lstatSync(path,{throwIfNoEntry:false})
  if(!st||!st.isDirectory()||st.isSymbolicLink())throw Error('运行日志目录不可用或不安全')
}
function readBoundedLog(root,name){
  const path=join(root,name),before=lstatSync(path,{throwIfNoEntry:false})
  if(!before)return {status:'absent'}
  if(!before.isFile()||before.isSymbolicLink()||before.nlink!==1)throw Error('运行日志文件不是安全的普通文件：'+name)
  if(before.size>RUNTIME_LOG_RETENTION.maxBytes)throw Error('运行日志尚未完成到期清理，请稍后重试：'+name)
  const fd=openSync(path,fsConstants.O_RDONLY|(fsConstants.O_NOFOLLOW||0))
  try{
    const opened=fstatSync(fd),afterOpen=lstatSync(path)
    if(afterOpen.isSymbolicLink()||!afterOpen.isFile()||!same(before,afterOpen)||!opened.isFile()||opened.nlink!==1||!same(before,opened))throw Error('运行日志在导出时发生变化：'+name)
    const data=Buffer.alloc(opened.size);let offset=0
    while(offset<data.length){const n=readSync(fd,data,offset,data.length-offset,offset);if(!n)break;offset+=n}
    if(offset!==data.length||!same(opened,fstatSync(fd)))throw Error('运行日志读取不完整或发生变化：'+name)
    return {status:'included',data,mtimeMs:opened.mtimeMs}
  }finally{closeSync(fd)}
}
export function createDiagnosticZip(entries){
  const local=[],central=[];let offset=0
  for(const entry of entries){
    const name=Buffer.from(entry.name,'utf8'),source=entry.data,compressed=deflateRawSync(source,{level:6})
    const crc=crc32(source),{date,time}=dosDateTime(entry.mtimeMs||Date.now())
    const header=Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50,0);header.writeUInt16LE(20,4);header.writeUInt16LE(0x0800,6)
    header.writeUInt16LE(8,8);header.writeUInt16LE(time,10);header.writeUInt16LE(date,12)
    header.writeUInt32LE(crc,14);header.writeUInt32LE(compressed.length,18);header.writeUInt32LE(source.length,22)
    header.writeUInt16LE(name.length,26);header.writeUInt16LE(0,28)
    local.push(header,name,compressed)
    const dir=Buffer.alloc(46)
    dir.writeUInt32LE(0x02014b50,0);dir.writeUInt16LE(20,4);dir.writeUInt16LE(20,6)
    dir.writeUInt16LE(0x0800,8);dir.writeUInt16LE(8,10);dir.writeUInt16LE(time,12);dir.writeUInt16LE(date,14)
    dir.writeUInt32LE(crc,16);dir.writeUInt32LE(compressed.length,20);dir.writeUInt32LE(source.length,24)
    dir.writeUInt16LE(name.length,28);dir.writeUInt16LE(0,30);dir.writeUInt16LE(0,32)
    dir.writeUInt16LE(0,34);dir.writeUInt16LE(0,36);dir.writeUInt32LE(0,38);dir.writeUInt32LE(offset,42)
    central.push(dir,name)
    offset+=header.length+name.length+compressed.length
  }
  const centralBytes=Buffer.concat(central),localBytes=Buffer.concat(local),end=Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50,0);end.writeUInt16LE(0,4);end.writeUInt16LE(0,6)
  end.writeUInt16LE(entries.length,8);end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(centralBytes.length,12);end.writeUInt32LE(localBytes.length,16);end.writeUInt16LE(0,20)
  return Buffer.concat([localBytes,centralBytes,end])
}

export function createRuntimeLogArchive(root,{now=Date.now()}={}){
  assertSafeRoot(root)
  const entries=[],included=[],absent=[];let total=0
  for(const name of RUNTIME_LOG_SOURCES){
    const result=readBoundedLog(root,name)
    if(result.status==='absent'){absent.push(name);continue}
    total+=result.data.length
    if(total>MAX_TOTAL_BYTES)throw Error('运行日志总量超过导出上限')
    entries.push({name,data:result.data,mtimeMs:result.mtimeMs});included.push({name,bytes:result.data.length})
  }
  const capturedAt=new Date(now).toISOString()
  const manifest=[
    '大肥鱼 · 简单运行日志导出',
    '生成时间：'+capturedAt,
    '本包只包含以下原始运行日志文件；没有转换为网页事件摘要。',
    ...included.map(x=>`${x.name} · ${x.bytes} bytes`),
    ...(absent.length?['未找到的日志文件：',...absent.map(x=>x)]:[]),
    '到期清理策略：保留 '+RUNTIME_LOG_RETENTION.days+' 天；单文件上限 '+RUNTIME_LOG_RETENTION.maxBytes+' bytes。'
  ].join('\n')+'\n'
  entries.push({name:'导出清单.txt',data:Buffer.from(manifest,'utf8'),mtimeMs:now})
  const bytes=createDiagnosticZip(entries)
  if(bytes.length<22||bytes.length>MAX_TOTAL_BYTES+65536)throw Error('运行日志 ZIP 大小异常')
  return {filename:'dafeiyu-simple-logs.zip',bytes,included,absent}
}

// Delivery only: the authenticated caller owns the already prepared non-private
// archive. Go documents /sdcard/Download after enabling phone file access.
// Do not create the shared-storage root, accept a client path, or overwrite a file.
export function saveGoRuntimeReport(result,{directory='/sdcard/Download'}={}){
  const bytes=result?.bytes
  if(!Buffer.isBuffer(bytes)||bytes.length<22)throw Error('尚未取得有效日志 ZIP')
  const name='dafeiyu-logs-'+randomUUID()+'.zip',path=join(directory,name)
  let fd,created
  try{
    if(!lstatSync(directory).isDirectory())throw Error('download-not-directory')
    fd=openSync(path,'wx+',0o600);created=fstatSync(fd)
    writeFileSync(fd,bytes)
    if(fstatSync(fd).size!==bytes.length)throw Error('incomplete-write')
    const chunk=Buffer.alloc(Math.min(bytes.length,64*1024))
    for(let offset=0;offset<bytes.length;){
      const n=readSync(fd,chunk,0,Math.min(chunk.length,bytes.length-offset),offset)
      if(n<=0||!chunk.subarray(0,n).equals(bytes.subarray(offset,offset+n)))throw Error('incomplete-readback')
      offset+=n
    }
    closeSync(fd);fd=undefined
    const saved=lstatSync(path)
    if(!saved.isFile()||saved.dev!==created.dev||saved.ino!==created.ino||saved.size!==bytes.length)throw Error('saved-file-changed')
    return {ok:true,filename:name,path,bytes:bytes.length}
  }catch(e){
    if(fd!==undefined)try{closeSync(fd)}catch{}
    // Remove only the file this invocation exclusively created, not a replacement.
    if(created)try{const current=lstatSync(path);if(current.isFile()&&current.dev===created.dev&&current.ino===created.ino)unlinkSync(path)}catch{}
    throw Error('无法保存到手机 Download：'+(e?.code==='ENOSPC'?'存储空间不足。':'请在 DSH Go 设置中开启「访问手机文件」，确认 Download 目录可写后重试。')+'未确认文件保存。')
  }
}
