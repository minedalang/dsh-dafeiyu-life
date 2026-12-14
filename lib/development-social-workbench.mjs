// The management workbench owns ONLY a temporary synthetic social session.
// It is not a global Life mode. No production send, memory, or account adapter
// is injected here; the sole host dependency is the existing text model route.
import {createSocialSimulator} from '../tools/dev13-social-simulator.mjs'
import {createInteractionBatcher} from './interaction-batch.mjs'
import {createInstanceWork} from './instance-shutdown.mjs'

export function createDevelopmentSocialWorkbench({getScope,invoke,getPersona,createSimulator=createSocialSimulator}){
  let session=null,busy=false,closed=false
  const work=createInstanceWork()
  const empty=()=>({active:false,busy,fullLifeMode:false,productionIsolated:false})
  const current=s=>!closed&&s===session&&s.scope===getScope()
  const stop=async()=>{
    const old=session;session=null
    if(old)try{await old.sim?.close()}finally{await old.batcher.closeAndWait()}
  }
  async function status(){
    if(session&&!current(session)){
      if(!busy&&!closed)return execute({action:'stop'})
      return empty()
    }
    return session?{active:true,busy,fullLifeMode:false,productionIsolated:false,report:session.sim?.status()||null}:empty()
  }
  async function execute(body){
    if(closed)throw Error('开发工作台已关闭')
    if(busy)throw Error('当前测试操作尚未结算，请勿重复提交')
    busy=true
    try{return await work.run(async()=>{
      if(session&&!current(session))await stop()
      if(body?.action==='stop'){await stop();return {...empty(),busy:false}}
      if(body?.action==='start'){
        if(session)return {...await status(),busy:false}
        if(body.confirmModelUse!==true)throw Error('需要确认测试将使用已配置的互动模型并计入真实模型消耗')
        const scope=getScope();if(!scope)throw Error('当前账号或宿主运行状态不可用')
        const s={scope,sim:null,batcher:null};session=s
        const assertCurrent=()=>{if(!current(s))throw Error('模拟会话所属账号或宿主状态已变化')}
        s.batcher=createInteractionBatcher({getPersona:()=>getPersona(),captureReadScope:()=>()=>current(s),
          invoke:async prompt=>{assertCurrent();const output=await invoke(prompt);assertCurrent();return output},
          logger:{warn(){},error(){}}})
        const generate=(kind,req)=>s.batcher.generate({...req,kind,socialAutonomy:true,allowTodoIntake:false,todoIntake:false})
        try{s.sim=await createSimulator({generateDm:req=>generate('dm',req),generateComment:req=>generate('comment',req)});assertCurrent()}
        catch(e){await stop();throw e}
        return {...await status(),busy:false}
      }
      if(!session)throw Error('请先启动独立模拟测试')
      // Structured developer controls, not a natural language classifier.
      const actions=new Set(['dm','comment','at','duplicate','drop','connect','deny-send','pause-replies','resume-replies','tick','unknown-next','unknown-comment-next','block-source','expire-auth','reverify-auth'])
      if(!actions.has(body?.action))throw Error('不支持的模拟操作')
      const isMessage=['dm','comment','at'].includes(body.action)
      if(isMessage&&(typeof body.text!=='string'||!body.text.trim()))throw Error('请输入模拟消息')
      const s=session
      await s.sim.run({command:body.action,text:isMessage?body.text:''})
      if(!current(s)){await stop();throw Error('模拟会话所属账号或宿主状态已变化')}
      return {...await status(),busy:false}
    },'独立开发模拟工作台')}finally{busy=false}
  }
  // The host drains admitted HTTP requests first. No new test may start after
  // close, and the simulator waits for its scheduler before deleting temp data.
  return {status,execute,async closeAndWait(){closed=true;await work.closeAndWait();await stop();return true}}
}
