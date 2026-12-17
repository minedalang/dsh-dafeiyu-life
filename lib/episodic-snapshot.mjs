/** Canonical packed episodic snapshot boundary. The legacy JSON file remains
 * the live authority until the journaled SQLite cutover is committed.
 * Callers keep their existing ownership/locking/restore policies. */
import {lstatSync,readFileSync,existsSync,mkdirSync,writeFileSync,renameSync,rmSync} from 'node:fs'
import {dirname} from 'node:path'
import {randomUUID} from 'node:crypto'
import {expandVideoObservationGroups} from './video-memory-observation-groups.mjs'

import {EPISODIC_MAX_FILE_BYTES} from './episodic-limits.mjs'
export {EPISODIC_MAX_FILE_BYTES}
// Preserve the exact original bytes for migration/backup/repair receipts.
// Inaccessible, linked, or malformed data is never equivalent to absent data.
export function readEpisodicSnapshot(file,{allowMissing=false,strictUtf8=false}={}){
 let st
 try{st=lstatSync(file)}catch(error){if(allowMissing&&error.code==='ENOENT')return null;throw error}
 if(!st.isFile()||st.isSymbolicLink()||st.size>EPISODIC_MAX_FILE_BYTES)throw Error('可衰减记忆数据不安全或过大')
 const bytes=readFileSync(file)
 if(bytes.length>EPISODIC_MAX_FILE_BYTES)throw Error('可衰减记忆数据不安全或过大')
 const text=strictUtf8?new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes):bytes.toString('utf8')
 const snapshot=JSON.parse(text)
 if(snapshot?.version!==1||!Array.isArray(snapshot.episodes)||!Array.isArray(snapshot.archiveKeys))throw Error('可衰减记忆版本不兼容')
 return {snapshot,text,bytes}
}
// Validate the actual packed payload that would be published, not just its
// row count. The existing Gateway decoder also enforces the expansion limit.
export function validateEpisodicWrite(text){
 if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
 const data=JSON.parse(text)
 if(data?.version!==1||!Array.isArray(data.episodes)||!Array.isArray(data.archiveKeys))throw Error('可衰减记忆版本不兼容')
 expandVideoObservationGroups(data.episodes)
 return data
}

// Existing atomic JSON authority behind the Gateway storage interface.
// The caller owns the same durable lock across read/modify/write.
export function createLegacyEpisodicStorage(file){
 return {
  read:()=>readEpisodicSnapshot(file,{allowMissing:true})?.snapshot??null,
  initialize(empty){if(!existsSync(file))this.replace(empty,JSON.stringify(empty,null,2)+'\n')},
  replace(snapshot,text=JSON.stringify(snapshot,null,2)+'\n'){
   if(Buffer.byteLength(text,'utf8')>EPISODIC_MAX_FILE_BYTES)throw Error('活体记忆写入超出既有文件上限，保留原件')
   mkdirSync(dirname(file),{recursive:true})
   if(existsSync(file)&&lstatSync(file).isSymbolicLink())throw Error('拒绝通过符号链接写记忆')
   const tmp=file+'.'+randomUUID()+'.tmp'
   try{writeFileSync(tmp,text,{mode:0o600,flag:'wx'});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
  }
 }
}
