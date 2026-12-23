import {EPISODIC_MAX_EPISODES,EPISODIC_MAX_FILE_BYTES} from './episodic-limits.mjs'
import {sameFadedSemanticImpression,conflictingDecayIdentity,portablePrivateImpression} from './life-semantic-decay.mjs'
import {validateEmotionLayers,checkedAdditionalFeelings} from './emotional-state.mjs'
import {validateEpisodicWrite} from './episodic-snapshot.mjs'
import {readAuthoritativeEpisodicSnapshot,createAuthoritativeEpisodicStorage,resolveEpisodicAuthority} from './episodic-authority.mjs'
import {createMainSessionRecovery,MAIN_SESSION_RECOVERY_FILE} from './main-session-recovery.mjs'
import {planBackupLifeSettings} from './life-settings-control.mjs'
import {assertColdRestoreClear} from './cold-restore-fence.mjs'
import {RETAINED_THOUGHT_BACKUP_FILE,exportRetainedThoughtBackup,parseRetainedThoughtBackup,retainedThoughtLedgerFiles} from './life-opportunities.mjs'
import {withLifeOpportunityLedgerLock} from './life-planner-atomic.mjs'
import {storageDataPath} from './storage-layout.mjs'
import {WATCH_HISTORY_FILE,exportPortableWatchHistory,validatePortableWatchHistory} from './portable-history.mjs'
/** Portable business-data export/import. Never include login cookies, DPAPI keys or sticker assets. */
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync, rmSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { createHash, randomUUID } from 'node:crypto'
import { validateCommentMemeRules } from './comment-meme-rules.mjs'
import {createLifeMemoryDetailStore,validateDetailFragments} from './life-memory-details.mjs'
import {expandVideoObservationGroups,packVideoObservationGroups} from './video-memory-observation-groups.mjs'
import {restrictedRecognitionRevision,restrictedRecognitionMatcher} from './life-semantic-decay.mjs'
import {validateSelfRecordRows,IDENTITY_MEMORY_MAX_FILE_BYTES} from './long-term-memory.mjs'
import {withDurableFileLock} from './durable-file-lock.mjs'
import {safeLifeOutboxDiagnostic} from './life-memory-coordinator.mjs'
import {validGeneralExperienceEpisode,normalizeGeneralExperience,validEmotionImprint} from './life-general-experience.mjs'
import {desiredStage,verifyOriginalPublicWatch,validPublicWatchFeelingUpdate,verifyPublicWatchFeelingUpdate,publicWatchFeelingUpdateId,readRetentionWitness,preserveLiveVideoFeeling,preserveLiveSocialFeeling} from './life-memory-gateway.mjs'

export const FORMAT = 'dsh-dafeiyu-life-backup'
export const SCHEMA = 2
// v2.4.x official portable exports used schema 1 with no cryptographic manifest.
// Parse only these two historical names and never pretend the old export was
// authenticated. Normalize for the current structural checks, without changing
// the bytes/content of any imported business file.
const LEGACY_FORMATS = new Set([FORMAT, 'dsh-bili-scroll-plus-backup'])
function normalizeHistoricalBackup(backup) {
  if (backup?.schema !== 1) return backup
  if (!LEGACY_FORMATS.has(backup.format)) throw Error('不支持的旧版备份格式')
  if (!backup.config || typeof backup.config !== 'object' || Array.isArray(backup.config) ||
      !backup.files || typeof backup.files !== 'object' || Array.isArray(backup.files) ||
      !backup.sqlite || typeof backup.sqlite !== 'object' || Array.isArray(backup.sqlite))
    throw Error('旧版备份缺少必要的设置、业务文件或 SQLite 字段')
  // A manifest calculated now is only an internal adapter for the *structure*
  // validator, never proof the original SHA-256 existed or bytes were untampered.
  const files=backup.files,config=backup.config,sqlite=backup.sqlite
  return {format:FORMAT,schema:SCHEMA,createdAt:backup.createdAt,version:backup.version,
    config,files,sqlite,manifest:{algorithm:'sha256',
      files:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,digest(v)])),
      config:digest(config),sqlite:digest(sqlite)}}
}
export function backupAuthenticity(backup) {
  return backup?.schema===1&&LEGACY_FORMATS.has(backup.format)?'legacy-unsealed':'sha256-verified'
}
const digest=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex')
const memoryTrees=['life-memory','long-term-memory']
const memorySingleFiles=[WATCH_HISTORY_FILE,'account-provenance-v1.json','character-identity.json','personality-evolution/v1.json','detail-protection/revocations-v1.json']
const memoryItem=name=>memorySingleFiles.includes(name)||memoryTrees.some(dir=>name.startsWith(dir+'/'))
// Describe the same core coverage required by the existing rollback validator.
// Presence is not proof of private scope, character continuity or restore eligibility.
const memoryCoreCoverage=files=>({episodic:Object.hasOwn(files,'life-memory/episodic.json'),longTerm:Object.keys(files).some(name=>name.startsWith('long-term-memory/'))})
const memoryDirectory=dir=>memoryTrees.some(tree=>dir===tree||dir.startsWith(tree+'/'))||memorySingleFiles.some(name=>name.startsWith(dir+'/'))
const MAX_FILE = 16 * 1024 * 1024
// Only the portable authority projection follows the approved episodic ceiling.
const portableFileLimit=name=>name==='life-memory/episodic.json'?Math.max(MAX_FILE,EPISODIC_MAX_FILE_BYTES):MAX_FILE
const MAX_TOTAL = 192 * 1024 * 1024
const MAX_ITEMS = 15000
const ROOT_FILES = new Set([
  WATCH_HISTORY_FILE,
  'character-identity.json', 'account-provenance-v1.json', 'state.json', 'seen.md', 'duty.md', 'verify-state.json', 'uid-cache.json',
  'comment-meme-rules.json', 'main-session-memory.json', 'session-watch-history.json',
  // Sensitive per-UID private preference observations and outreach drafts are NOT
  // included in portable general business backups. They remain local.
  'video-recommendations.json', 'owner-todos.json', 'emotion-recall.json',
  'dm-autoreply-state.json', 'comment-interact-state.json', 'comment-ledger-import-v1.json',
  'confirmed-comment-recipients.json',
])
const DIR_RULES = new Map([
  ['persona-growth',/^(?:v1|previous)\.json$/],
  ['personality-evolution',/^v1\.json$/],
  // Historical dev.4 claim receipts are archived/backup-only in dev.5; never replay.
  ['video-wish-claims',/^[a-zA-Z0-9_-]{1,110}--[a-zA-Z0-9_-]{1,110}\.json$/],
  ['seen',/^\d{4}-\d{2}\.md$/],
  ['out',/^\d{4}-\d{2}-\d{2}\.md$/],
  ['reports',/^[\w.-]{1,100}\.(?:md|json)$/],
  ['digest',/^[\w.-]{1,100}\.(?:md|json)$/],
  ['comment-video-context',/^BV[A-Za-z0-9]{10}\.json$/],
  ['mention-diagnostics',/^\d{4}-\d{2}-\d{2}\.jsonl$/],
  ['meme-diagnostics',/^\d{4}-\d{2}-\d{2}\.jsonl$/],
  ['vision-events',/^\d{4}-\d{2}-\d{2}\.jsonl$/],
  ['model-usage',/^\d{4}-\d{2}\.jsonl$/],
  ['dynamic-sync',/^[\w.-]{1,100}\.(?:json|jsonl)$/],
  ['long-term-memory',/^[a-zA-Z0-9_-]{1,180}\.json$/],
  ['life-memory',/^(?:candidates|interests|emotional-state|episodic|event-outbox|private-insights)\.json$/],
  ['detail-protection',/^revocations-v1\.json$/],
  ['life-memory/archive',/^20\d{2}-(?:0[1-9]|1[0-2])\.jsonl$/],
  ['daily-dynamic',/^drafts\.json$/],
])
const SQL_PATHS = new Set(['meme-memory.sqlite3', 'public-comment-quota.sqlite3', 'video-actions.sqlite3', 'dynamic-sync/dynamic-limit.sqlite3','daily-dynamic/publish-quota.sqlite3'])

export function allowedPath(path) {
  if (typeof path !== 'string' || path.length > 180 || path.includes('\\') || path.includes('..') || path.startsWith('/')) return false
  if(path===RETAINED_THOUGHT_BACKUP_FILE)return true // export-only synthetic projection
  const parts = path.split('/')
  if (parts.length === 1) return ROOT_FILES.has(path)
  if(parts.length===5&&parts[0]==='life-memory'&&parts[1]==='details'&&parts[2]==='v1'&&/^[a-f0-9]{16}$/.test(parts[3])&&/^e-[a-f0-9]{18}\.json$/.test(parts[4]))return true
  if (parts.length < 2 || parts.length > 3) return false
  return !!DIR_RULES.get(parts.slice(0,-1).join('/'))?.test(parts.at(-1))
}

// An allowed file that is linked, inaccessible or not a regular file is not
// "absent". Failing the export prevents false complete backups and prevents
// a repair from using another directory's archive as the live witness.
const existingNode=path=>{try{return lstatSync(path)}catch(e){if(e.code==='ENOENT')return null;throw e}}
function backupDirectoryNode(root,relative){
 const parts=relative.split('/')
 for(let i=1;i<=parts.length;i++){
  const path=storageDataPath(root,...parts.slice(0,i)),st=existingNode(path)
  if(!st)return null
  if(!st.isDirectory()||st.isSymbolicLink())throw Error('备份目录存在链接或非目录节点：'+relative)
 }
 return storageDataPath(root,...parts)
}
export function collectBackupFiles(root,{includePrivate=false,memoryOnly=false,thoughtProjection=false}={}) {
  const data = {}, stats = { bytes: 0, count: 0 }
  const add = (relative) => {
    if (!allowedPath(relative) || (memoryOnly&&!memoryItem(relative)) || (!includePrivate && relative==='life-memory/private-insights.json')) return
    const parts=relative.split('/')
    if(parts.length>1&&!backupDirectoryNode(root,parts.slice(0,-1).join('/')))return
    const path = storageDataPath(root, ...parts)
    const s = existingNode(path)
    if (!s) return
    if (!s.isFile() || s.isSymbolicLink() || s.nlink!==1) throw Error('备份文件存在链接或非普通文件：'+relative)
    if(s.size>portableFileLimit(relative))throw Error('数据文件过大，未进行不完整备份：'+relative)
    const episodic=relative==='life-memory/episodic.json'?readAuthoritativeEpisodicSnapshot(path):null
    const size=episodic?episodic.bytes.length:s.size
    if (size > portableFileLimit(relative)) throw Error('数据文件过大，未进行不完整备份：'+relative)
    // Refuse before export, never silently omit historical records or details.
    stats.bytes += size; stats.count++
    if (stats.count > MAX_ITEMS || stats.bytes > MAX_TOTAL) throw Error(
      `业务数据超过安全备份上限（192 MB / 15000 文件）；已扫描 ${stats.count} 个文件、${(stats.bytes/1048576).toFixed(1)} MB。请使用分批归档方案，不要删除 Life 记忆或省略文件。`
    )
    let content=episodic?.text??readFileSync(path,'utf8')
    if(relative==='life-memory/episodic.json'){const snapshot=JSON.parse(content);if(Object.hasOwn(snapshot,'pendingVisualDetails')&&(!Array.isArray(snapshot.pendingVisualDetails)||snapshot.pendingVisualDetails.length))throw Error('深层记忆仍有待写记录，请恢复后再备份')}
    if(relative==='life-memory/event-outbox.json'){const obj=JSON.parse(content);obj.lastError=safeLifeOutboxDiagnostic(obj.lastError);content=JSON.stringify(obj,null,2)+'\n'}
    if(!includePrivate){
      if(relative==='life-memory/private-insights.json')return
      if(relative.startsWith('long-term-memory/')){
        let obj
        try{obj=validateIdentityBackupContent(content)}catch(e){throw Error('长期记忆备份无效：'+String(e?.message||e).slice(0,120))}
        // The original remains available to owner-confirmed independent memory
        // backup. This portable business snapshot has no revision provenance.
        obj.memories=obj.memories.filter(row=>!restrictedRecognitionRevision(row))
        obj.deleted=obj.deleted.filter(row=>!restrictedRecognitionRevision(row))
        content=JSON.stringify(obj,null,2)+'\n'
      }
      if(relative==='life-memory/episodic.json'){const obj=JSON.parse(content);obj.episodes=(obj.episodes||[]).filter(x=>x.kind!=='private-social'&&x.kind!=='experience').map(portablePrivateImpression);content=JSON.stringify(obj,null,2)+'\n'}
      if(relative==='life-memory/candidates.json'){const obj=JSON.parse(content);obj.candidates=(obj.candidates||[]).filter(x=>x.kind!=='private-social');content=JSON.stringify(obj,null,2)+'\n'}
      if(relative==='life-memory/event-outbox.json'){const obj=JSON.parse(content);obj.pending=(obj.pending||[]).filter(row=>!(row.events||[]).some(e=>e.kind==='private-social'||e.kind==='experience'));content=JSON.stringify(obj,null,2)+'\n'}
      if(relative==='personality-evolution/v1.json'){
        // Anonymous private learning signals also stay out of portable
        // business backups, even though public-facing trait prose is generic.
        const obj=JSON.parse(content)
        for(const trait of Object.values(obj.traits||{}))if(Array.isArray(trait?.evidence))
          trait.evidence=trait.evidence.filter(e=>e.kind!=='private-social')
        if(Array.isArray(obj.timeline))obj.timeline=obj.timeline.filter(e=>e.source!=='private')
        content=JSON.stringify(obj,null,2)+'\n'
      }
      if(relative.startsWith('life-memory/archive/')){content=content.split('\n').filter(Boolean).filter(line=>!['private-social','experience'].includes(JSON.parse(line)?.event?.kind)).join('\n')+'\n'}
    }
    data[relative] = content
  }
  const episodicPath=storageDataPath(root,'life-memory','episodic.json')
  if(backupDirectoryNode(root,'life-memory')&&!existingNode(episodicPath))resolveEpisodicAuthority(episodicPath)
  for (const name of ROOT_FILES) if(name!=='account-provenance-v1.json'&&name!==WATCH_HISTORY_FILE)add(name)
  // Export only established UID/tag provenance, never credentials or grants.
  const binding=existingNode(join(root,'account-binding.json'))
  if(binding&&data['character-identity.json']){
    if(!binding.isFile()||binding.isSymbolicLink()||binding.size>262144)throw Error('账号归属账本不安全')
    const ledger=JSON.parse(readFileSync(join(root,'account-binding.json'),'utf8')),character=JSON.parse(data['character-identity.json'])
    if(ledger.version!==1||ledger.characterId!==character.id||!Array.isArray(ledger.accounts)||ledger.accounts.length>100)throw Error('备份角色与账号归属账本不一致')
    const scopes=[]
    for(const row of ledger.accounts){
      const uid=String(row.uid||'');if(!/^[1-9]\d{0,18}$/.test(uid))throw Error('账号归属 UID 非法')
      const folder=backupDirectoryNode(root,'accounts/'+uid);if(!folder)continue
      const path=join(folder,'life-account-scope.json'),st=existingNode(path);if(!st)continue
      if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>2048)throw Error('账号归属文件不安全')
      const x=JSON.parse(readFileSync(path,'utf8'));if(x.version!==1||x.uid!==uid||!/^[a-f0-9]{16}$/.test(x.tag))throw Error('账号归属文件不匹配')
      scopes.push({uid,tag:x.tag})
    }
    if(scopes.length)data['account-provenance-v1.json']=JSON.stringify({version:1,characterId:character.id,scopes})+'\n'
  }
  for (const [dir, rule] of DIR_RULES) {
    // A standalone memory export must not inspect or budget unrelated business
    // directories. Keep the same allowlist and all checks for included data.
    if(memoryOnly&&!memoryDirectory(dir))continue
    const folder = backupDirectoryNode(root,dir)
    if (!folder) continue
    for (const item of readdirSync(folder, { withFileTypes: true })) {
      if (rule.test(item.name)) add(dir+'/'+item.name)
    }
  }
  // Only owner-confirmed standalone memory backups include private-session
  // details. Portable business backups retain their existing public scope.
  const detailsRoot=backupDirectoryNode(root,'life-memory/details/v1')
  if(detailsRoot){
    for(const dir of [storageDataPath(root,'life-memory'),storageDataPath(root,'life-memory','details'),detailsRoot])
      if(lstatSync(dir).isSymbolicLink()||!lstatSync(dir).isDirectory())throw Error('深层记忆备份路径不安全')
    const main=storageDataPath(root,'life-memory','episodic.json')
    if(!existsSync(main))throw Error('存在深层附件却缺少可衰减主记忆，拒绝不完整备份')
    const episodes=expandVideoObservationGroups(readAuthoritativeEpisodicSnapshot(main).snapshot.episodes||[])
    const eligible=new Map(episodes.filter(e=>e.stage==='clear'&&e.kind==='watch'&&(e.visibility==='public-event'||includePrivate&&e.visibility==='private-session')&&/^[a-f0-9]{16}$/.test(String(e.accountTag||''))).map(e=>[e.id,e]))
    const store=createLifeMemoryDetailStore({dataDir:root})
    for(const tag of readdirSync(detailsRoot)){
      if(!/^[a-f0-9]{16}$/.test(tag))throw Error('未知的深层账号目录')
      const folder=join(detailsRoot,tag)
      if(lstatSync(folder).isSymbolicLink()||!lstatSync(folder).isDirectory())throw Error('深层附件目录不安全')
      for(const filename of readdirSync(folder)){
        if(!/^e-[a-f0-9]{18}\.json$/.test(filename))continue
        const id=filename.slice(0,-5),episode=eligible.get(id)
        if(!episode||episode.accountTag!==tag)continue
        const checked=store.read(episode,{limitBytes:16384})
        if(!checked.ok)throw Error('深层附件来源验证失败，备份已停止：'+checked.reason)
        add(['life-memory','details','v1',tag,filename].join('/'))
      }
    }
  }
  if(memoryOnly&&data['account-provenance-v1.json']){
    const content=exportPortableWatchHistory(root,JSON.parse(data['account-provenance-v1.json']).scopes,MAX_FILE)
    if(content)data[WATCH_HISTORY_FILE]=content // synthetic export, validated and budgeted below
  }
  if(memoryOnly&&includePrivate&&thoughtProjection)data[RETAINED_THOUGHT_BACKUP_FILE]=exportRetainedThoughtBackup(root,{maxBytes:portableFileLimit(RETAINED_THOUGHT_BACKUP_FILE)})
  return data
}

