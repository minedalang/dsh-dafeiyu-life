/**
 * dsh-dafeiyu-life —— 浏览器半端（**设置在「设置」里的一页**）
 * ============================================================================
 * ⭐ **client bundle 不是 ESM，是自注册脚本**（2026-10-14 从官方包里挖到的约定）：
 *
 *     window.__ModuleLoader__.load({
 *       id: '<包名>',                       // 必须等于 package.json 的 name
 *       factory: (require) => { ... return { inject: [...], apply(ctx) {...} } },
 *     })
 *
 * ⭐ **怎么进「设置」**（抄第三方插件 `dsh-meme/client.js`，2026-10-14 使用者指出位置不对后才查到）：
 *
 *     const slots = ctx.get('slots')
 *     slots.inject('settings.section', () => slots.register(
 *       { name: 'settings.section', id: 'dafeiyu-life', order: 30, label: '大肥鱼' },   // label = 左侧导航那一项
 *       () => h(Panel),
 *     ))
 *
 *   ⇒ **别自己糊一个标题栏按钮 + 全屏 overlay** ✗（第一版就是这么干的，使用者一眼看出"跟别的插件不一样"）。
 *
 * 这一页要满足使用者 2026-10-14 说的形状：
 *   · **总开关 → 打开之后配置自定义自动刷时间段**（支持跨午夜和多时段）
 *   · **数字项要能自己填**（定量刷：每天几条）
 *   · B站账号常规登录由管理中心管理；原生设置保留显式安全恢复入口。
 *   · 会发东西出去的（自动评论）、要下大模型的（本地转写）**默认关**
 * ============================================================================
 */
