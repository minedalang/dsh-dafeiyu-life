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
    /* ⚠️ 原来 jget/jpost 直接 .json()、从不看 res.ok ⇒ HTTP 500 的 {ok:false,error}
     *    会被调用方当成「已保存 / 成功」，绿色提示把故障盖掉。（2026-10-16 审查修） */
    const asJson = async (res) => {
      // 服务端 403 可能来自“总开关已关”、本机同源校验，不能一概说成宿主拦截。
      // 只读取本插件返回的简短 error，不回显响应体或敏感信息。
      if (res.ok) return res.json()
      let reason = '', detail = null
      try {
        detail = await res.json()
        if (detail && typeof detail.error === 'string') reason = detail.error.slice(0, 160)
      } catch { /* 不是 JSON 时保留明确 HTTP 状态 */ }
      const error = new Error('HTTP ' + res.status + (reason ? '：' + reason : '（本地接口拒绝，原因未返回）'))
      // Only fixed diagnostic facts are projected into the settings page.
      // Do not expose raw response bodies, cookies, tokens or URLs.
      if (res.status === 401 || res.status === 403 || (res.status === 503 && detail?.code === 'host-auth-unavailable')) {
        const code = ({401:'host-auth-required',403:'host-owner-required',503:'host-auth-unavailable'})[res.status]
        const diagnostic = detail?.code === code ? detail.authDiagnostic : null
        const path = ['legacy-admit','host-peer'].includes(diagnostic?.path) ? diagnostic.path : null
        const cookie = ['present','absent'].includes(diagnostic?.cookieHeader) ? diagnostic.cookieHeader : null
        const authorization = ['present','absent'].includes(diagnostic?.authorizationHeader) ? diagnostic.authorizationHeader : null
        error.settingsAuthFailure = 'HTTP ' + res.status + (detail?.code === code ? ' · ' + code : ' · 未取得插件认证诊断') +
          (path ? ' · ' + path : '') + (cookie ? ' · Cookie 请求头' + (cookie === 'present' ? '存在' : '缺失') : '') +
          (authorization ? ' · Authorization 请求头' + (authorization === 'present' ? '存在' : '缺失') : '')
      }
      throw error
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
    // Local brand icon: no Host fetch or external URL; keep original character art elsewhere.
    const CHARACTER='data:image/jpeg;base64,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'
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
    const fishImage=(size,alt='')=>h('img',{src:CHARACTER,alt,referrerPolicy:'no-referrer',draggable:false,style:{display:'block',width:size,height:size,objectFit:'contain',flexShrink:0,borderRadius:'50%'}})
    const SettingsSectionIcon=({size=16}={})=>fishImage(size)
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
    function ObservationImage({attachment,loadImage,sticker=false}){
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
      if(!current||state.status!=='ready')return h('p',{role:'status'},'正在加载已分享的图片…')
      return h('img',{src:state.url,alt:sticker?'大肥鱼分享的自制表情':'大肥鱼分享的视频观察图片',style:{display:'block',maxWidth:'100%',maxHeight:'60vh',width:'auto',height:'auto',objectFit:'contain',borderRadius:8},onError:()=>setState(previous=>previous===state?{...state,status:'error',url:undefined}:previous)})
    }
    function ObservationShareToolRow({phase,block,callId,loadImage,inspect,sticker=false}){
      const result=phase==='result'
      const content=result&&Array.isArray(block?.content)?block.content:[]
      const images=content.filter(part=>part?.type==='image'&&part.attachment)
      const attachment=result&&block&&!block.isError&&images.length===1?images[0].attachment:null
      return h('section',{'data-dafeiyu-observation-share':'',style:{padding:'8px 0',maxWidth:'100%',overflowWrap:'anywhere'}},
        h('div',{style:{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}},
          h('strong',null,sticker?'大肥鱼 · 自制表情':'大肥鱼 · 分享观察图片'),
          typeof inspect==='function'?h('button',{type:'button','data-bd-btn':'',onClick:inspect},'查看工具回执'):null),
        !result?h('p',{role:'status'},'等待分享结果…'):attachment&&typeof loadImage==='function'?
          h(ObservationImage,{key:callId+':'+attachment.attachmentId,attachment,loadImage,sticker}):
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
          if(['dafeiyu_share_observation','dafeiyu_share_sticker'].includes(data.name))calls.set(key,data.name)
          else calls.delete(key)
          return {...state,calls}
        }
        const sticker=calls.get(key)==='dafeiyu_share_sticker'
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
        return {...state,calls,images:[...state.images,{key,attachment,...(sticker?{sticker:true}:{})}]}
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
          ...images.map(({key,attachment,sticker})=>h('figure',{key:JSON.stringify([sessionId,key,attachment.attachmentId]),style:{margin:0,maxWidth:'100%'}},
            h(ObservationImage,{attachment,loadImage,sticker}),
            h('figcaption',{style:{fontSize:'0.8em',opacity:0.8,marginTop:5}},sticker?'大肥鱼分享的自制表情':'大肥鱼分享的观察图片 · 视频采样画面'))))
      }
      ctx.effect(()=>conversation.events.register(observationShareDefinition),'dsh-dafeiyu-life: observation turn data')
      slots.inject('conversation.chat.turnTail',()=>{
        // Old chain-style/missing slots must not replace another feature's tail.
        try{return slots.register({name:'conversation.chat.turnTail',id:'dafeiyu-life.observation-shares'},ObservationTurnTail)}catch{/* original tool card remains */}
      })
    }
    // Local copies of assets/sponsor/*.webp: the native client is a single self-registering script.
    // No third-party image request or additional Host route is needed.
    const SPONSOR_IMAGE = 'data:image/webp;base64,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'
    const SPONSOR_URL = 'https://afdian.com/u/b1012432ea5011f1961252540025c377'
    const CSS = `
[data-bd-page]{display:flex;flex-direction:column;gap:18px;padding:2px 2px 8px;max-width:640px;}
    [data-bd-page][data-bd-wide]{max-width:none;width:100%;}
    [data-bd-page][data-bd-wide] [data-bd-list]{grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:14px;}
[data-bd-sec]{display:flex;flex-direction:column;gap:8px;}
[data-bd-memory-migration]{display:grid;gap:8px;padding:12px;border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.24));border-radius:10px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.045));margin-top:12px;min-width:0;overflow-wrap:anywhere}
[data-bd-memory-migration] strong{font-size:14px;line-height:1.45}
[data-bd-memory-migration] code{display:block;font-size:12px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;padding:8px;border-radius:6px;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.07))}
[data-bd-memory-migration] summary{cursor:pointer;font-size:12px}
[data-bd-memory-migration] [data-bd-note]{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary,inherit)}
[data-bd-pause]{display:grid;gap:12px;padding:14px;border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.24));border-radius:12px;background:var(--dsw-alias-bg-layer-2,rgba(127,127,127,.045));min-width:0}
[data-bd-pause-head]{display:flex;align-items:center;gap:10px;min-width:0}
[data-bd-pause-symbol]{display:grid;place-items:center;flex:none;width:34px;height:34px;border-radius:50%;background:rgba(127,127,127,.13);font-size:17px;font-weight:700}
[data-bd-pause][data-phase=stopping] [data-bd-pause-symbol]{box-sizing:border-box;border:3px solid rgba(59,130,246,.24);border-top-color:#3b82f6;background:transparent;animation:bd-pause-spin 1s linear infinite}
@keyframes bd-pause-spin{to{transform:rotate(360deg)}}
[data-bd-pause-title]{font-size:14px;line-height:1.5;display:block}
[data-bd-pause-list]{display:grid;gap:1px;border:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.22));border-radius:9px;overflow:hidden}
[data-bd-pause-row]{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 10px;font-size:12px;line-height:1.45;min-width:0;background:var(--dsw-alias-bg-layer-1,rgba(127,127,127,.035))}
[data-bd-pause-row]+[data-bd-pause-row]{border-top:1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.13))}
[data-bd-pause-detail]{display:block;font-size:11px;font-weight:400;opacity:.85;line-height:1.5;margin-top:3px}
[data-bd-pause-row]>span:first-child{min-width:0;overflow-wrap:anywhere}
[data-bd-pause-state]{flex:none;display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:600;color:var(--dsw-alias-label-secondary,inherit);white-space:nowrap}
[data-bd-pause-state]::before{content:'✓';display:grid;place-items:center;width:17px;height:17px;border-radius:50%;background:rgba(127,127,127,.14)}
[data-bd-pause-row][data-state=active]{background:rgba(59,130,246,.09)}
[data-bd-pause-row][data-state=active] [data-bd-pause-state]::before{content:'';box-sizing:border-box;border:2px solid rgba(59,130,246,.25);border-top-color:#3b82f6;background:none;animation:bd-pause-spin 1s linear infinite}
[data-bd-pause-row][data-state=unknown] [data-bd-pause-state]::before{content:'?'}
@media(prefers-reduced-motion:reduce){[data-bd-pause] *{animation:none!important}}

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
[data-bd-feature-panel="release"] [data-bd-note]{color:var(--dsw-alias-label-secondary,inherit);line-height:1.65;font-size:12px;overflow-wrap:anywhere}
[data-bd-feature-panel="release"] summary{font-size:12px;cursor:pointer;margin-top:8px}
[data-bd-feature-panel="release"] [data-bd-281-intro] span{max-width:100%;overflow-wrap:anywhere}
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
/* Project information: isolated from shared settings controls and other pages. */
[data-bd-about]{gap:14px;min-width:0;overflow-wrap:anywhere;}
[data-bd-about] [data-bd-about-hero]{padding:14px;border-radius:12px;border:1px solid rgba(33,143,150,.28);background:linear-gradient(125deg,rgba(33,143,150,.12),rgba(75,116,205,.06));}
[data-bd-about] [data-bd-about-hero] h3{font-size:17px;display:flex;align-items:center;gap:8px;color:color-mix(in srgb,#239c98 65%,var(--dsw-alias-label-primary,currentColor));}
[data-bd-about] [data-bd-about-hero] h3::before{content:"";width:4px;height:18px;border-radius:4px;background:#239c98;flex:none;}
[data-bd-about] [data-bd-about-block]:not([data-bd-about-hero]) h3{display:flex;align-items:center;gap:8px;color:color-mix(in srgb,#547ecc 65%,var(--dsw-alias-label-primary,currentColor));}
[data-bd-about] [data-bd-about-block]:not([data-bd-about-hero]) h3::before{content:"";width:8px;height:8px;border-radius:3px;background:#547ecc;flex:none;}
[data-bd-about] h3,[data-bd-about] h4{margin:0;color:var(--dsw-alias-label-primary,inherit);font-weight:700;line-height:1.4;}
[data-bd-about] h3{font-size:15px;}
[data-bd-about] h4{font-size:13px;}
[data-bd-about] p{margin:0;font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary,inherit);}
[data-bd-about] [data-bd-about-meta]{font-size:11px;color:var(--dsw-alias-label-secondary,inherit);}
[data-bd-about] [data-bd-about-block]{display:flex;flex-direction:column;gap:9px;min-width:0;}
[data-bd-sec][data-bd-pace-review]{border-color:rgba(50,154,134,.38);border-inline-start:4px solid #329a86;background:rgba(50,154,134,.09);color:var(--dsw-alias-label-primary,inherit)}
[data-bd-pace-review] [data-bd-note]{font-size:13px;line-height:1.65;color:inherit;overflow-wrap:anywhere}
[data-bd-pace-review] [data-bd-btn],[data-bd-about] [data-bd-about-actions] a[data-bd-feedback]{align-self:flex-start;white-space:normal;max-width:100%;box-sizing:border-box;background:#16695b;color:white;border:1px solid transparent;font-weight:600;text-decoration:none}
[data-bd-pace-review] [data-bd-btn]:hover,[data-bd-about] [data-bd-about-actions] a[data-bd-feedback]:hover{background:#105348;color:white}
[data-bd-pace-review] button:focus-visible,[data-bd-about-actions] a:focus-visible{outline:2px solid currentColor;outline-offset:2px;box-shadow:0 0 0 4px #329a86}
[data-bd-about] [data-bd-about-actions]{display:flex;align-items:center;flex-wrap:wrap;gap:7px;}
[data-bd-about] a[data-bd-btn]{display:inline-flex;align-items:center;white-space:normal;text-decoration:none;line-height:1.45;padding:6px 10px;border:1px solid rgba(33,143,150,.25);background:rgba(33,143,150,.1);color:inherit;}
[data-bd-about] a[data-bd-btn]:hover{background:rgba(33,143,150,.19);}
[data-bd-about] [data-bd-about-author]{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:10px 12px;border-radius:10px;border:1px solid rgba(35,156,152,.25);background:rgba(35,156,152,.07);}
[data-bd-about] [data-bd-author-link]{font-size:12px;padding:5px 10px;font-weight:650;color:color-mix(in srgb,#239c98 65%,var(--dsw-alias-label-primary,currentColor));background:rgba(35,156,152,.13);border-color:rgba(35,156,152,.38);}
[data-bd-about] [data-bd-about-support]{border:1px solid rgba(148,101,212,.38);border-radius:11px;background:rgba(148,101,212,.09);}
[data-bd-about] [data-bd-about-support] summary{cursor:pointer;padding:11px 12px;font-size:13px;line-height:1.5;font-weight:700;color:color-mix(in srgb,#9465d4 65%,var(--dsw-alias-label-primary,currentColor));accent-color:#9465d4;}
[data-bd-about] [data-bd-about-support]>summary::marker{color:#9465d4;}
[data-bd-about] [data-bd-about-support] a[data-bd-btn]{border-color:rgba(148,101,212,.4);background:rgba(148,101,212,.14);}
[data-bd-about] [data-bd-support-caption]{display:block;margin:3px 0 0 15px;font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary,inherit);}
[data-bd-about] [data-bd-support-body]{display:flex;flex-direction:column;align-items:center;gap:10px;padding:8px 12px 13px;text-align:center;}
[data-bd-about] [data-bd-support-poster]{display:block;width:340px;max-width:100%;height:auto;border-radius:9px;}
[data-bd-about] [data-bd-scan]{max-width:100%;}
[data-bd-about] [data-bd-scan] summary{padding:5px 8px;font-size:12px;font-weight:400;color:var(--dsw-alias-label-secondary,inherit);}
[data-bd-about] [data-bd-scan-window]{position:relative;width:210px;max-width:100%;aspect-ratio:1;margin:6px auto 0;overflow:hidden;background:white;border-radius:6px;}
[data-bd-about] [data-bd-scan-window] img{position:absolute;width:375%;max-width:none;height:auto;left:-137.5%;top:-274%;}
[data-bd-about] [data-bd-credit-grid]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,220px),1fr));gap:9px;}
[data-bd-about] [data-bd-credit]{display:flex;flex-direction:column;gap:7px;min-width:0;padding:11px 12px;border:1px solid rgba(var(--bd-credit-rgb,78,125,196),.28);border-top:3px solid rgba(var(--bd-credit-rgb,78,125,196),.8);border-radius:10px;background:rgba(var(--bd-credit-rgb,78,125,196),.065);}
[data-bd-about] [data-bd-credit-tone=upstream]{--bd-credit-rgb:35,156,152;}
[data-bd-about] [data-bd-credit-tone=embedded]{--bd-credit-rgb:71,125,205;}
[data-bd-about] [data-bd-credit-tone=memory]{--bd-credit-rgb:148,101,212;}
[data-bd-about] [data-bd-credit-tone=inspiration]{--bd-credit-rgb:190,130,47;}
[data-bd-about] [data-bd-credit-name]{font-size:12px;font-weight:700;line-height:1.5;}
[data-bd-about] [data-bd-credit-kind]{align-self:flex-start;font-size:11px;line-height:1.4;padding:3px 6px;border-radius:5px;background:rgba(var(--bd-credit-rgb,78,125,196),.15);color:color-mix(in srgb,rgb(var(--bd-credit-rgb,78,125,196)) 65%,var(--dsw-alias-label-primary,currentColor));font-weight:650;}
[data-bd-about] [data-bd-credit] a{align-self:flex-start;margin-top:auto;border-color:rgba(var(--bd-credit-rgb,78,125,196),.33);background:rgba(var(--bd-credit-rgb,78,125,196),.12);}
[data-bd-about] [data-bd-about-legal]{padding-top:10px;border-top:1px solid var(--dsw-alias-bg-layer-3,rgba(128,128,128,.2));}
[data-bd-about] a:focus-visible,[data-bd-about] summary:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3579c7);outline-offset:3px;border-radius:5px;}

[data-bd-announcement-check]{display:flex;align-items:center;flex-wrap:wrap;gap:6px;min-width:0;}
[data-bd-announcement-check] button{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary,inherit);background:transparent;border:1px solid rgba(127,127,127,.22);border-radius:6px;padding:3px 8px;cursor:pointer;}
[data-bd-announcement-check] button:focus-visible{outline:2px solid #547ecc;outline-offset:2px;}
[data-bd-announcement-check] button:disabled{opacity:.65;cursor:default;}
[data-bd-announcement-check] [data-bd-note],[data-bd-developer-announcements] [data-bd-note]{font-size:12px;line-height:1.65;color:var(--dsw-alias-label-secondary,inherit);overflow-wrap:anywhere;min-width:0;}
[data-bd-announcement-check] [data-bd-note]{flex-basis:100%;}

/* Developer notices: scoped to the native settings slot, no external assets. */
[data-bd-developer-announcements]{display:grid;gap:10px;padding:12px;border:1px solid rgba(35,156,152,.34);border-radius:12px;background:rgba(35,156,152,.055);min-width:0;overflow-wrap:anywhere;color:var(--dsw-alias-label-primary,inherit);}
[data-bd-announcement-header]{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;min-width:0;}
[data-bd-announcement-heading]{display:flex;align-items:center;gap:8px;font-size:14px;line-height:1.5;font-weight:750;}
[data-bd-announcement-heading]::before{content:"";display:block;width:4px;height:18px;border-radius:3px;background:#239c98;flex:none;}
[data-bd-announcement-count]{font-size:11px;font-weight:500;color:var(--dsw-alias-label-secondary,inherit);}
[data-bd-developer-announcements] button[data-bd-announcement-refresh]{font:inherit;font-size:12px;padding:6px 10px;border:1px solid rgba(35,156,152,.42);border-radius:7px;color:var(--dsw-alias-label-primary,inherit);background:rgba(35,156,152,.12);cursor:pointer;}
[data-bd-developer-announcements] button[data-bd-announcement-refresh]:disabled{opacity:.65;cursor:default;}
[data-bd-announcement-card]{--bd-notice-rgb:35,156,152;min-width:0;border:1px solid rgba(var(--bd-notice-rgb),.34);border-inline-start:4px solid rgb(var(--bd-notice-rgb));border-radius:9px;background:rgba(var(--bd-notice-rgb),.065);}
[data-bd-announcement-card=warning]{--bd-notice-rgb:192,133,43;}
[data-bd-announcement-card=urgent]{--bd-notice-rgb:211,79,79;}
[data-bd-announcement-card]>summary{cursor:pointer;padding:10px 12px;font-size:13px;font-weight:650;line-height:1.65;overflow-wrap:anywhere;}
[data-bd-announcement-card]>summary::marker{color:rgb(var(--bd-notice-rgb));}
[data-bd-announcement-severity]{display:inline-block;margin-inline:3px 8px;padding:1px 7px;border:1px solid rgba(var(--bd-notice-rgb),.35);border-radius:5px;background:rgba(var(--bd-notice-rgb),.14);color:color-mix(in srgb,rgb(var(--bd-notice-rgb)) 44%,var(--dsw-alias-label-primary,currentColor));font-size:11px;font-weight:700;vertical-align:1px;}
[data-bd-announcement-content]{padding:10px 12px 12px;border-top:1px solid rgba(var(--bd-notice-rgb),.2);min-width:0;}
[data-bd-announcement-body]{white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.7;user-select:text;}
[data-bd-announcement-meta]{display:flex;flex-wrap:wrap;gap:4px 12px;margin-top:9px;font-size:11px;line-height:1.5;color:var(--dsw-alias-label-secondary,inherit);}
[data-bd-announcement-link]{display:inline-block;margin-top:10px;color:var(--dsw-alias-label-primary,inherit);font-size:12px;text-decoration:underline;text-underline-offset:3px;}
[data-bd-developer-announcements] :is(button,summary,a):focus-visible{outline:2px solid #547ecc;outline-offset:3px;border-radius:5px;}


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

    function MasterPauseStatus({snapshot,showCompletion=false}) {
      const phaseKey=snapshot?.phase||'unknown'
      const [visible,setVisible]=React.useState(phaseKey!=='observed-idle'||showCompletion)
      const seen=React.useRef(phaseKey!=='observed-idle'||showCompletion)
      React.useEffect(()=>{
        if(phaseKey!=='observed-idle'){seen.current=true;setVisible(true);return}
        if(!seen.current&&!showCompletion){setVisible(false);return}
        setVisible(true)
        const timer=setTimeout(()=>{seen.current=false;setVisible(false)},5000)
        return ()=>clearTimeout(timer)
      },[phaseKey,showCompletion])
      const phase=['stopping','observed-idle'].includes(snapshot?.phase)?snapshot.phase:'unknown'
      const rows=Array.isArray(snapshot?.rows)?snapshot.rows:[]
      const title=phase==='stopping'?'正在等待在途任务结束':phase==='observed-idle'?'已观测任务均已结束':'无法确认停止状态'
      const hint=phase==='stopping'?'已暂停新任务，正在等待已启动的工作实际结束。':phase==='observed-idle'?'已接入的任务均已结束，总开关仍关闭。提示将在 5 秒后收起。':'等待下一次状态刷新，暂不能确认任务是否结束。'
      if(!visible)return null
      return h('section',{'data-bd-pause':'','data-phase':phase,'aria-label':'停止流程'},
        h('div',{'data-bd-pause-head':''},h('span',{'data-bd-pause-symbol':'','aria-hidden':true},phase==='stopping'?'':phase==='observed-idle'?'✓':'?'),
          h('div',{'data-bd-grow':''},h('strong',{'data-bd-pause-title':'',role:'status'},title),h('div',{'data-bd-note':''},hint))),
        phase!=='observed-idle'&&rows.length?h('div',{'data-bd-pause-list':''},...rows.map(row=>{
          const state=row.active===null?'unknown':row.active>0?'active':'idle'
          return h('div',{key:row.label,'data-bd-pause-row':'','data-state':state},h('span',null,row.label,Array.isArray(row.details)&&row.details.length?h('small',{'data-bd-pause-detail':''},row.details.map(x=>x.label+' · '+x.active+' 项').join(' / ')):null),h('span',{'data-bd-pause-state':''},state==='unknown'?'状态未知':state==='active'?'等待结束 · '+row.active+' 项':'无在途任务'))
        })):null,
        h('div',{'data-bd-note':''},'仅观测已接入的插件任务；计数可能重叠，不代表 DSH 所有任务均已停止。状态自动刷新。'))
    }

    function EpisodicMigrationStatus({receipt,unavailable=false}) {
      const [dismissed,setDismissed]=React.useState(false)
      const [copied,setCopied]=React.useState('')
      React.useEffect(()=>{setCopied('');setDismissed(false)},[receipt?.command,receipt?.state])
      // A verified existing database is normal startup state, not a migration event.
      if(!receipt||!['migrated','legacy-retained','blocked'].includes(receipt.state)||receipt.state==='migrated'&&dismissed)return null
      const failed=['legacy-retained','blocked'].includes(receipt.state)
      const counts=receipt.state==='migrated'&&Number.isSafeInteger(receipt.verifiedEpisodes)&&Number.isSafeInteger(receipt.verifiedPackedRows)
      const copy=async()=>{try{await navigator.clipboard.writeText(receipt.command);setCopied('已复制')}catch{setCopied('复制失败，请手动选择命令')}}
      return h('section',{'data-bd-memory-migration':'','data-state':receipt.state,'aria-label':'人生记忆迁移',role:'status'},
        h('div',{'data-bd-row':''},h('strong',{'data-bd-grow':''},unavailable?'记忆迁移状态暂时无法确认':receipt.title),
          !unavailable&&receipt.state==='migrated'?h('button',{type:'button','data-bd-btn':'','aria-label':'关闭迁移成功提示',onClick:()=>setDismissed(true)},'关闭'):null),
        h('div',{'data-bd-note':''},unavailable?'等待重新连接 DSH；请勿删除或覆盖记忆文件。':receipt.description),
        !unavailable&&counts?h('div',{'data-bd-note':''},`切换时核验：${receipt.verifiedEpisodes} 条经历 · ${receipt.verifiedPackedRows} 条存储记录${receipt.backend==='python:sqlite3'?' · Python 备用导入':receipt.backend==='node:sqlite'?' · Node SQLite':''}`):null,
        !unavailable&&failed?h('details',null,h('summary',null,'查看失败原因与停机救援'),
          h('div',{'data-bd-note':''},receipt.reason),h('div',{'data-bd-note':''},receipt.state==='blocked'?'请勿清空资料或反复重启。先完整退出 DSH（包括托盘），运行只读状态检查。':'修复问题后重启 DSH。仍失败，请先完整退出 DSH（包括托盘），再运行只读状态检查。'),
          receipt.command?h('div',null,h('code',null,receipt.command),h('button',{type:'button','data-bd-btn':'',onClick:copy},'复制状态检查命令'),h('span',{'data-bd-note':''},copied)):h('div',{'data-bd-note':''},'在插件目录执行 tools/migrate-memory.mjs --help，按实际数据目录使用维护工具。')):null)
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
      const [statusAuthFailure, setStatusAuthFailure] = React.useState('')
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
            if (d && d.ok) { setSt(d); setFails(0); setMaintenance(null);setStatusAuthFailure('');if(d.disasterOutcome?.verificationComplete===true&&!d.disasterOutcome.acknowledged)void jpost('/disaster-restore/acknowledge',{id:d.disasterOutcome.id}).catch(()=>{}); return }
          } catch (error) { if(alive)setStatusAuthFailure(error?.settingsAuthFailure||'') }
          if (!alive) return
          try {
            const m = await jget('/migration/status',controller?.signal)
            if (!alive) return
            if (m?.ok && (m.maintenance || ['completed','cancelled','failed'].includes(m.status))) {
              setSt(null);setMaintenance(m);setFails(0);setStatusAuthFailure('');return
            }
          } catch { /* No maintenance route means a normal startup issue. */ }
          if (alive) {setMaintenance(null);setFails(n=>n+1)}
          } finally { if(timeout!==null)clearTimeout(timeout);controller=null;inFlight=false }
        }
        tick()
        const t = setInterval(tick, 2500)
        return () => { alive = false; clearInterval(t);controller?.abort() }
      }, [intervalMs])
      return [st, setSt, fails, maintenance, setMaintenance, statusAuthFailure]
    }

    // Only the native settings slot mounts this component. No global polling,
    // notifications, management-center rendering or Life input.
    function DeveloperAnnouncements({pageRef}={}){
      const [data,setData]=React.useState(null)
      const [pending,setPending]=React.useState(false)
      const [manualChecked,setManualChecked]=React.useState(false)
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
            if(alive&&controller===active){publish(result)}
          }catch{
            if(alive&&controller===active)publish({...latest,state:latest?.notices?.length?'stale':'unknown',notices:latest?.notices||[],localError:true})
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
      const checkNow=()=>{setManualChecked(true);refreshRef.current?.()}
      const diagnostic=()=>{
        if(pending)return '正在检查开发者公告…'
        if(data?.localError)return '本地公告接口不可用，请确认 DSH 已重启并载入新版插件。'
        if(!data)return '尚未取得公告状态。'
        const d=data.diagnostics,f=d?.failure
        if(d?.source==='cdn'||d?.source==='atomgit')return (d?.source==='atomgit'?'正在使用 AtomGit 国内公告镜像。':'正在使用备用 CDN 缓存。')+(rows.length?'当前显示 '+rows.length+' 条未到期的临时公告。':'备用源没有可确认的有效临时公告。')+' 内容可能滞后，不能据此确认最新公告或撤回。'
        if(f?.kind==='official-revalidation-deferred')return 'AtomGit 国内镜像读取成功，内容与本次运行已取得的官方公告一致。GitHub 尚未重新核验，不能确认最新公告或撤回。'+(rows.length?' 当前显示 '+rows.length+' 条未到期公告。':' 当前没有适用的未到期公告。')+' 不影响插件运行、记忆迁移或独立更新。'
        if(data.state!=='fresh'){
          const reason=f?.kind==='rate-limited'?'公告源限流，已进入冷却':f?.kind==='official-revalidation-deferred'?'GitHub 限流期间已对照备用源，尚未重新核验官方公告':f?.kind==='timeout'?'连接公告源超时':f?.kind==='http'?'公告源返回 HTTP '+(f.status??'未知'):f?.kind==='document'?'公告文件读取或格式校验失败':f?.kind==='invalid-version'?'运行版本无法识别':f?.kind==='stopped'?'插件正在停止':f?.kind==='network'?'无法连接公告源':'公告暂时不可用'
          return reason+'。'+(d?.version?'运行版本：'+d.version+'。':'')+(['network','timeout','http','rate-limited'].includes(f?.kind)?' 公告源暂不可达，不影响插件运行、记忆迁移或独立更新；无需专门配置代理。可稍后重试，或通过 DSHMarket、项目社区获取发布与停机升级说明。'+(data.state==='stale'?' 当前仅显示本次运行中最近成功获取且未过期的公告。':''):'')
        }
        if(rows.length)return '已获取 '+rows.length+' 条适用公告。'+(d?.source==='github-api'?' 来源：GitHub 官方 API。':'')
        if(d?.total===0)return '已连接 GitHub，当前没有开发者公告。'
        if(d?.versionMatched===0)return '已获取公告，但没有匹配运行版本 '+(d.version||'未知')+' 的记录。'
        if(d?.versionMatched>0&&d.expired===d.versionMatched)return '本次收到的当前版本公告均已到期。'+(d.latestExpiry!=null?' 源记录最晚截止：'+new Date(d.latestExpiry).toLocaleString()+'。':'')+(d.evaluatedAt!=null?' 核对时间：'+new Date(d.evaluatedAt).toLocaleString()+'。':'')+(d.revalidationFailed?' 官方备用校验失败，无法确认远端是否已经延期。':'')
        return '已检查，当前没有适用公告。'
      }
      const channelDiagnostic=()=>{
        const names={'github-raw':'GitHub Raw','github-api':'GitHub API',atomgit:'AtomGit 国内镜像',cdn:'jsDelivr CDN'}
        const attempts=data?.diagnostics?.attempts
        if(!Array.isArray(attempts)||!attempts.length)return null
        const states={network:'网络失败',timeout:'超时',http:'HTTP 错误',document:'格式或读取失败',stopped:'已停止'}
        const order=[...new Set([...attempts.map(a=>a.source).filter(key=>Object.hasOwn(names,key)),...Object.keys(names)])]
        return h('div',{'data-bd-note':''},order.map(key=>{const name=names[key],a=attempts.find(x=>x.source===key),cooldown=data?.diagnostics?.cooldowns?.[key];return name+'：'+(!a?(cooldown?'限流冷却，未发请求':'未尝试'):a.state==='ok'?'读取成功':a.state==='cancelled'?'已取得官方结果，取消等待':a.kind==='rate-limited'?(a.state==='skipped'?'限流冷却，未发请求':'限流'+(a.status?' HTTP '+a.status:''))+(a.retryAt?'，'+new Date(a.retryAt).toLocaleString()+' 后可重试':''):a.kind==='http'?'HTTP '+(a.status??'未知'):(states[a.kind]||'失败'))}).join(' · '))
      }
      // A quiet, explicitly invoked check remains available even when the
      // notice card is hidden. No automatic error banner or new polling.
      if(!rows.length)return h('div',{'data-bd-announcement-check':''},
        h('button',{type:'button',disabled:pending,onClick:checkNow},pending?'检查公告…':'检查公告'),
        manualChecked?h('div',{'data-bd-note':'',role:'status'},diagnostic(),!pending?channelDiagnostic():null):null)
      const dateLabel=value=>value?new Date(value).toLocaleString():null
      return h('section',{'data-bd-developer-announcements':'','aria-label':'开发者公告'},
        h('div',{'data-bd-announcement-header':''},
          h('div',{'data-bd-announcement-heading':''},'开发者公告',h('span',{'data-bd-announcement-count':''},rows.length+' 条')),
          h('button',{type:'button','data-bd-announcement-refresh':'',disabled:pending,onClick:checkNow},pending?'正在刷新…':'刷新公告')),
        manualChecked?h('div',{'data-bd-note':'',role:'status'},diagnostic(),!pending?channelDiagnostic():null):null,
        data.state==='stale'?h('div',{'data-bd-note':''},(data.diagnostics?.source==='atomgit'?'正在显示 AtomGit 国内镜像的未到期临时公告，内容可能滞后。':data.diagnostics?.source==='cdn'?'正在显示备用 CDN 的未到期临时公告，内容可能滞后。':'暂时无法获取最新公告，以下为本次运行的最近有效记录。')+(data.checkedAt!=null?' 最后更新：'+new Date(data.checkedAt).toLocaleString():'')):null,
        ...rows.map(row=>h('details',{key:row.id,'data-bd-announcement-card':row.severity,open:row.severity==='urgent'||undefined},
          h('summary',null,h('span',{'data-bd-announcement-severity':''},row.severity==='urgent'?'紧急':row.severity==='warning'?'提醒':'通知'),h('span',null,row.title)),
          h('div',{'data-bd-announcement-content':''},
            h('div',{'data-bd-announcement-body':''},row.body),
            row.publishedAt||row.expiresAt?h('div',{'data-bd-announcement-meta':''},row.publishedAt?h('span',null,'发布：'+dateLabel(row.publishedAt)):null,row.expiresAt?h('span',null,'有效至：'+dateLabel(row.expiresAt)):null):null,
            row.detailUrl?h('a',{'data-bd-announcement-link':'',href:row.detailUrl,target:'_blank',rel:'noopener noreferrer'},'查看详细说明 ↗'):null))))
    }

    /* ────────────── 设置页正文 ────────────── */

    function Panel() {
      const announcementPageRef=React.useRef(null)
      const [st, setSt, fails, maintenance, setMaintenance, statusAuthFailure] = useStatus(5000)
      const wasOn=React.useRef(false)
      const showPauseCompletion=React.useRef(false)
      React.useEffect(()=>{
        if(st?.config?.masterEnabled!==false){if(st?.config?.masterEnabled===true)wasOn.current=true;showPauseCompletion.current=false}
      },[st?.config?.masterEnabled])
      const [busy, setBusy] = React.useState('')
      const [pendingIdentity,setPendingIdentity]=React.useState(null)
      const pendingRestoreUid=st?.account?.restoreReview?st.account.pendingUid:''
      React.useEffect(()=>{let live=true;setPendingIdentity(null);if(pendingRestoreUid)void jpost('/account/pending-identity',{uid:pendingRestoreUid}).then(p=>{if(live&&p?.ok===true&&p.uid===pendingRestoreUid)setPendingIdentity(p)}).catch(()=>{});return()=>{live=false}},[pendingRestoreUid])
      const [msg, setMsg] = React.useState('')
      const [manageError, setManageError] = React.useState('')
      const [manageBrowser,setManageBrowser] = React.useState(null)
      const [launchAuthMode,setBrowserAuthMode] = React.useState('')
      // UI hints only. Actual opening always uses the current authenticated /open reply.
      const browserAuthMode=launchAuthMode||st?.managementBrowserAuthMode||'pairing-or-direct'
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
      const [upgradeConfirm,setUpgradeConfirm]=React.useState(null)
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
      const upgradeLocked=upgradeState?.reason==='dshm-result-unknown'||upgradeActive||upgradeState?.phase==='restart-required'||busy==='upgrade'||!!upgradeConnection||!upgradeState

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
          if(typeof raw!=='string'||raw.length>8192)return 'unavailable'
          const login=new URL(raw)
          // Do not rewrite a credential for another authority, accept extra
          // query parameters, or forward it to a custom/plugin route.
          if(login.origin!==origin||login.pathname!=='/'||login.username||login.password||login.hash||login.searchParams.getAll('token').length!==1||!login.searchParams.get('token')||Array.from(login.searchParams.keys()).length!==1)return 'invalid'
          if(fragment)login.hash=fragment // presentation only, not a new token endpoint
          openExternalManagementLink(login.href)
          return 'opened'
        }catch(e) {return e?.code==='host-pairing-unavailable'?'unsupported':e?.code==='host-login-denied'?'denied':'unavailable'} // never surface a credential-bearing exception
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
      // The Desktop main frame is never replaced by a plugin HTTP page.
      const onOpenManage = async (tab = '', anchor = '', inside = false, browserAlreadyLoggedIn = false) => {
        if(manageOpenAbort.current)return
        const controller=new AbortController();manageOpenAbort.current=controller;setManageOpening(true)
        let timeout=setTimeout(()=>controller.abort(),12000)
        let launchEvidence=''
        setManageError('');setPairResult('');setManageNotice('')
        try {
          const safeTab = ['firststart', 'models', 'home', 'life', 'life-agent'].includes(tab) ? tab : ''
          const safeAnchor=safeTab==='firststart'&&anchor==='fs-deps-card'?'fs-deps-card':safeTab==='life-agent'&&anchor==='life-now-settings'?'life-now-settings':''
          const protocol=String(window.location?.protocol||'')
          const desktop=protocol==='dsh-app:'&&window.location?.host==='app'
          if (!desktop&&!/^https?:$/i.test(protocol))
            throw new Error('当前不是受支持的 DSH Desktop 或 HTTP(S) 登录/配对页面')
          if(desktop&&inside)throw Error('DSH 原生主页面不支持安全的管理中心顶层导航，请使用独立浏览器')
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
            // Use exactly the regular launcher contract for the pace shortcut.
            // A host need not echo a UI fragment to establish browser access.
            const pace=safeTab==='life-agent'&&safeAnchor==='life-now-settings'
            const launcherTarget=pace?'/api/bili-duty/manage':target
            const result=await jpost('/open',{what:'manage',tab:pace?'':safeTab,anchor:pace?'':safeAnchor,external:true,browserProbe:!browserAlreadyLoggedIn},controller.signal)
            controller.signal.throwIfAborted()
            const external=new URL(result.url)
            if(result.ok!==true||result.openIn!=='external-browser'||result.path!==launcherTarget||!['http:','https:'].includes(external.protocol)||!['127.0.0.1','localhost','[::1]'].includes(external.hostname)||external.username||external.password||external.pathname+external.search+external.hash!==launcherTarget.replace('/manage','/browser'))throw Error('未取得可信本机浏览器入口')
            if(pace){external.searchParams.set('tab',safeTab);external.hash=safeAnchor}
            pairAbort.current?.abort();setPairCode('');setPairResult('');setManageBrowser({origin:external.origin,tab:safeTab,anchor:safeAnchor})
            const authMode=result.authMode||'pairing-or-direct'
            setBrowserAuthMode(authMode)
            const nextSettingsNotice='请在当前客户端的设置 → 桌面设置 → 浏览器访问，启用本机浏览器访问后重试打开管理中心。若自动登录不可用，可使用宿主提供的本机登录链接登录后重试。无需八位配对码。'
            if(browserAlreadyLoggedIn){
              openExternalManagementLink(new URL(target,external.origin).href)
              setManageNotice('已请求浏览器打开管理中心；访问是否成功由宿主认证决定。');return
            }
            // Browser first: the existing cookie is only visible to that browser.
            // Official login stays at the Host root; an index handoff may reuse the same tab.
            const probeId=typeof result.probeId==='string'&&/^[a-f0-9-]{36}$/i.test(result.probeId)?result.probeId:''
            if(probeId){external.searchParams.set('probe',probeId);external.searchParams.set('hold','1')}
            // Every authority probes actual browser access first. Older hosts
            // may already allow the request and have no alpha pairing RPC.
            const handoffFragment=()=>{
              const fragment=new URLSearchParams({ 'dafeiyu-manage':'1',probe:probeId })
              if(safeTab)fragment.set('tab',safeTab)
              if(safeAnchor)fragment.set('anchor',safeAnchor)
              return fragment.toString()
            }
            let direct=false,rootGuideSubmitted=false
            let loginFailure=''
            const hostLogin=async({plainRoot=false}={})=>{
              // NEXT's own renderer can dispatch external links, unlike a Host
              // child process that may not be in the interactive Windows session.
              // Use only the existing owner-authorized official RPC, and only
              // after the Profile gate. No credential-bearing plugin response.
              if(authMode==='desktop-settings'||result.hostLoginAvailable===false){
                if(authMode==='desktop-settings'&&!['reachable','needs-login'].includes(result.browserAccess)){loginFailure='无法确认 Profile 浏览器访问权限';return 'unavailable'}
                const outcome=await tryOfficialBrowserLogin(external.origin,controller.signal,!plainRoot&&result.singleTab===true&&probeId?handoffFragment():undefined)
                controller.signal.throwIfAborted()
                if(outcome==='opened'){launchEvidence='官方客户端根登录已提交，尚未确认浏览器访问';return outcome}
                if(outcome==='denied'||outcome==='invalid'||result.hostLoginAvailable===false){loginFailure=outcome==='denied'?'官方客户端登录请求被拒绝':outcome==='invalid'?'官方客户端根登录网址与当前 Profile 不匹配':outcome==='unsupported'?'宿主未提供官方登录 RPC':'官方登录 RPC 未能提供可用入口';return 'unavailable'}
                // No usable client RPC; the public Host provider remains the
                // compatibility route. Never launch twice after client dispatch.
              }
              const openGuide=plainRoot&&authMode==='desktop-settings'&&!!probeId
              const opened=await jpost('/open',{what:'manage',external:true,hostLogin:true,tab:safeTab,anchor:safeAnchor,probeId,...(plainRoot?{plainRoot:true}:{}),...(openGuide?{openGuide:true}:{})},controller.signal)
              if(opened?.ok===true&&opened.submitted===true){rootGuideSubmitted=openGuide&&opened.guideSubmitted===true;launchEvidence='宿主系统浏览器启动已提交，尚未确认根网址访问';return 'opened'}
              loginFailure=({'official-login-unavailable':'宿主未提供官方根登录接口','browser-access-blocked':'Profile 浏览器访问被拒绝','browser-access-unconfirmed':'无法确认 Profile 浏览器访问权限','official-login-request-failed':'宿主生成官方登录网址失败','official-login-invalid-url':'宿主返回的根登录网址与当前 Profile 不匹配','official-entry-unavailable':'新 Token Provider 未提供官方登录地址','official-entry-request-failed':'新 Token Provider 登录入口收集失败','official-entry-invalid-url':'新 Token Provider 没有唯一可信的本机根登录地址','browser-launch-failed':'系统浏览器启动失败','browser-launch-unconfirmed':'Windows 启动器未返回 ShellExecute 提交回执','browser-launch-timeout':'系统浏览器启动超时'})[opened?.reason]||'宿主官方登录未能启动'
              return 'unavailable'
            }
            if(result.browserAccess==='blocked'&&authMode==='desktop-settings'){
              setManageError(nextSettingsNotice);setBrowserAuthExpanded(true);setManageNotice(nextSettingsNotice);return
            }
            if(result.browserAccess==='blocked'&&authMode==='host-launch'){
              const opened=await hostLogin()
              setBrowserAuthExpanded(true)
              if(opened!=='opened')setManageError('宿主官方登录未启动，请检查浏览器访问权限。')
              setManageNotice(opened==='opened'?'已请求宿主打开官方登录链接。登录后请再次打开管理中心。':'宿主官方浏览器登录未能启动，请检查系统默认浏览器及 DSH 登录。')
              return
            }
            // Some official Host versions require the root token exchange even to load the
            // anonymous guide. In that case there is no script to report 401.
            // Start the existing official login once, then wait for real owner HTML.
            const preferRoot=(result.rootLoginFirst===true||authMode==='desktop-settings')&&['reachable','needs-login'].includes(result.browserAccess)
            // When the official index hook is installed, navigate only the
            // browser tab that actually visits the Host root. The 303 redirect
            // retains the presentation-only fragment; the guide in that tab
            // still checks real owner HTML. Without the hook keep the existing
            // separate clean guide as a compatibility fallback.
            const plainRoot=preferRoot&&!(result.singleTab===true&&probeId)
            const rootFirst=preferRoot||(['desktop-settings','host-launch'].includes(authMode)&&result.browserAccess==='needs-login')
            if(rootFirst){
              const opened=await hostLogin({plainRoot})
              controller.signal.throwIfAborted()
              if(opened!=='opened'){setManageError((loginFailure||'宿主官方浏览器登录未能启动')+'；请检查当前 Profile 的浏览器访问开关，或从宿主已登录网页版进入。');setBrowserAuthExpanded(true);setManageNotice(authMode==='desktop-settings'?nextSettingsNotice:'宿主官方浏览器登录未能启动，请检查系统默认浏览器及 DSH 登录。');return}
              direct=rootGuideSubmitted||(!plainRoot&&result.singleTab===true&&!!probeId)
              setManageNotice((launchEvidence||'已请求宿主打开官方登录链接')+'，正在等待实际管理页面回执…')
              if(!probeId){setBrowserAuthExpanded(true);return}
              // No index hook: retain a clean browser guide as the fallback.
              // It uses its own cookie and never receives the root token.
              if(!direct){external.searchParams.set('hold',plainRoot?'1':'single');openExternalManagementLink(external.href);direct=true}
            }else{
              openExternalManagementLink(external.href)
              setManageNotice('正在检查浏览器访问权限…')
            }
            let browserReportedNeedsLogin=false
            if(probeId){
              clearTimeout(timeout);timeout=setTimeout(()=>controller.abort(),60000)
              let state='unavailable'
              try{state=await waitForBrowserProbe(probeId,controller.signal)}catch{/* clean browser guide remains available */}
              controller.signal.throwIfAborted()
              browserReportedNeedsLogin=state==='needs-login'
              if(browserReportedNeedsLogin&&rootFirst&&direct&&!plainRoot)launchEvidence='根登录后管理页返回 HTTP 401，尚未确认认证'
              if(state==='needs-login'&&rootFirst){
                // The root exchange is already submitted; never issue a second token.
                try{state=await waitForBrowserProbe(probeId,controller.signal)}catch{state='unavailable'}
              }
              if(state==='needs-login'&&!direct&&!rootFirst){
                // An expired cookie on a known authority still uses the official
                // index handoff when supported. Do not open a third manager tab.
                const handoff=result.singleTab===true
                const loginResult=['host-launch','desktop-settings'].includes(authMode)?await hostLogin():await tryOfficialBrowserLogin(external.origin,controller.signal,handoff?handoffFragment():undefined)
                controller.signal.throwIfAborted()
                if(loginResult==='unsupported'){
                  setBrowserAuthMode('unavailable');setBrowserAuthExpanded(true);setManageError('宿主未提供可用的官方浏览器登录接口。')
                  setManageNotice('浏览器返回 HTTP 401，但当前 DSH 未提供官方配对接口。请检查宿主的浏览器访问设置；无需重新扫码 B站。')
                  return
                }
                if(loginResult==='opened'){
                  direct=handoff
                  setManageNotice('DSH 授权已打开，正在等待浏览器完成登录…')
                  try{state=await waitForBrowserProbe(probeId,controller.signal)}catch{state='unavailable'}
                }else state='unavailable'
              }
              controller.signal.throwIfAborted()
              if(state==='ready'||state==='ready-in-place'){
                // A first-probe owner response navigates the original tab.
                // After the root exchange, keep the existing last-open fallback.
                if(state==='ready'&&!direct)openExternalManagementLink(new URL(target,external.origin).href)
                setManageNotice('已打开大肥鱼管理中心。')
                return
              }
            }
            controller.signal.throwIfAborted()
            const rootEvidence=rootFirst&&direct&&!plainRoot?(browserReportedNeedsLogin?'根登录跳转后的管理页仍返回 HTTP 401；':'未收到根登录后管理页的回执，启动器成功不代表根网址已访问；'):''
            setManageError((loginFailure?loginFailure+'；':'')+(launchEvidence?launchEvidence+'；':'')+rootEvidence+'打开管理中心未获浏览器确认（授权未完成或访问被拒绝）。请检查当前 Profile 的浏览器访问开关及官方登录状态。');setBrowserAuthExpanded(true);setManageNotice(authMode==='desktop-settings'?nextSettingsNotice:authMode==='host-launch'?'尚未确认浏览器登录，请使用宿主官方登录并重试。':'浏览器访问尚未确认；如宿主提供配对，请按下方指引操作。')
          }else window.location.assign(insideTarget)
        } catch (e) {
          const message = '打开管理中心失败：' + (controller.signal.aborted?'请求已取消或超时'+(launchEvidence?'（'+launchEvidence+'；未收到有效管理页面回执）':''):String(e?.message || e)) +
            (tab==='life-agent'&&anchor==='life-now-settings'?'。可从已登录的 DSH 网页版打开管理中心，进入「鱼鱼正在做 → 生活节奏与整体方案」。本地模式进入「快速设置 → 选择整体生活方案」。':'。请在当前 DSH 内重新登录或重启；手机请检查配对，不要直接将电脑本机 DSH 端口暴露到公网。')
          setManageError(message);setBrowserAuthExpanded(true);say(message, 'warn')
        } finally {clearTimeout(timeout);manageOpenAbort.current=null;setManageOpening(false)}
      }


      // First-time authorization can start directly at the official Host root.
      // Derive it only from the authenticated, validated local /open response.
      const onOpenBrowserLogin = async () => {
        if(manageOpenAbort.current)return
        setManageError('')
        try {
          if(window.location?.protocol!=='dsh-app:'||window.location?.host!=='app')throw Error('请在本机 DSH 原生设置中打开登录页')
          const result=await jpost('/open',{what:'manage',external:true})
          const external=new URL(result.url)
          if(result.ok!==true||result.openIn!=='external-browser'||result.path!=='/api/bili-duty/manage'||!['http:','https:'].includes(external.protocol)||!['127.0.0.1','localhost','[::1]'].includes(external.hostname)||external.username||external.password||external.pathname!=='/api/bili-duty/browser'||external.search||external.hash)throw Error('未取得可信本机浏览器入口')
          setBrowserAuthMode(result.authMode||'pairing-or-direct')
          if(result.authMode==='desktop-settings'){await onOpenManage(manageBrowser?.tab||'',manageBrowser?.anchor||'');return}
          if(result.authMode==='host-launch'&&result.hostLoginAvailable!==false){
            const opened=await jpost('/open',{what:'manage',external:true,hostLogin:true})
            if(opened?.ok!==true||opened.submitted!==true)throw Error(result.authMode==='desktop-settings'?'宿主官方浏览器登录未能启动，请检查当前客户端桌面设置中的浏览器访问是否开启':'宿主官方浏览器登录未能启动')
            setManageNotice('已请求宿主打开官方登录链接，登录后请重新打开管理中心。');return
          }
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
        if(res.status===404)throw Object.assign(Error('当前宿主未提供浏览器配对接口'),{code:'host-pairing-unavailable'})
        if(method==='loginUrl'&&(res.status===401||res.status===403))throw Object.assign(Error('宿主拒绝原生登录权限或来源'),{code:'host-login-denied'})
        if(!res.ok)throw Error(({401:'DSH 原生会话未认证',403:'宿主拒绝当前主人权限或请求来源',503:'宿主认证服务暂不可用'})[res.status]||'宿主配对接口 HTTP '+res.status)
        if(!/application\/json/i.test(res.headers.get('content-type')||''))throw Error('宿主未返回配对 RPC 响应')
        const reply=await res.json()
        signal.throwIfAborted()
        if(reply?.type!=='server-response'||reply.rpcId!==rpcId||typeof reply.result?.ok!=='boolean')throw Error('宿主配对响应格式不匹配')
        if(reply.result.ok!==true){
          const reason=reply.result.error?.code
          if(method==='loginUrl'&&(reason==='remote-connection/owner-required'||reason==='remote-access/denied'))throw Object.assign(Error('宿主拒绝主人权限'),{code:'host-login-denied'})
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
          if(result.authMode==='desktop-settings'||result.authMode==='host-launch')throw Error('当前宿主使用自己的浏览器登录入口，无需八位配对码')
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
        browserAuthMode==='desktop-settings'?h('details',{'data-bd-note':'','data-bd-next-browser-guide':''},h('summary',{},'首次打开管理中心前'),h('div',{},'在设置 → 桌面设置 → 浏览器访问中开启本机浏览器访问，再点击「打开管理中心」。无需八位配对码。')):null,
        manageNotice?h('div',{'data-bd-note':'',role:'status'},manageNotice):null,
        pairResult?h('div',{'data-bd-msg':'','data-good':'',role:'status'},pairResult):null,
        manageError?h('div',{'data-bd-msg':'','data-warn':'',role:'alert'},manageError):null,
        h('button',{'data-bd-btn':'',type:'button','aria-expanded':browserAuthExpanded,onClick:()=>setBrowserAuthExpanded(v=>!v)},(browserAuthExpanded?'▾ ':'▸ ')+'浏览器授权与故障恢复'),
        h('div',{'data-bd-browser-recovery':'',hidden:!browserAuthExpanded},
        h('div',{'data-bd-note':''},browserAuthMode==='desktop-settings'?'在设置 → 桌面设置 → 浏览器访问中启用本机访问后，点击打开管理中心即可尝试自动登录；若不可用，再使用宿主官方登录链接。':browserAuthMode==='host-launch'?'当前宿主支持官方启动链接，无需八位配对码。':browserAuthMode==='unavailable'?'当前宿主未提供配对接口，请检查宿主浏览器访问设置。':'浏览器无法直接访问时，可打开 DSH 官方登录页。仅当宿主提供「配对此设备」时才需要配对。已能访问的浏览器无需重复授权。'),
        browserAuthMode==='unavailable'?null:h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'',type:'button',disabled:manageOpening,onClick:onOpenBrowserLogin},'打开 DSH 官方登录页 ↗')),
        browserAuthMode==='pairing-or-direct'?h('div',{'data-bd-note':''},'看到八位配对码后，回到这里输入并批准（不用另一台设备）。'):null,
        browserAuthMode==='pairing-or-direct'?h('div',{'data-bd-row':''},h('input',{'data-bd-input':'','aria-label':'八位浏览器配对码',autoComplete:'off',spellCheck:false,value:pairCode,maxLength:16,placeholder:'如 ABCD EFGH',onChange:e=>{setPairCode(e.target.value);setPairResult('');setManageError('')}}),h('button',{'data-bd-btn':'','data-primary':'',disabled:pairBusy||!pairCode.trim(),onClick:approveBrowser},pairBusy?'正在核对…':'核对并批准浏览器登录')):null,
        h('div',{'data-bd-note':''},'登录成功后，点击「打开管理中心」。仅批准自己的请求；授权后，浏览器也能访问完整的 DSH 功能，无需重新登录 B站。'),
        h('div',{'data-bd-row':''},h('button',{'data-bd-btn':'',disabled:manageOpening,onClick:()=>onOpenManage(manageBrowser?.tab||(st?.onboarding&&!(st.onboarding.welcomeCompleted??st.onboarding.completed)?'firststart':''),manageBrowser?.anchor||'',false,['desktop-settings','host-launch','unavailable'].includes(browserAuthMode))},['desktop-settings','host-launch','unavailable'].includes(browserAuthMode)?'已通过宿主登录，打开管理中心':'重新打开管理中心'),h('span',{'data-bd-note':''},'保留 DSH 原生主页面。')))):null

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
          if (Object.hasOwn(p,'masterEnabled') && (r.localVerified!==true||r.config?.masterEnabled!==p.masterEnabled)) throw new Error('总开关保存未确认，请刷新重试')
          if(Object.hasOwn(p,'masterEnabled'))showPauseCompletion.current=p.masterEnabled===false
          if (r.config) setSt((old) => ({ ...old, config: r.config, ...(Object.hasOwn(p,'masterEnabled')?{pauseStatus:r.pauseStatus||null}:{}) }))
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

      const onUpgrade = async (approvedTarget) => {
        if(upgradeLocked||upgradePending.current||!newVer||npmUpdateState.status!=='available')return
        const promotes=npmUpdateState.requiresConfirmation===true
        if(promotes&&approvedTarget!==newVer){setUpgradeConfirm({target:newVer,current:npmUpdateState.current||st?.version||'?'});return}
        setUpgradeConfirm(null)
        upgradePending.current=true;upgradeEpoch.current++
        setBusy('upgrade');setUpgradeConnection('')
        setUpgradeState({phase:'preparing',target:newVer,current:st?.version,completed:0})
        try {
          const r = await jpost('/upgrade', {source:newVerSource==='npm'?'npm':'github',expectedLatest:newVer,...(promotes?{confirmedTarget:newVer}:{})},AbortSignal.timeout(15000))
          if(r?.ok!==true){setUpgradeState({phase:'failed',target:newVer,error:r?.error||'后端未确认',completed:0});return}
          setUpgradeState(r)
        } catch (e) {setUpgradeState(old=>({...old,phase:'failed',error:'升级请求未获确认：'+String(e?.message||e)}));setUpgradeConnection('正在核对后端状态，请勿重复安装。')}
        finally {upgradePending.current=false;setBusy('')}
      }
      const upgradePanel=()=>{
        const u=upgradeState||{},phase=u.phase
        // A failed status read is not evidence that installation started. Keep
        // genuine in-progress/failure receipts visible, but never invent one.
        if(!phase||phase==='idle'||phase==='applied')return null
        const heading=({preparing:'准备更新',installing:'正在安装新版本',verifying:'正在核验安装版本','restart-required':'安装已核验 · 等待重启',failed:'更新未完成',idle:'版本更新'})[phase]||'版本更新'
        const reason=({ 'version-mismatch':'安装命令结束，但目标 Profile 的版本未达到目标；不会提示更新成功。','cli-exit':'DSH 安装命令失败，请检查 duty.log 或宿主插件管理。','release-age-policy':'DSH 的供应链发布时间策略尚不允许安装此版本。请等待允许安装的时间，或由维护者核验后通过宿主的受支持流程处理；不要关闭全局安全策略。','cli-launch-failed':'DSH 安装进程无法启动，请检查 duty.log 或使用当前宿主插件管理。','cli-unavailable':'无法安全启动 DSH CLI，请在宿主插件管理中更新。','restart-not-applied':'目标版本已安装，但本次仍加载旧版本；请完全退出 DSH（包括托盘）再启动。','interrupted':'上次升级未结算，请核对宿主插件管理后重试。','upgrade-error':'升级过程发生错误。','receipt-write-failed':'升级状态无法保存，请核对实际安装版本。','dshm-installer-unavailable':'鸿蒙宿主安装通道未就绪，请在 DSHM 插件页安装指定版本。','dshm-install-failed':'鸿蒙宿主报告安装失败，请核对 DSHM 插件页及宿主日志。','dshm-result-unknown':'鸿蒙宿主暂未返回安装结果，请保持应用运行并核对宿主状态，不要重复安装。'})[u.reason]
        return h('div',{'data-bd-upgrade':'',role:'status','aria-live':'polite',style:{marginTop:'10px',padding:'12px',border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.35))',borderRadius:'10px',display:'grid',gap:'8px'}},
          h('strong',null,heading),
          h('div',{'data-bd-note':''},'当前运行：v'+(u.current||st?.version||'?')+' · 目标：v'+(u.target||newVer||'?')+(u.profile?' · Profile: '+u.profile:'')),
          h('progress',{'aria-label':'版本更新阶段',max:3,value:u.completed||0,style:{width:'100%',height:'12px',accentColor:'var(--dsw-alias-text-accent,#369b79)'}}),
          h('div',{'data-bd-note':''},'准备 → 安装 → 核验（'+(u.completed||0)+'/3 阶段；不是下载百分比）'),
          h('div',{'data-bd-note':''},phase==='restart-required'?'已安装 v'+u.installed+'。请完全退出 DSH（包括托盘）后重新启动；重启后再次核验。':upgradeActive?'请保持 DSH 运行，安装耗时取决于网络。':u.error||reason||''),
          phase==='failed'?h('div',{'data-bd-note':''},'磁盘安装版本：'+(u.installed?'v'+u.installed:'未核验')+(u.exitCode!==null&&u.exitCode!==undefined?' · 退出码：'+u.exitCode:'')):null,
          upgradeConnection?h('div',{'data-bd-msg':'','data-warn':''},upgradeConnection):null,
          phase==='failed'&&!upgradeConnection&&u.reason!=='dshm-result-unknown'?h('div',{'data-bd-row':''},h('button',{type:'button','data-bd-btn':'',disabled:busy==='update'||upgradeLocked,onClick:onCheckUpdate},'重新检查版本')):null)
      }

      // A permanent, diagnosable npm version status. Opening settings performs
      // one query only; no background polling or automatic installation.
      const readNpmVersion = async ({fresh=false}={}) => {
        const r = await jget('/update?source=npm'+(fresh?'&refresh=1':''))
        const status=r?.ok===true&&r.source==='npm'?(r.blockedReason?'blocked':r.hasNew===true?'available':'current'):'error'
        setNpmUpdateState({status,latest:String(r?.latest||''),current:String(r?.current||''),registry:String(r?.registry||''),blockedReason:String(r?.blockedReason||''),requiresConfirmation:r?.requiresConfirmation===true,
          error:status==='error'?String(r?.error||'npm 版本查询失败'):''})
        setNewVerSource('npm');setNewVer(status==='available'?String(r.latest):'')
        return r
      }
      React.useEffect(() => {
        let alive=true
        jget('/update?source=npm').then(r=>{
          if(!alive)return
          const status=r?.ok===true&&r.source==='npm'?(r.blockedReason?'blocked':r.hasNew===true?'available':'current'):'error'
          setNpmUpdateState({status,latest:String(r?.latest||''),current:String(r?.current||''),registry:String(r?.registry||''),blockedReason:String(r?.blockedReason||''),requiresConfirmation:r?.requiresConfirmation===true,
            error:status==='error'?String(r?.error||'npm 版本查询失败'):''})
          setNewVerSource('npm');setNewVer(status==='available'?String(r.latest):'')
        }).catch(e=>alive&&setNpmUpdateState({status:'error',latest:'',current:'',error:String(e?.message||e)}))
        return ()=>{alive=false}
      }, [])

      const updateBlockedText=(r)=>r.blockedReason==='channel-mismatch'
        ?'当前运行 v'+(r.current||'?')+'，仓库 v'+(r.latest||'?')+' 属于不同发行通道。为保护记忆资料，不提供跨通道一键安装；开发版请使用本地开发包，切换通道前须停机备份并确认兼容性。'
        :'当前运行或仓库版本格式无法核验，不提供一键安装。'
      const onCheckUpdate = async () => {
        setUpgradeConfirm(null)
        setBusy('update')
        setNpmUpdateState(old=>({...old,status:'checking'}))
        try {
          const r=await readNpmVersion({fresh:true})
          if(r?.ok===true){
            say(r.blockedReason?updateBlockedText(r):r.hasNew===true?(r.requiresConfirmation?'正式版 v'+r.latest+' 已可用，先备份，再确认升级':'npm 发现新版本 v'+r.latest+'（当前 v'+r.current+'），可点红点更新'):
              (r.registry==='registry.npmmirror.com'?'国内 npm 镜像暂未发现更高版本（可能滞后）':'npm 当前没有比 v'+r.current+' 更高的正式版本'),r.hasNew===true||r.blockedReason?'warn':'good')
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
            a.blocked&&(!a.pendingUid||a.restoreReview)&&!a.restartRequired&&(!canResume||a.restoreReview)&&(st.venvReady||st.biliLoginReady)?h('button',{'data-bd-btn':'',disabled:!!busy||!!login,onClick:onLoginStart},'重新扫码登录'):null,
            !a.blocked&&st?.onboarding?.biliVerified!==true?h('button',{'data-bd-btn':'',disabled:!!busy,onClick:()=>recoverAccount('verify')},'验证 B站登录'):null,
            h('button',{'data-bd-btn':'',disabled:!!busy,onClick:()=>recoverAccount('refresh')},'刷新账号状态')),
          login?.qr?h('img',{src:login.qr,alt:'B站登录二维码',style:{width:'180px',maxWidth:'100%'}}):null,
          loginState?h('div',{'data-bd-note':'',role:'status',style:{color:loginTone==='warn'?'#c74351':undefined}},loginState):null,
          a.restartRequired?h('div',{'data-bd-note':''},'请完全退出并重新启动 DSH，再返回本页。重启不会自动解除授权冻结。'):null,
          a.blocked&&!st.venvReady&&!st.biliLoginReady?h('div',{'data-bd-note':''},'扫码需要主依赖就绪；已暂存的账号仍可尝试在线核验。'):null)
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

      if(st?.episodicBlocked===true){
        return h('div',{'data-bd-page':'','data-bd-sec':'',ref:announcementPageRef},h(EpisodicMigrationStatus,{receipt:st.episodicMigration,unavailable:fails>0}),h(DeveloperAnnouncements,{pageRef:announcementPageRef}))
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
        if(fails<3&&!statusAuthFailure)return h('div',{'data-bd-page':'',role:'status','aria-live':'polite',style:{padding:'24px 12px',display:'flex',alignItems:'center',justifyContent:'center'}},
          h('span',{'data-bd-migration-spin':'','aria-hidden':'true'}),h('span',{'data-bd-note':''},'正在读取设置…'))
        return h('div', { 'data-bd-page': '',ref:announcementPageRef },
          statusAuthFailure?h('div',{'data-bd-note':'',role:'status'},'设置接口认证未通过：'+statusAuthFailure+'。请完整退出并重启 DSH；若仍失败，请反馈此行诊断。无需重新登录 B站或清空配置。'):null,
          !statusAuthFailure?h('div', { 'data-bd-note': '' }, '读不到插件配置（已经试了 ' + fails + ' 次）。插件配置接口可能尚未挂载或插件启动失败；升级后若未重启 DSH，请先重启。'):null,
          fails >= 6 ? h('div', { 'data-bd-note': '' },
            '请核对安装版本与实际加载版本，勿反复重装或清空数据；仍失败请导出插件日志和 DSH 宿主的插件激活错误。详情见 ' +
            '%USERPROFILE%\\.dsh\\bili-duty\\duty.log，另请检查 DSH 宿主插件加载错误日志。') : null, browserRecovery({statusPending:true}),h(DeveloperAnnouncements,{pageRef:announcementPageRef}))
      }

      // Native settings remain reachable even before onboarding. The server and
      // management console still enforce account/model readiness and permission gates.
      const needsSetup=!!st?.onboarding&&!(st.onboarding.welcomeCompleted??st.onboarding.completed)
      const setupTab=needsSetup?'firststart':''
      const setupAnchor=needsSetup&&!st.venvReady&&!st.biliLoginReady?'fs-deps-card':''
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
                title:upgradeConnection?'暂时无法确认升级状态，正在重新连接。':npmUpdateState.status==='error'?npmUpdateState.error:'优先查询 npm 官方仓库，失败时使用国内镜像；手动更新前再次确认',
                style:{position:'relative',...(newVer?{color:'inherit',borderColor:'#d32f2f',fontWeight:'bold'}:{})}},
                upgradeActive||busy==='upgrade'?'正在更新…':upgradeState?.phase==='restart-required'?'等待重启 DSH':newVer?(npmUpdateState.requiresConfirmation?'升级到正式版 v':'更新至 v')+newVer:npmUpdateState.status==='checking'?'正在检查版本…':
                  npmUpdateState.status==='error'?'更新检查失败 · 重试':'检查更新',
                newVer&&!upgradeLocked?h('span',{title:'npm 检测到更高版本',style:{display:'inline-block',position:'absolute',right:'-5px',top:'-5px',
                  width:'11px',height:'11px',borderRadius:'50%',background:'#e53935',boxShadow:'0 0 0 2px white'}}):null),
              h('button',{type:'button','data-bd-btn':'','data-primary':'',disabled:manageOpening,onClick:()=>onOpenManage(setupTab,setupAnchor)},manageOpening?'正在打开…':'打开管理中心 ↗'))),
          upgradeConfirm?.target===newVer&&npmUpdateState.requiresConfirmation&&!upgradeActive?h('div',{'data-bd-upgrade':'','role':'group','aria-label':'确认升级正式版',style:{padding:'12px',border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.35))',borderRadius:'10px',display:'grid',gap:'8px'}},
            h('strong',null,'确认升级到正式版 v'+upgradeConfirm.target),
            h('div',{'data-bd-note':''},'当前开发版 v'+upgradeConfirm.current+'。请先暂停自主生活，在管理中心「数据备份」保存完整业务资料和独立人生记忆，并保留原资料。更新后需要重启；不支持直接降回旧开发版。'),
            h('div',{'data-bd-row':''},
              h('button',{type:'button','data-bd-btn':'',onClick:()=>setUpgradeConfirm(null)},'取消'),
              h('button',{type:'button','data-bd-btn':'',onClick:()=>onOpenManage('backup')},'前往数据备份 ↗'),
              h('button',{type:'button','data-bd-btn':'','data-primary':'',disabled:upgradeLocked,onClick:()=>onUpgrade(upgradeConfirm.target)},'已备份，确认升级'))):null,
          upgradePanel(),
          statusAuthFailure?h('div',{'data-bd-note':'',role:'status'},'设置接口认证未通过：'+statusAuthFailure+'。下方为上次读取的状态，尚未确认当前配置。'):null,
          upgradeConnection&&(!upgradeState?.phase||['idle','applied'].includes(upgradeState.phase))&&newVer?h('div',{'data-bd-note':'',role:'status'},'暂时无法确认升级状态，正在重新连接；确认后可更新。'):null,
          !fails&&!statusAuthFailure&&st.mainDependencyUpdate?.recommended===true?h('div',{'data-bd-sec':'',role:'status',style:{padding:'12px',borderRadius:'12px',border:'1px solid #d4a453'}},
            h('strong',null,st.installing?'正在更新主依赖':'升级后建议更新主依赖'),
            h('div',{'data-bd-note':''},'请核对主依赖实际运行状态。仅缺少历史安装回执不需要重装；修复不要求重新登录 B站或重做模型设置。'),
            h('button',{type:'button','data-bd-btn':'','data-primary':'',disabled:manageOpening,onClick:()=>onOpenManage('firststart','fs-deps-card')},st.installing?'查看更新进度 ↗':'前往更新主依赖 ↗')):null,
          h(EpisodicMigrationStatus,{receipt:st.episodicMigration,unavailable:fails>0}),
          h(DeveloperAnnouncements,{pageRef:announcementPageRef}),
          browserRecovery(),
          /Android/i.test(String(window.navigator?.userAgent||''))&&st.managementEngineMode!=='dsha-local-engine'?(st.managementEngineMode==='go-local-engine'?h('details',{'data-bd-sec':''},h('summary',{},'DSH Go：如何进入管理中心'),h('div',{'data-bd-note':''},'在 DSH Go 主界面打开左侧菜单，点击「新对话」左边的双向切换图标进入 DSH 网页版，再从网页左侧菜单点击底部头像 → 设置 → 大肥鱼 → 打开管理中心。'),h('img',{src:'/api/bili-duty/go-management-guide.jpg',alt:'三步进入大肥鱼管理中心',loading:'lazy',style:{width:'100%',maxWidth:'480px',height:'auto',display:'block'}})):h('details',{'data-bd-sec':''},h('summary',{},'手机端：如何进入管理中心'),h('div',{'data-bd-note':''},'在当前 DSH 网页工作台打开设置 → 大肥鱼 → 打开管理中心；如果已经在大肥鱼设置页，直接点击上方「打开管理中心」。不同客户端进入网页工作台的入口可能不同。'))):null,
          needsSetup?h('div',{'data-bd-note':'','role':'status'},window.location?.protocol==='dsh-app:'?'首次使用：点击打开管理中心，按所需能力完成逐步配置。仅用本地记忆无需 B站登录；平台功能须完成账号与模型验证。登录遇到问题时，展开浏览器授权与故障恢复。':'首次使用：请在管理中心按所需能力完成配置。平台功能须完成 B站账号与模型验证；本地记忆不要求 B站登录。'):null,
          window.location?.protocol!=='dsh-app:' && manageError ? h('div',{'data-bd-msg':'','data-warn':''},manageError) : null,
          st?.onboarding&&!needsSetup?h('div',{'data-bd-sec':'','data-bd-pace-review':''},
            h('strong',null,'升级后，建议复查生活节奏'),
            h('div',{'data-bd-note':''},'鱼鱼会在一轮里多次思考和查资料，普通生活预约可能更快用完。原设置已保留，请按用量调整每日上限和最短间隔。本地模式请点「选择整体生活方案」。提高上限可能增加模型费用。'),
            h('button',{type:'button','data-bd-btn':'',disabled:manageOpening,onClick:()=>onOpenManage('life-agent','life-now-settings')},'查看生活节奏与整体方案 ↗')):null,
          h('div',{'data-bd-feature-panel':'release','aria-label':'2.8.8 版本亮点'},
            h('div',{'data-bd-feature-heading':''},'✨ 2.8.8 · 自主想法、认知与技能学习'),
            h('div',{'data-bd-note':''},'让鱼鱼的想法、认知和学习参与真实生活。当前开发预览；2.8.7 正式版仅修复主会话情绪导致的业务备份失败。原有 B站功能和旧设置保留。升级请先备份。自主技能学习默认关闭，可在「鱼鱼的技能」预选取材来源和主会话权限。'),
            h('div',{'data-bd-281-intro':''},
              h('span',null,'💭 自主想法驱动行为 · 鱼鱼可以保留、接续、调整或放下想法，并据此选择后续行动'),
              h('span',null,'📚 认知系统 · 整理角色、作品与知识资料，区分已确认的认识和待核对的判断'),
              h('span',null,'🧭 自主技能学习（鱼鱼的技能） · 自己选题、查资料、练习、复盘或换题'),
              h('span',null,'📖 完整的生活流图 · 串联念头、选择、实际行动、回执及情绪变化'),
              h('span',null,'🖼️ 梗知识库和表情包管理重构 · 网络文化资料与表达素材分开管理，来源可核对'),
              h('span',null,'🗃️ 记忆容量扩充 · 核心经历上限从 3,200 提高到 16,000 条，逻辑快照上限 24 MiB，保留自然遗忘')),
            h('div',{'data-bd-note':''},'在管理中心「鱼鱼的技能」提出建议或暂停课题。两种模式单独授权，自主关注仍需另行开启。模型调用和联网搜索可能计费；跨日学习与长期大库运行仍待实机验收。'),
            h('details',{},h('summary',{},'从 2.8.6 升级时请留意'),
              h('div',{'data-bd-note':''},'沿用 DSH Go、DSHA、原生 Android 适配和原生宿主路线，旧 Headless 路线已退役。梗图评论仍受平台授权约束。评论、@ 逐类接收仍待实机验收。自动记忆开启且未确认结算时，暂缓插件主动压缩；DSH 自身策略不变。'))),
          h('div',{'data-bd-feature-panel':'core','aria-label':'大肥鱼核心能力'},
            h('div',{'data-bd-feature-heading':''},'🐳 大肥鱼的核心能力'),
            h('div',{'data-bd-281-intro':''},
              h('span',null,'🌱 自主生活与连续探索'),
              h('span',null,'🧠 可衰减的人生记忆与遗忘'),
              h('span',null,'💬 关系成长与自然交流'),
              h('span',null,'🎞️ 有证据的视频理解与互动'),
              h('span',null,'📖 行动日记与经历回忆'),
              h('span',null,'🛡️ 主人授权与安全边界'))),
          h('div',{'data-bd-note':'',style:{marginTop:'6px',...(newVer?{color:'inherit',fontWeight:600}:{})}},
            upgradeActive||upgradeState?.phase==='restart-required'?null:npmUpdateState.status==='available'?h('span',null,(npmUpdateState.requiresConfirmation?'同系列正式版 v'+newVer+' 已可用；先备份，再确认升级并重启 DSH。 ':'npm 发现新版本 v'+newVer+'；点击上方按钮更新并重启 DSH。 '),h('a',{href:'https://github.com/minedalang/dsh-dafeiyu-life/releases/tag/v'+encodeURIComponent(newVer),target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'},'查看 v'+newVer+' 版本更新说明 ↗')):
              npmUpdateState.status==='blocked'?updateBlockedText(npmUpdateState):
              npmUpdateState.status==='checking'?'正在查询 npm 仓库版本（不会自动更新）…':
              npmUpdateState.status==='error'?'npm 查询失败：'+npmUpdateState.error+'。请检查网络后手动重试。':
              (npmUpdateState.registry==='registry.npmmirror.com'?'国内 npm 镜像暂未发现更高版本（镜像可能滞后；本地 v':'npm 未发现更高正式版（本地 v')+(st.version||'?')+'；仓库 v'+(npmUpdateState.latest||'?')+'）。')),

        st.disasterOutcome&&st.disasterOutcome.verificationComplete!==true&&!st.disasterOutcome.acknowledged?h('div',{'data-bd-msg':'',role:'status'},
          h('strong',null,(st.disasterOutcome.scope==='memory'?'人生记忆回退':'灾难恢复')+' · '+({completed:'恢复完成',cancelled:'预约已取消',failed:'恢复未完成'})[st.disasterOutcome.status]),
          h('div',{'data-bd-note':''},st.disasterOutcome.status==='completed'?'恢复已结算，请在管理中心核验资料和运行条件后手动开启总开关。':st.disasterOutcome.status==='cancelled'?'预约已取消，运行条件满足后可手动开启总开关。':'请在管理中心查看失败原因，核验原资料及运行条件后再开启。'),
          h('button',{type:'button','data-bd-btn':'',onClick:()=>onOpenManage()},'查看恢复结果 ↗'),
          ['failed','cancelled'].includes(st.disasterOutcome.status)?h('button',{type:'button','data-bd-btn':'',disabled:!!busy,onClick:async()=>{try{const r=await jpost('/disaster-restore/acknowledge',{id:st.disasterOutcome.id});if(r?.ok)setSt(old=>old?.disasterOutcome?.id===st.disasterOutcome.id?({...old,disasterOutcome:{...old.disasterOutcome,acknowledged:true}}):old);else say(r?.error||'恢复提示尚不能关闭','warn')}catch(e){say(String(e?.message||e),'warn')}}},'已知悉 · 关闭提示'):null):null,

        /* ── 大肥鱼总开关：永久展示，不隐藏设置，不清除历史 ── */
        h('div', { 'data-bd-sec': '', style: {padding:'12px',border:'1px solid var(--dsw-alias-bg-layer-3,rgba(127,127,127,.24))',borderRadius:'12px'} },
          h(ToggleRow, {
            label: '🐳 大肥鱼总开关',
            disabled: st?.disasterPending===true||!!busy,
            note: st?.disasterPending===true?'恢复预约尚未结算，总开关锁定关闭；请在管理中心取消或等待恢复。':cfg.masterEnabled === false
              ? '已暂停：不再刷视频、发私信、发评论、同步动态或收藏。设置和历史保留。'
              : '运行中：下面各项功能仍分别受自己的开关控制；关闭总开关可一键暂停全部自动行为。',
            on: cfg.masterEnabled !== false,
            onChange: async (v) => {
              await patch({masterEnabled:v}, '大肥鱼总开关')
            },
          }),
          cfg.masterEnabled===false?h(MasterPauseStatus,{snapshot:fails>0?null:st.pauseStatus,showCompletion:showPauseCompletion.current||wasOn.current}):null
        ),

        /* ── 今天 ── */
        h('div', { 'data-bd-row': '' },
          h('span', { 'data-bd-badge': '' }, '环境' + (st.dshmBasic?' · 鸿蒙基础模式':st.installing ? '正在装' : st.mainDependencyUpdate?.recommended===true ? (st.venvReady?'已就绪 · 建议更新':'待更新／修复') : st.venvReady ? '已就绪' : '未装')),
          h('span', { 'data-bd-badge': '' }, st.loggedIn ? 'B站已登录' : 'B站未登录'),
            h('span', { 'data-bd-badge': '' }, 'v' + (st.version || '?')),
          h('span',{'data-bd-note':'',title:st.pluginBuild?.fingerprint||''},'启动时接收核心指纹：'+(st.pluginBuild?.fingerprint?.slice(0,16)||'未提供')),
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
          h('div',{'data-bd-note':''},'认知是基础能力。平台已接入时，可在管理中心按角色、作品与知识、网络文化查看来源、纠错和审核。'),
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
              h('div',{'data-bd-note':''},'提供方和模型留空时沿用默认设置。远程分镜可能保存在 DSH 附件库，调用可能计费。')):null,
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
          h('div', { 'data-bd-note':'' }, '鱼鱼自主决定是否探索公开主题，过去的选片次数不分配搜索位置。主人设定的核心兴趣请到管理中心 → 鱼鱼的想法 → 主人建议中调整。旧关键词配置只保留兼容读取，本页不再重复编辑。'),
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
            newVer ? h('button', { 'data-bd-btn': '', 'data-primary': '', disabled: upgradeLocked, onClick: onUpgrade }, (npmUpdateState.requiresConfirmation?'升级到正式版 v':'一键升级到 v') + newVer) : null,
            h('div', { 'data-bd-note': '' },
              st.dshmBasic?'可直接扫码、搜索与读取视频资料。完整 Python MCP 暂不可用。':!st.venvReady ? (st.installFailed ? '上次安装失败 → 到首次设置修复' : '主依赖未就绪 → 前往首次设置安装')
                : (st.loggedIn ? '已有 B站凭据，可在管理中心重新验证' : '环境好了 → 去管理中心登录 B站'))),
          h('div', { 'data-bd-note': '' }, '常规安装与登录在管理中心 → 快速设置；账号被冻结时可在本页安全恢复。'),
          h('div', { 'data-bd-note': '' }, '安装进度和主依赖日志集中在管理中心 → 首次设置，避免设置页重复显示。'),
          h('div', { 'data-bd-note': '' }, '如需重新登录，请前往大肥鱼管理中心 → 首次设置。')),
          (!st.dshmBasic && Array.isArray(st.missingDeps) && st.missingDeps.length)
            ? h('div', { 'data-bd-note': '' }, '还缺这几项：' + st.missingDeps.join(' / ') + '（qrcode = 画登录二维码用的）—— 前往管理中心 → 快速设置修复')
            : null,
          !st.dshmBasic&&st.venvRuntimeHealth?.ok===false ? h('div', { 'data-bd-note': '' },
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

        h('section', { 'data-bd-sec': '', 'data-bd-group': 'daily', 'data-bd-about': '', 'aria-label':'开源信息' },
          h('div', {'data-bd-about-block':'','data-bd-about-hero':''},
            h('h3', null, '开源信息'),
            h('p', null, '这不是一个只会发评论的机器人，而是一套让“大肥鱼”在 DSH 里持续生活的系统：后台出去看 B站，主 Session 作为她的家，重要经历、主人相处、朋友关系、梗和互动结果都能长期留下。'),
            h('p', {'data-bd-about-meta':''}, '项目包名：dsh-dafeiyu-life · 当前版本：v' + (st.version || '?') + '。B站只是她目前最完整的一块“生活场景”，不是整个项目的边界。'),
            h('div', {'data-bd-about-actions':''},
              st.feedback?.href && st.feedback.href.startsWith('https://vcnbh20kvei6.feishu.cn/share/base/form/shrcn1EWomrvBYyBNHubwKJDIBb?') ?
                h('a',{'data-bd-btn':'','data-bd-feedback':'',href:st.feedback.href,target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'},'问题反馈 ↗') : null,
              h('a', { 'data-bd-btn':'', href:'https://github.com/minedalang/dsh-dafeiyu-life', target:'_blank', rel:'noopener noreferrer' }, '项目仓库 ↗'),
              h('a', { 'data-bd-btn':'', href:'https://github.com/minedalang/dsh-dafeiyu-life/blob/main/THIRD_PARTY_NOTICES.md', target:'_blank', rel:'noopener noreferrer' }, '第三方声明 ↗'))),
          h('div', {'data-bd-about-author':''},
            h('div', {'data-bd-grow':''},
              h('h4', null, '作者的 B站主页'),
              h('p', null, '欢迎私信反馈 Bug 与改进建议。插件开发进展会第一时间发布在这个账号的动态中。')),
            h('a', { href:'https://space.bilibili.com/210228238', target:'_blank', rel:'noopener noreferrer', 'data-bd-author-link': '' }, '长条动物')),
          h('details', {'data-bd-about-support':''},
            h('summary',null,'支持项目',h('span',{'data-bd-support-caption':''},'如果你喜欢这个项目，欢迎支持项目的后续开发与维护。')),
            h('div',{'data-bd-support-body':''},
              h('img',{'data-bd-support-poster':'',src:SPONSOR_IMAGE,alt:'爱发电官方分享图：不是动物朋友',width:750,height:1032}),
              h('details',{'data-bd-scan':''},
                h('summary',null,'扫码不清晰？放大二维码'),
                h('div',{'data-bd-scan-window':''},h('img',{src:SPONSOR_IMAGE,alt:'放大的爱发电原始二维码',width:750,height:1032}))),
              h('a',{'data-bd-btn':'',href:SPONSOR_URL,target:'_blank',rel:'noopener noreferrer'},'前往爱发电 ↗'),
              h('a',{'data-bd-btn':'',href:'https://github.com/minedalang/dsh-dafeiyu-life/blob/dev/SUPPORTERS.md',target:'_blank',rel:'noopener noreferrer'},'同行者致谢 ↗'))),
          h('div', {'data-bd-about-block':''},
            h('h3', null, '开源来源与致谢'),
            h('p', null, '下面这些开源项目提供了直接的代码基础、第三方能力或重要的架构启发；本项目保留相应许可证和署名，并明确区分“直接衍生 / 内置代码 / 架构启发”。'),
            h('div', {'data-bd-credit-grid':''},
              h('div', {'data-bd-credit':'','data-bd-credit-tone':'upstream'},
                h('div', {'data-bd-credit-kind':''}, '直接上游 · MIT'),
                h('div', {'data-bd-credit-name':''}, 'c1overzz/dsh-bili-scroll'),
                h('p', null, '直接上游与代码血缘基础（MIT）。大肥鱼最初的 B站值班、报告与插件骨架来自这里。'),
                h('a', {'data-bd-btn':'',href:'https://github.com/c1overzz/dsh-bili-scroll', target:'_blank', rel:'noopener noreferrer' }, '打开上游仓库 ↗')),
              h('div', {'data-bd-credit':'','data-bd-credit-tone':'embedded'},
                h('div', {'data-bd-credit-kind':''}, '内置代码 · MIT'),
                h('div', {'data-bd-credit-name':''}, 'adoresever/bilibili-mcp · AGI_Ananas'),
                h('p', null, '内置 Python B站 MCP 的上游（MIT）。登录、视频、字幕、评论等底层能力在其基础上持续修改与加固。'),
                h('a', {'data-bd-btn':'',href:'https://github.com/adoresever/bilibili-mcp', target:'_blank', rel:'noopener noreferrer' }, '打开上游仓库 ↗')),
              h('div', {'data-bd-credit':'','data-bd-credit-tone':'memory'},
                h('div', {'data-bd-credit-kind':''}, '设计与部分实现 · MIT'),
                h('div', {'data-bd-credit-name':''}, 'Yuuyuko-uu/dsh-fish-memory'),
                h('p', null, '内置长期人格记忆的核心设计与部分实现来源（MIT）：按 Session 存储、淡忘、事实键、取代语义和相关召回。'),
                h('a', {'data-bd-btn':'',href:'https://github.com/Yuuyuko-uu/dsh-fish-memory', target:'_blank', rel:'noopener noreferrer' }, '打开上游仓库 ↗')),
              h('div', {'data-bd-credit':'','data-bd-credit-tone':'inspiration'},
                h('div', {'data-bd-credit-kind':''}, '架构启发'),
                h('div', {'data-bd-credit-name':''}, 'Yuuyuko-uu/dsh-bili-subagent'),
                h('p', null, '“AI 伙伴有一个长期的家，出去活动后再把经历带回来”的产品/架构思路给了重要启发；本项目没有把该仓库源码作为 vendor 代码打包。'),
                h('a', {'data-bd-btn':'',href:'https://github.com/Yuuyuko-uu/dsh-bili-subagent', target:'_blank', rel:'noopener noreferrer' }, '打开参考仓库 ↗')))),
          h('div', {'data-bd-about-block':'','data-bd-about-legal':''},
            h('p', null, '完整许可证、修改边界与第三方声明见仓库根目录 NOTICE.md、THIRD_PARTY_NOTICES.md、CONTRIBUTORS.md。感谢所有上游作者与社区贡献者。'),
            h('div', {'data-bd-about-actions':''},
              h('a', {'data-bd-btn':'',href:'https://github.com/minedalang/dsh-dafeiyu-life/blob/main/NOTICE.md',target:'_blank',rel:'noopener noreferrer'},'NOTICE ↗'),
              h('a', {'data-bd-btn':'',href:'https://github.com/minedalang/dsh-dafeiyu-life/blob/main/CONTRIBUTORS.md',target:'_blank',rel:'noopener noreferrer'},'贡献者 ↗'),
              h('a', {'data-bd-btn':'',href:'https://github.com/minedalang/dsh-dafeiyu-life/blob/main/LICENSE',target:'_blank',rel:'noopener noreferrer'},'MIT 许可证 ↗')))),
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

        // Official keyed icon slot; unsupported hosts keep their default gear.
        try{slots.inject('settings.section.icon',()=>slots.register({
          name:'settings.section.icon',id:'dafeiyu-life',
        },SettingsSectionIcon))}catch{/* optional host slot */}

        // Slot may not exist on older Desktop builds. Settings/manual binding
        // remain available independently; the host owns the row and its identity.
        try{slots.inject('sidebar.workspaces.session.menu.item',()=>slots.register({
          name:'sidebar.workspaces.session.menu.item',id:'dafeiyu-life.bind-main-session',order:500,
        },BindMainSessionMenu))}catch{/* optional host slot */}

        // Optional keyed native view; missing host support leaves the original tool row.
        try{slots.inject('tool.call.toolview',()=>slots.register({
          name:'tool.call.toolview',key:'dafeiyu_share_observation',
        },ObservationShareToolRow))}catch{/* optional host slot */}
        try{slots.inject('tool.call.toolview',()=>slots.register({
          name:'tool.call.toolview',key:'dafeiyu_share_sticker',
        },props=>h(ObservationShareToolRow,{...props,sticker:true})))}catch{/* optional host slot */}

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
