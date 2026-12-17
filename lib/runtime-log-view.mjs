import {openSync,closeSync,readSync,lstatSync,fstatSync,constants} from 'node:fs'
import {join} from 'node:path'
// Fixed files only. Do not expose raw messages, model prompts, private text, paths or credentials.
import {RUNTIME_LOG_RETENTION,RUNTIME_LOG_SOURCES as SOURCES} from './runtime-log-retention.mjs'
const MAX_BYTES=8*1024*1024,MAX_ROWS=20000
const categories=[['rate-limit',/限流|风控|(?:^|\W)429(?:\W|$)|-509/iu],['timeout',/超时|timed?\s*out|timeout/iu],['network',/网络|连接失败|ECONN|ENOTFOUND|DNS|connection|network/iu],['model',/模型|headless|ollama|embedding|whisper/iu],['storage',/磁盘|写入|文件|备份|恢复|sqlite|EACCES|EPERM|ENOSPC/iu],['auth',/登录|凭据|授权|unauthorized|credential/iu]]
// Only emit known event labels, error codes and counts. Log lines can include
// arbitrary model output, private messages and credentials; regex redaction of
// arbitrary prose cannot establish that it is safe to expose in a browser.
const TIMESTAMP=/^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})?)(?=\s|$)/
const EVENT_LABELS=[
 ['主人私信定向检查开始','主人私信定向检查开始'],['主人私信定向检查结束','主人私信定向检查结束'],['Life 视觉回放：真实观察缓存已保存','真实观察缓存已保存'],
 ['后台通知调度执行错误','后台通知调度执行错误'],['私信自动回复错误','私信自动回复错误'],['评论互动错误','评论互动错误'],['评论互动警告','评论互动警告'],['自主调度执行失败','自主生活调度执行失败'],['独立记忆检索路由不可用','独立记忆检索不可用'],['本地视觉模型安装或自检失败','本地视觉模型安装或自检失败'],['视觉识别失败','视觉识别失败'],['模型调用失败','模型调用失败'],['人生记忆','人生记忆'],['Life 深层观察附件','深层观察附件'],['Life 视觉记忆整合','视觉记忆整合'],['Life 局部视觉','局部视觉观察'],['互动 AI','互动模型'],['MCP 已就绪','MCP 就绪'],['MCP 子进程关闭','MCP 子进程关闭'],['刷B站开跑','视频探索开始'],['刷B站结束','视频探索结束'],['设置已保存并本地核验','设置保存回读'],['每日自动业务备份完成','自动业务备份完成'],['每日自动备份暂未完成','自动备份尚未完成'],['装转写依赖结束','语音依赖安装结束'],['本地语义回忆已就绪','本地语义回忆就绪'],['用户数据已备份到','业务备份完成'],['已挂载','插件加载'],['打开网页','打开管理中心'],['已更新','运行文件更新'],['schemastery','宿主依赖检测'],['dsh-tools','宿主工具依赖检测'],['自动找到 dsh','宿主程序发现'],['本轮视频工具漏斗','视频工具运行统计'],['评论复核开始','评论复核开始'],['评论复核结束','评论复核结束']]
// Operational projections of existing producer events, not behavior rules. Only
// fixed labels/enums and numeric counters leave the original log. Unknown text
// remains private even if it looks like an innocuous event header.
const moreLabels=[
 ['dsh-llm：','宿主文字模型依赖检查','model'],['后台模型：','后台模型状态','model'],['后台 Session：','后台 Session 状态','model'],
 ['必需本地语义模型不可用','必需语义模型不可用','model'],['本地语义回忆未启动','本地语义回忆未启动','model'],
 ['启动时接收核心源码指纹：','原生接收源码核验','network'],['主 Session 目标在线：','主 Session 在线','model'],['主 Session 目标未就绪','主 Session 尚未就绪','model'],['主 Session 已恢复在线','主 Session 恢复在线','model'],['主 Session 后台恢复','主 Session 后台恢复','model'],
 ['私信自动回复警告：','私信回复未确认','social'],['私信联系人单独复核失败（无正文）：','遗漏私信定向复核未完成','social'],['私信发送前延期：','私信发送前延期','social'],
 ['私密经历整理：','私密经历整理','memory'],['判重表归档','防重账本归档','storage'],['值班章程已更新','运行章程更新','storage'],['B站扫码图片已生成','登录二维码已生成','auth'],['扫码身份已暂存','登录身份待确认','auth'],['Life 社交升级尚未安全完成','社交升级待核验','social'],['主人新入站独立来源核验通过','主人来信来源核验通过','social'],['本轮视频参考范围','视频候选范围','video'],['梗图诊断：','梗图处理诊断','video']]
