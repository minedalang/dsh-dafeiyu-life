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
    const WECHAT_IMAGE = 'data:image/webp;base64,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'
    const ALIPAY_IMAGE = 'data:image/webp;base64,UklGRibOAABXRUJQVlA4WAoAAAAgAAAA6wQAYQcASUNDUMgBAAAAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADZWUDggOMwAAJB0BZ0BKuwEYgc+bTSWSKQlv6EjkLoL8A2JZ27762x8ltuMLHrVfKSM2di/2XX93jdzFQxj2eGpEwfXkAdM7y8f+nqk01CV/v/5peNvJPs37T/g/2t/tn7w/PVyD26+Gfv/6O/sf7jfg9/X/5HnF8P/x/+n58HJf+t/un+N/bL53f3//E/2f+6fsl9Mv6V/cP9B/fP3/+gX9PP+f/bv8X7dP7Ze7j/Ff9P9gP978A/6F/eP2p/4Pw6/7D9pf+P8UP6p/tv27+CH+m/7X/++u////d8/en2Sv3u9Nf90///8yH9d/2v7af+75Uv2I//3+3/+ewr/S/9B/SP8V+rv9f/3X9H/2/6d+k/xv+B/yf7Of2z/df4H/0eO97K9mf8B/6/9h///1m8afwA/ET4pfXf5nml/NvuF99/w/7I/439jvxp/Y/4P8Q/w/9z/2/+V/8H21/IL+afy3+5flJ/g/3p/EGBm4I94Pp/+a/tv+d/0n98+b/7z/J/g3+////+nf3f/R/+D3Av6X/T/9T/dP8D/uv8b/////9+f8f+xf3f7////8JH43/rewN/K/6r/rf8V/mP1A+qz/F/2P+c/v3+5/of///4f03/dP9p/7v9H8Df9D/oP+r/qH+V/Zv56/aZ++HsiftF//x/ZEREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREPd6KKrFIlPLCgMvpaGKYfxhroNsnXTn+QiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIdUXCl/UlFDDuvbRxgFeTnLC38hEREREREREREREREREREREREREREREREREREREREREObX831vE4fI/dhB9GORwEqGAjM8kA2Uxrteh4vAGpP6CoTmQnOCseoL/aUA0zkCe0au7ajk0LGX0g7fI/UyHumDoW23QbZOunP8hEREREREREREREREREREOlJKb/HB4jx1VOdHISaAE1wz/zKy6J/WEOTK8ZnZWhIfLGQyO9F4dHH+mApno89n9wNeGdJka3E2650XqkZHQmYvi2/r4kqby75150Bmp/Xw5dTQAfexweAtEp3ZOunP8hERERERERERERERERERERDpSnopAim7KBZGOotLzD7/h0rHaTF+1KwpxeTLBJSLl7YwsAoJ7CXiZ+nFd7oLGMgcgkLXdfH6hlu3iaMWK2pXy/lycsIsdMZjy63FducWe2DLoy/qON/kNs0Ja7HvCzficVXZOunP8hERERERERERERERERERERDpQjdE8F/hHo/C85Agjo0wwLz2yyUteBQDs0zXJ85uz0iEZOTLf+sQ2Htwg0t1sZ+cVOVM4jSJFVVRXPctg/VOu7fZLSwOT4+fXR1dcQW2iSVMdHE7n0H33YDGNdOf5CIiIiIiIiIiIiIiIiIiIiIiIh0mJ2yfzyLv+hUBo40y53nyzyQoCudAuYJwzMKhF/BNJlslT7VWZst/vUlZb3W2ZRJc4q2yrC+29/mGE5zp4TWYA1VXrmRTDcWLRW1sqAkgAU2F+ctQQ8jjc/8KuQ66c/yEREREREREREREREREREREREOkxLh4cZ/s8/MajhR/yk1b4MwhUJBlaV6S89UwqMO8KK0Jls+1gk6qt/+MLqk9rSe0HoOwYF6c63+tXO1xD/TV1orALRhTbZDcfhhLxkbF3ZOunP8hERERERERERERERERERERDpMZNMNbPpcazHxyVnzt8vtQLaci3L/TnHheBGz1xGIt/f5Q0hF4Rq3/4LP7zTeF/+ma5H18kpwL2SbTi70rk7CgdanQelwygkjeaMMZn11ebdWiLm9QYlmSvPlzSD2E2IKebxKy8wTfMl6ToH5VVVVVVVVVVVVVVVVVVVVVVVVQjhMyA0/UIrGeGg4TEyTmnNAGafOszXCWPP+AZLDzNYJCcVwRsH8kAETbwD/pg/6WZEREREREREREREREREREREREREREREqZ6+s9891tsvrFzx6l1/pMf5V+b8iIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiJoml5iGh9qBtSyIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIiIh6N4WuLql2jCp5YUBl9YuePUu0YVPLCgMvrFzx6l2jCp5YUBl9YuePUu0YVPLCgMvrFzx6l2jCp5YUBl9YuePUu0YVPLCgMvrFzx6l2jCp5YUBl9YuePUu0YVPLCgMv1rNdZE/xUXsSjmfdO1ooai/uE5/hqiD8+eE1QKI7XcMQ0Ld+5qIdWdIQ0sof3Cf4bZOunP8hEREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREREOZAdG6FJfhZhW7I1UZFJNFnbE6kL+v+qi5nrbVuhMgtQiICU4pKUyj1twUAu0jPsaE7LQ/6N25ARMfD2wtxT3XRX/DQE3g/Eaxc8epdovpwOu87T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'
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
[data-bd-about] [data-bd-payment]{width:340px;max-width:100%;border:1px solid rgba(148,101,212,.35);border-radius:9px;box-sizing:border-box;}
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
              ...[['微信支付',WECHAT_IMAGE,1304,1777],['支付宝',ALIPAY_IMAGE,1260,1890]].map(([name,src,width,height])=>
                h('details',{key:name,'data-bd-payment':''},
                  h('summary',null,'查看'+name+'收款码'),
                  h('img',{'data-bd-support-poster':'',src,width,height,loading:'lazy',alt:name+'收款码'}))))),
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
