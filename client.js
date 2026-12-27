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
    // Local copy of assets/sponsor/afdian.jpg: the native client is a single self-registering script.
    // No third-party image request or additional Host route is needed.
    const SPONSOR_IMAGE = 'data:image/jpeg;base64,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v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+I3rS+0pXvm+JzQ3rVO0prvneI3rVO0prvneI93/1/x/ZzPxdL960vtKV75viN60vtKV75vic0N61TtKa753iN61TtKa753iPd/wDX/H9nM/F0v3rS+0pXvm+J8piu0eVhLGjVOWRjeapFav8Aac1d61TtKa753ifxapUnJo6ozKp74zvE+x/6fxntv/j+zmfiuri7j7blrUeZkaJUGR6q5uyxjeSa+/kUurFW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'
    const SPONSOR_URL = 'https://ifdian.net/a/minedalang'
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
[data-bd-about] [data-bd-scan-window] img{position:absolute;width:357.142857%;max-width:none;height:auto;left:-128.571429%;top:-257.142857%;}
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
          h('span', { 'data-bd-badge': '' }, '环境' + (st.installing ? '正在装' : st.mainDependencyUpdate?.recommended===true ? (st.venvReady?'已就绪 · 建议更新':'待更新／修复') : st.venvReady ? '已就绪' : '未装')),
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
            h('summary',null,'支持项目 · 爱发电',h('span',{'data-bd-support-caption':''},'如果你喜欢大肥鱼，欢迎自愿支持后续开发。')),
            h('div',{'data-bd-support-body':''},
              h('img',{'data-bd-support-poster':'',src:SPONSOR_IMAGE,alt:'爱发电官方分享图：不是动物朋友',width:750,height:1032}),
              h('details',{'data-bd-scan':''},
                h('summary',null,'扫码不清晰？放大二维码'),
                h('div',{'data-bd-scan-window':''},h('img',{src:SPONSOR_IMAGE,alt:'放大的爱发电原始二维码',width:750,height:1032}))),
              h('a',{'data-bd-btn':'',href:SPONSOR_URL,target:'_blank',rel:'noopener noreferrer'},'前往爱发电 ↗'),
              h('p',null,'赞助完全自愿，不影响任何功能与使用权限。'))),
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