export function createBackup({root, config, sqlite = {}, version = ''}) {
  return buildBusinessBackup(collectBackupFiles(root),config,sqlite,version)
}
// Capture files synchronously as before; only yield after the snapshot has
// been collected, so progress reporting never interleaves live file reads.
export async function createBackupWithProgress({root,config,sqlite={},version=''},progress){
  const files=collectBackupFiles(root)
  await progress('manifest')
  return buildBusinessBackup(files,config,sqlite,version)
}
// An empty logical identity store uses the same representation as the
// independent memory exporter. Never replace a captured legacy session store.
export const emptyIdentityMemorySnapshot=()=>JSON.stringify({version:3,scope:'dafeiyu-identity',policy:{},memories:[],traces:[],deleted:[],migration:{legacySessionFiles:[]}})
function buildBusinessBackup(files,config,sqlite,version){
  // Only a newly collected, character-bound episodic snapshot can establish
  // this export-time absence. Collection already refuses unreadable or unsafe
  // files. Do not infer empty memory from a historical imported bundle.
  if(files['character-identity.json']&&files['life-memory/episodic.json']&&!Object.keys(files).some(name=>name.startsWith('long-term-memory/')))
    files['long-term-memory/dafeiyu.json']=emptyIdentityMemorySnapshot()
  const backup = {format:FORMAT,schema:SCHEMA,createdAt:new Date().toISOString(),version,
    config:structuredClone(config),files,sqlite,manifest:{algorithm:'sha256',files:Object.fromEntries(Object.entries(files).map(([k,v])=>[k,digest(v)])),config:digest(config),sqlite:digest(sqlite)},
    exclusions:['表情包图片与素材','B站登录凭证/Cookie','独立密钥','Python环境、模型、缓存与日志','外部 dsh-fish-memory 插件目录（仅内置长期记忆会随本插件备份）','私密好友兴趣/关系观察与社交草稿（不随可携带备份转移）','主人私密视觉深层附件（由独立记忆备份保存）']}
  validateBackup(backup)
  return backup
}