const receiveDetails=new Map([
 ['same-account-command-candidate','收到同账号通用通知候选；不等于已取得新来信或评论正文。'],['social-heartbeat-baseline-handoff','社交通道心跳及基线交接完成；不等于已发生新评论。'],['explicit-recovery-verified','显式恢复核验通过。'],['explicit-recovery-not-verified','显式恢复尚未核验。'],['transport-error','实时连接发生传输错误。'],['transport-closed','实时连接已关闭。'],['heartbeat-timeout','实时接收心跳超时。'],['heartbeat-failed','实时接收心跳失败。'],['connection-verification-timeout','连接身份核验超时。'],['connection-unavailable','连接暂不可用。'],['platform-rejected','平台拒绝实时连接。'],['platform-kick-out','平台结束实时连接。'],['account-notification-mismatch','通知账号与当前账号不符。']])
const visualDetails=new Map([['vision_board_grid_mismatch','模型返回的分镜格号缺失或不匹配。'],['vision_board_truncated','分镜回答不完整或被截断。'],['vision_board_time_mismatch','模型时间码与实际采样不匹配。'],['vision_board_empty_answer','没有有效画面描述。'],['vision_board_deadline','本次分镜时限已用尽。'],['vision_board_unsegmented','未能分别核验多张分镜。'],['vision_board_unclassified','视觉调用或核验未完成，原因尚未分类。']])
const scanCounts=[['rows','本轮来信条目'],['alreadySeen','已登记防重'],['scanRemaining','待扫描会话'],['freshIncomingRows','新来信条目'],['freshIncomingContacts','新来信联系人'],['eligibleContacts','待处理联系人'],['queuedNotEligibleRows','暂不可处理条目'],['sent','确认发送'],['failed','失败'],['ignored','忽略'],['deferred','延期']]
const numberCounts=(row,fields)=>fields.flatMap(([key,label])=>Number.isSafeInteger(row?.[key])&&row[key]>=0?[{label,value:row[key]}]:[])
function operationalEvent(head){
 const projection=(message,category,detail=null,counts=[],level)=>({message,category,detail,counts,level})
 if(head.startsWith('私信扫描结果（仅计数）：')){
  let row;try{row=JSON.parse(head.slice('私信扫描结果（仅计数）：'.length))}catch{}
  const phase=row?.phase==='baseline'?'首次基线（仅登记，不回复）':row?.phase==='process'?'常规处理':'阶段未确认'
  const lane=new Map([['manual','人工复核'],['owner-priority','主人优先'],['targeted','活跃会话'],['continuation','自主续接'],['discovery','会话发现']]).get(row?.scanSource)
  return projection('私信扫描结果','social',phase+(lane?' · '+lane:'')+'；防重登记不等于已读或回复。',numberCounts(row,scanCounts))
 }
 if(head.startsWith('原生实时接收：')){const code=head.slice('原生实时接收：'.length);return projection('原生实时接收','network',receiveDetails.get(code)||'接收状态未进一步分类。',[],receiveDetails.has(code)&&!['same-account-command-candidate','social-heartbeat-baseline-handoff','explicit-recovery-verified'].includes(code)?'warning':undefined)}
 if(head.startsWith('视频画面未通过核验：')){const code=head.slice('视频画面未通过核验：'.length).split('；')[0];return projection('视频画面未通过核验','video',visualDetails.get(code)||'未形成完整可信画面证据。',[],'warning')}
 if(head.startsWith('评论互动决策：')){const value=head.slice('评论互动决策：'.length);const label=value.startsWith('已准备表达')?'已准备表达，尚未确认发送。':value.startsWith('skip（')?'选择不参与，未发起发送。':value.startsWith('close（')?'选择结束交流，未发起发送。':value.startsWith('defer（')?'选择延期，未发起发送。':'决定已记录，不能据此认定发送。';return projection('评论互动决策','social',label)}
 if(head.startsWith('评论发送结果：')){const value=head.slice('评论发送结果：'.length);return projection('评论发送结果','social',value==='已核验回执'?'已取得原平台回执（不等于已证实公开可见）。':value.startsWith('发送前延期')?'发送前延期，未确认发送。':'尚无可核验回执。',[],value==='已核验回执'?undefined:'warning')}
 if(head.startsWith('私信发送未核验：')){const m=head.match(/^私信发送未核验：(platform-code|receipt-missing|send-exception|adapter-unconfirmed)(?: code=(-?\d{1,9}))?(?: type=(ResponseCodeException|NetworkException|TimeoutError|OutboundHeld|RuntimeError|ValueError|OSError|ConnectionError))?$/u);return projection('私信发送未核验','social',m?({'platform-code':'平台返回异常码','receipt-missing':'缺少平台回执','send-exception':'发送调用异常','adapter-unconfirmed':'适配器未确认'}[m[1]])+(m[2]?' · 业务码 '+m[2]:'')+(m[3]?' · '+m[3]:'')+'；不是送达确认。':'尚未取得可信送达回执。',[],'warning')}
 if(head.startsWith('私信发送参数核验（脱敏）:')){const fields=Object.create(null);for(const m of head.matchAll(/(?:^| )([a-z_]+)=(-?\d{1,9})(?= |$)/g))fields[m[1]]=Number(m[2]);return projection('私信发送参数核验','social',Number.isSafeInteger(fields.response_platform_code)?'观察到的响应业务码 '+fields.response_platform_code+'；参数核验不代表送达。':'仅为发送参数诊断，不代表送达。',numberCounts(fields,[['post_count','POST 次数'],['http_status','HTTP 状态'],['text_utf8_bytes','正文 UTF-8 字节'],['form_content_utf8_bytes','表单 UTF-8 字节']]))}
 const sync=head.match(/^主 Session 静默同步：宿主注入已返回；本批 (\d+) 条，剩余 (\d+) 条(?:；恢复在线补投)?$/u)
 if(sync)return projection('主 Session 静默同步','model','宿主注入调用已返回，不等于每条均已取得最终回执。',[{label:'本批',value:Number(sync[1])},{label:'剩余',value:Number(sync[2])}])
 const scan=head.match(/^私信会话数为 (\d+)，本轮最多检查 (\d+) 个，其余保留待扫描$/u)
 if(scan)return projection('私信会话分批扫描','social','其余会话保留待扫描。',[{label:'会话数',value:Number(scan[1])},{label:'本轮最多检查',value:Number(scan[2])}])
 const ctrl=head.match(/^运行控制：(master|life|planner|replies)=(on|off)；Life=(active|paused|disabled|off|observe|sleeping)，计划员=(on|off)，互动回复=(on|off)$/u)
 if(ctrl)return projection('运行控制变更','other',({master:'总开关',life:'Life',planner:'计划员',replies:'互动回复'}[ctrl[1]])+' '+(ctrl[2]==='on'?'开启':'关闭')+'；计划员 '+(ctrl[4]==='on'?'开启':'关闭')+'；互动回复 '+(ctrl[5]==='on'?'开启':'关闭'))
 if(head.startsWith('运行控制：'))return projection('运行控制变更','other','运行控制已记录，具体状态请查看当前运行状态。')
 if(/^大肥鱼 [\d.]+(?:-[a-z]+\.\d+)? 统一互动后台已启动/u.test(head))return projection('统一互动后台启动','social','私信与评论共用原调度，按当前权限运行。')
 if(head==='Processing request of type CallToolRequest'||head==='Processing request of type ListToolsRequest')return projection('MCP 工具请求','other',head.endsWith('CallToolRequest')?'收到工具调用请求，尚无执行结果。':'收到工具目录请求。')
 const known=moreLabels.find(([prefix])=>head.startsWith(prefix));if(known)return projection(known[1],known[2],null,[],known[0].startsWith('私信自动回复警告')?'warning':undefined)
 return null
}
const ERROR_DETAILS={ETIMEDOUT:'连接或请求超时',ECONNRESET:'连接被对端重置',ECONNREFUSED:'连接被拒绝',ENOTFOUND:'无法解析目标域名',EAI_AGAIN:'DNS 查询暂时失败',ENOSPC:'存储空间不足',EACCES:'访问权限不足',EPERM:'操作权限不足',ENOENT:'所需文件或目录不存在',SQLITE_BUSY:'数据库暂时被占用',SQLITE_CORRUPT:'数据库完整性错误','HTTP 429':'请求频率受限','HTTP 503':'服务暂时不可用','-509':'平台请求保护'}
// Severity is derived from the event header or a bounded, recognized child diagnostic,
// not arbitrary text generated by an agent or a numeric diagnostic counter.
const DECLARED=/^\[?(INFO|WARN(?:ING)?|ERROR|FATAL|DEBUG)\]?(?:\s|:)/i
const CODE=/\b(?:ETIMEDOUT|ECONNRESET|ECONNREFUSED|ENOTFOUND|EAI_AGAIN|ENOSPC|EACCES|EPERM|ENOENT|SQLITE_BUSY|SQLITE_CORRUPT|HTTP 429|HTTP 503)\b|(?:^|\s)-509(?:\s|$)/i
const EXCEPTION=/\b(?:TypeError|ReferenceError|RangeError|SyntaxError|TimeoutError|ConnectionError|PermissionError|FileNotFoundError|ModuleNotFoundError|ImportError|MemoryError|RuntimeError)\b/
const INSTALL_FAILURE=/^\s*(?:ERROR(?:\s|:)|FATAL(?:\s|:)|failed(?:\s|:)|Traceback \(most recent call last\):|(?:ERROR: )?Could not install packages|(?:TypeError|RuntimeError|ModuleNotFoundError|ImportError|OSError|PermissionError):)/i
const POSITIVE_PREFIX=/^(?:单条笔记：新写了|本轮原创主评论诊断：|今天累计自主选中|本轮视频参考范围|本轮已选|设置已保存并本地核验|本地语义回忆已就绪|本地语义回忆索引同步完成|评论复核(?:开始|结束)|Life 深层观察附件：已写入|Life 视觉记忆整合：|梗图诊断：|@诊断：|MCP 已就绪|已铺好|已挂载|已更新|B站扫码图片已生成|扫码身份已暂存|用户数据已备份到|每日自动业务备份完成)/u
const FAILURE_HEADER=/^(?:后台通知调度执行错误|私信自动回复错误|评论互动错误|自主调度执行失败|独立记忆检索路由不可用|本地视觉模型安装或自检失败|视觉识别失败|模型调用失败|模型超时|本地语义模型安装失败|(?:本地语义运行时：)?[^，,：:]{0,35}(?:下载源失败|下载失败|安装失败|启动失败|请求失败|连接失败|调用失败|读取失败|写入失败|保存失败|核验失败|执行失败|处理失败|运行失败|发生异常|执行错误))(?=[:：\s（(]|$)/u
const SAFE_COUNTS=[['候选','候选'],['详情','详情'],['内容证据','内容证据'],['视觉描述','视觉描述'],['工具入选','工具入选'],['工具错误','工具错误']]
function eventCounts(head){return SAFE_COUNTS.flatMap(([key,label])=>{const m=head.match(new RegExp('(?:^|[：，,\\s])'+key+'\\s+(\\d{1,8})(?=[，,\\s]|$)','u'));return m?[{label,value:Number(m[1])}]:[]})}
export function classifyRuntimeLine(line,{source=''}={}){
 const text=String(line),time=text.match(TIMESTAMP)?.[1]||null,head=text.split('\n',1)[0].replace(TIMESTAMP,'').trim()
 const declared=head.match(DECLARED)?.[1]?.toLowerCase(),eventHead=(declared?head.replace(DECLARED,'').trim():head).replace(/^(?:⚠️|🔒)\s*/u,'').replace(/^私密经历整理：(?=主 Session 当前轮次经历未完整受理：)/u,'')
 const install=/^(?:install|asr-install)\.log$/.test(source),stats=eventHead.startsWith('本轮视频工具漏斗：'),counts=stats?eventCounts(eventHead):[]
 if(/^主人私信定向检查(?:开始|结束)：/.test(eventHead))for(const [key,label,unit] of [['日常','日常秒数','s'],['活跃','活跃秒数','s'],['本轮','本轮秒数','s'],['耗时','耗时毫秒','ms'],['当前间隔','当前秒数','s']]){const m=eventHead.match(new RegExp(key+' (\\d{1,9})'+unit+'(?=[，,\\s]|$)'));if(m)counts.push({label,value:Number(m[1])})}
 const mainMemory=eventHead.startsWith('主 Session 当前轮次经历整理：'),mainMemoryIncomplete=eventHead.startsWith('主 Session 当前轮次经历未完整受理：')
 if(mainMemory||mainMemoryIncomplete){
  const receipt=eventHead.match(/(?:^主 Session 当前轮次经历整理：|；)受理 (\d{1,8}) 条（已知重复 (\d{1,8}) 条）(?:，确认保存 (\d{1,8}) 条，等待补偿 (\d{1,8}) 条，未确认保存 (\d{1,8}) 条)?(?:，明确未写入 (\d{1,8}) 条)?$/u)
  if(receipt){for(const [i,label] of ['受理','已知重复','确认保存','等待补偿','未确认保存','明确未写入'].entries())if(receipt[i+1]!==undefined)counts.push({label,value:Number(receipt[i+1])})}
 }
 const retry=/^本地语义运行时：[^，]{0,80}下载源失败，尝试下一个来源：/u.test(eventHead)
 const setupBlocked=eventHead.startsWith('评论互动错误：')&&/快速设置还需在大肥鱼管理中心确认完成/u.test(eventHead)
 const exit=eventHead.match(/^(?:刷B站结束|装依赖结束|装转写依赖结束)[^\n]*?(?:code|exit)=(\d+)(?:\/(\d+))?/u)
 const exitFailed=exit&&[exit[1],exit[2]].some(n=>n!==undefined&&Number(n)!==0)
 const installFailure=install&&text.split('\n').some(l=>INSTALL_FAILURE.test(l.replace(TIMESTAMP,'')))
 const knownFailure=FAILURE_HEADER.test(eventHead)||/^(?:failed|fatal|Traceback)(?:\s|:)/i.test(eventHead)||Boolean(eventHead.match(EXCEPTION)&&/^\w+Error:/.test(eventHead))||/^[^，,：:。；;\n]{1,70}(?:失败|错误|异常|超时)(?=[:：（(]|$)/u.test(eventHead)
 let level='info'
 if(declared)level=['error','fatal'].includes(declared)?'error':declared.startsWith('warn')?'warning':'info'
 else if(mainMemoryIncomplete)level='warning'
 else if(stats)level=counts.some(x=>x.label==='工具错误'&&x.value>0)?'warning':'info'
 else if(retry||setupBlocked)level='warning'
 else if(exit)level=exitFailed?'error':'info'
 else if(POSITIVE_PREFIX.test(eventHead))level='info'
 else if(/^(?:评论互动警告|警告[:：]|退避[:：]|限流[:：]|dsh: warning:)/iu.test(eventHead))level='warning'
 else if(knownFailure||installFailure||CODE.test(eventHead))level='error'
 // Continuations belong to their event, but cannot upgrade an otherwise successful
 // header: they may contain video titles, private summaries or model reasoning.
 const diagnostic=level==='info'?'':install||knownFailure||declared?text:eventHead
 const reason=diagnostic.match(CODE)?.[0]?.trim().toUpperCase()||null
 const exception=diagnostic.match(EXCEPTION)?.[0]||null
 const fetchFailed=/\bfetch failed\b/i.test(diagnostic)
 const category=mainMemory||mainMemoryIncomplete?'memory':stats?'video':setupBlocked?'auth':retry||fetchFailed?'network':categories.find(([,pattern])=>pattern.test(eventHead+' '+(reason||'')))?.[0]||'other'
 let label=EVENT_LABELS.find(([prefix])=>eventHead.startsWith(prefix)||eventHead.startsWith('⚠️ '+prefix)||eventHead.startsWith('🔒 '+prefix))?.[1]
 if(mainMemoryIncomplete)label='主 Session 自动经历未完整受理'
 else if(mainMemory)label=eventHead==='主 Session 当前轮次经历整理：无需保存'?'主 Session 自动经历整理：无需保存':'主 Session 自动经历整理'
 else if(retry)label='本地语义运行时下载源失败，尝试备用来源'
 else if(setupBlocked)label='首次配置尚未完成，评论检测暂缓'
 else if(eventHead.startsWith('本地语义模型安装失败'))label='本地语义模型安装失败'
 else if(eventHead.startsWith('刷B站开跑失败'))label='视频探索启动失败'
 else if(eventHead.startsWith('评论复核失败'))label='评论复核失败'
 else if(eventHead.startsWith('总开关文件同步失败')||eventHead.startsWith('总开关状态文件同步失败'))label='运行开关状态同步失败'
 else if(eventHead.startsWith('单条笔记：新写了'))label='视频笔记写入完成'
 else if(eventHead.startsWith('本轮原创主评论诊断：'))label='本轮原创评论诊断'
 else if(eventHead.startsWith('装依赖结束'))label='运行依赖安装结束'
 else if(eventHead.startsWith('本地语义回忆索引同步完成'))label='本地语义索引同步完成'
 if(install&&!time)label=level==='error'?'依赖安装输出中检测到异常':'依赖安装输出'
 const operational=mainMemory||mainMemoryIncomplete?null:operationalEvent(eventHead)
 if(operational){label=operational.message;counts.push(...operational.counts);if(!declared&&level==='info'&&operational.level)level=operational.level}
 const detail=setupBlocked?'需要完成首次配置后再启动业务。':reason?ERROR_DETAILS[reason]||reason:fetchFailed?(retry||eventHead.startsWith('本地语义模型安装失败')?'下载请求失败':'网络请求失败')+'（fetch failed）；日志未提供更具体的网络原因。':exception?`异常类型：${exception}`:exit?`退出码：${exit[1]}${exit[2]===undefined?'':' / '+exit[2]}`:null
 const fallback='未识别的原始事件；为保护私信、模型输出和凭据，此处不显示原文。可在本机导出的对应日志中按时间定位。'
 return {time,level,category:operational?.category||category,reason,message:label||(detail&&!exit?detail:level==='error'?'未识别的异常事件':level==='warning'?'未识别的警告事件':'未分类运行记录'),detail:operational?.detail||detail||(!label?fallback:counts.length?null:'已识别事件类型；该行没有可安全展示的更多结构化字段。'),exception,...(counts.length?{counts}:{}),...(retry?{retrying:true}:{})}
}
export function parseRuntimeEvents(text,{source='',truncated=false}={}){
 const events=[];let lines=[],lineNo=0,startLine=1,first=true
 const emit=()=>{if(!lines.length)return;const row=classifyRuntimeLine(lines.join('\n'),{source});events.push({...row,source,lineStart:startLine,lineCount:lines.length});lines=[]}
 for(const line of String(text).split(/\r?\n/)){
  lineNo++;if(first&&truncated){first=false;continue}first=false
  if(!line.trim())continue
  if(TIMESTAMP.test(line)){emit();startLine=lineNo}
  else if(!lines.length)startLine=lineNo
  lines.push(line)
 }
 emit();return events
}
export function readRuntimeLogs(dir,{errorsOnly=false,exportAll=false}={}){
 const coverage=[],rows=[];let errors=0,matched=0
 for(const source of SOURCES){
  let fd
  try{
   const path=join(dir,source),before=lstatSync(path)
   if(!before.isFile()||before.isSymbolicLink())throw Error('not-regular-file')
   fd=openSync(path,constants.O_RDONLY|(constants.O_NOFOLLOW||0));const st=fstatSync(fd)
   if(!st.isFile()||st.dev!==before.dev||st.ino!==before.ino)throw Error('file-changed')
   const start=Math.max(0,st.size-MAX_BYTES),buf=Buffer.alloc(st.size-start)
   let n=0;while(n<buf.length){const got=readSync(fd,buf,n,buf.length-n,start+n);if(!got)break;n+=got}
   let count=0,errorCount=0
   for(const row of parseRuntimeEvents(buf.subarray(0,n).toString('utf8'),{source,truncated:start>0})){
    count++;if(row.level==='error'){errors++;errorCount++}
    if(errorsOnly&&row.level!=='error')continue
    matched++;rows.push({...row,record:count,windowStartByte:start});if(rows.length>MAX_ROWS*2)rows.splice(0,MAX_ROWS)
   }
   coverage.push({source,status:'read',bytes:st.size,readBytes:n,windowStartByte:start,truncated:start>0||n!==buf.length,records:count,errors:errorCount})
  }catch(e){coverage.push({source,status:e?.code==='ENOENT'?'absent':'unavailable'})}finally{if(fd!==undefined)closeSync(fd)}
 }
 const max=exportAll?MAX_ROWS:80
 return {ok:true,format:'runtime-log-summary/v2',retention:{days:RUNTIME_LOG_RETENTION.days,maxBytesPerFile:RUNTIME_LOG_RETENTION.maxBytes,sweepMinutes:RUNTIME_LOG_RETENTION.interval/60000},capturedAt:new Date().toISOString(),coverage,errors,matched,omitted:Math.max(0,matched-max),rows:rows.sort((a,b)=>(Date.parse(b.time)||0)-(Date.parse(a.time)||0)||SOURCES.indexOf(b.source)-SOURCES.indexOf(a.source)||b.record-a.record).slice(0,max),rawIncluded:false}
}
