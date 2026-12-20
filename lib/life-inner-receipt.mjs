// Code-only projection of a single actual solitude choice. No private text,
// source IDs, inferred mental content, or cross-turn/time-based joins.
const count=n=>Number.isSafeInteger(n)&&n>=0
const phases=new Set(['solitude-completed','single-completed','private-completed','private-returned','not-expanded','response-unavailable','format-rejected','scope-changed','awaiting-response'])
const formatCodes=new Set(['empty-or-response-limit','model-json-invalid','model-response-shape','missing-action','unexpected-action','unexpected-fields'])
const responseCodes=new Set(['resource-deferred','rate-limited','authentication','invalid-request','upstream-gateway','timeout','network','provider-unavailable'])
export function sanitizeInnerLifeReceipt(row){
  if(!row||!count(row.at)||typeof row.latestChoice!=='boolean'||!['chosen','considered','interrupted'].includes(row.state)||
    !['unrecorded','saved','unknown','rejected','not-requested','not-attempted'].includes(row.persistence))return null
  const out={at:row.at,latestChoice:row.latestChoice,state:row.state,persistence:row.persistence}
  if(row.state==='considered'&&count(row.settledAt)&&row.settledAt>row.at)out.settledAt=row.settledAt
  if(row.persistence==='saved'&&count(row.changed))out.changed=row.changed
  if(row.persistence==='not-requested'&&['not-proposed','empty-updates'].includes(row.persistenceCode))out.persistenceCode=row.persistenceCode
  if(row.persistence==='rejected'&&['scope-changed','scope-or-format-rejected','reference-changed','format-rejected','storage-busy','storage-unavailable','write-rejected'].includes(row.persistenceCode))out.persistenceCode=row.persistenceCode
  if(phases.has(row.phase))out.phase=row.phase
  if(out.phase==='format-rejected'&&formatCodes.has(row.formatCode))out.formatCode=row.formatCode
  if(out.phase==='response-unavailable'&&responseCodes.has(row.responseCode))out.responseCode=row.responseCode
  if(out.phase==='response-unavailable'&&Number.isInteger(row.httpStatus)&&row.httpStatus>=400&&row.httpStatus<=599)out.httpStatus=row.httpStatus
  if(['private-completed','private-returned','single-completed'].includes(out.phase)){
    for(const key of ['materialCount','thoughtCount','ownerExpressionCount'])if(count(row[key]))out[key]=Math.min(10000,row[key])
  }
  if(['recorded','rejected'].includes(row.recognition))out.recognition=row.recognition
  return out
}
export function describeInnerLifeReceipt(value){
  const r=sanitizeInnerLifeReceipt(value)
  if(!r)return '仅确认本轮选择私下考虑；这条旧记录没有关联的独处执行和想法保存回执，不能推断产生过什么想法。'
  const phase={
    'solitude-completed':'普通独处已成立，不需要额外思考模型或产出',
    'single-completed':'同一轮私域生活模型已返回有效选择，无需额外调用',
    'private-completed':'后续私域思考模型已返回有效结果',
    'private-returned':'选择后的独处专用模型已返回（旧记录）',
    'not-expanded':'进一步私域思考未展开（额度、作用域或材料不满足）',
    'response-unavailable':'独处专用模型未取得可用响应',
    'format-rejected':'独处专用模型输出未通过格式核验',
    'scope-changed':'独处期间作用域发生变化',
    'awaiting-response':'尚未确认独处专用模型返回'
  }[r.phase]||'没有独立的模型处理回执'
  const formatReason={'empty-or-response-limit':'空返回或响应超出原长度限制','model-json-invalid':'不是完整合法 JSON','model-response-shape':'JSON 不是对象','missing-action':'缺失必填动作','unexpected-action':'动作与已选独处不一致','unexpected-fields':'存在不符合本轮格式的字段'}[r.formatCode]
  const responseReason={'resource-deferred':'模型资源暂不可用','rate-limited':'模型服务限流','authentication':'模型认证或权限异常','invalid-request':'模型请求或配置不被接受','upstream-gateway':'模型上游服务异常','timeout':'模型请求超时','network':'模型传输异常','provider-unavailable':'模型服务异常，具体原因未核实'}[r.responseCode]
  const persistence={saved:count(r.changed)?'想法账本已结算 '+r.changed+' 项变更（含新增、修订或放下）':'想法账本已确认变更','not-requested':'模型未提出想法变更（不是保存失败）','not-attempted':r.phase==='solitude-completed'?'没有执行想法保存，不影响独处':'未进入有效想法保存步骤',rejected:'想法保存未通过核验',unknown:'想法保存结果待核实',unrecorded:'没有可核验的想法保存回执'}[r.persistence]
  return [r.state==='interrupted'?'独处后续中断':r.state==='considered'?(['format-rejected','response-unavailable','not-expanded','awaiting-response'].includes(r.phase)?'独处选择已结算，后续思考尚无有效完成回执':'本地独处选择已结算'):'已选择独处，尚无完成回执',phase,...(formatReason?[formatReason]:[]),...(responseReason?[responseReason+(r.httpStatus?'（HTTP '+r.httpStatus+'）':'')]:[]),
    ...(count(r.materialCount)?['提供 '+r.materialCount+' 条私域材料（不代表实际采用）']:[]),
    ...(count(r.thoughtCount)?['其中已有保留想法 '+r.thoughtCount+' 条']:[]),
    ...(count(r.ownerExpressionCount)?['另提供本人过去表达 '+r.ownerExpressionCount+' 条（仅回想）']:[]),
    persistence,...(r.persistenceCode==='not-proposed'?['返回对象未包含想法更新字段']:r.persistenceCode==='empty-updates'?['返回了空更新列表']:[]),...(r.recognition?['主观认识变更'+(r.recognition==='recorded'?'已登记':'未通过核验')]:[]),
    '不代表产生新认识或执行外部行为'].join('；')+'。'
}