// Shared portable-file validation also applies to a detached rollback target.
function validateIdentityBackupContent(content,bytes=Buffer.byteLength(content,'utf8')){
  if(bytes>IDENTITY_MEMORY_MAX_FILE_BYTES)throw Error('长期记忆文件超过 8MB 安全上限')
  let x
  try{x=JSON.parse(content)}catch{throw Error('无法校验本机长期记忆文件')}
  if (![2,3].includes(x?.version) || !Array.isArray(x.memories) || !Array.isArray(x.traces) || !Array.isArray(x.deleted) || x.memories.length>5000 || x.deleted.length>1500) throw Error('结构不兼容')
  validateSelfRecordRows(x)
  return x
}
export function validateBackup(backup,{allowThoughtProjection=false}={}) {
  const original=backup
  backup=normalizeHistoricalBackup(backup)
  if (!backup || typeof backup !== 'object' || Array.isArray(backup) || backup.format!==FORMAT || backup.schema !== SCHEMA) throw Error('不是兼容的大肥鱼数据备份（格式版本不支持）')
  if (!backup.config || typeof backup.config !== 'object' || Array.isArray(backup.config)) throw Error('备份缺少设置项')
  if (!backup.files || typeof backup.files !== 'object' || Array.isArray(backup.files)) throw Error('备份缺少业务数据')
  if (!backup.sqlite || typeof backup.sqlite !== 'object' || Array.isArray(backup.sqlite)) throw Error('备份缺少数据库字段')
  if(backup.manifest?.algorithm!=='sha256'||!backup.manifest.files||
    digest(backup.config)!==backup.manifest.config||digest(backup.sqlite)!==backup.manifest.sqlite||
    Object.keys(backup.manifest.files).length!==Object.keys(backup.files).length)
    throw Error('备份完整性校验失败：配置或数据库被修改/缺少清单')
  for(const [name,content] of Object.entries(backup.files))if(backup.manifest.files[name]!==digest(content))throw Error('备份完整性校验失败：'+name)
  let total = 0, count = 0
  for (const [file, content] of Object.entries(backup.files)) {
    if (!allowedPath(file) || typeof content !== 'string') throw Error('备份包含不允许恢复的路径：'+String(file).slice(0,90))
    const bytes = Buffer.byteLength(content, 'utf8'); total += bytes; count++
    if (bytes > portableFileLimit(file) || total > MAX_TOTAL || count > MAX_ITEMS) throw Error('备份文件内容超过安全限制')
    if(file===RETAINED_THOUGHT_BACKUP_FILE){
      if(!allowThoughtProjection)throw Error('自主想法仅属于独立人生记忆备份')
      parseRetainedThoughtBackup(content)
    }
    if(file==='confirmed-comment-recipients.json'){
      try{
        const x=JSON.parse(content)
        if(x?.version!==1||!x.entries||typeof x.entries!=='object'||Array.isArray(x.entries)||Object.keys(x.entries).length>8000)throw Error('格式不兼容')
        for(const [key,row] of Object.entries(x.entries)){
          if(!/^BV[0-9A-Za-z]{10}:[1-9]\d{5,29}$/.test(key)||!/^[1-9]\d{0,18}$/.test(String(row?.uid||''))||
            String(row?.name||'').length>60||String(row?.comment||'').length>420)throw Error('接收人字段不合法')
        }
      }catch(e){throw Error('评论接收人备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if(file==='personality-evolution/v1.json'){
      try{
        const x=JSON.parse(content),ids=['social_openness','curiosity','assertiveness','patience','boundaries']
        if(x?.version!==1||typeof x.enabled!=='boolean'||!x.traits||typeof x.traits!=='object'||Array.isArray(x.traits)||!Array.isArray(x.timeline)||x.timeline.length>160)throw Error('版本或结构不兼容')
        for(const [id,row] of Object.entries(x.traits)){
          if(!ids.includes(id)||!row||!Array.isArray(row.evidence)||row.evidence.length>100)throw Error('非法成长特质')
          for(const e of row.evidence)if(!e||!/^\w{24}$/.test(String(e.id))||!/^\d{4}-\d\d-\d\d$/.test(String(e.day))||![-1,1].includes(e.direction))throw Error('非法人格证据')
        }
        for(const e of x.timeline)if(!ids.includes(e.trait)||typeof e.at!=='string'||e.at.length>32)throw Error('非法人格时间线')
      }catch(e){throw Error('人格成长备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if(file===WATCH_HISTORY_FILE)validatePortableWatchHistory(content,JSON.parse(backup.files['account-provenance-v1.json']||'null')?.scopes||[])
    if(file==='account-provenance-v1.json'){
      const x=JSON.parse(content),id=JSON.parse(backup.files['character-identity.json']||'null')?.id
      if(x?.version!==1||!id||x.characterId!==id||!Array.isArray(x.scopes)||x.scopes.length>100||x.scopes.some(r=>!r||!/^[1-9]\d{0,18}$/.test(r.uid)||!/^[a-f0-9]{16}$/.test(r.tag))||new Set(x.scopes.map(r=>r.uid)).size!==x.scopes.length||new Set(x.scopes.map(r=>r.tag)).size!==x.scopes.length)throw Error('备份账号归属不合法')
    }
    if(file==='character-identity.json'){
      try{const x=JSON.parse(content)
        if(x?.version!==1||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(x.id||''))||!Number.isSafeInteger(Number(x.createdAt)))throw Error('身份结构不兼容')
      }catch(e){throw Error('鱼鱼角色身份备份无效：'+String(e?.message||e).slice(0,100))}
    }
    if(file==='life-memory/private-insights.json'){
      try{const x=JSON.parse(content);if(![1,2].includes(x.schema)||!Array.isArray(x.rows)||x.rows.length>700)throw Error('私密反思数据格式不兼容')
       for(const r of x.rows)if(!r||!/^pi-[a-f0-9]{18}$/.test(String(r.id))||!['owner-private','friend-private'].includes(r.visibility)||typeof r.text!=='string'||r.text.length>480||Object.hasOwn(r,'recognitionRevision')&&(x.schema!==2||r.visibility!=='owner-private'||r.subjectUid!=='owner'||!/^[a-f0-9]{16}$/.test(r.accountTag||'')||!Number.isSafeInteger(r.recognitionRevision)||r.recognitionRevision<1)||Object.hasOwn(r,'released')&&(x.schema!==2||r.released!==true||!r.recognitionRevision)||r.reflectionKey!=null&&!/^pr-[a-f0-9]{64}-\d{1,2}$/.test(String(r.reflectionKey)))throw Error('私密反思条目不合法')
      }catch(e){throw Error('私密反思备份无效：'+String(e?.message||e).slice(0,100))}
    }
    if(file.startsWith('life-memory/details/v1/')){
      try{const row=JSON.parse(content);if(row?.schema!=='life-memory-detail/v1'||!/^e-[a-f0-9]{18}$/.test(row.parentMemoryId)||row.accountTag!==file.split('/')[3]||!['public-event','private-session'].includes(row.visibility)||!row.parentFingerprint||!Array.isArray(row.fragments))throw Error('结构不合法');validateDetailFragments(row.fragments)}catch(e){throw Error('深层记忆附件无效：'+String(e?.message||e).slice(0,90))}
    }
    if(file==='detail-protection/revocations-v1.json'){
      try{const row=JSON.parse(content);if(row?.version!==1||!Array.isArray(row.ids)||row.ids.length>200000||row.ids.some(v=>!/^e-[a-f0-9]{18}$/.test(v)))throw Error('遗忘记录无效')}catch(e){throw Error('深层记忆遗忘保护无效：'+String(e?.message||e).slice(0,90))}
    }
    if(file==='life-memory/episodic.json'){
      try{const x=JSON.parse(content);if(Object.hasOwn(x||{},'pendingVisualDetails')&&(!Array.isArray(x.pendingVisualDetails)||x.pendingVisualDetails.length))throw Error('备份不可携带未完成的深层写入');if(x?.version!==1||!Array.isArray(x.episodes)||!Array.isArray(x.archiveKeys)||x.episodes.length>EPISODIC_MAX_EPISODES||x.archiveKeys.length>30000||expandVideoObservationGroups(x.episodes).some(e=>!e||!['clear','fuzzy','trace','forgotten'].includes(e.stage)||typeof e.id!=='string'||typeof e.text!=='string'||e.kind==='experience'&&!validGeneralExperienceEpisode(e)||(!validEmotionImprint(e.emotionImprint)||e.emotionImprint!==undefined&&(e.stage==='forgotten'||!['experience','private-social','watch','social','action'].includes(e.kind)))))throw Error('结构不兼容')}
      catch(e){throw Error('可衰减记忆备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if(file==='life-memory/event-outbox.json'){
      const x=JSON.parse(content)
      for(const row of Array.isArray(x?.pending)?x.pending:[])for(const e of Array.isArray(row?.events)?row.events:[])if(e?.kind==='experience'){const clean=normalizeGeneralExperience(e);if(!clean||e.accountTag!==(row.accountTag||'')||Object.keys(e).some(k=>!Object.hasOwn(clean,k)))throw Error('通用经历待补偿记录无效')}else if(e?.kind==='private-social'&&!validEmotionImprint(e.emotionImprint))throw Error('私密经历情绪印记无效')
    }
    if(file.startsWith('life-memory/archive/')){
      try{for(const line of content.split('\n').filter(Boolean)){if(line.length>20000)throw Error('单条档案过长');const x=JSON.parse(line);if(x.version!==1||typeof x.id!=='string'||!x.event||typeof x.event!=='object'||Object.hasOwn(x,'originalPublicWatchSha256')&&!/^[a-f0-9]{64}$/.test(x.originalPublicWatchSha256)|| (x.event.kind==='watch-feeling-update'||x.id.startsWith('watch-feeling-update:'))&&!validPublicWatchFeelingUpdate(x)||x.event.kind==='experience'&&(x.event.redacted!==true||Object.keys(x.event).some(k=>!['kind','key','at','accountTag','visibility','redacted'].includes(k))))throw Error('事件不合法')}}
      catch(e){throw Error('永久档案备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if (file.startsWith('long-term-memory/')) {
      try {
        validateIdentityBackupContent(content,bytes)
      } catch (e) { throw Error('长期记忆备份无效：'+String(e?.message||e).slice(0,120)) }
    }
    if (file === 'owner-todos.json') {
      try {
        const x=JSON.parse(content),types=['watch_video','like_video','inspect_my_space','inspect_creator_videos','search_videos','check_notifications','collect_video','follow_creator','unfollow_creator','comment_video','dm_friend'],statuses=['open','deferred','running','done','dismissed','uncertain','blocked']
        if(x?.version!==1||!Array.isArray(x.items)||x.items.length>500)throw Error('待办数量或版本不合法')
        for(const t of x.items){
          if(!t||typeof t!=='object'||typeof t.id!=='string'||t.id.length>80||!types.includes(t.type)||!statuses.includes(t.status))throw Error('待办结构不合法')
          for(const [k,max] of [['title',120],['note',220],['topic',120],['folderTitle',40],['sourceKey',240],['lastError',220],['resultSummary',420],['text',2000]])if(t[k]!=null&&(typeof t[k]!=='string'||t[k].length>max))throw Error('待办文本字段不合法：'+k)
          if(t.bvid&& !/^BV[0-9A-Za-z]{10}$/.test(t.bvid))throw Error('待办 BV 号不合法')
          if(t.uid&& !/^[1-9]\d{0,18}$/.test(String(t.uid)))throw Error('待办 UID 不合法')
          if(t.ownerAuthorized!==true&&t.ownerAuthorized!==false)throw Error('待办授权字段不合法')
        }
      } catch(e) { throw Error('自主待办备份无效：'+String(e?.message||e).slice(0,120)) }
    }
    if (file === 'emotion-recall.json') {
      try {
        const x=JSON.parse(content)
        if(x?.version!==1||!Array.isArray(x.recentKeys)||x.recentKeys.length>80||
          x.recentKeys.some(v=>typeof v!=='string'||v.length>240)||
          !['checks','sent','lastCheckAt','lastSentAt','lastEmotionAt'].every(k=>Number.isFinite(Number(x[k]))&&Number(x[k])>=0)||
          typeof x.lastError!=='string'||x.lastError.length>220||typeof x.lastResult!=='string'||x.lastResult.length>220)
          throw Error('自主回忆账本字段不合法')
      }catch(e){throw Error('自主回忆备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if (file === 'life-memory/emotional-state.json') {
      try{
        const x=JSON.parse(content), moods=['joyful','curious','warm','calm','tired','sad','irritated','neutral'],sources=['dm','comment','life-reflection','social-reflection','main-session','video-model','owner-reset']
        if(![1,2].includes(x?.version)||!x.current||!Array.isArray(x.history)||x.history.length>100||!moods.includes(x.current.mood)||Object.hasOwn(x,'appliedEventKeys')&&(!Array.isArray(x.appliedEventKeys)||x.appliedEventKeys.length>4000||x.appliedEventKeys.some(k=>!/^[a-f0-9]{32}$/.test(String(k)))))throw Error('情绪状态结构不兼容')
        validateEmotionLayers(x)
        for(const k of ['intensity','energy','curiosity','sociality'])if(!Number.isFinite(Number(x.current[k]))||Number(x.current[k])<0||Number(x.current[k])>100)throw Error('情绪数值不合法')
        if(!Number.isFinite(Number(x.current.valence))||Number(x.current.valence)<-100||Number(x.current.valence)>100)throw Error('情绪正向度不合法')
        for(const row of x.history)if(!row||!Number.isFinite(Number(row.at))||!moods.includes(row.mood)||!sources.includes(row.source)||!Number.isFinite(Number(row.intensity))||row.intensity<1||row.intensity>3||row.eventKey!=null&&!/^[a-f0-9]{32}$/.test(String(row.eventKey)))throw Error('情绪历史不合法')
        for(const row of x.history)if(Object.hasOwn(row,'additionalFeelings')&&(x.version!==2||row.mood==='neutral'||checkedAdditionalFeelings(row.additionalFeelings,row.mood)===null))throw Error('情绪历史多感受不合法')
      }catch(e){throw Error('情绪状态备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if (file === 'life-memory/interests.json') {
      try{
        const x=JSON.parse(content)
        if(x?.schema!==1||!Array.isArray(x.entries)||x.entries.length>30)throw Error('兴趣条目数量或格式不合法')
        for(const e of x.entries){
          if(!e||typeof e.topic!=='string'||e.topic.length>48||!Array.isArray(e.evidence)||e.evidence.length>90||!Array.isArray(e.history)||e.history.length>20)throw Error('兴趣条目不合法')
          for(const v of e.evidence)if(!v||typeof v.bvid!=='string'||!/^BV[0-9A-Za-z]{10}$/.test(v.bvid)||typeof v.day!=='string'||v.day.length>12||typeof v.at!=='string'||v.at.length>40)throw Error('兴趣证据不合法')
          // stageOf() can legitimately write legacy-unverified when preserved old evidence has no provable account provenance.
          // Historical state is readable for review, never promoted to autonomous evidence during restore.
          for(const h of e.history)if(!h||typeof h.at!=='string'||h.at.length>40||!['insufficient','legacy-unverified','emerging','growing','stable','quiet',''].includes(String(h.from))||!['legacy-unverified','emerging','growing','stable'].includes(String(h.to)))throw Error('兴趣历史不合法')
        }
      }catch(e){throw Error('兴趣档案备份无效：'+String(e?.message||e).slice(0,120))}
    }
    if (file === 'life-memory/candidates.json') {
      try {
        const x=JSON.parse(content)
        if (x?.version !== 1 || !Array.isArray(x.candidates) || !Array.isArray(x.runs) || x.candidates.length>2500 || x.runs.length>120) throw Error('结构不兼容')
        for (const c of x.candidates) {
          if (!c || typeof c !== 'object' || Array.isArray(c)) throw Error('候选项不是对象')
          if (typeof c.id !== 'string' || !/^c-[a-f0-9]{18}$/.test(c.id)) throw Error('candidate id 不合法')
          if (typeof c.key !== 'string' || c.key.length>220 || !['watch','comment','social','private-social'].includes(c.kind)) throw Error('候选键或类型不合法')
          // Comment experiences can refer to a Bilibili dynamic instead of a video.
          // Validate the real source type; never require a fabricated BV for dynamic comments.
          const videoRef = /^BV[0-9A-Za-z]{10}$/.test(String(c.bvid ?? '')) &&
            (c.dynamicId == null || c.dynamicId === '') && (c.contentType == null || c.contentType === '' || c.contentType === 'video')
          const dynamicRef = c.kind === 'comment' && c.bvid === '' && c.contentType === 'dynamic' &&
            typeof c.dynamicId === 'string' && /^[1-9][0-9]{5,19}$/.test(c.dynamicId)
          const privateRef = c.kind === 'private-social' && c.bvid === '' &&
            (c.dynamicId == null || c.dynamicId === '') && (c.contentType == null || c.contentType === '')
          if (typeof c.bvid !== 'string' || !(privateRef || dynamicRef || (c.kind !== 'private-social' && videoRef))) {
            throw Error('候选视频/动态来源 ID 不合法')
          }
          if (!['pending','reflected','reviewed'].includes(c.status)) throw Error('候选状态不合法')
          if (!Array.isArray(c.memoryIds) || c.memoryIds.length>12 || c.memoryIds.some(v=>typeof v!=='string'||v.length>120)) throw Error('候选关联记忆不合法')
          for (const [k,max] of [['day',20],['time',40],['title',180],['tier',60],['note',260],['recipientName',70],['text',320],['rpid',40],['root',40],['createdAt',40],['reviewedAt',40],['reviewNote',180]]) {
            if (c[k] != null && (typeof c[k] !== 'string' || c[k].length>max)) throw Error('候选文本字段不合法：'+k)
          }
          if (c.retryCount != null && (!Number.isInteger(c.retryCount) || c.retryCount < 0 || c.retryCount > 100)) throw Error('候选重试次数不合法')
          if (c.nextRetryAt != null && (!Number.isFinite(Number(c.nextRetryAt)) || Number(c.nextRetryAt) < 0)) throw Error('候选重试时间不合法')
          if (c.retryPaused != null && typeof c.retryPaused !== 'boolean') throw Error('候选重试暂停标记不合法')
          if (c.lastError != null && (typeof c.lastError !== 'string' || c.lastError.length > 300)) throw Error('候选重试错误过长')
        }
        for (const r of x.runs) {
          if (!r || typeof r !== 'object' || Array.isArray(r)) throw Error('反思运行记录不是对象')
          if (!['ok','error'].includes(r.status) || !Number.isFinite(Number(r.at))) throw Error('反思运行记录不合法')
          if ((r.note!=null && (typeof r.note!=='string'||r.note.length>180)) || (r.error!=null && (typeof r.error!=='string'||r.error.length>300))) throw Error('反思运行文本过长')
        }
        if (x.lastError != null && (typeof x.lastError !== 'string' || x.lastError.length>300)) throw Error('lastError 不合法')
      } catch (e) { throw Error('人生记忆候选备份无效：'+String(e?.message||e).slice(0,120)) }
    }
  }
  for (const [file, content] of Object.entries(backup.sqlite)) {
    if (!SQL_PATHS.has(file) || typeof content !== 'string' || content.length > 34_000_000 || !/^[A-Za-z0-9+/=]+$/.test(content)) throw Error('SQLite 数据不合法：'+String(file).slice(0,90))
  }
  // Never restore an invalid owner-editable rule set; Python would otherwise refuse to search.
  // Backups from older versions may not contain a custom rule file at all.
  let memeRules = null
  if (Object.hasOwn(backup.files, 'comment-meme-rules.json')) {
    try {
      const content=JSON.parse(backup.files['comment-meme-rules.json'])
      memeRules=validateCommentMemeRules(content).rules.length
    } catch (e) {
      throw Error('表情包检索规则备份无效：'+String(e?.message||e).slice(0,120))
    }
  }
  if (Object.keys(backup.config).length > 300) throw Error('设置字段数量异常')
  return {count, databases:Object.keys(backup.sqlite).length, configKeys:Object.keys(backup.config).length, memeRules, createdAt:backup.createdAt||'',integrity:backupAuthenticity(original),legacyUnscoped:!Object.hasOwn(original?.files||{},'character-identity.json'),archiveMonths:Object.keys(backup.files).filter(x=>x.startsWith('life-memory/archive/')).length,episodic:!!backup.files['life-memory/episodic.json'],longTerm:!!backup.files['long-term-memory/dafeiyu.json'],memoryCore:memoryCoreCoverage(backup.files)}
}

/** Reject identity mixing BEFORE SQLite or any business files are restored.
 * On a fresh installation a portable backup may establish the character ID;
 * on an already-bound installation it must NEVER replace a different fish. */
export function validateRestoreIdentity(root, backup,options) {
  validateBackup(backup,options)
  const incoming=backup.files?.['character-identity.json']
  if(!incoming)return {ok:true,legacyBackup:true}
  const identity=JSON.parse(incoming),wanted=identity.id
  for(const name of ['character-identity.json','account-binding.json']) {
    const path=storageDataPath(root,...name.split('/'))
    if(!existsSync(path))continue
    const st=lstatSync(path)
    if(!st.isFile()||st.isSymbolicLink())throw Error('角色身份目标文件不安全：'+name)
    let prior
    try{prior=JSON.parse(readFileSync(path,'utf8'))}catch{throw Error('本机角色身份文件损坏，不能恢复业务备份')}
    const present=name==='account-binding.json'?prior?.characterId:prior?.id
    if(!present||present!==wanted||name==='character-identity.json'&&Number(prior.createdAt)!==Number(identity.createdAt))throw Error('备份属于不同的鱼鱼角色；不能覆盖本机身份与人生记忆，请使用独立资料目录恢复')
  }
  return {ok:true,characterId:wanted}
}

// A portable backup is not proof of the latest permissions or action state.
// Only editable preferences and user-authored rules can be applied to a running
// identity. Never replay a stale ledger, private memory or SQLite snapshot.
const EDITABLE_BACKUP_FILES=new Set(['duty.md','comment-meme-rules.json'])
const EDITABLE_BACKUP_SETTINGS=new Set(['personaPrompt','characterLore','coreInterestTopics','keywords','visionPrompt','memeRulesPrompt','commentMemePrompt','asrLanguage','reportLevel'])
const sameBackupValue=(a,b)=>a===b||JSON.stringify(a)===JSON.stringify(b)
// One explicit policy for the live portable restore. Unknown and authority-
// bearing settings are deliberately not interpreted as preferences.
const RESTORE_GROUPS=Object.freeze([
 {id:'identity',title:'人格、兴趣与用户规则',keys:['personaPrompt','characterLore','coreInterestTopics','keywords','reportLevel','memeRulesPrompt','commentMemePrompt'],files:['duty.md','comment-meme-rules.json']},
 {id:'memory',title:'记忆与反思',keys:['mainSessionMemoryHalfLifeDays','mainSessionMemoryThreshold','mainSessionMemoryMaxItems','mainSessionMemoryMaxChars','mainSessionMemoryDailyQuota','mainSessionMemoryFactsMax','mainSessionMemoryConsolidationEnabled','mainSessionMemorySemanticEnabled','mainSessionMemoryCandidates','mainSessionMemorySearchDailyLimit','mainSessionReflectionMinCandidates','mainSessionReflectionBatchSize','mainSessionReflectionIntervalHours','mainSessionReflectionDailyBatches','socialMemoryHalfLifeNewDays','socialMemoryHalfLifeKnownDays','socialMemoryHalfLifeFamiliarDays','socialMemoryHalfLifeFriendDays','socialMemoryHalfLifeWhitelistDays','socialMemoryHalfLifeOwnerDays']},
 {id:'messages',title:'消息感知与请求保护',keys:['dmSentinelMinutes','socialSentinelMinutes','dmReconciliationMinutes','socialReconciliationMinutes','dmActivePollEnabled','dmOwnerPollEnabled','dmOwnerPollSeconds','dmOwnerActivePollSeconds','dmActivePollSeconds','dmActiveWindowSeconds','dmWatchMinutes','dmQuietMaxMinutes','dmDetailMaxSessions','dmDetailSpacingMs','commentReplyWatchMinutes','commentAtWatchMinutes','commentTopWatchMinutes','biliReadMinuteLimit','biliReadHourLimit']},
 {id:'perception',title:'视频感知与探索偏好',keys:['visionPrompt','visionFrames','asrLanguage','homeRecommendationsEnabled','memeMemoryMaxEntries','minVideoViews','minVideoLikes','minVideoReplies']},
 {id:'textModels',title:'已验证文字模型路线',keys:['pluginDefaultModelProvider','pluginDefaultModelId','videoModelProvider','videoModelId','behaviorDecisionModelProvider','behaviorDecisionModelId','interactionModelProvider','interactionModelId','mainSessionMemoryModelProvider','mainSessionMemoryModelId','mainSessionReflectionModelProvider','mainSessionReflectionModelId','dailyDynamicModelProvider','dailyDynamicModelId','ownerDmAgentModelProvider','ownerDmAgentModelId','memeRulesModelProvider','memeRulesModelId'],verify:true},
 {id:'asr',title:'本地语音识别',keys:['asrModel','transcribe'],verify:true},
 {id:'preferences',title:'日常使用偏好',keys:['visionBoardTiles','dmContextMessages','dmP6MaxBubbles','ownerDmAgentContextTurns','ownerDmAgentContextChars','mainSessionSyncMinutes','mainSessionDailyBatches','mainSessionBatchSize','emotionRecallCandidateLimit','emotionRecallHistoryLimit','emotionRecallRecentDays','emotionRecallMinAgeDays']},
 {id:'diagnostics',title:'诊断与日志偏好',keys:['diagMentionEnabled','diagDynamicEnabled','diagVisionEnabled','diagMemeEnabled','diagAtInviteEnabled','diagReplyInboxEnabled','visionDebug','commentMemesDebug']},
])
export function portableDisasterPlan(business,memory=null){
  if(!business&&!memory)throw Error('请选择至少一份备份')
  if(business?.format==='dafeiyu-life-memory-backup'){if(memory)throw Error('不能选择两份独立记忆备份');memory=business;business=null}
  if(business)validateBackup(business)
  if(memory)inspectLifeMemoryBackup(memory)
  const bId=business?.files?.['character-identity.json'],mId=memory?.files?.['character-identity.json']
  const b=bId?JSON.parse(bId):null,m=mId?JSON.parse(mId):null
  if(business&&memory&&(!b||!m||b.id!==m.id||b.createdAt!==m.createdAt))throw Error('两份备份无法确认属于同一角色；请分别选择，不会混合不同人生')
  const identity=m||b||null,files={...(business?.files||{}),...(memory?.files||{})}
  const scopes=new Map()
  for(const source of [business,memory])if(source?.files?.['account-provenance-v1.json'])for(const row of JSON.parse(source.files['account-provenance-v1.json']).scopes){
    if(scopes.has(row.uid)&&scopes.get(row.uid)!==row.tag||[...scopes].some(([uid,tag])=>uid!==row.uid&&tag===row.tag))throw Error('两份备份账号归属冲突')
    scopes.set(row.uid,row.tag)
  }
  // A memory backup replaces the entire memory domain, not just overlapping files.
  if(memory&&business)for(const name of Object.keys(files))if(memoryItem(name)&&!Object.hasOwn(memory.files,name)&&name!=='account-provenance-v1.json')delete files[name]
  const config={},saved=business?.config||{}
  const keys=new Set([...RESTORE_GROUPS.flatMap(g=>g.keys),'visionMode','visionNativeModel','visionLocalModel','visionModelProvider','visionModelId','visionReasoningEffort','pluginDefaultModelReasoningEffort','visionLocalThinking','lifeAgentMode','autonomousPlannerEnabled','autonomousPlannerMinutes','autonomousPlannerDailyLimit','autonomousPlannerStartHour','autonomousPlannerEndHour','autonomousPlannerActivityWindows','videoAgentMinIntervalMinutes','videoAgentReadTargetPerRound','videoAgentPickTargetPerRound'])
  // Retain additional non-authority preferences, not machine paths, old session IDs or grants.
  for(const key of ['perDay','pickPerRound','quotaPreset','dmReplyPerDay','dmContextMessages','dmP6MaxBubbles','naturalThoughtOwnerMinutes','naturalThoughtIntimateMinutes','naturalThoughtFamiliarMinutes','naturalThoughtStrangerMinutes','naturalThoughtChancePercent','dmStrangerMaxReplies','dmStrangerText','dmApprovalPhrase','interactionContextMode','videoReasoningEffort','behaviorDecisionReasoningEffort','interactionReasoningEffort','memeRulesReasoningEffort','mainSessionMemoryReasoningEffort','mainSessionReflectionReasoningEffort','ownerDmAgentReasoningEffort','dailyDynamicReasoningEffort','visionBoardTiles','localModelCpuOnly','commentMemesPerDay','commentMemesPerRound','commentPerRound','commentTopCount','commentTopVideoCount','commentReplyHotCount','commentReplyPerPoll','commentReplyPerDay','commentOwnTopPerUser','commentOwnNestedPerUser','commentDailyLimit','commentTopCooldownMinutes','commentReplyCooldownMinutes','dynamicDailyLimit','dailyDynamicDailyLimit','autoVideoLikeDailyLimit','socialRhythmCrossChannelMinutes','socialRhythmDailyPerPerson','socialOutreachDailyLimit','ownerContactPreset','ownerContactStartHour','ownerContactEndHour','ownerContactCooldownMinutes','ownerContactDailyLimit','ownerContactSilenceMinutes','ownerTodoReviewMinutes','ownerTodoFollowupCooldownMinutes','ownerTodoFollowupDailyLimit','ownerTodoFollowupMinIntervalMinutes','ownerTodoFollowupPollMinutes','ownerTodoFollowupQuietEnabled','ownerTodoFollowupQuietStartHour','ownerTodoFollowupQuietEndHour','ownerDmAgentContextTurns','ownerDmAgentContextChars','mainSessionSyncMinutes','mainSessionDailyBatches','mainSessionBatchSize','emotionSystemEnabled','emotionRecallDailyLimit','emotionRecallCooldownHours','emotionRecallStartHour','emotionRecallEndHour','emotionRecallCandidateLimit','emotionRecallHistoryLimit','emotionRecallRecentDays','emotionRecallMinAgeDays','emotionRecallEmotionMinIntensity','emotionRecallEmotionMaxAgeHours','memeMemoryEnabled','commentMemesEnabled','autonomousSocialAttentionDailyLimit'])keys.add(key)
  for(const key of keys)if(Object.hasOwn(saved,key))config[key]=saved[key]
  Object.assign(config,{masterEnabled:false,lifeOwnerRecognitionExpressionEnabled:false,visionEnabled:false,mainSessionMemoryEmbeddingEnabled:true,peakValley:false,interactionRepliesEnabled:false,dailyDynamicEnabled:false,dailyDynamicDraftOnly:true,autoVideoLike:false,autoVideoCollect:false,agentFollowEnabled:false,ownerSpontaneousChatEnabled:false,autoComment:false,ownerCommentLikeEnabled:false,ownerCommentDraftEnabled:false,ownerCommentPublishEnabled:false,ownerCommentSocialPublishEnabled:false,ownerCommentNaturalAckEnabled:false,ownerDmActionsEnabled:false,ownerDmLikeEnabled:false,ownerDmCollectEnabled:false,ownerDmFollowEnabled:false,ownerDmCommentPublishEnabled:false,ownerDmDynamicPublishEnabled:false,ownerDmFriendMessageEnabled:false,mainSessionBridgeEnabled:false,socialAutoSend:false})
  // No old pending actions, quota counters, transport state or private recipient
  // cache enters a live queue. Preserve exact bytes for owner-local history.
  const history={},active={}
  const held=name=>[WATCH_HISTORY_FILE,'state.json','verify-state.json','uid-cache.json','main-session-memory.json','video-recommendations.json','owner-todos.json','emotion-recall.json','dm-autoreply-state.json','comment-interact-state.json','comment-ledger-import-v1.json','confirmed-comment-recipients.json','life-memory/event-outbox.json','daily-dynamic/drafts.json'].includes(name)||name.startsWith('dynamic-sync/')||name.startsWith('video-wish-claims/')
  for(const [name,content] of Object.entries(files)){
    if(['character-identity.json','account-provenance-v1.json',RETAINED_THOUGHT_BACKUP_FILE].includes(name))continue
    ;(held(name)?history:active)[name]=content
  }
  // The projection is never installed as a memory file. Only fresh-role
  // disaster reconstruction materializes thought-only native ledgers.
  if(memory?.files?.[RETAINED_THOUGHT_BACKUP_FILE])Object.assign(active,retainedThoughtLedgerFiles(memory.files[RETAINED_THOUGHT_BACKUP_FILE]))
  const businessScopes=business?.files?.['account-provenance-v1.json']?JSON.parse(business.files['account-provenance-v1.json']).scopes:[]
  // The owner can review the original tasks, but a backup is not a fresh
  // commitment, an execution attempt or a permission to contact a person.
  if(history['owner-todos.json']&&businessScopes.length){
    const known=new Set(businessScopes.map(r=>r.uid)),old=JSON.parse(history['owner-todos.json'])
    const items=old.items.filter(r=>known.has(r.accountUid)).map(r=>({...r,restoredHistory:true,ownerAuthorized:false,attemptId:''}))
    if(items.length)active['owner-todos.json']=JSON.stringify({version:1,items,lastUpdatedAt:old.lastUpdatedAt||0,lastAutoReviewAt:0})+'\n'
  }
  // Unknown legacy tags remain unchanged and cannot be rebound to a new UID.
  return {identity,scopes:[...scopes].map(([uid,tag])=>({uid,tag})),businessScopes,active,history,sqlite:business?.sqlite||{},config,originalConfig:saved,
    summary:{kind:business?(memory?'business-and-memory':'business'):'memory',characterId:identity?.id||null,createdAt:memory?.createdAt||business?.createdAt,integrity:business?backupAuthenticity(business):'sha256-verified',activeFiles:Object.keys(active).length,heldFiles:Object.keys(history).length,heldDatabases:Object.keys(business?.sqlite||{}).length,knownAccounts:[...scopes.keys()],unknownProvenance:scopes.size===0,retainedThoughtsIncluded:Boolean(memory?.files?.[RETAINED_THOUGHT_BACKUP_FILE]),willReplace:true}}
}
const RESTORE_LABELS={autonomousSocialAttentionDailyLimit:'社交契机考虑预算',visionEnabled:'视频感知开关',visionBoardTiles:'视觉分镜格数',dmContextMessages:'私信上下文条数',dmP6MaxBubbles:'私信最多气泡数',ownerDmAgentContextTurns:'主人私信上下文轮数',ownerDmAgentContextChars:'主人私信上下文字数',mainSessionSyncMinutes:'主会话同步间隔',mainSessionDailyBatches:'主会话每日同步批次',mainSessionBatchSize:'主会话同步批量',emotionRecallCandidateLimit:'情绪回忆候选数',emotionRecallHistoryLimit:'情绪回忆历史上限',emotionRecallRecentDays:'情绪回忆近期天数',emotionRecallMinAgeDays:'情绪回忆最小年龄',peakWindows:'旧版运行时段（已退役）',dailyDynamicDraftOnly:'仅生成动态草稿',mentionProfiles:'提及对象配置',friendDirectory:'好友目录',mentionMode:'提及模式',favFolderId:'收藏夹 ID',autoVideoLike:'自动点赞授权',autoVideoCollect:'自动收藏授权',agentFollowEnabled:'关注授权',dailyDynamicEnabled:'动态功能开关',mainSessionId:'主会话绑定',mainSessionBridgeEnabled:'主会话桥接',socialAutoSend:'自动外发授权',socialInvitationAutoInspectEnabled:'社交邀请自动查看',ownerCommentAgentEnabled:'主人评论 Agent',ownerCommentLikeEnabled:'主人评论点赞授权',ownerCommentDraftEnabled:'主人评论草稿',ownerCommentSocialPublishEnabled:'主人评论社交发布授权',commentAtWhitelist:'评论提及白名单',ownerSpontaneousChatEnabled:'主动联系主人',socialOutreachEnabled:'社交主动联系',socialLifeIntentEnabled:'社交生活意愿',socialVideoRecommendationsAuthorizedV2:'视频推荐授权',ownerTodoCompletionFollowupEnabled:'主人待办完成后续',socialTodoCompletionFollowupEnabled:'社交待办完成后续',emotionRecallEnabled:'情绪回忆',emotionRecallMainEnabled:'主会话情绪回忆',emotionRecallDmEnabled:'私信情绪回忆',ownerDmAgentReadMainContext:'主人私信读取主会话',ownerDmActionsEnabled:'主人私信动作授权',ownerDmLikeEnabled:'主人私信点赞授权',ownerDmCollectEnabled:'主人私信收藏授权',ownerDmFollowEnabled:'主人私信关注授权',ownerDmCommentPublishEnabled:'主人私信评论发布授权',ownerDmDynamicPublishEnabled:'主人私信动态发布授权',ownerDmFriendMessageEnabled:'主人私信好友消息授权',lifeAgentSocialContextOptIn:'生活社交上下文许可',autoComment:'自动评论授权',masterEnabled:"大肥鱼总开关",dmOwnerUid:"主人 UID",dmWhitelist:"私信白名单",dmStrangerAutonomyEnabled:"陌生人私信自主互动",dmStrangerFirstFixed:"陌生人首次回复策略",commentWatchReplies:"监测评论回复",commentAtEnabled:"评论提及互动",strangerInspirationEnabled:"陌生人启发",socialInvitationEnabled:"社交邀请",visionPythonPath:"视觉 Python 路径",pythonPath:"主 Python 路径",backupDirectory:"备份目录",personaPrompt:'人格提示词',characterLore:'角色背景',coreInterestTopics:'核心兴趣',keywords:'关键词',reportLevel:'报告级别',memeRulesPrompt:'梗规则提示词',commentMemePrompt:'评论表情提示词',visionPrompt:'画面理解提示词',visionFrames:'每次观察帧数',asrLanguage:'语音识别语言',homeRecommendationsEnabled:'首页推荐探索',minVideoViews:'最低播放量',minVideoLikes:'最低点赞数',minVideoReplies:'最低评论数',mainSessionMemoryHalfLifeDays:'普通记忆半衰期（天）',mainSessionMemoryThreshold:'召回证据门槛',mainSessionMemoryMaxItems:'每轮召回条数',mainSessionMemoryMaxChars:'每轮召回字数',mainSessionMemoryDailyQuota:'旧版每日记忆写入额度（已停用）',mainSessionMemoryFactsMax:'长期事实召回上限',mainSessionMemoryConsolidationEnabled:'聊天记忆凝练',mainSessionMemorySemanticEnabled:'AI 辅助记忆检索',mainSessionMemoryCandidates:'AI 检索候选数',mainSessionMemorySearchDailyLimit:'每日 AI 检索额度',mainSessionReflectionMinCandidates:'反思候选门槛',mainSessionReflectionBatchSize:'单批反思上限',mainSessionReflectionIntervalHours:'反思间隔（小时）',mainSessionReflectionDailyBatches:'每日反思批数',socialMemoryHalfLifeNewDays:'新关系半衰期（天）',socialMemoryHalfLifeKnownDays:'认识半衰期（天）',socialMemoryHalfLifeFamiliarDays:'熟人半衰期（天）',socialMemoryHalfLifeFriendDays:'朋友半衰期（天）',socialMemoryHalfLifeWhitelistDays:'白名单半衰期（天）',socialMemoryHalfLifeOwnerDays:'主人半衰期（天）',dmSentinelMinutes:'私信未读计数哨兵（分钟）',socialSentinelMinutes:'互动未读计数哨兵（分钟）',dmReconciliationMinutes:'私信详情一致性核对（分钟）',socialReconciliationMinutes:'互动详情一致性核对（分钟）',dmOwnerPollSeconds:'主人日常检测（秒）',dmOwnerActivePollSeconds:'主人活跃检测（秒）',dmOwnerPollEnabled:'主人优先检测',dmActivePollEnabled:'普通活跃检测',dmActivePollSeconds:'普通活跃检测（秒）',dmActiveWindowSeconds:'活跃窗口（秒）',dmWatchMinutes:'私信最短轮询（分钟）',dmQuietMaxMinutes:'私信最长轮询（分钟）',dmDetailMaxSessions:'私信单轮会话数',dmDetailSpacingMs:'私信详情间隔（毫秒）',commentReplyWatchMinutes:'评论回复检测（分钟）',commentAtWatchMinutes:'评论提及检测（分钟）',commentTopWatchMinutes:'热门评论检测（分钟）',biliReadMinuteLimit:'每分钟读取预算',biliReadHourLimit:'每小时读取预算',lifeAgentMode:'自主生活状态',autonomousPlannerEnabled:'计划员',peakValley:'旧定时器',autonomousPlannerMinutes:'考虑间隔（分钟）',autonomousPlannerDailyLimit:'每日考虑额度',autonomousPlannerStartHour:'开始时段',autonomousPlannerEndHour:'结束时段',videoAgentMinIntervalMinutes:'视频探索间隔（分钟）',videoAgentReadTargetPerRound:'每轮阅读目标',videoAgentPickTargetPerRound:'每轮挑选目标'}
const displayValue=v=>{const text=typeof v==='string'?v:JSON.stringify(v??null);return text.length>360?text.slice(0,360)+'…（预览截断）':v??null}
const timestamp=v=>{const n=typeof v==='number'?v:Date.parse(v);return Number.isFinite(n)&&n>0&&n<=8640000000000000?n:0}
function memoryRows(files,name,key,expand=false){
 if(!Object.hasOwn(files,name))return null
 const rows=JSON.parse(files[name])[key];if(!Array.isArray(rows))return null
 return expand?expandVideoObservationGroups(rows):rows
}
// Count logical observations, not physical packed rows. Never expose text,
// private identities or claim that a backed-up row can be restored.
export function backupMemoryOverview(files={}){
 const episodes=memoryRows(files,'life-memory/episodic.json','episodes',true),long=memoryRows(files,'long-term-memory/dafeiyu.json','memories'),candidates=memoryRows(files,'life-memory/candidates.json','candidates')
 const rowSummary=rows=>rows===null?null:{count:rows.length,lastAt:rows.reduce((n,row)=>Math.max(n,timestamp(row?.at),timestamp(row?.createdAt),timestamp(row?.time)),0)||null}
 const stages=episodes===null?null:Object.fromEntries(STAGES.map(stage=>[stage,episodes.filter(row=>row.stage===stage).length]))
 return {episodes:rowSummary(episodes),stages,longTerm:rowSummary(long),longTermActive:long===null?null:long.filter(row=>!row?.已被取代).length,candidates:rowSummary(candidates),associations:episodes===null?null:(Array.isArray(JSON.parse(files['life-memory/episodic.json']).associations)?JSON.parse(files['life-memory/episodic.json']).associations.length:0),details:Object.keys(files).filter(name=>name.startsWith('life-memory/details/v1/')).length,archiveMonths:Object.keys(files).filter(name=>name.startsWith('life-memory/archive/')).length}
}
// Compare stable record identities, not file size or newest timestamp. Never
// return raw memory text or infer that absence means accidental deletion.
export function backupMemoryDifferences(current={},incoming={}){
 const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value
 const compare=(name,key,expand=false)=>{
  const a=memoryRows(current,name,key,expand),b=memoryRows(incoming,name,key,expand)
  if(a===null||b===null)return null
  const index=rows=>{const map=new Map();for(const row of rows){if(typeof row?.id!=='string'||!row.id||map.has(row.id))return null;map.set(row.id,row)}return map}
  const live=index(a),old=index(b);if(!live||!old)return {comparable:false,reason:'记录缺少唯一身份或身份重复，不能安全逐条比较'}
  let backupOnly=0,currentOnly=0,changed=0,same=0,archived=0,revoked=0,liveForgotten=0
  const samples=[],keys=name==='life-memory/episodic.json'?new Set(JSON.parse(current[name]).archiveKeys||[]):new Set()
  const revokedIds=name==='life-memory/episodic.json'&&current['detail-protection/revocations-v1.json']?new Set(JSON.parse(current['detail-protection/revocations-v1.json']).ids||[]):new Set()
  const sample=(type,row,prior)=>{if(samples.length<12)samples.push({type,at:timestamp(row.at)||timestamp(row.createdAt)||timestamp(row.time)||null,backupStage:type==='currentOnly'?null:row.stage||null,currentStage:type==='currentOnly'?row.stage||null:prior?.stage||null})}
  for(const [id,row] of old){const prior=live.get(id);if(!prior){backupOnly++;if(keys.has(id))archived++;if(revokedIds.has(id))revoked++;sample('backupOnly',row)}else if(JSON.stringify(canonical(prior))!==JSON.stringify(canonical(row))){changed++;if(prior.stage==='forgotten')liveForgotten++;sample('changed',row,prior)}else same++}
  for(const [id,row] of live)if(!old.has(id)){currentOnly++;sample('currentOnly',row)}
  return {comparable:true,backupOnly,currentOnly,changed,same,archived,revoked,liveForgotten,samples}
 }
 return {episodes:compare('life-memory/episodic.json','episodes',true),longTerm:compare('long-term-memory/dafeiyu.json','memories'),candidates:compare('life-memory/candidates.json','candidates')}
}
const modelField=k=>/Model(?:Provider|Id|Path|ReasoningEffort)$|ReasoningEffort$|^(?:visionMode|visionEnabled|visionLocalModel|visionLocalThinking|transcribe|asrModel|mainSessionMemoryEmbeddingEnabled|pythonPath|visionPythonPath|ffmpegPath|dshBin|headlessProfile|workspace|backupDirectory|overlayMcp)$/.test(k)
const delta=(key,before,after)=>({key,label:RESTORE_LABELS[key]||('设置项（'+key+'）'),before:displayValue(before),after:displayValue(after)})
export function previewBusinessRestore(current,incoming,{normalizePatch,verifyGroup, ...scope}={}){
 validateBackup(current);validateBackup(incoming)
 const groups=[],patches={},known=new Set(),knownFiles=new Set()
 for(const spec of RESTORE_GROUPS){
  const raw={},rows=[],files=[]
  for(const key of spec.keys){known.add(key);if(!Object.hasOwn(incoming.config,key)||sameBackupValue(current.config[key],incoming.config[key]))continue
   const value=incoming.config[key],prior=current.config[key]
   rows.push(delta(key,prior,value));raw[key]=value
  }
  for(const name of spec.files||[]){knownFiles.add(name);if(Object.hasOwn(incoming.files,name)&&!sameBackupValue(current.files[name],incoming.files[name]))files.push(name)}
  // A unit is the smallest safely restorable change. Model routes and ASR
  // retain atomic verification; ordinary independent preferences do not block
  // their neighbours. No caller may construct a patch from arbitrary keys.
  const units=[]
  const addUnit=(id,keys,names)=>{
   const selected=Object.fromEntries(keys.map(k=>[k,raw[k]]))
   let reason=''
   try{
    for(const [key,value] of Object.entries(selected)){
     const prior=current.config[key];if(prior===undefined||typeof prior!==typeof value||Array.isArray(prior)!==Array.isArray(value)||value===null||typeof value==='object'&&(!Array.isArray(value)||value.some(x=>typeof x!=='string')))throw Error('旧设置类型或当前字段不兼容：'+key)
    }
    if(keys.length){if(typeof normalizePatch!=='function')throw Error('缺少当前设置校验器');const checked=normalizePatch(selected);for(const [key,value] of Object.entries(selected))if(!sameBackupValue(checked[key],value))throw Error('备份参数超出当前版本范围：'+key)}
    if(keys.length&&(spec.verify||selected.mainSessionMemorySemanticEnabled===true)){if(typeof verifyGroup!=='function')throw Error('缺少当前环境核验器');verifyGroup(spec.id,selected,current.config)}
   }catch(e){reason=String(e?.message||e).slice(0,180)}
   units.push({id,keys,files:names,available:!reason,reason})
   if(!reason)patches[id]={raw:selected,files:names}
   for(const row of rows.filter(r=>keys.includes(r.key)))Object.assign(row,{unitId:id,available:!reason,reason})
  }
  if(spec.verify){if(rows.length)addUnit(spec.id,Object.keys(raw),[])}
  else for(const key of Object.keys(raw))addUnit(spec.id+':'+key,[key],[])
  for(const name of files)addUnit(spec.id+':file:'+name,[],[name])
  if(units.length){
   const available=units.filter(u=>u.available)
   // Legacy group-selection clients can still select an entirely eligible group.
   // Mixed groups require explicit unit IDs so the exact subset is confirmed.
   if(available.length===units.length)patches[spec.id]={raw,files}
   groups.push({id:spec.id,title:spec.title,rows,files,units,available:available.length>0,reason:available.length===units.length?'':available.length?'部分设置需要单独核验；可恢复项仍可选择。':units.map(u=>u.reason).filter(Boolean).join('；').slice(0,360)})
  }
 }
 const life=previewBusinessLifeRestore(current.config,incoming,scope)
 const lifeKeys=['lifeAgentMode','autonomousPlannerEnabled','autonomousPlannerMinutes','autonomousPlannerDailyLimit','autonomousSocialAttentionDailyLimit','autonomousPlannerStartHour','autonomousPlannerEndHour','autonomousPlannerActivityWindows','videoAgentMinIntervalMinutes','videoAgentReadTargetPerRound','videoAgentPickTargetPerRound']
 const lifeRows=[];for(const key of lifeKeys){known.add(key);if(Object.hasOwn(incoming.config,key)&&!sameBackupValue(current.config[key],incoming.config[key]))lifeRows.push(delta(key,current.config[key],incoming.config[key]))}
 if(lifeRows.length&&(!life.available||Object.keys(life.changed).length))groups.push({id:'life',title:'自主生活方案',rows:life.available?Object.entries(life.changed).map(([k,v])=>delta(k,v.before,v.after)):lifeRows,files:[],available:life.available,reason:life.reason||'开启状态需要当前账号及能力核验'})
 const protectedKeys=Object.keys(incoming.config).filter(k=>!known.has(k)&&!sameBackupValue(current.config[k],incoming.config[k]))
 const modelKeys=protectedKeys.filter(modelField),otherKeys=protectedKeys.filter(k=>!modelField(k))
 // Protected values may contain account identifiers, credentials or paths.
 // Show their labels/count only, not their actual values.
 for(const [id,title,keys,reason] of [['models','模型与本机环境',modelKeys,'须在相应模型、安装或能力验收页重新核验；不会直接写入旧路径或模型。'],['protected','权限、会话及其他设置',otherKeys,'当前授权、绑定、任务及未识别的旧字段保持不变。']])if(keys.length)groups.push({id,title,rows:keys.map(key=>({key,label:RESTORE_LABELS[key]||('设置项（'+key+'）'),protected:true})),files:[],available:false,reason})
 const retainedFiles=Object.keys(incoming.files).filter(k=>!knownFiles.has(k)&&!sameBackupValue(current.files[k],incoming.files[k]))
 if(retainedFiles.length||Object.keys(incoming.sqlite).length)groups.push({id:'records',title:'历史业务记录与记忆',rows:[],files:[],recordCount:retainedFiles.length,databases:Object.keys(incoming.sqlite).length,available:false,reason:'检测到历史文件差异或备份数据库，但禁止整体覆盖：旧经历可能已衰减、遗忘或被容量淘汰，旧任务及发送账本也不能重放。可核验的缺失深层附件可单独补回；符合连续保留及原回执核验的缺失公开经历可单独修复。'})
 const currentKeys=[...known].sort(),ruleNames=[...knownFiles].sort()
 const revision=digest([incoming.format,incoming.schema,incoming.config,incoming.files,incoming.sqlite,scope.characterId,scope.scopeRevision??"",scope.canResume===true,life.revision,groups.map(g=>[g.id,g.available,g.units?.map(u=>[u.id,u.available,u.reason])]),currentKeys.map(k=>[k,current.config[k]]),ruleNames.map(k=>[k,current.files[k]])]).slice(0,32)
 let memoryRepairable=null,missingEpisodes=0,missingReason='业务备份缺少同角色校验或完整记忆核心'
 try{const live=memoryRepairSource(current,scope),old=memoryRepairSource(incoming,scope);memoryRepairable=planPortableMemoryRepair(live,old).repairs.length;const missing=planMissingPublicEpisodes(live,old,{...scope,sameCharacter:true});missingEpisodes=missing.rows.length;missingReason=missing.reason}catch{/* No compatible scoped core; counts remain informational. */}
 return {groups,revision,life, memory:{continuity:memoryRestoreContinuity(current,incoming),current:backupMemoryOverview(current.files),backup:backupMemoryOverview(incoming.files),repairable:memoryRepairable,missingEpisodes,missingReason,differences:backupMemoryDifferences(current.files,incoming.files)},patches}
}
// Return only the UI projection, not full raw patches / private data.
export function businessRestorePreview(current,incoming,options){const {patches,...preview}=previewBusinessRestore(current,incoming,options);return preview}
// The original conservative restore remains the default. A separate explicit
// selection can restore Life preferences for this same sealed character only.
export function previewBusinessLifeRestore(currentConfig,incoming,{characterId,canResume=false,scopeRevision=""}={}){
  if(!characterId||incoming?.schema!==SCHEMA||!incoming.files?.['character-identity.json'])return {available:false,reason:'仅同角色且有完整校验清单的备份支持恢复生活方案'}
  try{
    if(JSON.parse(incoming.files['character-identity.json']).id!==characterId)return {available:false,reason:'备份角色与当前角色不一致'}
    const plan=planBackupLifeSettings(currentConfig,incoming.config)
    if(plan.mode!=='off'&&(!canResume||currentConfig.masterEnabled!==true))return {available:false,reason:'备份中的生活方案会恢复运行；请先完成当前账号、能力、模型核验并开启总开关，再重新选择备份'}
    return {available:true,...plan,revision:digest([plan.revision,scopeRevision]).slice(0,32)}
  }catch(e){return {available:false,reason:String(e?.message||e).slice(0,180)}}
}
export function planBusinessRestore(current,incoming,{lifeRevision,characterId,canResume=false,scopeRevision="",selection,restoreRevision,normalizePatch,verifyGroup}={}){
  validateBackup(current);validateBackup(incoming)
  const files={},config={}
  const changed=[]
  let selectedPreview=null,selectedFiles=null,selectedKeys=null
  if(selection!==undefined||restoreRevision!==undefined){
    if(!Array.isArray(selection)||!selection.length||new Set(selection).size!==selection.length)throw Error('请选择要恢复的设置分类')
    selectedPreview=previewBusinessRestore(current,incoming,{characterId,canResume,scopeRevision,normalizePatch,verifyGroup})
    if(restoreRevision!==selectedPreview.revision)throw Error('设置或备份已变化，请重新预览并确认')
    for(const id of selection)if(id==='life'?!selectedPreview.groups.some(g=>g.id==='life'&&g.available):!Object.hasOwn(selectedPreview.patches,id))throw Error('选中的恢复分类或设置不可用')
    if(selection.some(id=>selection.some(other=>other!==id&&other.startsWith(id+':'))))throw Error('不能重复选择分类与单项')
    selectedFiles=new Set(selection.flatMap(id=>selectedPreview.patches[id]?.files||[]))
    selectedKeys=new Set(selection.flatMap(id=>Object.keys(selectedPreview.patches[id]?.raw||{})))
    if(selection.includes('life'))lifeRevision=selectedPreview.life.revision
  }
  for(const [name,content] of Object.entries(incoming.files)){
    if(sameBackupValue(current.files[name],content))continue
    if(selectedFiles?selectedFiles.has(name):EDITABLE_BACKUP_FILES.has(name))files[name]=content
    else changed.push(name)
  }
  for(const [name,content] of Object.entries(incoming.sqlite))if(!sameBackupValue(current.sqlite[name],content))changed.push(name)
  for(const [name,value] of Object.entries(incoming.config))if((selectedKeys?selectedKeys.has(name):EDITABLE_BACKUP_SETTINGS.has(name))&&!sameBackupValue(current.config[name],value))config[name]=value
  let lifePlan=null
  if(lifeRevision!==undefined){
    if(!characterId||JSON.parse(current.files['character-identity.json']||'null')?.id!==characterId)throw Error('当前恢复前备份的角色身份不一致')
    lifePlan=previewBusinessLifeRestore(current.config,incoming,{characterId,canResume,scopeRevision})
    if(!lifePlan.available)throw Error(lifePlan.reason)
    if(lifeRevision!==lifePlan.revision)throw Error('生活设置已变化，请重新选择备份并确认差异')
    Object.assign(config,lifePlan.patch)
  }
  if(selectedPreview&&typeof normalizePatch==='function'&&Object.keys(config).length){
    const checked=normalizePatch(config)
    if(Object.entries(config).some(([k,v])=>!sameBackupValue(checked[k],v)))throw Error('组合后的设置不兼容，请重新选择')
    if(Object.keys(config).some(k=>RESTORE_GROUPS.find(g=>g.id==='textModels').keys.includes(k)))verifyGroup('textModels',config,current.config)
    if(config.mainSessionMemorySemanticEnabled===true)verifyGroup('memory',config,current.config)
    if(Object.keys(config).some(k=>RESTORE_GROUPS.find(g=>g.id==='asr').keys.includes(k)))verifyGroup('asr',config,current.config)
  }
  const retainedSettingKeys=Object.keys(incoming.config).filter(name=>!Object.hasOwn(config,name)&&!sameBackupValue(current.config[name],incoming.config[name]))
  const retainedSettings=retainedSettingKeys.length
  const subset=(source,selected)=>{
    const chosen=Object.fromEntries(selected.filter(name=>Object.hasOwn(source.files,name)).map(name=>[name,source.files[name]]))
    const config={},sqlite={}
    return {format:FORMAT,schema:SCHEMA,files:chosen,config,sqlite,manifest:{algorithm:'sha256',files:Object.fromEntries(Object.entries(chosen).map(([name,value])=>[name,digest(value)])),config:digest(config),sqlite:digest(sqlite)}}
  }
  const names=Object.keys(files)
  return {patch:config,retainedSettings,retainedSettingKeys,retainedRecords:changed.length,names,lifePlan,restore:subset(incoming,names),rollback:subset(current,names)}
}
// An older backup may repair a missing detail only when the live parent
// is still clear, byte-equivalent to the original parent, and the live
// revocation ledger demonstrably retains all recorded revocations. No
// historical parent, memory relation, or queued action is ever imported here.
const backupCharacterRecord=bundle=>JSON.parse(bundle?.files?.['character-identity.json']||'null')
const backupCharacter=bundle=>backupCharacterRecord(bundle)?.id||''
// An equal ID is necessary, never sufficient proof that two histories are one branch.
export function memoryRestoreContinuity(current,incoming){
 const live=current?.schema===2?backupCharacter(current):'',old=incoming?.schema===2?backupCharacter(incoming):''
 const identity=live&&old?(live===old&&Number(backupCharacterRecord(current).createdAt)===Number(backupCharacterRecord(incoming).createdAt)?'same-character':'different-character'):'unscoped'
 return {identity,historyProven:false,mode:'incremental-repair',
   reason:identity==='same-character'?'角色身份一致；仍须逐条核验原经历、归档、账号及遗忘保护，不合并独立生活分支。':identity==='different-character'?'角色身份不同，拒绝合并记忆。':'缺少可核验角色身份；仅保留旧版精确活体附件修复，不允许恢复缺失经历。',
   fullRestore:{available:false,reason:'此处是增量补缺，不覆盖历史。若要明确回退同一角色的人生，请使用人生记忆停机回退；完整业务包仅含其实际保存的记忆范围，需另行核验。'},
   migration:{available:false,reason:'尚无跨设备唯一现役主体及完整历史交接证明；不能将旧备份作为第二个现役鱼鱼启动。'}}
}
export function memoryRepairSource(bundle,{characterId}={}){
  if(bundle?.format==='dafeiyu-life-memory-backup'){
    inspectLifeMemoryBackup(bundle)
    if(backupCharacter(bundle)&&(!characterId||backupCharacter(bundle)!==characterId))throw Error('记忆备份角色身份与当前鱼鱼不同或尚未核验，拒绝恢复')
    return bundle
  }
  validateBackup(bundle)
  if(bundle.schema!==SCHEMA||!characterId||JSON.parse(bundle.files['character-identity.json']||'null')?.id!==characterId)throw Error('业务备份需具备原始校验清单及相同角色身份，才能用于记忆修复')
  const files=Object.fromEntries(Object.entries(bundle.files).filter(([name])=>memoryItem(name)))
  // A business bundle has public scope. Do not widen it on import.
  for(const name of Object.keys(files))if(name==='life-memory/private-insights.json'||name.startsWith('life-memory/details/v1/')&&JSON.parse(files[name]).visibility!=='public-event')delete files[name]
  const result={format:'dafeiyu-life-memory-backup',schema:2,createdAt:bundle.createdAt,files,hashes:Object.fromEntries(Object.keys(files).map(name=>[name,bundle.manifest.files[name]]))}
  inspectLifeMemoryBackup(result,{requireComplete:false});return result
}
export function planPortableMemoryRepair(current,incoming){
  // Business backups may contain only the public episodic layer. This planner
  // repairs exact existing evidence; it never replaces either memory domain.
  inspectLifeMemoryBackup(current,{requireComplete:false});inspectLifeMemoryBackup(incoming,{requireComplete:false})
  const parseFile=(b,n)=>Object.hasOwn(b.files,n)?JSON.parse(b.files[n]):null
  const parents=b=>new Map(expandVideoObservationGroups(parseFile(b,'life-memory/episodic.json').episodes).map(e=>[e.id,e]))
  const continuity=memoryRestoreContinuity(current,incoming)
  if(backupCharacter(incoming)&&continuity.identity!=='same-character')throw Error('记忆备份角色身份与当前鱼鱼不一致，拒绝修复')
  const live=parents(current),old=parents(incoming)
  const currentLedger=parseFile(current,'detail-protection/revocations-v1.json'),oldLedger=parseFile(incoming,'detail-protection/revocations-v1.json')
  const revoked=new Set(currentLedger?.ids||[])
  const ledgerKnown=!!currentLedger&&!!oldLedger&&oldLedger.ids.every(id=>revoked.has(id))
  const repairs=[];let retainedRecords=0
  for(const [name,content] of Object.entries(incoming.files)){
    if(name==='character-identity.json'||sameBackupValue(current.files[name],content))continue
    if(ledgerKnown&&name.startsWith('life-memory/details/v1/')&&!Object.hasOwn(current.files,name)){
      const row=JSON.parse(content),ep=live.get(row.parentMemoryId),prior=old.get(row.parentMemoryId)
      const fingerprint=ep&&digest([ep.id,ep.accountTag,ep.kind,ep.at,ep.bvid,ep.visibility])
      if(ep&&prior&&sameBackupValue(ep,prior)&&ep.stage==='clear'&&ep.kind==='watch'&&
        !revoked.has(ep.id)&&row.accountTag===ep.accountTag&&row.visibility===ep.visibility&&
        row.parentFingerprint===fingerprint&&name===`life-memory/details/v1/${ep.accountTag}/${ep.id}.json`){
        repairs.push({episode:ep,fragments:validateDetailFragments(row.fragments)});continue
      }
    }
    retainedRecords++
  }
  return {repairs,retainedRecords,requiredRevocations:[...revoked]}
}
// The permanent archive is append-only for current public facts. Compare the
// actual recorded sequence, not latest time or number of rows. Private-social
// rows are omitted in business exports; ignore that intentional projection.
// This is a necessary local witness, not proof of global device exclusivity.
const publicArchiveRows=content=>(content||'').split('\n').filter(Boolean).map(JSON.parse).filter(row=>row.event?.kind!=='private-social'&&row.event?.kind!=='experience'&&row.event?.experience?.source!=='main-session')
// Ordinary portable restore retains a locally committed update witness when
// importing an older compatible archive prefix. Do not synthesize witnesses
// from a restored live row, merge forks, or change explicit cold rollback.
function preservePublicWatchFeelingArchive(previous,incoming,includePrivate){
 if(previous===null)return incoming
 // Compare the actual export projection, not the stricter public-repair
 // projection: a full memory import may carry new private archive rows.
 // A damaged local archive retains the ordinary restore's repair behavior.
 try{
  const parse=content=>content.split('\n').filter(Boolean).map(JSON.parse)
  const live=parse(previous).filter(row=>includePrivate||!['private-social','experience'].includes(row.event?.kind)),old=parse(incoming)
  if(live.some(validPublicWatchFeelingUpdate)&&old.length<=live.length&&old.every((row,i)=>sameBackupValue(row,live[i])))return previous
 }catch{/* Existing ordinary restore can replace an unreadable archive. */}
 return incoming
}
function checkPublicArchivePrefix(current,incoming){
 const visible=publicArchiveRows
 let matched=0
 for(const [name,content] of Object.entries(incoming.files)){
  if(!name.startsWith('life-memory/archive/'))continue
  const old=visible(content),live=visible(current.files[name])
  if(old.length>live.length)return {ok:false,matched}
  for(let i=0;i<old.length;i++){
   if(!sameBackupValue(old[i],live[i]))return {ok:false,matched}
   matched++
  }
 }
 return {ok:matched>0,matched}
}
// Administrative repair only. Absence from the live window is NOT evidence
// of accidental loss. Require a recent uninterrupted mutation history and
// an independently retained original receipt; never import an archive row as
// a new experience, resurrect a tombstone, or overwrite a current record.
export function planMissingPublicEpisodes(current,incoming,{sameCharacter=false,accountTag='',halfLifeDays=30,now=Date.now()}={}){
 const empty=reason=>({rows:[],reason})
 const name='life-memory/episodic.json',ledgerName='detail-protection/revocations-v1.json'
 const parse=(bundle,key)=>Object.hasOwn(bundle.files,key)?JSON.parse(bundle.files[key]):null
 const live=parse(current,name),old=parse(incoming,name)
 if(!live||!old)return empty('缺少完整经历主记录')
 const active=expandVideoObservationGroups(live.episodes),previous=expandVideoObservationGroups(old.episodes),ids=new Set(active.map(e=>e.id)),missing=previous.filter(e=>!ids.has(e.id))
 if(!missing.length)return empty('没有备份独有的经历；同 ID 内容差异及当前独有经历不会回退')
 if(!sameCharacter||memoryRestoreContinuity(current,incoming).identity!=='same-character'||! /^[a-f0-9]{16}$/.test(accountTag))return empty('缺少相同角色的已校验备份或当前已核验账号；独立旧记忆备份不能证明角色身份')
 const oldLedger=parse(incoming,ledgerName),liveLedger=parse(current,ledgerName),revoked=new Set(liveLedger?.ids||[])
 if(!oldLedger||!liveLedger||!oldLedger.ids.every(id=>revoked.has(id)))return empty('缺少完整且连续的遗忘／深层撤销保护')
 const start=timestamp(old.updatedAt),end=timestamp(live.updatedAt),created=timestamp(incoming.createdAt)
 if(!start||!end||!created||start>created||created>now||end<start||end>now||now-start>6*86400000)return empty('备份或当前经历更新时间不在可核验的近期保留窗口内')
 const health=data=>{
  if(!Array.isArray(data.healthEvents)||data.healthEvents.length>7)return null
  const map=new Map();for(const row of data.healthEvents){if(!/^\d{4}-\d{2}-\d{2}$/.test(row?.date)||map.has(row.date)||!['added','evicted','naturallyForgotten','evictedForgotten'].every(k=>Number.isSafeInteger(row[k])&&row[k]>=0&&row[k]<1_000_000_000))return null;map.set(row.date,row)}return map
 }
 const before=health(old),after=health(live),day=t=>new Date(t).toLocaleDateString('en-CA'),first=day(start),last=day(now)
 if(!before?.has(first)||!after?.has(first))return empty('缺少备份当日的连续保留统计，无法区分意外缺失与淘汰')
 for(const [date,row] of before){const next=after.get(date);if(date>=first&&(!next||['added','evicted','naturallyForgotten','evictedForgotten'].some(k=>next[k]<row[k])))return empty('保留统计缺失或回退')}
 const removed=new Set()
 const cursor=new Date(start);cursor.setHours(12,0,0,0)
 while(day(cursor)<=last){const date=day(cursor),a=after.get(date),b=date===first?before.get(date):null
  if(!a)return empty('保留统计存在未核验日期，无法证明期间未发生淘汰或遗忘')
  if(['evicted','naturallyForgotten','evictedForgotten'].some(k=>a[k]!== (b?.[k]||0))){
   const w=readRetentionWitness(a),prior=readRetentionWitness(b)
   if(!w||a.evictedForgotten-(b?.evictedForgotten||0)>a.evicted-(b?.evicted||0))return empty('备份后发生过淘汰或遗忘，但缺少完整逐条保留证据')
   for(const k of ['evicted','naturallyForgotten']){
    const previous=b?.[k]||0,base=w[k+'From'],list=w[k+'Ids']
    if(a[k]===previous)continue
    if(base>previous||prior&&(prior[k+'From']!==base||!sameBackupValue(prior[k+'Ids'],list.slice(0,previous-base))))return empty('淘汰或遗忘记录的逐条证据不连续')
    const changed=list.slice(previous-base)
    if(k==='evicted'&&changed.some(id=>!revoked.has(id)))return empty('淘汰记录缺少对应撤销保护')
    for(const id of changed)removed.add(id)
   }
  }
  cursor.setDate(cursor.getDate()+1)
 }
 const currentKeys=new Set(live.archiveKeys),backupKeys=new Set(old.archiveKeys),eligible=missing.filter(e=>e.kind==='watch'&&e.stage==='clear'&&e.visibility==='public-event'&&e.accountTag===accountTag&&typeof e.key==='string'&&e.id==='e-'+createHash('sha256').update(e.key).digest('hex').slice(0,18)&&typeof e.text==='string'&&e.text.length>0&&Number.isSafeInteger(e.at)&&e.at<=start&&Number(e.reinforcedAt||e.at)<=start&& !e.focusRevision&&currentKeys.has(e.id)&&backupKeys.has(e.id)&&!revoked.has(e.id)&&!removed.has(e.id)&&desiredStage(e,now,Math.max(15,Math.min(120,Number(halfLifeDays)||30)))==='clear')
 if(!eligible.length)return empty('缺失经历不满足当前清晰、公开、同账号、原身份及未撤销条件')
 const history=checkPublicArchivePrefix(current,incoming)
 if(!history.ok)return empty('当前公开档案并非备份的连续延伸；可能存在不同生活分支或档案缺失，拒绝合并')
 const wanted=new Set(eligible.flatMap(e=>[e.id,publicWatchFeelingUpdateId(e.id)]))
 const archived=bundle=>{const found=new Map();for(const [path,content] of Object.entries(bundle.files)){if(!path.startsWith('life-memory/archive/'))continue;for(const line of content.split('\n').filter(Boolean)){const row=JSON.parse(line);if(!wanted.has(row.id))continue;found.set(row.id,found.has(row.id)?null:row)}}return found}
 const a=archived(current),b=archived(incoming)
 const rows=eligible.filter(e=>{
  const x=a.get(e.id),y=b.get(e.id),updateId=publicWatchFeelingUpdateId(e.id)
  if(!x||!y||!sameBackupValue(x,y)||timestamp(x.recordedAt)>start)return false
  // If either side has a later update, even an original-row backup must not
  // silently undo it. Duplicate, divergent or one-sided witnesses fail closed.
  if(a.has(updateId)||b.has(updateId)){
   const u=a.get(updateId),v=b.get(updateId)
   return !!u&&!!v&&sameBackupValue(u,v)&&verifyPublicWatchFeelingUpdate(x,u,e,start,created)
  }
  return verifyOriginalPublicWatch(x,e)
 })
 if(!rows.length)return empty('当前永久档案与备份没有一致且唯一、正文及原始状态或后补更新可核验的公开经历回执（旧视觉摘要、已强化或缺少更新见证的历史状态可能无法验证）')
 if(active.length+rows.length>EPISODIC_MAX_EPISODES)return empty(`恢复会超过${EPISODIC_MAX_EPISODES}条活体经历上限，不能为旧记录淘汰当前记忆`)
 return {rows,reason:rows.length===missing.length?'原经历、归档和连续保留证据均通过；仅补缺，不覆盖当前经历':'仅部分缺失经历具备完整证据；其他历史差异继续保留'}
}
export function previewPortableMemoryRepair(current,incoming,scopeRevision='',options={}){
 const plan=planPortableMemoryRepair(current,incoming),missing=planMissingPublicEpisodes(current,incoming,options)
 return {continuity:memoryRestoreContinuity(current,incoming),current:backupMemoryOverview(current.files),backup:backupMemoryOverview(incoming.files),repairable:plan.repairs.length,missingEpisodes:missing.rows.length,missingReason:missing.reason,retainedRecords:plan.retainedRecords,differences:backupMemoryDifferences(current.files,incoming.files),revision:digest([scopeRevision,incoming.createdAt,incoming.hashes,plan.repairs,plan.requiredRevocations,missing.rows,missing.rows.length?current.hashes:null]).slice(0,32)}
}
export function repairMissingPublicEpisodes(root,incoming,options,expectedRevision,scopeRevision){
 assertColdRestoreClear(root)
 const path=storageDataPath(root,'life-memory','episodic.json')
 return withDurableFileLock(path+'.lock',()=>{
  assertColdRestoreClear(root)
  const current=createLifeMemoryBackup(root),preview=previewPortableMemoryRepair(current,incoming,scopeRevision,options)
  if(preview.revision!==expectedRevision||!preview.missingEpisodes)throw Error('缺失经历修复资格已变化，请重新预览')
  const plan=planMissingPublicEpisodes(current,incoming,options),raw=readAuthoritativeEpisodicSnapshot(path).text
  if(raw!==current.files['life-memory/episodic.json']||lstatSync(path).isSymbolicLink())throw Error('当前经历已变化，请重新预览')
  const data=JSON.parse(raw),rows=expandVideoObservationGroups(data.episodes)
  // Preserve all live records, revocations, associations, original clocks
  // and receipts. No recordEvents(), no new archive or growth event.
  const result={...data,episodes:packVideoObservationGroups([...rows,...plan.rows])}
  const content=JSON.stringify(result,null,2)+'\n'
  if(Buffer.byteLength(content)>EPISODIC_MAX_FILE_BYTES)throw Error('恢复会超过原活体记忆文件上限')
  if(resolveEpisodicAuthority(path).kind==='sqlite')createAuthoritativeEpisodicStorage(path).replace(result,content)
  else{const tmp=path+'.'+randomUUID()+'.tmp';try{writeFileSync(tmp,content,{mode:0o600,flag:'wx'});if(readFileSync(tmp,'utf8')!==content)throw Error('缺失经历暂存核验失败');renameSync(tmp,path)}finally{rmSync(tmp,{force:true})}}
  return plan.rows.length
 })
}
export function repairPortableMemoryDetails(root,plan){
  assertColdRestoreClear(root)
  if(!plan.repairs.length)return 0
  const parent=storageDataPath(root,'life-memory','episodic.json')
  if(!backupDirectoryNode(root,'life-memory')||!existingNode(parent)?.isFile()||existingNode(parent).nlink!==1)throw Error('当前活体记忆路径不安全或不存在')
  // The parent may fade or be evicted while a separate worker is writing a
  // detail. Serialize with the original Gateway lock, not a new repair lock.
  return withDurableFileLock(parent+'.lock',()=>{
  assertColdRestoreClear(root)
  const store=createLifeMemoryDetailStore({dataDir:root})
  let restoredFiles=0
  for(const row of plan.repairs){
    const main=readAuthoritativeEpisodicSnapshot(parent).snapshot
    const ep=expandVideoObservationGroups(main.episodes||[]).find(e=>e.id===row.episode.id)
    // Recheck live source immediately before each lock-protected write.
    if(!ep||!sameBackupValue(ep,row.episode)||!existsSync(storageDataPath(root,'detail-protection','revocations-v1.json'))||store.isRevoked(ep.id))continue
    const ledger=JSON.parse(readFileSync(storageDataPath(root,'detail-protection','revocations-v1.json'),'utf8'))
    if(ledger.version!==1||!Array.isArray(ledger.ids)||!(plan.requiredRevocations||[]).every(id=>ledger.ids.includes(id)))continue
    if(store.read(ep).reason!=='no-detail')continue
    const result=store.write({episode:ep,fragments:row.fragments,verified:true,append:true})
    if(result.ok&&!result.duplicate)restoredFiles++
  }
  return restoredFiles
  })
}

// Online HTTP restore may only write explicitly editable user files. Do not
// let a future planner accidentally feed historical receipts to the legacy
// maintenance helper. The latter remains for old isolated round-trip tooling.
export function restorePortableSettingsFiles(root,backup,{expected}={}){
 assertColdRestoreClear(root)
 const check=source=>{validateBackup(source);if(Object.keys(source.files).some(name=>!EDITABLE_BACKUP_FILES.has(name))||Object.keys(source.sqlite).length)throw Error('在线恢复只允许明确可编辑的规则文件；业务账本不能覆盖')}
 check(backup)
 if(expected){
  check(expected)
  for(const name of new Set([...Object.keys(backup.files),...Object.keys(expected.files)])){
   const path=storageDataPath(root,name),st=existingNode(path)
   if(st&&(!st.isFile()||st.isSymbolicLink()||st.nlink!==1)|| (st?readFileSync(path,'utf8'):undefined)!==expected.files[name])throw Error('规则文件已变化，请重新预览或保留当前文件人工核对')
  }
 }
 return restoreBackupFiles(root,backup,{reconcileDetails:false})
}

// Ordinary business snapshots omit restricted material. An old business
// snapshot must not overwrite its current private version or revive a released row.
function preserveRestrictedRecognitions(previous,content){
 const incoming=validateIdentityBackupContent(content)
 const live=previous?validateIdentityBackupContent(previous):null
 const privateRows=[...(live?.memories||[]),...(live?.deleted||[])].filter(restrictedRecognitionRevision)
 const superseded=restrictedRecognitionMatcher(privateRows)
 // Reject an old ordinary bundle carrying restricted revisions rather than
 // treating it as an owner-confirmed private memory import.
 if([...incoming.memories,...incoming.deleted].some(restrictedRecognitionRevision))
   throw Error('业务备份包含来源未核验的认识修订；请保留原件并使用主人确认的独立记忆恢复')
 if(!privateRows.length)return content
 const memories=[...incoming.memories.filter(row=>!superseded(row)),...live.memories.filter(restrictedRecognitionRevision)]
 const deleted=[...incoming.deleted.filter(row=>!superseded(row)),...live.deleted.filter(restrictedRecognitionRevision)]
 const merged=JSON.stringify({...incoming,memories,deleted},null,2)+'\n'
 validateIdentityBackupContent(merged)
 return merged
}
export function restoreBackupFiles(root, backup, {includePrivate=false,reconcileDetails=true}={}) {
 assertColdRestoreClear(root)
  validateRestoreIdentity(root,backup,{allowThoughtProjection:includePrivate})
  backup=normalizeHistoricalBackup(backup)
  const files={...backup.files}
  const thoughtProjection=files[RETAINED_THOUGHT_BACKUP_FILE]
  delete files[RETAINED_THOUGHT_BACKUP_FILE]
  // Offline standalone restore into a genuinely new root may recover the
  // old snapshot. Existing roots keep their authoritative ledger unchanged.
  if(thoughtProjection&&includePrivate&&readdirSync(root).every(name=>name==='life-opportunities-ledger.lock'))Object.assign(files,retainedThoughtLedgerFiles(thoughtProjection))
  const liveMemory=storageDataPath(root,'life-memory','episodic.json')
  if(Object.keys(backup.files).some(n=>n==='life-memory/episodic.json'||n.startsWith('life-memory/details/')||n==='detail-protection/revocations-v1.json')){const existing=readAuthoritativeEpisodicSnapshot(liveMemory,{allowMissing:true})?.snapshot;if(existing&&Object.hasOwn(existing,'pendingVisualDetails')&&(!Array.isArray(existing.pendingVisualDetails)||existing.pendingVisualDetails.length))throw Error('深层记忆仍有待写记录，请恢复后再还原备份')}
  const writes=[], committed=[]
  try {
    // Two-pass restore: validate every path and stage every file before changing
    // any business file. Never traverse an existing symlink directory.
    for (const [name, content] of Object.entries(files)) {
      if(name==='account-provenance-v1.json'||name===WATCH_HISTORY_FILE)continue // export-only metadata/receipt projection
      if(!includePrivate&&name.startsWith('life-memory/details/v1/')&&JSON.parse(content).visibility==='private-session')throw Error('私密深层附件须通过主人独立记忆恢复')
      const parts=name.split('/'),path=storageDataPath(root,...parts),base=dirname(path)
      let parent=root
      if(existsSync(parent)&&lstatSync(parent).isSymbolicLink())throw Error('备份根目录不可为符号链接')
      for(let i=0;i<parts.length-1;i++){
        parent=storageDataPath(root,...parts.slice(0,i+1))
        if(existsSync(parent)&&(!lstatSync(parent).isDirectory()||lstatSync(parent).isSymbolicLink()))throw Error('拒绝符号链接/非法目标目录：'+name)
      }
      mkdirSync(base,{recursive:true})
      if(existsSync(path)&&(!lstatSync(path).isFile()||lstatSync(path).isSymbolicLink()))throw Error('拒绝符号链接/非法目标文件：'+name)
      const previous=name==='life-memory/episodic.json'?(readAuthoritativeEpisodicSnapshot(path,{allowMissing:true})?.text??null):existsSync(path)?readFileSync(path,'utf8'):null
      const newContent=name==='detail-protection/revocations-v1.json'?mergeDetailRevocations(path,content):
        name==='life-memory/episodic.json'?mergeFadedEpisodes(path,content,{includePrivate,root}):
        name.startsWith('life-memory/archive/')?preservePublicWatchFeelingArchive(previous,content,includePrivate):
        name==='life-memory/event-outbox.json'?mergePrivateLifeOutbox(path,content,{includePrivate}):
        name.startsWith('long-term-memory/')&&!includePrivate?preserveRestrictedRecognitions(previous,content):
        name==='personality-evolution/v1.json'&&!includePrivate?preservePrivatePersonality(path,content):content
      const sqlite=name==='life-memory/episodic.json'&&resolveEpisodicAuthority(path).kind==='sqlite'
      if(name==='life-memory/episodic.json')validateEpisodicWrite(newContent)
      const tmp=path+'.restore-'+randomUUID()+'.tmp'
      writeFileSync(tmp,newContent,{encoding:'utf8',mode:0o600,flag:'wx'})
      writes.push({path,tmp,previous,sqlite})
    }
    // Legacy/offline memory restore must not reopen an older replay interval.
    if(Object.keys(backup.files).some(n=>n.startsWith('life-memory/')||n.startsWith('long-term-memory/'))&&existingNode(join(root,MAIN_SESSION_RECOVERY_FILE)))createMainSessionRecovery({dataDir:root}).invalidate(null)
    for(const row of writes){
      if(row.sqlite)withDurableFileLock(row.path+'.lock',()=>{
        if(resolveEpisodicAuthority(row.path).kind!=='sqlite'||readAuthoritativeEpisodicSnapshot(row.path).text!==row.previous)throw Error('当前记忆已变化，请停机重新恢复')
        const content=readFileSync(row.tmp,'utf8');createAuthoritativeEpisodicStorage(row.path).replace(JSON.parse(content),content)
      })
      else renameSync(row.tmp,row.path)
      committed.push(row)
    }
    // A restored older clear snapshot must not expose detail left behind by
    // newer forgotten/evicted episodes. Tombstones are merged, never reset.
    const live=storageDataPath(root,'life-memory','episodic.json')
    if(reconcileDetails&&existsSync(live))createLifeMemoryDetailStore({dataDir:root}).reconcile(expandVideoObservationGroups(readAuthoritativeEpisodicSnapshot(live).snapshot.episodes||[]))
    return committed.length
  }catch(e){
    for(const row of committed.reverse()){
      try{
        if(row.sqlite)withDurableFileLock(row.path+'.lock',()=>{
          const {episodes,...metadata}=JSON.parse(readFileSync(row.tmp,'utf8'))
          if(resolveEpisodicAuthority(row.path).kind!=='sqlite'||readAuthoritativeEpisodicSnapshot(row.path).text!==JSON.stringify({...metadata,episodes},null,2)+'\n')throw Error('SQLite 恢复回退状态已变化')
          createAuthoritativeEpisodicStorage(row.path).replace(JSON.parse(row.previous),row.previous)
        })
        else if(row.previous===null)rmSync(row.path,{force:true})
        else{
          const restore=row.path+'.rollback-'+randomUUID()+'.tmp'
          writeFileSync(restore,row.previous,{encoding:'utf8',mode:0o600,flag:'wx'})
          renameSync(restore,row.path)
        }
      }catch{}
    }
    throw e
  }finally{
    for(const row of writes)try{rmSync(row.tmp,{force:true})}catch{}
  }
}

export function backupSummary(backup) { return validateBackup(backup) }

// Even an older admin backup may not silently revive details already forgotten
// in the currently active fading copy. This rule also applies to full restores.
const STAGES=['clear','fuzzy','trace','forgotten']
function preservePrivatePersonality(path,content){
  if(!existsSync(path))return content
  const existing=JSON.parse(readFileSync(path,'utf8'))
  // A portable export omits private-derived traits. Do not destroy the local
  // privacy-scoped observations when such an export is restored in-place.
  // Preserve the complete local ledger: the private HMAC salt cannot be
  // reconciled safely with an imported, different public personality salt.
  if(Object.values(existing.traits||{}).some(t=>(t?.evidence||[]).some(e=>e.kind==='private-social')))
    return JSON.stringify(existing,null,2)+'\n'
  return content
}

function mergeDetailRevocations(path,content){
 if(!existsSync(path))return content
 const old=JSON.parse(readFileSync(path,'utf8')),incoming=JSON.parse(content)
 if(old?.version!==1||incoming?.version!==1||!Array.isArray(old.ids)||!Array.isArray(incoming.ids))throw Error('深层遗忘记录格式不兼容')
 const ids=[...new Set([...old.ids,...incoming.ids])]
 if(ids.length>200000)throw Error('深层遗忘保护记录超出上限，拒绝覆盖历史数据')
 return JSON.stringify({version:1,ids})+'\n'
}
// Cold same-character rollback replaces ordinary history, but must retain
// irreversible forgetting. Read the current authoritative store (JSON or
// SQLite), then transform only a detached staging image, never the backup.
export function protectMemoryRollbackFiles(root,files){
 const target={...files},name='life-memory/episodic.json',ledger='detail-protection/revocations-v1.json'
 // The current canonical identity deletion ledger is not ordinary memory.
 // Only the already validated same-character cold rollback calls this helper.
 // Match exact record IDs, not text, facts, or inferred relationships.
 const identityName='long-term-memory/dafeiyu.json'
 if(target[identityName]&&backupDirectoryNode(root,'long-term-memory')){
  const path=storageDataPath(root,identityName),st=existingNode(path)
  if(st){
   if(!st.isFile()||st.isSymbolicLink()||st.nlink!==1||st.size>IDENTITY_MEMORY_MAX_FILE_BYTES)throw Error('当前长期记忆文件不安全或过大')
   const live=validateIdentityBackupContent(readFileSync(path,'utf8'))
   if(live.deleted.length){
    const incoming=validateIdentityBackupContent(target[identityName])
    const id=row=>typeof row?.id==='string'&&row.id?row.id:null
    const currentDeleted=new Set(live.deleted.map(id).filter(Boolean))
    const deleted=[...incoming.deleted.filter(row=>!currentDeleted.has(id(row))),...live.deleted]
    const deletedIds=new Set(deleted.map(id).filter(Boolean))
    const memories=incoming.memories.filter(row=>!deletedIds.has(id(row)))
    const content=JSON.stringify({...incoming,memories,deleted},null,2)+'\n'
    // Reuse the existing limits; never silently truncate deletion evidence.
    validateIdentityBackupContent(content)
    target[identityName]=content
   }
  }
 }
 const current=readAuthoritativeEpisodicSnapshot(storageDataPath(root,'life-memory','episodic.json'),{allowMissing:true})?.snapshot
 const revokedNow=createLifeMemoryDetailStore({dataDir:root}).revokedIds()
 const revoked=new Set([...(target[ledger]?JSON.parse(target[ledger]).ids:[]),...revokedNow])
 if(revoked.size>200000)throw Error('深层遗忘保护记录超出上限，拒绝回退')
 if(target[ledger]||revoked.size)target[ledger]=JSON.stringify({version:1,ids:[...revoked]})+'\n'
 if(!target[name])return target
 const incoming=JSON.parse(target[name]),original=JSON.stringify(incoming),prior=new Map(expandVideoObservationGroups(current?.episodes||[]).map(e=>[e.id,e]))
 const known=new Set(current?.archiveKeys||[])
 const rows=expandVideoObservationGroups(incoming.episodes).filter(e=>prior.has(e.id)||!revokedNow.has(e.id)).map(e=>{
  const live=prior.get(e.id)
  return live&&(conflictingDecayIdentity(e,live)||STAGES.indexOf(live.stage)>STAGES.indexOf(e.stage)||sameFadedSemanticImpression(e,live))?live:e
 })
 // Preserve tombstones needed by the original duplicate/forgetting logic;
 // unlike ordinary restore, do not append new live experiences to the target.
 if(current){incoming.archiveKeys=[...new Set([...incoming.archiveKeys,...known])].slice(-30000)}
 incoming.episodes=packVideoObservationGroups(rows)
 if(JSON.stringify(incoming)!==original)target[name]=JSON.stringify(incoming,null,2)+'\n'
 validateEpisodicWrite(target[name])
 const parents=new Map(rows.map(e=>[e.id,e]))
 for(const path of Object.keys(target))if(path.startsWith('life-memory/details/v1/')){
  const row=JSON.parse(target[path]),ep=parents.get(row.parentMemoryId)
  if(revoked.has(row.parentMemoryId)||!ep||ep.stage!=='clear'||ep.accountTag!==row.accountTag||ep.visibility!==row.visibility||row.parentFingerprint!==createHash('sha256').update(JSON.stringify([ep.id,ep.accountTag,ep.kind,ep.at,ep.bvid,ep.visibility])).digest('hex'))delete target[path]
 }
 return target
}
function mergeFadedEpisodes(path,content,{includePrivate=false,root}={}){
  const incoming=JSON.parse(content)
  const old=readAuthoritativeEpisodicSnapshot(path,{allowMissing:true})?.snapshot??null
  const incomingRows=expandVideoObservationGroups(incoming.episodes)
  const revoked=incomingRows.length?createLifeMemoryDetailStore({dataDir:root}).revokedIds():new Set()
  const localIds=new Set(expandVideoObservationGroups(old?.episodes||[]).map(e=>e.id))
  // Match the existing cold rollback rule for absent, revoked observations.
  // Apply it to expanded receipts so a packed child cannot bypass forgetting.
  const filtered=incomingRows.filter(e=>(e.kind!=='experience'||includePrivate&&(!revoked.has(e.id)||localIds.has(e.id)&&e.stage!=='clear'))&&
    (localIds.has(e.id)||!revoked.has(e.id)))
  const excluded=filtered.length!==incomingRows.length;incoming.episodes=packVideoObservationGroups(filtered)
  if(!old)return excluded?JSON.stringify(incoming,null,2)+'\n':content
  const oldEpisodes=expandVideoObservationGroups(old.episodes||[])
  const current=new Map(oldEpisodes.map(e=>[e.id,e]))
  const known=new Set(old.archiveKeys||[]),restoreAt=Date.now()
  incoming.episodes=expandVideoObservationGroups(incoming.episodes).filter(e=>e.kind!=='experience'||current.has(e.id)||!known.has(e.id)).map(e=>{
    const prior=current.get(e.id)
    // A portable copy cannot change the visibility of a known action.
    // The source's current scope is independent of its action category.
    if(prior?.kind==='action'&&e.kind==='action'&&prior.visibility!==e.visibility)return prior
    if(prior&&STAGES.indexOf(prior.stage)>STAGES.indexOf(e.stage))return prior
    if(conflictingDecayIdentity(e,prior)||sameFadedSemanticImpression(e,prior))return prior
    if(prior?.kind==='watch'&&e.kind==='watch'){
      if(e.stage==='clear'&&prior.stage==='clear')return preserveLiveVideoFeeling(e,prior,restoreAt)
      if(prior.accountTag===e.accountTag&&prior.visibility===e.visibility&&prior.at===e.at){
        const {emotionImprint,...rest}=e
        return {...rest,...(e.stage!=='forgotten'&&validEmotionImprint(prior.emotionImprint)&&prior.emotionImprint!==undefined?{emotionImprint:prior.emotionImprint}:{})}
      }
    }
    if(prior?.kind==='social'&&e.kind==='social'&&prior.accountTag===e.accountTag&&prior.visibility===e.visibility&&prior.at===e.at&&
      (e.stage!=='clear'||prior.key===e.key&&prior.actorUid===e.actorUid&&prior.bvid===e.bvid&&prior.incomingText===e.incomingText)){
      if(e.stage==='clear'&&prior.stage==='clear')return preserveLiveSocialFeeling(e,prior,restoreAt)
      const {emotionImprint,...rest}=e
      return {...rest,...(e.stage!=='forgotten'&&validEmotionImprint(prior.emotionImprint)&&prior.emotionImprint!==undefined?{emotionImprint:prior.emotionImprint}:{})}
    }
    // An old portable copy cannot erase or invent an independent action imprint.
    // Clear rows must describe the exact original action, not merely the same BV.
    if(prior?.kind==='action'&&e.kind==='action'&&prior.accountTag===e.accountTag&&prior.visibility===e.visibility&&prior.at===e.at&&
      (e.stage!=='clear'||prior.key===e.key&&prior.action===e.action&&prior.bvid===e.bvid&&prior.recipientUid===e.recipientUid&&prior.text===e.text)){
      const {emotionImprint,...rest}=e
      return {...rest,...(e.stage!=='forgotten'&&prior.emotionImprint!==undefined&&validEmotionImprint(prior.emotionImprint)?{emotionImprint:prior.emotionImprint}:{})}
    }
    // Preserve existing private source provenance when restoring the same
    // episode from a pre-provenance snapshot; do not derive it from text.
    if(prior?.kind==='private-social'&&e.kind==='private-social'&&prior.accountTag===e.accountTag&&prior.visibility===e.visibility&&prior.subjectUid===e.subjectUid){
      const {emotionImprint,...rest}=e
      return {...rest,...(e.stage!=='forgotten'&&prior.emotionImprint!==undefined&&validEmotionImprint(prior.emotionImprint)?{emotionImprint:prior.emotionImprint}:{})}
    }
    if(prior?.kind==='experience'&&e.kind==='experience'&&prior.accountTag===e.accountTag){
      const {emotionImprint,...rest}=e
      // Existing live source is authoritative. A pre-imprint backup must not
      // erase its modifier, and an old backup must not add a modifier to an
      // existing row. Never retain it after full forgetting.
      return {...rest,...(prior.sourceIdentity?{sourceIdentity:prior.sourceIdentity}:{}),...(e.stage!=='forgotten'&&prior.emotionImprint!==undefined&&validEmotionImprint(prior.emotionImprint)?{emotionImprint:prior.emotionImprint}:{})}
    }
    return e
  })
  // Portable backups exclude private episodes: preserve the *local* private
  // fading copies during an ordinary restore instead of accidentally erasing.
  const incomingIds=new Set(incoming.episodes.map(e=>e.id))
  for(const e of oldEpisodes)if((e.kind==='private-social'||e.kind==='experience'||!includePrivate&&e.visibility==='private-session')&&!incomingIds.has(e.id)){
    incoming.episodes.push(e)
    incomingIds.add(e.id)
  }
  incoming.episodes=packVideoObservationGroups(incoming.episodes)
  incoming.archiveKeys=[...new Set([...(incoming.archiveKeys||[]),...(old.archiveKeys||[])])].slice(-30000)
  return JSON.stringify(incoming,null,2)+'\n'
}

function mergePrivateLifeOutbox(path,content,{includePrivate=false}={}){
  const incoming=JSON.parse(content)
  const excludesGeneric=!includePrivate&&Array.isArray(incoming.pending)&&incoming.pending.some(r=>Array.isArray(r.events)&&r.events.some(e=>e.kind==='experience'))
  if(excludesGeneric)incoming.pending=incoming.pending.filter(r=>!Array.isArray(r.events)||!r.events.some(e=>e.kind==='experience'))
  if(!existsSync(path))return excludesGeneric?JSON.stringify(incoming,null,2)+'\n':content
  const old=JSON.parse(readFileSync(path,'utf8'))
  if(!Array.isArray(old.pending)||!Array.isArray(incoming.pending))return excludesGeneric?JSON.stringify(incoming,null,2)+'\n':content
  const known=new Set(incoming.pending.map(r=>r.id))
  for(const r of old.pending)if(r&&typeof r.id==='string'&&!known.has(r.id)&&
      Array.isArray(r.events)&&r.events.some(e=>e.kind==='private-social'||e.kind==='experience')){
    incoming.pending.push(r);known.add(r.id)
  }
  if(incoming.pending.length>500)throw Error('私密人生经历待补偿记录过多，不能安全恢复通用备份')
  return JSON.stringify(incoming,null,2)+'\n'
}

export function createLifeMemoryBackup(root){
  // Explicitly confirmed standalone owner memory backup may include private
  // scoped data; ordinary portable business backup never does.
  return buildLifeMemoryBackup(collectBackupFiles(root,{includePrivate:true,memoryOnly:true,thoughtProjection:true}))
}
export async function createLifeMemoryBackupWithProgress(root,progress){
  const all=collectBackupFiles(root,{includePrivate:true,memoryOnly:true,thoughtProjection:true})
  await progress('manifest')
  return buildLifeMemoryBackup(all)
}
function buildLifeMemoryBackup(all){
  const files=Object.fromEntries(Object.entries(all).filter(([name])=>memoryItem(name)))
  if(!files['life-memory/episodic.json'])files['life-memory/episodic.json']=JSON.stringify({version:1,episodes:[],archiveKeys:[],updatedAt:0})
  if(!files['long-term-memory/dafeiyu.json'])files['long-term-memory/dafeiyu.json']=emptyIdentityMemorySnapshot()
  const bundle={format:'dafeiyu-life-memory-backup',schema:2,createdAt:new Date().toISOString(),files,
    hashes:Object.fromEntries(Object.entries(files).map(([name,content])=>[name,digest(content)]))}
  inspectLifeMemoryBackup(bundle)
  return bundle
}
export function inspectLifeMemoryBackup(bundle,{requireComplete=true}={}){
  if(!bundle||bundle.format!=='dafeiyu-life-memory-backup'||bundle.schema!==2||!bundle.files||!bundle.hashes)throw Error('不是双层人生记忆备份')
  const keys=Object.keys(bundle.files)
  // Deep attachments are separate files; use the same bounded count as the
  // shared portable-backup validator, retaining its path, byte and hash checks.
  if(keys.length>MAX_ITEMS||keys.length!==Object.keys(bundle.hashes).length)throw Error('记忆备份文件数量不合法')
  let bytes=0
  for(const name of keys){const content=bundle.files[name];if(!memoryItem(name)||!allowedPath(name)||typeof content!=='string'||digest(content)!==bundle.hashes[name])throw Error('记忆备份文件篡改或路径非法：'+name);bytes+=Buffer.byteLength(content);if(bytes>MAX_TOTAL||Buffer.byteLength(content)>portableFileLimit(name))throw Error('记忆备份文件过大')}
  const memoryCore=memoryCoreCoverage(bundle.files)
  if(!memoryCore.episodic)throw Error('记忆备份缺少经历主记录')
  if(requireComplete&&!memoryCore.longTerm)throw Error('双层记忆备份缺少长期记忆核心数据；不能完整回退，请选择目标时间的独立人生记忆备份；本文件可核验增量补缺，但不会覆盖当前记忆')
  // Reuse the full backup structural validation for all record types.
  const config={},sqlite={};validateBackup({format:FORMAT,schema:SCHEMA,files:bundle.files,config,sqlite,manifest:{algorithm:'sha256',files:bundle.hashes,config:digest(config),sqlite:digest(sqlite)}},{allowThoughtProjection:true})
  return {count:keys.length,bytes,characterBound:Boolean(backupCharacter(bundle)),memory:backupMemoryOverview(bundle.files),archiveMonths:keys.filter(x=>x.startsWith('life-memory/archive/')).length,episodic:true,createdAt:bundle.createdAt,integrity:'sha256-verified',memoryCore,retainedThoughtsIncluded:Object.hasOwn(bundle.files,RETAINED_THOUGHT_BACKUP_FILE),retainedThoughtsCount:bundle.files[RETAINED_THOUGHT_BACKUP_FILE]?parseRetainedThoughtBackup(bundle.files[RETAINED_THOUGHT_BACKUP_FILE]).reduce((n,row)=>n+row.thoughts.length,0):null}
}
export function restoreLifeMemoryBackup(root,bundle){
 assertColdRestoreClear(root)
  inspectLifeMemoryBackup(bundle)
  const config={},sqlite={}
  const restore=()=>restoreBackupFiles(root,{format:FORMAT,schema:SCHEMA,files:bundle.files,config,sqlite,manifest:{algorithm:'sha256',files:bundle.hashes,config:digest(config),sqlite:digest(sqlite)}},{includePrivate:true})
  if(!Object.hasOwn(bundle.files,RETAINED_THOUGHT_BACKUP_FILE))return restore()
  const result=withLifeOpportunityLedgerLock(root,restore)
  if(result?.ok===false)throw Error('自主想法账本正在写入或需要复核，请停机重新恢复')
  return result
}