window.__ModuleLoader__.load({
  id: 'dsh-dafeiyu-life',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    const API = '/api/bili-duty'
    // Non-secret routing hint; real browser owner HTML is still checked on every launch.
    const manageBrowserReadyOrigin={current:''}
    /* ⚠️ 原来 jget/jpost 直接 .json()、从不看 res.ok ⇒ HTTP 500 的 {ok:false,error}
     *    会被调用方当成「已保存 / 成功」，绿色提示把故障盖掉。（2026-10-16 审查修） */
    const asJson = async (res) => {
      // 服务端 403 可能来自“总开关已关”、本机同源校验，不能一概说成宿主拦截。
      // 只读取本插件返回的简短 error，不回显响应体或敏感信息。
      if (res.ok) return res.json()
      let reason = ''
      try {
        const detail = await res.json()
        if (detail && typeof detail.error === 'string') reason = detail.error.slice(0, 160)
      } catch { /* 不是 JSON 时保留明确 HTTP 状态 */ }
      throw new Error('HTTP ' + res.status + (reason ? '：' + reason : '（本地接口拒绝，原因未返回）'))
    }
    const jget = async (p, signal) => asJson(await fetch(API + p, { credentials: 'same-origin', referrerPolicy:'no-referrer', ...(signal?{signal}:{}) }))
    const jpost = async (p, body, signal) => asJson(await fetch(API + p, {
      method: 'POST', signal,
      credentials: 'same-origin',
      referrerPolicy:'no-referrer',
      headers: { 'content-type': 'application/json', 'x-dafeiyu-management-intent':'1' },
      body: JSON.stringify(body || {}),
    }))

    // One read-only binding snapshot shared by all native rows.
    // The persisted binding, not the title, master switch or active Agent, owns identity.
    const CHARACTER=API+'/life-character.png'
    let bindingSnapshot={state:'loading',id:''},bindingFlight=null,bindingTimer=null,bindingEpoch=0
    const bindingListeners=new Set()
    const publishBinding=next=>{
      if(next.state===bindingSnapshot.state&&next.id===bindingSnapshot.id)return
      bindingSnapshot=next;for(const listener of bindingListeners)listener(next)
    }
    const refreshBinding=()=>{
      if(!bindingListeners.size||bindingFlight)return
      const epoch=bindingEpoch,controller=new AbortController()
      bindingFlight=controller
      const timeout=setTimeout(()=>controller.abort(),10000)
      Promise.resolve().then(async()=>{
        const response=await fetch(API+'/main-session?directory=1',{credentials:'same-origin',cache:'no-store',referrerPolicy:'no-referrer',signal:controller.signal})
        const data=await response.json()
        if(epoch!==bindingEpoch)return
        if(response.status===423&&data?.maintenance===true){publishBinding({state:'maintenance',id:''});return}
        if(!response.ok||data?.ok!==true||data.directoryProtocol!==4||typeof data.selectedId!=='string')throw Error('binding unavailable')
        publishBinding({state:'ready',id:data.targetArchived===true?'':data.selectedId})
      }).catch(()=>{if(epoch===bindingEpoch)publishBinding({state:'unavailable',id:''})}).finally(()=>{
        clearTimeout(timeout)
        if(bindingFlight===controller)bindingFlight=null
        if(epoch===bindingEpoch&&bindingListeners.size)bindingTimer=setTimeout(refreshBinding,4000)
      })
    }
    const invalidateBinding=()=>{
      bindingEpoch++;clearTimeout(bindingTimer);bindingTimer=null;bindingFlight?.abort();bindingFlight=null
      publishBinding({state:'loading',id:''});refreshBinding()
    }
    function useBoundMainSession(){
      const [value,setValue]=React.useState(()=>bindingSnapshot)
      React.useEffect(()=>{
        const first=!bindingListeners.size;bindingListeners.add(setValue);setValue(bindingSnapshot)
        if(first)refreshBinding()
        return ()=>{bindingListeners.delete(setValue);if(!bindingListeners.size)invalidateBinding()}
      },[])
      return value
    }
    const isMainSession=(binding,sessionId)=>binding.state==='ready'&&!!binding.id&&typeof sessionId==='string'&&sessionId.replace(/^session-/,'')===binding.id
    const fishImage=(size,alt='')=>h('img',{src:CHARACTER,alt,referrerPolicy:'no-referrer',draggable:false,style:{display:'block',width:size,height:size,objectFit:'contain',flexShrink:0}})
    function MainSessionMark({sessionId}){
      const binding=useBoundMainSession()
      return isMainSession(binding,sessionId)?h('span',{title:'大肥鱼主 Session','aria-label':'大肥鱼主 Session',style:{display:'inline-flex',alignItems:'center',flexShrink:0}},fishImage(24,'大肥鱼主 Session')):null
    }

    // Official optional sidebar slot. No session creation/navigation or DOM hacks.
    // Resolve the optional primitive only when the row actually renders.
    const bindNativeMainSession=async(sessionId)=>{
      const current=await jget('/main-session?directory=1')
      if(current?.directoryProtocol!==4||current.nativeBindingAvailable!==true||typeof current.selectedId!=='string')throw Error('当前后端或宿主不支持原生绑定，请使用管理页手动选择。')
      const result=await jpost('/main-session/bind',{confirm:'BIND_EXISTING_MAIN_SESSION',sessionId,expectedId:current.selectedId})
      if(result?.ok!==true||result.selectedId!==String(sessionId).replace(/^session-/,''))throw Error('绑定未获确认，请在管理页核对。')
      if(bindingListeners.size)invalidateBinding()
      return result
    }
    function BindMainSessionMenu({sessionId,useMenuOpenState}){
      const [menuOpen,setMenuOpen]=useMenuOpenState()
      const pending=React.useRef(false)
      const [busy,setBusy]=React.useState(false)
      const [binding,setBinding]=React.useState(null)
      // Read fresh when this native menu opens. A failed/old backend never
      // supplies a misleading bound badge; no list polling or host mutation.
      React.useEffect(()=>{
        let active=true
        if(menuOpen){
          setBinding(null)
          jget('/main-session?directory=1').then(data=>{
            if(active&&data?.directoryProtocol===4&&typeof data.selectedId==='string')setBinding({row:sessionId,selectedId:data.selectedId})
          }).catch(()=>{})
        }else setBinding(null)
        return ()=>{active=false}
      },[menuOpen,sessionId])
      const isBound=menuOpen&&binding?.row===sessionId&&typeof sessionId==='string'&&!!sessionId&&binding.selectedId===sessionId.replace(/^session-/,'')
      let MenuItemButton
      try{MenuItemButton=require('@deepseek-ai/dsh-client-ui-primitives').MenuItemButton}catch{}
      const select=async()=>{
        if(pending.current||isBound||typeof sessionId!=='string'||!sessionId)return
        pending.current=true;setBusy(true)
        try{
          const result=await bindNativeMainSession(sessionId)
          setMenuOpen(false)
          window.alert('已设为大肥鱼主 Session。'+(result.targetLive?'':'会话尚未驻留，待 DSH 激活后可同步。')+' 未改变其他设置。')
        }catch(e){window.alert('主 Session 绑定未确认：'+String(e?.message||e).slice(0,200)+' 可在管理页手动选择。')}
        finally{pending.current=false;setBusy(false)}
      }
      const label=busy?'正在绑定…':isBound?'★ 当前大肥鱼主 Session':'设为大肥鱼主 Session'
      return MenuItemButton?h(MenuItemButton,{separatorBefore:true,disabled:busy||isBound,onSelect:select},label):h('button',{type:'button',role:'menuitem','data-bd-btn':'',disabled:busy||isBound,onClick:select},label)
    }
    // The host's generic tool row prints image metadata, not pixels. Own only
    // our share tool's card; use the Session-scoped host loader, never a file
    // path, an attachment ID supplied by model text, or a new HTTP route.
    function ObservationImage({attachment,loadImage}){
      const [attempt,retry]=React.useState(0)
      const [state,setState]=React.useState({status:'loading'})
      React.useEffect(()=>{
        let active=true
        const request={attachment,loadImage,attempt}
        setState({...request,status:'loading'})
        Promise.resolve().then(()=>loadImage(attachment)).then(url=>{
          if(active)setState(typeof url==='string'&&url?{...request,status:'ready',url}:{...request,status:'error'})
        }).catch(()=>{if(active)setState({...request,status:'error'})})
        return ()=>{active=false}
      },[attachment,loadImage,attempt])
      const current=state.attachment===attachment&&state.loadImage===loadImage&&state.attempt===attempt
      if(current&&state.status==='error')return h('div',{role:'status'},'图片未能加载。',h('button',{type:'button','data-bd-btn':'',onClick:()=>retry(n=>n+1)},'重试预览'))
      if(!current||state.status!=='ready')return h('p',{role:'status'},'正在加载已分享的观察图片…')
      return h('img',{src:state.url,alt:'大肥鱼分享的视频观察图片',style:{display:'block',maxWidth:'100%',maxHeight:'60vh',width:'auto',height:'auto',objectFit:'contain',borderRadius:8},onError:()=>setState(previous=>previous===state?{...state,status:'error',url:undefined}:previous)})
    }
    function ObservationShareToolRow({phase,block,callId,loadImage,inspect}){
      const result=phase==='result'
      const content=result&&Array.isArray(block?.content)?block.content:[]
      const images=content.filter(part=>part?.type==='image'&&part.attachment)
      const attachment=result&&block&&!block.isError&&images.length===1?images[0].attachment:null
      return h('section',{'data-dafeiyu-observation-share':'',style:{padding:'8px 0',maxWidth:'100%',overflowWrap:'anywhere'}},
        h('div',{style:{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}},
          h('strong',null,'大肥鱼 · 分享观察图片'),
          typeof inspect==='function'?h('button',{type:'button','data-bd-btn':'',onClick:inspect},'查看工具回执'):null),
        !result?h('p',{role:'status'},'等待分享结果…'):attachment&&typeof loadImage==='function'?
          h(ObservationImage,{key:callId+':'+attachment.attachmentId,attachment,loadImage}):
          h('p',{role:'status'},attachment?'当前客户端未提供会话图片加载能力。':'本次没有可展示的图片。'),
        result&&content.some(part=>part?.type==='text')?h('details',null,h('summary',null,'分享回执'),
          h('pre',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:'0.85em'}},content.filter(part=>part?.type==='text').map(part=>part.text).join('\n'))):null)
    }
    // Host-owned, replayable turn data, independent of collapsed tool rows.
    // Only the actual root share call and its appended result can contribute.
    // DSH requires location data.key === definition.kind; a mismatch aborts the entire transcript.
    const observationShareKey='dafeiyu-observation-shares'
    const observationShareDefinition={
      kind:observationShareKey,
      match(event){
        if(!Number.isSafeInteger(event?.data?.turn))return null
        const id=String(event.data.turn)
        if(event.type==='turn/start')return {id,role:'start'}
        if(event.type==='tool/call'||event.type==='tool/result'&&event.surfaceOp==='append')return {id,role:'update'}
        return null
      },
      start(_context,{event}){return {turn:event.data.turn,calls:new Map(),images:[]}},
      update({state},{event}){
        const data=event.data
        if(!state||data.turn!==state.turn||!Number.isSafeInteger(data.step))return state
        const rawId=event.type==='tool/call'?data.callId:data.message?.source?.callId
        if((typeof rawId!=='string'&&typeof rawId!=='number')||String(rawId)==='')return state
        const key=JSON.stringify([data.step,String(rawId)])
        const calls=new Map(state.calls)
        if(event.type==='tool/call'){
          if(data.name==='dafeiyu_share_observation')calls.set(key,true)
          else calls.delete(key)
          return {...state,calls}
        }
        if(event.type!=='tool/result'||event.surfaceOp!=='append'||!calls.delete(key))return state
        const message=data.message
        const parts=Array.isArray(message?.content)?message.content.filter(part=>part?.type==='image'):[]
        const a=parts.length===1?parts[0].attachment:null
        if(message?.isError===true||!a||typeof a.attachmentId!=='string'||!a.attachmentId||
          !['image/jpeg','image/png','image/webp','image/gif'].includes(a.mediaType)||
          ![a.bytes,a.width,a.height].every(n=>Number.isSafeInteger(n)&&n>0))return {...state,calls}
        // Keep only the host's documented attachment coordinates, never text or URLs.
        const attachment={attachmentId:a.attachmentId,mediaType:a.mediaType,bytes:a.bytes,width:a.width,height:a.height}
        if(state.images.some(item=>item.key===key||item.attachment.attachmentId===attachment.attachmentId))return {...state,calls}
        return {...state,calls,images:[...state.images,{key,attachment}]}
      },
      buildLocationData({state},scope,previous){
        if(scope!=='turn'||!state||!state.images.length)return null
        if(previous?.kind==='turn'&&previous.turn===state.turn&&previous.key===observationShareKey&&previous.value===state.images)return previous
        return {kind:'turn',turn:state.turn,key:observationShareKey,value:state.images}
      },
    }
    function registerObservationTurnTail(ctx,slots){
      const conversation=ctx.uiConversation||(typeof ctx.get==='function'?ctx.get('uiConversation'):undefined)
      if(typeof conversation?.events?.register!=='function'||typeof conversation?.imageUrl!=='function')return
      function ObservationTurnTail({turn,sessionId}={}){
        const loadImage=React.useMemo(()=>attachment=>conversation.imageUrl(sessionId,attachment),[sessionId])
        const images=turn?.data?.get?.(observationShareKey)
        if(typeof sessionId!=='string'||!sessionId||!Array.isArray(images)||!images.length)return null
        return h('section',{'data-dafeiyu-observation-tail':'',style:{display:'flex',flexDirection:'column',gap:10,margin:'10px 0',maxWidth:'100%',minWidth:0}},
          ...images.map(({key,attachment})=>h('figure',{key:JSON.stringify([sessionId,key,attachment.attachmentId]),style:{margin:0,maxWidth:'100%'}},
            h(ObservationImage,{attachment,loadImage}),
            h('figcaption',{style:{fontSize:'0.8em',opacity:0.8,marginTop:5}},'大肥鱼分享的观察图片 · 视频采样画面'))))
      }
      ctx.effect(()=>conversation.events.register(observationShareDefinition),'dsh-dafeiyu-life: observation turn data')
      slots.inject('conversation.chat.turnTail',()=>{
        // Old chain-style/missing slots must not replace another feature's tail.
        try{return slots.register({name:'conversation.chat.turnTail',id:'dafeiyu-life.observation-shares'},ObservationTurnTail)}catch{/* original tool card remains */}
      })
    }
    const CSS = `
[data-bd-page]{display:flex;flex-direction:column;gap:18px;padding:2px 2px 8px;max-width:640px;}
    [data-bd-page][data-bd-wide]{max-width:none;width:100%;}
    [data-bd-page][data-bd-wide] [data-bd-list]{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;}
[data-bd-sec]{display:flex;flex-direction:column;gap:8px;}
[data-bd-h]{font-size:11px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-bd-row]{display:flex;align-items:center;gap:10px;flex-wrap:wrap;}
[data-bd-grow]{flex:1;min-width:0;}
[data-bd-label]{font-size:13px;}
[data-bd-note]{font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-bd-sw]{flex:none;width:38px;height:22px;border-radius:11px;border:0;cursor:pointer;position:relative;
  background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.35));transition:background .15s;padding:0;}
[data-bd-sw][data-on]{background:#3b82f6;}
[data-bd-sw] i{position:absolute;top:3px;left:3px;width:16px;height:16px;border-radius:50%;background:#fff;
  transition:left .15s;display:block;}
[data-bd-sw][data-on] i{left:19px;}
[data-bd-sw][disabled]{opacity:.45;cursor:default;}
[data-bd-sub]{margin-left:14px;padding-left:12px;border-left:2px solid var(--dsw-alias-bg-layer-3,rgba(255,255,255,.1));
  display:flex;flex-direction:column;gap:10px;}
[data-bd-input]{width:100%;box-sizing:border-box;padding:7px 9px;border-radius:8px;font-size:12px;
  border:1px solid var(--dsw-alias-bg-layer-3,rgba(255,255,255,.14));
  background:var(--dsw-alias-bg-layer-4,rgba(128,128,128,.12));color:inherit;font-family:inherit;}
[data-bd-input]:focus{outline:none;border-color:#3b82f6;}
[data-bd-num]{width:88px;text-align:center;}
[data-bd-btn]{padding:7px 12px;border-radius:8px;font-size:12px;cursor:pointer;font-family:inherit;white-space:nowrap;
  border:1px solid var(--dsw-alias-bg-layer-3,rgba(255,255,255,.16));
  background:var(--dsw-alias-bg-layer-4,rgba(128,128,128,.14));color:inherit;}
[data-bd-btn]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(128,128,128,.24));}
[data-bd-btn][data-primary]{background:#3b82f6;border-color:#3b82f6;color:#fff;}
[data-bd-btn][disabled]{opacity:.5;cursor:default;}
[data-bd-msg]{font-size:11px;line-height:16px;padding:7px 9px;border-radius:8px;word-break:break-all;
  background:var(--dsw-alias-bg-layer-4,rgba(128,128,128,.12));color:var(--dsw-alias-label-tertiary,#9aa0a6);}
[data-bd-msg][data-warn]{color:#f59e0b;}
[data-bd-msg][data-good]{color:#22c55e;}
[data-bd-migration-spin]{display:inline-block;width:20px;height:20px;margin-right:10px;border:3px solid currentColor;border-right-color:transparent;border-radius:50%;vertical-align:middle;animation:bd-migration-rotate .8s linear infinite}
@keyframes bd-migration-rotate{to{transform:rotate(360deg)}}
@media(prefers-reduced-motion:reduce){[data-bd-migration-spin]{animation:none}}
[data-bd-qr]{display:flex;gap:14px;align-items:flex-start;}
[data-bd-qr] img{width:150px;height:150px;border-radius:8px;background:#fff;padding:6px;}
[data-bd-pre]{margin:6px 0 0;padding:8px 9px;border-radius:8px;max-height:170px;overflow:auto;font-size:11px;
  line-height:15px;white-space:pre-wrap;word-break:break-all;
  background:var(--dsw-alias-bg-layer-4,rgba(0,0,0,.25));color:var(--dsw-alias-label-secondary,#c9ccd1);}
    /* ⭐ 2026-10-21 重做：卡片网格 + 颜色全部取「真实存在」的主题变量
       （之前用了 --dsw-alias-bg-layer-1 / --dsw-alias-bg-layer-3 —— 这两个在应用里根本不存在 ⇒
        fallback 落到硬编码深色，而文字用的 --dsw-alias-label-primary 是存在的 ⇒ 浅色主题下变近黑 ⇒ 黑底黑字看不见） */
    [data-bd-list]{margin:10px 0 0;max-height:none;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;}
    [data-bd-item]{display:flex;flex-direction:column;overflow:hidden;border-radius:12px;
      background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.06));
      border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.22));
      color:var(--dsw-alias-label-primary,inherit);}
    [data-bd-cover]{display:block;width:100%;aspect-ratio:16/9;height:auto;object-fit:cover;
      background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.1));}
    [data-bd-item-body]{display:flex;flex-direction:column;gap:4px;padding:9px 11px;min-width:0;}
    [data-bd-item-t]{font-size:13px;line-height:18px;font-weight:600;
      color:var(--dsw-alias-label-primary,inherit);
      display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;word-break:break-word;}
    [data-bd-item-t] a{color:inherit;text-decoration:none;}
    [data-bd-item-t] a:hover{text-decoration:underline;}
    [data-bd-item-n]{font-size:11px;line-height:15px;color:var(--dsw-alias-label-tertiary,inherit);margin:0;}
    [data-bd-item-why]{font-size:12px;line-height:17px;color:var(--dsw-alias-label-secondary,inherit);
      display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;}
    [data-bd-comment-body]{display:block;white-space:pre-wrap;overflow-wrap:anywhere;-webkit-line-clamp:unset;}
    [data-bd-sticker-preview]{display:block;max-width:210px;max-height:160px;object-fit:contain;border-radius:8px;margin:6px 0;}
    [data-bd-clickable]{cursor:pointer;transition:border-color .12s,background .12s;}
    [data-bd-clickable]:hover{border-color:var(--dsw-alias-brand-primary,rgba(76,141,255,.5));
      background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));}
    [data-bd-tabs]{display:flex;gap:4px;padding:4px;border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));}
    [data-bd-tab]{flex:1;min-width:0;cursor:pointer;font:inherit;font-size:13px;padding:7px 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary,inherit);}
    [data-bd-tab]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));}
    [data-bd-tab][aria-selected=true]{background:var(--dsw-alias-bg-layer-1,#fff);color:var(--dsw-alias-label-primary,inherit);font-weight:600;box-shadow:0 1px 2px rgba(0,0,0,.12);}
    [data-bd-away]{display:none !important;}
    [data-bd-chip]{cursor:pointer;white-space:nowrap;font:inherit;font-size:12px;padding:3px 10px;border-radius:999px;
      border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.22));background:transparent;
      color:var(--dsw-alias-label-secondary,inherit);}
    [data-bd-chip]:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(127,127,127,.1));}
    [data-bd-chip][aria-selected=true]{color:var(--dsw-alias-label-primary,inherit);
      border-color:var(--dsw-alias-brand-primary,rgba(76,141,255,.6));
      background:color-mix(in srgb,var(--dsw-alias-brand-primary,#4c8dff) 16%,transparent);}
    [data-bd-tier]{font-weight:600;color:var(--dsw-alias-label-secondary,inherit);}
    [data-bd-tier='值得看']{color:#3fb950;}
    [data-bd-tier='可以看']{color:#d29922;}
    [data-bd-tier='不值当']{color:var(--dsw-alias-label-tertiary,inherit);}
[data-bd-kv]{font-size:11px;line-height:18px;color:var(--dsw-alias-label-tertiary,#9aa0a6);word-break:break-all;}
[data-bd-badge]{font-size:11px;padding:2px 7px;border-radius:6px;
  background:var(--dsw-alias-bg-layer-4,rgba(128,128,128,.14));color:var(--dsw-alias-label-secondary,#c9ccd1);}
/* v2.4.83 — DSH 原生设置页，保留主题变量并提升交互辨识度 */
[data-bd-page]{gap:19px;}
[data-bd-281-intro]{display:flex;gap:6px;flex-wrap:wrap;margin:9px 0 0}
[data-bd-281-intro] span{font-size:11px;line-height:1.45;padding:5px 8px;border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.2));border-radius:9px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.08));color:var(--dsw-alias-label-secondary,inherit)}
/* Two distinct scopes: release highlights vs. the product's lasting capabilities. */

/* Header action buttons never sit beside the feature panels. */
[data-bd-header]{display:flex;gap:14px;align-items:flex-start;justify-content:space-between;flex-wrap:wrap}
[data-bd-header-copy]{min-width:180px;flex:1 1 220px}
[data-bd-header-actions]{display:flex;gap:8px;align-items:center;justify-content:flex-end;flex-wrap:wrap;flex:0 1 auto}
[data-bd-header-actions] [data-bd-btn]{white-space:nowrap}
@media(max-width:500px){[data-bd-header-actions]{justify-content:flex-start;width:100%}}
[data-bd-feature-panel]{margin-top:11px;border-radius:12px;padding:11px 12px;border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.2))}
[data-bd-feature-panel="release"]{border-color:rgba(50,165,105,.54);background:rgba(51,168,103,.095)}
[data-bd-feature-panel="core"]{background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.055))}
[data-bd-feature-panel] [data-bd-feature-heading]{font-size:12px;font-weight:800;line-height:1.4}
[data-bd-feature-panel="release"] [data-bd-feature-heading]{color:var(--dsw-alias-color-success,#36aa70)}
[data-bd-feature-panel] [data-bd-281-intro]{margin-top:8px}
[data-bd-feature-panel="release"] [data-bd-281-intro] span{border-color:rgba(51,168,103,.3);background:rgba(51,168,103,.07)}

[data-bd-sec]{padding:15px 17px;border:1px solid var(--dsw-alias-bg-layer-3,rgba(128,128,128,.18));border-radius:15px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));}
[data-bd-sub]{padding:10px 0 10px 14px;border-left:3px solid #35a185;}
[data-bd-sw][data-on]{background:#18966f;box-shadow:0 0 0 3px rgba(24,150,111,.09);}
[data-bd-h]{font-size:12px;font-weight:750;letter-spacing:.02em;}
[data-bd-input]{border-radius:10px;padding:9px 11px;transition:border-color .15s,box-shadow .15s;}
[data-bd-input]:focus{border-color:#2d85c6;box-shadow:0 0 0 3px rgba(45,133,198,.13);}
[data-bd-btn]{border-radius:10px;font-weight:650;transition:filter .15s,transform .15s;}
[data-bd-btn]:not(:disabled):hover{transform:translateY(-1px);}
[data-bd-btn][data-primary]{background:#187c63;border-color:#187c63;color:#fff;}
[data-bd-browser-auth]{display:flex;flex-direction:column;gap:10px;padding:13px;border:1px solid rgba(24,124,99,.48);border-radius:12px;background:rgba(24,124,99,.065);margin:4px 0;}
[data-bd-browser-auth] [data-bd-note]{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary,inherit)}
[data-bd-upgrade] [data-bd-note]{font-size:12px;line-height:1.6;color:var(--dsw-alias-label-secondary,inherit);overflow-wrap:anywhere}
[data-bd-browser-recovery]:not([hidden]){display:flex;flex-direction:column;gap:10px}
[data-bd-browser-auth] [data-bd-label]{font-size:14px;font-weight:750}
[data-bd-browser-auth] [data-bd-input]{max-width:180px;font-size:14px;letter-spacing:.08em}
[data-bd-tabs]{border-radius:12px;}
[data-bd-tab][aria-selected=true]{box-shadow:0 3px 10px rgba(40,88,160,.1);}
[data-bd-item]{box-shadow:0 5px 18px rgba(26,57,98,.07);border-radius:14px;}
[data-bd-author-link]{display:inline-flex;align-items:center;color:#168a65;font-size:15px;font-weight:750;text-decoration:none;border:1px solid rgba(34,161,116,.3);background:rgba(41,178,120,.1);border-radius:999px;padding:6px 13px;width:fit-content;}
[data-bd-author-link]:hover{text-decoration:underline;filter:brightness(1.1);}
@media(max-width:600px){[data-bd-sec]{padding:11px 12px;}}

`


    /* ────────────── 小组件 ────────────── */

    function Switch({ on, onChange, disabled }) {
      return h('button', {
        'data-bd-sw': '',
        'data-on': on ? '' : undefined,
        disabled: Boolean(disabled),
        title: on ? '已开' : '已关',
        onClick: () => { if (!disabled) onChange(!on) },
      }, h('i'))
    }

    function ToggleRow({ label, note, on, onChange, disabled }) {
      return h('div', { 'data-bd-row': '' },
        h('div', { 'data-bd-grow': '' },
          h('div', { 'data-bd-label': '' }, label),
          note ? h('div', { 'data-bd-note': '' }, note) : null),
        h(Switch, { on, onChange, disabled }))
    }

    function useStatus(intervalMs) {
      const [st, setSt] = React.useState(null)
      // ⭐ 2026-10-19（用户报"没有开关这一项，只能让 ai 帮我开"）：读不到配置时界面只显示"读设置中…"，
      //    用户会以为是开关坏了 ✗ ⇒ 数一下连续失败次数，交给界面把话说清楚（版本太旧 / 没重启 / 读不到）
      const [fails, setFails] = React.useState(0)
      const [maintenance, setMaintenance] = React.useState(null)
      React.useEffect(() => {
        let alive = true, inFlight = false, controller = null
        const tick = async () => {
          if (!alive || inFlight) return
          inFlight = true
          // Same GET timeout as the management console; no overlapping polls.
          controller = typeof AbortController==='function'?new AbortController():null
          const timeout = controller?setTimeout(()=>controller.abort(),120000):null
          try {
          try {
            const d = await jget('/status?view=settings',controller?.signal)
            if (!alive) return
            if (d && d.ok) { setSt(d); setFails(0); setMaintenance(null);if(d.disasterOutcome?.verificationComplete===true&&!d.disasterOutcome.acknowledged)void jpost('/disaster-restore/acknowledge',{id:d.disasterOutcome.id}).catch(()=>{}); return }
          } catch { /* Try the independent maintenance-only endpoint below. */ }
          if (!alive) return
          try {
            const m = await jget('/migration/status',controller?.signal)
            if (!alive) return
            if (m?.ok && (m.maintenance || ['completed','cancelled','failed'].includes(m.status))) {
              setSt(null);setMaintenance(m);setFails(0);return
            }
          } catch { /* No maintenance route means a normal startup issue. */ }
          if (alive) {setMaintenance(null);setFails(n=>n+1)}
          } finally { if(timeout!==null)clearTimeout(timeout);controller=null;inFlight=false }
        }
        tick()
        const t = setInterval(tick, 2500)
        return () => { alive = false; clearInterval(t);controller?.abort() }
      }, [intervalMs])
      return [st, setSt, fails, maintenance, setMaintenance]
    }

    // Only the native settings slot mounts this component. No global polling,
    // notifications, management-center rendering or Life input.
    function DeveloperAnnouncements({pageRef}={}){
      const [data,setData]=React.useState(null)
      const [pending,setPending]=React.useState(false)
      const [copied,setCopied]=React.useState('')
      const refreshRef=React.useRef(null)
      React.useEffect(()=>{
        let alive=true,timer=null,expiryTimer=null,controller=null,latest=null
        const root=pageRef?.current
        const visible=()=>!document.hidden&&(!root||root.getClientRects().length>0&&(!root.checkVisibility||root.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})))
        let wasVisible=visible()
        const clearExpiry=()=>{clearTimeout(expiryTimer);expiryTimer=null}
        const clear=()=>{clearTimeout(timer);timer=null;clearExpiry();controller?.abort();controller=null}
        // Reproject the last local snapshot at its earliest expiry, even when
        // GitHub is unreachable. No polling or storage for permanent notices.
        const publish=(next)=>{
          latest=next;clearExpiry()
          if(!alive||!visible())return
          const now=Date.now()
          const notices=(latest?.notices||[]).filter(row=>!row.expiresAt||Date.parse(row.expiresAt)>now)
          setData(latest?{...latest,notices}:null)
          const end=Math.min(Infinity,...notices.filter(row=>row.expiresAt).map(row=>Date.parse(row.expiresAt)))
          // Browser setTimeout is bounded to a signed 32-bit delay. Recheck
          // long-lived notices when that delay elapses, not on a new poll.
          if(Number.isFinite(end))expiryTimer=setTimeout(()=>publish(latest),Math.min(2147483647,Math.max(0,end-now)))
        }
        const refresh=async(manual=false)=>{
          if(!alive||!visible()||controller)return
          clearTimeout(timer);timer=null
          const active=new AbortController();controller=active;setPending(true)
          try{
            const result=await jget('/announcements'+(manual?'?refresh=1':''),active.signal)
            if(result?.ok!==true||!['fresh','stale','unknown'].includes(result.state)||!Array.isArray(result.notices))throw Error('notice unavailable')
            if(alive&&controller===active){publish(result);setCopied('')}
          }catch{
            if(alive&&controller===active)publish(latest?{...latest,state:'stale'}:null)
          }finally{
            if(alive&&controller===active){controller=null;setPending(false);if(visible())timer=setTimeout(refresh,600000)}
          }
        }
        const visibility=()=>{const next=visible();if(next===wasVisible)return;wasVisible=next;if(!next){clear();setPending(false)}else{publish(latest);void refresh()}}
        // DSH may retain the settings slot while hiding its DOM. Observe only
        // this page root, not the rest of the application; no extra timer.
        const observer=root&&typeof IntersectionObserver==='function'?new IntersectionObserver(visibility):null
        observer?.observe(root)
        refreshRef.current=()=>refresh(true)
        document.addEventListener('visibilitychange',visibility)
        void refresh()
        return ()=>{alive=false;clear();observer?.disconnect();refreshRef.current=null;document.removeEventListener('visibilitychange',visibility)}
      },[])
      const rows=(data?.notices||[]).filter(row=>!row.expiresAt||Date.parse(row.expiresAt)>Date.now())
      if(!rows.length)return null
      const copy=async(row)=>{
        try{await navigator.clipboard.writeText(row.body);setCopied(row.id+':ok')}
        catch{setCopied(row.id+':failed')}
      }
      return h('section',{'data-bd-developer-announcements':'','aria-label':'开发者公告','aria-live':'off',style:{border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.3))',borderRadius:'10px',padding:'10px 12px',minWidth:0,overflowWrap:'anywhere'}},
        h('div',{'data-bd-row':'',style:{flexWrap:'wrap',gap:'8px'}},
          h('strong',{style:{fontSize:'12px'}},'开发者公告'),
          h('div',{'data-bd-grow':''}),
          h('button',{type:'button','data-bd-btn':'',disabled:pending,onClick:()=>refreshRef.current?.()},pending?'正在刷新…':'刷新公告')),
        data.state==='stale'?h('div',{'data-bd-note':''},'暂时无法获取最新公告，以下为本次运行的最近有效记录。'+(data.checkedAt!=null?' 最后更新：'+new Date(data.checkedAt).toLocaleString():'')):null,
        ...rows.map(row=>h('details',{key:row.id,style:{marginTop:'8px',minWidth:0}},
          h('summary',{style:{cursor:'pointer',fontSize:'13px',lineHeight:1.6,overflowWrap:'anywhere'}},
            row.severity==='urgent'?'【紧急】':row.severity==='warning'?'【提醒】':'',row.title),
          h('div',{style:{whiteSpace:'pre-wrap',overflowWrap:'anywhere',fontSize:'13px',lineHeight:1.65,margin:'8px 0',userSelect:'text'}},row.body),
          h('div',{'data-bd-row':'',style:{flexWrap:'wrap',gap:'8px'}},
            h('button',{type:'button','data-bd-btn':'',onClick:()=>copy(row)},'复制正文'),
            row.detailUrl?h('a',{href:row.detailUrl,target:'_blank',rel:'noopener noreferrer',style:{color:'inherit',textDecoration:'underline'}},'查看详细说明 ↗'):null),
          copied===row.id+':ok'?h('div',{'data-bd-note':'',role:'status'},'已复制。'):copied===row.id+':failed'?h('div',{'data-bd-note':'',role:'status'},'无法访问剪贴板，请选中正文手动复制。'):null)))
    }

    /* ────────────── 设置页正文 ────────────── */

    function Panel() {
      const announcementPageRef=React.useRef(null)
      const [st, setSt, fails, maintenance, setMaintenance] = useStatus(5000)
      const [busy, setBusy] = React.useState('')
      const [pendingIdentity,setPendingIdentity]=React.useState(null)
      const pendingRestoreUid=st?.account?.restoreReview?st.account.pendingUid:''
      React.useEffect(()=>{let live=true;setPendingIdentity(null);if(pendingRestoreUid)void jpost('/account/pending-identity',{uid:pendingRestoreUid}).then(p=>{if(live&&p?.ok===true&&p.uid===pendingRestoreUid)setPendingIdentity(p)}).catch(()=>{});return()=>{live=false}},[pendingRestoreUid])
      const [msg, setMsg] = React.useState('')
      const [manageError, setManageError] = React.useState('')
      const [manageBrowser,setManageBrowser] = React.useState(null)
      const [pairCode,setPairCode] = React.useState('')
      const [pairBusy,setPairBusy] = React.useState(false)
      const [pairResult,setPairResult] = React.useState('')
      const pairPending=React.useRef(false)
      const pairAbort=React.useRef(null)
      const manageOpenAbort=React.useRef(null)
      const [manageOpening,setManageOpening]=React.useState(false)
      const [manageNotice,setManageNotice]=React.useState('')
      const [browserAuthExpanded,setBrowserAuthExpanded]=React.useState(false)
      React.useEffect(()=>()=>{pairAbort.current?.abort();manageOpenAbort.current?.abort()},[])
      const [msgTone, setMsgTone] = React.useState('')
      const [kws, setKws] = React.useState(null)
      const [favFolders, setFavFolders] = React.useState(null)   // 收藏夹列表（下拉用，null = 还没读）
      const [favId, setFavId] = React.useState(null)             // 选中的收藏夹 fid（字符串）
      const [persona, setPersona] = React.useState(null)   // 人设提示词草稿
      const [rl, setRl] = React.useState(null)
      const [newVerSource, setNewVerSource] = React.useState('npm')
      const [newVer, setNewVer] = React.useState('')       // 发现的新版本号（空 = 没发现）
      const [npmUpdateState, setNpmUpdateState] = React.useState({status:'checking',latest:'',current:'',error:''})
      const [upgradeState,setUpgradeState]=React.useState(null)
      const [upgradeConnection,setUpgradeConnection]=React.useState('')
      const upgradePending=React.useRef(false)
      const upgradeEpoch=React.useRef(0)
      React.useEffect(()=>{
        let live=true,inFlight=false
        const tick=async()=>{
          if(inFlight||upgradePending.current)return
          inFlight=true;const epoch=upgradeEpoch.current
          try{
            const r=await jget('/upgrade',AbortSignal.timeout(10000))
            if(r?.ok!==true)throw Error('升级状态未确认')
            if(live&&epoch===upgradeEpoch.current){setUpgradeState(old=>r.phase==='idle'&&old?.phase==='failed'&&old.error?old:r);setUpgradeConnection('')}
          }catch{if(live&&epoch===upgradeEpoch.current)setUpgradeConnection('升级状态暂时无法读取，正在重新连接；请勿重复安装。')}
          finally{inFlight=false}
        }
        void tick();const timer=setInterval(tick,2500)
        return()=>{live=false;clearInterval(timer)}
      },[])
      React.useEffect(()=>{
        if((upgradeState?.phase==='idle'||upgradeState?.phase==='applied')&&newVer===upgradeState.current){
          setNewVer('');setNpmUpdateState(old=>({...old,status:'current',current:upgradeState.current}))
        }
      },[upgradeState?.phase,upgradeState?.current,newVer])
      const upgradeActive=['preparing','installing','verifying'].includes(upgradeState?.phase)
      const upgradeLocked=upgradeActive||upgradeState?.phase==='restart-required'||busy==='upgrade'||!!upgradeConnection||!upgradeState

      // ⚠️ 输入框必须绑"本地草稿"：页面每 5 秒轮询 /status，服务端那份会把 config 盖掉
      //    ⇒ 直接绑 cfg 的话，用户打字打到一半就被冲没了 ✗（2026-10-14 陌生人验收时抓到）
      const [perDay, setPerDay] = React.useState(null)
      const [pickPerRound, setPickPerRound] = React.useState(null)
      const [peakIntervalDraft, setPeakIntervalDraft] = React.useState(null)
      const [peakWindowsDraft, setPeakWindowsDraft] = React.useState(null)
      const [perRound, setPerRound] = React.useState(null)
      const [dmWatch, setDmWatch] = React.useState(null)          // 后台私信总开关
      const [dailyPublicCommentLimit, setDailyPublicCommentLimit] = React.useState(null)
      const [dynamicDailyLimitDraft, setDynamicDailyLimitDraft] = React.useState(null)
      const [commentQuota, setCommentQuota] = React.useState(null)
      const [memeMaxEntriesDraft, setMemeMaxEntriesDraft] = React.useState(null)
      const [commentMemeList,setCommentMemeList] = React.useState(null)
      const [memeImageDailyDraft,setMemeImageDailyDraft] = React.useState(null)
      const [memeImageRoundDraft,setMemeImageRoundDraft] = React.useState(null)
      const [memePromptExpanded,setMemePromptExpanded] = React.useState(false)
      const [memePromptDefault,setMemePromptDefault] = React.useState(null)
      const [memePromptDraft,setMemePromptDraft] = React.useState(null)
      const [memePromptLoading,setMemePromptLoading] = React.useState(false)
      const [visionPromptExpanded,setVisionPromptExpanded] = React.useState(false)
      const [visionPromptDefault,setVisionPromptDefault] = React.useState(null)
      const [visionPromptDraft,setVisionPromptDraft] = React.useState(null)
      const [visionPromptLoading,setVisionPromptLoading] = React.useState(false)
      const [visionBV,setVisionBV] = React.useState('')
      const [visionTest,setVisionTest] = React.useState(null)
      const [visionBusy,setVisionBusy] = React.useState(false)
      const [visionDraft,setVisionDraft] = React.useState(null)
      const [mentionTargets, setMentionTargets] = React.useState(null)
      const [mentionMode, setMentionMode] = React.useState(null)
      const [friendProfiles,setFriendProfiles] = React.useState(null)
      const [friendProfilesExpanded,setFriendProfilesExpanded] = React.useState(false)
      const [loreDraft,setLoreDraft] = React.useState(null)
      const [loreDefault,setLoreDefault] = React.useState(null)
      const [loreExpanded,setLoreExpanded] = React.useState(false)
      const [modelDraft,setModelDraft] = React.useState(null)
      const [login, setLogin] = React.useState(null)
      const [runNote, setRunNote] = React.useState(null)
      const [watchedRows, setWatchedRows] = React.useState(null)   // null = 还没读；[] = 读到了但没记录
      const [watchedPicked, setWatchedPicked] = React.useState(false) // 只看挑中的
    const [watchedState, setWatchedState] = React.useState('')
    const [watchedTier, setWatchedTier] = React.useState('')
    const [watchedOffset, setWatchedOffset] = React.useState(0)
    const [watchedTotal, setWatchedTotal] = React.useState(0)
    const tab = 'daily' // v2.4.86: 原生设置只保留日常；详细配置集中到管理中心
      const [diag, setDiag] = React.useState(null)      // 诊断信息文本
      const [checks, setChecks] = React.useState(null)   // 环境自检结果 [{name, ok, detail, fix}]
      const [loginState, setLoginState] = React.useState('')
      const [loginTone, setLoginTone] = React.useState('')
      /* ⚠️ 扫码轮询的 timer 必须能停：切走设置页后还在跑的话会在已卸载的组件上 setState，
       *    重复点「扫码登录」还会叠出第二个 timer。（2026-10-16 审查修） */
      const loginTimer = React.useRef(null)
      const alive = React.useRef(true)
      React.useEffect(() => () => {
        alive.current = false
        if (loginTimer.current) { clearInterval(loginTimer.current); loginTimer.current = null }
      }, [])

      const cfg = st?.config
      React.useEffect(() => {
        if (cfg && kws === null) setKws((cfg.keywords || []).join('\n'))
        if (cfg && persona === null) setPersona(cfg.personaPrompt || '')
        if (cfg && rl === null) setRl(cfg.reportLevel || 'full')
        if (cfg && perDay === null) setPerDay(String(cfg.perDay ?? 50))
        if (cfg && pickPerRound === null) setPickPerRound(String(cfg.pickPerRound ?? 5))
        if (cfg && peakIntervalDraft === null) setPeakIntervalDraft(String(cfg.peakIntervalMinutes ?? 30))
        if (cfg && peakWindowsDraft === null) {
          try {
            const rows = JSON.parse(cfg.peakWindows || '[]')
            setPeakWindowsDraft(Array.isArray(rows) ? rows.map(w => ({start:String(w.start||''),end:String(w.end||'')})) : [])
          } catch { setPeakWindowsDraft([]) }
        }
        if (cfg && perRound === null) setPerRound(String(cfg.commentPerRound ?? 5))
        if (cfg && dailyPublicCommentLimit === null) setDailyPublicCommentLimit(String(cfg.commentDailyLimit ?? 10))
        if (cfg && dynamicDailyLimitDraft === null) setDynamicDailyLimitDraft(String(cfg.dynamicDailyLimit ?? 3))
        if (cfg && memeImageDailyDraft === null) setMemeImageDailyDraft(String(cfg.commentMemesPerDay ?? 2))
        if (cfg && memeImageRoundDraft === null) setMemeImageRoundDraft(String(cfg.commentMemesPerRound ?? 1))
        if (cfg && memeMaxEntriesDraft === null) setMemeMaxEntriesDraft(String(cfg.memeMemoryMaxEntries ?? 300))
        if (cfg && mentionTargets === null) setMentionTargets(cfg.mentionTargets || '')
        if (cfg && mentionMode === null) setMentionMode(cfg.mentionMode || 'ai')
        if (cfg && friendProfiles === null) {try {setFriendProfiles(JSON.parse(cfg.mentionProfiles||'{}'))} catch {setFriendProfiles({})}}
        if (cfg && loreDraft === null) setLoreDraft(cfg.characterLore || '')
        if (cfg && dmWatch === null) setDmWatch(cfg.dmWatch !== false)
        if(cfg && visionDraft===null) setVisionDraft(Object.fromEntries(['visionModelProvider','visionModelId','visionReasoningEffort','visionFrames'].map(k=>[k,cfg[k]??''])))
        if(cfg && modelDraft===null) setModelDraft(Object.fromEntries(['videoModelProvider','videoModelId','videoReasoningEffort','interactionModelProvider','interactionModelId','interactionReasoningEffort'].map(k=>[k,cfg[k]||''])))
        if (cfg && favId === null) setFavId(String(cfg.favFolderId ?? 0))
      }, [cfg])

      // ⭐ 收藏夹列表：只读一次，读不到就空列表（别每 5 秒重拉）
      React.useEffect(() => {
        if (favFolders !== null) return
        jget('/fav-folders').then((r) => { if (alive.current) setFavFolders(r && r.ok ? (r.folders || []) : []) })
          .catch(() => { if (alive.current) setFavFolders([]) })
      }, [favFolders])

      // 10 秒刷新一次真实 SQLite 评论配额，0/每日上限来自 Python MCP 共用账本。
      React.useEffect(() => {
        let alive = true
        const fetchQuota = () => jget('/comment-quota').then(r => {if(alive) setCommentQuota(r)}).catch(() => {if(alive) setCommentQuota({ok:false})})
        fetchQuota()
        const timer = setInterval(fetchQuota, 10000)
        return () => {alive = false; clearInterval(timer)}
      }, [])

      const say = (text, tone) => {
        setMsg(text); setMsgTone(tone || '')
        setRunNote(text ? { t: text, tone: tone || '' } : null)   // ⭐ 同时镜像到顶部，免得提示掉到页面最底下看不见
      }

      // Official login links confer full Host owner access. Read only on an
      // explicit Desktop open action; never put the link into React state, plugin
      // API responses, logs, clipboard, management URL or persistent storage.
      const openExternalManagementLink = href => {
        const link=document.createElement('a');link.href=href;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';link.hidden=true
        document.body.appendChild(link);try{link.click()}finally{link.remove()}
      }
      const tryOfficialBrowserLogin = async (origin, signal, fragment = '') => {
        try {
          const raw=await pairingRpc('loginUrl',{},AbortSignal.any([signal,AbortSignal.timeout(4000)]))
          signal.throwIfAborted()
          if(typeof raw!=='string'||raw.length>8192)return false
          const login=new URL(raw)
          // Do not rewrite a credential for another authority, accept extra
          // query parameters, or forward it to a custom/plugin route.
          if(login.origin!==origin||login.pathname!=='/'||login.username||login.password||login.hash||login.searchParams.getAll('token').length!==1||!login.searchParams.get('token')||Array.from(login.searchParams.keys()).length!==1)return false
          if(fragment)login.hash=fragment // presentation only, not a new token endpoint
          openExternalManagementLink(login.href)
          return true
        }catch {return false} // never surface a credential-bearing exception
      }
      const waitForBrowserProbe = async (probeId, signal) => {
        // Poll only the owner-side status of this explicit launch, never the
        // browser cookie from Desktop. A report cannot grant any permission.
        for(let i=0;i<90;i++){
          signal.throwIfAborted()
          const r=await jpost('/open',{what:'manage',external:true,probeId},signal)
          if(r?.ok!==true||r.state!=='pending')return r?.ok===true?r.state:'unavailable'
          await new Promise((resolve,reject)=>{
            const stop=()=>{clearTimeout(timer);reject(signal.reason)}
            const timer=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve()},500)
            signal.addEventListener('abort',stop,{once:true})
            if(signal.aborted)stop()
          })
        }
        return 'unavailable'
      }
      // Desktop opens a clean external launcher; mobile/web keep their authenticated carrier.
      // The optional internal fallback is explicit, never silently replaces the chat window.
      const onOpenManage = async (tab = '', anchor = '', inside = false) => {
        if(manageOpenAbort.current)return
        const controller=new AbortController();manageOpenAbort.current=controller;setManageOpening(true)
        let timeout=setTimeout(()=>controller.abort(),12000)
        setManageError('');setPairResult('');setManageNotice('')
        try {
          const safeTab = ['firststart', 'models', 'home', 'life', 'life-agent'].includes(tab) ? tab : ''
          const safeAnchor=safeTab==='firststart'&&anchor==='fs-deps-card'?'fs-deps-card':''
          const protocol=String(window.location?.protocol||'')
          const desktop=protocol==='dsh-app:'&&window.location?.host==='app'
          if (!desktop&&!/^https?:$/i.test(protocol))
            throw new Error('当前不是受支持的 DSH Desktop 或 HTTP(S) 登录/配对页面')
          const path = '/api/bili-duty/manage' + (safeTab ? '?tab=' + encodeURIComponent(safeTab) : '')
          const probe = await fetch(path, {credentials: 'same-origin', redirect: 'manual', cache:'no-store', referrerPolicy:'no-referrer',signal:controller.signal})
          controller.signal.throwIfAborted()
          if (!probe.ok) {
            const reason=({401:'DSH 宿主尚未登录；无需重新扫码 B站',403:'当前来源或主人权限被拒绝',503:'宿主认证服务暂不可用'})[probe.status]||'没有获得管理中心页面，请检查插件是否已加载'
            throw new Error('HTTP '+probe.status+'：'+reason)
          }
          if (!/text\/html/i.test(String(probe.headers?.get?.('content-type') || '')))
            throw new Error('宿主未返回管理中心 HTML 页面')
          let isManage = probe.headers?.get?.('x-dafeiyu-management') === '1'
          if (!isManage && typeof probe.text === 'function') {
            const html = await probe.text()
            isManage = html.includes('<meta name="dafeiyu-management" content="1">')
          }
          if (!isManage) throw new Error('当前访问通道返回的不是大肥鱼管理中心；请检查 DSH 登录或配对状态')
          controller.signal.throwIfAborted()
          const target=path+(safeAnchor?'#'+safeAnchor:'')
          // Presentation-only marker: same-tab navigation needs a route back.
          const insideTarget=path+(safeTab?'&':'?')+'inside=1'+(safeAnchor?'#'+safeAnchor:'')
          if(desktop&&!inside){
            const result=await jpost('/open',{what:'manage',tab:safeTab,anchor:safeAnchor,external:true,browserProbe:true},controller.signal)
            controller.signal.throwIfAborted()
            const external=new URL(result.url)
            if(result.ok!==true||result.openIn!=='external-browser'||result.path!==target||!['http:','https:'].includes(external.protocol)||!['127.0.0.1','localhost','[::1]'].includes(external.hostname)||external.username||external.password||external.pathname+external.search+external.hash!==target.replace('/manage','/browser'))throw Error('未取得可信本机浏览器入口')
            pairAbort.current?.abort();setPairCode('');setPairResult('');setManageBrowser({origin:external.origin,tab:safeTab,anchor:safeAnchor})
            // Browser first: the existing cookie is only visible to that browser.
            // Official login stays at the Host root; an index handoff may reuse the same tab.
            const probeId=typeof result.probeId==='string'&&/^[a-f0-9-]{36}$/i.test(result.probeId)?result.probeId:''
            if(probeId){external.searchParams.set('probe',probeId);external.searchParams.set('hold','1')}
            // On a new Host authority (Desktop normally allocates a new port),
            // use the official login URL once. Its fragment survives the 303
            // to the authenticated index and immediately navigates the same tab.
            // Known working authority still probes existing browser cookies first.
            const handoffFragment=()=>{
              const fragment=new URLSearchParams({ 'dafeiyu-manage':'1',probe:probeId })
              if(safeTab)fragment.set('tab',safeTab)
              if(safeAnchor)fragment.set('anchor',safeAnchor)
              return fragment.toString()
            }
            let direct=false
            if(probeId&&result.singleTab===true&&manageBrowserReadyOrigin.current!==external.origin){
              direct=await tryOfficialBrowserLogin(external.origin,controller.signal,handoffFragment())
            }
            if(!direct)openExternalManagementLink(external.href)
            setManageNotice(direct?'正在通过 DSH 官方授权进入同一管理中心标签…':'正在检查浏览器授权…')
            if(probeId){
              clearTimeout(timeout);timeout=setTimeout(()=>controller.abort(),60000)
              let state='unavailable'
              try{state=await waitForBrowserProbe(probeId,controller.signal)}catch{/* clean browser guide remains available */}
              if(controller.signal.aborted)return
              if(state==='needs-login'&&!direct){
                // An expired cookie on a known authority still uses the official
                // index handoff when supported. Do not open a third manager tab.
                const handoff=result.singleTab===true
                if(await tryOfficialBrowserLogin(external.origin,controller.signal,handoff?handoffFragment():undefined)){
                  direct=handoff
                  setManageNotice('DSH 授权已打开，正在等待浏览器完成登录…')
                  try{state=await waitForBrowserProbe(probeId,controller.signal)}catch{state='unavailable'}
                }else state='unavailable'
              }
              if(controller.signal.aborted)return
              if(state==='ready'||state==='ready-in-place'){
                // A first-probe owner response navigates the original tab.
                // After the root exchange, keep the existing last-open fallback.
                if(state==='ready'&&!direct)openExternalManagementLink(new URL(target,external.origin).href)
                manageBrowserReadyOrigin.current=external.origin
                setManageNotice('授权成功，已打开大肥鱼管理中心。')
                return
              }
            }
            if(!controller.signal.aborted){setBrowserAuthExpanded(true);setManageNotice('自动授权未完成，请按下方指引手动配对。')}
          }else if(desktop){
            // Main-frame navigation preserves the official Desktop bridge. A
            // no-referrer link avoids forwarding the private scheme as Referer.
            const link=document.createElement('a');link.href=insideTarget;link.target='_self';link.rel='noreferrer';link.referrerPolicy='no-referrer';link.hidden=true
            document.body.appendChild(link);try{link.click()}finally{link.remove()}
          }else window.location.assign(insideTarget)
        } catch (e) {
          const message = '打开管理中心失败：' + (controller.signal.aborted?'请求已取消或超时':String(e?.message || e)) +
            '。请在当前 DSH 内重新登录或重启；手机请检查配对，不要直接将电脑本机 DSH 端口暴露到公网。'
          setManageError(message);setBrowserAuthExpanded(true);say(message, 'warn')
        } finally {clearTimeout(timeout);manageOpenAbort.current=null;setManageOpening(false)}
      }


      // First-time authorization can start directly at the official Host root.
      // Derive it only from the authenticated, validated local /open response.
      const onOpenBrowserLogin = async () => {
        setManageError('')
        try {
          if(window.location?.protocol!=='dsh-app:'||window.location?.host!=='app')throw Error('请在本机 DSH 原生设置中打开登录页')
          const result=await jpost('/open',{what:'manage',external:true})
          const external=new URL(result.url)
          if(result.ok!==true||result.openIn!=='external-browser'||result.path!=='/api/bili-duty/manage'||!['http:','https:'].includes(external.protocol)||!['127.0.0.1','localhost','[::1]'].includes(external.hostname)||external.username||external.password||external.pathname!=='/api/bili-duty/browser'||external.search||external.hash)throw Error('未取得可信本机浏览器入口')
          const login=new URL('/',external.origin)
          const link=document.createElement('a');link.href=login.href;link.target='_blank';link.rel='noopener noreferrer';link.referrerPolicy='no-referrer';link.hidden=true
          document.body.appendChild(link);try{link.click()}finally{link.remove()}
        }catch(e){setManageError('打开 DSH 官方登录页失败：'+String(e?.message||e).slice(0,160))}
      }

      // Alpha's official HTTP Remote wire contract. Desktop hides the Remote settings
      // component; the already authenticated same-origin bridge is independent of it.
      // No synthesized identity, generic RPC proxy or retry of a decision. The
      // official loginUrl response is handled only by tryOfficialBrowserLogin.
      const pairingRpc = async (method, args, signal) => {
        if(window.location?.protocol!=='dsh-app:'||window.location?.host!=='app')throw Error('请在本机 DSH 原生设置中批准浏览器登录')
        if(!['loginUrl','pairingRequests','decidePairing'].includes(method))throw Error('未知配对操作')
        signal.throwIfAborted()
        const endpoint='remoteConnection/'+method
        const rpcId=crypto.randomUUID()
        const res=await fetch('/api/'+endpoint,{method:'POST',credentials:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer',headers:{'content-type':'application/json'},body:JSON.stringify({type:'client-request',rpcId,method:endpoint,payload:{args}}),signal})
        signal.throwIfAborted()
        if(!res.ok)throw Error(({401:'DSH 原生会话未认证',403:'宿主拒绝当前主人权限或请求来源',404:'当前宿主未提供浏览器配对接口（旧版无需配对时请直接打开）',503:'宿主认证服务暂不可用'})[res.status]||'宿主配对接口 HTTP '+res.status)
        if(!/application\/json/i.test(res.headers.get('content-type')||''))throw Error('宿主未返回配对 RPC 响应')
        const reply=await res.json()
        signal.throwIfAborted()
        if(reply?.type!=='server-response'||reply.rpcId!==rpcId||typeof reply.result?.ok!=='boolean')throw Error('宿主配对响应格式不匹配')
        if(reply.result.ok!==true){
          const reason=reply.result.error?.code
          throw Error(reason==='remote-connection/owner-required'||reason==='remote-access/denied'?'宿主拒绝主人权限':typeof reason==='string'&&/^[a-z0-9/-]{1,80}$/.test(reason)?'宿主配对接口拒绝（'+reason+'）':'宿主配对接口拒绝')
        }
        return reply.result.value
      }
      // Request list and decision stay on the official authenticated Remote.
      // The human compares the code; never approve automatically, or pass a token.
      const approveBrowser = async () => {
        if(pairPending.current)return
        const code=pairCode.trim().replace(/\s+/g,'').toUpperCase()
        if(!/^[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{8}$/.test(code)){
          setPairResult('');setManageError('请输入浏览器「配对此设备」显示的八位配对码（可含空格）。');return
        }
        pairPending.current=true;setPairBusy(true);setManageError('');setPairResult('');setManageNotice('')
        const controller=new AbortController();pairAbort.current=controller
        const timer=setTimeout(()=>controller.abort(),10000)
        try{
          // Resolve the current authority even after leaving/reopening settings.
          // Only an authenticated /open response supplies this origin.
          const result=await jpost('/open',{what:'manage',external:true})
          const external=new URL(result.url)
          if(result.ok!==true||result.openIn!=='external-browser'||result.path!=='/api/bili-duty/manage'||!['http:','https:'].includes(external.protocol)||!['127.0.0.1','localhost','[::1]'].includes(external.hostname)||external.username||external.password||external.pathname!=='/api/bili-duty/browser'||external.search||external.hash)throw Error('未取得可信本机浏览器入口')
          controller.signal.throwIfAborted()
          const listed=await pairingRpc('pairingRequests',{},controller.signal)
          if(!Array.isArray(listed?.requests))throw Error('无法读取宿主配对申请')
          const matches=listed.requests.filter(row=>typeof row?.id==='string'&&row.id.length>0&&row.code===code&&row.authority===external.origin&&Number.isFinite(row.expiresInMs)&&row.expiresInMs>0)
          if(matches.length!==1)throw Error('未找到唯一有效的本机配对码；请在浏览器重新申请后核对八位码')
          controller.signal.throwIfAborted()
          const approved=await pairingRpc('decidePairing',{id:matches[0].id,decision:'allow'},controller.signal)
          if(approved!=='approved')throw Error('宿主尚未确认配对，请核对浏览器状态')
          if(!controller.signal.aborted){setPairCode('');setPairResult('DSH 已批准。请回到浏览器等待登录完成，再点击本设置页的「打开管理中心」（使用同一浏览器）。若已打开管理中心引导页，也可点击「重新检查登录状态」。')}
        }catch(e){if(!controller.signal.aborted)setManageError('浏览器配对未确认：'+String(e?.message||e).slice(0,160));else setManageError('配对结果尚未确认，请先核对浏览器状态。')}
        finally{clearTimeout(timer);pairAbort.current=null;pairPending.current=false;setPairBusy(false)}
      }
      const browserRecovery=({statusPending=false}={})=>window.location?.protocol==='dsh-app:'&&window.location?.host==='app'?h('div',{'data-bd-browser-auth':'','aria-label':'管理中心浏览器授权'},
        statusPending?h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'','data-primary':'',disabled:manageOpening,onClick:()=>onOpenManage()},manageOpening?'正在打开…':'在独立浏览器中打开管理中心 ↗')):null,
        manageNotice?h('div',{'data-bd-note':'',role:'status'},manageNotice):null,
        pairResult?h('div',{'data-bd-msg':'','data-good':'',role:'status'},pairResult):null,
        manageError?h('div',{'data-bd-msg':'','data-warn':'',role:'alert'},manageError):null,
        h('button',{'data-bd-btn':'',type:'button','aria-expanded':browserAuthExpanded,onClick:()=>setBrowserAuthExpanded(v=>!v)},(browserAuthExpanded?'▾ ':'▸ ')+'浏览器授权与故障恢复'),
        h('div',{'data-bd-browser-recovery':'',hidden:!browserAuthExpanded},
        h('div',{'data-bd-note':''},'① 仅在管理中心自动授权失败时打开 DSH 官方登录页，选择「配对此设备」。已经登录的浏览器无需重复授权。'),
        h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'',type:'button',onClick:onOpenBrowserLogin},'打开 DSH 官方登录页 ↗')),
        h('div',{'data-bd-note':''},'② 看到八位配对码后，回到这里输入并批准（不用找 DSH 的远程连接设置，也不用另一台设备）。'),
        h('div',{'data-bd-row':''},h('input',{'data-bd-input':'','aria-label':'八位浏览器配对码',autoComplete:'off',spellCheck:false,value:pairCode,maxLength:16,placeholder:'如 ABCD EFGH',onChange:e=>{setPairCode(e.target.value);setPairResult('');setManageError('')}}),h('button',{'data-bd-btn':'','data-primary':'',disabled:pairBusy||!pairCode.trim(),onClick:approveBrowser},pairBusy?'正在核对…':'核对并批准浏览器登录')),
        h('div',{'data-bd-note':''},'③ 登录成功后，点击「打开管理中心」。仅批准自己的请求；授权后，浏览器也能访问完整的 DSH 功能，无需重新登录 B站。'),
        h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'',onClick:()=>onOpenManage(manageBrowser?.tab||(st?.onboarding&&!(st.onboarding.welcomeCompleted??st.onboarding.completed)?'firststart':''),manageBrowser?.anchor||'',true)},'在 DSH 内打开管理中心'),h('span',{'data-bd-note':''},'浏览器暂时无法登录时使用；页面顶部可返回 DSH 主界面。')))):null

      const patch = async (p, what) => {
        setBusy(JSON.stringify(p))
        try {
          const r = await jpost('/config', p)
          if (!r || r.ok !== true) throw new Error((r && r.error) || '设置接口没有确认保存成功')
          // 收藏夹字段曾被服务端允许列表漏掉：必须核对服务端实际保存的 ID，杜绝假成功。
          if (Object.prototype.hasOwnProperty.call(p, 'favFolderId')) {
            const savedFid = Math.max(0, Math.floor(Number(r.config?.favFolderId) || 0))
            const wantedFid = Math.max(0, Math.floor(Number(p.favFolderId) || 0))
            if (savedFid !== wantedFid) {
              setFavId(String(savedFid))
              throw new Error('收藏夹没有保存成功：服务端返回 ' + savedFid + '，期望 ' + wantedFid + '。请确认插件文件已更新并重启 DSH')
            }
          }
          if (r.config) setSt((old) => ({ ...old, config: r.config }))
          // ⭐ DSH 原生设置页里显式设过的键由宿主说了算 ⇒ 我们这份也得写进去；写失败要说出来，别假装"已保存"
          if (r?.host?.ok === false && r.host?.skipped !== true) say(`${what || '设置'}已保存并通过插件配置回读；DSH 原生设置镜像未同步（${r.host.error}）`, 'good')
          else say(what ? `${what}：已保存并生效` : '已保存并生效', 'good')
        } catch (e) { say(String(e?.message ?? e), 'warn') }
        finally { setBusy('') }
      }

      // 「它刷过的视频」：点开才读，读一次就留着（不会每 5 秒重拉）
    const WATCH_PAGE = 30
    const onLoadWatched = async (st, tr, off) => {
      setBusy('watched')
      try {
        const q = `/watched?limit=${WATCH_PAGE}&offset=${off}` + (st ? '&state=' + st : '') + (tr ? '&tier=' + encodeURIComponent(tr) : '')
        const r = await jget(q)
        setWatchedRows(r && r.ok ? (r.rows || []) : [])
        setWatchedTotal(r && r.ok ? (Number(r.total) || 0) : 0)
        setWatchedState(st)
        setWatchedTier(tr)
        setWatchedOffset(off)
        if (!r || r.ok === false) say('读不到记录：' + ((r && r.error) || '未知原因'), 'warn')
      } catch (e) { say('读不到记录：' + String(e?.message ?? e), 'warn') } finally { setBusy('') }
    }
    const onWatchPick = (kind, v) => {
      const cur = kind === 'state' ? watchedState : watchedTier
      const next = cur === v ? '' : v
      return onLoadWatched(kind === 'state' ? next : watchedState, kind === 'tier' ? next : watchedTier, 0)
    }
    const onWatchPage = (d) => onLoadWatched(watchedState, watchedTier, Math.max(0, watchedOffset + d))


      // ⭐ 复核评论：接口回"发送成功"≠ 公开可见（新号/风控会进审核，那时候连 @ 都不会推）
      //    所以让宿主真去拉一次评论列表 / 楼中楼，确认那条到底在不在。
      const onVerify = async () => {
        setBusy('verify')
        try {
          const r = await jpost('/verify', {})
          if (!r || !r.ok) { say('复核没跑成：' + ((r && r.error) || '未知原因'), 'warn'); return }
          const n = (r.checked || []).length
          const vis = (r.checked || []).filter((c) => c.visible === true).length
          if (!n) say(r.text || '没有需要复核的记录', 'good')
          else say(`复核完 ${n} 条：公开可见 ${vis} 条，其余「没查到」（可能还在审核 —— 看不到不等于没发出去）。结果也追加到今天的报告末尾了。`, vis ? 'good' : 'warn')
        } catch (e) { say(String(e?.message ?? e), 'warn') } finally { setBusy('') }
      }

      // ⭐ 把"要日志"变成"点一下"（2026-10-21）
      const onDiagnose = async () => {
        setBusy('diag')
        try {
          const r = await jget('/diagnose')
          const text = String(r?.text || '（没拿到诊断信息）')
          setDiag(text)
          copyText(text).catch(() => {})
          say('诊断信息已生成并复制到剪贴板', 'good')
        } catch (e) { say('生成诊断信息失败：' + String(e?.message ?? e), 'warn') } finally { setBusy('') }
      }
      const onSelfCheck = async () => {
        setBusy('selfcheck')
        try {
          const r = await jget('/selfcheck')
          setChecks(Array.isArray(r?.items) ? r.items : [])
        } catch (e) { say('自检失败：' + String(e?.message ?? e), 'warn') } finally { setBusy('') }
      }

      const copyText = async (text) => {
        const v = String(text || '')
        try {
          await navigator.clipboard.writeText(v)
          say('已复制：' + v, 'good')
        } catch {
          say('复制失败 —— 路径是：' + v)       // 兜底：至少把路径显示出来，手动选中也能复制
        }
      }

      const onOpenFolder = async (what) => {
        try {
          const r = await jpost('/open', { what })
          if (r && r.ok) say('已请系统打开：' + (r.opened || '') + '（要是没看到窗口，用旁边的「复制报告路径」——那个一定成）', 'good')
          else say('打不开（' + ((r && r.error) || '未知原因') + '）—— 你可以手动打开这个路径：' + ((r && r.dir) || ''))
        } catch (e) { say(String(e?.message ?? e), 'warn') }
      }

      const onUpgrade = async () => {
        if(upgradeLocked||upgradePending.current)return
        upgradePending.current=true;upgradeEpoch.current++
        setBusy('upgrade');setUpgradeConnection('')
        setUpgradeState({phase:'preparing',target:newVer,current:st?.version,completed:0})
        try {
          const r = await jpost('/upgrade', {source:newVerSource==='npm'?'npm':'github',expectedLatest:newVer},AbortSignal.timeout(15000))
          if(r?.ok!==true){setUpgradeState({phase:'failed',target:newVer,error:r?.error||'后端未确认',completed:0});return}
          setUpgradeState(r)
        } catch (e) {setUpgradeState(old=>({...old,phase:'failed',error:'升级请求未获确认：'+String(e?.message||e)}));setUpgradeConnection('正在核对后端状态，请勿重复安装。')}
        finally {upgradePending.current=false;setBusy('')}
      }
      const upgradePanel=()=>{
        const u=upgradeState||{},phase=u.phase
        if((!phase||phase==='idle'||phase==='applied')&&!upgradeConnection)return null
        const heading=({preparing:'准备更新',installing:'正在安装新版本',verifying:'正在核验安装版本','restart-required':'安装已核验 · 等待重启',failed:'更新未完成',idle:'版本更新'})[phase]||'版本更新'
        const reason=({ 'version-mismatch':'安装命令结束，但目标 Profile 的版本未达到目标；不会提示更新成功。','cli-exit':'DSH 安装命令失败，请检查宿主网络或插件管理。','cli-unavailable':'无法安全启动 DSH CLI，请在宿主插件管理中更新。','restart-not-applied':'目标版本已安装，但本次仍加载旧版本；请完全退出 DSH（包括托盘）再启动。','interrupted':'上次升级未结算，请核对宿主插件管理后重试。','upgrade-error':'升级过程发生错误。','receipt-write-failed':'升级状态无法保存，请核对实际安装版本。'})[u.reason]
        return h('div',{'data-bd-upgrade':'',role:'status','aria-live':'polite',style:{marginTop:'10px',padding:'12px',border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.35))',borderRadius:'10px',display:'grid',gap:'8px'}},
          h('strong',null,heading),
          h('div',{'data-bd-note':''},'当前运行：v'+(u.current||st?.version||'?')+' · 目标：v'+(u.target||newVer||'?')+(u.profile?' · Profile: '+u.profile:'')),
          h('progress',{'aria-label':'版本更新阶段',max:3,value:u.completed||0,style:{width:'100%',height:'12px',accentColor:'var(--dsw-alias-text-accent,#369b79)'}}),
          h('div',{'data-bd-note':''},'准备 → 安装 → 核验（'+(u.completed||0)+'/3 阶段；不是下载百分比）'),
          h('div',{'data-bd-note':''},phase==='restart-required'?'已安装 v'+u.installed+'。请完全退出 DSH（包括托盘）后重新启动；重启后再次核验。':upgradeActive?'请保持 DSH 运行，安装耗时取决于网络。':u.error||reason||''),
          phase==='failed'?h('div',{'data-bd-note':''},'磁盘安装版本：'+(u.installed?'v'+u.installed:'未核验')+(u.exitCode!==null&&u.exitCode!==undefined?' · 退出码：'+u.exitCode:'')):null,
          upgradeConnection?h('div',{'data-bd-msg':'','data-warn':''},upgradeConnection):null,
          phase==='failed'&&!upgradeConnection?h('div',{'data-bd-row':''},h('button',{type:'button','data-bd-btn':'',disabled:busy==='update'||upgradeLocked,onClick:onCheckUpdate},'重新检查版本')):null)
      }

      // A permanent, diagnosable npm version status. Opening settings performs
      // one query only; no background polling or automatic installation.
      const readNpmVersion = async ({fresh=false}={}) => {
        const r = await jget('/update?source=npm'+(fresh?'&refresh=1':''))
        const status=r?.ok===true&&r.source==='npm'?(r.hasNew===true?'available':'current'):'error'
        setNpmUpdateState({status,latest:String(r?.latest||''),current:String(r?.current||''),
          error:status==='error'?String(r?.error||'npm 版本查询失败'):''})
        setNewVerSource('npm');setNewVer(status==='available'?String(r.latest):'')
        return r
      }
      React.useEffect(() => {
        let alive=true
        jget('/update?source=npm').then(r=>{
          if(!alive)return
          const status=r?.ok===true&&r.source==='npm'?(r.hasNew===true?'available':'current'):'error'
          setNpmUpdateState({status,latest:String(r?.latest||''),current:String(r?.current||''),
            error:status==='error'?String(r?.error||'npm 版本查询失败'):''})
          setNewVerSource('npm');setNewVer(status==='available'?String(r.latest):'')
        }).catch(e=>alive&&setNpmUpdateState({status:'error',latest:'',current:'',error:String(e?.message||e)}))
        return ()=>{alive=false}
      }, [])

      const onCheckUpdate = async () => {
        setBusy('update')
        setNpmUpdateState(old=>({...old,status:'checking'}))
        try {
          const r=await readNpmVersion({fresh:true})
          if(r?.ok===true){
            say(r.hasNew===true?'npm 发现新版本 v'+r.latest+'（当前 v'+r.current+'），可点红点更新':
              'npm 当前没有比 v'+r.current+' 更高的正式版本',r.hasNew===true?'warn':'good')
          }else say('npm 查询失败：'+String(r?.error||'网络或 npm 服务不可用'),'warn')
        }catch(e){setNpmUpdateState(old=>({...old,status:'error',error:String(e?.message||e)}));say(String(e?.message||e),'warn')}
        finally{setBusy('')}
      }

      const onCheck = async () => {
        setBusy('check')
        say('')
        try {
          const r = await jpost('/check', {})
          if (r && r.ok) say('能用！' + (r.steps || []).join('、'))
          else say('还不能用：' + (r && r.error ? r.error : '没拿到结果'))
        } catch (e) { say(String(e?.message ?? e), 'warn') } finally { setBusy('') }
      }

      const onRun = async () => {
        setBusy('run')
        try {
          const r = await jpost('/run', {})
          say(r?.started ? '已经在后台跑一轮了，报告会写在 out/ 里' : '没起来，看 duty.log', r?.started ? 'good' : 'warn')
        } catch (e) { say(String(e?.message ?? e), 'warn') }
        finally { setBusy('') }
      }

      const onLoginStart = async () => {
        setBusy('login')
        setLoginTone('')
        setLoginState('正在出码…')
        try {
          const r = await jpost('/login/start', {})
          if (!r?.ok) { setLoginTone('warn'); setLoginState(r?.error || '出码失败'); return }
          setLogin({ key: r.key, qr: r.qr })
          if (!r.qr) { setLoginTone('warn'); setLoginState('没画出二维码 —— 先点上面的「重装依赖」（venv 里要有 qrcode）') }
          else setLoginState('用手机 B站 扫这张码')
          if (loginTimer.current) { clearInterval(loginTimer.current); loginTimer.current = null }   // 重复点：先把上一轮停掉
          let n = 0, polling=false
          const stop = () => { clearInterval(timer); if (loginTimer.current === timer) loginTimer.current = null }
          const timer = setInterval(async () => {
            if (!alive.current) { stop(); return }        // 已经切走设置页了：别再问、别再 setState
            if(polling)return
            polling=true;n += 1
            try {
              const p = await jpost('/login/poll', { key: r.key })
              if(!alive.current||loginTimer.current!==timer)return
              if (p?.state === 'staged') {
                stop(); setLogin(null)
                setLoginTone('warn'); setLoginState('扫码成功但尚未启用：请确认待绑定 UID 并在线核验。换号后需重启 DSH。')
                try{const account=await jget('/account/status');if(alive.current)setSt(old=>({...old,account}))}catch{}
              } else if (p?.state === 'scanned') { setLoginTone(''); setLoginState('扫到了，请在手机上确认') }
              else if (p?.state === 'expired') { stop(); setLogin(null); setLoginTone('warn'); setLoginState('二维码过期了，再点一次「扫码登录」') }
              // ⚠️ 扫码成功但响应里没有 SESSDATA 时服务端回 state='unknown'：原来没这个分支
              //    ⇒ 界面一直显示「等扫码…」，用户白等 3 分钟才超时。（2026-10-16 审查修）
              else if (p?.state === 'unknown') {
                stop(); setLogin(null); setLoginTone('warn')
                setLoginState('没登上：' + (p?.message || '响应里没有 SESSDATA —— 再点一次「扫码登录」'))
              }
              else { setLoginTone(''); setLoginState('等扫码…') }
            } catch { /* 抖动就下次再问 */ }
            finally{polling=false}
            if (loginTimer.current===timer&&n > 90) { stop(); setLogin(null); setLoginTone('warn'); setLoginState('超时了，再点一次「扫码登录」') }
          }, 2000)
          loginTimer.current = timer
        } catch (e) { setLoginTone('warn'); setLoginState(String(e?.message ?? e)) }
        finally { setBusy('') }
      }

      // Authenticated native settings recovery, independent of the external
      // management browser. Reuse the exact existing explicit account gates.
      const recoverAccount = async (action) => {
        setBusy('account-recovery');setLoginTone('');setLoginState('正在核验账号状态…')
        try {
          const a=await jget('/account/status')
          if(a?.ok!==true)throw Error('无法读取账号状态')
          let result
          if(action==='confirm'){
            if(!a.pendingUid)throw Error('没有待确认的扫码账号')
            if(!window.confirm('在线核验并绑定 UID '+a.pendingUid+'？'+(a.activeUid===a.pendingUid&&!a.restartRequired?'同账号续登无需重启；已有授权复核要求仍保留。':'账号运行目录需重新初始化时请重启 DSH；旧账号任务不会自动转移。'))){setLoginState('已取消确认');return}
            result=await jpost('/account/confirm',{uid:a.pendingUid})
            if(result?.ok!==true||result.verifiedUid!==a.pendingUid)throw Error('未获得账号绑定确认')
          }else if(action==='cancel'){
            if(!a.pendingUid||!window.confirm('取消待确认的扫码凭证？原账号不变。')){setLoginState('未取消扫码');return}
            result=await jpost('/account/cancel',{})
            if(result?.ok!==true)throw Error('未获得取消确认')
          }else if(action==='resume'){
            if(!a.activeUid||a.credentialUid!==a.activeUid)throw Error('没有匹配的登录凭据，请先扫码登录')
            if(a.restartRequired||!a.reviewRequired)throw Error('请按实际账号状态继续')
            if(!window.confirm('仅在已复核 UID '+a.activeUid+' 的私信、评论、发布授权后才恢复；无法复核请取消并保持冻结。旧账号任务不会转移。本操作不修改授权。确认恢复？')){setLoginState('保持冻结');return}
            result=await jpost('/account/resume',{uid:a.activeUid})
            if(result?.ok!==true||result.blocked!==false)throw Error('账号仍处于安全冻结状态')
          }else if(action==='verify'){
            if(a.blocked)throw Error('请先完成账号确认、重启和权限复核')
            result=await jpost('/onboarding/bili/verify',{})
            if(result?.biliVerified!==true)throw Error('首次设置尚未确认 B站验证成功')
          }
          const fresh=await jget('/account/status')
          if(action==='refresh'&&fresh.restoreReview&&fresh.pendingUid){try{const proof=await jpost('/account/pending-identity',{uid:fresh.pendingUid});if(proof?.ok&&proof.uid===fresh.pendingUid)setPendingIdentity(proof)}catch{setPendingIdentity(null)}}
          setSt(old=>({...old,account:fresh,...(action==='verify'?{onboarding:result}:{})}))
          setLoginTone(fresh.blocked?'warn':'good')
          setLoginState(fresh.restartRequired?'已绑定，请完全退出并重启 DSH 后复核授权。':fresh.blocked?'账号仍处于冻结状态，请按下方提示继续。':'账号绑定已就绪；首次设置的 B站验证及其他必需项目请按状态完成。')
        }catch(e){setLoginTone('warn');setLoginState(String(e?.message||e))}
        finally{setBusy('')}
      }
      const nativeAccountRecovery = () => {
        const a=st?.account
        if(!a||(!a.blocked&&st?.onboarding?.biliVerified===true))return null
        const canResume=Boolean(a.activeUid&&a.credentialUid===a.activeUid&&a.reviewRequired&&!a.restartRequired&&!a.pendingUid)
        const labels={unbound:'尚未绑定','credential-missing':'缺少凭证','uid-mismatch':'身份不匹配','login-staged':'登录待确认','restart-required':'必须重启 DSH','review-required':'等待权限复核','restore-review-required':'恢复后等待权限复核',ready:'账号已就绪'}
        return h('div',{'data-bd-sec':'',style:{border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.24))',borderRadius:'12px',padding:'12px'}},
          h('div',{'data-bd-label':''},'B站账号安全恢复 · 管理中心打不开时可在此操作'),
          h('div',{'data-bd-note':''},(a.restoreReview&&a.pendingUid?'恢复待确认账号 UID '+a.pendingUid+' · 昵称：'+(pendingIdentity?.uid===a.pendingUid&&pendingIdentity.username||'未在线核验')+'。可继续使用此账号，或直接重新扫码。 ':a.restoreReview&&canResume?'无需再次扫码或重启；在线核验并复核授权。 ':'')+'状态：'+(labels[a.reason]||a.reason)+' · 当前 UID：'+(a.activeUid||'未绑定')+' · 待确认 UID：'+(a.pendingUid||'无')),
          h('div',{'data-bd-row':''},
            a.pendingUid?h('button',{'data-bd-btn':'',disabled:!!busy||!!login,onClick:()=>recoverAccount('confirm')},(a.restoreReview?'继续使用此账号 · UID ':'核验并确认 UID ')+a.pendingUid):null,
            a.pendingUid?h('button',{'data-bd-btn':'',disabled:!!busy||!!login,onClick:()=>recoverAccount('cancel')},'取消待确认扫码'):null,
            canResume?h('button',{'data-bd-btn':'',disabled:!!busy,onClick:()=>recoverAccount('resume')},'已复核权限，恢复账号'):null,
            a.blocked&&(!a.pendingUid||a.restoreReview)&&!a.restartRequired&&(!canResume||a.restoreReview)&&st.venvReady?h('button',{'data-bd-btn':'',disabled:!!busy||!!login,onClick:onLoginStart},'重新扫码登录'):null,
            !a.blocked&&st?.onboarding?.biliVerified!==true?h('button',{'data-bd-btn':'',disabled:!!busy,onClick:()=>recoverAccount('verify')},'验证 B站登录'):null,
            h('button',{'data-bd-btn':'',disabled:!!busy,onClick:()=>recoverAccount('refresh')},'刷新账号状态')),
          login?.qr?h('img',{src:login.qr,alt:'B站登录二维码',style:{width:'180px',maxWidth:'100%'}}):null,
          loginState?h('div',{'data-bd-note':'',role:'status',style:{color:loginTone==='warn'?'#c74351':undefined}},loginState):null,
          a.restartRequired?h('div',{'data-bd-note':''},'请完全退出并重新启动 DSH，再返回本页。重启不会自动解除授权冻结。'):null,
          a.blocked&&!st.venvReady?h('div',{'data-bd-note':''},'扫码需要主依赖就绪；已暂存的账号仍可尝试在线核验。'):null)
      }

      const onFavToday = async () => {
        setBusy('fav')
        try {
          const r = await jpost('/fav-today', {})
          if (!r || r.ok === false || (r.failures && r.failures.length)) {
            const summary = (r && r.error) || (r && r.failures && r.failures[0]) || '未知原因'
            say('收藏未全部成功：' + summary, 'warn')
          } else {
            say(`收藏 API 已接受：${r.added}/${r.total} 条（可到 B站收藏夹核对）`, 'good')
          }
        } catch (e) { say(String(e?.message ?? e), 'warn') } finally { setBusy('') }
      }

      const onSaveText = async () => {
        const list = String(kws || '').split('\n').map((s) => s.trim()).filter(Boolean)
        await patch({ keywords: list, clear: list.length ? [] : ['keywords'] }, '主人额外关注词')
      }

      if (st?.instanceBlocked === true) {
        return h('div',{'data-bd-page':'','data-bd-sec':'',ref:announcementPageRef,role:'status','aria-live':'polite'},
          h('div',{'data-bd-msg':'',style:{padding:'16px',borderRadius:'12px',color:'var(--dsw-alias-label-primary,inherit)',fontSize:'14px',lineHeight:1.65,wordBreak:'normal',overflowWrap:'anywhere'}},
            h('strong',null,'大肥鱼 · 共享资料保护'),
            h('div',{style:{marginTop:'10px'}},st.error),
            h('div',{style:{marginTop:'8px'}},'完全退出正在运行的 DSH（包括托盘），再重启此端。不要删除锁文件、清空资料或重新创建角色。')),h(DeveloperAnnouncements,{pageRef:announcementPageRef}))
      }
      if (maintenance && !cfg) {
        const pending=maintenance.status==='waiting'||maintenance.status==='running'
        const restoring=maintenance.kind==='restore',label=restoring?(maintenance.scope==='memory'?'人生记忆回退':'灾难恢复'):({python:'Python 包管理缓存',model:'模型与视觉缓存',memory:'Life 记忆'})[maintenance.domain]||'数据'
        const cancel=async()=>{
          if(!pending||maintenance.cancelRequested||(restoring&&!maintenance.canCancel))return
          if(!window.confirm(restoring?'停止恢复？离线助手将在最终切换前安全结算，保留原资料。':'取消这次迁移？系统只会请求安全停止，不删除旧数据或强制切换目录。'))return
          setBusy('migration-cancel')
          try {
            await jpost('/migration/cancel',{jobId:maintenance.id,confirm:true})
            setMaintenance(old=>({...old,cancelRequested:true}))
            setMsg('取消请求已提交，等待离线助手安全结算')
          }catch(e){setMsg('取消请求失败：'+String(e?.message||e))}
          finally{setBusy('')}
        }
        return h('div',{'data-bd-page':'','data-bd-sec':'',ref:announcementPageRef,role:'status','aria-live':'polite'},
          h('div',{'data-bd-msg':'',style:{padding:'16px',borderRadius:'12px'}},
            pending?h('span',{'data-bd-migration-spin':'','aria-hidden':'true'}):null,
            h('strong',null,label+' · '+(restoring?(pending?(maintenance.status==='waiting'?'等待原进程退出':'正在恢复肥鱼资料'):maintenance.status==='completed'?'恢复完成':maintenance.status==='cancelled'?'预约已取消':'恢复已停止'):(pending?'正在安全迁移':maintenance.status==='completed'?'迁移完成':maintenance.status==='cancelled'?'已安全取消':'迁移已停止'))),
            h('div',{'data-bd-note':'',style:{marginTop:'12px'}},pending?
              maintenance.cancelRequested?'已请求取消，正在等待安全检查点结算。':
              (restoring?'DSH 处于恢复维护模式：总开关锁定关闭，业务模块暂停。'+(maintenance.recoveryUncertain?'恢复事务结算无法核验；请保留原件及冻结记录。':maintenance.reason||(maintenance.stages||[]).find(x=>x.state==='active')?.label||'')+' · ':'DSH 处于迁移维护模式：业务模块暂停，进度每约 2.5 秒自动刷新。')+(maintenance.status==='waiting'?'当前仍在等待旧进程退出。':restoring?'根据离线助手的真实状态自动刷新。':'正在复制或验证数据。'):
              restoring&&maintenance.recoveryUncertain?'恢复事务未能核验；保留原件及冻结记录，请勿强行启动。':(maintenance.reason||'当前维护已结算。')+(restoring?' 请重新启动 DSH，核验后可手动打开总开关。':' 请重新启动 DSH，恢复完整插件。')),
            restoring&&Array.isArray(maintenance.stages)?h('div',{'aria-label':'实际恢复阶段',style:{marginTop:'16px',display:'grid',gap:'8px'}},...maintenance.stages.map(stage=>h('div',{key:stage.id,style:{display:'flex',alignItems:'center',gap:'12px',justifyContent:'space-between',padding:'6px 0',fontWeight:stage.state==='active'?600:400}},h('span',null,stage.label),h('span',{'data-bd-note':''},({done:'完成',active:'执行中',pending:'等待',failed:'未通过',cancelled:'已取消',skipped:'未执行',unknown:'未核验'})[stage.state]||'未核验')))):null,
            h('div',{'data-bd-row':'',style:{marginTop:'12px'}},
              pending?h('button',{type:'button','data-bd-btn':'',disabled:!!maintenance.cancelRequested||busy==='migration-cancel'||(restoring&&!maintenance.canCancel),onClick:cancel},
                maintenance.cancelRequested?'等待安全取消…':restoring?(maintenance.status==='waiting'?'后悔 · 取消预约':'后悔 · 停止恢复'):'取消迁移'):null,
              h('button',{type:'button','data-bd-btn':'',onClick:()=>onOpenManage('','',true)},restoring?'查看维护状态 ↗':'查看迁移等待页 ↗'),restoring&&maintenance.offlineStatusPath?h('button',{type:'button','data-bd-btn':'',onClick:async()=>{try{const r=await jpost('/migration/open-status',{});if(!r?.ok)throw Error('无法打开');setMsg('已请求打开独立恢复助手。恢复完成前请完全退出 DSH。')}catch{setMsg('请用资源管理器打开下方离线进度文件。')}}},'打开独立恢复助手 ↗'):null),
            h('div',{'data-bd-note':'',style:{marginTop:'10px'}},restoring?('原目录整体保留供回退。最终切换前可请求安全停止；进入原子切换后不可强制中断。'+(pending&&maintenance.offlineStatusPath?' ⚠ 恢复完成前不要启动 DSH；如果误启动请立即完全退出。离线助手路径：'+maintenance.offlineStatusPath:'')):'原数据保留，绝不拿未完成的副本接管缓存；取消不能中断已进入最终提交的步骤。')),h(DeveloperAnnouncements,{pageRef:announcementPageRef}))
      }
      if (!cfg) {
        if(fails<3)return h('div',{'data-bd-page':'',role:'status','aria-live':'polite',style:{padding:'24px 12px',display:'flex',alignItems:'center',justifyContent:'center'}},
          h('span',{'data-bd-migration-spin':'','aria-hidden':'true'}),h('span',{'data-bd-note':''},'正在读取设置…'))
        return h('div', { 'data-bd-page': '',ref:announcementPageRef },
          h('div', { 'data-bd-note': '' }, '读不到插件配置（已经试了 ' + fails + ' 次）。插件配置接口可能尚未挂载或插件启动失败；升级后若未重启 DSH，请先重启。'),
          fails >= 6 ? h('div', { 'data-bd-note': '' },
            '请核对安装版本与实际加载版本，勿反复重装或清空数据；仍失败请导出插件日志和 DSH 宿主的插件激活错误。详情见 ' +
            '%USERPROFILE%\\.dsh\\bili-duty\\duty.log，另请检查 DSH 宿主插件加载错误日志。') : null, browserRecovery({statusPending:true}),h(DeveloperAnnouncements,{pageRef:announcementPageRef}))
      }

      // Native settings remain reachable even before onboarding. The server and
      // management console still enforce account/model readiness and permission gates.
      const needsSetup=!!st?.onboarding&&!(st.onboarding.welcomeCompleted??st.onboarding.completed)
      const setupTab=needsSetup?'firststart':''
      const setupAnchor=needsSetup&&!st.venvReady?'fs-deps-card':''
      const sw = (k) => Boolean(cfg[k])

      return h('div', { 'data-bd-page': '',ref:announcementPageRef },
        h('div',{ 'data-bd-sec':'',style:{padding:'12px',borderRadius:'12px',border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.24))'}},
          h('div',{'data-bd-header':''},
            h('div',{'data-bd-header-copy':''},
              h('div',{'data-bd-label':''},'🐳 大肥鱼 · DSH 生活系统'),
              h('div',{'data-bd-note':''},'她会自己去 B站、把重要经历带回主 Session、长期记住主人和朋友；精确档案、长期记忆、梗、好友关系与互动状态都保存在本地。')),
            h('div',{'data-bd-header-actions':''},
              h('button',{type:'button','data-bd-btn':'',onClick:newVer?onUpgrade:onCheckUpdate,
                disabled:busy==='update'||upgradeLocked,
                title:npmUpdateState.status==='error'?npmUpdateState.error:'仅通过 npm 官方仓库检测版本，手动更新前再次确认',
                style:{position:'relative',...(newVer?{color:'#c62828',borderColor:'#d32f2f',fontWeight:'bold'}:{})}},
                upgradeActive||busy==='upgrade'?'正在更新…':upgradeState?.phase==='restart-required'?'等待重启 DSH':newVer?'更新至 v'+newVer:npmUpdateState.status==='checking'?'正在检查版本…':
                  npmUpdateState.status==='error'?'更新检查失败 · 重试':'检查更新',
                newVer&&!upgradeLocked?h('span',{title:'npm 检测到更高版本',style:{display:'inline-block',position:'absolute',right:'-5px',top:'-5px',
                  width:'11px',height:'11px',borderRadius:'50%',background:'#e53935',boxShadow:'0 0 0 2px white'}}):null),
              h('button',{type:'button','data-bd-btn':'','data-primary':'',disabled:manageOpening,onClick:()=>onOpenManage(setupTab,setupAnchor)},manageOpening?'正在打开…':'打开管理中心 ↗'))),
          upgradePanel(),
          h(DeveloperAnnouncements,{pageRef:announcementPageRef}),
          browserRecovery(),
          needsSetup?h('div',{'data-bd-note':'','role':'status'},window.location?.protocol==='dsh-app:'?'首次使用：点击打开管理中心，按所需能力完成逐步配置。仅用本地记忆无需 B站登录；平台功能须完成账号与模型验证。登录遇到问题时，展开浏览器授权与故障恢复。':'首次使用：请在管理中心按所需能力完成配置。平台功能须完成 B站账号与 Headless 模型验证；本地记忆不要求 B站登录。'):null,
          window.location?.protocol!=='dsh-app:' && manageError ? h('div',{'data-bd-msg':'','data-warn':''},manageError) : null,
          h('div',{'data-bd-feature-panel':'release','aria-label':'2.8.4 Hotfix 与 2.8.3 版本亮点'},
            h('div',{'data-bd-feature-heading':''},'🔧 2.8.4 Hotfix · 版本更新修复'),
            h('div',{'data-bd-note':''},'修复 2.8.3 检查更新及一键更新无法正常完成、提示成功但仍运行旧版的问题。现在更新进度就在按钮下方，安装后核验版本，重启后确认生效。'),
            h('div',{'data-bd-note':''},'🆕 主 Session 自动管理长度：默认达到 100,000 Token 且会话空闲时请求 DSH 原生压缩，可在管理中心 → Session 接入调整或关闭；总开关关闭时暂停，不改写已保存的长期记忆。'),
            h('div',{'data-bd-note':''},'同一 DSH 家目录只允许一个新版实例运行，防止共享资料双开冲突；管理中心加载优化，完整保留 2.8.3 的亮点与能力。'),
            h('div',{'data-bd-feature-heading':'',style:{marginTop:'10px'}},'✨ 2.8.3 版本亮点 · 让经历成为记忆'),
            h('div',{'data-bd-note':''},'底层 Life Agent 重构，让自主意愿、真实行动、感知、记忆和表达逐步协同；保留独立能力与安全边界。'),
            h('div',{'data-bd-281-intro':''},
              h('span',null,'🐟 统一 Agent：自主选择、工具、证据与记忆协同'),
              h('span',null,'💬 多渠道自然表达与私密技术回执分离'),
              h('span',null,'🌱 自然语义优先：减少固定词表判断（逐步迁移）'),
              h('span',null,'🎬 分镜回放、按需补看与深层视觉记忆'),
              h('span',null,'🧠 神经回忆场、精确搜索与记忆健康面板'),
              h('span',null,'🐟 自主联想、反思与有边界的记忆强化'),
              h('span',null,'⚙️ 独立能力、模型分盘与鱼鱼配置导览'),
              h('span',null,'💬 主人私信优先检查；后台临时会话隔离'))),
          h('div',{'data-bd-feature-panel':'core','aria-label':'大肥鱼核心能力'},
            h('div',{'data-bd-feature-heading':''},'🐳 大肥鱼的核心能力'),
            h('div',{'data-bd-281-intro':''},
              h('span',null,'🌱 自主生活与连续探索'),
              h('span',null,'🧠 可衰减的人生记忆与遗忘'),
              h('span',null,'💬 关系成长与自然交流'),
              h('span',null,'🎞️ 有证据的视频理解与互动'),
              h('span',null,'📖 行动日记与经历回忆'),
              h('span',null,'🛡️ 主人授权与安全边界'))),
          h('div',{'data-bd-note':'',style:{marginTop:'6px',...(newVer?{color:'#c62828'}:{})}},
            upgradeActive||upgradeState?.phase==='restart-required'?null:npmUpdateState.status==='available'?'npm 发现新版本 v'+newVer+'；点击上方按钮更新并重启 DSH。':
              npmUpdateState.status==='checking'?'正在查询 npm 仓库版本（不会自动更新）…':
              npmUpdateState.status==='error'?'npm 查询失败：'+npmUpdateState.error+'。请检查网络后手动重试。':
              'npm 未发现更高正式版（本地 v'+(st.version||'?')+'；仓库 v'+(npmUpdateState.latest||'?')+'）。')),

        st.disasterOutcome&&st.disasterOutcome.verificationComplete!==true&&!st.disasterOutcome.acknowledged?h('div',{'data-bd-msg':'',role:'status'},
          h('strong',null,(st.disasterOutcome.scope==='memory'?'人生记忆回退':'灾难恢复')+' · '+({completed:'恢复完成',cancelled:'预约已取消',failed:'恢复未完成'})[st.disasterOutcome.status]),
          h('div',{'data-bd-note':''},st.disasterOutcome.status==='completed'?'恢复已结算，请在管理中心核验资料和运行条件后手动开启总开关。':st.disasterOutcome.status==='cancelled'?'预约已取消，运行条件满足后可手动开启总开关。':'请在管理中心查看失败原因，核验原资料及运行条件后再开启。'),
          h('button',{type:'button','data-bd-btn':'',onClick:()=>onOpenManage()},'查看恢复结果 ↗'),
          ['failed','cancelled'].includes(st.disasterOutcome.status)?h('button',{type:'button','data-bd-btn':'',disabled:!!busy,onClick:async()=>{try{const r=await jpost('/disaster-restore/acknowledge',{id:st.disasterOutcome.id});if(r?.ok)setSt(old=>old?.disasterOutcome?.id===st.disasterOutcome.id?({...old,disasterOutcome:{...old.disasterOutcome,acknowledged:true}}):old);else say(r?.error||'恢复提示尚不能关闭','warn')}catch(e){say(String(e?.message||e),'warn')}}},'已知悉 · 关闭提示'):null):null,

        /* ── 大肥鱼总开关：永久展示，不隐藏设置，不清除历史 ── */
        h('div', { 'data-bd-sec': '', style: {padding:'12px',border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.24))',borderRadius:'12px'} },
          h(ToggleRow, {
            label: '🐳 大肥鱼总开关',
            disabled: st?.disasterPending===true,
            note: st?.disasterPending===true?'恢复预约尚未结算，总开关锁定关闭；请在管理中心取消或等待恢复。':cfg.masterEnabled === false
              ? '已暂停：不再刷视频、发私信、发评论、同步动态或收藏。设置和历史保留。'
              : '运行中：下面各项功能仍分别受自己的开关控制；关闭总开关可一键暂停全部自动行为。',
            on: cfg.masterEnabled !== false,
            onChange: async (v) => {
              const previous = cfg.masterEnabled !== false
              setSt(old => old ? {...old, config:{...old.config,masterEnabled:v}} : old)
              try {await patch({masterEnabled:v}, '大肥鱼总开关')}
              catch {setSt(old => old ? {...old,config:{...old.config,masterEnabled:previous}} : old)}
            },
          })
        ),

        /* ── 今天 ── */
        h('div', { 'data-bd-row': '' },
          h('span', { 'data-bd-badge': '' }, '环境' + (st.venvReady ? '已就绪' : (st.installing ? '正在装' : '未装'))),
          h('span', { 'data-bd-badge': '' }, st.loggedIn ? 'B站已登录' : 'B站未登录'),
            h('span', { 'data-bd-badge': '' }, 'v' + (st.version || '?')),
          h('div', { 'data-bd-grow': '' })),
          runNote ? h('div', { 'data-bd-msg': '', 'data-good': runNote.tone === 'good' ? '' : undefined,
            'data-warn': runNote.tone === 'warn' ? '' : undefined }, runNote.t) : null,


        h('div',{'data-bd-sec':'','data-bd-group':'daily'},
          h('div',{'data-bd-h':''},'账号与运行环境'),
          h('div',{'data-bd-row':''},
            h('button',{'data-bd-btn':'',onClick:()=>onOpenManage('firststart','fs-deps-card')},'安装／修复主依赖 ↗'),
            h('button',{'data-bd-btn':'',onClick:()=>onOpenManage('firststart')},'管理中心登录设置 ↗'),
            h('button',{'data-bd-btn':'',disabled:busy==='check',onClick:onCheck},'检查账号'),
            h('button',{'data-bd-btn':'',disabled:busy==='selfcheck',onClick:onSelfCheck},'环境自检')),
          h('div',{'data-bd-note':''},'扫码登录统一由管理中心 → 首次设置管理。'),
          h('div',{'data-bd-note':''},'主依赖安装进度和日志请前往管理中心 → 首次设置查看。')),

        /* ── 发言与转写 ── */
        h('div', { 'data-bd-sec': '', 'data-bd-group': 'social', 'data-bd-away': tab === 'social' ? undefined : '' },
          h('div', { 'data-bd-h': '' }, '原创评论与互动'),
          h('div', { 'data-bd-note': '' }, '旧视频报告清单私信投递已退役；本地日报保留，Life 自主视频分享不受影响。'),
          h('div', { 'data-bd-sep': '' }),
          h('div', { 'data-bd-note': '' }, '公开评论 @ 名单及每位好友的画像（关系、兴趣、邀请偏好），现统一在管理中心 → 人设与好友中编辑。'),
          h('div', { 'data-bd-note': '' }, '公开评论 @ 策略：'+({ai_select:'AI 选择部分好友',ai:'AI 判断是否 @ 全部好友',off:'永不 @',always:'每次 @ 全部好友'}[cfg.mentionMode]||'AI 决定')+'；在管理中心「人设与好友」里调整。'),
          h('div', { 'data-bd-sep': '' }),
          h('div', { 'data-bd-h': '' }, '详细诊断已移至管理中心'),
          h('div', { 'data-bd-note': '' }, '今日 @ 诊断、表情包选取原因、运行日志、后台私信记录和最近评论集中在管理中心展示，避免设置页过长。'),
          h('div', { 'data-bd-row': '' },
            h('button', { 'data-bd-btn': '', onClick: () => onOpenManage() }, '打开管理中心 ↗')),

          h('div', { 'data-bd-sep': '' }),
          h(ToggleRow, {
            label: '自动发表评论（@ 可选）',
            note: '大肥鱼可根据视频内容决定是否 @；不需要每条 @',
            on: sw('autoComment'),
            onChange: (v) => patch({ autoComment: v }, '自动评论'),
          }),
          h('div', { 'data-bd-note': '' }, commentQuota?.ok
            ? `公开评论今日全局已占用 ${commentQuota.used} / ${commentQuota.limit} 次；次数请到管理中心 → 次数与额度编辑。`
            : '公开评论全局额度及每轮上限已移至管理中心 → 次数与额度。'),
          sw('autoComment') ? h(ToggleRow, {
            label: 'AI 决定是否将评论同步到动态',
            note: '默认关闭。开启后 AI 会逐条认真判断：有鲜明笑点、反差、实用发现或共鸣点且单独发动态也自然时，应积极考虑同步；不是每条必发，也不是默认不发。动态正文=评论原文+视频链接，不增加模型调用。',
            on: sw('commentSyncDynamic'),
            onChange: (v) => patch({ commentSyncDynamic: v }, '评论同步动态'),
          }) : null,
          sw('autoComment') && sw('commentSyncDynamic')
            ? h('div',{'data-bd-note':''},`动态今日已尝试 ${st?.dynamicSyncUsage?.used??0} 次；每日额度在管理中心调整。`):null,
          h('div', { 'data-bd-sep': '' }),
          h(ToggleRow, {label:'AI 自主给顶层评论附表情包（试验）',
            note:'默认关闭。仅使用你自己放入 comment-memes 文件夹的 PNG/JPG/GIF/WebP 图片（WebP 发送时转换为静态 PNG）。AI 在写评论时看情绪决定是否附图；真实上传和发送需要 B站接口许可。',
            on:sw('commentMemesEnabled'),onChange:v=>patch({commentMemesEnabled:v},'评论附表情包')}),
          h(ToggleRow, {label:'Debug：记录 AI 选择的表情包',
            note:'保存 BV号、表情包名、选择原因和发送状态到 comment-memes-debug/日期.jsonl；不保存评论正文或 Cookie。',
            on:sw('commentMemesDebug'),onChange:v=>patch({commentMemesDebug:v},'表情包 Debug')}),
          sw('commentMemesEnabled') ? h('div',{'data-bd-note':''},
            '表情包的每轮／每日次数、AI 选图提示词已移至管理中心；表情包素材继续保存在 comment-memes 文件夹。') : null,
          h('div', { 'data-bd-note': '' }, '「跑一轮」只负责挑视频和发布原创顶层评论；回复观众评论与热门评论互动的详细设置、状态和记录已移至管理中心。'),

          h('div', { 'data-bd-sep': '' }),
          h('div', { 'data-bd-h': '' }, '后台互动（详细配置在管理中心）'),
          h(ToggleRow, {
            label: '后台自动检查并回复私信',
            note: '这里只保留总开关；白名单、陌生人规则、申请额度、最近私信和错误状态请到管理中心管理。',
            on: Boolean(dmWatch),
            onChange: (v) => { setDmWatch(v); patch({ dmWatch: v }, '后台私信监听') },
          }),
          h(ToggleRow, {
            label: '后台回复别人对我的评论',
            note: '详细限额在管理中心「次数与额度」，状态和记录在「最近评论」。',
            on: Boolean(cfg?.commentWatchReplies),
            onChange: v => patch({commentWatchReplies:v}, '后台回复评论通知'),
          }),
          h('div', { 'data-bd-note': '' }, '热评不再后台轮询：只有 AI 决定回复当前视频的评论后，才按需读取该视频其他热评。'),
          h('div', { 'data-bd-row': '' }, h('button', { 'data-bd-btn': '', onClick: () => onOpenManage() }, '管理后台互动 ↗')),
          h('div', { 'data-bd-sep': '' }),
          h('div', { 'data-bd-note': '' }, '字幕、Whisper 转写、FFmpeg 与表情包辅助设置已移至管理中心 → AI 模型 → 视频感知依赖与辅助能力。'),
          h('div', {'data-bd-row':''}, h('button', {'data-bd-btn':'',onClick:()=>onOpenManage('models')}, '前往 AI 模型辅助能力 ↗'))),

        /* 复杂内容管理统一进入管理中心；原设置页只保留少量基础开关。 */
        h('div',{'data-bd-sec':'','data-bd-group':'taste','data-bd-away':tab==='taste'?undefined:''},
          h('div',{'data-bd-h':''},'🐳 大肥鱼 · 成长记忆'),
          h('div',{'data-bd-note':''},'添加反馈、审核行为与表达改进建议、撤销修改和预览提示词都集中在管理中心。兴趣趋势和长期经历请到「人生记忆」查看；核心人设仍由你控制。'),
          h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'','data-primary':'',onClick:()=>onOpenManage()},'管理成长记忆 ↗'))),

        h('div',{'data-bd-sec':'','data-bd-group':'taste','data-bd-away':tab==='taste'?undefined:''},
          h('div',{'data-bd-h':''},'🧠 梗知识库 · 长期记忆'),
          h(ToggleRow,{
            label:'记住视频里的梗和角色',
            note:'关闭只暂停新记录和检索，不删除历史。梗的查询、释义修改、审核通过／拒绝和删除都在管理中心。',
            on:cfg.memeMemoryEnabled!==false,
            onChange:v=>patch({memeMemoryEnabled:v},'梗知识库'),
          }),
          h('div',{'data-bd-note':''},'知识库最多保存条数在管理中心 → 次数与额度中设置。'),
          h('div',{'data-bd-note':''},'新学到的梗先待审核；管理中心可搜索、修改名称／别名／释义、批准或拒绝，并查看来源证据。'),
          h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'','data-primary':'',onClick:()=>onOpenManage()},'管理梗知识库 ↗'))),

        /* ── 关注什么 / 在哪儿刷 ── */
        h('div', { 'data-bd-sec': '', 'data-bd-group': 'taste', 'data-bd-away': tab === 'taste' ? undefined : '' },
          h('div', { 'data-bd-h': '' }, '👀 自主视频分镜感知（2.8.2）'),
          h(ToggleRow, {label:'启用视觉理解能力', note:'鱼鱼自己决定是否观看和理解深度；支持受控真实视频自适应分镜，取不到时标注低清预览回退。不会强制看完或额外点赞。',
            on:sw('visionEnabled'),onChange:v=>patch({visionEnabled:v},'预览识图总开关')}),
          h(ToggleRow, {label:'Debug：保存实际预览图', note:'默认关闭；低清预览调试图片写入 vision-debug/BV号/；真实公开视频分镜不会默认持久保留。',
            on:sw('visionDebug'),onChange:v=>patch({visionDebug:v},'预览图调试保存')}),
          h('div',{'data-bd-note':''},'视觉识图提示词已移至管理中心 → 人设与好友。'),
          (cfg.visionEnabled||cfg.visionDebug) ? h('div',{'data-bd-sub':''},
            h('div',{'data-bd-label':''},'识图方式'),
            h('div',{'data-bd-row':''},
              h('select',{'data-bd-input':'',value:['independent_dsh','independent_local','independent_native'].includes(cfg.visionMode)?cfg.visionMode:'independent_dsh',style:{width:'100%',maxWidth:'570px'},
                onChange:e=>patch({visionMode:e.target.value},'视觉处理模式')},
                h('option',{value:'independent_dsh'},'DSH 识图模型（使用 AI 模型页中指定的 Provider）'),
                h('option',{value:'independent_local',disabled:cfg.visionMode!=='independent_local'},'本地 Ollama 视觉模型（管理中心启用）'),
                h('option',{value:'independent_native',disabled:cfg.visionMode!=='independent_native'},'内置本地视觉（管理中心启用）'))),
            h('div',{'data-bd-note':''},'DSH 模式：根据管理中心 AI 模型页已选的视觉 Provider 与模型，运行只读识图。两种本地模式均在管理中心 AI 模型页下载安装、人工验收并启用。三种模式均不使用旧版 Endpoint。'),
            cfg.visionMode==='independent_dsh' ? h('div',{'data-bd-sub':''},
              h('div',{'data-bd-label':''},'独立视觉模型（与其他模型设置相同格式）'),
              ...[['visionModelProvider','模型提供方 Provider（可留空）','如 claude'],
                  ['visionModelId','模型 ID（可留空）','如 claude-haiku-5-5'],
                  ['visionReasoningEffort','思考深度（自由输入，可留空）','如 medium']].map(([key,label,placeholder])=>
                h('div',{key},h('div',{'data-bd-note':''},label),
                  h('input',{'data-bd-input':'',value:(visionDraft||{})[key]??'',placeholder,
                    onChange:e=>setVisionDraft(old=>({...old,[key]:e.target.value})),
                    onBlur:()=>patch({[key]:(visionDraft||{})[key]||''},label)}))),
              h('div',{'data-bd-note':''},'留空时优先继承刷视频模型的相应配置。独立视觉 Agent 与主视频 Agent 是两次 DSH 模型会话，但不走旧的 API Key/DPAPI 接口。')):null,
            h('div',{'data-bd-note':''},`当前分镜预算上限 ${cfg.visionFrames??24} 个时刻（标准了解最多12；深入探索按所选档位，低清分镜每张格数由视频探索页单独设置）；实际可少于上限。视觉模型不设每日调用次数硬上限；请在管理中心 → 视频探索选择采样预算卡片，缓存命中不重复识图。`),
            h('div',{'data-bd-note':''},'不再需要视觉 API Key。旧版本本地可能保存过 DPAPI 加密文件，升级不会读取或上传它；如需清理，可删除 bili-duty 目录中的 .vision-api-key.dpapi。'),
            h('div',{'data-bd-row':''},
              h('input',{'data-bd-input':'',placeholder:'输入一个 BV 号，测试预览图片',style:{flex:1,minWidth:'180px'},value:visionBV,
                onChange:e=>setVisionBV(e.target.value)}),
              h('button',{'data-bd-btn':'','data-primary':'',disabled:visionBusy||!/^BV[0-9A-Za-z]{10}$/.test(visionBV.trim()),
                onClick:async()=>{setVisionBusy(true);setVisionTest(null);try{setVisionTest(await jpost('/vision-preview-test',{bvid:visionBV.trim()}))}catch(e){setVisionTest({ok:false,error:String(e?.message||e)})}finally{setVisionBusy(false)}}},visionBusy?'正在检查…':'测试预览')),
            visionTest ? h('div',{'data-bd-msg':'','data-warn':visionTest.error?'':undefined},
              `状态：${visionTest.status||'失败'} ${visionTest.error||''}`,
              visionTest.times?.length ? ` | 时间点：${visionTest.times.join('、')} 秒` : '',
              visionTest.description ? h('div',{'data-bd-pre':''},visionTest.description) : null,
              visionTest.debug_dir ? h('div',null,'预览图保存到：'+visionTest.debug_dir) : null) : null,
            h('div',{'data-bd-note':''},'Windows 默认目录：C:\\Users\\你的账号\\.dsh\\bili-duty\\vision-debug\\BV号。关闭 Debug 后不会自动删除旧图片。')):null,
          h('div',{'data-bd-sep':''})),
        h('div', { 'data-bd-sec': '', 'data-bd-group': 'taste', 'data-bd-away': tab === 'taste' ? undefined : '' },
          h('div', { 'data-bd-h': '' }, '首页日常漫游'),
          h(ToggleRow, {label:'允许独立的 B站首页漫游', note:'仅控制首页来源；首页漫游不会混入关键词搜索。由鱼鱼自主选择何时探索，仍受平台读取预算及授权约束。',
            on:sw('homeRecommendationsEnabled'),onChange:v=>patch({homeRecommendationsEnabled:v},'首页推荐选片来源')}),
          h('div', { 'data-bd-note':'' }, `当前入选门槛：播放 ${cfg.minVideoViews??1000}、点赞 ${cfg.minVideoLikes??10}、评论 ${cfg.minVideoReplies??3}。到管理中心 → 次数与额度修改。`),
          h('div', { 'data-bd-note':'' }, '关键词探索由人生记忆中的真实兴趣及 Life 线索驱动；主人设定的核心兴趣请到管理中心 → 人生记忆 → 兴趣编辑。旧关键词配置只保留兼容读取，本页不再重复编辑。'),
          h('div', { 'data-bd-label': '' }, '日报写多细'),
          h('select', {
            'data-bd-input': '', value: rl ?? 'full',
            onChange: (e) => { setRl(e.target.value); patch({ reportLevel: e.target.value }, '日报形态') },
          },
            h('option', { value: 'full' }, '完整 —— 每条：标题 / UP / 为什么值得（默认）'),
            h('option', { value: 'brief' }, '薄 —— 每条一两行，只留值不值得 + 链接'),
            h('option', { value: 'off' }, '不写 —— 只发评论，不生成日报文件')),
        h('div', { 'data-bd-h': '' }, '大肥鱼自主点赞与收藏'),
        h(ToggleRow, {label:'允许大肥鱼自己决定点赞', note:'看完并真心认可才点赞；每天最多 10 条，不为凑数自动点赞。初次升级默认关闭。',
          on:sw('autoVideoLike'),onChange:v=>patch({autoVideoLike:v},'自主点赞')}),
        h('div', { 'data-bd-note': '' }, '此开关只控制刷视频时由大肥鱼自主决定是否点赞。你在主 Session 明确要求给指定 BV 点赞时，可调用单条手动点赞工具；手动与自动点赞共用每日点赞上限，并受总开关、登录状态和防重复保护。'),
        h(ToggleRow, {label:'允许大肥鱼自己建夹、选择性收藏', note:'只有值得重看的视频才收藏；新建夹公开状态由鱼鱼选择（可在管理中心强制隐藏/公开）。初次升级自主收藏仍默认关闭。',
          on:sw('autoVideoCollect'),onChange:v=>patch({autoVideoCollect:v},'自主收藏')}),
        h(ToggleRow, {label:'允许鱼鱼删除自己创建的主题收藏夹（默认开）', note:'只限经本插件创建账本核对的收藏夹，最多每天一次；不会删除账号原有收藏夹。',
          on:cfg.autoFavoriteDelete!==false,onChange:v=>patch({autoFavoriteDelete:v},'自主整理收藏夹')}),
        h('div', { 'data-bd-note': '' }, '新建收藏夹的公开/隐藏策略可在管理中心 → 视频探索与自主行动设置；默认由鱼鱼自行决定。'),
        h('div', { 'data-bd-note': '' }, '旧版「全部挑中视频统一收藏」已停止执行。既有收藏夹和历史收藏不会被清空或移动。'),

          h('div', { 'data-bd-row': '' },
            msg ? h('div', { 'data-bd-msg': '', 'data-good': msgTone === 'good' ? '' : undefined, 'data-warn': msgTone === 'warn' ? '' : undefined }, msg) : null)),

        /* 设置与历史视频详情统一到管理中心。 */
        h('div', { 'data-bd-sec': '', 'data-bd-group': 'adv', 'data-bd-away': tab === 'adv' ? undefined : '' },
          h('div', { 'data-bd-row': '' },
            h('button', { 'data-bd-btn': '', disabled: busy === 'diag', onClick: onDiagnose }, '复制诊断信息'),
            h('button', { 'data-bd-btn': '', disabled: busy === 'selfcheck', onClick: onSelfCheck }, '环境自检'),
            h('div', { 'data-bd-note': '' }, '出问题时先点这两个：第一个把环境+日志拼成一段（已自动复制），第二个逐项告诉你哪一步不通。')),
          checks && checks.length ? h('div', { 'data-bd-list': '', 'data-bd-checks': '' },
            checks.map((x) => h('div', { key: x.name, 'data-bd-item': '', 'data-bd-item-t': '' },
              h('div', { 'data-bd-item-t': '' }, (x.ok ? '正常 · ' : '有问题 · ') + x.name),
              h('div', { 'data-bd-item-n': '' }, x.detail || ''),
              x.ok ? null : h('div', { 'data-bd-item-why': '' }, '怎么办：' + (x.fix || '把诊断信息发给作者'))))) : null,
          diag ? h('div', { 'data-bd-note': '' }, '诊断信息已在本机准备好；可复制给维护者，详细日志请在管理中心查看。') : null,
          h('div',{'data-bd-h':''},'模型路由：刷视频与后台互动独立配置'),
          h('div',{'data-bd-note':''},'提供方(provider)、模型 ID 为空时继承 DSH 当前配置；思考深度为自由文本，按模型支持的原始格式填写。保存后下次启动 Agent 生效。'),
          ...[
            ['video','刷视频 / 视频分析'],['interaction','后台私信 / 评论互动']
          ].map(([prefix,title])=>h('div',{'data-bd-sub':'',key:prefix},
            h('div',{'data-bd-label':''},title),
            ...[
              [prefix+'ModelProvider','模型提供方 Provider（可留空）','如 deepseek-account'],
              [prefix+'ModelId','模型 ID（可留空）','如 deepseek-chat'],
              [prefix+'ReasoningEffort','思考深度（自由输入，可留空）','填写该模型支持的原始值']
            ].map(([key,label,placeholder])=>h('div',{key},
              h('div',{'data-bd-note':''},label),
              h('input',{'data-bd-input':'',value:(modelDraft||{})[key]??'',placeholder,
                onChange:e=>setModelDraft(old=>({...old,[key]:e.target.value})),
                onBlur:()=>patch({[key]:(modelDraft||{})[key]||'',clear:[key]},'模型参数 '+key)}))))),
          h('div',{'data-bd-note':''},'后台互动沿用原有统一批量生成队列：私信与评论共享一个互动模型，节省重复人设提示词。'),
          h('div', { 'data-bd-sep': '' }),
          h('div', { 'data-bd-h': '' }, '环境与账号'),
          nativeAccountRecovery(),
          h('div', { 'data-bd-row': '' },
            h('button', { 'data-bd-btn': '', onClick:()=>onOpenManage('firststart') }, '安装／修复主依赖 ↗'),
            h('button', { 'data-bd-btn': '', disabled: busy === 'check', onClick: onCheck }, '测一下'),
            h('button', { 'data-bd-btn': '', disabled: busy === 'update', onClick: onCheckUpdate }, '检查更新'),
            newVer ? h('button', { 'data-bd-btn': '', 'data-primary': '', disabled: upgradeLocked, onClick: onUpgrade }, '一键升级到 v' + newVer) : null,
            h('div', { 'data-bd-note': '' },
              !st.venvReady ? (st.installFailed ? '上次安装失败 → 到首次设置修复' : '主依赖未就绪 → 前往首次设置安装')
                : (st.loggedIn ? '已有 B站凭据，可在管理中心重新验证' : '环境好了 → 去管理中心登录 B站'))),
          h('div', { 'data-bd-note': '' }, '常规安装与登录在管理中心 → 快速设置；账号被冻结时可在本页安全恢复。'),
          h('div', { 'data-bd-note': '' }, '安装进度和主依赖日志集中在管理中心 → 首次设置，避免设置页重复显示。'),
          h('div', { 'data-bd-note': '' }, '如需重新登录，请前往大肥鱼管理中心 → 首次设置。')),
          (Array.isArray(st.missingDeps) && st.missingDeps.length)
            ? h('div', { 'data-bd-note': '' }, '还缺这几项：' + st.missingDeps.join(' / ') + '（qrcode = 画登录二维码用的）—— 前往管理中心 → 快速设置修复')
            : null,
          st.venvRuntimeHealth?.ok===false ? h('div', { 'data-bd-note': '' },
            (st.venvRuntimeHealth.reason==='base-interpreter-missing'?'Python 虚拟环境引用的基础解释器（uv-python）不存在。':
             st.venvRuntimeHealth.reason==='python-process-start-failed'?'Python 子进程无法启动。':
             'Python 实际运行检查未通过。')+'请在管理中心修复主依赖；灾难恢复不会自动修改或重装本机模型。') : null,

        /* ── 它是怎么干活的（给他看的） ── */
        h('div', { 'data-bd-sec': '', 'data-bd-group': 'adv', 'data-bd-away': tab === 'adv' ? undefined : '' },
          h('div', { 'data-bd-h': '' }, '它的地盘'),
          h('div', { 'data-bd-kv': '' },
            `家目录：${st.home}`,
            h('br'),
            `今天的报告：${st.report}`),
          h('div', { 'data-bd-row': '' },
            h('button', { 'data-bd-btn': '', onClick: () => onOpenManage() }, '查看日报与最近评论 ↗'),
            h('button', { 'data-bd-btn': '', onClick: () => onOpenFolder('out') }, '打开报告文件夹'),
            h('button', { 'data-bd-btn': '', onClick: () => onOpenFolder('home') }, '打开家目录'),
            h('button', { 'data-bd-btn': '', disabled: busy === 'verify', onClick: onVerify }, '复核评论'),
            h('button', { 'data-bd-btn': '', onClick: () => copyText(st.report) }, '复制报告路径'))),

        h('div', { 'data-bd-sec': '', 'data-bd-group': 'daily', 'data-bd-away': undefined },
          h('div', { 'data-bd-h': '' }, '作者与开源致谢'),
          h('div', { 'data-bd-label': '' }, '这不是一个只会发评论的机器人，而是一套让“大肥鱼”在 DSH 里持续生活的系统：后台出去看 B站，主 Session 作为她的家，重要经历、主人相处、朋友关系、梗和互动结果都能长期留下。'),
          h('div', { 'data-bd-note': '' }, '项目包名：dsh-dafeiyu-life · 当前版本：v' + (st.version || '?') + '。B站只是她目前最完整的一块“生活场景”，不是整个项目的边界。'),
          h('div', { 'data-bd-row': '' },
            h('a', { 'data-bd-btn':'', href:'https://github.com/minedalang/dsh-dafeiyu-life', target:'_blank', rel:'noreferrer' }, '项目仓库 ↗'),
            h('a', { 'data-bd-btn':'', href:'https://github.com/minedalang/dsh-dafeiyu-life/blob/main/THIRD_PARTY_NOTICES.md', target:'_blank', rel:'noreferrer' }, '第三方声明 ↗')),
          h('div', { 'data-bd-sub': '' },
            h('div', { 'data-bd-h': '' }, '作者的 B站主页 · 欢迎私信反馈 Bug 与改进建议'),
            h('a', { href:'https://space.bilibili.com/210228238', target:'_blank', rel:'noopener noreferrer', 'data-bd-author-link': '' }, '长条动物')),
          h('div', { 'data-bd-sep': '' }),
          h('div', { 'data-bd-h': '' }, '开源来源与致谢'),
          h('div', { 'data-bd-note': '' }, '这个项目不是凭空出现的。下面这些开源项目提供了直接的代码基础、第三方能力或重要的架构启发；本项目保留相应许可证和署名，并明确区分“直接衍生 / 内置代码 / 架构启发”。'),
          h('div', { 'data-bd-sub': '' },
            h('div', { 'data-bd-label': '' }, 'c1overzz/dsh-bili-scroll'),
            h('div', { 'data-bd-note': '' }, '直接上游与代码血缘基础（MIT）。大肥鱼最初的 B站值班、报告与插件骨架来自这里。'),
            h('a', { href:'https://github.com/c1overzz/dsh-bili-scroll', target:'_blank', rel:'noreferrer' }, '打开上游仓库 ↗')),
          h('div', { 'data-bd-sub': '' },
            h('div', { 'data-bd-label': '' }, 'adoresever/bilibili-mcp · AGI_Ananas'),
            h('div', { 'data-bd-note': '' }, '内置 Python B站 MCP 的上游（MIT）。登录、视频、字幕、评论等底层能力在其基础上持续修改与加固。'),
            h('a', { href:'https://github.com/adoresever/bilibili-mcp', target:'_blank', rel:'noreferrer' }, '打开上游仓库 ↗')),
          h('div', { 'data-bd-sub': '' },
            h('div', { 'data-bd-label': '' }, 'Yuuyuko-uu/dsh-fish-memory'),
            h('div', { 'data-bd-note': '' }, '内置长期人格记忆的核心设计与部分实现来源（MIT）：按 Session 存储、淡忘、事实键、取代语义和相关召回。'),
            h('a', { href:'https://github.com/Yuuyuko-uu/dsh-fish-memory', target:'_blank', rel:'noreferrer' }, '打开上游仓库 ↗')),
          h('div', { 'data-bd-sub': '' },
            h('div', { 'data-bd-label': '' }, 'Yuuyuko-uu/dsh-bili-subagent'),
            h('div', { 'data-bd-note': '' }, '“AI 伙伴有一个长期的家，出去活动后再把经历带回来”的产品/架构思路给了重要启发；本项目没有把该仓库源码作为 vendor 代码打包。'),
            h('a', { href:'https://github.com/Yuuyuko-uu/dsh-bili-subagent', target:'_blank', rel:'noreferrer' }, '打开参考仓库 ↗')),
          h('div', { 'data-bd-note': '' }, '完整许可证、修改边界与第三方声明见仓库根目录 NOTICE.md、THIRD_PARTY_NOTICES.md、CONTRIBUTORS.md。感谢所有上游作者与社区贡献者。')),
      )
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        const style = document.createElement('style')
        style.setAttribute('data-plugin-css', 'dsh-dafeiyu-life')
        style.textContent = CSS
        document.head.appendChild(style)
        ctx.effect(() => () => style.remove(), 'dsh-dafeiyu-life: 设置页样式')
        // ⭐ 进「设置」：label 就是左侧导航里那一项（抄 dsh-meme 的写法）
        const slots = (typeof ctx.get === 'function' ? ctx.get('slots') : undefined) || ctx.slots
        if (!slots) return
        slots.inject('settings.section', () => slots.register(
          { name: 'settings.section', id: 'dafeiyu-life', order: 30, label: '大肥鱼' },
          () => h(Panel),
        ))

        // Slot may not exist on older Desktop builds. Settings/manual binding
        // remain available independently; the host owns the row and its identity.
        try{slots.inject('sidebar.workspaces.session.menu.item',()=>slots.register({
          name:'sidebar.workspaces.session.menu.item',id:'dafeiyu-life.bind-main-session',order:500,
        },BindMainSessionMenu))}catch{/* optional host slot */}

        // Optional keyed native view; missing host support leaves the original tool row.
        try{slots.inject('tool.call.toolview',()=>slots.register({
          name:'tool.call.toolview',key:'dafeiyu_share_observation',
        },ObservationShareToolRow))}catch{/* optional host slot */}

        // Optional list contribution. Keep the existing settings/tool card even
        // if an older host has no conversation event or image service.
        try{
          if(typeof ctx.inject==='function')ctx.inject(['uiConversation'],child=>{
            try{registerObservationTurnTail(child,slots)}catch{/* optional host service */}
          })
          else registerObservationTurnTail(ctx,slots)
        }catch{/* optional host service */}

  // 会话视图保持为原生 Chat；视频与已确认评论足迹仍可在管理中心查看。
        // Optional host decoration: no conversation view or title mutation.
        try{slots.inject('sidebar.session.row.trailing',()=>slots.register({
          name:'sidebar.session.row.trailing',id:'dafeiyu-life.main-session-mark',order:50,
        },MainSessionMark))}catch{/* optional host slot */}
      },
    }
  },
})
