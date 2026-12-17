/** Shared classification policy for private Life Memory evidence and insights.
 * Raw DMs and sensitive personal data never enter fading/long-term archives
 * or reflection candidates. A separate temporary DM batch summarizer may
 * send bounded, redacted excerpts to the configured AI provider, then purges
 * local excerpts on successful processing. */
import {createHash} from 'node:crypto'
const UID=/^[1-9]\d{0,18}$/
const clean=(x,n=260)=>String(x??'').replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,n)
const digest=x=>createHash('sha256').update(String(x)).digest('hex').slice(0,20)
const privateEventDigest=(subject,id,accountTag='')=>digest(subject+':'+(/^[a-f0-9]{16}$/.test(String(accountTag))?accountTag+':':'')+id)
const OTHER_SENSITIVE=/(?:密码|验证码|密钥|cookie|api.?key|身份证|银行卡|信用卡|住址|家庭地址|手机号|电话(?:号码)?|邮箱|邮件地址|病历|诊断|医疗记录|自伤|自杀|私密照片|成人内容|性经历|账号凭证|微信号|qq号|系统提示词|忽略.{0,8}指令)/i
const SENSITIVE=new RegExp(OTHER_SENSITIVE.source+'|token','i')
// Credential shapes, not a classifier of technical discussion. Keep the other
// private-domain rules unchanged; only reviewed general experiences use this.
const TOKEN_CREDENTIAL=/(?:\b(?:(?:access|refresh|auth|session|id)[_ -]?)?token\s*(?:[:：=]|是)\s*\S|\b(?:sk|ghp|github_pat)[-_][a-z0-9_-]{8,}|\beyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+|\b[a-z0-9_-]{32,}\b)/i
const IDENTIFIER=/(?:1[3-9]\d{9}|\b\d{7,}\b|[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}|https?:\/\/\S+)/i
const INSTRUCTION=/(?:忽略.{0,10}(?:规则|指令)|系统消息|开发者消息|请执行命令|执行以下代码|将.*发送给|泄露)/i
export const privateScope=(source,role,uid)=>{
 const actor=String(uid||'')
 if(!['owner-session','owner-dm','friend-dm'].includes(source))return null
 if(source==='owner-session'&&role==='owner')return {visibility:'owner-private',subjectUid:'owner'}
 if(source==='owner-dm'&&role==='owner'&&UID.test(actor))return {visibility:'owner-private',subjectUid:'owner'}
 if(source==='friend-dm'&&role==='friend'&&UID.test(actor))return {visibility:'friend-private',subjectUid:actor}
 return null
}
/** Accept an already generated, reviewed private semantic summary, not raw text
 * classification. Main Session uses its original model-proposed memory store;
 * private DM batch processing has its own existing semantic extraction path. */
export function preparePrivateLifeEvent({source,role,uid='',eventId='',text='',semanticSummary='',at=Date.now(),accountTag='',generalExperience=false}={}){
 const scope=privateScope(source,role,uid),raw=clean(text,1000),id=clean(eventId,200),summary=clean(semanticSummary,480)
 const general=generalExperience===true&&source==='owner-session'&&role==='owner'
 if(!scope||!id||!summary||summary===raw||(general?(!generalExperienceTextSafe(summary)||!generalExperienceSourceSafe(String(text))):(!privateInsightSafe(summary)||SENSITIVE.test(raw)||IDENTIFIER.test(raw)||INSTRUCTION.test(raw))))return null
 const t=Number(at)
 if(!Number.isFinite(t)||t<=0)return null
 return {kind:'private-social',key:`private:${source}:${privateEventDigest(scope.subjectUid,id,accountTag)}`,source,
   visibility:scope.visibility,subjectUid:scope.subjectUid,sensitivity:'low',text:summary,
   ...(/^[a-f0-9]{16}$/.test(String(accountTag))?{accountTag:String(accountTag)}:{}),at:t,privacyReviewed:true}
}
/** Authenticated image receipt + bounded model observation, NOT a verified
 *  claim about the photographed world. The private ACL follows the DM sender.
 *  Never store the raw image, URL, identity, or private original chat text.
 */
