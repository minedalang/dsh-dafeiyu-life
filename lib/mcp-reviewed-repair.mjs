/** Explicit, local-only repair of an old/customized MCP runtime copy.
 * A mismatched copy is never executed and never replaced without confirmation.
 */
import {createHash,randomUUID} from 'node:crypto'
import {readFileSync,writeFileSync,renameSync,mkdirSync,rmSync} from 'node:fs'
import {storagePathEntry,validateLocalDataPath} from './storage-location.mjs'
import {join} from 'node:path'
const digest=bytes=>createHash('sha256').update(bytes).digest('hex')
const safeRead=file=>{
  const st=storagePathEntry(file)
  if(!st)return null
  if(!st.isFile()||st.isSymbolicLink()||st.size>4*1024*1024)throw Error('MCP 文件不是安全的普通文件，停止修复')
  return readFileSync(file)
}
// Keep exact parity with the runtime integrity gate; partial repair may
// otherwise report success while another helper still blocks every poll.
const MCP_FILES=['mcp_server.py','read_action_gate.py','shared_read_budget.py','vision_fallback_evidence.py',
  'life_metadata_diagnostics.py','outbound_action_gate.py','home_recommendations.py','comment_memes.py','comment_meme_search.py']
const MCP_LIB_FILES=['asr.py','preview_vision.py','adaptive_video.py','video_traffic.py','video_heat_signal.py','frame_ocr.py','vision_dsh.py']
const approvedFiles=pluginDir=>[...MCP_FILES.map(name=>({name,source:join(pluginDir,'vendor','bilibili-mcp',name)})),...MCP_LIB_FILES.map(name=>({name,source:join(pluginDir,'lib',name)}))]
export function mcpIntegrity({stateDir,pluginDir}){
  validateLocalDataPath(stateDir)
  const matches=approvedFiles(pluginDir).map(({name,source})=>{
    const approved=safeRead(source)
    if(!approved)throw Error('当前插件安装包缺少受审 MCP 脚本：'+name)
    const old=safeRead(join(stateDir,name))
    const matched=!!old&&digest(old)===digest(approved)
    // A marker is historical diagnostic evidence, never execution authority.
    // Do not read it on the healthy path or expose its contents in diagnostics.
    let mismatchReason=null
    if(!matched){
      mismatchReason=old?'unverified-local-copy':'missing'
      if(old){
        try{
          const marker=safeRead(join(stateDir,'.shipped-'+name+'.sha'))
          if(marker?.toString('utf8').trim()===digest(old))mismatchReason='matches-recorded-shipped'
        }catch{} // Missing/unsafe marker cannot establish the old copy's origin.
      }
    }
    return {name,matched,present:!!old,mismatchReason}
  })
  const matched=matches.every(x=>x.matched)
  return {ok:true,matched,needsRepair:!matched,currentPresent:matches.every(x=>x.present),hasLocalChanges:matches.some(x=>x.present&&!x.matched),files:matches,
    message:matched?'Python MCP 与当前插件版本一致':'Python MCP 或共享只读预约模块与当前插件版本不一致，操作已安全暂停；若刚更新插件请先正常退出并重启宿主，仍不一致时需由电脑端人工确认备份并修复'}
}
export function repairReviewedMcp({stateDir,pluginDir,confirm}){
  if(confirm!=='BACKUP_AND_INSTALL_BUNDLED_MCP')throw Error('必须明确确认先备份旧 MCP 再采用当前插件内置受审版本')
  validateLocalDataPath(stateDir,{allowMissing:true})
  mkdirSync(stateDir,{recursive:true})
  validateLocalDataPath(stateDir)
  // Read and validate *all* bundled files before changing any installed file.
  const files=approvedFiles(pluginDir).map(({name,source})=>({name,installed:join(stateDir,name),approved:safeRead(source)}))
  if(files.some(x=>!x.approved))throw Error('安装包缺少受审 MCP 文件，拒绝部分修复')
  // Preflight every destination and marker before backing up or replacing files.
  // A dangling link is not a missing file.
  for(const file of files){
    file.old=safeRead(file.installed)
    file.marker=join(stateDir,'.shipped-'+file.name+'.sha')
    file.oldMarker=safeRead(file.marker)
  }
  const changes=files.filter(file=>!file.old||digest(file.old)!==digest(file.approved))
  let repaired=false,backupCreated=false
  // Preserve every old mismatched script before replacing any of them.
  for(const file of changes){
    const old=file.old
    if(old){
      const backup=file.name+'.before-repair-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.bak'
      const backupPath=join(stateDir,backup)
      writeFileSync(backupPath,old,{mode:0o600,flag:'wx'})
      if(!safeRead(backupPath)?.equals(old))throw Error('MCP 旧文件备份回读不一致，停止修复')
      backupCreated=true
    }
  }
  const atomic=(dest,bytes)=>{
    safeRead(dest)
    const tmp=join(stateDir,'.mcp-reviewed-'+randomUUID()+'.tmp')
    try{writeFileSync(tmp,bytes,{mode:0o600,flag:'wx'});renameSync(tmp,dest)}finally{rmSync(tmp,{force:true})}
  }
  const same=(a,b)=>a===null?b===null:b!==null&&a.equals(b)
  for(const file of files){
    if(!same(safeRead(file.installed),file.old)||!same(safeRead(file.marker),file.oldMarker))throw Error('MCP 文件或指纹在备份后发生变化，已暂停修复')
  }
  for(const file of changes){
    const current=safeRead(file.installed)
    if((current===null)!==(file.old===null)||(current&&digest(current)!==digest(file.old)))throw Error('MCP 文件在备份后发生变化，已暂停修复')
    atomic(file.installed,file.approved)
    repaired=true
  }
  if(!mcpIntegrity({stateDir,pluginDir}).matched)throw Error('MCP 修复回读不一致，请保持暂停并检查备份')
  // Record the actual installed version even when the script itself already matched.
  for(const file of files){
    const value=digest(file.approved)+'\n'
    const marker=safeRead(file.marker)
    if(marker?.toString('utf8').trim()!==value.trim()){
      if(!same(marker,file.oldMarker))throw Error('MCP 指纹在修复期间变化，已暂停')
      atomic(file.marker,value)
    }
  }
  if(!mcpIntegrity({stateDir,pluginDir}).matched||files.some(file=>safeRead(file.marker)?.toString('utf8').trim()!==digest(file.approved)))throw Error('MCP 修复结算回读不一致，请保持暂停并检查备份')
  return {ok:true,repaired,backupCreated,message:repaired?'已备份旧文件并安装当前插件受审 MCP 与共享预约模块；重启插件后生效':'文件本来就一致，无需修复'}
}
