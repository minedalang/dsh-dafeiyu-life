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
    // Some embedded views omit the image menu. Use the same visible link on
    // touch release only if the browser did not take over the gesture.
    const sponsorTouch = {
      onPointerDown(e){
        const img=e.currentTarget
        img.sponsorHold=e.pointerType==='touch'&&e.isPrimary?
          {id:e.pointerId,at:e.timeStamp,x:e.clientX,y:e.clientY}:null
      },
      onPointerMove(e){
        const img=e.currentTarget,p=img.sponsorHold
        if(p&&Math.hypot(e.clientX-p.x,e.clientY-p.y)>10)img.sponsorHold=null
      },
      onPointerCancel(e){e.currentTarget.sponsorHold=null},
      onPointerLeave(e){e.currentTarget.sponsorHold=null},
      onContextMenu(e){e.currentTarget.sponsorHold=null},
      onPointerUp(e){
        const img=e.currentTarget,p=img.sponsorHold
        img.sponsorHold=null
        if(p&&p.id===e.pointerId&&e.timeStamp-p.at>=600&&Math.hypot(e.clientX-p.x,e.clientY-p.y)<=10)
          img.closest('[data-bd-support-body]')?.querySelector('a[download]')?.click()
      }
    }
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
[data-bd-page]{gap:10px;}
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
[data-bd-feature-panel="release"] details details{margin-top:8px}
[data-bd-feature-panel="release"] [data-bd-281-intro] span{max-width:100%;overflow-wrap:anywhere}
[data-bd-master]{border-block:1px solid rgba(125,140,150,.23);padding:6px 0}
[data-bd-master] [data-bd-grow]{display:flex;flex-wrap:wrap;align-items:baseline;gap:2px 10px}
[data-bd-master] [data-bd-note],[data-bd-build]{color:var(--dsw-alias-label-secondary,inherit)}
[data-bd-build]{display:flex;flex-wrap:wrap;gap:2px 12px;font-size:11px;line-height:1.45;font-variant-numeric:tabular-nums}
[data-bd-build] span{overflow-wrap:anywhere}
[data-bd-pace-review] summary,[data-bd-feature-panel="release"] summary{cursor:pointer;font-size:12px;line-height:1.6;margin:0}
[data-bd-pace-review][open] summary,[data-bd-pace-review][open] [data-bd-note]{margin-bottom:6px}
[data-bd-page] [data-bd-feature-panel]{margin-top:0;padding:8px 10px}
[data-bd-feature-panel="core"]{background:rgba(64,130,198,.09);border-color:rgba(64,130,198,.32)}
[data-bd-feature-panel="core"] [data-bd-281-intro]{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,148px),1fr));gap:4px 8px;margin-top:6px}
[data-bd-feature-panel="core"] [data-bd-281-intro] span{padding:0;border:none;background:none;color:var(--dsw-alias-label-secondary,inherit);font-size:12px}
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
[data-bd-pace-review]{color:var(--dsw-alias-label-primary,inherit)}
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
[data-bd-about] [data-bd-scan-window] img{position:absolute;width:236.5%;max-width:none;height:auto;left:-68.25%;top:-146.9%;}
[data-bd-about] [data-bd-support-body] img{pointer-events:auto;-webkit-touch-callout:default;-webkit-user-select:auto;user-select:auto;touch-action:auto;}
[data-bd-about] [data-bd-save-image]{font-size:13px;line-height:1.6;overflow-wrap:anywhere;}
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

    function Switch({ on, onChange, disabled, label }) {
      return h('button', {
        'data-bd-sw': '',...(label?{role:'switch','aria-label':label,'aria-checked':on}:{}),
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
        h(Switch, { on, onChange, disabled, label }))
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
          /* ── 大肥鱼总开关：永久展示，不隐藏设置，不清除历史 ── */
          h('div',{'data-bd-master':''},
            h(ToggleRow, {
              label: '🐳 大肥鱼总开关',
              disabled: st?.disasterPending===true||!!busy,
              note: st?.disasterPending===true?'恢复预约尚未结算，总开关锁定关闭；请在管理中心取消或等待恢复。':cfg.masterEnabled === false
                ? '已暂停：不再刷视频、发私信、发评论、同步动态或收藏。设置和历史保留。'
                : '运行中 · 关闭后暂停自动行为',
              on: cfg.masterEnabled !== false,
              onChange: async (v) => {
                await patch({masterEnabled:v}, '大肥鱼总开关')
              },
            }),
            cfg.masterEnabled===false?h(MasterPauseStatus,{snapshot:fails>0?null:st.pauseStatus,showCompletion:showPauseCompletion.current||wasOn.current}):null
          ),
          h('div',{'data-bd-build':''},
            h('span',{},st.dshmBasic?'鸿蒙基础模式':st.installing?'正在安装环境':st.mainDependencyUpdate?.recommended?'环境待更新':st.venvReady?'环境已就绪':'环境未装'),
            h('span',{},st.loggedIn?'B站已登录':'B站未登录'),
            h('span',{},'v'+(st.version||'?')),
            h('span',{title:st.pluginBuild?.fingerprint||'','aria-label':'启动时接收核心指纹：'+(st.pluginBuild?.fingerprint||'未提供')},'指纹 '+(st.pluginBuild?.fingerprint?.slice(0,12)||'未提供'))),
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
          st?.onboarding&&!needsSetup?h('details',{'data-bd-pace-review':''},
            h('summary',null,'升级后，建议复查生活节奏'),
            h('div',{'data-bd-note':''},'鱼鱼会在一轮里多次思考和查资料，普通生活预约可能更快用完。原设置已保留，请按用量调整每日上限和最短间隔。本地模式请点「选择整体生活方案」。提高上限可能增加模型费用。'),
            h('button',{type:'button','data-bd-btn':'',disabled:manageOpening,onClick:()=>onOpenManage('life-agent','life-now-settings')},'查看生活节奏与整体方案 ↗')):null,
          h('div',{'data-bd-feature-panel':'release','aria-label':'2.8.8 版本亮点'},
            h('details',{},h('summary',{'data-bd-feature-heading':''},'✨ 2.8.8 · 自主想法、认知与技能学习'),
            h('div',{'data-bd-note':''},'让鱼鱼的想法、认知和学习参与真实生活。当前开发预览；2.8.7 正式版仅修复主会话情绪导致的业务备份失败。原有 B站功能和旧设置保留。升级请先备份。自主技能学习默认关闭，可在「鱼鱼的技能」预选取材来源和主会话权限。'),
            h('div',{'data-bd-281-intro':''},
              h('span',null,'📱 移动端 UI 重做 · 从生活、成长、互动、管理四个入口直达常用功能，首页可看手账和即时想法'),
              h('span',null,'🌐 DSHM 鸿蒙客户端支持 · 可用基础读取，语义回忆和影音处理按宿主组件启用，签名设备仍待实测'),
              h('span',null,'💭 自主想法驱动行为 · 鱼鱼可以保留、接续、调整或放下想法，并据此选择后续行动'),
              h('span',null,'📚 认知系统 · 整理角色、作品与知识资料，区分已确认的认识和待核对的判断'),
              h('span',null,'🧭 自主技能学习（鱼鱼的技能） · 自己选题、查资料、练习、复盘或换题'),
              h('span',null,'📖 完整的生活流图 · 串联念头、选择、实际行动、回执及情绪变化'),
              h('span',null,'🖼️ 梗知识库和表情包管理重构 · 网络文化资料与表达素材分开管理，来源可核对'),
              h('span',null,'🗃️ 记忆容量扩充 · 核心经历上限从 3,200 提高到 16,000 条，逻辑快照上限 24 MiB，保留自然遗忘')),
            h('div',{'data-bd-note':''},'在管理中心「鱼鱼的技能」提出建议或暂停课题。两种模式单独授权，自主关注仍需另行开启。模型调用和联网搜索可能计费；跨日学习与长期大库运行仍待实机验收。'),
            h('details',{},h('summary',{},'从 2.8.6 升级时请留意'),
              h('div',{'data-bd-note':''},'沿用 DSH Go、DSHA、原生 Android 适配和原生宿主路线，旧 Headless 路线已退役。梗图评论仍受平台授权约束。评论、@ 逐类接收仍待实机验收。自动记忆开启且未确认结算时，暂缓插件主动压缩；DSH 自身策略不变。')))),
          h('div',{'data-bd-note':'',style:{marginTop:'0',...(newVer?{color:'inherit',fontWeight:600}:{})}},
            upgradeActive||upgradeState?.phase==='restart-required'?null:npmUpdateState.status==='available'?h('span',null,(npmUpdateState.requiresConfirmation?'同系列正式版 v'+newVer+' 已可用；先备份，再确认升级并重启 DSH。 ':'npm 发现新版本 v'+newVer+'；点击上方按钮更新并重启 DSH。 '),h('a',{href:'https://github.com/minedalang/dsh-dafeiyu-life/releases/tag/v'+encodeURIComponent(newVer),target:'_blank',rel:'noopener noreferrer',referrerPolicy:'no-referrer'},'查看 v'+newVer+' 版本更新说明 ↗')):
              npmUpdateState.status==='blocked'?updateBlockedText(npmUpdateState):
              npmUpdateState.status==='checking'?'正在查询 npm 仓库版本（不会自动更新）…':
              npmUpdateState.status==='error'?'npm 查询失败：'+npmUpdateState.error+'。请检查网络后手动重试。':
              (npmUpdateState.registry==='registry.npmmirror.com'?'国内 npm 镜像暂未发现更高版本（镜像可能滞后；本地 v':'npm 未发现更高正式版（本地 v')+(st.version||'?')+'；仓库 v'+(npmUpdateState.latest||'?')+'）。'),
          h('div',{'data-bd-feature-panel':'core','aria-label':'大肥鱼核心能力'},
            h('div',{'data-bd-feature-heading':''},'🐳 大肥鱼的核心能力'),
            h('div',{'data-bd-281-intro':''},
              h('span',null,'🌱 自主生活与连续探索'),
              h('span',null,'🧠 可衰减的人生记忆与遗忘'),
              h('span',null,'💬 关系成长与自然交流'),
              h('span',null,'🎞️ 有证据的视频理解与互动'),
              h('span',null,'📖 行动日记与经历回忆'),
              h('span',null,'🛡️ 主人授权与安全边界')))),

        st.disasterOutcome&&st.disasterOutcome.verificationComplete!==true&&!st.disasterOutcome.acknowledged?h('div',{'data-bd-msg':'',role:'status'},
          h('strong',null,(st.disasterOutcome.scope==='memory'?'人生记忆回退':'灾难恢复')+' · '+({completed:'恢复完成',cancelled:'预约已取消',failed:'恢复未完成'})[st.disasterOutcome.status]),
          h('div',{'data-bd-note':''},st.disasterOutcome.status==='completed'?'恢复已结算，请在管理中心核验资料和运行条件后手动开启总开关。':st.disasterOutcome.status==='cancelled'?'预约已取消，运行条件满足后可手动开启总开关。':'请在管理中心查看失败原因，核验原资料及运行条件后再开启。'),
          h('button',{type:'button','data-bd-btn':'',onClick:()=>onOpenManage()},'查看恢复结果 ↗'),
          ['failed','cancelled'].includes(st.disasterOutcome.status)?h('button',{type:'button','data-bd-btn':'',disabled:!!busy,onClick:async()=>{try{const r=await jpost('/disaster-restore/acknowledge',{id:st.disasterOutcome.id});if(r?.ok)setSt(old=>old?.disasterOutcome?.id===st.disasterOutcome.id?({...old,disasterOutcome:{...old.disasterOutcome,acknowledged:true}}):old);else say(r?.error||'恢复提示尚不能关闭','warn')}catch(e){say(String(e?.message||e),'warn')}}},'已知悉 · 关闭提示'):null):null,

          runNote ? h('div', { 'data-bd-msg': '', 'data-good': runNote.tone === 'good' ? '' : undefined,
            'data-warn': runNote.tone === 'warn' ? '' : undefined }, runNote.t) : null,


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
              h('img',{'data-bd-support-poster':'',...sponsorTouch,src:SPONSOR_IMAGE,alt:'爱发电官方分享图：不是动物朋友',width:1280,height:1760}),
              h('details',{'data-bd-scan':''},
                h('summary',null,'扫码不清晰？放大二维码'),
                h('div',{'data-bd-scan-window':''},h('img',{...sponsorTouch,src:SPONSOR_IMAGE,alt:'放大的爱发电原始二维码',width:1280,height:1760}))),
              h('div',{'data-bd-save-image':''},'长按图片可保存二维码。若未弹出菜单或下载提示，请点「保存原图」。'),
              h('a',{'data-bd-btn':'',href:SPONSOR_IMAGE,download:'afdian.webp'},'保存原图'),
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