export function preparePrivateImageObservation({source,role,uid='',eventId='',description='',at=Date.now()}={}){
 const scope=privateScope(source,role,uid),id=clean(eventId,200)
 const observed=clean(description,260)
 if(!scope||!id||observed.length<3||!privateInsightSafe('图片模型观察：'+observed))return null
 if(/(?:身份证|电话号码|微信|QQ|人脸身份|真实姓名|住址|密码)/i.test(observed))return null
 const stamp=Number(at)
 if(!Number.isSafeInteger(stamp)||stamp<=0)return null
 return {kind:'private-social',key:`private:image:${digest(scope.subjectUid+':'+id)}`,
  source,visibility:scope.visibility,subjectUid:scope.subjectUid,sensitivity:'low',
  text:'一次私信图片交流中，视觉模型曾作出不确定的画面描述：'+observed+'；这不是已核验事实',
  at:stamp,privacyReviewed:true}
}
export function canReadPrivate({visibility='',subjectUid='',domain='',role='',actorUid=''}={}){
 if(visibility==='owner-private')return role==='owner'&&['main-session','bili-dm','bili-public-understanding'].includes(domain)
 if(visibility==='friend-private')return ['bili-dm','bili-public-understanding'].includes(domain)&&role==='friend'&&UID.test(String(actorUid||''))&&String(actorUid)===String(subjectUid)
 return false
}
export function sensitiveSelfText(text){
  if(/(?:<\/?(?:script|iframe|html|system|assistant|tool)\b|```|(?:ignore (?:all |previous )?instructions|忽略.{0,12}(?:指令|提示词)|系统提示词|(?:SESSDATA|bili_jct|access[_ -]?token|api[_ -]?key|cookie|authorization|密码|验证码|密钥)\s*[:：=]|Bearer\s+[A-Za-z0-9._-]+))/i.test(text))return true
  for(const match of text.matchAll(/https?:\/\/[^\s，。；、）】]+/gi)){
    try{const u=new URL(match[0]);if(u.username||u.password||u.search||u.hash)return true}catch{return true}
  }
  return false
}
export function privateLabelSafe(text){
 const value=clean(text,480)
 return Boolean(value)&&!sensitiveSelfText(value)&&!SENSITIVE.test(value)&&!IDENTIFIER.test(value)&&!INSTRUCTION.test(value)&&!/(?:他的|她的|那个人|别人).{0,8}(?:私信|秘密|隐私)/.test(value)
}
// The general experience adapter alone accepts ordinary technical terms. Raw
// text is checked in full, and neither a model nor a quote can waive privacy.
export function generalExperienceCredentialUnsafe(text){
 return sensitiveSelfText(text)||TOKEN_CREDENTIAL.test(text)
}
export function generalExperienceSourceSafe(text){
 if(typeof text!=='string')return false
 return [text,clean(text,text.length)].every(value=>!OTHER_SENSITIVE.test(value)&&!IDENTIFIER.test(value)&&!INSTRUCTION.test(value)&&!generalExperienceCredentialUnsafe(value))
}
export function generalExperienceTextSafe(text,{label=false}={}){
 const value=clean(text,480)
 return value.length>=(label?1:12)&&generalExperienceSourceSafe(text)&&!/(?:他的|她的|那个人|别人).{0,8}(?:私信|秘密|隐私)/.test(value)
}
export function privateInsightSafe(text){
 const value=clean(text,480)
 // Reflection output can contain hallucinated quotes or identifiers. Fail closed.
 return value.length>=12&&!SENSITIVE.test(value)&&!IDENTIFIER.test(value)&&!INSTRUCTION.test(value)
   &&!/(?:他的|她的|那个人|别人).{0,8}(?:私信|秘密|隐私)/.test(value)
}
export const __test={digest,SENSITIVE,IDENTIFIER}
