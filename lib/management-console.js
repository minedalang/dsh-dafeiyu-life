'use strict';
// No eval/innerHTML for user-supplied strings. Same-origin local console only.
(() => {
  // Pure draft-tracker contract is mirrored by the focused Node test helper; this stays inline for the classic script.
  const createSettingDraftTracker=()=>{
    const baselines=new WeakMap(),drafts=new Map();
    const snapshot=field=>field?.type==='checkbox'||field?.type==='radio'?{checked:field.checked===true}:
      field?.multiple&&field.selectedOptions?{values:[...field.selectedOptions].map(x=>String(x.value)).sort()}:{value:String(field?.value??'')};
    const key=value=>JSON.stringify(value);
    return {drafts,capture(field){if(!field||baselines.has(field))return false;baselines.set(field,snapshot(field));return true;},
      change(field,save,panel='当前页面'){if(!field||!save||!baselines.has(field))return false;const baseline=baselines.get(field);let row=drafts.get(save.id);
        if(key(snapshot(field))===key(baseline)){row?.fields?.delete(field);if(!row?.fields?.size)drafts.delete(save.id);}
        else{if(!row){row={panel,save,fields:new Set()};drafts.set(save.id,row);}row.fields.add(field);}return drafts.has(save.id);},
      saved(save){if(!save?.id||!drafts.has(save.id))return false;const row=drafts.get(save.id);for(const field of row?.fields||[])baselines.set(field,snapshot(field));drafts.delete(save.id);return true;},
      committed(field){if(!field)return false;baselines.set(field,snapshot(field));for(const [id,row] of drafts){if(row.fields.delete(field)&&!row.fields.size)drafts.delete(id);}return true;},
      discard(){for(const row of drafts.values())for(const field of row.fields){const prior=baselines.get(field);if(!prior)continue;if('checked' in prior)field.checked=prior.checked;else if('value' in prior)field.value=prior.value;else if(prior.values)for(const option of field.options)option.selected=prior.values.includes(option.value)}drafts.clear()},
      has:()=>drafts.size>0,clear:()=>drafts.clear()};
  };
  const API='/api/bili-duty';
  // Only an authenticated page served by a recognized mobile local engine may skip the
  // legacy Android UI restriction. All API requests still use host admission.
  const mobileViewOnly=typeof navigator!=='undefined'&&/Android/i.test(String(navigator.userAgent||''))&&document.documentElement?.dataset?.goLocalManagement!=='1'&&document.documentElement?.dataset?.androidLocalManagement!=='1'&&document.documentElement?.dataset?.dshaLocalManagement!=='1';
  const mobileLocal=()=>document.documentElement?.dataset?.goLocalManagement==='1'||document.documentElement?.dataset?.androidLocalManagement==='1'||document.documentElement?.dataset?.dshaLocalManagement==='1';
  const mobileDesktopHint='此项需要在运行 DSH 的电脑端管理中心完成；DSH Mobile 手机端目前仅供查看。';
  const mobileReadOnlySelector='[data-tab],[data-open-tab],[data-open-settings],[data-nav-tab],[data-memory-kind],[data-model-dialog-close],[data-model-dialog-open],#plugin-motion,#plugin-refresh,#headless-sync-refresh,#models-refresh,#life-growth-refresh,#memory-health-refresh,#fs-cap-refresh,#fs-foundation-status-refresh,#fs-guide-next,#fs-wizard-exit,#fs-wizard-back,#fs-wizard-launch,#fs-wizard-video,#management-nav-toggle,[data-favorite-tab],[data-favorite-remove],#management-nav-customize,#fs-browser-login-install,#fs-browser-login-start,#fs-browser-login-verify,#fs-browser-login-stop,#fs-browser-login-refresh,#polling-browser-login-install,#polling-browser-login-start,#polling-browser-login-verify,#polling-browser-login-stop,#polling-browser-login-refresh,#fs-native-receive-refresh,#polling-native-receive-refresh';
  const mobileButtonAllowed=button=>button.matches(mobileReadOnlySelector);
  const lockMobileControls=()=>{
    if(!mobileViewOnly)return;
    document.querySelectorAll('button').forEach(button=>{
      if(mobileButtonAllowed(button))return;
      if(!button.disabled)button.disabled=true;button.classList.add('mobile-locked');button.title=mobileDesktopHint;
      button.setAttribute('aria-label',(button.textContent||'操作').trim()+'（仅限电脑端）');
    });
    document.querySelectorAll('input,select,textarea').forEach(input=>{
      if(input.disabled)return;
      // Preserve text search and local-only filters where possible.
      if(input.matches('input[type="search"],#life-journal-filter'))return;
      input.disabled=true;input.classList.add('mobile-locked');input.title=mobileDesktopHint;
    });
  };

  const $=id=>document.getElementById(id);
  if(mobileLocal()){
    $('models-vision-mode').value='independent_dsh';
    $('models-vision-mode').querySelector('[value="independent_native"]').textContent='内置本地视觉（手机不推荐）';
    $('models-vision-mode').querySelector('[value="independent_dsh"]').textContent='DSH 远程视觉模型（推荐）';
    const choice=$('vision-route-choice'),usage=choice.parentElement.querySelector('.vision-usage-permissions');
    if(usage)usage.before(choice); // put the recommendation before permissions, including keyboard order
  }
  const node=(tag,text='',className='')=>{const e=document.createElement(tag);if(className)e.className=className;e.textContent=String(text??'');return e};
  const pill=(status)=>node('span',({pending:'待审核',approved:'已批准',rejected:'已拒绝'})[status]||status,'pill '+status);
  const add=(e,...items)=>{for(const x of items)if(x)e.appendChild(x);return e};
  const info=(x)=>node('p',x,'muted');
  // Persisted ISO timestamps are UTC instants. Render them consistently in
  // the viewer's local timezone; never display the UTC prefix as local time.
  // Date-only evidence has no verified time of day and must not become midnight.
  const formatLocalTime=value=>{
    const raw=String(value??'').trim();
    if(!raw)return '时间未记录';
    if(/^\d{4}-\d{2}-\d{2}$/.test(raw))return raw+' · 具体时刻未记录';
    const date=new Date(value);
    return Number.isFinite(date.getTime())?date.toLocaleString('zh-CN',{hour12:false}):'时间未记录';
  };
  const btn=(text,fn,kind='')=>{const b=node('button',text,kind);b.type='button';b.addEventListener('click',()=>run(fn));return b};
  let toastTimer=null,messageRevision=0,pendingRequests=0,embeddingPollTimer=null,localEmbeddingEnabled=false;
  let saveWriteCount=0,saveClickTarget=null,finishSettingsSave=()=>{};
  const message=(m,bad=false)=>{
    messageRevision++;const value=String(m||''),e=$('message'),toast=$('action-toast');
    e.textContent=value;e.style.color=bad?'var(--bad)':'var(--action)';
    const dialogStatus=document.querySelector('.model-config-dialog[open] [data-model-dialog-status]');if(dialogStatus){dialogStatus.textContent=value||'修改后请保存；连接测试使用已保存的模型。';dialogStatus.style.color=bad?'var(--bad)':'var(--muted)';}
    clearTimeout(toastTimer);
    if(!value){toast.hidden=true;return}
    toast.textContent=value;toast.dataset.tone=bad?'error':'success';toast.hidden=false;
    toastTimer=setTimeout(()=>{toast.hidden=true},bad?12000:5500);
  };
  // 统一为管理中心中的异步操作提供即时反馈；不掩盖具体模型/配额错误。
  const run=async(fn)=>{
    const focused=document.activeElement;
    const button=focused?.tagName==='BUTTON'&&!focused.disabled&&!focused.closest?.('#setup-tour')?focused:null;
    const saveIntent=saveClickTarget,saveWritesBefore=saveWriteCount;
    if(button){button.disabled=true;button.classList.add('is-busy');button.setAttribute('aria-busy','true')}
    message('正在处理，请稍候…');const pendingMessageRevision=messageRevision;
    try{await fn();finishSettingsSave(saveIntent,saveWriteCount>saveWritesBefore);if(messageRevision===pendingMessageRevision)message('操作已完成')}
    catch(e){message(e?.message||'操作失败',true)}
    finally{if(button){button.disabled=(mobileViewOnly&&!mobileButtonAllowed(button))||button.dataset.readinessDisabled==='true';button.classList.remove('is-busy');button.removeAttribute('aria-busy')}}
  };
  // Navigation owns its reads, not the user's transactions. A generation never
  // shares cached account/config data with another page or a later visit.
  const createPageReadScope=()=>{
    const controller=typeof AbortController==='function'?new AbortController():null;
    const reads=new Map(),queue=[],cleanups=new Set();let cancelled=false,inFlight=0;
    const check=()=>{if(cancelled){const e=Error('页面已切换');e.name='PageReadCancelled';throw e}};
    const pump=()=>{while(!cancelled&&inFlight<4&&queue.length){const task=queue.shift();inFlight++;Promise.resolve().then(()=>{check();return task.start()}).then(task.resolve,task.reject).finally(()=>{inFlight--;pump()})}};
    const scope={get cancelled(){return cancelled},signal:controller?.signal,check,loading:false,
      invalidate(){reads.clear()},
      onDispose(fn){if(cancelled)fn();else cleanups.add(fn)},
      cancel(){if(cancelled)return;cancelled=true;controller?.abort();reads.clear();for(const task of queue.splice(0)){try{check()}catch(e){task.reject(e)}}for(const fn of cleanups){try{fn()}catch{}}cleanups.clear()},
      read(path,start){check();const shared=['/config','/status?view=settings','/life-memory/status','/embedding/status','/life-agent/settings-v2','/autonomous-planner','/meme-learning'].includes(path);
        const previous=shared?reads.get(path):null;
        if(previous&&(!previous.at||Date.now()-previous.at<800))return previous.promise.then(data=>{check();return JSON.parse(JSON.stringify(data))});
        const entry={at:0,promise:null};const pending=new Promise((resolve,reject)=>{queue.push({start,resolve,reject});pump()});
        entry.promise=pending.then(data=>{check();entry.at=Date.now();return data},error=>{if(reads.get(path)===entry)reads.delete(path);throw error});
        if(shared)reads.set(path,entry);
        return entry.promise.then(data=>{check();return shared?JSON.parse(JSON.stringify(data)):data});
      }};
    return scope;
  };
  let navigationScope=null;
  const request=async(path,body,{background=false,pageScope=null,transport=false}={})=>{
    const lifeRoundPaths=['/life-agent/wake','/life-opportunities/reconsider','/life-agent/video-agent-test-run','/autonomous-planner/remind'];
    pageScope?.check();
    if(pageScope&&body===undefined&&!transport)return pageScope.read(path,()=>request(path,undefined,{background,pageScope,transport:true}));
    // Never cancel an already dispatched POST, even if a navigation read uses
    // a legacy read-only POST endpoint. User operations have no page scope.
    if(body!==undefined&&typeof navigationScope!=='undefined')navigationScope?.invalidate();
    const quiet=body===undefined&&(background||(['/main-session?directory=1','/main-session/sessions','/main-session/memory/neural/activation'].includes(path)||path.startsWith('/main-session/memory/neural/activation?')));
    // Security boundary is also server-side; this is a UX guard, not auth.
    if(mobileViewOnly&&body!==undefined&&!['/account/browser-login/start-qr','/account/browser-login/verify','/account/browser-login/recover','/account/browser-login/stop','/account/browser-login/install-browser'].includes(path))throw Error(mobileDesktopHint);
    const indicator=$('request-indicator');if(!quiet){pendingRequests++;indicator.hidden=false;}
    const controller=typeof AbortController==='function'?new AbortController():null;const timeoutMs=path==='/dsh-vision/verify'?240000:['/storage/verify-model-runtime','/storage/verify-retained-model',...lifeRoundPaths].includes(path)?420000:120000;
    const timeout=controller?setTimeout(()=>controller.abort(),timeoutMs):null;
    const cancelRead=()=>controller?.abort();
    if(body===undefined)pageScope?.signal?.addEventListener('abort',cancelRead,{once:true});
    try{
      const res=await fetch(API+path,body===undefined?{credentials:'same-origin',referrerPolicy:'no-referrer',...((path.startsWith('/runtime-')||path.startsWith('/disaster-restore/')||path==='/account/browser-login/status')?{headers:{'x-dafeiyu-management-intent':'1'},cache:'no-store'}:{}),...((quiet||path==='/dsh-vision/status'||path==='/life-agent/system-health')?{cache:'no-store'}:{}),...(controller?{signal:controller.signal}:{})}:{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json','x-dafeiyu-management-intent':'1'},body:JSON.stringify(body),...(controller?{signal:controller.signal}:{})});
      let data;try{data=await res.json()}catch{
        if(res.status===401||res.status===403||res.status===503)
          throw Error(mobileViewOnly?'此页的数据在手机端受到网关访问限制，请在电脑端查看或设置。':'管理接口 HTTP '+res.status+'：请返回已登录的 DSH 重新打开管理中心，无需重扫 B站二维码。');
        throw Error('服务器未返回 JSON（HTTP '+res.status+'）')
      }
      pageScope?.check();
      // These are structured Life decision outcomes, not transport failures.
      // Preserve their diagnosticCode even when the API deliberately uses HTTP 409.
      if(res.status===409&&data?.ok===false&&
        ['/life-agent/wake','/life-opportunities/reconsider'].includes(path)&&
        ['metadata-read-failed','invalid-decision','model-or-execution-error','failed'].includes(data.result))return data;
      // An intentionally deferred connectivity probe is normal throttling,
      // not an HTTP or platform connection failure.
      if(path==='/dm-network-check'&&data?.deferred===true)return data;
      if(path==='/life-agent/video-agent-test-run'&&res.status===409&&data?.diagnostic===true)return data;
      if(!res.ok||data?.ok===false){
        if(mobileViewOnly&&(res.status===401||res.status===403))
          throw Error('此项在手机端不可用，请在电脑端管理中心查看或操作。');
        const raw=String(data?.error||data?.reason||'请求失败');
        if(path==='/daily-dynamic/delete'&&res.status===404&&/^unknown POST \/api\/bili-duty\/daily-dynamic\/delete$/.test(raw))
          throw Error('运行中的 DSH 插件后端仍是旧版，不支持草稿删除。请确认加载的是当前 dev 源码，重启 DSH 后强制刷新管理页面（Ctrl+F5）。');
        throw Error(raw.slice(0,220));
      }
      // A preview or diagnostic request is not a confirmed saved setting.
      if(body!==undefined&&body?.previewOnly!==true&&!/(?:preview|verify|probe|status|diagnostic|repair|dm-contact-check|dm-contact-reconsider)/i.test(path))saveWriteCount++;
      return data;
    }catch(e){pageScope?.check();if(e?.name==='AbortError')throw Error(path==='/dsh-vision/verify'?
      '图片验收请求超时，后台可能仍在结束；请先刷新图片验收状态，不要立即重复发起。':
      (lifeRoundPaths.includes(path)?'本轮管理请求等待超时；后台可能仍在执行，未确认失败或取消。请先刷新决策全过程及真实回执，不要立即重复启动。':path==='/storage/verify-model-runtime'?'模型运行实测超时；不要执行旧副本清理，请检查日志后重试。':path==='/storage/verify-retained-model'?'旧模型 SHA-256 校验超时；未获得清理许可，旧副本完整保留，请检查存储状态。':'请求超过120秒仍未完成。请查看诊断或模型配置；若涉及对外发送，请先核实结果，避免重复操作。'));throw e}
    finally{pageScope?.signal?.removeEventListener('abort',cancelRead);if(body!==undefined&&typeof navigationScope!=='undefined')navigationScope?.invalidate();clearTimeout(timeout);if(!quiet){pendingRequests=Math.max(0,pendingRequests-1);indicator.hidden=pendingRequests===0}}
  };
  // A save assistant for the EXISTING independently saved settings groups.
  // Never auto-commit social permissions or silently pick a save handler among
  // ambiguous multi-form sections. Only native save buttons perform writes.
  const settingDraftTracker=createSettingDraftTracker();
  const settingDrafts=settingDraftTracker.drafts;
  const saveHint=$('settings-save-hint');
  const saveHintText=$('settings-save-hint-text');
  const saveHintAction=$('settings-save-hint-action');
  const saveButtonSelector='button[id]';
  const isSaveControl=button=>button?.matches?.(saveButtonSelector)&&
    (button.id==='fs-wizard-default-save'||/(?:保存|确认并保存|应用到 Headless)/.test(button.textContent||''))&&
    /save|apply/.test(button.id||'')&& !button.closest('dialog:not(.model-config-dialog)');
  const settingPanel=element=>element?.closest?.('section[id^="panel-"]');
  const scopeSaveControls=scope=>[...scope?.querySelectorAll?.(saveButtonSelector)||[]].filter(isSaveControl);
  const saveForField=field=>{
    const panel=settingPanel(field);if(!panel||field.name==='fs-integration-choice'||field.id==='llama-vision-model')return null;
    // The model page contains a whole-page model route save and independent
    // FFmpeg/Whisper and meme writes. Prefer the explicit owning form.
    const special={
      'models-comment-memes':'models-memes-save','models-comment-memes-debug':'models-memes-save',
      'models-ffmpeg-path':'models-ffmpeg-path-save','models-whisper-model-path':'models-whisper-path-save'
    };
    let direct=special[field.id];
    if(!direct&&field.closest('#fs-wizard-content')){
      if(['model','defaults'].includes(wizardMounted)&&(field.closest('#wizard-default-model-panel')||field.id?.startsWith('model-mainSessionReflection')))direct='fs-wizard-default-save';
      if(wizardMounted==='session'&&field.id==='main-session-id')direct='main-session-save';
      if(wizardMounted==='vision'&&field.id==='models-vision-mode')return null;
      if(wizardMounted==='voice'&&['models-transcribe','models-asr-model','models-asr-language'].includes(field.id))direct='models-aux-save';
    }
    // Whole-panel legacy forms live below long lists; map only unambiguous
    // configuration IDs to the existing owning save transaction.
    if(!direct&&panel.id==='panel-bili'&&field.id?.startsWith('bili-'))
      direct=field.id.startsWith('bili-vision-plan-')?'bili-vision-plan-save':'bili-save';
    if(!direct&&panel.id==='panel-quotas'&&field.id?.startsWith('quota-'))direct='quota-save';
    if(!direct&&panel.id==='panel-dynamic'&&
      (field.id?.startsWith('bili-daily-')||field.id==='bili-sync-comment'||field.id==='daily-dynamic-limit'))direct='bili-dynamic-save';
    if(!direct&&panel.id==='panel-home'&&['main-session-compact-enabled','main-session-compact-tokens'].includes(field.id))direct='main-session-compact-save';
    if(!direct&&panel.id==='panel-home'&&field.id==='main-session-id')direct='main-session-save';
    if(!direct&&panel.id==='panel-home'&&['main-session-minutes','main-session-daily','main-session-batch','main-session-comments'].includes(field.id))direct='main-session-sync-save';
    if(!direct&&panel.id==='panel-relationships'&&field.id?.startsWith('social-memory-half-'))direct='social-memory-policy-save';
    if(!direct&&panel.id==='panel-diagnostics'&&field.id?.startsWith('diag-')&&field.id.endsWith('-enabled'))direct='diag-save';
    if(!direct&&panel.id==='panel-social'){
      if(['social-stranger-inspiration','social-friend-invitations','social-invitation-auto'].includes(field.id))direct='social-dev5-save';
      else if(['friend-at-feedback-enabled','friends-mode'].includes(field.id))direct='friend-save-all';
      else if(field.id==='life-public-interaction-enabled')direct='life-public-interaction-save';
    }
    if(!direct&&panel.id==='panel-models'){
      if(['main-memory-model-provider','main-memory-model-id','main-memory-model-effort','main-memory-semantic'].includes(field.id))direct='models-save';
      if(field.id?.startsWith('models-aux-')||['models-transcribe','models-asr-model','models-asr-language'].includes(field.id))direct='models-aux-save';
      else if(field.id?.startsWith('model-')||field.id?.startsWith('models-default-')||['models-interaction-context-mode','models-vision-mode','models-vision-enabled','models-vision-debug'].includes(field.id))direct='models-save';
    }
    if(!direct&&field.closest('#settings-memory')&&(/^main-(memory|reflection)-/.test(field.id||''))&&!field.id.startsWith('main-memory-model-')&&field.id!=='main-memory-semantic')direct='main-memory-save';
    if(direct&&isSaveControl($(direct)))return $(direct);
    let scope=field.closest('.quick-config-section,.settings-section,.fs-step,.card,.quick-settings-home');
    // With several distinct save handlers in one block, do not guess.
    while(scope&&panel.contains(scope)){
      const candidates=scopeSaveControls(scope);
      if(candidates.length===1)return candidates[0];
      if(candidates.length>1)return null;
      scope=scope.parentElement?.closest('.quick-config-section,.settings-section,.fs-step,.card,.quick-settings-home')||null;
    }
    const candidates=scopeSaveControls(panel);
    return candidates.length===1?candidates[0]:null;
  };
  const captureSettingBaseline=event=>{
    const target=event.target;
    const field=target?.closest?.('input,select,textarea')||target?.closest?.('label')?.control||null;
    if(!field||!saveForField(field))return;
    if(event.type==='keydown'&&![' ','Enter','ArrowUp','ArrowDown','Home','End'].includes(event.key))return;
    if(field.type==='radio'&&field.name){
      const group=[...(field.form?.elements||document.querySelectorAll('input[type="radio"]'))].filter(x=>x.type==='radio'&&x.name===field.name&&x.form===field.form);
      for(const item of group)if(saveForField(item))settingDraftTracker.capture(item);
    }else settingDraftTracker.capture(field);
  };
  document.addEventListener('beforeinput',captureSettingBaseline,true);
  document.addEventListener('pointerdown',captureSettingBaseline,true);
  document.addEventListener('keydown',captureSettingBaseline,true);
  const summarizeSaveDrafts=()=>{
    if(!saveHint)return;
    const count=settingDrafts.size;
    saveHint.hidden=count===0||mobileViewOnly;
    if(!count)return;
    const activePanel=document.querySelector('section[id^="panel-"]:not([hidden])');
    const local=[...settingDrafts.values()].filter(item=>item.panel===activePanel);
    const chosen=local.at(-1)||[...settingDrafts.values()].at(-1);
    saveHintText.textContent=count===1?'此处修改尚未保存。'+(chosen?.save?'点击保存将使用原设置分组的保存规则。':'请找到所属分组的保存按钮。'):
      `有 ${count} 组设置尚未保存；请逐组确认，不能一次混合提交。`;
    saveHintAction.textContent=local.length===1?'保存本组设置':'请到所属分组保存';
    saveHintAction.disabled=local.length!==1||!local[0]?.save||local[0].save.disabled;
    saveHint.dataset.pending=String(count);
  };
  const trackSettingChange=event=>{
    const field=event.target;
    if(mobileViewOnly||!field?.matches?.('input,select,textarea')||field.disabled||field.readOnly||
      field.matches('input[type="search"],input[type="file"],input[type="hidden"],input[type="button"]')||
      field.closest('dialog:not(.model-config-dialog),.settings-finder,.headless-sync-board,#panel-diagnostics'))return;
    const panel=settingPanel(field),save=saveForField(field);
    if(!panel||!save)return;
    // Only a user edit whose pre-change value was captured can mark a draft.
    // Returning the field to its baseline clears the unsaved marker again.
    if(field.type==='radio'&&field.name){
      const group=[...(field.form?.elements||document.querySelectorAll('input[type="radio"]'))].filter(x=>x.type==='radio'&&x.name===field.name&&x.form===field.form);
      for(const item of group){const owner=saveForField(item);if(owner)settingDraftTracker.change(item,owner,settingPanel(item));}
    }else settingDraftTracker.change(field,save,panel);
    summarizeSaveDrafts();
  };
  document.addEventListener('input',trackSettingChange,true);
  document.addEventListener('change',trackSettingChange,true);
  document.addEventListener('click',event=>{
    const clicked=event.target?.closest?.('button');
    saveClickTarget=isSaveControl(clicked)?clicked:null;
  },true);
  saveHintAction?.addEventListener('click',()=>{
    // The sticky bar is itself a save control, NOT a navigation shortcut.
    // Never move the viewport or focus to the original form's distant button.
    const activePanel=document.querySelector('section[id^="panel-"]:not([hidden])');
    const own=[...settingDrafts.values()].filter(item=>item.panel===activePanel);
    if(own.length!==1||!own[0].save||own[0].save.disabled)return;
    // Reuse the original transaction, validation and finishSettingsSave hook.
    // Calling click() on the underlying button does not require scrolling.
    own[0].save.click();
  });
  finishSettingsSave=(button,success)=>{
    if(!button||!success||!settingDrafts.has(button.id))return;
    settingDraftTracker.saved(button);
    summarizeSaveDrafts();
  };
  // Never persist draft text in localStorage, URLs, logs, or cross-origin APIs.
  // Browser-native navigation warning is allowed for the unsaved form state.
  window.addEventListener('beforeunload',event=>{
    if(!settingDrafts.size)return;
    event.preventDefault();event.returnValue='';
  });
  // A passive reminder is retained when switching sections: DOM edits are not
  // discarded until a caller deliberately reloads a panel or the page.
  const rememberDialogViewport=()=>{
    const focused=document.activeElement,tab=active,x=window.scrollX,y=window.scrollY;
    const nested=[];
    for(let el=focused?.parentElement;el&&el!==document.body;el=el.parentElement){
      if(el.scrollHeight>el.clientHeight||el.scrollWidth>el.clientWidth)nested.push([el,el.scrollLeft,el.scrollTop]);
    }
    return ()=>{
      if(active!==tab)return;
      if(focused?.isConnected&&focused.getClientRects().length)focused.focus({preventScroll:true});
      for(const [el,left,top] of nested)if(el.isConnected)el.scrollTo({left,top,behavior:'instant'});
      window.scrollTo({left:x,top:y,behavior:'instant'});
    };
  };
  const showNativeDialog=dialog=>{
    if(dialog.open)return;
    const restore=rememberDialogViewport();
    dialog.showModal();
    dialog.addEventListener('close',()=>{if(!dialog.open)restore()},{once:true});
  };
  // 统一样式的异步弹窗：不使用 window.confirm/prompt/alert。
  // 降级路径也使用自有遮罩，不调用系统默认对话框。
  const showStyledDialog=(dialog,close)=>{
    if(typeof dialog.showModal==='function'){showNativeDialog(dialog);return}
    const restore=rememberDialogViewport();const overlay=node('div','','action-dialog-backdrop');overlay.setAttribute('aria-hidden','true');
    document.body.appendChild(overlay);dialog.setAttribute('open','');
    const escape=e=>{if(e.key==='Escape'){e.preventDefault();close('cancel')}};
    document.addEventListener('keydown',escape);
    dialog._styledFallbackCleanup=()=>{dialog.removeAttribute('open');overlay.remove();document.removeEventListener('keydown',escape);restore()};
  };
  const confirmAction=({title='请确认操作',description='',confirmLabel='确认继续',danger=false,content=null})=>new Promise(resolve=>{
    const dialog=$('action-confirm-dialog');if(dialog.open){resolve(false);return}dialog.returnValue='';
    $('action-confirm-title').textContent=title;
    const descriptionEl=$('action-confirm-description'),contentEl=$('action-confirm-content');
    descriptionEl.textContent=String(description);descriptionEl.hidden=!description;
    contentEl.replaceChildren();contentEl.hidden=!content;if(content)contentEl.append(content);
    $('action-confirm-accept').textContent=confirmLabel;
    dialog.classList.toggle('danger',danger);
    const cancel=$('action-confirm-cancel'),accept=$('action-confirm-accept');let settled=false;
    const finish=value=>{if(settled)return;settled=true;cancel.removeEventListener('click',dismiss);accept.removeEventListener('click',proceed);dialog.removeEventListener('close',closed);dialog._styledFallbackCleanup?.();dialog._styledFallbackCleanup=null;resolve(value==='confirm')};
    const dismiss=()=>{if(dialog._styledFallbackCleanup)finish('cancel');else dialog.close('cancel')};
    const proceed=()=>{if(dialog._styledFallbackCleanup)finish('confirm');else dialog.close('confirm')};
    const closed=()=>finish(dialog.returnValue);
    cancel.addEventListener('click',dismiss);accept.addEventListener('click',proceed);dialog.addEventListener('close',closed);
    showStyledDialog(dialog,dismiss);cancel.focus({preventScroll:true});
  });
  const inputAction=({title='请输入内容',description='',initial='',readOnly=false})=>new Promise(resolve=>{
    const dialog=$('action-input-dialog');if(dialog.open){resolve(null);return}dialog.returnValue='';
    const field=$('action-input-value');$('action-input-title').textContent=title;
    $('action-input-label').textContent=description||'内容';field.value=String(initial);field.readOnly=readOnly;
    $('action-input-accept').textContent=readOnly?'完成':'确认';let settled=false;
    const cancel=$('action-input-cancel'),accept=$('action-input-accept');
    const finish=value=>{if(settled)return;settled=true;cancel.removeEventListener('click',dismiss);accept.removeEventListener('click',proceed);dialog.removeEventListener('close',closed);dialog._styledFallbackCleanup?.();dialog._styledFallbackCleanup=null;resolve(value==='confirm'?field.value:null)};
    const dismiss=()=>{if(dialog._styledFallbackCleanup)finish('cancel');else dialog.close('cancel')};
    const proceed=()=>{if(dialog._styledFallbackCleanup)finish('confirm');else dialog.close('confirm')};
    const closed=()=>finish(dialog.returnValue);
    cancel.addEventListener('click',dismiss);accept.addEventListener('click',proceed);dialog.addEventListener('close',closed);
    showStyledDialog(dialog,dismiss);field.focus({preventScroll:true});field.select();
  });
  const badge=(id,n)=>{const e=$(id);e.hidden=!n;e.textContent=String(n)};
  const setLearningState=(id,enabled,onText,offText)=>{const el=$(id);if(!el)return;el.textContent=enabled?'● 大肥鱼'+onText:'● '+offText;el.classList.toggle('paused',!enabled)};
  // 沙盒只保留 UI 播放游标；不持久化任何模拟经历或人格数据。
  const sandboxStorageKey='dafeiyu-personality-sandbox-ui-v1';
  let sandboxActive=false,sandboxPlaying=false,sandboxStep=0,sandboxSpeed=1400,sandboxBusy=false,sandboxTimer=null,sandboxRenderEpoch=0;
  try{const saved=JSON.parse(sessionStorage.getItem(sandboxStorageKey)||'null');if(saved&&saved.active===true){sandboxActive=true;sandboxPlaying=saved.playing===true;sandboxStep=Math.max(0,Math.min(100000,Number(saved.step)||0));sandboxSpeed=[600,1400,2600].includes(saved.speed)?saved.speed:1400}}catch{}
  const rememberSandbox=()=>{try{if(sandboxActive)sessionStorage.setItem(sandboxStorageKey,JSON.stringify({active:true,playing:sandboxPlaying,step:sandboxStep,speed:sandboxSpeed}));else sessionStorage.removeItem(sandboxStorageKey)}catch{}};
  const aiDebugStorageKey='dafeiyu-personality-ai-debug-session-v1';
  let aiDebugActive=false,aiDebugHistory=[],aiDebugPreview=null,aiDebugRaw='',aiDebugResult=null;
  try{const saved=JSON.parse(sessionStorage.getItem(aiDebugStorageKey)||'null');if(saved&&Array.isArray(saved.history)&&saved.history.length<=24&&saved.preview?.aiJudged===true){aiDebugHistory=saved.history;aiDebugPreview=saved.preview;aiDebugActive=saved.active===true}}catch{}
  const rememberAiDebug=()=>{try{if(aiDebugHistory.length)sessionStorage.setItem(aiDebugStorageKey,JSON.stringify({history:aiDebugHistory,preview:aiDebugPreview,active:aiDebugActive}));else sessionStorage.removeItem(aiDebugStorageKey)}catch{}};

  const haltSandboxTimer=()=>{if(sandboxTimer!==null){clearInterval(sandboxTimer);sandboxTimer=null}};
  let active='persona',firstNavigation=true;
  let liveRecentSnapshot=false;let knownRecentKeys=new Set();
  let liveNowContentFingerprint='',liveSnapshotPending=null,moodSnapshotPending=null;
  // Shared read-only status: one in-flight request, no second scheduler or role state.
  const readLiveSnapshot=({background=false}={})=>{
    if(!liveSnapshotPending)liveSnapshotPending=request('/live-activity',undefined,{background}).finally(()=>{liveSnapshotPending=null});
    return liveSnapshotPending;
  };
  const applyMoodTheme=s=>{
    const mood=s?.enabled===true&&Object.hasOwn(moodNames,s.mood)?s.mood:null;
    if(mood&&platformUIReady(onboarding)&&onboarding?.capabilities?.active?.persona===true)document.documentElement.dataset.fishMood=mood;else delete document.documentElement.dataset.fishMood;
  };
  const refreshMoodTheme=async()=>{
    if(moodSnapshotPending)return moodSnapshotPending;
    moodSnapshotPending=request('/emotion-state?view=current',undefined,{background:true}).then(data=>{
      if(!platformUIReady(onboarding)||onboarding?.capabilities?.active?.persona!==true)return;const s=data.state||data;applyMoodTheme(s);if(active==='life-agent')renderMoodCurrent(s);
    }).catch(()=>{delete document.documentElement.dataset.fishMood;if(active==='life-agent'){$('emotion-status').textContent='● 心情状态暂不可读';$('emotion-current').replaceChildren(info('暂时无法核对当前心情。'));}}).finally(()=>{moodSnapshotPending=null});
    return moodSnapshotPending;
  };
  const syncSharedLifeBanner=()=>{
    const el=$('shared-life-banner');if(!el)return;
    el.hidden=!platformUIReady(onboarding)||onboarding?.capabilities?.active?.persona!==true;
    const page=$('shared-life-page'),nav=document.querySelector('.tabs [data-tab="'+active+'"]');
    if(page&&nav){const label=nav.cloneNode(true);label.querySelectorAll('.queue-badge').forEach(x=>x.remove());page.textContent='FISH LIFE · '+label.textContent.trim();}
  };
  const refreshLiveNow=async({background=false}={})=>{
    const title=$('life-now-title');if(!title)return;
    try{
      const result=await readLiveSnapshot({background});
      if(background&&!platformUIReady(onboarding))return;
      const active=Array.isArray(result.active)?result.active:[];
      const item=active[0];
      const liveFingerprint=JSON.stringify([item?.title,item?.detail,item?.since]);
      const liveChanged=liveNowContentFingerprint!==''&&liveFingerprint!==liveNowContentFingerprint;
      liveNowContentFingerprint=liveFingerprint;
      title.textContent=item?.title||'鱼鱼现在没有正在执行的动作';
      $('life-now-detail').textContent=item?.detail||'正在休息或等待下一次自主选择；这不是模拟的活动。';
      $('shared-life-sync').textContent='已同步 · '+new Date().toLocaleTimeString('zh-CN');
      $('life-now-time').textContent=item?.since?'开始于 '+new Date(item.since).toLocaleTimeString('zh-CN'):'仅显示本进程已确认的运行中任务';
      if(liveChanged){
        for(const element of [title,$('life-now-detail')]){
          element.classList.remove('is-arriving');void element.offsetWidth;element.classList.add('is-arriving');
        }
      }
      const list=$('life-now-recent');const rows=(result.recent||[]).slice(-5).reverse();
      const incomingKeys=new Set(rows.map(row=>String(row.seq||row.at)+'|'+String(row.kind||'')));
      const fingerprint=JSON.stringify(rows.map(row=>[row.seq,row.at,row.kind,row.text]));
      if(list.dataset.fingerprint!==fingerprint){
        list.replaceChildren();let newCount=0;
        for(const row of rows){
          const card=node('div','','life-now-recent-item');
          const key=String(row.seq||row.at)+'|'+String(row.kind||'');
          if(liveRecentSnapshot&&!knownRecentKeys.has(key)){card.classList.add('is-arriving');card.style.animationDelay=Math.min(newCount++*70,210)+'ms'}
          add(card,node('span',new Date(row.at).toLocaleTimeString('zh-CN'),'muted'),node('span',row.text||'已完成一项活动'));
          list.appendChild(card);
        }
        list.dataset.fingerprint=fingerprint;
      }
      knownRecentKeys=incomingKeys;liveRecentSnapshot=true;
    }catch(e){title.textContent='暂时无法核对实时动作';$('life-now-detail').textContent='请检查账号与管理中心连接';$('life-now-time').textContent='状态待同步';$('shared-life-sync').textContent='等待重新同步';}
  };
  // Managed SSE stream below updates this pane only when the underlying facts change.
  const refresh=()=>{
    if(!tabAvailable(active))return switchTab('firststart');
    const scope=navigationScope,tab=active,panel=$('panel-'+tab);
    scope.loading=true;panel.setAttribute('aria-busy','true');
    // Paint the selected tab immediately; a short burst of navigation should
    // dispatch only its final load, not a server request for every click.
    return new Promise(resolve=>setTimeout(resolve,65)).then(()=>{scope.check();if(tab!=='life-agent')void reconcileVisibleLife(scope);return loaders[tab](scope)}).catch(e=>{
      if(!scope.cancelled)message(e?.message||'读取页面失败',true);
    }).finally(()=>{scope.loading=false;if(navigationScope===scope)panel.removeAttribute('aria-busy')});
  };
  // dev49: activity ticker removed; diagnostics use the existing local health snapshot only.
  const tabNames=['firststart','persona','social','home','models','bili','dynamic','life-agent','plans','life','relationships','personality','comments','dm','growth','stickers','meme','quotas','polling','open-platform','reports','diagnostics','backup'];
  let onboarding=null;
  const capabilityKeys=['platform','autonomous','persona','automaticMemory','bridge'];
  const validCapabilities=c=>c&&Object.keys(c).length===capabilityKeys.length&&capabilityKeys.every(k=>typeof c[k]==='boolean');
  const localMemoryUsable=state=>state?.ok===true&&state?.localMemoryReady===true&&state?.capabilities?.available===true;
  const capabilitiesReady=state=>{
    const c=state?.capabilities;
    return localMemoryUsable(state)&&c?.ok===true&&c.restartRequired===false&&validCapabilities(c.active)&&validCapabilities(c.requested)&&capabilityKeys.every(k=>c.active[k]===c.requested[k]);
  };
  const platformEnabled=state=>capabilitiesReady(state)&&state.capabilities.active.platform===true;
  const platformUIReady=state=>platformEnabled(state)&&state.requiredReady===true&&(state.welcomeCompleted??state.completed)===true&&state.runtimeReady!==false;
  const platformSettingsUnavailable=()=>!platformUIReady(onboarding);
  const tabAvailable=(tab,state=onboarding)=>{
    if(tab==='firststart')return true;
    if(!capabilitiesReady(state))return false;
    if(state?.guideRequired===true&&!mobileViewOnly)return false;
    if(tab==='models'&&platformEnabled(state)&&(state?.welcomeCompleted??state?.completed)!==true)return false;
    if(['home','models','life','reports'].includes(tab))return true;
    if(!platformUIReady(state))return false;
    if(state.capabilities.active.autonomous===false&&['life-agent','plans'].includes(tab))return false;
    return tabNames.includes(tab);
  };
  const workspaceAnchorAvailable=element=>{
    if(!element)return false;
    const panel=element.closest?.('section[id^="panel-"]');
    if(panel&&!tabAvailable(panel.id.slice(6)))return false;
    if(!platformEnabled(onboarding)&&element.closest?.('#fs-platform-setup'))return false;
    if(!platformSettingsUnavailable())return true;
    if(element.closest?.('.autonomous-only,#home-sync-settings,#main-session-test,#models-memory-test,#models-memory-usage,#life-interest-section,#life-reflection-details,#life-memory-advanced,.memory-journey-nav,.memory-flow-toggle,#panel-life>.settings-stack'))return false;
    if(panel?.id==='panel-models'&&!element.closest?.('#headless-model-sync-panel,#model-background-disclosure,#memory-model-route,#model-dialog-memory,#models-save,#models-refresh'))return false;
    return true;
  };
  const skipFirstStart=new Set();
  const setupTourNavigation=Symbol('setup-tour-navigation');
  let setupTourIndex=-1,setupTourTarget=null,setupTourBusy=false,setupTourEpoch=0,setupTourDemo=null,setupTourPreviousFocus=null,setupTourMotion=null;
  const switchTab=(tab,authority)=>{
    if(setupTourIndex>=0&&authority!==setupTourNavigation)return;
    // Do not destroy editable DOM fields by reloading another tab silently.
    if(tab!==active&&[...settingDrafts.values()].some(item=>item.panel.id==='panel-'+active)){
      message('当前页面有未保存的修改。请先使用底部保存栏，或明确选择放弃修改。',true);
      return;
    }
    if(tab==='models'&&tab===active&&[...settingDrafts.values()].some(item=>item.panel.id==='panel-models'))return;
    if(tab!==active)document.querySelector('.model-config-dialog[open]')?.close();
    if(tab==='todos')tab='plans'; // old todo bookmarks open the real plans page
    if(!tabNames.includes(tab))return;
    if(!tabAvailable(tab))tab='firststart';
    if(tab!=='firststart'){restoreWizardControls();$('management-shell').dataset.setupWizard='false';}
    if(tab!=='personality')haltSandboxTimer();
    if(navigationScope){navigationScope.cancel();$('panel-'+active)?.removeAttribute('aria-busy');}
    navigationScope=createPageReadScope();
    active=tab;syncSharedLifeBanner();void loadRuntimeControls({background:true});
    for(const t of tabNames){$('panel-'+t).hidden=t!==tab;document.querySelector(`[data-tab="${t}"]`)?.setAttribute('aria-selected',String(t===tab))}
    if(typeof syncFavoriteNav==='function')syncFavoriteNav();
    const selectedNav=document.querySelector(`.tabs [data-tab="${tab}"]`),navTrack=selectedNav?.closest?.('.tabs');
    if(navTrack&&navTrack.scrollWidth>navTrack.clientWidth){const r=selectedNav.getBoundingClientRect(),c=navTrack.getBoundingClientRect();navTrack.scrollLeft=Math.max(0,navTrack.scrollLeft+r.left-c.left-18)}
    try{const url=new URL(location.href);url.searchParams.set('tab',tab);history.replaceState(history.state,'',url)}catch{}
    message('');
    firstNavigation=false;
    return refresh();
  };
  // Cross-page deep links must reveal all enclosing disclosure groups before scrolling.
  // Each real config lives in one place; shortcuts only navigate and never clone controls.
  const nav=document.querySelector('nav.tabs'),returnBar=document.querySelector('.manage-return-bar');
  if(typeof ResizeObserver==='function'&&nav){const updateNavOffset=()=>document.documentElement.style.setProperty('--management-nav-offset',(nav.getBoundingClientRect().height+Math.max(0,parseFloat(getComputedStyle(nav).top)||0)+12)+'px');const navObserver=new ResizeObserver(updateNavOffset);navObserver.observe(nav);if(returnBar)navObserver.observe(returnBar);updateNavOffset();}
  const navToggle=$('management-nav-toggle'),navMarker=$('management-nav-marker');
  let navExpanded=false,navFrame=0;
  const mobileNav=typeof matchMedia==='function'?matchMedia('(max-width:700px)'):null;
  const updateCompactNav=()=>{
    if(!nav||!navMarker||!navToggle)return;
    const top=parseFloat(getComputedStyle(nav).top)||0,margin=parseFloat(getComputedStyle(nav).marginTop)||0;
    const shell=$('management-shell'),markerTop=navMarker.getBoundingClientRect().top;
    // Short pages must retain enough scroll range after shrinking the sticky nav.
    // Otherwise the browser clamps scrollY above the pin threshold and oscillates.
    const minHeight=Math.ceil(markerTop-shell.getBoundingClientRect().top+margin-top+window.innerHeight+8);
    if(shell.dataset.setupWizard!=='true'&&nav.getClientRects().length>0)shell.style.setProperty('--management-min-scroll-height',Math.max(0,minHeight)+'px');
    else shell.style.removeProperty('--management-min-scroll-height');
    const pinned=window.scrollY>1&&nav.getClientRects().length>0&&markerTop+margin<top-1;
    const mobileDirectory=mobileNav?.matches===true&&shell.dataset.setupWizard!=='true';
    if(!pinned&&!mobileDirectory)navExpanded=false;
    const collapsible=(pinned||mobileDirectory)&&shell.dataset.setupWizard!=='true';
    nav.dataset.mobileNav=String(mobileDirectory);
    const current=$('management-nav-current');if(current)current.textContent=favoriteLabel(active);
    if(favoriteToggle)favoriteToggle.hidden=!capabilitiesReady(onboarding)||shell.dataset.setupWizard==='true';
    const compact=collapsible&&!navExpanded&&!favoriteEditing;
    navToggle.hidden=!collapsible;
    if(compact&&nav.contains(document.activeElement)&&(!document.activeElement.closest('.tab-primary')||document.activeElement===favoriteToggle&&mobileDirectory)&&document.activeElement!==navToggle)navToggle.focus({preventScroll:true});
    nav.dataset.pinned=String(pinned&&collapsible);nav.dataset.compact=String(compact);
    navToggle.setAttribute('aria-expanded',String(!compact));navToggle.textContent=compact?(mobileDirectory?'全部分类 ▾':'展开 ▾'):'收起 ▴';
    if(compact&&mobileDirectory)nav.scrollTop=0;
  };
  const queueCompactNav=()=>{if(!navFrame)navFrame=requestAnimationFrame(()=>{navFrame=0;updateCompactNav()})};
  navToggle?.addEventListener('click',()=>{navExpanded=!navExpanded;updateCompactNav()});
  window.addEventListener('scroll',queueCompactNav,{passive:true});window.addEventListener('resize',queueCompactNav);
  if(typeof ResizeObserver==='function'&&nav){const compactObserver=new ResizeObserver(queueCompactNav);compactObserver.observe(nav);if(returnBar)compactObserver.observe(returnBar);}
  queueCompactNav();
  // Only route IDs are persisted locally. No settings, credentials or drafts are copied.
  const favoriteLegacyKey='dsh.management.favoriteTabs.v1',fixedFavorites=new Set(['home','firststart','models']);
  const favoriteKey='dsh.management.favoriteTabs.v2';
  let customFavorites=['life-agent','life'],favoriteEditing=false;
  const favoriteHost=$('management-nav-favorites'),favoriteToggle=$('management-nav-customize');
  const primaryNav=nav?.querySelector('.tab-primary');
  const canonicalTab=t=>nav?.querySelector(`[data-tab="${t}"]`);
  const normalizeFavorites=items=>Array.isArray(items)?[...new Set(items.filter(t=>typeof t==='string'&&tabNames.includes(t)&&!fixedFavorites.has(t)))]:[];
  try{const current=localStorage.getItem(favoriteKey);customFavorites=current!==null?normalizeFavorites(JSON.parse(current)):normalizeFavorites(['life-agent','life',...normalizeFavorites(JSON.parse(localStorage.getItem(favoriteLegacyKey)||'[]'))]);if(current===null)localStorage.setItem(favoriteKey,JSON.stringify(customFavorites))}catch{}
  const favoriteLabel=t=>[...canonicalTab(t)?.childNodes||[]].filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim()||t;
  const syncFavoriteNav=()=>{
    if(!nav)return;
    const current=$('management-nav-current');if(current)current.textContent=favoriteLabel(active);
    for(const b of nav.querySelectorAll('[data-favorite-tab]')){const t=b.dataset.favoriteTab;b.hidden=!tabAvailable(t);if(b.parentElement.classList.contains('favorite-shortcut'))b.parentElement.hidden=b.hidden;if(active===t)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');}
    if(favoriteToggle)favoriteToggle.hidden=!capabilitiesReady(onboarding)||$('management-shell').dataset.setupWizard==='true';
    if(favoriteEditing&&favoriteToggle.hidden)setFavoriteEditing(false);
  };
  const renderFavoriteLinks=()=>{
    if(!favoriteHost)return;
    favoriteHost.replaceChildren();
    for(const t of customFavorites){const wrap=node('span','','favorite-shortcut'),b=node('button',favoriteLabel(t)),remove=node('button','×','favorite-remove');b.type='button';b.dataset.favoriteTab=t;b.draggable=favoriteEditing;remove.type='button';remove.dataset.favoriteRemove=t;remove.setAttribute('aria-label','移除常用 '+favoriteLabel(t));wrap.append(b,remove);favoriteHost.append(wrap);}
    syncFavoriteNav();
  };
  const saveFavorites=items=>{
    customFavorites=normalizeFavorites(items);
    try{if(favoriteKey)localStorage.setItem(favoriteKey,JSON.stringify(customFavorites));}catch{message('当前浏览器无法保存常用导航；本次页面内仍可使用。',true)}
    renderFavoriteLinks();
  };
  const setFavoriteEditing=enabled=>{
    if(!favoriteToggle||!nav)return;
    favoriteEditing=!!enabled;favoriteToggle.setAttribute('aria-pressed',String(favoriteEditing));favoriteToggle.textContent=favoriteEditing?'✓ 完成设置':'⚙ 常用设置';nav.dataset.favoriteEdit=String(favoriteEditing);
    for(const t of tabNames){const b=canonicalTab(t);if(b)b.draggable=favoriteEditing&&!fixedFavorites.has(t)&&tabAvailable(t);}
    for(const b of favoriteHost.querySelectorAll('[data-favorite-tab]'))b.draggable=favoriteEditing;
    queueCompactNav();
  };
  favoriteToggle?.addEventListener('click',()=>{if(!favoriteEditing&&nav.dataset.compact==='true'){navExpanded=true;updateCompactNav()}setFavoriteEditing(!favoriteEditing)});
  nav?.addEventListener('click',event=>{
    const remove=event.target.closest('[data-favorite-remove]');if(remove&&favoriteEditing){event.preventDefault();saveFavorites(customFavorites.filter(t=>t!==remove.dataset.favoriteRemove));return;}
    const link=event.target.closest('[data-favorite-tab]');if(link&&!favoriteEditing&&tabAvailable(link.dataset.favoriteTab))switchTab(link.dataset.favoriteTab);
    const route=event.target.closest('[data-tab],[data-favorite-tab]');if(route&&!favoriteEditing&&mobileNav?.matches&&tabAvailable(route.dataset.tab||route.dataset.favoriteTab)){navExpanded=false;queueCompactNav()}
  });
  let favoriteDrag=null;
  nav?.addEventListener('dragstart',event=>{const b=event.target.closest('[data-tab],[data-favorite-tab]'),t=b?.dataset.favoriteTab||b?.dataset.tab;if(!favoriteEditing||!b?.draggable||!tabAvailable(t)||fixedFavorites.has(t))return;favoriteDrag=t;event.dataTransfer?.setData('text/plain',t);if(event.dataTransfer)event.dataTransfer.effectAllowed='copyMove';});
  primaryNav?.addEventListener('dragover',event=>{if(!favoriteEditing||!favoriteDrag)return;event.preventDefault();primaryNav.classList.add('nav-favorite-drop');if(event.dataTransfer)event.dataTransfer.dropEffect=customFavorites.includes(favoriteDrag)?'move':'copy';});
  primaryNav?.addEventListener('dragleave',event=>{if(!primaryNav.contains(event.relatedTarget))primaryNav.classList.remove('nav-favorite-drop');});
  const dropFavorite=(t,element)=>{const target=element?.closest('[data-favorite-tab]')?.dataset.favoriteTab;primaryNav.classList.remove('nav-favorite-drop');if(!favoriteEditing||!tabAvailable(t)||fixedFavorites.has(t)||t===target)return;const next=customFavorites.filter(x=>x!==t),i=next.indexOf(target);next.splice(i<0?next.length:i,0,t);saveFavorites(next)};
  primaryNav?.addEventListener('drop',event=>{if(!favoriteEditing||!favoriteDrag)return;event.preventDefault();const t=favoriteDrag;favoriteDrag=null;dropFavorite(t,event.target)});
  // Touch devices do not reliably fire HTML drag/drop. Capture only editable
  // buttons, never normal scrolling outside edit mode or on category labels.
  let touchFavorite=null;
  nav?.addEventListener('pointerdown',event=>{const b=event.target.closest('[data-tab],[data-favorite-tab]'),t=b?.dataset.favoriteTab||b?.dataset.tab;if(event.pointerType!=='touch'||!favoriteEditing||!b?.draggable||fixedFavorites.has(t)||!tabAvailable(t))return;touchFavorite={id:event.pointerId,t,x:event.clientX,y:event.clientY,moved:false};b.setPointerCapture(event.pointerId)});
  nav?.addEventListener('pointermove',event=>{const drag=touchFavorite;if(!drag||drag.id!==event.pointerId)return;if(Math.hypot(event.clientX-drag.x,event.clientY-drag.y)>8)drag.moved=true;if(drag.moved)primaryNav.classList.toggle('nav-favorite-drop',primaryNav.contains(document.elementFromPoint(event.clientX,event.clientY)))});
  nav?.addEventListener('pointerup',event=>{const drag=touchFavorite;if(!drag||drag.id!==event.pointerId)return;touchFavorite=null;const target=document.elementFromPoint(event.clientX,event.clientY);if(drag.moved&&primaryNav.contains(target))dropFavorite(drag.t,target);else primaryNav.classList.remove('nav-favorite-drop')});
  nav?.addEventListener('pointercancel',()=>{touchFavorite=null;primaryNav.classList.remove('nav-favorite-drop')});
  nav?.addEventListener('dragend',()=>{favoriteDrag=null;primaryNav?.classList.remove('nav-favorite-drop');});
  renderFavoriteLinks();
  const revealTarget=(element)=>{
    if(!workspaceAnchorAvailable(element))return;
    const dialog=element.closest?.('.model-config-dialog');
    if(dialog){
      if(active!=='models')return;
      const previous=document.querySelector('.model-config-dialog[open]');if(previous&&previous!==dialog)previous.close();
      if(!dialog.open){dialog.querySelector('[data-model-dialog-status]').textContent='修改后请保存；连接测试使用已保存的模型。';dialog.querySelector('.model-dialog-content').scrollTop=0;showNativeDialog(dialog);}
    }
    else if(active==='models'){document.querySelector('.model-config-dialog[open]')?.close();}
    // Video observation is an independent permission *inside* the visual
    // model settings. Deep links must expand the accordion even if video is off.
    const groups=[];
    for(let parent=element?.parentElement;parent;parent=parent.parentElement){
      if(parent.tagName==='DETAILS')groups.unshift(parent);
    }
    for(const group of groups)group.open=true;
    if(element?.tagName==='DETAILS')element.open=true;
    if(!dialog||element!==dialog){const target=dialog&&element.tagName==='SUMMARY'?element.parentElement:element;target?.scrollIntoView({behavior:'auto',block:'start'});}
    // A visible one-shot cue makes links locate a control rather than only scrolling.
    const marker=element?.closest?.('.quick-config-section,.fs-step,.settings-section,.model-task,.card,.vision-switch-setting')||element;
    if(marker){marker.classList.remove('management-jump-cue');void marker.offsetWidth;marker.classList.add('management-jump-cue');}
  };
  // Search existing controls, never clone a setting or change its value.
  // Find the closest meaningful label, then navigate and expand its section.
  const finder=$('settings-finder-input'),finderResults=$('settings-finder-results')
  if(finder&&finderResults){
    const buildSettingsIndex=()=>{
      const rows=[],used=new Set()
      for(const panel of document.querySelectorAll('section[id^="panel-"]')){
        const tab=panel.id.slice(6),tabName=document.querySelector(`.tabs [data-tab="${tab}"]`)?.textContent?.trim()||tab
        if(!tabAvailable(tab))continue;
        for(const field of panel.querySelectorAll('label,summary,h3,h4')){
          if(!workspaceAnchorAvailable(field))continue;
          const title=(field.textContent||'').replace(/\s+/g,' ').trim().slice(0,110)
          if(title.length<2)continue
          const target=field.control||field
          const key=tab+'|'+title
          if(used.has(key))continue
          used.add(key);rows.push({tab,tabName,title,target})
        }
      }
      return rows
    }
    const close=()=>{finderResults.hidden=true;finder.setAttribute('aria-expanded','false')}
    finder.addEventListener('input',()=>{
      finderResults.replaceChildren();const q=finder.value.trim().toLocaleLowerCase()
      if(q.length<1){close();return}
      const words=q.split(/\s+/).filter(Boolean)
      const found=buildSettingsIndex().filter(r=>words.every(w=>(r.title+' '+r.tabName).toLocaleLowerCase().includes(w))).slice(0,9)
      for(const item of found){const button=node('button',item.tabName+' · '+item.title,'settings-finder-item');button.type='button';button.setAttribute('role','option')
        button.addEventListener('click',async()=>{close();finder.value='';if(active!==item.tab||item.tab!=='models')await switchTab(item.tab);if(active!==item.tab)return;const fresh=buildSettingsIndex().find(r=>r.tab===item.tab&&r.title===item.title);const target=fresh?.target||item.target;revealTarget(target);if(target?.tagName!=='SUMMARY')target?.focus?.({preventScroll:true})})
        finderResults.appendChild(button)
      }
      if(!found.length)finderResults.appendChild(node('p','没有找到相关设置，可试试更短的关键词。','muted'))
      finderResults.hidden=false;finder.setAttribute('aria-expanded','true')
    })
    finder.addEventListener('keydown',event=>{if(event.key==='Escape')close();if(event.key==='Enter'&&!finderResults.hidden){const first=finderResults.querySelector('button');if(first){event.preventDefault();first.click()}}})
    document.addEventListener('click',event=>{if(!event.target.closest('.settings-finder'))close()})
  }
  // Navigation must not implicitly discard unsaved edits, including deep links.
  // All user-confirmed discards are explicit. Nothing is persisted here.
  let confirmedDiscardNavigation=false;
  document.addEventListener('click',async event=>{
    const link=event.target?.closest?.('[data-tab],[data-favorite-tab],[data-open-tab],[data-nav-tab],[data-open-settings]');
    if(!link||confirmedDiscardNavigation||mobileViewOnly||favoriteEditing&&nav.contains(link))return;
    const destination=link.dataset.tab||link.dataset.favoriteTab||link.dataset.openTab||link.dataset.navTab||link.dataset.targetTab;
    if(!destination||destination===active)return;
    const unsaved=[...settingDrafts.entries()].filter(([,draft])=>draft.panel.id==='panel-'+active);
    if(!unsaved.length)return;
    event.preventDefault();event.stopImmediatePropagation();
    const discard=await confirmAction({title:'当前设置还没有保存',
      description:`本页有 ${unsaved.length} 组修改尚未保存。离开会丢失这些编辑，且不会写入插件配置。你可以取消并使用底部保存栏。`,
      confirmLabel:'放弃本页修改并切换',danger:true});
    if(!discard)return;
    for(const [key] of unsaved)settingDrafts.delete(key);
    summarizeSaveDrafts();
    confirmedDiscardNavigation=true;
    try{link.click()}finally{confirmedDiscardNavigation=false;}
  },true);
  document.querySelectorAll('[data-tab]').forEach(b=>b.addEventListener('click',()=>{if(!favoriteEditing)switchTab(b.dataset.tab)}));
  document.querySelectorAll('[data-nav-tab]').forEach(link=>link.addEventListener('click',event=>{event.preventDefault();switchTab(link.dataset.navTab);try{const url=new URL(location.href);url.hash='unified-friends';history.replaceState(history.state,'',url)}catch{}const target=document.getElementById('unified-friends');if(target)revealTarget(target);}));
  document.querySelectorAll('[data-open-tab]').forEach(control=>control.addEventListener('click',event=>{
    event.preventDefault();
    const destination=control.dataset.openTab,loading=destination==='models'&&destination===active?undefined:switchTab(destination);
    if(active!==destination)return; // First Start may have blocked the destination.
    const anchor=control.dataset.openAnchor;
    if(!anchor){window.scrollTo({top:0,behavior:'auto'});return}
    const navigate=()=>{if(active===destination){const element=$(anchor);if(element)revealTarget(element)}};
    if(anchor==='fs-deps-card'&&control.id==='main-dependency-update-open'){void Promise.resolve(loading).then(()=>revealMainDependencyCard(),()=>{});return;}
    if($(anchor)?.closest('.model-config-dialog')&&loading){void Promise.resolve(loading).then(navigate,()=>{});return;}
    navigate(); // Same-page navigation never reloads the editable form.
    if(loading)void Promise.resolve(loading).then(navigate,()=>{});
  }));
  // 就地设置入口：切到所属生活页面后只展开对应的配置，不重复创建字段。
  document.querySelectorAll('[data-open-settings]').forEach(control=>control.addEventListener('click',event=>{
    event.preventDefault();
    const target=$(control.dataset.openSettings),tab=control.dataset.targetTab;
    if(!target||!tabNames.includes(tab))return;
    const loading=tab==='models'&&tab===active?undefined:switchTab(tab);
    if(active!==tab)return; // Respect First Start restrictions.
    if(target.closest('.model-config-dialog')&&loading){void Promise.resolve(loading).then(()=>{if(active===tab)revealTarget(target)},()=>{});return;}
    revealTarget(target);
    if(loading)void Promise.resolve(loading).then(()=>{if(active===tab)revealTarget(target)},()=>{});
  }));
  for(const dialog of document.querySelectorAll('.model-config-dialog')){
    dialog.addEventListener('close',()=>{if(active==='models'&&!document.querySelector('.model-config-dialog[open]')&&(!document.activeElement||document.activeElement===document.body)){document.querySelector('[data-model-dialog-open="'+dialog.id.slice('model-dialog-'.length)+'"]')?.focus({preventScroll:true})}});
    for(const close of dialog.querySelectorAll('[data-model-dialog-close]'))close.addEventListener('click',()=>dialog.close());
    dialog.querySelector('[data-model-dialog-save]').addEventListener('click',()=>{if(!mobileViewOnly)$('models-save').click()});
  }
  // On-page section links remain usable when their owner group starts collapsed.
  document.querySelectorAll('.context-jump a[href^="#"]').forEach(link=>link.addEventListener('click',event=>{
    const target=$(link.getAttribute('href').slice(1));if(!target)return;
    event.preventDefault();revealTarget(target);
  }));
  document.querySelectorAll('[data-social-anchor]').forEach(link=>link.addEventListener('click',event=>{
    const element=$(link.dataset.socialAnchor);
    if(!element)return;
    event.preventDefault();
    revealTarget(element);
  }));
  // Internal hash-only jump buttons also provide a visible destination cue.
  document.addEventListener('click',event=>{
    const link=event.target?.closest?.('a[href^="#"]');
    if(!link || link.hasAttribute('data-open-tab') || link.closest('.fs-progress') || link.closest('.context-jump'))return;
    const id=link.getAttribute('href').slice(1),target=id?$(id):null;
    if(!target || target.closest('section[id^="panel-"]')?.id!=='panel-'+active)return;
    event.preventDefault();revealTarget(target);
    try{history.replaceState(history.state,'','#'+encodeURIComponent(id));}catch{}
  });
  document.querySelectorAll('#fs-progress a[href^="#"]').forEach(link=>link.addEventListener('click',event=>{
    const target=$(link.getAttribute('href').slice(1));if(!target)return;
    event.preventDefault();revealTarget(target);
  }));
  if(mobileViewOnly){
    $('mobile-view-banner').hidden=false;
    document.documentElement.classList.add('mobile-view-only');
    // Inspect this authenticated request only. Never use the receipt to unlock
    // controls: loopback does not distinguish a local Go engine from a proxy.
    const accessReceipt=$('mobile-management-access');
    void request('/runtime-management-access',undefined,{background:true}).then(data=>{
      accessReceipt.textContent=data?.ownerVerified===true&&data?.sameOriginVerified===true
        ? ['宿主主人与同源检查：通过','显式操作意图：'+(data.explicitIntent===true?'通过':'未通过'),
          '上游连接：'+(data.loopbackTransport===true?'回环':'非回环或未知'),
          '引擎运行时：'+[data.platform,data.arch].filter(Boolean).join(' / '),
          '插件版本：'+(data.version||'未知'),'本机／远程模式：尚不能确定'].join('；')
        : '尚未取得完整的宿主核验回执。';
    },()=>{accessReceipt.textContent='暂时无法读取权限回执；可能是宿主网关限制或插件尚未更新。'});
    // Some lists create buttons dynamically. Keep the UI consistent and prevent
    // delegated clicks even if a loader mistakenly re-enables a control.
    document.addEventListener('click',event=>{
      const button=event.target?.closest?.('button');
      if(!button||mobileButtonAllowed(button))return;
      event.preventDefault();event.stopImmediatePropagation();
      message(mobileDesktopHint);
    },true);
    lockMobileControls();
    if(typeof MutationObserver==='function'){
      const observer=new MutationObserver(()=>lockMobileControls());
      observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['disabled']});
    }
  }

  // First-run quick cards operate on the existing Life V2 / main-memory / social
  // keys through the bounded onboarding API; this page has no second config.
  let quickOptions=null;
  const quickLabels={mainSessionMemoryHalfLifeDays:'记忆半衰期（天）',mainSessionMemoryThreshold:'召回门槛',mainSessionMemoryMaxItems:'召回条数',mainSessionMemoryMaxChars:'召回字数',mainSessionReflectionMinCandidates:'反思候选门槛',mainSessionReflectionBatchSize:'每批反思候选',mainSessionReflectionIntervalHours:'反思间隔（小时）',mainSessionReflectionDailyBatches:'每日反思批数'};
  const quickSelected=name=>document.querySelector('input[name="'+name+'"]:checked')?.value||'';
  const quickSetSelected=(name,value)=>document.querySelectorAll('input[name="'+name+'"]').forEach(radio=>{radio.checked=radio.value===value});
  const quickStatus=(id,text)=>{const el=$(id);if(el)el.textContent=text};
  const quickMemoryDescription=()=>{
    const target=$('quick-memory-parameters');if(!target)return;
    target.replaceChildren();
    const profile=quickOptions?.memory?.profiles?.[quickSelected('quick-memory-choice')];
    if(!profile){target.appendChild(node('p','自定义：保持当前已保存的详细记忆参数；可到记忆与检索页面单独修改。','muted'));return}
    for(const [key,value]of Object.entries(profile)){
      const row=node('div');row.appendChild(node('span',quickLabels[key]||key));row.appendChild(node('strong',value));target.appendChild(row);
    }
  };
  const projectQuickLife=data=>{
    const life=data.life||{},recommend=data.recommendLife===true;
    quickSetSelected('quick-life-mode',recommend||life.mode==='active'?'active':'off');
    quickSetSelected('quick-life-pace',recommend?'natural':['quiet','natural','lively'].includes(life.pace)?life.pace:'custom');
  };
  const loadQuickOptions=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/onboarding/quick/options',undefined, {pageScope});quickOptions=data;
    const life=data.life||{},memory=data.memory||{},social=data.social?.values||{};
    if(wizardMounted!=='life'||!wizardLifeChoiceSet){
      projectQuickLife(data);
      if(wizardMounted==='life')wizardLifeChoiceSet=true;
    }
    quickStatus('quick-life-current',(data.recommendLife===true?'新安装已预选「开启自主生活／自然」，确认保存后才生效。':'')+'当前已保存：'+(life.mode==='active'?'自主生活':'暂停／观察')+' · '+({quiet:'安静',natural:'自然',lively:'活跃',custom:'自定义'}[life.pace]||'保留旧值')+' · '+(life.budget?.minutes??'?')+' 分钟 / '+(life.budget?.dailyLimit??'?')+' 次 / 日。修改不会自动开启额外发送权限。');
    const currentMemory=memory.values||{};
    const memoryChoice=Object.entries(memory.profiles||{}).find(([,values])=>Object.entries(values).every(([key,value])=>currentMemory[key]===value))?.[0]||'custom';
    quickSetSelected('quick-memory-choice',memoryChoice);quickMemoryDescription();
    quickStatus('quick-memory-current','当前：'+(memoryChoice==='custom'?'已保留原有自定义参数':'与「'+({gentle:'慢慢记住',balanced:'自然记忆',curious:'好奇反思'}[memoryChoice])+'」一致')+' · 只修改召回和反思参数，不更改生活活跃度。');
    const dmChoice=data.social?.dmChoice||'custom';
    quickSetSelected('quick-dm-choice',data.social?.recommendDm===true?'free':dmChoice);
    quickStatus('quick-dm-current',(data.social?.recommendDm===true?'默认预选「自由交流」，确认保存后才授权陌生人回复。':'')+'当前已保存：'+({paused:'暂停后台私信',friends:'仅限授权联系人',free:'自由交流',custom:'原有自定义权限（保留不覆盖）'}[dmChoice])+'；白名单和渠道限额不在此重置。');
    const shareChoice=data.social?.shareChoice||'custom';
    quickSetSelected('quick-share-choice',shareChoice);
    quickStatus('quick-share-current','当前：'+({autonomous:'自主分享已授权',paused:'主动分享已暂停',custom:'原有自定义授权（保留不覆盖）'}[shareChoice])+' · 不设旧版每日分享次数硬上限；实际发不发由鱼鱼选择。');
    renderSetupGuide(onboarding);
  };
  document.querySelectorAll('input[name="quick-memory-choice"]').forEach(x=>x.addEventListener('change',quickMemoryDescription));
  const quickConfirmSave=async(kind,body,statusId,label)=>{
    if(!quickOptions)throw Error('快速设置尚未加载，请刷新本页');
    const preview=await request('/onboarding/quick/save',{kind,...body,previewOnly:true});
    const changed=Object.entries(preview.changed||{});
    if(!changed.length&&!(kind==='life'&&quickOptions.recommendLife===true)&&!(kind==='social'&&body.channel==='dm'&&quickOptions.social.recommendDm===true)){quickStatus(statusId,'当前配置与所选方案一致，无需保存。');if(kind==='life'&&wizardMounted==='life'&&wizardIsActive()){for(const field of $('quick-life-section').querySelectorAll('input'))settingDraftTracker.committed(field);summarizeSaveDrafts();$('fs-wizard-feedback').textContent='当前生活节奏已保存，可继续下一步。';}return}
    const lifeLabels={masterEnabled:'大肥鱼总开关',lifeAgentMode:'自主生活',autonomousPlannerEnabled:'自主计划员',autonomousPlannerMinutes:'生活考虑间隔',autonomousPlannerDailyLimit:'每日生活考虑额度',videoAgentMinIntervalMinutes:'视频探索最短间隔',videoAgentReadTargetPerRound:'每轮视频阅读目标',videoAgentPickTargetPerRound:'每轮视频挑选目标',peakValley:'旧视频定时方式',autonomousPlannerStartHour:'生活开始时间',autonomousPlannerEndHour:'生活结束时间'};
    const lifeValue=(key,v)=>key==='lifeAgentMode'?({active:'开启',off:'暂停',shadow:'仅观察'}[v]||'暂停'):typeof v==='boolean'?(v?'开启':'关闭'):typeof v==='number'?v+(key.includes('Minutes')?' 分钟':key.includes('Hour')?' 时':key.includes('DailyLimit')?' 次/日':key.includes('PerRound')?' 个':''):String(v??'未设置');
    const describe=kind==='life'?changed.map(([key,value])=>(lifeLabels[key]||'其他生活参数')+'：'+lifeValue(key,value.before)+' → '+lifeValue(key,value.after)).join('；'):changed.slice(0,12).map(([key,value])=>(quickLabels[key]||key)+'：'+JSON.stringify(value.before)+' → '+JSON.stringify(value.after)).join('；');
    const description=kind==='social'&&body.channel==='dm'&&!changed.length?'确认保留所选交流方案，现有发送权限不变。':kind==='life'?'将保存「'+(body.mode==='active'?'开启自主生活':'暂停自主探索')+' · '+({quiet:'安静',natural:'自然',lively:'活跃',custom:'自定义'}[body.pace]||'保留当前节奏')+'」。'+describe+'。不增加任何社交外发权限。':'将修改 '+changed.length+' 个现有配置字段：'+describe+'。没有自动外发操作；只有确认后保存。';
    if(!await confirmAction({title:'确认保存'+label+'？',description,confirmLabel:'确认保存'}))return;
    const confirm=kind==='life'?'APPLY_QUICK_LIFE':kind==='memory'?'APPLY_QUICK_MEMORY':'APPLY_QUICK_SOCIAL';
    const result=await request('/onboarding/quick/save',{kind,...body,previewOnly:false,confirm});
    if(result.localVerified!==true)throw Error('未取得插件配置回读确认，不能显示保存成功，请刷新核对');
    await loadQuickOptions();
    void loadRuntimeControls();
    if(kind==='life'&&wizardMounted==='life'&&wizardIsActive()){for(const field of $('quick-life-section').querySelectorAll('input'))settingDraftTracker.committed(field);summarizeSaveDrafts();$('fs-wizard-feedback').textContent='生活节奏已保存，可继续下一步。';}
    const nativeWarning=result.host?.ok===false;
    quickStatus(statusId,label+'已保存并经配置回读确认。'+(nativeWarning
      ?'当前插件已使用新设置；DSH 原生设置镜像暂未同步（不影响本插件生效）。原因：'+String(result.host?.error||'宿主不支持本次写入').slice(0,170)
      :'已同步到 DSH 原生设置。'));
    message(label+'已保存并生效'+(nativeWarning?'；DSH 原生设置镜像未同步，可在状态栏查看原因。':'。'));
  };
  $('quick-life-save').addEventListener('click',()=>run(async()=>{
    const mode=quickSelected('quick-life-mode'),pace=quickSelected('quick-life-pace');
    if(mode==='active'&&pace==='custom')throw Error('启用自定义生活需要先到「生活设置」补齐时间与额度参数');
    if(!['active','off'].includes(mode))throw Error('请先选择生活开关');
    await quickConfirmSave('life',{mode,pace,revision:quickOptions.life.revision,enableMaster:mode==='active'},'quick-life-current','自主生活');
  }));
  $('quick-memory-save').addEventListener('click',()=>run(async()=>{
    const choice=quickSelected('quick-memory-choice');
    if(!['gentle','balanced','curious','custom'].includes(choice))throw Error('请选择记忆方案');
    await quickConfirmSave('memory',{choice,revision:quickOptions.memory.revision},'quick-memory-current','记忆与反思');
  }));
  $('quick-dm-save').addEventListener('click',()=>run(async()=>{
    const choice=quickSelected('quick-dm-choice');
    if(!['paused','friends','free'].includes(choice))throw Error('请选择私信方案；保留自定义无需保存');
    await quickConfirmSave('social',{channel:'dm',choice,revision:quickOptions.social.revision},'quick-dm-current','私信自主权限');
  }));
  $('quick-share-save').addEventListener('click',()=>run(async()=>{
    const choice=quickSelected('quick-share-choice');
    if(!['paused','autonomous'].includes(choice))throw Error('请选择分享方案；保留自定义无需保存');
    await quickConfirmSave('social',{channel:'share',choice,revision:quickOptions.social.revision},'quick-share-current','自主视频兴趣分享');
  }));
  // First Start: versioned welcome gate. Showing is required for existing users
  // too, but the B站 credential and the historical settings are never reset.
  let firstStartTimer=null;
  // UI-only dependency observation. Never use it as a host permission grant.
  let setupMainReady=null,setupMainInstalling=false;
  // A presentation-only wizard. Existing controls are moved, never cloned.
  // The backend welcome / account / capability gates remain authoritative.
  const wizardStages=['runtime','account','model','defaults','core','session','receive','embedding','vision','voice','life','finish'];
  const wizardCopy={runtime:['🛠','安装运行环境','点击安装，等待必需环境检查通过；原生实时接收无需浏览器。'],account:['🔑','登录 B站','扫码后完成账号确认。'],model:['✧','为鱼鱼准备默认模型','选择一次模型，完成后台准备与文字验证。日常思考、交流和视频探索将默认使用它；以后可在 AI 模型页单独调整。'],defaults:['✧','配置文字模型','只从已通过 Headless 文字连接验证的模型中选择默认模型，再设置思考深度与人生反思模型。'],core:['✓','基础配置已就绪','接下来绑定主 Session，完成必需的本地语义回忆，再按需配置视频增强。'],session:['💬','连接主 Session','列表仅显示在线、未归档的 DSH 会话。找不到时先打开目标会话，再刷新列表；也可以稍后设置。'],receive:['🔔','B站实时消息接收','复用上一步的 B站登录，原生私信接收无需安装浏览器或再次扫码。互动仍使用 HTTP。浏览器仅为可选兼容方式。'],embedding:['◎','本地语义回忆','无需安装 Ollama 或 Python。插件下载约 639 MB 的本地模型及 llama.cpp 运行时（GPU 优先，CPU 兼容回退）；开始安装后可继续选择视觉模型，最后必须通过模型与索引检查；原始记忆不上传。'],vision:['👁','视频画面理解',mobileLocal()?'手机本机引擎推荐 DSH 远程视觉模型。手机内置视觉推理时间较长，可能引起发热及耗电；可稍后在 AI 模型页配置并验收远程模型。':'推荐安装内置视觉模型；若已安装Ollama，可以使用Ollama安装视觉模型；若要使用远程视觉模型，可稍后在AI模型页中配置。'],voice:['♫','视频语音识别','先安装 FFmpeg 并通过视频解码自测，再安装所选语音模型。保存设置后自行继续；也可稍后设置。'],life:['🐟','选择生活节奏','推荐自然节奏；其他社交权限仍单独授权。'],finish:['✓','配置引导结束','已保存的配置会保留；未完成的增强项可随时返回。']};
  let wizardDefaultDone=false,wizardLifeChoiceSet=false,wizardReflectionFollowsDefault=false;
  let wizardPaused=false,wizardMounted='',wizardOptional='',wizardModelQueue=Promise.resolve(),wizardEmbeddingRequested=false,embeddingPreparing=false;
  let wizardPreparing=false,wizardReadFailed=false;
  const wizardMoved=new Map();
  try{const saved=sessionStorage.getItem('dafeiyu-setup-step-v3');if(saved==='memory')wizardOptional='embedding';else if(wizardStages.includes(saved)&&!['defaults','core'].includes(saved))wizardOptional=saved}catch{}
  const rememberWizard=step=>{wizardOptional=step;try{if(step)sessionStorage.setItem('dafeiyu-setup-step-v3',step);else sessionStorage.removeItem('dafeiyu-setup-step-v3')}catch{}};
  const moveWizardControl=el=>{if(!el||wizardMoved.has(el))return;const marker=document.createComment('setup-control-home');el.before(marker);wizardMoved.set(el,marker);$('fs-wizard-content').append(el);if(el.tagName==='DETAILS')el.open=true;};
  const restoreWizardControls=()=>{if(wizardMounted==='life')wizardLifeChoiceSet=false;$('fs-wizard-vision-save')?.parentElement?.remove();wizardReadFailed=false;for(const [el,marker] of [...wizardMoved].reverse()){marker.replaceWith(el)}wizardMoved.clear();$('fs-wizard-content').replaceChildren();$('fs-wizard-content').inert=false;$('fs-wizard-content').removeAttribute('aria-busy');wizardEmbeddingRequested=false;wizardPreparing=false;wizardMounted='';$('quick-embedding-next').hidden=true;};
  const wizardIsActive=()=>active==='firststart'&&$('panel-firststart').dataset.progressive==='true';
  const wizardFlow=state=>state?.guideRequired===true&&!platformEnabled(state)?['session','embedding','finish']:wizardStages.filter(x=>x!=='defaults'&&x!=='core');
  const embeddingStepReady=()=>localEmbeddingEnabled||(platformEnabled(onboarding)&&embeddingPreparing);
  // Project the same existing readiness to an action directly beside the model
  // progress. The final guide still requires verified model and index readiness.
  const renderEmbeddingWizardNext=()=>{
    const inline=$('quick-embedding-next'),button=$('quick-embedding-next-button');
    const inStep=wizardMounted==='embedding'&&wizardIsActive()&&!mobileViewOnly;
    const ready=inStep&&embeddingStepReady();
    inline.hidden=!inStep||!ready;button.disabled=!ready;button.dataset.readinessDisabled=String(!ready);
    if(ready){const text=localEmbeddingEnabled?'模型和索引已就绪，可以继续下一步。':'下载／准备将在后台继续，无需停留在本页。现在可继续配置视觉模型；结束引导前仍需语义模型及索引实际就绪。';$('quick-embedding-next-text').textContent=text;button.textContent=localEmbeddingEnabled?'继续下一步':'后台继续，进入下一步';}
  };
  const wizardAdvance=()=>{if(wizardPreparing||settingDrafts.size||wizardMounted==='embedding'&&!embeddingStepReady())return;const stages=wizardFlow(onboarding),index=stages.indexOf(wizardMounted);if(index>=0&&index<stages.length-1){rememberWizard(stages[index+1]);renderSetupGuide(onboarding)}};
  const wizardDraftSafe=async()=>{if(wizardPreparing){message('正在读取配置，请稍后操作。',true);return false}if(!settingDrafts.size)return true;if(!await confirmAction({title:'尚有未保存的设置',description:'可以返回保存，也可以放弃本次修改。已经保存的设置不受影响。',confirmLabel:'放弃未保存的修改'}))return false;settingDraftTracker.discard();summarizeSaveDrafts();return true};
  const initialMemoryModelDefaults=(state,current,provider,model)=>state?.lifeSetupPending===true&&state?.welcomeCompleted!==true&&!current.mainSessionMemoryModelProvider&&!current.mainSessionMemoryModelId?{mainSessionMemorySemanticEnabled:true,mainSessionMemoryModelProvider:provider,mainSessionMemoryModelId:model}:{};
  const wizardInlineButton=(id,label,fn)=>{const bar=node('div','','wizard-inline-toolbar'),button=btn(label,async()=>{if(id!=='fs-wizard-retry'&&wizardReadFailed)throw Error('请先重新读取配置，避免覆盖已有设置。');await fn()},'primary');button.id=id;button.disabled=mobileViewOnly;bar.append(button);$('fs-wizard-content').append(bar);return button};
  const prepareWizardModels=stage=>{wizardModelQueue=wizardModelQueue.catch(()=>{}).then(async()=>{
    if(wizardMounted!==stage)return;
    const content=$('fs-wizard-content');wizardPreparing=true;wizardReadFailed=false;content.inert=true;content.setAttribute('aria-busy','true');
    try{
      if(['model','defaults'].includes(stage)){
        const {config:c={},hostTaskRoutes=null}=await request('/config');if(!await loadHeadlessModels())throw Error('文字模型目录读取失败');if(wizardMounted!==stage)return;
        renderModelDropdowns(c,hostTaskRoutes);
        const provider=$('models-default-provider'),model=$('models-default-model');
        $('models-default-summary').textContent=provider.value&&model.value?'已选择：'+provider.value+' / '+model.value:'请选择一个默认模型。';
        updateWizardModelFinish();for(const field of content.querySelectorAll('input,select'))settingDraftTracker.committed(field);
      }else if(stage==='session'){
        mainSessionDirectoryLoaded=false;const data=await request('/main-session');if(wizardMounted!==stage)return;renderMainSessionDirectory(data,{forceSelection:true});
      }else if(stage==='vision'){
        await loadModels({wizard:true});
      }else if(stage==='voice'){await loadVideoAux();}
      if(wizardMounted===stage){$('fs-wizard-feedback').textContent='';$('fs-wizard-retry')?.parentElement.remove();}
    }catch(e){if(wizardMounted===stage){wizardReadFailed=true;$('fs-wizard-feedback').textContent='部分状态暂不可读取：'+String(e?.message||e).slice(0,130);if(!$('fs-wizard-retry'))wizardInlineButton('fs-wizard-retry','重新读取配置',()=>prepareWizardModels(stage));}}
    finally{if(wizardMounted===stage){wizardPreparing=false;content.inert=false;content.removeAttribute('aria-busy');}}
  });return wizardModelQueue;};
  const mountWizardPage=stage=>{
    if(wizardMounted===stage)return;
    restoreWizardControls();wizardMounted=stage;$('fs-wizard-feedback').textContent='';
    const page=$('fs-wizard-page');page.classList.remove('wizard-arrive');void page.offsetWidth;page.classList.add('wizard-arrive');
    if(stage==='runtime')moveWizardControl($('fs-deps-card'));
    if(stage==='account')moveWizardControl($('fs-bili-state').closest('.fs-step'));
    if(stage==='model'){
      moveWizardControl($('wizard-default-model-panel'));
      const status=node('section','','wizard-headless-status');status.id='fs-wizard-headless-status';status.setAttribute('role','group');status.setAttribute('aria-label','所选模型的后台准备状态');
      status.innerHTML='<div class="wizard-headless-status-head"><span id="fs-wizard-headless-status-icon" class="wizard-headless-status-icon" aria-hidden="true">…</span><div class="wizard-headless-status-copy"><strong id="fs-wizard-headless-status-title">正在检查所选模型</strong><p id="fs-wizard-headless-status-detail" role="status" aria-live="polite"></p></div></div><p id="fs-wizard-headless-status-providers" class="wizard-headless-status-providers"></p>';
      $('fs-wizard-content').append(status);
      const prepare=wizardInlineButton('fs-wizard-prepare-model','准备并验证所选模型',async()=>{
        const provider=$('models-default-provider').value,model=$('models-default-model').value,reasoningEffort=$('models-default-effort').value.trim();
        const p=headlessProviders.find(x=>x.id===provider&&x.models?.includes(model));
        if(!p)throw Error('请先选择已检测到的 DSH 模型。');
        if(hostModelAvailable!==true)throw Error('DSH 宿主模型服务暂不可用，请检查后重新检测。');
        if(!await confirmAction({title:'验证所选模型',description:'将使用 DSH 宿主模型和所选思考深度，无需同步。执行一次真实文字连接验证，可能产生模型费用。',confirmLabel:'确认并验证'}))return;
        if(wizardMounted!=='model'||$('models-default-provider').value!==provider||$('models-default-model').value!==model||$('models-default-effort').value.trim()!==reasoningEffort)throw Error('所选模型已变化，请重新准备。');
        const controls=[$('models-default-provider'),$('models-default-model'),$('models-default-effort')];controls.forEach(x=>x.disabled=true);
        try{
          $('fs-wizard-feedback').textContent='正在验证后台文字连接…';
          await request('/headless-model/verify',{profile:headlessProfile(),provider,model,reasoningEffort});
          if(!await loadHeadlessModels()||!wizardModelVerified(provider,model,reasoningEffort))throw Error('未取得所选模型的有效验证回执。');
          const state=await request('/onboarding/status');renderFirstStart(state);$('fs-wizard-feedback').textContent='所选模型后台文字连接已验证。可以保存并继续。';
        }catch(e){await loadHeadlessModels();$('fs-wizard-feedback').textContent='后台准备未完成：'+String(e.message||e);throw e}finally{controls.forEach(x=>x.disabled=mobileViewOnly);updateWizardModelFinish();}
      });
      const advanced=node('details','','wizard-provider-details');advanced.id='fs-wizard-model-advanced';advanced.append(node('summary','高级：管理其他后台模型 / 重新检测'));$('fs-wizard-content').append(advanced);const panel=$('headless-model-sync-panel');moveWizardControl(panel);advanced.append(panel);panel.open=true;
      const finishModels=wizardInlineButton('fs-wizard-default-save','保存默认模型并继续',async()=>{
        const provider=$('models-default-provider').value,model=$('models-default-model').value;
        const valid=(p,m)=>wizardModelVerified(p,m);
        if(!await loadHeadlessModels()||!valid(provider,model))throw Error('请选择当前已通过文字连接验证的默认模型。');
        const payload={pluginDefaultModelProvider:provider,pluginDefaultModelId:model,pluginDefaultModelReasoningEffort:$('models-default-effort').value.trim()};
        const current=(await request('/config')).config||{};
        Object.assign(payload,initialMemoryModelDefaults(onboarding,current,provider,model));
        const saved=await request('/config',{...payload,...(!payload.pluginDefaultModelReasoningEffort?{clear:['pluginDefaultModelReasoningEffort']}:{})});if(saved.localVerified!==true)throw Error('未取得模型保存回执');
        const actual=(await request('/config')).config||{};if(Object.entries(payload).some(([k,v])=>typeof v==='boolean'?actual[k]!==v:String(actual[k]||'')!==v))throw Error('模型回读不一致，请重新检查');
        for(const field of $('fs-wizard-content').querySelectorAll('input,select'))settingDraftTracker.committed(field);summarizeSaveDrafts();const state=await request('/onboarding/status');if(state.requiredReady!==true||setupMainReady!==true)throw Error('必要项尚未通过后台检查，请重试。');if(state.welcomeCompleted!==true)await request('/onboarding/complete',{skipped:[...skipFirstStart]});wizardDefaultDone=true;rememberWizard('session');await loadFirstStart();message('默认模型已保存，继续连接主 Session。');
      });finishModels.classList.add('wizard-finish-models');const saveBar=finishModels.parentElement;prepare.parentElement.append(finishModels);saveBar.remove();
      renderWizardHeadlessStatus();void prepareWizardModels(stage);
    }
    if(stage==='session'){
      moveWizardControl($('main-session-id').closest('.main-session-picker'));moveWizardControl($('main-session-save'));void prepareWizardModels(stage);
    }
    if(stage==='receive'){
      // The receiver is an optional enhancement. Keep an explicit skip above
      // the long diagnostic section, and reuse the original dependency log.
      const skip=wizardInlineButton('fs-wizard-receive-skip','继续下一步',async()=>{if(wizardMounted==='receive'&&await wizardDraftSafe()&&wizardMounted==='receive')wizardAdvance()});
      skip.classList.remove('primary');
      const card=$('fs-browser-login-heading').closest('.settings-section');moveWizardControl(card);
      const details=$('fs-main-deps-details');moveWizardControl(details);details.open=false;
      $('fs-browser-compatibility').insertBefore(details,$('fs-browser-login-diagnostics'));
      void loadBrowserLogin();
    }
    if(stage==='embedding'){localEmbeddingEnabled=false;embeddingPreparing=false;renderEmbeddingWizardNext();$('fs-wizard-continue').disabled=true;$('fs-wizard-continue').dataset.readinessDisabled='true';moveWizardControl($('quick-embedding-section'));void renderEmbeddingStatus().then(()=>{if(wizardMounted==='embedding'&&!localEmbeddingEnabled)pollEmbeddingStatus()}).catch(()=>{if(wizardMounted==='embedding'){localEmbeddingEnabled=false;$('quick-embedding-status').textContent='暂时无法读取本地模型状态，请点击安装／检查按钮重试。';$('fs-wizard-feedback').textContent='未取得模型及索引就绪回执，暂不能继续。';}});}
    if(stage==='vision'){
      // Image-model acceptance is independent of real-video decoding. FFmpeg belongs to the next stage.
      moveWizardControl($('models-vision-shell'));$('models-vision-settings').open=true;
      void prepareWizardModels(stage);
    }
    if(stage==='voice'){moveWizardControl($('models-ffmpeg-badge').closest('.video-aux-card'));moveWizardControl($('models-whisper-badge').closest('.video-aux-card'));moveWizardControl($('models-aux-save').parentElement);moveWizardControl($('models-aux-save-status'));void prepareWizardModels(stage);}
    if(stage==='life'){moveWizardControl($('quick-life-section'));if(quickOptions&&!wizardLifeChoiceSet){projectQuickLife(quickOptions);wizardLifeChoiceSet=true;}}
    if(wizardIsActive()){try{$('fs-guide-next-title').focus({preventScroll:true});if(stage!=='runtime')$('fs-guided-setup').scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})}catch{}}
  };
  const renderSetupGuide=state=>{
    const required=state?.guideRequired===true&&!mobileViewOnly,local=required&&!platformEnabled(state);
    const available=capabilitiesReady(state)&&(platformEnabled(state)||local),completed=(state?.welcomeCompleted??state?.completed)===true;
    const panel=$('fs-guided-setup'),on=available&&(required||!wizardPaused)&&(!completed||!!wizardOptional||required)&&active==='firststart';
    panel.hidden=!on;$('panel-firststart').dataset.progressive=String(on);panel.dataset.wizard=String(on);$('management-shell').dataset.setupWizard=String(on);
    if(!on){restoreWizardControls();return;}
    const checks=[setupMainReady,state?.biliVerified===true,state?.headlessVerified===true],count=checks.filter(v=>v===true).length,next=checks.findIndex(v=>v!==true);
    const stages=wizardFlow(state);
    if(local&&!stages.includes(wizardOptional))rememberWizard('session');
    const reviewEarlier=completed&&stages.includes(wizardOptional)&&(next<0||stages.indexOf(wizardOptional)<=next);
    const stage=local?wizardOptional:reviewEarlier?wizardOptional:next>=0?wizardStages[next]:(!completed||required&&!wizardOptional)?'model':wizardOptional||'session';
    const displayStage=stage;
    for(const [i,name] of ['runtime','account','model'].entries()){
      const el=$('fs-guide-'+name);el.dataset.state=checks[i]===true?'done':i===next?'current':'waiting';el.setAttribute('aria-current',i===next?'step':'false');
      $('fs-guide-'+name+'-status').textContent=checks[i]===true?'已就绪':i===0&&setupMainInstalling?'安装中':checks[i]===null?'待检测':'待完成';
    }
    panel.dataset.complete='false';$('fs-guide-kicker').textContent='逐步配置';$('fs-guide-title').textContent=required&&completed?'检查新版配置 · 保留现有设置':'开始使用大肥鱼';$('fs-guide-count').textContent=local?'独立记忆 · 无需登录 B站':count+' / 3 必要项就绪';$('fs-wizard-exit').hidden=required;
    $('fs-guide-runtime').parentElement?.classList?.toggle('local-guide-steps',local);
    const index=wizardStages.indexOf(displayStage),flowIndex=stages.indexOf(displayStage);$('fs-guide-fill').dataset.progress=String(count);$('fs-guide-fill').style.width=(flowIndex/(stages.length-1)*100)+'%';$('fs-wizard-page').dataset.stage=displayStage;
    $('fs-wizard-step').textContent='步骤 '+(flowIndex+1)+' / '+stages.length;$('fs-wizard-icon').textContent=wizardCopy[displayStage][0];$('fs-guide-next-title').textContent=wizardCopy[displayStage][1];$('fs-guide-next-detail').textContent=wizardCopy[displayStage][2];
    $('fs-guide-next').hidden=true;$('fs-guide-life').hidden=true;$('fs-guide-finish-later').hidden=true;
    $('fs-wizard-back').hidden=flowIndex===0||(!local&&!completed&&index<=2);$('fs-wizard-skip').hidden=index<5||stage==='finish'||stage==='embedding';$('fs-wizard-skip').disabled=mobileViewOnly;$('fs-wizard-skip').textContent='稍后设置';
    const proceed=$('fs-wizard-continue');const earlierReady=completed&&index<2&&checks[index]===true;proceed.hidden=(index<4&&!earlierReady)||stage==='session';proceed.disabled=mobileViewOnly||(stage==='core'&&state?.requiredReady!==true||stage==='embedding'&&!embeddingStepReady());proceed.dataset.readinessDisabled=String(proceed.disabled);proceed.textContent=stage==='core'?'完成基础设置，继续':stage==='finish'?(state?.guideRequired===true?'开始页面导览':'完成配置'):'继续下一步';
    mountWizardPage(stage);if(stage==='core'&&state?.requiredReady!==true)$('fs-wizard-feedback').textContent='必要项尚未全部通过后台检查，请刷新状态。';
  };
  const revealMainDependencyCard=async()=>{
    if(active!=='firststart'||!platformEnabled(onboarding))return;
    if(wizardIsActive()&&wizardMounted!=='runtime'&&(onboarding?.welcomeCompleted??onboarding?.completed)===true){
      if(!await wizardDraftSafe()||active!=='firststart')return;
      rememberWizard('runtime');renderSetupGuide(onboarding);
    }
    revealTarget($('fs-deps-card'));
  };
  const launchWizard=step=>{wizardPaused=false;if((onboarding?.welcomeCompleted??onboarding?.completed)===true&&onboarding?.guideRequired!==true)rememberWizard(step||wizardOptional||'session');renderSetupGuide(onboarding)};
  $('fs-wizard-launch').addEventListener('click',()=>launchWizard());
  $('fs-wizard-video').addEventListener('click',()=>launchWizard('vision'));
  $('fs-headless-open').addEventListener('click',()=>{if((onboarding?.welcomeCompleted??onboarding?.completed)===true)void switchTab('models');else launchWizard();});
  $('fs-wizard-exit').addEventListener('click',async()=>{if(onboarding?.guideRequired===true||!await wizardDraftSafe())return;wizardPaused=true;renderSetupGuide(onboarding);});
  $('fs-wizard-back').addEventListener('click',async()=>{if(!await wizardDraftSafe())return;const stages=wizardFlow(onboarding),i=stages.indexOf(wizardMounted);if(i>0&&((onboarding?.welcomeCompleted??onboarding?.completed)===true||!platformEnabled(onboarding)||i>2)){rememberWizard(stages[i-1]);renderSetupGuide(onboarding)}});
  $('fs-wizard-skip').addEventListener('click',async()=>{if(wizardMounted!=='embedding'&&await wizardDraftSafe())wizardAdvance()});
  $('quick-embedding-next-button').addEventListener('click',()=>{if(wizardMounted==='embedding'&&embeddingStepReady()&&!mobileViewOnly)$('fs-wizard-continue').click()});
  $('fs-wizard-continue').addEventListener('click',()=>run(async()=>{
    if(wizardPreparing||wizardReadFailed||settingDrafts.size)throw Error('请先读取并完成当前步骤的设置保存。');
    if(['runtime','account'].includes(wizardMounted)){const state=await request('/onboarding/status');if(!(state.welcomeCompleted??state.completed)|| (wizardMounted==='runtime'?setupMainReady!==true:state.biliVerified!==true))throw Error('当前必要项尚未就绪。');rememberWizard(wizardMounted==='runtime'?'account':'model');renderSetupGuide(state);return;}
    if(wizardMounted==='core'){
      const state=await request('/onboarding/status');if(state.requiredReady!==true||setupMainReady!==true)throw Error('必要项尚未通过检查');
      const catalog=await loadHeadlessModels(),c=(await request('/config')).config||{};
      if(!catalog||!wizardModelVerified(c.pluginDefaultModelProvider,c.pluginDefaultModelId,String(c.pluginDefaultModelReasoningEffort||''))){wizardDefaultDone=false;renderSetupGuide(state);throw Error('默认模型验证状态已变化，请重新检查并保存。');}
      rememberWizard('session');if(state.welcomeCompleted!==true)await request('/onboarding/complete',{skipped:[...skipFirstStart]});await loadFirstStart();return;
    }
    if(wizardMounted==='finish'){const needsTour=onboarding?.guideRequired===true;if(needsTour){await renderEmbeddingStatus();if(!localEmbeddingEnabled){rememberWizard('embedding');renderSetupGuide(onboarding);throw Error('请先完成必需的本地语义回忆安装与索引准备。');}const done=await request('/onboarding/quick/finish',{revision:onboarding.guideRevision,confirm:'FINISH_GUIDE'});if(done.guideRequired!==false)throw Error('尚未取得新版引导完成回执');await loadFirstStart();}rememberWizard('');wizardPaused=true;renderSetupGuide(onboarding);if(needsTour)await startSetupTour();return;}
    if(wizardMounted==='vision'){
      if($('models-vision-mode').value==='independent_dsh'){wizardAdvance();return;}
      const c=(await request('/config')).config||{};
      if(c.visionMode!==$('models-vision-mode').value)throw Error('请先启用当前选择的视觉方式，或稍后设置。');
      if(c.visionEnabled!==true)throw Error('画面观察尚未启用；如不需要请选择稍后设置。');
      if(c.visionMode==='independent_local'){const v=await request('/local-vision/status');if(!v.running||!v.models?.some(m=>m.id===v.active&&m.verified&&m.installed))throw Error('请先完成本地视觉模型图片验收与启用。');}
      else if(c.visionMode==='independent_native'){const v=await request('/llama-vision/status');if(!v.runtime?.installed||!v.models?.some(m=>m.id===v.active&&m.filesPresent))throw Error('内置视觉资源尚未就绪。');}
      else{const v=await request('/dsh-vision/status');if(v.verified!==true)throw Error('已有 DSH 视觉模型尚未通过图片验收；可稍后在 AI 模型页处理。');}
    }
    if(wizardMounted==='voice'){const aux=await request('/video-dependencies/status');const c=(await request('/config')).config||{};if(c.transcribe===true&&(aux.ffmpeg?.available!==true||aux.ffmpeg?.decodeTest?.ok!==true||aux.whisper?.environmentReady!==true||aux.whisper?.modelCached!==true))throw Error('请完成 FFmpeg 解码自测，再保存并安装所选语音模型；语音可稍后设置。');}
    if(wizardMounted==='embedding'){await renderEmbeddingStatus();if(!embeddingStepReady())throw Error('请先开始安装本地模型；最后仍须通过模型及索引检查。');}
    if(wizardMounted==='life'&&quickOptions?.recommendLife===true)throw Error('请保存生活节奏，或选择稍后设置。');
    wizardAdvance();
  }));
  // Intro after explicit setup completion. Read-only navigation to existing controls.
  const setupTourStops=[
    ['life-agent','life-behavior-title','鱼鱼正在做 · 行动树','这里演示从发现机会到选择、执行和回执的过程。演示不代表真实行动；平时没有回执不算完成。'],
    ['life','neural-memory-viewport','鱼的记忆 · 神经回忆场','这些点是教程专用的虚拟记忆。结束后才显示真实经历；平时可搜索、点击节点查看来源。'],
    ['life','life-memory-health-panel','鱼的记忆 · 健康面板','这里用演示数字说明容量、遗忘和淘汰；教程结束后显示真实账本。记忆设置位于页面顶部。'],
    ['models','headless-model-sync-panel','AI 模型 · 同步与验证','在这里同步与验证新模型；默认模型及专用路线可以在同一页调整。'],
    ['firststart','fs-owner-uid-section','主人 B站 UID','填写你自己的 B站空间 UID（不是鱼鱼登录的 UID），明确保存后才识别主人身份；不会自动授予其他社交权限。'],
    ['firststart','fs-choices-stage','快速设置 · 生活、记忆与社交','三组快速方案独立生效；选择后确认保存，社交权限不会随生活或记忆方案扩大。']
  ];
  const clearSetupTourTarget=()=>{
    setupTourDemo?.remove();setupTourDemo=null;
    setupTourTarget?.classList.remove('setup-tour-highlight','setup-tour-demo-target');setupTourTarget=null;
    // Defensive cleanup also covers an interrupted navigation/render.
    document.querySelectorAll('.setup-tour-highlight,.setup-tour-demo-target').forEach(e=>e.classList.remove('setup-tour-highlight','setup-tour-demo-target'));
    document.querySelectorAll('[data-setup-tour-demo]').forEach(e=>e.remove());
  };
  const closeSetupTour=()=>{
    setupTourEpoch++;setupTourIndex=-1;setupTourBusy=false;setupTourMotion?.abort();setupTourMotion=null;clearSetupTourTarget();
    delete $('setup-tour').dataset.phase;
    $('management-shell').inert=false;delete $('management-shell').dataset.setupTour;
    $('setup-tour').hidden=true;$('setup-tour-next').disabled=false;void loadRuntimeControls();
    const previous=setupTourPreviousFocus;setupTourPreviousFocus=null;
    if(previous?.isConnected&&previous.getClientRects().length)previous.focus({preventScroll:true});
    else document.querySelector(`.tabs [data-tab="${active}"]`)?.focus({preventScroll:true});
  };
  const attachSetupTourDemo=(id,target)=>{
    const templateId={'life-behavior-title':'setup-demo-action','neural-memory-viewport':'setup-demo-neural','life-memory-health-panel':'setup-demo-health'}[id];
    if(!templateId)return;
    const template=$(templateId);if(!template?.content)return;
    setupTourDemo=template.content.firstElementChild.cloneNode(true);
    target.classList.add('setup-tour-demo-target');target.appendChild(setupTourDemo);
  };
  // Only the tutorial owns these motions. Cancellation never completes a stale
  // step, focuses a hidden control or changes the current settings.
  const setupTourReducedMotion=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches===true;
  const setupTourDelay=(ms,signal,settle=false)=>new Promise(resolve=>{
    if(signal.aborted||(!settle&&setupTourReducedMotion()))return resolve();
    const finish=()=>{clearTimeout(timer);signal.removeEventListener('abort',finish);resolve()};
    const timer=setTimeout(finish,ms);signal.addEventListener('abort',finish,{once:true});
  });
  const setupTourAnimate=async(element,frames,duration,signal)=>{
    if(!element||signal.aborted||setupTourReducedMotion()||typeof element.animate!=='function')return;
    const animation=element.animate(frames,{duration,easing:'cubic-bezier(.22,.75,.25,1)',fill:'both'});
    const cancel=()=>animation.cancel();signal.addEventListener('abort',cancel,{once:true});
    try{await Promise.race([animation.finished,setupTourDelay(duration+150,signal)])}catch{}finally{signal.removeEventListener('abort',cancel);animation.cancel()}
  };
  const setupTourScroll=(target,signal)=>new Promise(resolve=>{
    const destination=()=>{
      const navBox=nav?.getBoundingClientRect(),barBox=returnBar&&!returnBar.hidden?returnBar.getBoundingClientRect():null;
      const top=Math.max(16,navBox?.bottom>0?Math.min(navBox.bottom,window.innerHeight*.32):0,barBox?.bottom>0?Math.min(barBox.bottom,window.innerHeight*.32):0)+16;
      const max=Math.max(0,document.documentElement.scrollHeight-window.innerHeight);
      return Math.max(0,Math.min(max,window.scrollY+target.getBoundingClientRect().top-top));
    };
    const from=window.scrollY,to=destination(),distance=Math.abs(to-from);
    if(signal.aborted)return resolve();
    if(setupTourReducedMotion()||distance<3){
      window.scrollTo({top:to,behavior:'instant'});
      // Wait for the sticky navigation and expanded demo layout to settle,
      // then correct without adding motion for reduced-motion users.
      void setupTourDelay(120,signal,true).then(()=>{if(!signal.aborted&&target.isConnected)window.scrollTo({top:destination(),behavior:'instant'});resolve()});return
    }
    const duration=Math.min(900,Math.max(380,280+distance*.24));let frame=0,start=null;
    const finish=()=>{cancelAnimationFrame(frame);clearTimeout(timeout);signal.removeEventListener('abort',finish);resolve()};
    const tick=time=>{
      if(signal.aborted||!target.isConnected)return finish();
      if(start===null)start=time;
      const t=Math.min(1,(time-start)/duration),ease=t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;
      window.scrollTo({top:from+(destination()-from)*ease,behavior:'instant'});
      if(t<1)frame=requestAnimationFrame(tick);else finish();
    };
    // Avoid hanging when a background tab throttles animation frames.
    const timeout=setTimeout(()=>{if(!signal.aborted&&target.isConnected)window.scrollTo({top:destination(),behavior:'instant'});finish()},duration+250);
    signal.addEventListener('abort',finish,{once:true});frame=requestAnimationFrame(tick);
  });
  const showSetupTour=async()=>{
    if(setupTourBusy||mobileViewOnly)return;
    const epoch=setupTourEpoch,motion=new AbortController(),signal=motion.signal;
    setupTourMotion=motion;setupTourBusy=true;$('setup-tour-next').disabled=true;
    const current=()=>epoch===setupTourEpoch&&setupTourIndex>=0&&!signal.aborted;
    const stage=(phase,copy)=>{$('setup-tour').dataset.phase=phase;$('setup-tour-copy').textContent=copy};
    try{
      clearSetupTourTarget();
      while(current()&&setupTourIndex<setupTourStops.length){
        const [tab,id,title,copy]=setupTourStops[setupTourIndex];
        if(tabAvailable(tab)&&$(id)){
          $('setup-tour-title').textContent=title;
          $('setup-tour-count').textContent=(setupTourIndex+1)+' / '+setupTourStops.length;
          $('setup-tour-next').textContent='前往下一处…';
          if(active!==tab){
            stage('leaving','鱼鱼带你去下一页…');
            await setupTourAnimate($('panel-'+active),[{opacity:1,transform:'translateY(0)'},{opacity:.15,transform:'translateY(-8px)'}],180,signal);
            if(!current())return;
            const navigation=switchTab(tab,setupTourNavigation);
            window.scrollTo({top:0,behavior:'instant'});
            stage('entering','已切换页面，先看看这里…');
            await Promise.all([navigation,setupTourAnimate($('panel-'+tab),[{opacity:.15,transform:'translateY(12px)'},{opacity:1,transform:'translateY(0)'}],320,signal)]);
            if(!current())return;
            if(active!==tab){closeSetupTour();return;}
            await setupTourDelay(180,signal);
          }
          if(!current())return;
          const anchor=$(id),target=id==='life-behavior-title'?anchor?.closest('.life-behavior-card'):anchor;
          if(workspaceAnchorAvailable(target)){
            setupTourTarget=target;attachSetupTourDemo(id,target);
            for(let parent=target;parent;parent=parent.parentElement)if(parent.tagName==='DETAILS')parent.open=true;
            if(!target.getClientRects().length){clearSetupTourTarget();setupTourIndex++;continue;}
            stage('scrolling','正在滑到这一处，马上就到…');
            await setupTourDelay(80,signal);if(!current())return;
            await setupTourScroll(target,signal);if(!current())return;
            if(!target.isConnected||!target.getClientRects().length){clearSetupTourTarget();setupTourIndex++;continue;}
            target.classList.add('setup-tour-highlight');stage('arrived',copy);
            $('setup-tour-title').textContent=title;$('setup-tour').hidden=false;
            $('setup-tour-next').textContent=setupTourIndex===setupTourStops.length-1?'完成导览':'下一处';
            $('setup-tour-next').disabled=false;$('setup-tour-next').focus({preventScroll:true});return;
          }
        }
        setupTourIndex++;
      }
      if(current())closeSetupTour();
    }catch{if(current())closeSetupTour()}finally{if(epoch===setupTourEpoch){setupTourBusy=false;setupTourMotion=null;$('setup-tour-next').disabled=false;}}
  };
  const startSetupTour=async()=>{
    if(mobileViewOnly||setupTourIndex>=0||settingDrafts.size)return;
    setupTourPreviousFocus=document.activeElement;setupTourEpoch++;setupTourIndex=0;
    $('management-shell').inert=true;$('management-shell').dataset.setupTour='true';
    $('setup-tour').hidden=false;$('setup-tour-close').focus({preventScroll:true});
    try{await showSetupTour()}catch{closeSetupTour()}
  };
  $('setup-tour-next')?.addEventListener('click',()=>{if(!setupTourBusy&&setupTourIndex>=0){setupTourIndex++;void showSetupTour().catch(()=>closeSetupTour());}});
  $('setup-tour-close')?.addEventListener('click',closeSetupTour);
  $('setup-tour-replay')?.addEventListener('click',()=>{if(!wizardIsActive())void startSetupTour().catch(()=>closeSetupTour());});
  // Inert blocks pointer and keyboard access to the whole workspace; the
  // central switchTab guard also blocks programmatic/deep-link navigation.
  document.addEventListener?.('click',event=>{if(setupTourIndex>=0&&!event.target?.closest?.('#setup-tour')){event.preventDefault();event.stopImmediatePropagation()}},true);
  document.addEventListener?.('keydown',event=>{
    if(setupTourIndex<0)return;
    if(event.key==='Escape'){event.preventDefault();event.stopImmediatePropagation();closeSetupTour();return;}
    if(event.key==='Tab'){const controls=[$('setup-tour-close'),$('setup-tour-next')].filter(e=>!e.disabled);const i=controls.indexOf(document.activeElement);event.preventDefault();controls[(i+(event.shiftKey?-1:1)+controls.length)%controls.length].focus({preventScroll:true});}
  },true);
  const selectedCapabilities=()=>Object.fromEntries(capabilityKeys.map(k=>[k,$('fs-cap-'+k).checked]));
  const renderIntegrationChoice=()=>{
    const choices=$('fs-integration-mode'),save=$('fs-integration-save');
    const valid=choices.dataset.valid==='true',waiting=choices.dataset.waiting==='true';
    const changed=valid&&JSON.stringify(selectedCapabilities())!==choices.dataset.activeCapabilities;
    save.disabled=mobileViewOnly||!valid||waiting||!changed;save.dataset.readinessDisabled=String(save.disabled);
    if(valid&&!waiting)$('fs-integration-state').textContent=changed?'尚未保存 · 确认后需要退出并重启 DSH。':'当前配置已生效，无需重复保存。';
  };
  const renderIntegration=state=>{
    const c=state?.capabilities,choices=$('fs-integration-mode'),current=$('fs-integration-current');
    const valid=c?.ok===true&&validCapabilities(c.active)&&validCapabilities(c.requested)&&Number.isSafeInteger(c.revision),waiting=valid&&c.restartRequired===true;
    const active=valid?JSON.stringify(Object.fromEntries(capabilityKeys.map(k=>[k,c.active[k]]))):'';
    const key=valid?`${c.revision}:${JSON.stringify(c.requested)}:${waiting}`:'unavailable';
    for(const k of capabilityKeys){const input=$('fs-cap-'+k);if(choices.dataset.modeKey!==key)input.checked=valid&&c.requested[k];input.disabled=mobileViewOnly||!valid||waiting;}
    choices.dataset.modeKey=key;choices.dataset.valid=String(valid);choices.dataset.waiting=String(waiting);choices.dataset.activeCapabilities=active;
    choices.disabled=mobileViewOnly||!valid||waiting;
    current.dataset.state=!valid?'error':waiting?'pending':'active';
    current.textContent=!valid?(state?.capabilities?'配置暂不可用':'状态未读取'):waiting?'等待重启':'当前配置已生效';
    $('fs-integration-state').textContent=!valid?(state?.capabilities?'配置未通过检查，请刷新状态；若持续异常请查看运行日志。':'暂未读取配置，请刷新重试。'):waiting?'已保存能力配置，新任务已暂停。请彻底退出 DSH（含托盘）再启动。':'';
    renderIntegrationChoice();
    $('fs-integration-hero').hidden=false;
    const platform=$('fs-platform-setup'),enabled=platformEnabled(state);
    if(platform.dataset.enabled!==String(enabled)){platform.open=enabled;platform.dataset.enabled=String(enabled)}
    $('fs-platform-summary').hidden=true;$('fs-platform-context').hidden=true;
    $('core-quick-links').hidden=!capabilitiesReady(state);

  };
  const renderMainDependencyUpdate=update=>{
    const banner=$('main-dependency-update-banner');
    banner.hidden=update?.recommended!==true;
    $('main-dependency-update-title').textContent=update?.installing?'正在更新主依赖':'升级后建议更新主依赖';
    $('main-dependency-update-open').textContent=update?.installing?'查看更新进度 ↗':'前往更新主依赖 ↗';
  };
  const renderFirstStart = state=>{
    onboarding=state;renderIntegration(state);renderSetupGuide(state);renderMainDependencyUpdate(state?.mainDependencyUpdate);
    const ready=state?.requiredReady===true;
    const unlocked=(state?.welcomeCompleted??state?.completed)===true;
    const b=$('fs-bili-state'),h=$('fs-headless-state');
    b.textContent=state?.biliVerified?'✓ B站登录有效':state?.hasCredential?'已有登录凭据，等待核验':'未登录，请扫码登录 B站';
    h.textContent=state?.hostModelVerified?'✓ 当前默认宿主模型已验证':state?.modelVerificationKind==='legacy-headless'?'✓ 保留旧版配置验收（尚未验证宿主）':state?.headlessVerified?'✓ 已完成至少一个 Headless 模型验证':'未通过真实文字连接验证';
    $('fs-headless-next').textContent=state?.modelVerificationKind==='host'?'宿主模型无需同步；当前默认路线及思考深度必须通过真实文字验证。':state?.headlessVerified?'✓ 快速设置的模型验证已达标。其他模型不要求逐个验证，只有使用该独立 Headless 模型时才需要验证。':'⚠ 快速设置只需任选一个模型完成真实连接验证；仅同步不算完成。';
    b.className='fs-state '+(state?.biliVerified?'good':'bad');h.className='fs-state '+(state?.headlessVerified?'good':'bad');
    $('fs-bili-badge').textContent=state?.biliVerified?'已验证':'待验证';$('fs-bili-badge').className='pill'+(state?.biliVerified?'':' pending');
    $('fs-headless-badge').textContent=state?.headlessVerified?'已验证':'待验证';$('fs-headless-badge').className='pill'+(state?.headlessVerified?'':' pending');
    $('fs-headless-open').textContent=unlocked?'管理模型':'继续配置文字模型';$('fs-headless-open').className=state?.headlessVerified?'':'primary';
    const quickAcknowledged=state?.quickSetupSeen===true;
    const missing=Array.isArray(state?.missing)?state.missing:[];
    $('fs-required-overview').textContent=state?.ok!==true?'状态尚未读取，请刷新重试。':
      ready?'✓ B站登录与 Headless 文字模型均已完成真实验证。':
      '待完成：'+(missing.length?missing.join('、'):'验证状态未知');
    $('fs-summary').textContent=state?.ok!==true?'无法确认必需设置；请刷新状态后重试。':
      unlocked?'此前已完成首次设置。新版功能可自愿查看，不必重新确认或保存旧配置。':
      ready?'必需项已通过。请在页面顶部点击「完成快速设置」；其他设置可以以后再做。':
      '尚缺少：'+(missing.length?missing.join('、'):'B站登录验证、Headless 模型验证');
    // Always allow a desktop click for first-install validation, even when
    // not ready: disabled buttons hide the exact missing requirement.
    $('fs-complete').dataset.readinessDisabled=state?.ok!==true?'true':'false';
    $('fs-complete').disabled=mobileViewOnly||state?.ok!==true;
    // A unified wizard visualizes existing status; it never resets or writes
    // configuration simply because an old installation opens the page.
    const progress={account:state?.biliVerified===true,model:state?.headlessVerified===true,
      preferences:quickAcknowledged,session:state?.welcomeCompleted===true||
      (Array.isArray(state?.skipped)&&state.skipped.includes('main-session')),finish:unlocked}
    for(const [step,done] of Object.entries(progress)){
      const target=document.querySelector(`[data-fs-step="${step}"]`)
      if(target){target.dataset.state=done?'done':['preferences','session','finish'].includes(step)?'optional':'attention';
        target.setAttribute('aria-label',({account:'B站登录',model:'模型验证',preferences:'新版视觉（可选）',session:'主 Session（可选）',finish:'设置总结'}[step]||step)+'：'+(done?'已完成':['preferences','session','finish'].includes(step)?'可跳过':'待完成'))}
    }
    const progressHint=$('fs-progress-hint')
    if(progressHint)progressHint.textContent='必要配置：B站登录 '+(progress.account?'✓':'待验证')+
      ' · 文字模型 '+(progress.model?'✓':'待验证')+'；视频增强、主 Session 和生活方案均可跳过。';
    // Historical completion is not a version-review checkbox. A new user
    // cannot acknowledge the update in place of completing required setup.
    const needsReview=unlocked&&ready&&!quickAcknowledged;
    const firstGuidePending=state?.firstGuidePending===true;
    const needsRepair=unlocked&&!ready;
    const needsWelcome=!unlocked;
    const notice=$('fs-warning');
    notice.hidden=state?.ok!==true||!(needsReview||needsRepair||needsWelcome||firstGuidePending);
    notice.dataset.kind=needsRepair?'repair':needsReview?'update':'setup';
    notice.setAttribute('role',needsReview?'status':'alert');
    $('fs-warning-title').textContent=firstGuidePending?'首次配置尚未完成':needsRepair?'运行验证需要重新检查':needsReview?'2.8.2 新版快速设置尚未确认':'欢迎来到大肥鱼 · 完成首次设置';
    $('fs-warning-text').textContent=firstGuidePending?'后台业务已暂停。请完成逐步配置与必需的本地语义回忆验收，再开始生活。':needsRepair?
      '此前的首次设置记录还在，但以下验证已失效：'+(missing.join('、')||'必需状态未知')+'。请检查后恢复，查看新版内容本身不会打断 Life。':
      needsReview?'新增视频视觉模型引导。已有设置无需重做；现有后台 Life 不会因此暂停。':
      ready?'两项必要验证均已完成。可选功能不用配置，点击「完成快速设置」即可继续。':
      '还需完成：'+(missing.join('、')||'B站登录、Headless 文字模型验证')+'。点击完成时会再次核对并定位缺项。';
    const nextAnchor=!ready?(state?.biliVerified?'fs-headless-state':'fs-bili-state'):
      needsReview?'fs-vision-guide':needsWelcome?'fs-final-stage':'fs-vision-guide';
    $('fs-warning-open').dataset.openAnchor=nextAnchor;
    $('fs-warning-open').textContent=needsReview?'查看新版设置 ↗':needsRepair?'检查必要配置 ↗':'打开快速设置 ↗';
    $('fs-quick-ack').hidden=!needsReview||state?.guideRequired===true;
    $('fs-complete').hidden=!needsWelcome;
    // Only informational revision review leaves the existing Life gate alone.
    // A lost B站/model validation is a separate actual availability problem.
    if(capabilitiesReady(state)&&!platformEnabled(state)){
      $('fs-required-overview').textContent='记忆可直接使用；B站及 Headless 验证只用于相应平台或模型能力。';
      $('fs-summary').textContent='可直接进入「鱼的记忆」或「Session 接入」。';
      $('fs-progress-hint').textContent='B站平台配置可选；如需平台能力，请完成原验证。';
      $('fs-warning-title').textContent='B站接入已关闭';
      $('fs-warning-text').textContent='记忆不要求 B站登录；自主生活配置已保留，平台能力关闭。';
      $('fs-warning-open').dataset.openAnchor='fs-session-integration';
      $('fs-complete').hidden=true;
    }
    const operational=platformUIReady(state),enabled=platformEnabled(state),available=capabilitiesReady(state);
    syncSharedLifeBanner();if(!operational||state?.capabilities?.active?.persona!==true)delete document.documentElement.dataset.fishMood;
    $('management-shell').dataset.platform=!available?'checking':enabled?'on':'off';
    $('management-shell').dataset.platformReady=String(operational);
    $('workspace-title').textContent='🐳 大肥鱼 · 管理中心';
    $('workspace-description').textContent='记忆、Session 接入、生活成长与数据维护';
    const labels={firststart:'🚀 快速设置',home:'Session 接入',models:'AI 模型',life:'🧠 鱼的记忆',backup:'数据备份'};
    for(const t of tabNames){const item=document.querySelector(`[data-tab="${t}"]`);if(item){item.hidden=!tabAvailable(t,state);if(labels[t])item.textContent=labels[t]}}
    syncFavoriteNav();
    $('life-system-health').hidden=!operational||state.capabilities?.active?.autonomous!==true;
    $('panel-home').dataset.setupOnly=String(!operational);
    $('fs-main-session-return').hidden=operational||!enabled;
    $('main-session-test').disabled=!operational;
    $('main-session-sync').disabled=!operational;
    $('main-session-backfill').disabled=!operational;
    $('main-session-save').textContent=operational?'保存主 Session 设置':'保存 Session 绑定';
    $('models-save').textContent=operational?'保存全部模型配置':'保存记忆模型配置';
    $('memory-local-scope').hidden=operational;
    if(!enabled){notice.hidden=true;$('fs-quick-ack').hidden=true;$('fs-complete').hidden=true;}
    if(!firstNavigation&&!tabAvailable(active,state))void switchTab('firststart');
    for (const [id,label] of [['fs-life-settings','查看记忆设置'],['fs-personality-settings','查看人格成长']]) {
      const btn=$(id);if(!btn)continue;btn.disabled=!operational;
      btn.textContent=operational?label:'完成验证后设置';
      btn.title=operational?'可随时调整设置':'这是可选步骤，完成必要验证后再进入完整设置页面';
    }
  };
  // All dependency *installation* lives in Quick Setup. The AI Models page
  // remains the single place that owns video transcription settings and probes.
  let setupDepsPoll=null,lastMainInstallPhase='',lastMainInstallLog='';
  const renderMainInstallProgress=main=>{
    const p=main.installProgress||{};
    const phase=main.installing?(['checking','environment','packages','verifying','browser-runtime'].includes(p.phase)?p.phase:'checking'):
      p.phase==='failed'||main.installPhase==='failed'||(!main.venvReady&&main.installFailed)?'failed':main.venvReady?'ready':'idle';
    const steps=Number.isInteger(p.completed)?Math.max(0,Math.min(3,p.completed)):0;
    const wrap=$('fs-main-deps-progress-wrap'),bar=$('fs-main-deps-progress');
    wrap.hidden=phase==='idle';wrap.dataset.phase=phase;
    $('fs-main-deps-stage').textContent=({checking:'检查运行环境',environment:'准备 Python 环境',packages:'安装 B站及 MCP 依赖',verifying:'校验主依赖','browser-runtime':({packages:'准备 Chromium 安装组件','system-dependencies':'安装 Chromium Linux 运行库',download:'检查或下载 Chromium',verifying:'验证 Chromium 启动'}[main.browserRuntime?.phase]||'准备实时接收浏览器'),ready:'主依赖已就绪',failed:'安装未完成',idle:'准备安装'})[phase];
    $('fs-main-deps-count').textContent=phase==='ready'?(main.browserRuntime?.phase==='failed'?'3 / 3 必需项完成 · Chromium 未就绪':'安装流程结束'):phase==='idle'?'':steps+' / 4 已完成';
    if(main.installing&&steps===0)bar.removeAttribute('value');else bar.value=phase==='ready'?4:steps;
    if(phase==='failed'&&lastMainInstallPhase!=='failed')$('fs-main-deps-details').open=true;
    if(main.installing&&!['checking','environment','packages','verifying','browser-runtime'].includes(lastMainInstallPhase))$('fs-main-deps-details').open=true;
    $('fs-main-deps-live').hidden=!main.installing;
    lastMainInstallPhase=phase;
  };
  const scheduleSetupDepsPoll=()=>{
    if(setupDepsPoll!==null)return;
    setupDepsPoll=setTimeout(()=>{setupDepsPoll=null;void refreshSetupDependencies({coreOnly:true}).catch(e=>{
      $('fs-main-deps-status').textContent='进度刷新失败，正在尝试重新连接：'+String(e?.message||e).slice(0,120);
    })},2500);
  };
  const refreshSetupDependencies=async({coreOnly=false}={},pageScope=null)=>{pageScope?.check();
    // Core onboarding must stay usable when optional FFmpeg/Whisper status fails.
    // Check the B站 main runtime FIRST; do not couple QR readiness to video addons.
    let main;
    try{main=await request('/status?view=settings',undefined,{background:setupMainInstalling===true,pageScope})}catch(e){pageScope?.check();setupMainReady=null;$('fs-bili-start').disabled=true;renderSetupGuide(onboarding);if(setupMainInstalling)scheduleSetupDepsPoll();throw e}
    const mainReady=main.venvReady===true&&!main.installing;setupMainReady=mainReady;setupMainInstalling=main.installing===true;
    const updateRecommended=main.mainDependencyUpdate?.recommended===true;
    renderMainDependencyUpdate(main.mainDependencyUpdate);
    const browserSkipped=mainReady&&main.browserRuntime?.available!==true&&main.browserRuntime?.phase==='failed';
    const fallbackNote=$('fs-bili-browser-fallback');fallbackNote.hidden=!browserSkipped;fallbackNote.textContent=browserSkipped?'必需依赖已就绪。可选 Chromium 安装失败，已保留 HTTP 消息接收备用路径；直接扫码登录并继续即可。以后可在「消息感知」补装实时接收浏览器。':'';
    renderSetupGuide(onboarding);
    renderMainInstallProgress(main);
    const installFailed=main.installProgress?.phase==='failed'||main.installPhase==='failed'||(!mainReady&&main.installFailed);
    $('fs-main-deps-badge').textContent=main.installing?'安装中':installFailed?'安装失败':updateRecommended?(mainReady?'已就绪 · 建议更新':'待更新／修复'):mainReady?'已就绪':'未就绪';
    $('fs-main-deps-badge').classList.toggle('pending',!mainReady||installFailed||updateRecommended);
    const missing=Array.isArray(main.missingDeps)?main.missingDeps:[];
    const runtimeReason=String(main.venvRuntimeHealth?.reason||'');
    const runtimeHint=({
      'base-interpreter-missing':'虚拟环境引用的基础 Python（uv-python）不存在',
      'python-executable-missing':'Python 可执行文件不存在',
      'python-process-start-failed':'Python 子进程无法启动',
      'python-runtime-or-dependency-check-failed':'Python 实际运行或依赖导入检查失败',
      'python-version-unsupported':'Python 版本不受支持',
      'python-modules-missing':'Python 依赖模块无法导入',
      'python-probe-timeout':'Python 实际启动检查超时',
    })[runtimeReason]||'';
    $('fs-main-deps-status').textContent=main.installing?'正在安装主依赖，请查看当前阶段与日志。':
      installFailed?'上次安装未成功：'+String(main.installFailureHint||'请查看下方实际安装日志')+(mainReady?'；检测到已有依赖，请核对日志。':'；可点击重试安装。'):
      mainReady?'主依赖就绪，B站读取与 MCP 环境检查通过。'+(main.browserRuntime?.available===true?' 实时接收浏览器可用。':main.browserRuntime?.diagnostic==='root-sandbox-required'||(main.browserRuntime?.rootSandboxBlocked&&main.browserRuntime?.phase!=='failed')?' 当前 root 环境不支持 Chromium 沙箱启动，继续使用 HTTP；重装运行库不能解决。':main.browserRuntime?.phase==='failed'?' 可选 Chromium 未就绪，已跳过。可直接继续配置并使用 HTTP；以后可在消息感知重试。':''):'运行环境不可用'+(runtimeHint?'；'+runtimeHint:'')+(missing.length?'；缺少：'+missing.join(' / '):'；请点击安装／修复主依赖。')+'。不会自动重装本地模型。';
    if(updateRecommended&&!main.installing)$('fs-main-deps-status').textContent+=' 本版主依赖尚未记录安装校验，建议执行更新；不必重新设置账号或模型。';
    $('fs-main-deps-install').textContent=main.installing?'正在安装…':installFailed?'重试安装':updateRecommended?'更新主依赖':mainReady?'修复／重装主依赖':'安装主依赖';
    $('fs-main-deps-install').classList.toggle('primary',!mainReady||installFailed||updateRecommended);
    $('fs-main-deps-install').disabled=main.installing===true||mobileViewOnly;
    $('fs-main-deps-install').dataset.readinessDisabled=String($('fs-main-deps-install').disabled);
    $('fs-bili-start').disabled=!mainReady||mobileViewOnly;
    const logTail=String(main.installTail||'').slice(-1400)||'暂无安装记录',logEl=$('fs-main-deps-log');
    if(logTail!==lastMainInstallLog){logEl.textContent=logTail;lastMainInstallLog=logTail;if(main.installing)logEl.scrollTop=logEl.scrollHeight;}
    if(main.installing){scheduleSetupDepsPoll();if(coreOnly)return {main};}
    // Optional probes must never throw away the verified core readiness result.
    let addons={},config={};
    try{
      const [aux,cfgResult]=await Promise.all([request('/video-dependencies/status',undefined, {pageScope}),request('/config',undefined, {pageScope})]);
      addons=aux;config=cfgResult.config||{};
      const ffmpeg=addons.ffmpeg||{},whisper=addons.whisper||{},ffmpegInstall=addons.ffmpegInstall||{};
      const ffmpegInstalling=ffmpegInstall.phase==='installing';
      const model=String(config.asrModel||'small');
      $('fs-addons-status').textContent='FFmpeg：'+(ffmpeg.available?'已找到可运行程序':'尚未就绪')+
        ' · Whisper（'+model+'）：'+(whisper.environmentReady&&whisper.modelCached?'环境与模型文件就绪':whisper.installing?'安装中':'尚未全部就绪')+
        '。安装状态不是实际转写成功回执。';
      if((whisper.installing||ffmpegInstalling)&&setupDepsPoll===null)
        setupDepsPoll=setTimeout(()=>{setupDepsPoll=null;void refreshSetupDependencies().catch(()=>{})},2500);
      const ffmpegReady=!ffmpegInstalling&&ffmpeg.available===true&&ffmpeg.decodeTest?.ok===true;
      const whisperReady=whisper.environmentReady===true&&whisper.modelCached===true;
      for(const [id,ready] of [['fs-install-ffmpeg',ffmpegReady],['fs-install-whisper',whisperReady]]){
        const input=$(id);
        if(ready)input.checked=false;
        input.disabled=ready||mobileViewOnly||whisper.installing===true||(id==='fs-install-ffmpeg'&&ffmpegInstalling);
        input.parentElement?.classList.toggle('dependency-check-success',ready);
      }
      $('fs-addons-status').textContent=(ffmpegReady?'✅ 实际 FFmpeg 合成视频帧解码自测通过':'FFmpeg：'+(ffmpegInstalling?(ffmpegInstall.result||'安装中')+(Number.isFinite(ffmpegInstall.percent)?' · '+ffmpegInstall.percent.toFixed(1)+'%':''):ffmpegInstall.phase==='failed'?(ffmpegInstall.result||'安装未完成'):ffmpeg.available?'程序存在，解码尚未通过':'尚未安装'))+
        ' · '+(whisperReady?'✅ Whisper（'+model+'）环境与模型已就绪':'Whisper（'+model+'）：'+(whisper.installing?'安装中':'尚未全部就绪'))+
        '。模型就绪不代表已进行语音转写。';
      $('fs-addons-status').classList.toggle('dependency-check-success',ffmpegReady&&whisperReady);
      $('fs-addons-install').disabled=mobileViewOnly||ffmpegInstalling||whisper.installing===true||(ffmpegReady&&whisperReady);
    }catch(e){pageScope?.check();
      $('fs-addons-status').textContent='可选视频组件状态暂不可读：'+String(e?.message||e).slice(0,100)+'。不影响主依赖安装与 B站扫码。';
      $('fs-addons-install').disabled=mobileViewOnly;
    }
    return {main,addons,config};
  };
  $('fs-main-deps-refresh').addEventListener('click',()=>run(async()=>{const {main}=await refreshSetupDependencies();message(main.installing?'安装仍在进行，已刷新进度。':main.installProgress?.phase==='failed'||main.installPhase==='failed'?'安装未完成，查看日志后重试。':main.venvReady?'主依赖状态：已就绪。':'已刷新依赖状态。',!main.installing&&(main.installProgress?.phase==='failed'||main.installPhase==='failed'));}));
  $('fs-main-deps-install').addEventListener('click',()=>run(async()=>{
    const existing=await request('/status?view=settings');
    if(existing.installing){message('主依赖正在安装，请查看日志。');return}
    if(!await confirmAction({title:existing.mainDependencyUpdate?.recommended===true?'更新主依赖？':existing.venvReady?'修复／重装主依赖？':'安装主依赖？',
      description:'使用插件原有安装器准备独立 Python 环境、B站读取、MCP 和二维码依赖。不自动安装 Chromium、FFmpeg、Whisper 或修改 B站登录/模型配置。',confirmLabel:'开始安装主依赖'}))return;
    const result=await request('/install',{});
    if(result.started||result.busy){setupMainInstalling=true;setupMainReady=false;renderMainInstallProgress({installing:true,installProgress:{phase:'checking',completed:0}});$('fs-main-deps-install').disabled=true;$('fs-main-deps-install').dataset.readinessDisabled='true';$('fs-bili-start').disabled=true;scheduleSetupDepsPoll();}
    message(result.hint||'已提交主依赖安装，请查看实时日志和最终检查状态。');
    await refreshSetupDependencies({coreOnly:true});
  }));
  $('fs-addons-install').addEventListener('click',()=>run(async()=>{
    const addFfmpeg=$('fs-install-ffmpeg').checked,addWhisper=$('fs-install-whisper').checked;
    if(!addFfmpeg&&!addWhisper)throw Error('视频增强组件已就绪，或请先勾选尚未安装的组件。');
    const {config}=await refreshSetupDependencies();
    const model=String(config.asrModel||'small');
    const selections=[addFfmpeg?'FFmpeg（按当前系统选择可信包管理器；可能需要管理权限）':'',
      addWhisper?'Whisper（'+model+' 模型及 Python 依赖，可能需要数百 MB～数 GB）':''].filter(Boolean);
    if(!await confirmAction({title:'安装勾选的视频增强组件？',
      description:'将分别启动：'+selections.join('；')+'。不下载未勾选的组件、不自动启用视频语音识别、不触发视频观看。请确认当前 Whisper 模型已在 AI 模型页保存。',confirmLabel:'安装选中组件'}))return;
    const messages=[];
    if(addFfmpeg){
      try{const r=await request('/video-dependencies/ffmpeg/install',{});
        messages.push('FFmpeg：'+(r.message||'已发起安装，自动检查完成状态'))}
      catch(e){messages.push('FFmpeg：未启动（'+String(e?.message||e).slice(0,120)+'）')}
    }
    if(addWhisper){
      try{const r=await request('/install-asr',{});
        messages.push('Whisper：'+(r.hint||'已提交安装，请在 AI 模型页查看安装记录'))}
      catch(e){messages.push('Whisper：未启动（'+String(e?.message||e).slice(0,120)+'）')}
    }
    $('fs-addons-detail').textContent=messages.join('；');
    message('安装请求已处理，请核验各组件状态；安装窗口打开不等于成功。');
    await refreshSetupDependencies();
  }));
  const renderFirstStartVision=cfg=>{
    const el=$('fs-vision-state');if(!el)return;
    if(cfg.visionEnabled!==true){el.textContent='当前状态：视频视觉感知未开启。可以跳过；需要理解画面时可打开配置引导。';return;}
    const mode=cfg.visionMode==='independent_native'?'内置本地视觉':cfg.visionMode==='independent_local'?'本地 Ollama 视觉模型':'DSH 视觉模型';
    el.textContent='当前状态：'+mode+'已启用。请打开视频感知引导核对图片验收状态；仅开启开关或完成文字连接不代表图片识别成功。';
  };
  const readCapabilityState=async(pageScope=null)=>{pageScope?.check();for(let i=0;;i++){try{return await request('/onboarding/status',undefined, {pageScope})}catch(e){pageScope?.check();if(i>=2)throw e;await new Promise(resolve=>setTimeout(resolve,250*(i+1)))}}};
  const loadFirstStart=async(pageScope=null)=>{pageScope?.check();const state=await readCapabilityState(pageScope);renderFirstStart(state);if(!platformEnabled(state)){if(state.guideRequired===true)await renderEmbeddingStatus(pageScope).catch(()=>{pageScope?.check();});return state}await loadBiliAccount(pageScope).catch(()=>{pageScope?.check();$('fs-account-state').textContent='暂时无法读取登录状态，请刷新重试。';});await loadFirstStartOwnerUid(pageScope).catch(e=>{pageScope?.check();renderFirstStartVision({});$('fs-owner-uid-status').textContent='无法读取主人 UID：'+String(e?.message||e).slice(0,90)});await loadQuickOptions(pageScope).catch(e=>(pageScope?.check(),quickStatus('quick-life-current','无法读取快速设置：'+String(e?.message||e))));await refreshSetupDependencies(undefined,pageScope).catch(e=>{pageScope?.check();$('fs-main-deps-status').textContent='依赖状态暂时无法读取：'+String(e?.message||e).slice(0,120)});await renderEmbeddingStatus(pageScope).catch(()=>{pageScope?.check();if($('quick-embedding-status'))$('quick-embedding-status').textContent='暂时无法读取模型状态；可进入记忆设置页面检查'});return state};
  const loadFirstStartOwnerUid=async(pageScope=null)=>{pageScope?.check();
    const c=(await request('/config',undefined, {pageScope})).config||{};
    renderFirstStartVision(c);
    const uid=String(c.dmOwnerUid||'');
    $('fs-owner-uid').value=uid;
    $('fs-owner-uid-status').textContent=uid?'已授权主人 UID：'+uid+'。仅主人身份已保存，其他行为还需独立许可。':'尚未设置唯一授权主人；可选填入并明确保存。';
  };
  $('fs-owner-uid-save').addEventListener('click',()=>run(async()=>{
    const uid=String($('fs-owner-uid').value||'').trim();
    if(!/^[1-9]\d{0,18}$/.test(uid)||!Number.isSafeInteger(Number(uid))||String(Number(uid))!==uid)
      throw Error('主人 UID 必须为安全范围内的有效纯数字，且不能是鱼鱼登录账号 UID');
    const current=(await request('/config')).config||{};
    const account=await request('/account/status');
    if(uid===String(account.activeUid||''))throw Error('主人 UID 不应与鱼鱼登录的 B站 UID 相同');
    const old=String(current.dmOwnerUid||'');
    if(old===uid){$('fs-owner-uid-status').textContent='当前已经是唯一授权主人 UID：'+uid;return}
    if(!await confirmAction({title:'确认唯一授权主人',description:(old?'原主人 UID '+old+' 的身份将被撤销。':'')+'确认将 B站 UID '+uid+' 设为唯一授权主人？此操作不自动授予点赞、私信、评论或关注权限。'}))return;
    const raw=(()=>{try{return JSON.parse(current.friendDirectory||'[]')}catch{return []}})();
    const rows=normalizeFriends(Array.isArray(raw)?raw:[]);
    if(!rows.some(r=>r.uid===uid)){
      if(rows.length>=120)throw Error('好友名册已达到 120 人，请先在社交互动页清理名册');
      rows.push({uid,name:'',dm:false,mention:false,atInvite:false,recommend:'off'});
    }
    const profiles=(()=>{try{const x=JSON.parse(current.mentionProfiles||'{}');return x&&!Array.isArray(x)&&typeof x==='object'?x:{}}catch{return {}}})();
    for(const key of Object.keys(profiles))if(profiles[key]&&typeof profiles[key]==='object'&&profiles[key].role==='owner')profiles[key]={...profiles[key],role:'friend'};
    profiles[uid]={...(profiles[uid]&&typeof profiles[uid]==='object'?profiles[uid]:{}),role:'owner'};
    await request('/config',{friendDirectory:JSON.stringify(rows),mentionProfiles:JSON.stringify(profiles),dmOwnerUid:Number(uid)});
    const saved=(await request('/config')).config||{};
    if(String(saved.dmOwnerUid||'')!==uid)throw Error('保存后主人 UID 回读不一致，未确认授权成功');
    $('fs-owner-uid-status').textContent='已保存唯一授权主人 UID：'+uid+'。其他行为仍需独立授权。';
    message('主人 UID 已保存并回读确认；评论/私信实际发送仍受原权限约束。');
  }));
  $('fs-quick-ack').addEventListener('click',()=>run(async()=>{
    // Version review is only for historical completed installations.
    if(onboarding?.welcomeCompleted!==true)throw Error('首次安装请完成必要验证，再点击「完成快速设置」。');
    const result=await request('/onboarding/quick/seen',{});
    renderFirstStart(await request('/onboarding/status'));
    message('已确认查看本版快速设置；原有配置与后台 Life 保持不变。');
  }));
  const verifyBili=async()=>{
    const status=await request('/onboarding/bili/verify',{});
    await loadFirstStart();message('B站账号验证成功'+(status.username?'：'+status.username:''));
  };
  // Account switch is never inferred from a successful QR poll. User must
  // review the exact UID and explicitly confirm a live credential check.
  // One server-owned browser login job; both entry points render the same facts.
  let browserLoginRead=0,browserLoginActionPending=false,browserLoginLoad=null;
  const renderBrowserLogin=(state)=>{
    const labels={'not-configured':'尚未设置实时消息接收','saved-unverified':'登录会话已保存 · 待核验','opening-qr':'正在准备登录二维码','qr-waiting':'请扫码登录','qr-scanned':'已扫码 · 等待手机确认','opening':'正在打开登录窗口','login-window':'请在官方窗口扫码，完成后点击核验','verifying':'正在核验已保存会话','stopping':'正在关闭浏览器','verified':'会话已核验 · 满足后台条件后自动接收','receive-starting':'实时接收准备中 / HTTP 补偿','receiving':'实时接收已连接','login-required':'会话已失效 · 需要重新扫码','account-mismatch':'账号不匹配 · 请使用当前绑定账号','refused':'平台拒绝接入 · 保留原读取保护','error':'登录或二维码准备未完成'};
    const reasons={'qr-unavailable':'等待官方页面生成二维码超时。可检测已有会话，或使用电脑端官方窗口备用登录。','browser-login-reset-failed':'专用浏览器登录状态清理未完成；未继续导航，请关闭其他专用窗口后重试。','browser-document-reset-failed':'旧浏览器页面重置未完成；请先完整停止本机引擎及专用浏览器再试。','browser-command-timeout':'浏览器控制命令超时，可复验已安装浏览器。','browser-command-refused':'浏览器拒绝控制命令。','browser-pipe-closed':'浏览器控制管道已关闭。','official-page-navigation-failed':'官方登录或消息页面导航失败。','qr-restart-failed':'旧接收已结束，但未能开始重新扫码；请检查当前账号和读取保护。','login-setup-no-longer-allowed':'登录准备期间账号或读取保护条件发生变化，操作已中止。','qr-expired':'二维码已过期，请重新生成。','qr-render-failed':'二维码绘制失败，请检查主依赖。','qr-page-left-login':'官方登录页已跳转，但尚未确认当前账号是否已完成登录；可先检测已有会话。','verify-start-failed':'已观察到扫码完成或登录页跳转，但未能启动会话核验，请手动检测。','browser-close-failed-after-qr':'已观察到扫码完成或登录页跳转，但浏览器退出未成功，尚未核验身份。请关闭专用窗口后检测已有会话。','browser-close-failed-after-verification':'已通过身份核验，但本次核验浏览器退出未成功，尚未建立后台接收。请关闭专用窗口后检测已有会话。','browser-not-found':'宿主未找到受支持的 Edge / Chrome / Chromium，可在此补装专用浏览器。','root-sandbox-required':'当前 root 环境不能以启用沙箱的方式启动 Chromium，继续使用 HTTP。','browser-start-failed':'无法启动专用浏览器，请确认其他测试窗口已退出。','browser-launch-failed':'专用 Chromium 进程启动失败，可复验已安装浏览器。','browser-start-or-navigation-failed':'浏览器启动或官方页面导航失败。','browser-exited':'浏览器进程已经退出。','profile-lock-or-already-exists':'专用浏览器资料仍被锁定。可能是旧进程仍在使用，或异常退出留下锁文件。仅重启不一定能恢复；请完整停止引擎及专用浏览器后进行停机锁复核。不要删除账号资料。','invalid-isolated-profile':'专用浏览器资料标记无效，请检查本地资料；不会自动删除。','verify-timeout':'未取得有效登录核验响应，可关闭后重新检测。','identity-response-unavailable':'身份响应暂不可读，不代表会话已过期。','identity-response-invalid':'浏览器身份响应解析失败。','page-left-official-origin':'浏览器离开受支持的官方页面，已停止本次实时接收。','unexpected-browser-page':'专用窗口存在异常页面，请关闭后重试。','browser-pipe-lost':'浏览器连接已断开。','receive-resume-failed':'自动接收恢复未完成，可检测已有会话或重新扫码。','receive-retry-unverified':'自动恢复未在原核验窗口取得连接证明，按既定间隔继续尝试。','browser-resource-control-failed':'浏览器本地资源控制失败。','browser-read-admission-failed':'浏览器本地读取准入失败。','account-mismatch':'请重新扫码登录与插件绑定一致的账号。','receive-recovery-unverified':'本次未取得完整接入证明，原保护仍保留。','receive-preference-unavailable':'恢复结果未能保存，原保护仍保留。'};
    for(const prefix of ['fs','polling']){
      const el=$(prefix+'-browser-login-state');if(!el)continue;
      const native=state?.nativeReceive,compat=state?.receiveSource==='browser',protectedReceive=state?.diagnostics?.phase==='blocked'||native?.phase==='blocked';
      const nstate=$(prefix+'-native-receive-state'),ndetail=$(prefix+'-native-receive-detail'),back=$(prefix+'-native-receive-return');
      if(nstate){nstate.textContent=!state?'接收状态暂不可读':protectedReceive?'账号接收受保护':compat?'当前使用浏览器兼容接收':native?.connected?'原生 WebSocket · 私信接收就绪':native?.busy?'原生 WebSocket · 正在核验':'原生 WebSocket · HTTP 备用 / 待接入';
        ndetail.textContent=protectedReceive?'保留原账号及平台限制，不通过 HTTP 绕过。':compat?'可手动返回原生接收。':native?.sameAccountNotification?'本次连接已收到同账号私信通知。互动仍使用 HTTP。':native?.heartbeatConfirmed?'已确认心跳；本次连接尚未观察到同账号私信通知。互动使用 HTTP。':native?.closingUnconfirmed?'连接关闭未确认，请完整退出宿主后恢复。':native?.retryAt?'下次恢复检查：'+formatLocalTime(new Date(native.retryAt).toISOString())+'。原读取保护继续有效。':'复用 B站账号授权，无需再次扫码。互动仍使用 HTTP。';
        back.hidden=!compat||state?.operationAllowed!==true;back.disabled=browserLoginActionPending;}
      const phase=state?.phase||'',d=state?.diagnostics;const failedStage=phase==='error'?(state?.reason==='browser-close-failed-after-qr'?'扫码流程结束 · 浏览器退出未完成':state?.reason==='browser-close-failed-after-verification'?'身份已核验 · 浏览器退出未完成':({receive:'实时接收启动或运行失败',verify:'已保存会话核验未完成',qr:'扫码登录准备或确认未完成',login:'备用登录窗口启动或运行失败'}[state?.operation])):null;const socketConnected=d?.identity==='verified'&&d.connection==='receiving'&&d.phase!=='blocked'&&!['refused','account-mismatch','stopping'].includes(phase);el.textContent=socketConnected?(state?.productionConnected===true?'实时接收已连接':'WebSocket 已连接 · 分通道待交接'):(failedStage||labels[phase]||'会话状态暂不可用');
      if(state?.recoveryPending)el.textContent='正在优先恢复实时接收 · HTTP 常规轮询暂缓';
      if(state?.recovering)el.textContent='正在进行一次恢复核验 · 原读取保护仍生效';
      if(phase==='refused'&&d?.receiveRestriction?.restored)el.textContent='历史平台拒绝 · 仍保留读取保护';
      if(state&&!state.available&&!state.busy&&phase!=='refused')el.textContent+=' · 当前账号或读取保护不允许启动';
      const dmProofDetail=d?.dmBaselineSource==='http-verified-connection'?'就绪（当前连接收帧、官方监听及 HTTP 计数核验）':d?.dmBaselineSource==='http-assisted'?'就绪（本次连接内 HTTP 核验 + 官方通知提示）':d?.dmBaseline===true?'就绪':({'waiting-observer':'待监听器接入','waiting-official-hint':'待当前连接的官方通知提示','waiting-http-baseline':'待现有 HTTP 计数核验'}[d?.dmBaselineWait]||'待核验');
      const baseDetail=state?.recoveryPending?'正在等待原读取保护结束或当前连接核验；常规 HTTP 轮询不抢先恢复。':socketConnected?((state?.productionConnected===true?'WebSocket 已连接，生产推送源已就绪。':'WebSocket 已连接；生产推送仍在等待计数核验，保留 HTTP 补偿。')+' 接收计数基线：私信'+dmProofDetail+'，互动'+(d.socialBaselineSource==='http-verified-connection'?'就绪（当前连接收帧、官方监听及 HTTP 计数核验）':d.socialBaselineSource==='http-assisted'?'就绪（本次连接内 HTTP 核验 + 官方通知提示）':d.socialBaseline===true?'就绪':({'waiting-observer':'待监听器接入','waiting-official-hint':'待当前连接的官方通知提示','waiting-http-baseline':'待现有 HTTP 计数核验'}[d.socialBaselineWait]||'待核验'))+'。'):d?.phase==='blocked'?'当前接收受限，不能通过 HTTP 绕过平台保护。':'尚未确认 WebSocket 连接；后台运行且原账号/预算允许时使用 HTTP 备用。';
      const restrictionDetail=phase==='refused'?(state?.recoveryFailed?' 本次恢复核验未成功，仍保留原接收保护。':d?.receiveRestriction?.restored?' 已恢复此前保存的拒绝记录，并非本次重新检测失败。':' 当前接收已被拒绝。')+(Number.isSafeInteger(d?.receiveRestriction?.at)?' 拒绝记录时间：'+formatLocalTime(new Date(d.receiveRestriction.at).toISOString())+'。':' 原拒绝时间未知。')+(d?.receiveRestriction?.detail?' 请求：'+d.receiveRestriction.detail.kind+'，HTTP '+(d.receiveRestriction.detail.status??'未知')+'，业务码 '+(d.receiveRestriction.detail.code??'未知')+'。':' 原拒绝接口/响应未知。')+(d?.restrictionKind==='rate-limit'?' 原证据为限流响应；共享冷却与接入恢复分别核验。':'')+(d?.readProtection?.blocked===false?' 共享读取预算当前未处于全局冷却，但接入拒绝是独立保护。':'')+' 请先通过官方客户端确认账号限制已解除，再选择下方恢复核验；此记录不随重启或冷却结束自动清除。':' ';
      const intentDetail=state?.autoReceiveError?' 接收保护记录无法读取，请检查本地配置权限。':state?.autoReceivePending?' 正在等待自动恢复。':state?.profileSaved&&!socketConnected&&phase!=='refused'?' 专用浏览器资料已存在，不代表当前登录有效；核验成功后自动接收。':'';
      const retryText=!socketConnected&&d?.phase!=='blocked'?({'waiting-http-evidence':'等待现有通知接口成功回执后优先恢复 WebSocket。','hourly-wait':'HTTP 备用期间每小时尝试一次 WebSocket。','ready':'已到恢复时机，等待原账号及读取准入。','connecting':'正在核验实时连接。'}[d?.retryState]||''):'';
      const retryDetail=retryText?' '+retryText+(d.retryState!=='ready'&&Number.isSafeInteger(d.retryAt)?' 若仍未恢复，下次检查：'+formatLocalTime(new Date(d.retryAt).toISOString())+'。':''):'';
      const qrDiagnostic={'no-generate':'未观察到官方二维码生成请求。','generate-pending':'已观察到二维码生成请求，等待响应。','generate-body-unavailable':'已观察到生成请求，但响应正文暂不可读。','generate-invalid':'已观察到生成响应，但未得到有效二维码。','generate-http-error':'二维码生成请求未成功。','generate-loading-failed':'二维码生成请求未完成。'}[state?.qrDiagnostic]||'';
      $(prefix+'-browser-login-detail').textContent=(state?.verifiedAt?'最近核验：'+formatLocalTime(new Date(state.verifiedAt).toISOString())+'。 ':Number.isSafeInteger(d?.lastIdentityVerifiedAt)?'本次运行曾通过身份核验：'+formatLocalTime(new Date(d.lastIdentityVerifiedAt).toISOString())+'；不代表当前会话或连接仍有效。 ':'')+(reasons[state?.reason]||'')+qrDiagnostic+({'system-libraries-missing':' Chromium 缺少系统运行库。','root-sandbox-required':' Chromium 拒绝当前沙箱启动方式。','disk-space':' 宿主磁盘空间不足。',permission:' Chromium 文件权限不足。','process-exit-127':' Chromium 退出码 127。','browser-executable-missing':' Chromium 可执行文件缺失。'}[state?.browserDiagnostic]||'')+baseDetail+restrictionDetail+intentDetail+retryDetail;
      const time=t=>Number.isSafeInteger(t)?formatLocalTime(new Date(t).toISOString()):'本次运行暂无记录';
      const evidence=$(prefix+'-browser-login-evidence');
      if(evidence){evidence.replaceChildren();if(!d){evidence.textContent='接收证据暂不可读。';}else{for(const text of ['身份核验后 WebSocket 接收帧：'+(d.receivedFrames??'暂无记录')+'（含心跳、认证等） · 最近 '+time(d.lastFrameAt),'官方业务提示：'+(d.officialHints??'暂无记录')+' · 最近 '+time(d.lastOfficialHintAt)+' · 监听器'+(d.observerAttached?'已接入':'未接入'),'最近私信会话提示：'+time(d.lastOfficialDmHintAt),'最近私信未读增加：'+time(d.lastDmCounterIncreaseAt),'最近评论回复未读增加：'+time(d.lastReplyCounterIncreaseAt),'最近 @ 未读增加：'+time(d.lastMentionCounterIncreaseAt),...Object.entries(d.browserReads||{}).map(([kind,row])=>({'dm-list':'浏览器私信列表','dm-unread':'浏览器私信计数','social-unread':'浏览器互动计数','dm-messages':'浏览器私信详情','browser-ack-sessions':'浏览器已读状态同步（ack_sessions）','mcp:bili_received_replies':'浏览器评论通知','mcp:bili_received_at_and_likes':'浏览器 @ / 点赞通知'}[kind]||'浏览器读取')+'：派发 '+row.admitted+' · 本地延期 '+row.deferred+'（复用间隔保护 '+row.reusedDeferral+'） · 网络加载完成 '+row.completed+' · 网络加载失败 '+row.failed+(kind==='browser-ack-sessions'?' · 后台接收取消已读同步 '+(row.suppressedAck??0):'')+(row.suppressedDmList?' · 宿主接管取消 '+row.suppressedDmList:'')+(row.suppressedBackground?' · 空闲/重复后台读取取消 '+row.suppressedBackground:'')),'仅本次宿主运行、当前绑定账号的脱敏证据；收帧或提示不代表指定消息已读取。'])evidence.append(node('div',text));}}
      const start=$(prefix+'-browser-login-start'),verify=$(prefix+'-browser-login-verify'),stop=$(prefix+'-browser-login-stop'),windowLogin=$(prefix+'-browser-login-window');
      const qrBox=$(prefix+'-browser-login-qr'),qrImg=$(prefix+'-browser-login-qr-image');
      const qr=state?.operationAllowed===true&&phase==='qr-waiting'&&typeof state.qr==='string'&&state.qr.startsWith('data:image/png;base64,')?state.qr:null;
      qrBox.hidden=!qr;if(qr){if(qrImg.getAttribute('src')!==qr)qrImg.src=qr}else qrImg.removeAttribute('src');
      start.textContent=state?.profileSaved?'退出旧会话并重新扫码':'显示登录二维码';
      verify.textContent=phase==='login-window'?'完成扫码并核验':'检测已有会话';
      if(phase==='refused'){start.textContent='重新扫码并恢复核验';verify.textContent='恢复核验已有会话'}
      start.dataset.recovery=verify.dataset.recovery=String(phase==='refused');start.dataset.recoveryId=verify.dataset.recoveryId=state?.recoveryId||'';
      const activeReceive=state?.busy&&['receiving','receive-starting'].includes(phase);const setupBusy=state?.busy&&phase!=='stopping';stop.hidden=!setupBusy;stop.textContent=activeReceive?'停止实时接收':['opening-qr','qr-waiting','qr-scanned'].includes(phase)?'停止当前扫码':'取消当前登录 / 核验';
      const allowedHere=state?.operationAllowed===true;const runtime=state?.browserRuntime;const installingBrowser=['packages','system-dependencies','download','verifying'].includes(runtime?.phase);const enabled=allowedHere&&state?.available===true&&phase!=='refused'&&runtime?.available!==false&&!installingBrowser;
      const recoveryEnabled=allowedHere&&state?.recoveryAvailable===true&&runtime?.available!==false&&!installingBrowser&&!browserLoginActionPending;
      const repairSystemDependencies=runtime?.repairSystemDependenciesAllowed===true;
      const stageLabel=runtime?.driverChecking?'正在检查 Playwright 驱动…':{packages:'正在准备安装组件…','system-dependencies':'正在安装 Linux 系统运行库…',download:'正在检查或下载 Chromium…',verifying:'下载检查完成，正在启动验证…'}[runtime?.phase];
      const recheck=runtime?.available===true&&runtime.recheckAvailable===true&&phase==='error'&&['browser-start-failed','browser-launch-failed','browser-start-or-navigation-failed','browser-exited','browser-pipe-lost','browser-command-timeout'].includes(state?.reason);const install=$(prefix+'-browser-login-install');if(install){install.hidden=!runtime||runtime.available===true&&!recheck&&!installingBrowser;install.dataset.recheckExisting=String(recheck);install.textContent=installingBrowser?stageLabel:recheck?'复验已安装浏览器':repairSystemDependencies?'安装 Linux 运行库并重试':runtime?.phase==='failed'?'重试安装实时接收浏览器':'安装实时接收浏览器';install.dataset.repairSystemDependencies=String(repairSystemDependencies);const allowed=allowedHere&&runtime?.supported===true&&runtime?.mainReady===true&&!installingBrowser&&!state?.busy;install.disabled=!allowed;install.dataset.readinessDisabled=String(!allowed);}
      if(runtime?.available===false){
        const detail=$(prefix+'-browser-login-detail'),sourceLabels={mirror:'国内镜像',official:'官方 CDN',configured:'宿主指定下载源',cache:'本地缓存'},downloadIssues={'driver-version-unverified':'未取得指定版本的驱动回执','process-exit-127':'安装子进程退出 127（命令或运行库可能不可用）','system-libraries-missing':'缺少 Chromium 所需的 Linux 系统运行库','root-sandbox-required':'Chromium 拒绝在 root 身份下启用沙箱启动','disk-space':'磁盘空间不足','permission':'文件权限不足','proxy-auth':'代理认证失败',certificate:'证书检查失败',dns:'DNS 解析失败',timeout:'操作超时','connection-failed':'网络连接中断或被拒绝','http-download-error':'下载服务器返回 HTTP 错误','download-integrity':'下载文件损坏或校验不一致','browser-executable-missing':'未找到已下载的 Chromium 可执行文件',unknown:'原因尚未确定'};
        const driverLabels={bundled:'Playwright 自带 Node 驱动','host-node':'宿主 Node 驱动',configured:'宿主指定 Node 驱动'};
        if(installingBrowser){
          el.textContent=stageLabel;
          detail.textContent=(runtime.phase==='download'&&runtime.source?'下载来源：'+(sourceLabels[runtime.source]||'未知')+'。 ':'')+(runtime.driverSource==='host-node'&&!runtime.driverChecking?'已通过宿主 Node 驱动检查。 ':'')+(runtime.phase==='download'&&runtime.downloadProgress?'最近报告的单项下载进度：'+runtime.downloadProgress.percent+'%（'+runtime.downloadProgress.size+' '+runtime.downloadProgress.unit+'）。 ':'')+'完成启动验证后才可扫码。可查看安装日志；等待期间仍可跳过实时接收，继续使用原 HTTP 备用。';
        }else if(runtime.phase==='failed'){
          const downloaded=runtime.reason==='browser-launch-check-failed'&&runtime.diagnostic!=='browser-executable-missing';
          el.textContent=runtime.diagnostic==='browser-executable-missing'?'本地 Chromium 缓存不完整':runtime.diagnostic==='root-sandbox-required'?'Chromium 已下载，root 环境不支持沙箱启动':downloaded&&runtime.diagnostic==='system-libraries-missing'?'Chromium 已下载，缺少 Linux 运行库':runtime.reason==='browser-system-dependencies-failed'?'Linux 运行库安装未完成':downloaded?'Chromium 已下载，启动验证未通过':runtime.reason==='browser-download-failed'?'Chromium 下载未完成':runtime.reason==='browser-driver-check-failed'?'Playwright 驱动检查未通过':'浏览器安装未完成';
          detail.textContent=(runtime.diagnostic?(downloadIssues[runtime.diagnostic]||'原因尚未确定')+'。 ':'')+(repairSystemDependencies?'可点击「安装 Linux 运行库并重试」，由 Playwright 在当前 Go Linux 环境补装系统软件包。 ':runtime.diagnostic==='root-sandbox-required'?'重新安装 Linux 运行库不能解决；仅 Go 本机 ARM64 root 已启用专用兼容模式，其他宿主保持沙箱。 ':runtime.diagnostic==='system-libraries-missing'?'请在运行 DSH 的 Linux 环境中按 Playwright 官方说明补装系统库（原 Python 环境执行 -m playwright install-deps chromium），再重试。 ':'')+'主依赖不受影响，可跳过实时接收继续使用 HTTP。可展开安装日志查看完整诊断。';
          if(runtime.driverSource==='host-node'&&runtime.driverAttempts?.at(-1)?.diagnostic===null)detail.textContent+=' 已通过宿主 Node 驱动检查。';
          else if(runtime.reason==='browser-driver-check-failed'&&Array.isArray(runtime.driverAttempts))detail.textContent+=' 驱动预检：'+runtime.driverAttempts.map(attempt=>(driverLabels[attempt.source]||'未知')+'（退出码 '+attempt.exitCode+'，'+(attempt.diagnostic===null?'已通过':downloadIssues[attempt.diagnostic]||'预检未通过')+'）').join('；')+'。';
          if(runtime.platform&&runtime.arch)detail.textContent+=' 安装环境：'+runtime.platform+' / '+runtime.arch+'。';
          if(runtime.reason==='browser-download-failed'&&Array.isArray(runtime.attempts)&&runtime.attempts.length)detail.textContent+=' 下载失败记录：'+runtime.attempts.map(attempt=>(sourceLabels[attempt.source]||'未知来源')+'（'+(attempt.diagnostic==='timeout'?'下载超时':downloadIssues[attempt.diagnostic]||'原因尚未确定')+(Number.isInteger(attempt.exitCode)?'，退出码 '+attempt.exitCode:'')+'）').join('；')+'。';
          if(Number.isInteger(runtime.exitCode))detail.textContent+=' 最终检查退出码：'+runtime.exitCode+'。';
        }else detail.textContent+=runtime.supported!==true?' 此宿主系统不支持自动安装，请使用受支持的宿主或 HTTP。':runtime.mainReady!==true?' 请先安装主依赖。':' 点击安装实时接收浏览器，将安装在运行 DSH 的宿主环境。';
      }
      if(runtime?.goSandboxCompatibility)$(prefix+'-browser-login-detail').textContent+=' Go 本机兼容模式：专用 Chromium 不启用网页进程沙箱，隔离能力降低；不影响其他宿主。';
      if(state&&!allowedHere)$(prefix+'-browser-login-detail').textContent+=' 当前宿主或网关未开放扫码操作，请使用电脑端。';
      for(const [button,allowed] of [[start,recoveryEnabled||enabled&&(!state?.busy||activeReceive)&&!browserLoginActionPending],[windowLogin,!mobileViewOnly&&enabled&&!state?.busy],[verify,state?.profileSaved&&(recoveryEnabled||enabled&&(!state?.busy||phase==='login-window'))],[stop,allowedHere&&setupBusy]]){if(!button)continue;button.dataset.readinessDisabled=String(!allowed);button.disabled=!allowed;}
    }
  };
  const loadBrowserLogin=async()=>{
    // A slow mobile GET must not be superseded by every four-second poll.
    // Only an explicit operation invalidates the current read generation.
    if(browserLoginLoad?.seq===browserLoginRead)return browserLoginLoad.promise;
    const seq=++browserLoginRead,flight={seq,promise:null};browserLoginLoad=flight;
    flight.promise=(async()=>{let accepted=null;try{const state=await request('/account/browser-login/status',undefined,{background:true});if(seq===browserLoginRead){renderBrowserLogin(state);accepted=state}}catch{if(seq===browserLoginRead)renderBrowserLogin(null)}
    // Fetch only while the same existing log is visible in the optional step.
    // No new privileged log endpoint and no dependency readiness mutation.
    if(wizardMounted==='receive'&&!mobileViewOnly&&$('fs-main-deps-details').open){try{const main=await request('/status?view=settings',undefined,{background:true});if(seq===browserLoginRead&&wizardMounted==='receive'){
      const text=String(main.installTail||'').slice(-1400)||'暂无安装记录';$('fs-main-deps-log').textContent=text;lastMainInstallLog=text;
    }}catch{if(seq===browserLoginRead&&wizardMounted==='receive')$('fs-main-deps-log').textContent='安装日志暂不可读，可刷新状态重试。';}}
    return seq===browserLoginRead?accepted:null;})();try{return await flight.promise}finally{if(browserLoginLoad===flight)browserLoginLoad=null}
  };
  $('fs-main-deps-details').addEventListener('toggle',()=>{if(wizardMounted==='receive'&&$('fs-main-deps-details').open)void loadBrowserLogin()});
  const reportBrowserLogin=(state,{refresh=false}={})=>{if(!state){message('未能确认浏览器状态，请刷新重试。',true);return}if(state.reason==='profile-lock-or-already-exists'&&state.phase==='error'){message('专用浏览器资料锁阻止了本次操作；请停机复核锁文件，不要删除账号资料。',true);return}if(['error','refused','account-mismatch','login-required'].includes(state.phase)){message('实时消息接收操作未完成，请查看具体阶段和原因。',true);return}if(state.phase==='qr-waiting'&&state.qr){message('登录二维码已准备好，请扫码。');return}if(state.phase==='stopping'){message('正在关闭旧浏览器；退出后自动准备二维码。');return}if(state.phase==='verified'&&Number.isSafeInteger(state.verifiedAt)){message('会话身份已核验；实时接收仍以连接状态为准。');return}if(state.phase==='receiving'&&state.productionConnected===true){message('实时接收已连接，生产推送源已就绪。');return}message(refresh?'已刷新浏览器状态；请查看当前状态。':'已提交操作，尚未确认登录成功。')};
  const browserLoginAction=async(action,body={})=>{if(browserLoginActionPending){message('已有浏览器操作正在处理，请查看当前状态。');return}browserLoginActionPending=true;++browserLoginRead;let result,submitted=false;try{if(action==='start-qr')message('正在关闭旧接收并准备二维码…');result=await request('/account/browser-login/'+action,body);submitted=true;++browserLoginRead;if(action==='start-qr'&&result?.operationAllowed===true)renderBrowserLogin(result);if(action==='stop')message('已停止当前浏览器任务，恢复原生接收选择；保留已保存的网页登录会话。');else if(action!=='install-browser')reportBrowserLogin(result);else message('已提交浏览器准备任务，请查看当前状态。');}finally{browserLoginActionPending=false;++browserLoginRead;const state=await loadBrowserLogin();if(submitted&&action!=='install-browser'&&action!=='stop')reportBrowserLogin(state??result)}};
  for(const prefix of ['fs','polling']){
    $(prefix+'-native-receive-refresh')?.addEventListener('click',()=>run(loadBrowserLogin));
    $(prefix+'-native-receive-return')?.addEventListener('click',()=>run(()=>browserLoginAction('stop')));
    for(const [id,action] of [['install','install-browser'],['start','start-qr'],['window','start'],['verify','verify'],['stop','stop']])$(prefix+'-browser-login-'+id)?.addEventListener('click',()=>run(async()=>{if(['start','verify'].includes(id)&&$(prefix+'-browser-login-'+id).dataset.recovery==='true'){const recoveryId=$(prefix+'-browser-login-'+id).dataset.recoveryId;if(!await confirmAction({title:'确认平台限制已解除？',description:'请先通过 B 站官方客户端确认当前账号不再受限。仅进行一次受原预算约束的接入核验，保留历史拒绝记录；核验失败不会自动重试。',confirmLabel:'已确认，开始恢复核验'}))return;return browserLoginAction('recover',{confirmed:true,mode:id==='start'?'qr':'saved',recoveryId})}const repair=id==='install'&&$(prefix+'-browser-login-'+id).dataset.repairSystemDependencies==='true';if(repair&&!await confirmAction({title:'安装 Chromium 系统运行库？',description:'由 Playwright 官方安装器在当前 Go Linux 环境安装或更新所需系统软件包，可能需要额外下载和磁盘空间。不关闭 Chromium 沙箱，不修改 B站凭据。',confirmLabel:'安装运行库并重试'}))return;return browserLoginAction(action,repair?{repairSystemDependencies:true}:id==='install'&&$(prefix+'-browser-login-'+id).dataset.recheckExisting==='true'?{recheckExisting:true}:{})}));
    $(prefix+'-browser-login-refresh')?.addEventListener('click',()=>run(async()=>reportBrowserLogin(await loadBrowserLogin(),{refresh:true})));
  }
  const loadBiliAccount=async(pageScope=null)=>{pageScope?.check();
    const a=await request('/account/status',undefined, {pageScope});
    const canResume=Boolean(a.activeUid&&a.credentialUid===a.activeUid&&a.reviewRequired&&!a.restartRequired&&!a.pendingUid);
    const accountActionPending=Boolean(a.pendingUid||a.restartRequired||canResume);
    const chooseRestoredLogin=Boolean(a.restoreReview&&a.pendingUid&&!a.restartRequired);
    let pendingName='';
    if(chooseRestoredLogin){try{const proof=await request('/account/pending-identity',{uid:a.pendingUid}, {pageScope});if(proof.uid===a.pendingUid)pendingName=proof.username||'';}catch{pageScope?.check();/* UID remains explicit; network failure is not a proven expired login. */}}
    const needsLogin=Boolean(a.reviewRequired&&!accountActionPending);
    const el=$('bili-account-state');
    if(el)el.textContent='鱼鱼身份：'+(a.characterId||'未生成')+' · 当前绑定 UID：'+(a.activeUid||'未绑定')+' · B站昵称：'+(a.activeUsername||'未在线核验')+
      ' · 凭证 UID：'+(a.credentialUid||'无')+' · 状态：'+({ready:'正常', 'credential-missing':'无凭证','uid-mismatch':'身份不匹配',
      'login-staged':'登录待确认','restart-required':'切换后需重启','review-required':'需人工复核授权'}[a.reason]||a.reason);
    if($('bili-account-confirm'))$('bili-account-confirm').hidden=!a.pendingUid;
    if($('bili-account-cancel'))$('bili-account-cancel').hidden=!a.pendingUid;
    if($('bili-account-resume'))$('bili-account-resume').hidden=!canResume;
    // First Start keeps the B站视频探索 tab hidden. QR verification and
    // post-restart review must also be possible from the onboarding panel.
    if($('fs-account-state'))$('fs-account-state').textContent=a.pendingUid?(!chooseRestoredLogin&&a.activeUid&&a.pendingUid!==a.activeUid?'检测到不同账号，需要确认更换。':(a.restoreReview?'恢复待确认账号 UID：'+a.pendingUid+' · 昵称：'+(pendingName||'未在线核验')+'。请选择继续使用此账号（确认后复核权限；如运行目录需要重新初始化，会提示重启），或重新扫码。':'已有待确认登录，请在线核验并确认。')):a.restartRequired?'登录已核验。请完全退出并重启 DSH，然后从 DSH 重新打开管理中心；不要刷新当前网页（端口可能变化）。':a.reviewRequired?'请确认继续，完成登录设置。':a.reason==='ready'?'账号已连接，可检测登录。':'等待登录。';
    if($('fs-account-confirm')){$('fs-account-confirm').hidden=!a.pendingUid;$('fs-account-confirm').disabled=Boolean(firstStartTimer);}
    if($('fs-account-cancel')){$('fs-account-cancel').hidden=!a.pendingUid;$('fs-account-cancel').disabled=Boolean(firstStartTimer);}
    if($('fs-account-resume')){
      $('fs-account-resume').hidden=!canResume;
      $('fs-account-resume').textContent=a.reason==='restore-review-required'?'复核恢复后的账号权限':'确认登录并继续';
    }
    if($('fs-account-state')&&canResume)$('fs-account-state').textContent=a.reason==='restore-review-required'?'恢复账号已准备好，无需再次扫码或重启；请在线核验并复核授权后继续。':'账号凭据已准备好，请确认登录并继续。';
    if($('fs-account-state')&&needsLogin)$('fs-account-state').textContent='尚无匹配的登录凭据，请先扫码登录；无需为此重启 DSH，登录后按提示复核权限。';
    $('fs-bili-state').hidden=accountActionPending;
    $('fs-account-state').hidden=!accountActionPending&&!needsLogin;
    $('fs-bili-verify').hidden=accountActionPending||needsLogin;
    $('fs-bili-start').hidden=accountActionPending&&!chooseRestoredLogin&&!(a.restoreReview&&canResume);
    const signedIn=Boolean(a.activeUid&&a.credentialUid===a.activeUid);
    $('fs-bili-start').textContent=chooseRestoredLogin?'重新扫码登录 B站':signedIn?'重新扫码／更换账号':'扫码登录 B站';
    for(const id of ['fs-bili-logout','bili-account-logout']){
      const button=$(id);if(!button)continue;
      button.hidden=!signedIn||Boolean(a.pendingUid)||a.restartRequired===true;
      button.disabled=mobileViewOnly||Boolean(firstStartTimer);
      button.dataset.readinessDisabled=String(button.disabled);
    }
    if($('fs-account-confirm'))$('fs-account-confirm').textContent=chooseRestoredLogin?'继续使用此账号（UID '+a.pendingUid+'）':a.activeUid&&a.pendingUid!==a.activeUid?'确认更换账号':'确认登录';
    if(chooseRestoredLogin&&el)el.textContent+=' · 待确认 UID：'+a.pendingUid+' · 昵称：'+(pendingName||'未在线核验');
    return a;
  };
  $('bili-account-refresh')?.addEventListener('click',()=>run(loadBiliAccount));
  const logoutBili=async()=>{
    if(firstStartTimer)throw Error('正在等待扫码结果，请先等待二维码结束');
    const a=await loadBiliAccount();
    if(!a.activeUid||a.credentialUid!==a.activeUid||a.pendingUid||a.restartRequired)throw Error('当前账号状态已变化，请先处理待确认登录或重启');
    if(!await confirmAction({title:'退出大肥鱼的 B站登录？',description:'将移除当前账号在插件中的登录凭据并停止实时接收，保留鱼鱼的记忆、角色身份、配置和历史任务。重新扫码并复核权限后才能恢复。不会退出手机或普通浏览器中的 B站，也不会删除专用浏览器资料。',danger:true,confirmLabel:'确认退出插件登录'}))return;
    try{await request('/account/logout',{uid:a.activeUid});message('已退出插件登录，记忆和配置已保留。');}
    finally{await loadFirstStart();await loadBrowserLogin();}
  };
  for(const id of ['fs-bili-logout','bili-account-logout'])$(id)?.addEventListener('click',()=>run(logoutBili));
  const confirmPendingAccount=async()=>{
    const a=await loadBiliAccount();
    if(!a.pendingUid)throw Error('没有待确认的新账号');
    if(a.activeUid&&a.activeUid!==a.pendingUid&&!await confirmAction({title:'确认更换 B站账号？',description:'当前 '+a.activeUid+' → '+a.pendingUid+'。原账号任务不会转移，换号后需重启并复核权限。',confirmLabel:'确认更换'}))return;
    if(firstStartTimer)throw Error('正在等待扫码结果，请先等待二维码结束');
    const result=await request('/account/confirm',{uid:a.pendingUid});await loadBiliAccount();
    if(result.restartRequired)message('登录已核验'+(result.username?'：'+result.username:'')+'。请完全退出并重启 DSH，再从 DSH 重新打开管理中心（端口可能变化）。');else if(result.reviewRequired)message('登录已核验，请确认继续并复核当前账号授权，无需再次扫码。');else await verifyBili();
  };
  $('bili-account-confirm')?.addEventListener('click',()=>run(confirmPendingAccount));
  $('fs-account-confirm')?.addEventListener('click',()=>run(confirmPendingAccount));
  const cancelPendingAccount=async()=>{if(firstStartTimer)throw Error('正在等待扫码结果，请先等待二维码结束');await request('/account/cancel',{});await loadBiliAccount();message('待确认扫码已取消，原账号保持不变。')};
  $('bili-account-cancel')?.addEventListener('click',()=>run(cancelPendingAccount));
  $('fs-account-cancel')?.addEventListener('click',()=>run(cancelPendingAccount));
  const resumeAccount=async()=>{
    const a=await loadBiliAccount();
    if(!a.activeUid||a.credentialUid!==a.activeUid)throw Error('没有匹配的登录凭据，请先扫码登录');
    if(a.restartRequired)throw Error('请先完全退出并重启 DSH');
    if(a.pendingUid)throw Error('请先处理待确认扫码');
    const firstBinding=Array.isArray(a.boundAccounts)&&a.boundAccounts.length===1&&a.generation===1&&a.reason==='review-required'&&a.boundAccounts[0].uid===a.activeUid;
    if(!firstBinding&&!await confirmAction({title:'确认登录后的授权设置',description:'请核对当前账号的私信、评论和发布权限。确认后继续；以前账号的未完成任务不会转移。',confirmLabel:'确认并继续'}))return;
    await request('/account/resume',{uid:a.activeUid});await loadBiliAccount();await verifyBili();
  };
  $('bili-account-resume')?.addEventListener('click',()=>run(resumeAccount));
  $('fs-account-resume')?.addEventListener('click',()=>run(resumeAccount));
  // Identity status does not contain any raw cookie or private message.
  void loadBiliAccount().catch(()=>{});
  void loadBrowserLogin();
  $('fs-bili-verify').addEventListener('click',()=>run(verifyBili));
  $('fs-bili-start').addEventListener('click',()=>run(async()=>{
    if(firstStartTimer)throw Error('正在等待扫码结果，请先等待二维码结束');
    const deps=await request('/status?view=settings');
    if(!deps.venvReady)throw Error('B站主依赖尚未通过实际检查，请先在本页安装完成再扫码');
    const r=await request('/login/start',{});
    if(!r.qr)throw Error('登录二维码生成失败：请到「快速设置 → 运行依赖」检查或修复，并查看安装日志');
    $('fs-qr-image').src=r.qr;$('fs-qr').hidden=false;
    $('fs-qr-status').textContent='请使用手机 B站扫码并确认登录';
    $('fs-account-confirm').disabled=true;
    let attempts=0,busy=false;
    firstStartTimer=setInterval(async()=>{
      if(busy)return;busy=true;
      try{
        if(++attempts>90){clearInterval(firstStartTimer);firstStartTimer=null;$('fs-qr-status').textContent='二维码超时，请重新生成';await loadBiliAccount();return}
        const result=await request('/login/poll',{key:r.key});
        if(result.state==='scanned')$('fs-qr-status').textContent='已扫码，请在手机上确认';
        if(result.state==='staged'){
          clearInterval(firstStartTimer);firstStartTimer=null;$('fs-qr').hidden=true;
          await loadBiliAccount();
          message('扫码成功，请点击确认登录。');
        }else if(result.state==='expired'||result.state==='unknown'){
          clearInterval(firstStartTimer);firstStartTimer=null;$('fs-qr-status').textContent=result.message||'请重新扫码登录';await loadBiliAccount();
        }
      }catch(e){$('fs-qr-status').textContent='等待登录遇到问题：'+String(e?.message||e).slice(0,90)}
      finally{busy=false}
    },2000);
  }));
  window.addEventListener('beforeunload',()=>{if(firstStartTimer)clearInterval(firstStartTimer)});
  document.querySelectorAll('[data-firststart-skip]').forEach(b=>b.addEventListener('click',()=>{skipFirstStart.add(b.dataset.firststartSkip);b.textContent='已标记跳过'}));
  const completeFirstStart=async()=>{
    // Re-read the authoritative backend state at click time, not a stale UI
    // snapshot. The POST endpoint repeats the security validation.
    const current=await request('/onboarding/status');
    renderFirstStart(current);
    if(current.welcomeCompleted===true)throw Error('此安装已完成首次配置，请使用「查看新版设置」了解更新。');
    if(current.requiredReady!==true){
      const missing=Array.isArray(current.missing)&&current.missing.length?current.missing:['B站登录验证','Headless 模型同步与验证'];
      const anchor=current.biliVerified?'fs-headless-state':'fs-bili-state';
      const loading=switchTab('firststart');
      await Promise.resolve(loading);
      if(active!=='firststart')throw Error('尚缺少：'+missing.join('、')+'。当前页还有未保存设置，请先保存后前往快速设置。');
      if($(anchor))revealTarget($(anchor));
      throw Error('尚缺少：'+missing.join('、')+'。已定位到需要完成的验证，必需项不能跳过。');
    }
    await switchTab('firststart');if(active==='firststart')launchWizard();
  };
  $('fs-complete').addEventListener('click',()=>run(completeFirstStart));
  $('fs-guide-finish-later').addEventListener('click',()=>{if(!mobileViewOnly&&capabilitiesReady(onboarding)&&platformEnabled(onboarding))void run(completeFirstStart)});
  $('fs-guide-next').addEventListener('click',()=>{const target=$('fs-guide-next').dataset.target;if(!capabilitiesReady(onboarding)||!platformEnabled(onboarding))return;if(target==='finish'){if(!mobileViewOnly)void run(completeFirstStart);return}if(target==='fs-headless-state'){launchWizard();return}if(target&&$(target))revealTarget($(target));});
  for(const k of capabilityKeys)$('fs-cap-'+k).addEventListener('change',renderIntegrationChoice);
  $('fs-integration-save').addEventListener('click',()=>run(async()=>{
    const current=await request('/onboarding/capabilities'),capabilities=selectedCapabilities();
    if(!current.ok||!current.available||current.restartRequired)throw Error('请刷新能力状态并完成原配置变更');
    if(capabilityKeys.every(k=>current.active[k]===capabilities[k]))return message('当前配置无需修改');
    if(!await confirmAction({title:'保存能力配置',description:'保存后暂停新任务，待真实在途任务结算。请彻底退出 DSH 后重启；不会删除记忆、改变 B站权限或强制结束进程。'})){message('已取消，未保存配置。');return;}
    await request('/onboarding/capabilities',{capabilities,expectedRevision:current.revision,confirm:'REQUEST_CAPABILITIES_RESTART'});
    renderFirstStart(await request('/onboarding/status'));message('能力配置已保存，请彻底退出 DSH 并重新启动。');
  }));
  $('fs-cap-refresh').addEventListener('click',()=>run(loadFirstStart));
  const renderSessionMount=data=>{
    const mounted=data?.mounted===true&&data?.enabled===true&&Boolean(data.sessionId);
    $('fs-foundation-mount-state').textContent=mounted?'已挂载':data?.sessionId?'尚未挂载':data?.enabled===false&&!data.sessionId?'尚未绑定':'待核验';
    $('fs-foundation-mount-detail').textContent=mounted?'请在原 Session 验证实际调用。':data?.sessionId?'打开已绑定会话后刷新。':'请先绑定会话。';
  };
  const refreshSessionMount=async(pageScope=null)=>{pageScope?.check();
    if(!localMemoryUsable(onboarding))return;
    try{renderSessionMount(await request('/main-session/memory?limit=1',undefined, {pageScope}))}
    catch{pageScope?.check();$('fs-foundation-mount-state').textContent='暂不可读取';$('fs-foundation-mount-detail').textContent='请刷新重试。'}
  };
  $('fs-foundation-status-refresh').addEventListener('click',()=>run(refreshSessionMount));

  // v2.4.86: 保留所有配置键与数据格式。Provider / 模型 ID 改为来自 DSH
  // 实际注册目录的下拉框，不能根据官方名称猜可用模型。
  const modelDefs=[
    ['behaviorDecision','behaviorDecisionModelProvider','behaviorDecisionModelId','behaviorDecisionReasoningEffort'],
    ['video','videoModelProvider','videoModelId','videoReasoningEffort'],
    ['interaction','interactionModelProvider','interactionModelId','interactionReasoningEffort'],
    ['dailyDynamic','dailyDynamicModelProvider','dailyDynamicModelId','dailyDynamicReasoningEffort'],
    ['reflection','mainSessionReflectionModelProvider','mainSessionReflectionModelId','mainSessionReflectionReasoningEffort'],
    ['vision','visionModelProvider','visionModelId','visionReasoningEffort'],
    ['memeRules','memeRulesModelProvider','memeRulesModelId','memeRulesReasoningEffort'],
  ];
  for(const [group,...keys] of modelDefs){
    const target=$('models-'+group);
    for(let i=0;i<keys.length;i++){
      const wrap=node('div'),lab=node('label',['Provider（下拉选择）','模型（下拉选择）','思考深度（可留空）'][i]);
      const input=node(i<2?'select':'input');input.id='model-'+keys[i];
      if(i>=2){input.maxLength=160;input.placeholder='选择声明档位或自由输入；留空用默认';input.setAttribute('list',input.id+'-options')}
      lab.htmlFor=input.id;add(wrap,lab,input);
      if(i>=2){const list=node('datalist');list.id=input.id+'-options';wrap.appendChild(list)}
      target.appendChild(wrap);
    }
    const actual=node('small','正在检测 DSH 默认模型…','setting-note');actual.id='models-'+group+'-effective';target.appendChild(actual);
  }
  // 沿用唯一的记忆设置节点，不产生第二份可编辑配置。
  for(const id of ['main-memory-model-provider','main-memory-model-id','main-memory-model-effort']){
    const field=$(id)?.parentElement;if(field)$('models-memory').appendChild(field);
  }
  const memoryNote=node('small','正在检测 DSH 默认模型…','setting-note');memoryNote.id='models-memory-effective';$('models-memory').appendChild(memoryNote);
  const modelFields=modelDefs.flatMap(x=>x.slice(1));
  const memoryModelFields=[['main-memory-model-provider','mainSessionMemoryModelProvider'],['main-memory-model-id','mainSessionMemoryModelId'],['main-memory-model-effort','mainSessionMemoryReasoningEffort']];
  const modelTaskIds=['behaviorDecision','video','interaction','dailyDynamic','reflection','vision','memory','memeRules'];
  // Headless model setup is a privileged, explicit user action. No raw YAML,
  // file path or credentials are ever sent to or accepted from the page.
  let headlessProviders=[];
  let headlessGlobalVerified=false,hostVerifiedRoutes=[];
  let headlessGlobalOverride=false;
  let dshVisionStatus=null,displayedDshVisionReview=null;
  let headlessDefaultModel=null;
  let headlessCurrentCatalog=[];
  let hostObservedModel=null;
  let hostModelAvailable=null,headlessCatalogKnown=false;
  const preferHostCatalog=()=>true;
  const headlessProfile=()=>$('headless-source-profile').value;
  const resolveVisionRouteConfig=(c={})=>{
    const provider=String(c.visionModelProvider||c.pluginDefaultModelProvider||headlessDefaultModel?.provider||hostObservedModel?.provider||'');
    const model=String(c.visionModelId||c.pluginDefaultModelId||headlessDefaultModel?.model||hostObservedModel?.model||'');
    const effort=String(c.visionReasoningEffort||c.videoReasoningEffort||(provider===c.pluginDefaultModelProvider&&model===c.pluginDefaultModelId&&provider&&model?(c.pluginDefaultModelReasoningEffort||''):'')||'');
    const mode=['independent_dsh','independent_local','independent_native'].includes(c.visionMode)?c.visionMode:(mobileLocal()?'independent_dsh':'independent_native');
    const source=c.visionModelProvider||c.visionModelId?'vision':c.pluginDefaultModelProvider||c.pluginDefaultModelId?'default':hostObservedModel?'host':'missing';
    return {provider,model,effort,source,mode};
  };
  const resolveVisionRouteForm=()=>{
    const defaultProvider=String($('models-default-provider')?.value||headlessDefaultModel?.provider||hostObservedModel?.provider||'');
    const defaultModel=String($('models-default-model')?.value||headlessDefaultModel?.model||hostObservedModel?.model||'');
    const selectedProvider=String($('model-visionModelProvider')?.value||'');
    const selectedModel=String($('model-visionModelId')?.value||'');
    const provider=selectedProvider||defaultProvider,model=selectedModel||defaultModel;
    const effort=String($('model-visionReasoningEffort')?.value||$('model-videoReasoningEffort')?.value||((provider===defaultProvider&&model===defaultModel&&provider&&model)?($('models-default-effort')?.value||''):'')||'');
    const mode=String($('models-vision-mode')?.value||'independent_dsh');
    const providerSource=selectedProvider&&selectedProvider!==defaultProvider?'vision':defaultProvider?'default':'host';
    const modelSource=selectedModel&&selectedModel!==defaultModel?'vision':defaultModel?'default':'host';
    const source=providerSource===modelSource?providerSource:'mixed';
    return {provider,model,effort,source,mode};
  };
  const sameVisionRoute=(a,b)=>['provider','model','effort','mode'].every(key=>String(a?.[key]||'')===String(b?.[key]||''));
  const syncMessage=(value,bad=false)=>{
    const el=$('headless-sync-status');el.textContent=value;el.style.color=bad?'var(--bad)':'';
  };
  // Always expose the NEXT required operation. A config sync does not grant
  // Headless access until a real tool-less model probe has succeeded.
  let headlessNextButton=null,headlessNextSyncButton=null,headlessCapabilityTarget=null;
  const capabilityChip=(label,declared)=>{
    const state=declared===true?'declared':'unknown';
    return node('span',(label)+(declared===true?' ✓':' · 未声明'),'headless-capability-chip');
  };
  const renderCapabilityChips=cap=>{
    const wrap=node('div','','headless-capability-chips');
    wrap.append(capabilityChip('文字输入',cap?.textInputDeclared),capabilityChip('图片输入',cap?.imageInputDeclared));
    const efforts=cap?.reasoningEffortsDeclared===true?'思考深度：'+((cap.reasoningEfforts||[]).join(' / ')||'未枚举档位'):'思考深度未声明';
    const effort=node('span',efforts,'headless-capability-chip');effort.dataset.state=cap?.reasoningEffortsDeclared===true?'declared':'unknown';
    wrap.appendChild(effort);
    return wrap;
  };
  const renderHeadlessJourney=providers=>{
    const native=preferHostCatalog();
    const configured=providers.some(p=>(p.models||[]).length);
    const syncNeeded=providers.some(p=>p.kind!=='registered'&&!p.synced&&(p.models||[]).length);
    const synced=providers.some(p=>p.synced&&(p.models||[]).length);
    const verified=(typeof headlessGlobalVerified!=='undefined'&&headlessGlobalVerified)||providers.some(p=>(p.verifiedModels||[]).length);
    const stage=verified?'verified':native?(configured?'verify':'source'):synced?'verify':syncNeeded||configured?'sync':'source';
    $('headless-journey').dataset.stage=stage;
    $('headless-journey').setAttribute('aria-label',native?'宿主模型配置进度':'旧版后台模型配置进度');
    for(const [name,done,current] of [
      ['source',configured,stage==='source'],['sync',verified||synced,stage==='sync'],['verify',verified,stage==='verify']]){
      $('headless-stage-'+name).dataset.state=done?'done':current?'current':'pending';
    }
    $('headless-stage-source').querySelector('strong').textContent=native?(configured?'✓ 宿主模型目录':'① 检测宿主模型'):configured?'✓ 检测 Desktop':'① 检测 Desktop';
    $('headless-stage-sync').querySelector('span').textContent=native?'直接使用宿主已配置的模型':'同步所选 Provider 的全部来源模型';
    $('headless-stage-sync').querySelector('strong').textContent=native?(configured?'✓ 模型目录已读取':'② 确认模型能力'):verified||synced?'✓ 同步模型':'② 同步模型';
    $('headless-stage-verify').querySelector('strong').textContent=verified?'✓ 验证能力':'③ 验证能力';
    const title=$('headless-next-title'),desc=$('headless-next-description'),button=$('headless-next-action');
    button.hidden=true;
    if(stage==='verified'){
      title.textContent=native?'✓ 已有宿主模型通过文字连接验证':'✓ 已有模型通过 Headless 文字连接验证';
      desc.textContent=native?'已取得至少一条宿主真实文字验证记录；请核对所选模型及具体思考深度。':wizardMounted==='model'?'已有后台文字验证回执；返回所选模型确认它的准备状态。':wizardMounted==='defaults'?'已验证模型目录已读取。若需同步其他 Provider，可返回上一步；默认模型仍只接受已验证项目。':platformSettingsUnavailable()?'已有文字模型完成连接验证；请核对实际选用的记忆模型。':'文字连接已就绪。仍可同步和验证其他模型；选好默认模型后再完成配置。';
      if(['model','defaults'].includes(wizardMounted)){button.hidden=false;button.textContent='返回所选模型';}
    }else if(stage==='verify'){
      title.textContent=native?'③ 下一步：验证宿主模型':'③ 下一步：验证一个 Headless 模型';
      desc.textContent=native?'选择实际使用的宿主模型和思考深度，执行一次真实文字请求；图片识别需要独立验收。':platformSettingsUnavailable()?'配置同步完成。选择实际要使用的记忆文字模型进行连接验证。':'配置同步完成。选择实际要使用的模型执行一次真实文字请求；连接验证不代表图片识别成功。';
      button.hidden=false;button.textContent='③ 验证模型连接 ↗';
    }else if(stage==='sync'){
      title.textContent='② 检测到来源模型，选择需要同步的 Provider';
      desc.textContent='点击左侧对应 Provider 顶部的「同步全部模型到 Headless」。会恢复该 Provider 下此前取消同步的来源模型；官方已注册模型无需同步。';
      button.hidden=false;button.textContent='② 定位第一个待同步 Provider ↗';
    }else{
      title.textContent=native?'① 先在 DSH 设置模型':'① 先在 DSH Desktop 设置模型';
      desc.textContent='尚未检测到可用模型。请在 DSH → Models 配置官方或自定义模型后重新检测。';
    }
    if(mobileViewOnly){
      desc.textContent+=native?' 手机端可查看进度，验证请在运行 DSH 的电脑端操作。':' 手机端可查看进度，同步与验证请在运行 DSH 的电脑端操作。';
      button.hidden=true;
    }
  };
  $('headless-next-action').addEventListener('click',()=>{
    if($('headless-journey').dataset.stage==='verified'&&wizardMounted==='model'){$('fs-wizard-model-advanced').open=false;return;}
    if($('headless-journey').dataset.stage==='verified'&&wizardMounted==='defaults'){rememberWizard('model');renderSetupGuide(onboarding);return;}
    if($('headless-journey').dataset.stage==='verify'&&headlessNextButton){
      headlessNextButton.scrollIntoView({behavior:'smooth',block:'center'});
      headlessNextButton.click();
    }else if($('headless-journey').dataset.stage==='sync'&&headlessNextSyncButton){
      headlessNextSyncButton.scrollIntoView({behavior:'smooth',block:'center'});
      headlessNextSyncButton.click();
    }
  });
  const openHeadlessCapabilityWizard=(provider,model,detail,scope='headless')=>{
    const source=detail?.source||{},headless=scope==='source'?source:(detail?.headless||source);
    headlessCapabilityTarget={profile:headlessProfile(),provider,model,source,headless,scope,headlessOnlyOverride:detail?.headlessOnlyOverride===true};
    $('headless-capability-route').textContent=provider+' / '+model+' · '+(scope==='source'?'仅修改 DSH Desktop/Web 来源':'仅修改 DSH Headless');
    $('headless-capability-scope-note').textContent=scope==='source'?'只向 Desktop/Web 来源补充已确认的能力，不自动写入 Headless，也不复制凭据；更改后需重新同步并验证。':'仅补充 Headless 专属能力，不影响 Desktop/Web 来源；能力声明不等于实际实测。';
    $('headless-capability-apply').textContent=scope==='source'?'保存到 Desktop 来源':'保存到 Headless';
    const sourceInputs=new Set(source.input||[]),targetInputs=new Set(headless.input||[]);
    for(const key of ['text','image']){
      const checkbox=$('headless-capability-'+key);
      const sourceHas=sourceInputs.has(key),targetHas=targetInputs.has(key);
      checkbox.checked=sourceHas||targetHas;
      checkbox.disabled=sourceHas||targetHas;
    }
    const sourceEfforts=new Set(source.reasoningEfforts||[]),targetEfforts=new Set(headless.reasoningEfforts||[]);
    document.querySelectorAll('[data-headless-effort]').forEach(checkbox=>{
      const key=checkbox.dataset.headlessEffort,sourceHas=sourceEfforts.has(key),targetHas=targetEfforts.has(key);
      checkbox.checked=sourceHas||targetHas;
      checkbox.disabled=sourceHas||targetHas;
    });
    $('headless-capability-reset').hidden=scope==='source';
    $('headless-capability-reset').disabled=scope==='source'||!headlessCapabilityTarget.headlessOnlyOverride;
    $('headless-capability-dialog-status').textContent=scope==='source'?'勾选明确确认支持的能力，仅修改来源模型；既有声明不能在此撤销。':'来源中已声明的能力会锁定，新勾选项只增加到 Headless；未声明不等于模型不支持。';
    showNativeDialog($('headless-capability-dialog'));
  };
  // The sole source of truth for links is the Provider/model pair from the status API.
  // Lines are only a visual relationship; never a credential/verification signal.
  let headlessLinkResizeObserver=null,headlessLinksScheduled=false;
  const refreshHeadlessLinks=()=>{
    const board=$('headless-sync-board'),overlay=$('headless-sync-links');
    if(!board||!overlay)return;
    overlay.replaceChildren();
    if(window.matchMedia('(max-width: 850px)').matches)return;
    const rect=board.getBoundingClientRect();
    if(rect.width<=0||rect.height<=0)return;
    overlay.setAttribute('viewBox',`0 0 ${rect.width} ${rect.height}`);
    const sources=[...$('headless-source-list').querySelectorAll('[data-headless-pair]')];
    const targets=new Map([...$('headless-target-list').querySelectorAll('[data-headless-pair]')].map(el=>[el.dataset.headlessPair,el]));
    for(const source of sources.slice(0,80)){
      const target=targets.get(source.dataset.headlessPair);
      if(!target||source.dataset.connected!=='true'||target.dataset.connected!=='true')continue;
      const a=source.getBoundingClientRect(),b=target.getBoundingClientRect();
      const start=a.right-rect.left+3,end=b.left-rect.left-3;
      if(end<=start)continue;
      const y1=a.top+a.height/2-rect.top,y2=b.top+b.height/2-rect.top;
      const path=document.createElementNS('http://www.w3.org/2000/svg','path');
      const dx=Math.min(24,(end-start)/3);
      path.setAttribute('d',`M ${start} ${y1} C ${start+dx} ${y1}, ${end-dx} ${y2}, ${end} ${y2}`);
      path.setAttribute('class','headless-pair-link');
      path.dataset.headlessPair=source.dataset.headlessPair;
      overlay.appendChild(path);
    }
  };
  const queueHeadlessLinks=()=>{
    if(headlessLinksScheduled)return;
    headlessLinksScheduled=true;
    requestAnimationFrame(()=>{headlessLinksScheduled=false;refreshHeadlessLinks()});
  };
  $('model-background-disclosure').addEventListener('toggle',queueHeadlessLinks);
  const setHeadlessLinkFocus=key=>{
    $('headless-sync-links')?.querySelectorAll('.headless-pair-link').forEach(link=>{
      link.classList.toggle('is-active',Boolean(key)&&link.dataset.headlessPair===key);
      link.classList.toggle('is-muted',Boolean(key)&&link.dataset.headlessPair!==key);
    });
  };
  for(const eventName of ['pointerover','focusin'])$('headless-sync-board').addEventListener(eventName,event=>{
    setHeadlessLinkFocus(event.target.closest?.('[data-headless-pair]')?.dataset.headlessPair||'');
  });
  for(const eventName of ['pointerout','focusout'])$('headless-sync-board').addEventListener(eventName,event=>{
    if(!event.relatedTarget?.closest?.('[data-headless-pair]'))setHeadlessLinkFocus('');
  });
  window.addEventListener('resize',queueHeadlessLinks,{passive:true});
  const syncHeadlessProvider=async p=>{
    const plan=await request('/headless-model/preview',{profile:headlessProfile(),selected:[p.id]});
    const item=plan.selected?.[0]||{id:p.id,models:p.models||[],overwrite:false};
    const approved=await confirmAction({title:'同步全部模型到 Headless',
      description:'将同步 '+p.id+' 的 '+(item.models?.length||p.models.length)+' 个来源模型定义到 Headless，包括此前取消同步的来源模型。不会复制 API Key、凭据或工具授权，不修改 Desktop 原配置。'+
        (item.routeChanged?' Headless 当前 Provider 路由与 Desktop 来源存在差异，确认后会更新路由；受影响模型的旧验证回执可能失效。':'')+
        (item.headlessCapabilityOverrides?.length?' 会保留这些模型已有的 Headless 专属能力补充：'+item.headlessCapabilityOverrides.join('、')+'；若 Provider 路由有变化，旧验证回执仍会失效。':'')+
        ' 写入后仍需单独验证。',
      confirmLabel:'确认同步全部模型'});
    if(!approved)return;
    const result=await request('/headless-model/sync',{profile:plan.sourceProfile,selected:[p.id],previewToken:plan.previewToken});
    await loadHeadlessModels();if(!platformSettingsUnavailable())await loadDshVisionStatus();if(onboarding)await loadFirstStart();
    syncMessage('✓ 已同步 '+(result.synced||[p.id]).join('、')+'。接下来请在右侧验证文字连接。');
  };
  const renderHeadlessBoard=()=>{
    const sourceList=$('headless-source-list'),targetList=$('headless-target-list');
    const native=preferHostCatalog();
    $('headless-sync-board').dataset.catalogMode=native?'host':'legacy';
    $('headless-panel-intro').textContent=native?'直接使用当前 DSH 宿主的 Provider、模型及能力声明。文字连接和图片理解分别验收。':'旧宿主的独立后台路线仍使用原同步和验证；图片理解需单独验收。';
    $('headless-capability-explainer-note').textContent=native?'自定义 pi-ai 模型可在目录中补充已确认支持的图片输入声明；其他模型请在 DSH 模型设置中管理。声明不是实际图片能力验证。':'不会擅自为模型添加图片或思考能力；旧后台路线保留原专用能力向导。';
    $('headless-source-profile').closest('.fields').hidden=native;
    $('headless-panel-title').textContent=native?'宿主模型 · 文字验证':'独立后台模型配置（Headless）';
    $('headless-source-heading').textContent=native?'DSH 宿主 · 模型目录':'▣ ① DSH Desktop · 来源模型';
    $('headless-target-heading').textContent=native?'宿主 · 文字连接验证':'▤ DSH Headless · 后台模型';
    $('headless-sync-help').hidden=native;
    sourceList.replaceChildren();targetList.replaceChildren();
    const providers=headlessProviders.filter(p=>Array.isArray(p.models)&&p.models.length);
    const targets=providers.filter(p=>p.synced===true||p.targetExists===true);
    const syncedTargets=providers.filter(p=>p.synced===true);
    const partialTargets=providers.filter(p=>!p.synced&&p.modelDetails?.some(m=>m.headless&&m.routeSynced===true));
    $('headless-source-count').textContent=providers.length+' 个 Provider';
    $('headless-target-count').textContent=native?targets.length+' 个宿主 Provider':(syncedTargets.length+partialTargets.length)+' 个已同步／部分同步';
    $('headless-provider-summary').textContent=native?'检测到 '+providers.length+' 个宿主 Provider':'检测到 '+providers.length+' 个 Provider · '+syncedTargets.length+' 个完全同步 · '+partialTargets.length+' 个部分同步';
    $('headless-sync-flow-status').textContent=native?'宿主直连':(syncedTargets.length||partialTargets.length)?'已同步 '+syncedTargets.length+' 个 · 部分同步 '+partialTargets.length+' 个':'待同步';
    headlessNextButton=null;headlessNextSyncButton=null;
    if(!providers.length){
      sourceList.appendChild(node('p',native?'尚未检测到宿主模型；请在 DSH → Models 中配置。':'尚未检测到来源模型；请在 DSH Desktop → Models 中配置。','muted'));
    }
    for(const p of providers){
      const card=node('article','','headless-provider-card'+(p.synced?' is-synced':''));
      const head=node('div','','headless-provider-head');
      const mark=node('span',p.kind==='registered'?'◇':'◈','headless-provider-mark');
      const title=node('div','','headless-provider-title');
      add(title,node('strong',p.id),node('small',(p.api||'DSH 模型 Provider')+(p.baseURL?' · '+p.baseURL:'')));
      const partial=partialTargets.includes(p);
      const state=node('span',native?'DSH 宿主已识别':p.kind==='registered'?'DSH 已注册':p.synced?(headlessGlobalOverride?'全局共享 · 已同步':'✓ 已同步'):partial?'部分同步':'待同步','headless-provider-state');
      state.dataset.state=p.kind==='registered'||p.synced?'synced':'pending';
      head.append(mark,title,state);card.appendChild(head);
      const providerActions=node('div','','headless-model-actions headless-provider-actions');
      if(native){
        providerActions.appendChild(node('small','直接使用宿主当前模型配置','setting-note'));
      }else if(p.kind==='registered'){
        providerActions.appendChild(node('small','DSH 官方/已注册模型，无需同步','setting-note'));
      }else if(p.synced){
        const done=node('button','✓ 已同步','headless-provider-action');done.type='button';done.disabled=true;providerActions.appendChild(done);
      }else{
        const syncButton=node('button','同步全部模型到 Headless →','headless-provider-action primary');syncButton.type='button';
        syncButton.disabled=mobileViewOnly;syncButton.title=mobileViewOnly?mobileDesktopHint:'预览并确认后，同步该 Provider 的全部来源模型，包括此前取消同步的模型';
        if(!headlessNextSyncButton)headlessNextSyncButton=syncButton;
        syncButton.addEventListener('click',()=>run(()=>syncHeadlessProvider(p)));
        providerActions.appendChild(syncButton);
      }
      card.appendChild(providerActions);
      const models=node('div','','headless-model-rows');
      for(const model of p.models){
        const detail=p.modelDetails?.find(x=>x.id===model)||{};
        const row=node('div','','headless-model-row');
        row.dataset.headlessPair=p.id+'\u0000'+model;row.tabIndex=0;
        row.dataset.connected=String(!native&&(p.kind==='registered'||(detail.routeSynced??p.synced)===true));
        add(row,node('div',model,'headless-model-name'),renderCapabilityChips(detail.source));
        if(!native&&p.kind==='custom')row.appendChild(node('small',row.dataset.connected==='true'?'已同步':detail.headless?'后台配置不同 · 需要重新同步':'此模型尚未同步','setting-note'));
        if(native){
          if(detail.hostImageEditable===true&&detail.source?.imageInputDeclared!==true){
            const action=node('button','补充图片输入声明','autonomous-only');action.type='button';action.disabled=mobileViewOnly||hostModelAvailable!==true;
            action.addEventListener('click',()=>run(async()=>{
              const payload={provider:p.id,model};
              const preview=await request('/headless-model/host-image-preview',payload);
              if(!preview.changed){await loadHeadlessModels();message('该模型已声明图片输入，请进行图片验收。');return;}
              if(!await confirmAction({title:'补充宿主图片输入声明？',description:'仅修改 DSH 宿主中 '+p.id+' / '+model+' 的输入能力声明。请确认服务商实际支持图片；不会调用模型或更改凭据、其他模型。保存后仍须图片验收。',confirmLabel:'确认声明图片输入'}))return;
              const result=await request('/headless-model/host-image-apply',{...payload,previewToken:preview.previewToken});
              await loadHeadlessModels();if(!platformSettingsUnavailable())await loadDshVisionStatus().catch(()=>{});syncMessage(result.note||'已保存，请进行图片验收。');message(result.note||'已保存图片输入声明');
            }));
            row.appendChild(action);
          }else if(detail.source?.imageInputDeclared!==true)row.appendChild(node('small','如模型实际支持图片，请在 DSH 模型设置中管理输入能力','setting-note'));
          if(detail.hostEffortEditable===true){
            const editor=node('details','','host-effort-editor headless-model-actions autonomous-only');
            const summary=node('summary','编辑思考深度声明');editor.appendChild(summary);
            const area=node('textarea');area.rows=5;area.setAttribute('aria-label','思考深度声明映射');area.placeholder='例如 {"off":null,"high":"high","max":"ultra"}';area.disabled=true;
            const help=node('small','JSON 映射：左侧为 DSH 档位，右侧为服务商值；留空恢复继承，false 表示禁用声明。宿主负责校验支持的档位；声明不代表实际可用。','setting-note');
            const save=node('button','预览并保存思考深度声明');save.type='button';save.disabled=true;
            const feedback=node('small','','setting-note host-effort-feedback');add(editor,help,area,save,feedback);row.appendChild(editor);
            const payload={provider:p.id,model};let loaded=false;
            editor.addEventListener('toggle',()=>{if(!editor.open||loaded||mobileViewOnly||hostModelAvailable!==true)return;run(async()=>{
              const result=await request('/headless-model/host-effort-read',payload);
              area.value=result.reasoningEfforts==null?'':JSON.stringify(result.reasoningEfforts,null,2);loaded=true;area.disabled=false;save.disabled=false;
            })});
            save.addEventListener('click',()=>run(async()=>{
              const draft=area.value.trim();let reasoningEfforts=null;
              try{if(draft)reasoningEfforts=JSON.parse(draft)}catch{throw Error('思考深度声明 JSON 格式错误。')}
              if(draft&&reasoningEfforts===null)throw Error('恢复继承请直接留空。');
              const next={...payload,reasoningEfforts},preview=await request('/headless-model/host-effort-preview',next);
              if(!preview.changed){feedback.textContent='声明未变化。';return;}
              const format=v=>v===null?'继承宿主目录':JSON.stringify(v);
              if(!await confirmAction({title:'保存宿主思考深度声明？',description:p.id+' / '+model+'：'+format(preview.before)+' → '+format(preview.after)+'。仅修改此模型声明，不自动调用模型；请确认服务商支持这些映射。',confirmLabel:'确认保存思考深度'}))return;
              const result=await request('/headless-model/host-effort-apply',{...next,previewToken:preview.previewToken});
              await loadHeadlessModels();syncMessage(result.note);message(result.note);
            }));
          }else row.appendChild(node('small','思考档位声明请在 DSH 模型设置中管理（如宿主支持）。','setting-note'));

        }else if(p.kind==='custom'&&!headlessGlobalOverride){
          const sourceActions=node('div','','headless-model-actions');
          const supplement=node('button','补充图片与思考能力','autonomous-only');supplement.type='button';supplement.disabled=mobileViewOnly;supplement.title=mobileViewOnly?mobileDesktopHint:'仅修改 Desktop/Web 来源的此模型能力声明，不直接同步到 Headless';
          supplement.addEventListener('click',()=>openHeadlessCapabilityWizard(p.id,model,detail,'source'));
          sourceActions.appendChild(supplement);
          row.appendChild(sourceActions);
        }
        models.appendChild(row);
      }
      card.appendChild(models);
      sourceList.appendChild(card);
    }
    if(!targets.length){
      const empty=node('div','','headless-target-empty');
      add(empty,node('strong','▱'),node('span',native?'检测到的宿主模型会出现在这里':'同步后会出现在这里'),node('small',native?'请在 DSH 配置模型后重新检测':'Headless 能力声明可在同步后单独补充'));
      targetList.appendChild(empty);
    }
    for(const p of targets){
      const card=node('article','','headless-provider-card'+(p.synced?' is-target-ready':''));
      const head=node('div','','headless-provider-head');
      const mark=node('span','▤','headless-provider-mark');
      const title=node('div','','headless-provider-title');
      add(title,node('strong',p.id),node('small',(native?'DSH 宿主模型':p.headlessApi||p.api||'DSH Headless')+(p.headlessBaseURL?' · '+p.headlessBaseURL:'')));
      const verifiedCount=(p.verifiedModels||[]).length;
      const partial=partialTargets.includes(p);
      const state=node('span',native?(verifiedCount?'宿主 · 已验证 '+verifiedCount+'/'+p.models.length:'宿主 · 待验证'):!p.synced?(partial?'部分同步 · 可单独验证仍有效的模型':'配置有差异 · 使用时同步'):verifiedCount?'✓ 已同步 · 已验证 '+verifiedCount+'/'+p.models.length:'✓ 已同步','headless-provider-state');
      state.dataset.state=!p.synced?'pending':verifiedCount?'verified':'synced';head.append(mark,title,state);card.appendChild(head);
      const models=node('div','','headless-model-rows');
      for(const model of p.models.filter(id=>p.modelDetails?.find(x=>x.id===id)?.headless)){
        const detail=p.modelDetails?.find(x=>x.id===model)||{};
        const cap=detail.headless||null;
        const verified=(p.verifiedModels||[]).includes(model);
        const routeSynced=p.kind==='registered'||(detail.routeSynced??p.synced)===true;
        const row=node('div','','headless-model-row');
        row.dataset.headlessPair=p.id+'\u0000'+model;row.tabIndex=0;
        row.dataset.connected=String(!native&&routeSynced);
        add(row,node('div',model,'headless-model-name'),renderCapabilityChips(cap));
        row.appendChild(node('small',!routeSynced?'文字连接验证 · 当前路由有差异，使用时同步':verified?'文字连接验证 · ✓ 已通过':'文字连接验证 · 待验证','setting-note'));
        if(!native&&detail.headlessOnlyOverride===true)row.appendChild(node('small','Headless 专属能力补充 · 不影响 Desktop','setting-note'));
        const actions=node('div','','headless-model-actions');
        let effortInput=null;
        if(native){
          const efforts=hostVerifiedRoutes.filter(x=>x.provider===p.id&&x.model===model).map(x=>(x.reasoningEffort||'模型默认')+(x.proofScope==='current-service'?'（仅本次宿主运行）':''));
          const label=node('label','验证思考深度（可分别验证多个档位；留空使用模型默认）','setting-note');effortInput=node('input');effortInput.type='text';effortInput.disabled=mobileViewOnly;effortInput.value=p.id===$('models-default-provider').value&&model===$('models-default-model').value?$('models-default-effort').value.trim():'';label.appendChild(effortInput);row.appendChild(label);
          const list=node('datalist');list.id='verify-efforts-'+encodeURIComponent(JSON.stringify([p.id,model]));effortInput.setAttribute('list',list.id);
          for(const value of cap?.reasoningEfforts||[]){const opt=node('option',value);opt.value=value;list.appendChild(opt)}row.appendChild(list);
          if(efforts.length)row.appendChild(node('small','已验证档位：'+efforts.join('、'),'setting-note'));
        }
        const verifyButton=node('button',verified?'重新验证文字':'验证文字连接',verified?'':'primary');verifyButton.type='button';verifyButton.disabled=mobileViewOnly||!routeSynced;verifyButton.title=mobileViewOnly?mobileDesktopHint:native?'执行一次真实宿主文字请求':'执行一次真实 Headless 文字请求';
        if(!headlessNextButton&&!verified&&!headlessGlobalVerified)headlessNextButton=verifyButton;
        verifyButton.addEventListener('click',()=>run(async()=>{
          const effort=effortInput?.value.trim();
          const accepted=await confirmAction({title:native?'验证宿主文字连接':'验证 Headless 文字连接',description:'即将用 '+p.id+' / '+model+(native?' · '+(effort||'模型默认'):'')+' 执行一次真实、无工具的文字请求，可能产生模型费用。文字连接通过不代表图片识别成功。',confirmLabel:'确认验证文字连接'});
          if(!accepted)return;
          syncMessage('正在调用 '+p.id+' / '+model+' 验证文字连接…');
          const result=await request('/headless-model/verify',{profile:headlessProfile(),provider:p.id,model,...(effortInput?{reasoningEffort:effort}:{})});
          const key=probeKey(result.routeKind==='host'?'host':'headless',result);overviewProbes.set(key,'ok');overviewErrors.delete(key);
          await loadHeadlessModels();const setupState=await loadFirstStart();if(active==='models'&&platformEnabled(setupState)&&setupState.welcomeCompleted!==true&&setupState.headlessVerified===true)await switchTab('firststart');if(!platformSettingsUnavailable())await loadDshVisionStatus().catch(()=>{});
          syncMessage('✓ '+result.provider+' / '+result.model+(result.routeKind==='host'?' · '+(result.reasoningEffort||'模型默认'):'')+' 的文字连接已通过。');
        }));
        actions.appendChild(verifyButton);
        if(!native&&p.kind==='custom'&&!headlessGlobalOverride&&detail.headless){
          const unsyncButton=node('button','取消同步','danger');unsyncButton.type='button';unsyncButton.disabled=mobileViewOnly;unsyncButton.title='仅从 Headless 删除本模型配置，不删除 Desktop 来源或 Ollama 模型';
          unsyncButton.addEventListener('click',()=>run(async()=>{
            const payload={profile:headlessProfile(),provider:p.id,model};
            const preview=await request('/headless-model/unsync-preview',payload);
            const accepted=await confirmAction({title:'取消 Headless 模型同步？',
              description:'仅从 DSH Headless 配置删除 '+p.id+' / '+model+'。Desktop/Web 来源不变，本地 Ollama 权重不会删除。此模型后续后台任务与验证将无法使用，已有任务配置可能需要重新选择。操作前会备份 Headless YAML。',
              confirmLabel:'确认从 Headless 移除',danger:true});
            if(!accepted)return;
            const outcome=await request('/headless-model/unsync',{...payload,previewToken:preview.previewToken});
            overviewProbes.delete(probeKey('headless',payload));overviewErrors.delete(probeKey('headless',payload));
            await loadHeadlessModels();if(!platformSettingsUnavailable())await loadDshVisionStatus();if(onboarding)await loadFirstStart();
            syncMessage(outcome.note||'已取消此模型的 Headless 同步');
          }));actions.appendChild(unsyncButton);
        }
        const sourceCap=detail.source||{},sourceInputs=new Set(sourceCap.input||[]),sourceEfforts=new Set(sourceCap.reasoningEfforts||[]);
        const needsCapability=sourceCap.textInputDeclared!==true||sourceCap.imageInputDeclared!==true||sourceCap.reasoningEffortsDeclared!==true||detail.headlessOnlyOverride===true;
        if(!native&&p.synced&&p.capabilityEditable===true&&needsCapability){
          const capabilityButton=node('button','补充图片与思考能力','autonomous-only');capabilityButton.type='button';
          capabilityButton.disabled=mobileViewOnly;capabilityButton.title=mobileViewOnly?mobileDesktopHint:'仅补充此模型的 Headless 能力声明';
          capabilityButton.addEventListener('click',()=>openHeadlessCapabilityWizard(p.id,model,detail));
          actions.appendChild(capabilityButton);
        }
        const activeVision=savedVisionRoute?.mode==='independent_dsh'&&savedVisionRoute?.provider===p.id&&savedVisionRoute?.model===model;
        if(activeVision&&(p.synced||dshVisionStatus?.route?.execution==='host')&&!platformSettingsUnavailable()){
          const imageState=({approved:'✓ 已人工认可',awaiting_review:'待人工验收',running:'正在实测',failed:'上次实测失败',rejected:'上次结果未认可',route_changed:'路由已变化，需重测',idle:'待验收'})[dshVisionStatus?.status]||'待验收';
          row.appendChild(node('small','图片实测 · '+imageState,'setting-note'));
          const imageButton=node('button','▧ 图片实测','primary');imageButton.type='button';imageButton.disabled=mobileViewOnly||visionRouteHasUnsavedChanges()||
            (native?dshVisionStatus?.route?.execution!=='host'||dshVisionStatus.route.complete!==true:!verified||dshVisionStatus?.route?.headlessVerified!==true)||dshVisionStatus?.status==='running';
          imageButton.title=native?'确认已保存的宿主路线后进行固定图片实测':verified?'启动当前已保存视觉模型的固定图片实测':'先通过此模型的 Headless 文字连接验证';
          imageButton.addEventListener('click',()=>run(async()=>{
            await loadDshVisionStatus();
            const probe=$('vision-probe-verify');
            if(!probe||probe.disabled)throw Error('请先确认当前 DSH 视觉路由已保存，且对应执行环境已就绪');
            probe.scrollIntoView({behavior:'smooth',block:'center'});probe.click();
          }));
          actions.appendChild(imageButton);
        }
        row.appendChild(actions);models.appendChild(row);
      }
      card.appendChild(models);targetList.appendChild(card);
    }
    queueHeadlessLinks();
    if(!headlessLinkResizeObserver&&typeof ResizeObserver!=='undefined'){
      headlessLinkResizeObserver=new ResizeObserver(queueHeadlessLinks);
      headlessLinkResizeObserver.observe(sourceList);
      headlessLinkResizeObserver.observe(targetList);
    }
  };
  const loadHeadlessModels=async(pageScope=null)=>{pageScope?.check();
    headlessNextButton=null;headlessNextSyncButton=null;
    $('headless-source-list').replaceChildren();$('headless-target-list').replaceChildren();
    try{
      const r=await request('/headless-model/status?profile='+encodeURIComponent(headlessProfile()),undefined, {pageScope});
      headlessCatalogKnown=true;headlessProviders=r.providers||[];
      hostModelAvailable=typeof r.hostModelAvailable==='boolean'?r.hostModelAvailable:null;
      if(mobileLocal()&&hostModelAvailable===false)throw Error('手机本机宿主模型服务暂不可用，请检查 DSH 模型设置。');
      hostVerifiedRoutes=r.execution==='host'&&Array.isArray(r.verifiedRoutes)?r.verifiedRoutes:[];
      if(hostModelAvailable===true)for(const [key,value] of overviewProbes)if(value==='ok'&&JSON.parse(key)[0]==='host'&&!hostVerifiedRoutes.some(v=>probeKey('host',v)===key))overviewProbes.delete(key);
      headlessCurrentCatalog=headlessProviders.filter(p=>Array.isArray(p.models)&&p.models.length);
      hostObservedModel=r.observedHostModel||r.defaultModel||null;
      const found=headlessCurrentCatalog.find(p=>p.id===hostObservedModel?.provider);
      if(hostObservedModel?.provider&&hostObservedModel?.model&&
        /^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,119}$/.test(hostObservedModel.provider)&&
        /^[a-zA-Z0-9][a-zA-Z0-9_.:/-]{0,199}$/.test(hostObservedModel.model)){
        if(found){if(!found.models.includes(hostObservedModel.model)){
          // UI-only: host-selected models missing from listModels are not syncable.
          headlessCurrentCatalog=headlessCurrentCatalog.map(p=>p===found?{...p,models:[...p.models,hostObservedModel.model],discoveryNote:'含宿主当前选中的未枚举模型'}:p);
        }}else headlessCurrentCatalog.push({id:hostObservedModel.provider,models:[hostObservedModel.model],kind:'observed-only',synced:false});
      }
      headlessGlobalVerified=r.anyVerified===true||headlessProviders.some(p=>(p.verifiedModels||[]).length>0);
      headlessGlobalOverride=r.globalOverride===true;
      headlessDefaultModel=r.defaultModel&&r.defaultModel.provider&&r.defaultModel.model?r.defaultModel:null;
      renderHeadlessBoard();renderHeadlessJourney(headlessProviders);updateVisionRemoteCopy();
      if(['model','defaults'].includes(wizardMounted))refreshWizardVerifiedChoices();else refreshModelRouteStatus();
      if(!headlessProviders.length){syncMessage(headlessCurrentCatalog.length?
        '官方模型目录暂时无法枚举；下拉框显示当前宿主所选模型（未验证）。请核对 DSH Models。':
        '没有找到可用的 DSH 模型。请先在 DSH → Models 中配置官方模型或自定义 Provider，再重新检测。',!headlessCurrentCatalog.length);return r;}
      syncMessage((hostModelAvailable===true?(headlessGlobalVerified?'✓ 已有宿主模型通过真实文字验证。':'还没有宿主模型通过真实文字验证。'):headlessGlobalVerified?'✓ 已有模型通过真实 Headless 文字验证。':'还没有模型通过真实 Headless 文字验证。')+
        ' 已检测到 '+headlessProviders.length+' 个 Provider。'+(r.globalOverride?' 当前采用 DSH 全局共享 Provider，不能单独修改 Headless 能力声明。':''));
      return r;
    }catch(e){pageScope?.check();
      hostModelAvailable=null;hostVerifiedRoutes=[];headlessCatalogKnown=false;headlessProviders=[];headlessCurrentCatalog=[];hostObservedModel=null;headlessDefaultModel=null;headlessGlobalVerified=false;headlessGlobalOverride=false;
      renderHeadlessBoard();renderHeadlessJourney([]);updateVisionRemoteCopy();
      if(['model','defaults'].includes(wizardMounted))refreshWizardVerifiedChoices();else refreshModelRouteStatus();
      syncMessage('后台模型检测失败：'+String(e.message||e)+'；下拉框仍保留已保存配置，切勿在未核实时切换模型。',true);return null;
    }
  };
  $('headless-source-profile').addEventListener('change',()=>run(loadHeadlessModels));
  $('headless-sync-refresh').addEventListener('click',()=>run(loadHeadlessModels));
  $('headless-capability-cancel').addEventListener('click',()=>$('headless-capability-dialog').close());
  $('headless-capability-apply').addEventListener('click',()=>run(async()=>{
    const target=headlessCapabilityTarget;if(!target)throw Error('没有选中的 Headless 模型');
    const sourceInputs=new Set(target.source.input||[]),sourceEfforts=new Set(target.source.reasoningEfforts||[]);
    const addInput=['text','image'].filter(key=>$('headless-capability-'+key).checked&&!sourceInputs.has(key));
    const addReasoningEfforts=[...document.querySelectorAll('[data-headless-effort]:checked')]
      .map(x=>x.dataset.headlessEffort).filter(key=>!sourceEfforts.has(key));
    const payload={profile:target.profile,provider:target.provider,model:target.model,addInput,addReasoningEfforts};
    $('headless-capability-dialog').close();
    const sourceScope=target.scope==='source';
    const preview=await request(sourceScope?'/headless-model/source-capabilities-preview':'/headless-model/capabilities-preview',payload);
    if(!preview.changed){message('当前模型能力声明已符合所选内容，无需写入。');return;}
    const summary=[preview.addedInput.length?'新增输入：'+preview.addedInput.join('、'):'',
      preview.addedReasoningEfforts.length?'新增思考档位：'+preview.addedReasoningEfforts.join('、'):''].filter(Boolean).join('；');
    const accepted=await confirmAction({title:sourceScope?'补充 Desktop 来源能力声明':'补充 Headless 能力声明',
      description:summary+'。只修改 '+target.provider+' / '+target.model+' 的 '+(sourceScope?'Desktop/Web 来源':'Headless')+' input / reasoningEfforts；不会自动修改另一端。能力声明不是中转站兼容性证明，修改后需重新同步（若适用）与验证。',
      confirmLabel:sourceScope?'确认写入 Desktop 来源':'确认仅写入 Headless'});
    if(!accepted)return;
    const result=await request(sourceScope?'/headless-model/source-capabilities':'/headless-model/capabilities',{...payload,previewToken:preview.previewToken});
    await loadHeadlessModels();await loadDshVisionStatus();
    syncMessage(result.note||'能力声明已更新；请重新验证。');
  }));
  $('headless-capability-reset').addEventListener('click',()=>run(async()=>{
    const target=headlessCapabilityTarget;if(!target)throw Error('没有选中的 Headless 模型');
    $('headless-capability-dialog').close();
    const payload={profile:target.profile,provider:target.provider,model:target.model,addInput:[],addReasoningEfforts:[],reset:true};
    const preview=await request('/headless-model/capabilities-preview',payload);
    if(!preview.changed){message('Headless 声明已与 Desktop 来源一致。');return;}
    const accepted=await confirmAction({title:'恢复 Desktop 来源能力声明',
      description:'将删除此模型在 Headless 中额外补充的 input / reasoningEfforts 声明，只保留 Desktop 来源原有声明。Desktop 不会修改。',confirmLabel:'恢复来源声明'});
    if(!accepted)return;
    const result=await request('/headless-model/capabilities',{...payload,previewToken:preview.previewToken});
    await loadHeadlessModels();await loadDshVisionStatus();syncMessage(result.note||'已恢复来源能力声明；模型验证回执已失效。');
  }));

  const loadModelInvocationDetails=async(pageScope=null)=>{pageScope?.check();
      try {
        const d=await request('/model-invocations',undefined, {pageScope});
        const rows=Array.isArray(d.entries)?d.entries:[];
        $('models-invocation-recent').textContent=rows.length?rows.slice(-25).reverse().map(x=>
          `${x.at||'?'} · ${x.trigger||'host'} / ${x.scene||'other'} · ${x.provider||'?'}/${x.model||'?'} · 思考深度 ${x.reasoningEffort===null?'宿主默认（未传）':x.reasoningEffort||'未记录'} · ${x.durationMs||0}ms · ${x.result==='failed'?'失败 '+(x.errorKind||'unknown'):'完成'} · Token 未报告`).join('\n')
          :'本账号暂无可核验的宿主模型调用记录。此列表仅覆盖留存的宿主模型调用记录，不是完整计费账本。';
      }catch{pageScope?.check();$('models-invocation-recent').textContent='本地模型调用归因暂不可读（不影响模型使用）'}
  };
  const loadModelUsage=async(pageScope=null)=>{pageScope?.check();
    try {
      const r=await request('/model-usage',undefined, {pageScope});
      for(const task of modelTaskIds){
        const v=r.tasks?.[task]||{today:0,lastAt:null};
        const when=v.lastAt?new Date(v.lastAt).toLocaleString('zh-CN',{hour12:false}):'暂无记录';
        $('models-'+task+'-usage').textContent='今日调用次数：'+Number(v.today||0)+' 次 · 上次调用时间：'+when;
      }
    } catch(e) {pageScope?.check();
      for(const task of modelTaskIds)$('models-'+task+'-usage').textContent='调用统计读取失败';
    }
    if(pageScope)deferPageSection(pageScope,$('models-invocation-recent').closest('details'),()=>loadModelInvocationDetails(pageScope),{disclosure:true});else await loadModelInvocationDetails();
  };
  for(const task of modelTaskIds){
    $('models-'+task+'-test').addEventListener('click',async()=>{
      const button=$('models-'+task+'-test'),result=$('models-'+task+'-test-result');
      if(overviewTesting)return;button.disabled=true;const testedPair=loadedModelPairs[task];let attempted=false;result.textContent='正在核对当前思考深度…';
      try {
        const formRoute=taskModelTestRoute(task);
        if(!testedPair?.provider||!testedPair?.model||probeKey('host',formRoute)!==probeKey('host',testedPair))throw Error('当前模型或思考深度与已保存路线不同，请先保存全部模型配置再测试。');
        result.textContent='正在验证 · '+(formRoute.reasoningEffort||'宿主默认（未传）')+'…';
        attempted=true;const r=await request('/model-test',{task,expectedRoute:formRoute});
        if(r.routeKind!=='host'||probeKey('host',r)!==probeKey('host',formRoute)||probeKey('host',taskModelTestRoute(task))!==probeKey('host',formRoute))throw Error('返回路线或当前编辑配置已变化，请重新测试。');
        result.textContent='✓ 已保存路线 · '+(r.routeKind==='host'?'宿主文字':r.routeKind==='headless'?'后台文字':'文字连接')+'（'+r.elapsedMs+'ms）'+(r.provider&&r.model?' · '+r.provider+' / '+r.model:'')+' · 思考深度 '+(r.reasoningEffort||'宿主默认（未传）')+' · '+r.note;
        result.dataset.probeOutcome='ok';result.dataset.probeRoute=r.routeKind||'';result.dataset.probeProvider=r.provider||'';result.dataset.probeModel=r.model||'';result.dataset.probeEffort=normalizedHostEffort(r.reasoningEffort);if(testedPair?.provider===r.provider&&testedPair?.model===r.model&&(r.routeKind!=='host'||result.dataset.probeEffort===normalizedHostEffort(testedPair.reasoningEffort)))overviewProbes.set(probeKey(r.routeKind,testedPair,task),'ok');if(r.routeKind==='host')await loadHeadlessModels();refreshModelRouteStatus();
        result.style.color='var(--action)';
      } catch(e) {
        result.textContent='✗ '+String(e?.message||'测试失败').slice(0,520);if(!attempted||probeKey('host',taskModelTestRoute(task))!==probeKey('host',testedPair)){for(const key of ['probeOutcome','probeRoute','probeProvider','probeModel','probeEffort'])delete result.dataset[key];result.style.color='var(--bad)';return;}result.dataset.probeOutcome='failed';result.dataset.probeRoute=hostModelAvailable===false?'headless':'host';result.dataset.probeProvider=testedPair?.provider||'';result.dataset.probeModel=testedPair?.model||'';result.dataset.probeEffort=normalizedHostEffort(testedPair?.reasoningEffort);if(testedPair&&probeKey('host',taskModelTestRoute(task))===probeKey('host',testedPair)){const key=probeKey(result.dataset.probeRoute,testedPair,task);overviewProbes.set(key,'failed');overviewErrors.set(key,String(e?.message||e));}refreshModelRouteStatus();
        result.style.color='var(--bad)';
      } finally {button.disabled=mobileViewOnly||(task==='vision'&&(visionIsLocal()||visionIsNative()));}
    });
  }
  // 只列出 DSH 实际发现的模型：官方注册目录 + 已同步的自定义 Provider。
  // 选项值仍保持原来的 provider/model 字符串，后端运行逻辑不被改写。
  const modelRouteControls=[...modelDefs.map(([group,provider,model])=>({group,provider,model})),
    {group:'memory',provider:'mainSessionMemoryModelProvider',model:'mainSessionMemoryModelId',memory:true}];
  const option=(value,label)=>{const el=document.createElement('option');el.value=value;el.textContent=label;return el};
  const getGroupProvider=group=>group==='memory'?'main-memory-model-provider':'model-'+modelRouteControls.find(x=>x.group===group).provider;
  const getGroupModel=group=>group==='memory'?'main-memory-model-id':'model-'+modelRouteControls.find(x=>x.group===group).model;
  const setSelect=(el,values,value)=>{el.replaceChildren(...values);if(value&&!values.some(x=>x.value===value))el.appendChild(option(value,'旧配置：'+value));el.value=value||''};
  const normalizedHostEffort=raw=>{const effort=String(raw||'').trim();if(effort.startsWith('"'))try{const parsed=JSON.parse(effort);if(typeof parsed==='string')return parsed}catch{}return effort};
  const wizardModelVerified=(provider,model,effort=$('models-default-effort').value.trim())=>hostModelAvailable===true?hostVerifiedRoutes.some(x=>x.provider===provider&&x.model===model&&String(x.reasoningEffort||'')===normalizedHostEffort(effort)):headlessProviders.some(x=>x.id===provider&&x.verifiedModels?.includes(model));
  const renderWizardHeadlessStatus=()=>{
    const panel=$('fs-wizard-headless-status');if(!panel)return;
    const provider=$('models-default-provider').value,model=$('models-default-model').value;
    const p=headlessProviders.find(x=>x.id===provider&&x.models?.includes(model));
    const verified=wizardModelVerified(provider,model);
    const synced=!!p&&(p.kind==='registered'||(p.modelDetails?.find(x=>x.id===model)?.routeSynced??p.synced)===true);
    panel.dataset.state=verified?'verified':'missing';
    $('fs-wizard-headless-status-icon').textContent=verified?'✓':'!';
    $('fs-wizard-headless-status-title').textContent=verified?'所选模型 · 后台文字已验证':synced?'所选模型 · 等待文字验证':p?'所选模型 · 待准备':'请选择已检测到的模型';
    $('fs-wizard-headless-status-detail').textContent=hostModelAvailable===true?(verified?'所选宿主模型及思考深度已取得文字验证记录；图片理解仍需单独验收。':'使用 DSH 宿主直接验证所选模型及思考深度，无需同步。'):verified?'后台文字连接已通过。宿主连接和图片能力仍需各自验证。':p?'为视频探索准备独立后台并验证文字连接，无需再次选择模型。':'请先在 DSH 模型设置中添加模型，再重新检测。';
    $('fs-wizard-headless-status-providers').textContent=provider&&model?provider+' / '+model:'';
    const prepare=$('fs-wizard-prepare-model');if(prepare){prepare.hidden=verified;prepare.textContent=synced?'验证文字连接':'准备并验证所选模型';prepare.dataset.readinessDisabled=String(mobileViewOnly||!p);if(prepare.getAttribute('aria-busy')!=='true')prepare.disabled=mobileViewOnly||!p;}
  };
  const updateWizardModelFinish=()=>{const button=$('fs-wizard-default-save');if(!button)return;const p=$('models-default-provider').value,m=$('models-default-model').value;const ready=wizardModelVerified(p,m);button.hidden=!ready;button.dataset.readinessDisabled=String(mobileViewOnly||!ready);if(button.getAttribute?.('aria-busy')!=='true')button.disabled=mobileViewOnly||!ready;renderWizardHeadlessStatus();};
  const syncWizardReflectionDefault=()=>{
    if(!['model','defaults'].includes(wizardMounted)||!wizardReflectionFollowsDefault)return;
    const p=$('models-default-provider').value,m=$('models-default-model').value;
    $('model-mainSessionReflectionModelProvider').value=p;
    renderRouteModelSelect(modelRouteControls.find(e=>e.group==='reflection'),m);
    $('models-reflection-effective').textContent=p&&m?'沿用默认模型：'+p+' / '+m:'请先选择默认模型';
  };
  const refreshWizardVerifiedChoices=()=>{
    const p=$('models-default-provider'),m=$('models-default-model'),prev=p.value,model=m.value;
    setSelect(p,[option('','请选择 Provider'),...headlessCurrentCatalog.map(x=>option(x.id,x.id))],prev);
    renderDefaultModelSelect(p.value,model);updateWizardModelFinish();
  };
  let loadedModelPairs={},loadedModelConfig=null,localVisionOverview=null,embeddingOverview=null;
  const modelTaskLabels={default:'默认模型',behaviorDecision:'行为决策',interaction:'社交互动',reflection:'人生反思',dailyDynamic:'生活动态',memeRules:'表情包规则',video:'视频 Agent',vision:'视频视觉',memory:'AI 记忆检索'};
  const overviewProbes=new Map(),overviewErrors=new Map();let overviewTesting=false;
  const probeKey=(route,pair)=>JSON.stringify([route,route==='headless'&&typeof headlessProfile==='function'?headlessProfile():'',pair?.provider||'',pair?.model||'',...(route==='host'?[normalizedHostEffort(pair?.reasoningEffort)]:[])]);
  const hostOverviewTasks=['behaviorDecision','interaction','reflection','dailyDynamic','memeRules'];
  const memoryAIEnabled=()=>loadedModelConfig?.mainSessionMemoryEnabled!==false&&loadedModelConfig?.mainSessionMemorySemanticEnabled===true;
  const overviewHostRoute=()=>hostModelAvailable===true?'host':hostModelAvailable===false?'headless':null;
  // Catalog readiness and a successful model response are different facts.
  // The overview is a read-only projection of saved routes and live catalog;
  // it never sends a model prompt until the owner explicitly starts a test.
  const overviewJobs=()=>{
    const map=new Map(),add=(route,task)=>{
      const pair=loadedModelPairs[task];if(!route||!pair?.provider||!pair?.model)return;
      const key=probeKey(route,pair);if(!map.has(key))map.set(key,{key,route,pair,task,tasks:[]});map.get(key).tasks.push(task);
    };
    if(!loadedModelConfig)return [];
    const platform=typeof platformSettingsUnavailable!=='function'||!platformSettingsUnavailable();
    if(platform){
      for(const task of [...hostOverviewTasks,'video'])add(overviewHostRoute(),task);
      if(loadedModelConfig.visionEnabled===true&&loadedModelConfig.visionMode==='independent_dsh')add(overviewHostRoute(),'vision');
    }
    if(memoryAIEnabled())add(overviewHostRoute(),'memory');
    // If all tasks override the saved default, test that route too. Prefer a
    // real task's existing endpoint when the default is already covered.
    if(platform&&hostModelAvailable===true)add('host','default');
    return [...map.values()];
  };
  const overviewJobConfig=job=>{
    if(!job?.pair?.provider||!job.pair.model)return 'missing';
    if(job.route==='headless'){
      const state=backgroundState(job.pair.provider,job.pair.model);
      return ['后台文字已验证','后台文字待验证'].includes(state)?'ready':state==='未同步或后台配置不同'?'missing':'unknown';
    }
    const p=headlessProviders.find(x=>x.id===job.pair.provider&&x.models?.includes(job.pair.model));
    if(!p)return 'unknown'; // a partial catalog is not proof of an invalid route
    const cap=p.modelDetails?.find(x=>x.id===job.pair.model)?.source;
    const effort=normalizedHostEffort(job.pair.reasoningEffort);
    if(cap?.textInputDeclared===false||effort&&Array.isArray(cap?.reasoningEfforts)&&cap.reasoningEfforts.length&&!cap.reasoningEfforts.includes(effort))return 'invalid';
    if(effort&&!(Array.isArray(cap?.reasoningEfforts)&&cap.reasoningEfforts.length))return 'partial';
    return 'ready';
  };
  const overviewJobState=job=>{
    if(job.route==='headless'&&backgroundState(job.pair.provider,job.pair.model)==='未同步或后台配置不同')return 'missing';
    const probe=overviewProbes.get(job.key);
    if(probe==='failed')return 'failed';if(probe==='running')return 'running';
    if(job.route==='headless')return videoRouteVerified(job.pair.provider,job.pair.model)?'ok':'unknown';
    return probe==='ok'||hostVerifiedRoutes.some(v=>probeKey('host',v)===job.key)?'ok':'unknown';
  };
  const overviewStateText={ok:'已有连接成功回执',failed:'连接测试失败',running:'测试中',missing:'需要同步',unknown:'尚未测试'};
  const overviewConfigText={ready:'配置已识别',partial:'已识别 · 思考档位未声明',invalid:'配置不兼容',missing:'配置未就绪',unknown:'目录待确认'};
  const renderOverviewJobs=(id,jobs)=>{
    const list=$(id);list.replaceChildren();
    for(const job of jobs){const state=overviewJobState(job),config=overviewJobConfig(job),row=document.createElement('div');row.className='model-ready-route';row.dataset.tone=config==='invalid'||config==='missing'||state==='failed'?'bad':state==='ok'?'good':'pending';
      const title=document.createElement('strong');title.textContent=job.pair.provider+' / '+job.pair.model+' · '+(job.route==='host'?'宿主 · '+(job.pair.reasoningEffort||'模型默认'):'后台');
      const usage=document.createElement('small');usage.textContent=job.tasks.map(task=>modelTaskLabels[task]).join('、');row.appendChild(title);row.appendChild(usage);
      const result=document.createElement('small');result.textContent=overviewConfigText[config]+' · '+overviewStateText[state];row.appendChild(result);
      if(config==='invalid'){const detail=document.createElement('small');detail.textContent='模型声明的文字输入或思考深度不支持当前配置；未发起请求。';row.appendChild(detail);}
      if(state==='failed'&&overviewErrors.has(job.key)){const detail=document.createElement('small');detail.textContent=overviewErrors.get(job.key);row.appendChild(detail);}list.appendChild(row);}
  };
  const canOverviewTest=job=>job.route==='host'?overviewJobConfig(job)!=='invalid':['后台文字已验证','后台文字待验证'].includes(backgroundState(job.pair.provider,job.pair.model));
  $('model-ready-test-all').addEventListener('click',()=>run(async()=>{
    if(overviewTesting||mobileViewOnly)return;
    const profile=headlessProfile(),allJobs=overviewJobs(),jobs=allJobs.filter(canOverviewTest);if(!jobs.length)throw Error('暂无可以测试的模型；请先选择并保存模型，或完成后台同步。');
    if(!await confirmAction({title:'一键测试已保存的模型',description:'将按实际 Provider、模型、调用通道及宿主思考深度去重，依次执行 '+jobs.length+' 次真实文字连接测试（'+(allJobs.length-jobs.length)+' 条配置不兼容或未准备的路线不测试），可能产生模型费用。不自动同步、不更换模型；本地运行时及图片理解使用原专用验收。',confirmLabel:'开始测试'}))return;
    overviewTesting=true;refreshModelRouteStatus();let ok=0,failed=0,skipped=allJobs.length-jobs.length,backendTested=false;
    try{
      for(const job of jobs){
        if(headlessProfile()!==profile||!overviewJobs().some(current=>current.key===job.key&&current.task===job.task)||!canOverviewTest(job)){skipped++;continue;}
        overviewProbes.set(job.key,'running');overviewErrors.delete(job.key);refreshModelRouteStatus();
        try{
          const r=job.route==='host'&&job.task!=='default'?await request('/model-test',{task:job.task,expectedRoute:{provider:job.pair.provider,model:job.pair.model,reasoningEffort:normalizedHostEffort(job.pair.reasoningEffort)}}):await request('/headless-model/verify',{profile,provider:job.pair.provider,model:job.pair.model,...(job.route==='host'?{reasoningEffort:normalizedHostEffort(job.pair.reasoningEffort),expectedSavedDefault:true}:{})});
          if(r.provider!==job.pair.provider||r.model!==job.pair.model||(job.route==='host'&&(r.routeKind!=='host'||normalizedHostEffort(r.reasoningEffort)!==normalizedHostEffort(job.pair.reasoningEffort))))throw Error('返回路线与测试目标不同，请重新读取配置');
          overviewProbes.set(job.key,'ok');ok++;
        }catch(error){overviewProbes.set(job.key,'failed');overviewErrors.set(job.key,String(error?.message||error));failed++;$('model-ready-test-feedback').textContent=job.pair.provider+' / '+job.pair.model+'：'+String(error?.message||error);}
        backendTested=true;
        refreshModelRouteStatus();
      }
      if(backendTested)await loadHeadlessModels();
      const feedback='本轮测试：通过 '+ok+'，失败 '+failed+'，未测试或配置变化而跳过 '+skipped+'。';
      $('model-ready-test-feedback').textContent=feedback+(failed?' 请查看各模型状态及专用模型连接测试。':'');message(feedback,failed>0);
    }finally{overviewTesting=false;refreshModelRouteStatus();}
  }));
  const backgroundState=(provider,model)=>{
    if(!provider||!model)return '未选择';
    const p=headlessProviders.find(x=>x.id===provider);
    if(!p||!p.models?.includes(model))return '后台状态未知（未验证）';
    if(p.verifiedModels?.includes(model))return '后台文字已验证';
    const detail=p.modelDetails?.find(x=>x.id===model);
    return p.kind==='registered'||detail?.routeSynced===true||(!detail&&p.synced===true)?'后台文字待验证':'未同步或后台配置不同';
  };
  const videoRouteVerified=(provider,model)=>backgroundState(provider,model)==='后台文字已验证';
  const modelOptionLabel=(provider,model)=>model+' · '+(hostModelAvailable===true?(headlessProviders.some(p=>p.id===provider&&p.models?.includes(model))?'宿主目录已识别':'宿主目录待确认'):backgroundState(provider,model));
  const effectiveModelForm=group=>{
    const defaultPair={provider:$('models-default-provider').value,model:$('models-default-model').value};
    const selected={provider:$(getGroupProvider(group)).value,model:$(getGroupModel(group)).value};
    const inherited=group==='behaviorDecision'?{provider:$(getGroupProvider('interaction')).value||defaultPair.provider,model:$(getGroupModel('interaction')).value||defaultPair.model}:defaultPair;
    return {provider:selected.provider||inherited.provider,model:selected.model||inherited.model,explicit:!!(selected.provider||selected.model),incomplete:!!(selected.provider!==''&&selected.model==='')};
  };
  const taskModelTestRoute=group=>{
    if(group==='vision'){const v=resolveVisionRouteForm();return {provider:v.provider,model:v.model,reasoningEffort:normalizedHostEffort(v.effort)}}
    const pair=effectiveModelForm(group),same=(a,b)=>a.provider===b.provider&&a.model===b.model;
    const effortFor=g=>normalizedHostEffort($(g==='memory'?'main-memory-model-effort':'model-'+modelDefs.find(x=>x[0]===g)?.[3])?.value);
    const defaults={provider:$('models-default-provider').value,model:$('models-default-model').value};
    const reasoningEffort=effortFor(group)||(group==='behaviorDecision'&&same(pair,effectiveModelForm('interaction'))?effortFor('interaction'):'')||(same(pair,defaults)?normalizedHostEffort($('models-default-effort').value):'');
    return {provider:pair.provider,model:pair.model,reasoningEffort};
  };
  const routeHint=(group,pair)=>{
    if(!pair.provider||!pair.model||pair.incomplete)return '请选择完整模型';
    const back=backgroundState(pair.provider,pair.model);
    if(group==='video')return hostModelAvailable===true?'Life 统一探索 · 宿主文字路线；更换路线时使用真实连接回执':'独立视频探索 · '+back;
    if(group==='vision')return hostModelAvailable===true?'DSH 宿主远程视觉；图片另需实测':'DSH 远程视觉 · '+back+'；图片另需实测';
    if(group==='memory')return hostModelAvailable===true?'日常及独立 AI 回忆使用宿主；独立回忆需实际连接验证，缺少验证时回退本地':'AI 回忆旧宿主兼容 · '+back+'；缺少验证时回退本地';
    return '优先宿主文字 · 无需同步；旧宿主兼容：'+back;
  };
  const renderRouteModelSelect=(entry,chosen='')=>{
    const catalog=headlessCurrentCatalog.find(p=>p.id===$(getGroupProvider(entry.group)).value);
    const models=['model','defaults'].includes(wizardMounted)||entry.group==='video'?headlessProviders.find(p=>p.id===catalog?.id)?.verifiedModels||[]:Array.isArray(catalog?.models)?catalog.models:[];
    const select=$(getGroupModel(entry.group));
    setSelect(select,[option('','沿用默认／上游任务'),...models.map(m=>option(m,modelOptionLabel(catalog?.id,m)))],chosen);
    if(entry.group==='video'&&chosen&&!models.includes(chosen)){const old=Array.from(select.options||select.children).find(x=>x.value===chosen);if(old){old.disabled=true;old.textContent=chosen+' · 原配置，后台未就绪';}}
  };
  const refreshEffortChoices=(group='default')=>{
    const pair=group==='default'?{provider:$('models-default-provider').value,model:$('models-default-model').value}:effectiveModelForm(group);
    const inputId=group==='default'?'models-default-effort':group==='memory'?'main-memory-model-effort':'model-'+modelDefs.find(x=>x[0]===group)?.[3];
    const list=$(inputId+'-options');if(!list)return;
    const detail=headlessProviders.find(p=>p.id===pair.provider)?.modelDetails?.find(x=>x.id===pair.model);
    const capability=hostModelAvailable===true?detail?.source:detail?.headless||detail?.source;
    list.replaceChildren(...(capability?.reasoningEfforts||[]).map(value=>option(value,value)));
    const input=$(inputId);if(input)input.placeholder=capability?.reasoningEfforts?.length?'选择声明档位或自由输入；留空用默认':'未读取到声明；可留空或输入支持的值';
  };
  const renderDefaultModelSelect=(provider,chosen='')=>{
    const catalog=headlessCurrentCatalog.find(p=>p.id===provider),models=Array.isArray(catalog?.models)?catalog.models:[];
    setSelect($('models-default-model'),[option('','请选择模型'),...models.map(m=>option(m,modelOptionLabel(provider,m)))],chosen);refreshEffortChoices();
  };
  const updateRouteDescription=group=>{
    refreshEffortChoices(group);const pair=effectiveModelForm(group);
    const inherited=group==='behaviorDecision'?'未单独指定：继承「社交互动模型」':'沿用默认模型';
    $('models-'+group+'-effective').textContent=(pair.explicit?'独立选择':inherited)+'：'+(pair.provider&&pair.model?pair.provider+' / '+pair.model:'未配置')+' · '+routeHint(group,pair);
  };
  const refreshModelRouteStatus=()=>{
    refreshEffortChoices();if(['model','defaults'].includes(wizardMounted))return;
    for(const entry of modelRouteControls){
      const select=$(getGroupModel(entry.group)),provider=$(getGroupProvider(entry.group)).value;
      if(entry.group==='video')renderRouteModelSelect(entry,select.value);
      for(const opt of Array.from(select.options||[]))if(opt.value&&!opt.disabled)opt.textContent=modelOptionLabel(provider,opt.value);
      updateRouteDescription(entry.group);
      const button=$('models-'+entry.group+'-test');
      if(!button)continue;
      button.textContent=typeof hostModelAvailable!=='undefined'&&hostModelAvailable===true?'宿主文字测试':typeof hostModelAvailable!=='undefined'&&hostModelAvailable===false?'后台文字复测':'文字连接测试';
      if(entry.group==='memory')button.textContent='当前路线文字测试';
    }
    const defaultSelect=$('models-default-model');for(const opt of Array.from(defaultSelect.options||[]))if(opt.value)opt.textContent=modelOptionLabel($('models-default-provider').value,opt.value);
    const readyHost=$('model-ready-host');if(!readyHost)return;
    const status=(group,tone,title,detail)=>{const el=$('model-ready-'+group);el.textContent=detail;const badge=$('model-ready-'+group+'-badge');badge.textContent=title;badge.dataset.tone=tone;};
    const same=(a,b)=>!!a&&!!b&&a.provider===b.provider&&a.model===b.model;
    const jobs=overviewJobs(),hostJobs=jobs.filter(j=>j.tasks.some(task=>task==='default'||hostOverviewTasks.includes(task)));
    const groupConfig=(routes,missing=false)=>{
      const states=routes.map(overviewJobConfig);
      return missing||states.some(x=>x==='missing'||x==='invalid')?['bad','配置未就绪']:states.length&&states.every(x=>x==='ready')?['good','配置已识别']:['pending','配置待确认'];
    };
    const groupSummary=routes=>routes.length?routes.length+' 条去重路线 · '+routes.filter(j=>overviewJobState(j)==='ok').length+' 条已有成功回执'+(routes.some(j=>overviewJobState(j)==='failed')?' · 有连接测试失败':''):'尚未取得已保存的模型路线';
    const hostMissing=loadedModelConfig&&hostOverviewTasks.some(g=>!loadedModelPairs[g]?.provider||!loadedModelPairs[g]?.model);
    status('host',...groupConfig(hostJobs,hostMissing),groupSummary(hostJobs));
    renderOverviewJobs('model-ready-host-routes',hostJobs);
    const allTest=$('model-ready-test-all');allTest.dataset.readinessDisabled=String(mobileViewOnly||overviewTesting||!jobs.some(canOverviewTest));allTest.disabled=allTest.dataset.readinessDisabled==='true';allTest.textContent=overviewTesting?'正在逐项测试…':'一键测试全部模型连接';
    const video=loadedModelPairs.video||effectiveModelForm('video'),nativeVideo=hostModelAvailable===true;
    const videoJobs=jobs.filter(j=>j.tasks.includes('video'));
    status('video',...groupConfig(videoJobs,!!loadedModelConfig&&(!video.provider||!video.model)),(nativeVideo?'Life 统一探索 · 宿主文字路线':'旧宿主后台文字路线')+' · '+groupSummary(videoJobs));
    renderOverviewJobs('model-ready-video-routes',videoJobs);
    const ai=memoryAIEnabled(),localMemory=embeddingOverview,memoryJobs=jobs.filter(j=>j.tasks.includes('memory'));
    const memoryMissing=ai&&(!loadedModelPairs.memory?.provider||!loadedModelPairs.memory?.model);
    const memoryConfig=ai?groupConfig(memoryJobs,memoryMissing):['good','本地检索'];
    status('memory',localMemory===true?memoryConfig[0]:memoryConfig[0]==='bad'?'bad':'pending',memoryConfig[0]==='bad'?memoryConfig[1]:localMemory===true?memoryConfig[1]:'本地资源待确认',(localMemory===true?'本地向量检索已就绪':localMemory===false?'本地向量尚未就绪，仍可词法检索':'本地向量状态待确认')+' · '+(ai?groupSummary(memoryJobs):'AI 辅助未开启'));
    renderOverviewJobs('model-ready-memory-routes',memoryJobs);
    const mode=$('models-vision-mode').value;
    const local=mode==='independent_native'||mode==='independent_local';
    const savedMode=loadedModelConfig?.visionMode||'independent_native';const vr=loadedModelPairs.vision||effectiveModelForm('vision');
    const remoteApproved=typeof dshVisionStatus!=='undefined'&&dshVisionStatus?.verified===true&&dshVisionStatus.route?.provider===vr.provider&&dshVisionStatus.route?.model===vr.model;
    const nativeReady=typeof llamaVisionState!=='undefined'&&llamaVisionState?.visionEnabled===true&&llamaVisionState?.runtime?.installed&&llamaVisionState.models?.some(m=>m.id===llamaVisionState.active&&m.filesPresent);
    const ollamaReady=localVisionOverview?.running===true&&localVisionOverview?.visionEnabled===true&&localVisionOverview.models?.some(m=>m.id===localVisionOverview.active&&m.installed&&m.verified);
    const visionKnown=savedMode==='independent_native'?typeof llamaVisionState!=='undefined'&&!!llamaVisionState:savedMode==='independent_local'?!!localVisionOverview:typeof dshVisionStatus!=='undefined'&&!!dshVisionStatus;
    const visionReady=savedMode==='independent_native'?nativeReady:savedMode==='independent_local'?ollamaReady:remoteApproved&&(dshVisionStatus?.route?.execution==='host'||videoRouteVerified(vr.provider,vr.model));
    const enabled=loadedModelConfig?.visionEnabled===true;
    status('vision',!loadedModelConfig?'pending':!enabled?'off':visionReady?'good':visionKnown?'bad':'pending',!loadedModelConfig?'待确认':!enabled?'未开启':visionReady?'已就绪':visionKnown?'未就绪':'待确认',(savedMode==='independent_native'?'内置视觉':savedMode==='independent_local'?'Ollama':'DSH 远程视觉')+' · '+(!enabled?(savedMode==='independent_dsh'&&remoteApproved?'图片验收已认可 · 未启用画面观察':'未启用画面观察'):visionReady?(savedMode==='independent_native'?'已启用，运行时与模型文件齐全（图片测试记录仅本次进程）':'资源及图片验收有效'):visionKnown?'资源或图片验收未就绪':'尚未取得完整状态'));
    renderOverviewJobs('model-ready-vision-routes',jobs.filter(j=>j.tasks.includes('vision')));
    const dirty=Object.keys(loadedModelPairs).filter(g=>g!=='default').some(g=>!same(loadedModelPairs[g],effectiveModelForm(g)))||loadedModelConfig&&($('main-memory-semantic').checked!==loadedModelConfig.mainSessionMemorySemanticEnabled||mode!==savedMode||$('models-vision-enabled').checked!==loadedModelConfig.visionEnabled);
    $('model-ready-note').textContent=(dirty?'存在未保存的选择；':'')+'总览仅自动检查配置并读取已有测试结果，不发送模型请求。点击连接测试并确认后才会真实调用 AI 模型，可能产生费用。';
    const preview=$('model-default-preview-rows');if(!preview)return;
    const rows=[];for(const entry of modelRouteControls){
      const g=entry.group,pair=effectiveModelForm(g),row=document.createElement('article'),name=document.createElement('strong'),detail=document.createElement('small'),open=document.createElement('button');
      row.className='model-index-item'+(g==='memory'?'':' autonomous-only');name.textContent=modelTaskLabels[g];
      detail.textContent=g==='vision'&&local?(mode==='independent_native'?'内置本地视觉':'Ollama 本地视觉')+' · 不随默认模型改变':(pair.explicit?'独立设置':g==='behaviorDecision'?'沿用互动':'沿用默认')+' · '+(pair.provider&&pair.model?pair.provider+' / '+pair.model:'未选择')+' · '+routeHint(g,pair);
      open.type='button';open.textContent='配置 / 测试';open.setAttribute?.('aria-label','配置或测试'+modelTaskLabels[g]);open.dataset.modelDialogOpen=g;open.addEventListener('click',()=>revealTarget($('model-dialog-'+g).querySelector('.model-task')));row.appendChild(name);row.appendChild(detail);row.appendChild(open);rows.push(row);
    }preview.replaceChildren(...rows);
  };
  const renderModelDropdowns=(c,hostTaskRoutes=null)=>{
    const observed=new Map(headlessCurrentCatalog.map(x=>[x.id,{...x,models:[...(x.models||[])]}]))
    const include=(provider,model)=>{
      if(!provider||!model||!/^[^\s\r\n\0]{1,120}$/.test(provider)||!/^[^\r\n\0]{1,200}$/.test(model))return
      const row=observed.get(provider)
      if(row){if(!row.models.includes(model))row.models.push(model)}
      else observed.set(provider,{id:provider,models:[model],kind:'saved-only',synced:false})
    }
    include(c.pluginDefaultModelProvider,c.pluginDefaultModelId)
    for(const x of modelRouteControls)include(c[x.provider],c[x.model])
    if(typeof hostObservedModel!=='undefined'&&hostObservedModel)include(hostObservedModel.provider,hostObservedModel.model)
    headlessCurrentCatalog=[...observed.values()]
    const unverified=headlessCurrentCatalog.filter(x=>['observed-only','saved-only'].includes(x.kind))
    $('models-catalog-diagnostic').textContent=unverified.length?
      '目录不完整：已额外恢复 '+unverified.length+' 个当前宿主选择或历史配置 Provider。它们是已有标识，不代表适配器已注册或连接通过；若测试失败 502，请先检查模型中转站。':
      '下拉框基于已检测模型目录，连接测试请求已保存任务的实际路线；出现 502 时请检查中转站与上游服务。'
    const defaultProvider=String(c.pluginDefaultModelProvider||headlessDefaultModel?.provider||'');
    const defaultModel=String(c.pluginDefaultModelId||headlessDefaultModel?.model||'');
    // DOM <option> nodes have ONE parent: reusing an array across <select>s
    // silently moves every option to the last route and empties the earlier
    // Provider dropdowns. Build fresh DOM nodes for EACH select instead.
    const providerOptions=()=>[option('','沿用默认／上游任务'),...headlessCurrentCatalog.map(p=>option(p.id,p.id+(['saved-only','observed-only'].includes(p.kind)?'（仅历史／宿主选择，未验证）':'')))];
    setSelect($('models-default-provider'),providerOptions(),defaultProvider);renderDefaultModelSelect(defaultProvider,defaultModel);
    $('models-default-effort').value=String(c.pluginDefaultModelReasoningEffort||'');
    $('models-default-summary').textContent=defaultProvider&&defaultModel?'当前默认模型：'+defaultProvider+' / '+defaultModel:'尚未设置默认模型';
    for(const entry of modelRouteControls){
      const provider=String(c[entry.provider]||'');
      const model=String(c[entry.model]||'');
      setSelect($(getGroupProvider(entry.group)),providerOptions(),provider);renderRouteModelSelect(entry,model);updateRouteDescription(entry.group);
    }
    loadedModelPairs=Object.fromEntries(modelRouteControls.map(e=>[e.group,hostModelAvailable===true&&hostTaskRoutes?{...(hostTaskRoutes[e.group]||{}),reasoningEffort:normalizedHostEffort(hostTaskRoutes[e.group]?.reasoningEffort)}:effectiveModelForm(e.group)]));
    if(hostModelAvailable===true&&hostTaskRoutes?.default)loadedModelPairs.default=hostTaskRoutes.default;
    loadedModelConfig={...c,mainSessionMemorySemanticEnabled:c.mainSessionMemorySemanticEnabled===true,visionEnabled:c.visionEnabled===true};
  };
  const previewDefaultModelChange=()=>{
    const provider=$('models-default-provider').value,model=$('models-default-model').value;
    $('models-default-summary').textContent=provider&&model?'待保存的默认模型：'+provider+' / '+model:'请选择默认 Provider 和模型。';
    $('models-recommendation-note').textContent='只改变沿用默认的任务；专用模型、思考深度和本地视觉不变。请查看应用前预览，再保存。';
    refreshModelRouteStatus();
  };
  $('models-default-effort').addEventListener('input',()=>{if(['model','defaults'].includes(wizardMounted))updateWizardModelFinish()});
  $('models-default-provider').addEventListener('change',()=>{renderDefaultModelSelect($('models-default-provider').value,'');if(['model','defaults'].includes(wizardMounted)){syncWizardReflectionDefault();updateWizardModelFinish()}else previewDefaultModelChange()});
  $('models-default-model').addEventListener('change',()=>{refreshEffortChoices();if(!['model','defaults'].includes(wizardMounted))previewDefaultModelChange();else {$('models-default-summary').textContent='待保存：'+$('models-default-provider').value+' / '+$('models-default-model').value;syncWizardReflectionDefault();updateWizardModelFinish();}});
  for(const entry of modelRouteControls){
    const markReflection=()=>{if(entry.group==='reflection'&&['model','defaults'].includes(wizardMounted))wizardReflectionFollowsDefault=false;};
    $(getGroupProvider(entry.group)).addEventListener('change',()=>{markReflection();renderRouteModelSelect(entry,'');updateRouteDescription(entry.group);refreshModelRouteStatus()});
    $(getGroupModel(entry.group)).addEventListener('change',()=>{markReflection();updateRouteDescription(entry.group);refreshModelRouteStatus()});
  }
  const loadInteractionContextUsage=async(pageScope=null)=>{pageScope?.check();
    const node=$('models-interaction-context-status');
    try{
      const r=await request('/interaction-context-status',undefined, {pageScope}),s=r.stats||{};
      node.textContent=`本次插件启动以来：精简 ${s.compactTurns||0} 条 · 完整 ${s.fullTurns||0} 条 · 主动请求扩展 ${s.expandedTurns||0} 条 · 额外模型续推 ${s.extraModelCalls||0} 次 · 续推失败 ${s.continuationFailures||0} 次；当前运行模式：${r.mode==='full'?'原始完整':'精简按需'}。这里仅计数，不存聊天正文。`;
      const recent=$('models-interaction-context-recent');
      const rows=Array.isArray(s.recent)?s.recent.slice(0,12):[];
      recent.textContent=rows.length?'最近 12 个互动批次（无 UID/正文）：\n'+rows.map(x=>{
        const at=new Date(Number(x.at)||0).toLocaleString('zh-CN');
        const names={memory:'记忆',portrait:'画像',meme:'梗',todo:'待办',recommendation:'视频推荐',video:'视频',history:'对话历史'};
        const types=a=>(Array.isArray(a)?a:[]).map(k=>names[k]||'其他').join('、')||'无';
        const result={direct:'直接决定',continued:'检索/展开后决定',failed:'续推或检索失败'}[x.result]||'未知';
        return `${at} · ${x.kind==='dm'?'私信':'评论'} · ${x.mode==='full'?'完整':'精简'} · 请求：${types(x.requestedKinds)} · 有证据：${types(x.foundKinds)} · 无命中：${types(x.missingKinds)} · 实际按需读取 ${Number(x.lazyReads)||0} 项 · ${result}`;
      }).join('\n'):'最近尚无互动批次。没有记录不能据此断定鱼鱼主动选择不回复。';
    }catch(e){pageScope?.check();node.textContent='暂时无法读取上下文模式统计：'+String(e?.message||e).slice(0,80)}
  };
  $('models-interaction-context-refresh').addEventListener('click',()=>run(loadInteractionContextUsage));
  // One picture and one acceptance panel; only the selected route can touch it.
  let savedVisionRoute={provider:'',model:'',effort:'',source:'missing',mode:'independent_dsh'};
  const visionRouteHasUnsavedChanges=()=>!sameVisionRoute(resolveVisionRouteForm(),savedVisionRoute);
  const visionIsLocal=()=>$('models-vision-mode').value==='independent_local';
  const visionIsNative=()=>$('models-vision-mode').value==='independent_native';
  // The visible journey is intentionally separate from the six technical stages:
  // an MCP preflight or a successful CLI exit never counts as visual understanding.
  const updateVisionJourney=({ready=false,running=false,reviewable=false,approved=false,failed=false,previousApproval=false,local=false,native=false}={})=>{
    const root=$('vision-journey');
    if(!root)return;
    let next='请先选择识图方式并完成模型配置。';
    if(approved)next=previousApproval?'该模型此前已认可；本次复测还需单独检查。':'图片验收已通过，可以使用已认可的模型。';
    else if(reviewable)next='模型已返回回答。请对照左侧原图，判断是否识别正确。';
    else if(running)next='正在识别图片，请查看模型返回的真实回答。';
    else if(failed)next=native?'本次图片识别未成功；可重新测试，失败原因见当前验收状态。':'本次图片识别未成功；可重新测试，详细原因见下方「技术诊断」。';
    else if(ready)next='模型已准备好。点击「开始识图测试」，再检查模型实际回答。';
    else if(local)next='请先启动 Ollama 并下载所选本地模型。';
    $('vision-journey-next').textContent=next;
    root.dataset.state=approved?'approved':reviewable?'review':failed?'failed':running?'running':ready?'ready':'setup';
  };
  const setVisionStage=(key,state,text)=>{
    const stages=$('vision-probe-stages');
    const row=typeof stages?.querySelector==='function'?stages.querySelector('[data-stage="'+key+'"]'):null;
    if(!row)return;
    row.dataset.state=state;
    const detail=typeof row.querySelector==='function'?row.querySelector('span'):null;
    if(detail)detail.textContent=text;
  };
  const renderVisionDiagnostics=status=>{
    const local=visionIsLocal(),route=status?.route||{},diag=status?.diagnostics||{};
    const caps=$('vision-route-capabilities');
    if(local){
      caps.textContent='当前使用本地 Ollama，直接向本地模型提供图片。实际图片识别结果见下方统一人工验收。';
      setVisionStage('route','unknown','本地 Ollama 路由；DSH Headless 不适用');
      setVisionStage('mcpPreflight','unknown','本地 Ollama 不使用 Headless MCP');
      setVisionStage('mcpImage','unknown','本地模型直接接收原图；不经过 MCP');
      setVisionStage('attachmentBridge','unknown','不经过 DSH 图片附件桥接');
      setVisionStage('providerApi','unknown','本地 Ollama 请求状态见本地验收结果');
      setVisionStage('modelAnswer','unknown','等待本地模型验收');
      return;
    }
    const current=resolveVisionRouteForm();
    const shownRoute=route.provider&&route.model?route:current;
    const sourceLabels={vision:'视觉任务独立指定',default:'继承全局默认模型',host:'继承 DSH 当前模型',mixed:'Provider / 模型分别继承',incomplete:'路由字段不完整',missing:'未配置'};
    const sourceLabel=sourceLabels[shownRoute.source]||sourceLabels[current.source]||'当前表单路由';
    if(route.execution!=='host'&&preferHostCatalog()){
      caps.textContent='宿主视觉路线尚未确认；请保存模型配置并重新检测。';
      for(const key of ['route','mcpPreflight','mcpImage','attachmentBridge','providerApi','modelAnswer'])setVisionStage(key,'unknown','等待宿主路线确认');
      return;
    }
    if(route.execution==='host'){
      const capability=headlessProviders.find(p=>p.id===shownRoute.provider)?.modelDetails?.find(m=>m.id===shownRoute.model)?.source;
      const imageDeclaration=capability?.imageInputDeclared===true?'已声明':capability?.imageInputDeclared===false?'未声明':'尚未读取';
      caps.textContent='有效路由：'+(shownRoute.provider||'未配置')+' / '+(shownRoute.model||'未配置')+' · '+sourceLabel+' · 图片输入 '+imageDeclaration+'\n直接使用当前 DSH 宿主模型。实际图片能力以模型回答及人工验收为准。';
      setVisionStage('route',route.complete?'pending':'failed',route.complete?'宿主路由已配置；真实调用结果见下方':'模型路线未配置');
      setVisionStage('mcpPreflight','unknown','固定图直接传给宿主，不启动 CLI / MCP；真实视频采样仍需健康 Python');
      setVisionStage('mcpImage','unknown','不经过 MCP 图片工具');
      const bridge=diag.attachmentBridge||{};
      setVisionStage('attachmentBridge',bridge.status==='prepared'?'passed':bridge.status==='failed'?'failed':'unknown',bridge.note||'宿主多模态输入；内部传递结果须结合实际回答验收');
      setVisionStage('providerApi',diag.providerApi?.status==='completed'?'passed':diag.providerApi?.status==='failed'?'failed':'unknown',diag.providerApi?.status==='completed'?'宿主模型已真实返回':diag.providerApi?.status==='failed'?'宿主模型调用失败':'等待调用');
      setVisionStage('modelAnswer',status?.status==='approved'?'passed':diag.modelAnswer?.status==='returned'?'pending':diag.modelAnswer?.status==='missing'?'failed':'unknown',status?.status==='approved'?'人工已认可':diag.modelAnswer?.status==='returned'?'已返回，等待人工验收':'等待有效描述');
      return;
    }
    const input=shownRoute.input;
    const imageText=shownRoute.imageInputDeclared===true?'已声明 image':
      shownRoute.imageInputDeclared===false?'未声明 image':'未从当前 Headless 模型定义读取到声明';
    const effortList=Array.isArray(shownRoute.reasoningEfforts)?shownRoute.reasoningEfforts:null;
    const effortText=shownRoute.reasoningEffortsDeclared===true?
      (effortList?.length?effortList.join(' / '):'已声明（未枚举档位）'):'未读取到思考档位声明';
    const api=shownRoute.api||'未知 / 未同步';
    const base=shownRoute.baseURL||'未暴露（可能为 DSH 内置 Provider）';
    const actualEffort=current.effort||'模型默认';
    caps.textContent=[
      '有效路由：'+(shownRoute.provider||'未配置')+' / '+(shownRoute.model||'未配置')+' · '+sourceLabel,
      'Headless 协议：'+api+' · Base URL 主机：'+base+' · 配置同步：'+(shownRoute.headlessSynced===true?'已同步':'尚未确认同步'),
      (shownRoute.headlessSynced===true?'Headless 能力声明：':'源配置能力声明：')+'图片输入 '+imageText+' · 思考档位 '+effortText+' · 本次思考深度 '+actualEffort,
      '独立 Headless 文字连接：'+(shownRoute.headlessVerified===true?'已验证':'尚未验证')+'；文字验证不代表图片识别成功。',
    ].join('\n');
    const preflight=diag.mcpPreflight||{};
    setVisionStage('mcpPreflight',preflight.status==='ready'?'passed':preflight.status==='failed'?'failed':'unknown',
      preflight.status==='ready'?'固定图片 / 工具声明 / 本地依赖通过；不证明 DSH 已启动 MCP':
      preflight.status==='failed'?'本地前置预检失败 · '+(preflight.reason||'unknown'):'尚无独立本地预检回执');
    const composed=diag.headlessConfig||{};
    if(composed.status==='failed'){
      setVisionStage('mcpPreflight','failed','独立 MCP 预检可能成功，但当前 DSH Headless 实际 overlay 合成失败：'+(composed.reason||'unknown'));
    }else if(composed.status==='ready'){
      setVisionStage('mcpPreflight','passed','独立 MCP 预检及当前 DSH Headless 配置合成都通过；实际工具调用及图片回答仍待验证');
    }
    const mcp=diag.mcpImage||{},bridge=diag.attachmentBridge||{},apiStage=diag.providerApi||{},answer=diag.modelAnswer||{};
    const stateFor=value=>['verified','completed','returned'].includes(value)?'passed':
      ['failed','timeout','not_received','mismatch','missing','empty','not_started'].includes(value)?'failed':
      ['pending','not_verified'].includes(value)?'pending':'unknown';
    setVisionStage('route',stateFor(route.headlessVerified===true?'verified':shownRoute.complete?'not_verified':'missing'),
      (shownRoute.provider||'未配置')+' / '+(shownRoute.model||'未配置')+' · '+(route.headlessVerified===true?'Headless 文字连接已验证':'Headless 文字连接未验证'));
    const mcpText=mcp.status==='verified'?
      `MCP 已返回 ${mcp.imageBlocks||1} 个 ${mcp.mimeType||'PNG'} 图片块 · ${Number(mcp.byteLength||0).toLocaleString('zh-CN')} bytes`:
      ({not_received:'没有取得 MCP 图片工具回执',mismatch:'MCP 图片回执与固定原图不一致',not_run:'尚未执行图片工具'}[mcp.status]||'图片工具状态：'+(mcp.status||'未知'));
    setVisionStage('mcpImage',stateFor(mcp.status),mcpText);
    setVisionStage('attachmentBridge',bridge.status==='prepared'?'passed':bridge.status==='failed'?'failed':'unknown',bridge.note||'MCP 返回 ImageContent 不等于已取得 DSH 内部桥接回执；插件无法直接观察该阶段');
    const apiText=apiStage.status==='completed'?'DSH 子进程正常结束；不代表中转站提供了独立的 HTTP 诊断':
      apiStage.status==='failed'?'请求失败 · 安全分类 '+(apiStage.diagnosticCode||'未分类'):
      apiStage.status==='timeout'?'请求超时':apiStage.status==='not_started'?'未能启动 DSH 请求':'等待请求结果';
    const cli=diag.cliProcess||{};
    const cliText=cli.status==='exited'&&Number.isInteger(cli.exitCode)?
      ` · DSH exit=${cli.exitCode} · stdout ${cli.stdout==='present'?'有输出':'无输出'} · stderr ${cli.stderr==='present'?'有输出':'无输出'}`:'';
    setVisionStage('providerApi',stateFor(apiStage.status),apiText+cliText);
    const answerText=answer.status==='returned'?
      (status?.status==='approved'?'已返回并由你认可':status?.status==='rejected'?'已返回，但你认为结果不满意':'已返回 · 等待你检查是否真的看懂原图'):
      answer.status==='missing'?'模型没有返回最终描述':answer.status==='empty'?'模型最终描述为空':'等待最终回答';
    setVisionStage('modelAnswer',stateFor(answer.status==='returned'&&status?.status!=='approved'?'pending':answer.status),answerText);
  };
  // Model inspection/diagnostics must remain accessible even if autonomous
  // video observation is off: incoming DM/comment images have separate policy.
  // The switch belongs to the VIDEO usage card, not the entire model accordion.
  const visionSection=$('models-vision-settings');
  const updateVisionDisclosure=()=>{
    const on=$('models-vision-enabled').checked;
    visionSection.dataset.videoObservationEnabled=String(on);
    $('models-vision-collapse-hint').textContent=on?
      '视频观察已勾选 · 模型设置与图片验收':'视频观察关闭 · 仍可配置模型和图片识别';
  };
  const updateVisionRemoteCopy=()=>{
    const native=preferHostCatalog();
    $('vision-remote-host-copy').hidden=!native;
    $('vision-remote-legacy-copy').hidden=native;
    $('vision-remote-host-detail').textContent=hostModelAvailable===true?'直接使用宿主配置的 Provider／模型。可在模型目录中补充图片输入及思考深度声明；保存后执行实际图片验收。':'正在确认宿主模型服务；请检查 DSH 模型目录后选择支持图片的模型。';
  };
  const syncVisionModeUI=()=>{
    updateVisionDisclosure();
    const local=visionIsLocal(),native=visionIsNative(),wizard=wizardMounted==='vision';
    const remote=!local&&!native;
    const show=(id,yes)=>{const el=$(id);el.hidden=!yes;el.style.display=yes?'':'none';};
    const goLocal=mobileLocal();
    $('models-vision-mode').querySelector('[value="independent_native"]').textContent=goLocal?'内置本地视觉（手机不推荐）':'内置本地视觉（推荐）';
    $('models-vision-mode').querySelector('[value="independent_dsh"]').textContent=goLocal?'DSH 远程视觉模型（推荐）':wizard?'稍后在 AI 模型页配置远程视觉':'DSH 远程视觉模型';
    show('go-local-vision-advice',goLocal);
    if(goLocal)visionSection.querySelector('.vision-cost-warning').textContent='⚠️ 视频识别可能多次传入图片并产生费用。建议选择实际支持图片的低成本远程模型，价格以 Provider 为准。';
    $('wizard-remote-vision-note').textContent=goLocal?'推荐使用 DSH 宿主已配置的支持图片的远程模型。可稍后在 AI 模型页选择 Provider／模型、保存并进行图片验收；不会自动开启视频观察或发起模型调用。':'远程视觉模型可稍后在 AI 模型页中配置。继续下一步不会更改已保存的视觉方式。';
    show('llama-vision-trial',native);
    show('wizard-remote-vision-note',wizard&&remote);
    show('vision-unified-probe-panel',native||local||(!wizard&&remote));
    show('vision-remote-help',!wizard&&remote);
    updateVisionRemoteCopy();
    show('vision-model-activity',!wizard&&remote);
    show('vision-route-description',!wizard&&remote);
    show('models-vision',!wizard&&remote);
    const usage=visionSection.querySelector('.vision-usage-permissions');usage.hidden=wizard;usage.style.display=wizard?'none':'';
    const debug=$('models-vision-debug').closest('details');debug.hidden=wizard;debug.style.display=wizard?'none':'';
    const advanced=$('models-vision-python-path').closest('details');advanced.hidden=wizard;advanced.style.display=wizard?'none':'';
    show('video-aux-dependencies',!wizard);
    if(wizard)$('fs-wizard-skip').textContent='稍后设置';
    const fields=$('models-vision');
    fields.querySelectorAll('input,select,textarea').forEach(el=>{el.disabled=!remote});
    fields.style.opacity=remote?'1':'0.48';
    fields.setAttribute('aria-disabled',String(!remote));
    $('models-vision-test').disabled=!remote;
    $('models-vision-test').title=local?'正在使用 Ollama：DSH 连接测试仅在 DSH 模式可用':'';
    // Both Ollama and DSH backends invoke the Python preview/MCP worker.
    $('vision-python-auto-repair').hidden=native;
    $('vision-python-auto-repair-status').hidden=native;
    $('vision-technical-diagnostics').hidden=native;
    $('local-vision-controls').hidden=!local;
    $('local-vision-controls').style.display=local?'':'none';
    const activeBadge=$('models-local-vision-active');
    if(activeBadge){
      const configured=$('models-vision-enabled').checked;
      activeBadge.textContent=local?'正在核对后台已保存的本地模型…':configured?'当前路由 · DSH 视觉模型':'视频观察关闭';
      activeBadge.classList.toggle('pending',local||!configured);
      activeBadge.classList.toggle('dependency-ready-badge',!local&&configured);
    }
    $('vision-probe-source').textContent=native?'内置 · llama.cpp':local?'Ollama · 本地模型':'DSH · 配置的 Provider';
    const route=resolveVisionRouteForm();
    const sourceLabel=({default:'继承默认模型',vision:'视觉任务独立指定',host:'继承 DSH 当前模型',mixed:'Provider / 模型分别继承'})[route.source]||'路由未完整配置';
    $('vision-probe-route').textContent=native?`当前验收：内置 / ${$('llama-vision-model').selectedOptions?.[0]?.textContent||'未选择'}`:local?
      `当前验收：Ollama / ${$('local-vision-model').selectedOptions?.[0]?.textContent||'未选择'} · 无须配置 DSH Provider`:
      `当前有效路由：${route.provider||'未配置 Provider'} / ${route.model||'未配置模型'} · ${sourceLabel} · 思考深度 ${route.effort||'模型默认'}`;
    renderVisionDiagnostics(null);
    updateVisionJourney({local,ready:false});
    $('vision-probe-last-run').textContent='';
    $('vision-probe-result').textContent=(remote&&visionRouteHasUnsavedChanges())?'DSH 模型配置尚未保存，请保存后再验收。':'正在读取当前模型验收状态…';
    $('vision-probe-answer').textContent='尚无结果';
    $('vision-probe-error').textContent='';
    displayedDshVisionReview=null;
    $('vision-probe-approve').textContent='识别正确，认可';
    $('vision-probe-verify').textContent='开始识图测试';
    for(const id of ['vision-probe-verify','vision-probe-approve','vision-probe-reject']){const button=$(id);button.disabled=true;button.dataset.readinessDisabled='true';}
  };
  const loadLocalVisionThinking=async(pageScope=null)=>{pageScope?.check();
    const id=$('local-vision-model').value;
    const select=$('local-vision-thinking');
    const hint=$('local-vision-thinking-support');
    const modes=new Set(['default','off','on']);
    let reply;
    try{reply=await request('/local-vision/thinking?model='+encodeURIComponent(id),undefined, {pageScope});}
    catch(error){pageScope?.check();reply={known:false,error:String(error?.message||error)};}
    const values=Array.isArray(reply?.values)?reply.values:[];
    for(const option of [...select.options]){
      if(['low','medium','high'].includes(option.value))option.disabled=!values.includes(option.value);
      if(option.value==='on'&&reply?.known===true)option.disabled=values.length===1&&values[0]===false;
      // For named-level models, Ollama still accepts think:false and maps it to the lowest level.
      if(option.value==='off')option.disabled=false;
      if(option.value==='default')option.disabled=false;
    }
    const unavailable=select.selectedOptions[0]?.disabled?select.value:'';
    if(unavailable)select.value='default';
    hint.textContent=(unavailable?'已保存的“'+unavailable+'”在此模型不受支持，请选择兼容设置并保存。':'')+(reply?.known
      ? 'Ollama 已报告支持：'+(values.map(v=>String(v)).join('、')||'模型默认')+'；不支持的等级不能保存。'
      : 'Ollama 未提供可验证的思考等级；可使用模型默认/开/关。具体效果以实际回执为准。');
  };
  $('local-vision-model').addEventListener('change',()=>{syncVisionModeUI();run(loadLocalVisionThinking)});
  $('local-vision-thinking-save').addEventListener('click',()=>run(async()=>{
    const mode=$('local-vision-thinking').value;
    if(!['default','off','on','low','medium','high'].includes(mode)||$('local-vision-thinking').selectedOptions[0]?.disabled)
      throw Error('当前模型不支持所选思考深度');
    const saved=await request('/config',{visionLocalThinking:mode});
    message(localSaveNotice(saved,'本地 Ollama 识图思考方式已保存；下次视频感知使用。'));
  }));
  // One setting / two visible entry points. Explicit toggle changes commit only
  // that one permission, not unrelated unsaved form drafts on either page.
  // Keep the original stored booleans and fail closed on network errors.
  let visionToggleBusy=false;
  const pairedVisionToggles=[
    {key:'visionEnabled',ids:['models-vision-enabled','bili-video-vision-enabled']},
    {key:'incomingImageRecognitionEnabled',ids:['models-incoming-image-enabled','bili-disable-incoming-vision']},
  ];
  for(const item of pairedVisionToggles){
    for(const id of item.ids)$(id).addEventListener('change',()=>run(async()=>{
      if(visionToggleBusy)return;
      visionToggleBusy=true;
      const value=$(id).checked;
      if(item.key==='visionEnabled'&&value&&wizardMounted==='vision'&&(!visionIsLocal()&&(dshVisionStatus?.verified!==true||visionRouteHasUnsavedChanges()))){ $(id).checked=false;settingDraftTracker.committed($(id));summarizeSaveDrafts();visionToggleBusy=false;message('请先保存视觉模型并完成图片验收，再启用画面观察。',true);return;}
      for(const paired of item.ids)$(paired).disabled=true;
      try{
        const saved=await request('/config',{[item.key]:value});
        if(loadedModelConfig)loadedModelConfig[item.key]=value;
        for(const paired of item.ids){$(paired).checked=value;settingDraftTracker.committed($(paired));}
        summarizeSaveDrafts();
        if(item.key==='visionEnabled'){syncVisionModeUI();if(visionIsNative())await loadLlamaVision();else if(visionIsLocal())await loadLocalVisionStatus();else await loadDshVisionStatus();}
        if(item.key==='incomingImageRecognitionEnabled'){
          setChoice('bili-interaction-choice','custom');renderBiliPlan();
        }
        message(localSaveNotice(saved,value?'已开启并同步保存':'已关闭并同步保存'));
      }catch(e){
        const c=(await request('/config').catch(()=>({config:{}}))).config||{};
        for(const paired of item.ids)$(paired).checked=c[item.key]===true;
        if(item.key==='visionEnabled'){if(loadedModelConfig&&Object.hasOwn(c,item.key))loadedModelConfig[item.key]=c[item.key]===true;syncVisionModeUI();await loadLocalVisionStatus().catch(()=>{});refreshModelRouteStatus();}
        throw e;
      }finally{for(const paired of item.ids)$(paired).disabled=false;visionToggleBusy=false;if(item.key==='visionEnabled')void loadRuntimeControls();}
    }));
  }
  $('models-vision-enabled').addEventListener('change',()=>syncVisionModeUI());
  $('models-vision-mode').addEventListener('change',()=>run(async()=>{
    syncVisionModeUI();
    // Switching a form choice is not consent to start a local service.
    if(visionIsLocal())await loadLocalVisionStatus();
    else if(visionIsNative())await loadLlamaVision();
    else if(wizardMounted!=='vision')await loadDshVisionStatus();
    await checkVisionEnvironmentOnEntry();
  }));
  // The task centre projects the same server status, never a second job queue.
  const localModelTasks=new Map();
  const renderLocalModelTaskVisibility=()=>{const panel=$('local-model-tasks'),count=[...localModelTasks.values()].filter(Boolean).length,review=!$('local-task-vision-review').hidden;panel.hidden=mobileViewOnly||(!count&&!review);$('local-model-task-count').textContent=count?count+' 项进行中':'待图片验收';};
  const updateLocalModelTask=(key,label,busy,percent,cancelable=busy)=>{
    const panel=$('local-model-tasks');if(!panel)return;localModelTasks.set(key,Boolean(busy));
    $('local-task-'+key+'-status').textContent=label;const bar=$('local-task-'+key+'-progress');bar.hidden=!busy;
    if(percent==null)bar.removeAttribute('value');else bar.value=Math.max(0,Math.min(100,Number(percent)||0));
    renderLocalModelTaskVisibility();
    $('local-task-'+key+'-cancel').disabled=mobileViewOnly||!cancelable;
  };
  $('local-model-task-refresh').addEventListener('click',()=>run(async()=>{await Promise.all([renderEmbeddingStatus(),loadLlamaVision()]);pollEmbeddingStatus()}));
  $('local-task-embedding-cancel').addEventListener('click',()=>run(async()=>{await request('/embedding/cancel',{});await renderEmbeddingStatus()}));
  $('local-task-vision-cancel').addEventListener('click',()=>run(async()=>{await request('/llama-vision/cancel',{});await loadLlamaVision()}));
  $('local-task-vision-review').addEventListener('click',()=>run(async()=>{
    const id=$('local-task-vision-review').dataset.model;
    if(wizardIsActive()){if(!await wizardDraftSafe())return;if(!(onboarding?.welcomeCompleted??onboarding?.completed)){message('请先完成基础设置，再前往视觉验收。',true);return;}rememberWizard('vision');renderSetupGuide(onboarding);await wizardModelQueue;}
    else{if(active!=='models')await switchTab('models');if(active!=='models')return;}
    $('models-vision-mode').value='independent_native';if(id)$('llama-vision-model').value=id;
    if(wizardIsActive()&&wizardMounted!=='vision')return;syncVisionModeUI();await loadLlamaVision();focusLocalVisionReview();
  }));
  // The same panel is moved by the first-start wizard; no duplicate install state.
  let llamaVisionPoll=null,llamaVisionState=null
  let localRuntimeModeSaving=false;
  const renderLocalRuntimeMode=state=>{
    const requested=state?.requestedRuntimeMode,activeMode=state?.runtime?.mode;
    for(const prefix of ['embedding','llama-vision']){
      const label=$(prefix+'-runtime-mode'),button=$(prefix+'-runtime-mode-toggle');
      if(!label||!button)continue;
      const valid=['auto','cpu'].includes(requested)&&['auto','cpu'].includes(activeMode);
      label.textContent=valid?`已配置：${requested==='cpu'?'仅 CPU':'自动适配'} · 当前：${activeMode==='cpu'?'仅 CPU':'自动适配'}${requested!==activeMode?' · 待完整重启 DSH':''}`:'共享运行模式暂不可读';
      button.textContent=requested==='cpu'?'恢复自动适配':'切换为仅 CPU';
      button.dataset.mode=valid?(requested==='cpu'?'auto':'cpu'):'';
      button.disabled=mobileViewOnly||!valid||localRuntimeModeSaving;button.dataset.readinessDisabled=String(button.disabled);
    }
  };
  for(const prefix of ['embedding','llama-vision'])$(prefix+'-runtime-mode-toggle').addEventListener('click',()=>run(async()=>{
    const mode=$(prefix+'-runtime-mode-toggle').dataset.mode;
    if(mobileViewOnly||localRuntimeModeSaving||!['auto','cpu'].includes(mode))return;
    localRuntimeModeSaving=true;
    for(const key of ['embedding','llama-vision'])$(key+'-runtime-mode-toggle').disabled=true;
    try{await request('/runtime-local-model-mode',{mode});}
    finally{localRuntimeModeSaving=false;await Promise.allSettled([renderEmbeddingStatus(),loadLlamaVision()]);}
  }));
  let nativeImporting=false;
  const renderLlamaVision=state=>{
    llamaVisionState=state;renderLocalRuntimeMode(state);
    const model=state.models?.find(row=>row.id===$('llama-vision-model').value),p=state.progress||{};
    $('llama-vision-size').textContent=model?`权重与投影约 ${(model.bytes/1e9).toFixed(2)} GB（另需运行时，已有文件复用）`:'资源清单不可用';
    const phase=({idle:'尚未执行图片识别',preparing:'准备资源','checking-runtime-dependencies':'检查 Go 本地运行库','installing-runtime-dependencies':'补装 Go OpenMP 运行库',downloading:'下载中', 'extracting-runtime':'解压运行时','verifying-assets':'校验资源','assets-verified':'资源校验通过，尚未识图','importing-model':'正在导入并校验本地文件','asset-imported':'所选文件已导入，另一文件可继续导入或下载','assets-present':'所选文件已导入，请检查运行时并完成图片验收','starting-runtime':'启动独立视觉进程',checking:'正在识图','awaiting-review':'已取得实际回答，请人工核对',cancelled:'已取消',error:'模型准备未完成'})[p.phase]||'尚未确认状态';
    if(wizardMounted==='vision'&&visionIsNative()&&state.visionBusy){$('fs-wizard-skip').textContent='后台准备，继续配置';}
    const rt=state.runtime||{},launch=rt.lastLaunch?.model===model?.id?rt.lastLaunch:null;
    const gpu=rt.mode==='cpu'?'当前仅 CPU 模式':rt.gpuBackend?(rt.gpuInstalled?`${rt.gpuBackend==='metal'?'Metal':'Vulkan'} GPU 运行时已准备（默认优先）`:rt.gpuPreparation==='unavailable'?'GPU 准备未完成，可重新识图':'GPU 运行时待准备，已有模型请重新识图'):'当前平台未提供独立 GPU 路线';
    const acceleration=launch?(launch.mode==='gpu'?`最近启动确认卸载 ${launch.layers}/${launch.total} 层至 GPU`:launch.mode==='cpu'?(launch.fallback?'最近 GPU 启动失败后回退 CPU':'最近使用 CPU 路线'):`最近使用 ${launch.backend==='vulkan'?'Vulkan':launch.backend==='metal'?'Metal':'非 CPU'} 运行时；GPU 加速${launch.layers===0?'未发生模型层卸载':'未确认'}`):'';
    $('llama-vision-status').textContent=!state.supported?'当前平台暂不支持自动安装':`${state.runtime?.installed?'共享运行时已安装':'共享运行时未就绪'} · ${gpu}${acceleration?' · '+acceleration:''} · ${model?.filesPresent?'模型文件存在（自检时重新校验）':'模型文件未齐全'} · ${p.model&&p.model!==model?.id?'其他型号：'+p.model+' · ':''}${phase}${p.asset?' · '+p.asset:''}${p.lastError?' · '+p.lastError:''}${state.busy&&!state.visionBusy?' · 共享运行时正在维护':''}`;
    const retained=Number(model?.retainedBytes)||0;
    if(state.supported&&!state.visionBusy&&!model?.filesPresent&&retained>0)$('llama-vision-status').textContent+=` · 本机已保留 ${(retained/1048576).toFixed(1)} / ${(model.bytes/1048576).toFixed(1)} MiB（待完整校验，可继续下载）`;
    if(state.supported&&!model?.filesPresent&&Number(model?.legacyRetainedBytes)>0)$('llama-vision-status').textContent+=` · 已保留旧版本残片 ${(model.legacyRetainedBytes/1048576).toFixed(1)} MiB（与新版不混合）`;
    const total=Number(p.modelTotalBytes||p.totalBytes)||0,done=Number(p.modelTotalBytes?p.modelDownloadedBytes:p.downloadedBytes)||0;
    const percent=total?Math.min(100,Math.floor(done/total*100)):null;
    updateLocalModelTask('vision',phase+(total>0?` · ${(done/1048576).toFixed(1)} / ${(total/1048576).toFixed(1)} MiB`:'')+(p.asset?' · '+p.asset:'')+(p.lastError?' · '+p.lastError:''),state.visionBusy,percent);
    const progress=$('llama-vision-progress');progress.hidden=!state.visionBusy;if(percent!==null)progress.value=percent;else progress.removeAttribute('value');
    const nativeSelected=state.visionMode==='independent_native';
    const pending=nativeSelected&&!state.visionBusy&&state.runtime?.installed&&state.models?.find(m=>m.filesPresent&&m.result?.status!=='approved'&&!(m.id===state.active&&state.visionEnabled)&&(m.id===p.model||!p.model));
    $('local-task-vision-row').hidden=!state.visionBusy&&!nativeSelected;
    const jump=$('local-task-vision-review');jump.hidden=!pending;jump.dataset.model=pending?.id||'';renderLocalModelTaskVisibility();
    const disabled=mobileViewOnly||!state.supported||state.busy||!model;
    const active=Boolean(model&&state.active===model.id&&state.visionEnabled===true);
    const upstream=model?.trustedUpstream;
    if(upstream)$('llama-vision-status').textContent+=` · 上游 ${upstream.revision.slice(0,12)} · ${upstream.approved?'已认可版本':upstream.filesPresent?'待图片验收（未自动启用）':'候选文件未齐全'}`;
    $('llama-vision-upstream').hidden=!model?.upstreamFallbackAvailable;
    $('llama-vision-discard-upstream').hidden=!upstream||upstream.approved;
    $('llama-vision-discard-upstream').disabled=disabled||state.verifyBusy;
    $('llama-vision-upstream').disabled=disabled;
    $('llama-vision-upstream').textContent=upstream?(upstream.approved?'修复已锁定上游版本':'继续下载已锁定上游版本'):'尝试可信上游版本';
    $('llama-vision-active').textContent=active?(model.productionReady!==false&&model.filesPresent&&state.runtime?.installed?'当前后台已启用':'已配置 · 资源不可用'):'尚未启用所选模型';
    $('llama-vision-active').classList.toggle('pending',!active||!model?.filesPresent||model?.productionReady===false||!state.runtime?.installed);
    $('llama-vision-install').hidden=Boolean(upstream?.approved||model?.filesPresent&&state.runtime?.installed);
    $('llama-vision-install').textContent=!model?.filesPresent&&retained>0?'继续下载并校验':'下载模型';
    $('llama-vision-download-link').href=model?.id==='qwen3.5-4b'?'https://www.modelscope.cn/models/unsloth/Qwen3.5-4B-GGUF/files':'https://www.modelscope.cn/models/unsloth/Qwen3.5-2B-GGUF/files';
    $('llama-vision-import').disabled=disabled||state.verifyBusy||nativeImporting||Boolean(upstream);
    for(const key of ['weights','mmproj'])$('llama-vision-import-'+key).disabled=mobileViewOnly||state.busy||nativeImporting;
    $('llama-vision-cancel').hidden=!state.visionBusy;
    for(const [id,off] of [['llama-vision-install',disabled],['llama-vision-verify',disabled||!model?.filesPresent||!state.runtime?.installed],['llama-vision-delete',disabled||state.verifyBusy||!(model?.hasResources||model?.filesPresent)||(state.active===model?.id&&(state.visionEnabled||state.incomingImageRecognitionEnabled))],['llama-vision-cancel',mobileViewOnly||!state.visionBusy]]){$(id).disabled=off;$(id).dataset.readinessDisabled=String(off)}
    $('llama-vision-enable').hidden=active||model?.result?.status!=='approved';$('llama-vision-enable').disabled=disabled||!model?.filesPresent||!state.runtime?.installed||model?.result?.status!=='approved';
    $('llama-vision-disable').hidden=!active;$('llama-vision-disable').disabled=mobileViewOnly||!active;
    if(visionIsNative()){
      const ready=Boolean(model?.filesPresent&&state.runtime?.installed),running=state.visionBusy&&p.model===model?.id&&['starting-runtime','checking','verifying-assets','preparing','checking-runtime-dependencies','installing-runtime-dependencies','downloading','extracting-runtime','importing-model'].includes(p.phase);
      const reviewable=Boolean(model?.result?.answer&&model.result.finishReason==='stop'&&model.result.status!=='approved'&&!state.verifyBusy);
      const approved=active&&ready&&model?.productionReady!==false&&!reviewable&&p.phase!=='error'&&!running;
      $('vision-probe-source').textContent='内置 · llama.cpp';$('vision-probe-route').textContent='当前验收：内置 / '+(model?.name||'未选择');
      $('vision-probe-result').textContent=running?'正在准备／识图，请等待真实回答…':reviewable?'已取得实际回答，请核对原图':approved?'当前后台已启用；可重新识图':p.model===model?.id&&p.phase==='error'?(p.lastError||phase):phase;
      $('vision-probe-answer').textContent=model?.result?.answer||'尚无测试回答。';$('vision-probe-error').textContent=p.model===model?.id?p.lastError||'':'';
      $('vision-probe-verify').disabled=disabled||state.verifyBusy||!ready;
      $('vision-probe-verify').textContent=approved?'重新识图测试':'开始识图测试';
      $('vision-probe-approve').disabled=mobileViewOnly||!reviewable;$('vision-probe-reject').disabled=mobileViewOnly||!reviewable;
      for(const id of ['vision-probe-verify','vision-probe-approve','vision-probe-reject'])$(id).dataset.readinessDisabled=String($(id).disabled);
      updateVisionJourney({ready,running,reviewable,approved,native:true,failed:p.model===model?.id&&p.phase==='error'});
    }
  };
  const stopLlamaVisionPoll=()=>{clearTimeout(llamaVisionPoll);llamaVisionPoll=null};
  const loadLlamaVision=async(pageScope=null)=>{pageScope?.check();
    stopLlamaVisionPoll();
    try{const state=await request('/llama-vision/status',undefined, {pageScope});renderLlamaVision(state);refreshModelRouteStatus();if(state.busy||state.verifyBusy||nativeImporting)llamaVisionPoll=setTimeout(()=>void loadLlamaVision(),1700);return state;}
    catch{pageScope?.check();$('local-task-vision-review').hidden=true;updateLocalModelTask('vision','状态暂不可读',false,null);llamaVisionState=null;refreshModelRouteStatus();$('llama-vision-status').textContent='暂时无法读取模型状态，请刷新重试。';if(visionIsNative()){$('vision-probe-answer').textContent='尚未取得状态。';for(const id of ['vision-probe-verify','vision-probe-approve','vision-probe-reject']){$(id).disabled=true;$(id).dataset.readinessDisabled='true'}}for(const id of ['llama-vision-upstream','llama-vision-discard-upstream','llama-vision-install','llama-vision-verify','llama-vision-delete','llama-vision-enable','llama-vision-disable','llama-vision-cancel','llama-vision-import']){$(id).disabled=true;$(id).dataset.readinessDisabled='true'}return null;}
  };
  $('llama-vision-model').addEventListener('change',()=>{if(llamaVisionState)renderLlamaVision(llamaVisionState)});
  $('llama-vision-refresh').addEventListener('click',()=>run(loadLlamaVision));
  $('llama-vision-install').addEventListener('click',()=>run(async()=>{
    const id=$('llama-vision-model').value,model=llamaVisionState?.models?.find(row=>row.id===id);if(!model)return;
    if(!await confirmAction({title:model.retainedBytes>0?'继续下载内置视觉模型？':'下载内置视觉模型？',description:`${model.name} 的权重和投影约 ${(model.bytes/1e9).toFixed(2)} GB。${model.retainedBytes>0?'优先续接已保留的文件，下载源不支持续传时保留残片。':''}复用已安装的 llama.cpp，准备适用的 GPU 运行时；仅下载校验，不开启后台观看。`,confirmLabel:model.retainedBytes>0?'确认继续下载':'确认下载'}))return;
    await request('/llama-vision/install',{model:id});await loadLlamaVision();
  }));
  $('llama-vision-discard-upstream').addEventListener('click',()=>run(async()=>{
    const id=$('llama-vision-model').value;
    if(!await confirmAction({title:'放弃未认可的上游候选？',description:'仅删除该候选的文件及记录，保留原固定模型及残片。',confirmLabel:'确认放弃'}))return;
    if($('llama-vision-model').value!==id)return;
    await request('/llama-vision/delete',{model:id,confirm:'DELETE_NATIVE_VISION_UPSTREAM'});await loadLlamaVision();
  }));
  $('llama-vision-upstream').addEventListener('click',()=>run(async()=>{
    const id=$('llama-vision-model').value;
    const {candidate}=await request('/llama-vision/install',{model:id,discoverUpstream:true});
    if(!candidate||candidate.id!==id)throw Error('没有取得可信上游候选');
    if($('llama-vision-model').value!==id)return;
    if(!await confirmAction({title:'下载可信上游兼容版本？',description:`${candidate.repo} · ${candidate.revision}（${candidate.metadataSource==='bundled-official-snapshot'?'随插件发布的官方元数据快照 '+candidate.metadataCapturedAt:candidate.metadataSource==='official-api'?'官方实时查询':'已核验的锁定版本'}），权重与投影约 ${((candidate.weights.bytes+candidate.mmproj.bytes)/1e9).toFixed(2)} GB。两份文件将按同一官方版本及 SHA-256 校验，保留原固定文件；需要实际识图及人工认可后才能启用。新版可能与现有 Runtime 不兼容。`,confirmLabel:'确认下载此版本'}))return;
    if($('llama-vision-model').value!==id)throw Error('型号已变化，请重新选择');
    await request('/llama-vision/install',{model:id,upstreamRevision:candidate.revision});await loadLlamaVision();
  }));
  $('llama-vision-import').addEventListener('click',()=>run(async()=>{
    if(nativeImporting||mobileViewOnly)return;
    const id=$('llama-vision-model').value,model=llamaVisionState?.models?.find(row=>row.id===id);
    if(!model)throw Error('尚未读取所选型号的资源清单');
    const files=['weights','mmproj'].map(key=>({key,file:$('llama-vision-import-'+key).files?.[0]})).filter(x=>x.file);
    if(!files.length)throw Error('请至少选择权重或投影文件');
    for(const {key,file} of files)if(!(model.assets?.[key]?.acceptedBytes||[model.assets?.[key]?.bytes]).includes(file.size))throw Error(`${model.assets?.[key]?.file||key} 文件大小不匹配，请检查所选型号`);
    if(!await confirmAction({title:'校验并导入内置视觉文件？',description:`${model.name}：${files.map(x=>x.file.name).join('、')}。文件仅传给本机 DSH，校验后保存到管理目录，原文件保留；不会自动启用。`,confirmLabel:'确认导入'}))return;
    if($('llama-vision-model').value!==id||nativeImporting)throw Error('型号或任务状态已变化，请重新选择');
    nativeImporting=true;$('llama-vision-model').disabled=true;$('llama-vision-import').disabled=true;void loadLlamaVision();
    try{
      for(const {key,file} of files){await uploadLocalModel('/llama-vision/import-model?model='+encodeURIComponent(id)+'&asset='+key,file);$('llama-vision-import-'+key).value='';}
      message('所选文件已校验并保存到管理目录。请准备缺少的资源及运行时，再完成图片验收。');
    }finally{nativeImporting=false;$('llama-vision-model').disabled=mobileViewOnly;await loadLlamaVision()}
  }));
  $('llama-vision-verify').addEventListener('click',()=>focusLocalVisionReview());
  $('llama-vision-delete').addEventListener('click',()=>run(async()=>{
    const id=$('llama-vision-model').value;
    if(!await confirmAction({title:'删除内置视觉模型？',description:'仅删除所选未启用型号的 GGUF、投影及下载残片；共享运行时、语义模型、记忆和其他型号保留。',confirmLabel:'确认删除'}))return;
    await request('/llama-vision/delete',{model:id,confirm:'DELETE_NATIVE_VISION_MODEL'});await loadLlamaVision();
  }));
  const reviewNativeVision=async accepted=>{
    const id=$('llama-vision-model').value,model=llamaVisionState?.models?.find(x=>x.id===id);
    if(!model?.result?.answer||model.result.finishReason!=='stop')throw Error('请先完成图片识别测试');
    if(!accepted){await request('/llama-vision/reject',{model:id,testedAt:model.result.testedAt});await loadLlamaVision();return;}
    const result=await request('/llama-vision/select',{model:id,testedAt:model.result.testedAt,accepted:true});
    if(result.localVerified!==true||result.active!==id||result.visionEnabled!==true)throw Error('未取得模型启用回执');
    $('models-vision-mode').value='independent_native';$('models-vision-enabled').checked=true;
    $('bili-video-vision-enabled').checked=true;
    savedVisionRoute={...savedVisionRoute,mode:'independent_native'};if(loadedModelConfig)Object.assign(loadedModelConfig,{visionMode:'independent_native',visionEnabled:true,visionLocalModel:id});
    settingDraftTracker.committed($('models-vision-mode'));settingDraftTracker.committed($('models-vision-enabled'));summarizeSaveDrafts();
    syncVisionModeUI();await loadLlamaVision();message('内置视觉已启用。');
    if(wizardMounted==='vision')$('fs-wizard-feedback').textContent='内置视觉已启用，可以继续下一步。';
  };
  $('llama-vision-enable').addEventListener('click',()=>run(async()=>{const id=$('llama-vision-model').value,testedAt=llamaVisionState?.models?.find(m=>m.id===id)?.result?.testedAt;if(!await confirmAction({title:'启用此前已认可的模型？',description:'开启视频观察，不改变社交图片权限。',confirmLabel:'确认启用'}))return;if(!visionIsNative()||$('llama-vision-model').value!==id||llamaVisionState?.models?.find(m=>m.id===id)?.result?.testedAt!==testedAt)throw Error('验收记录或选择已变化');await reviewNativeVision(true)}));
  $('llama-vision-cancel').addEventListener('click',()=>run(async()=>{await request('/llama-vision/cancel',{});await loadLlamaVision()}));
  let localVisionPoll=null,displayedLocalReview=null;
  const disableSelectedVision=async(mode,id)=>{
    const {config:c}=await request('/config');
    if(c?.visionMode!==mode||c?.visionLocalModel!==id||c?.visionEnabled!==true)throw Error('后台视觉配置已变化，请重新检查状态');
    await request('/config',{visionEnabled:false});
    const actual=(await request('/config')).config;
    if(actual?.visionEnabled!==false)throw Error('关闭操作未取得回读');
    if(loadedModelConfig)loadedModelConfig.visionEnabled=false;
    for(const key of ['models-vision-enabled','bili-video-vision-enabled']){$(key).checked=false;settingDraftTracker.committed($(key));}
    summarizeSaveDrafts();syncVisionModeUI();await Promise.all([loadLocalVisionStatus().catch(()=>{}),loadLlamaVision()]);message('已关闭视频观察；私信与评论图片识别仍由独立开关控制。');
  };
  $('llama-vision-disable').addEventListener('click',()=>run(()=>disableSelectedVision('independent_native',$('llama-vision-model').value)));
  $('local-vision-disable').addEventListener('click',()=>run(()=>disableSelectedVision('independent_local',$('local-vision-model').value)));
  // This is a pure view of the server's saved route and the user's transient
  // dropdown selection. A selection is never a save operation.
  const describeLocalVisionChoice=(state,choice)=>{
    const models=Array.isArray(state?.models)?state.models:[];
    const picked=models.find(model=>model.id===choice);
    const activeId=String(state?.active||'');
    const activeModel=models.find(model=>model.id===activeId);
    const activeName=activeModel?.name||activeId;
    const enabled=state?.visionEnabled===true;
    const running=state?.running===true;
    const same=Boolean(activeId)&&activeId===choice;
    const activated=same&&enabled;
    const effectiveReady=Boolean(activeId)&&enabled&&running&&activeModel?.installed===true&&activeModel?.verified===true;
    const ready=activated&&effectiveReady;
    const effective=activeId
      ? !enabled?`后台已保存：${activeName}；视频观察开关关闭，当前不会观看画面。`
        : effectiveReady?`当前后台已启用：${activeName}；Ollama 在线且图片已验收。`
        : `后台已选择：${activeName}；视频观察已开启，但${!running?(state?.serviceStatus==='unconfirmed'?'Ollama 本次探测未确认':'Ollama 本地 API 无法连接'):activeModel?.installed!==true?'模型未安装':'模型尚未通过验收'}，暂不可用。`
      : enabled?'后台当前为 DSH 识图路线（不是这里的本地待选模型）。':'后台尚未启用本地视觉模型；视频观察目前关闭。';
    const selected= !running?`仅在下拉框选中：${picked?.name||choice}；模型安装及验收状态暂未确认，不会自动保存或启用。`:!picked?.installed?`仅在下拉框选中：${picked?.name||choice}；${picked?.downloadable===false?'此历史型号不再提供下载，请选 Qwen3.5 2B 或 4B':'尚未下载'}，不会自动保存或启用。`
      : !picked?.verified?`已安装 ${picked.name||choice}，但尚未人工认可图片结果；不能启用。`
      : ready?`当前正在使用 ${picked.name||choice}；下拉框与后台一致。`
      : activated?`后台已选 ${picked.name||choice}，但暂不可用；请检查 Ollama 与验收状态。`
      : `待切换到 ${picked.name||choice}：已完成图片验收，请点击「启用」才会保存并切换。`;
    return {picked,effective,selected,activated,ready,
      canActivate:running&&picked?.installed===true&&picked?.verified===true&&!activated,
      canInstall:running&&picked?.installed!==true&&picked?.downloadable!==false,
      canReview:running&&picked?.installed===true,
      enableLabel:activated?(ready?'当前后台已启用':'后台已保存 · 当前不可用'):'启用'};
  };
  const loadLocalVisionStatus=async(pageScope=null)=>{pageScope?.check();
    const state=await request('/local-vision/status',undefined, {pageScope}).catch(error=>{pageScope?.check();
      localVisionOverview=null;refreshModelRouteStatus();
      $('vision-backend-advice').textContent='无法检测 Ollama 状态，请刷新；保留已有视觉选择。';
      $('local-vision-effective').textContent='后台读取失败，不能确认当前生效型号；请刷新状态。';
      $('local-vision-selection-note').textContent='无法验证是否已安装或已启用；请确认 Ollama 与管理连接。';
      $('local-vision-status').textContent='本地视觉状态读取失败；请检查连接后刷新。';
      $('local-vision-status').removeAttribute('data-port-conflict');
      $('local-vision-review-inline').hidden=true;
      displayedLocalReview=null;$('local-vision-disable').disabled=true;
      $('local-vision-status-tail').textContent='';
      const badge=$('models-local-vision-active');
      if(badge&&visionIsLocal()){
        badge.textContent='后台状态读取失败 · 无法确认已启用';
        badge.classList.remove('dependency-ready-badge');
        badge.classList.add('pending');
      }
      for(const id of ['local-vision-select','local-vision-install','local-vision-review-open']){
        $(id).disabled=true;$(id).dataset.readinessDisabled='true';
      }
      throw error;
    });
    localVisionOverview=state;refreshModelRouteStatus();
    $('vision-backend-advice').textContent=mobileLocal()?'手机本机优先推荐 DSH 远程视觉；本地模型状态可在相应卡片查看。':state.running===true&&!state.portConflict?'检测到可访问的 Ollama，建议复用已有服务；也可自行选择其他视觉路线。':state.installationDetected===true?'检测到 Ollama 安装或服务；请先检查服务状态，也可以准备内置视觉资源。':'未在常用位置检测到 Ollama，或服务未运行。可选择内置本地视觉，或稍后配置 DSH 远程视觉；不代表已确认系统没有 Ollama。';
    const choice=$('local-vision-model')?.value||'qwen3.5-2b';
    const model=(state.models||[]).find(m=>m.id===choice),progress=state.progress||{};
    $('local-vision-installed-size').textContent=model?.installedSizeBytes?`当前型号磁盘大小：约 ${(model.installedSizeBytes/1e9).toFixed(2)} GB（Ollama 模型清单）`:'磁盘大小以 Ollama 模型清单为准；当前型号大小尚不可确认。';
    for(const item of $('local-vision-model').options){const row=state.models?.find(m=>m.id===item.value);if(!row)continue;item.dataset.baseLabel ||= item.textContent;item.textContent=item.dataset.baseLabel+(state.running===true?(row.installed?' · 已安装'+(row.verified?' / 已认可':' / 待验收'):' · 未安装'):' · 状态待检测');}
    const active=state.active===choice;
    const view=describeLocalVisionChoice(state,choice);
    $('local-vision-effective').textContent=view.effective;
    $('local-vision-selection-note').textContent=view.selected;
    const activeBadge=$('models-local-vision-active');
    if(activeBadge&&visionIsLocal()){
      activeBadge.textContent=view.ready?'当前后台已启用 · '+(model?.name||choice):
        state.active&&state.visionEnabled===true?'后台已选 · '+(state.models?.find(m=>m.id===state.active)?.name||state.active)+(state.serviceStatus==='unconfirmed'?' · 状态待确认':' · 当前不可用'):
        state.active?'已保存但视频观察关闭':'本地待选项尚未启用';
      activeBadge.classList.toggle('pending',!view.ready);
      activeBadge.classList.toggle('dependency-ready-badge',view.ready);
    }
    const belongs=progress.model===choice;
    const downloading=['pulling','checking','deleting'].includes(progress.phase);
    const v=model?.verification;
    if(visionIsLocal()){
      displayedLocalReview=v?.status==='awaiting_review'&&v.reviewId?{model:choice,reviewId:v.reviewId}:null;
      const pendingReview=v?.status==='awaiting_review'&&typeof v.reviewId==='string';
      $('vision-probe-source').textContent='Ollama · 本地模型';
      $('vision-probe-route').textContent=`当前验收：Ollama / ${model?.name||choice}`;
      $('vision-probe-result').textContent=model?.verified?
        (v?.status==='awaiting_review'?'已有人工认可（模型摘要未变），当前复测结果待确认':'已人工验收 · 相同模型版本，重启无需再验'):
        !v?'尚未识别此本地模型':
        v.status==='running'?'正在识别大肥鱼原图…':
        v.status==='awaiting_review'?'识别完成 · 等待人工验收':
        v.status==='approved'?'你已认可本次识图结果':
        v.status==='rejected'?'你对本次结果不满意':'本次识图失败';
      $('vision-probe-answer').textContent=v?.answer||'(无最终回答)';
      $('vision-probe-error').textContent=v?.error||(!v?.answer&&v?.hadThinking?'模型没有返回可供验收的最终回答。':'');
      $('vision-probe-verify').disabled=!state.running||!model?.installed||downloading;
      $('vision-probe-verify').textContent=model?.verified?'重新识图测试':'开始识图测试';
      $('vision-probe-approve').disabled=!state.running||!model?.installed||downloading||!pendingReview;
      $('vision-probe-reject').disabled=!state.running||!model?.installed||downloading||!pendingReview;
      updateVisionJourney({
        local:true,
        ready:state.running===true&&model?.installed===true&&!downloading,
        running:v?.status==='running',
        reviewable:pendingReview,
        approved:model?.verified===true,
        previousApproval:model?.verified===true&&v?.status==='awaiting_review',
        failed:v?.status==='failed'||v?.status==='rejected',
      });
    }
    const size=progress.total?` · ${(Number(progress.completed||0)/1048576).toFixed(1)} / ${(Number(progress.total)/1048576).toFixed(1)} MiB`:'';
    const downloadStatus=progress.phase==='pulling'?(progress.total?`当前文件 ${progress.percent||0}%${size}（非模型总进度）`:'正在获取模型文件'):
      progress.phase==='checking'?'正在验证图片理解能力':progress.phase==='deleting'?'正在删除模型':'';
    const needsReview=state.running===true&&model?.installed===true&&model?.verified!==true;
    const currentReview=needsReview?(model?.approvalStatus==='digest-unavailable'?'尚未人工验收（模型摘要未确认）':'尚未人工验收'):'';
    const statusStart=!state.running?('Ollama 模型清单暂不可用，安装和验收状态待服务恢复后确认；'+(state.error||'请自行启动后检查服务')):
      `${model?.name||choice} · ${model?.installed?'模型已下载':'尚未下载'} · ${needsReview?'':model?.verified?'人工验收已保存（模型摘要一致）':'尚未下载模型'}`;
    $('local-vision-status').textContent=state.portConflict?'⚠ 检测到多个进程监听 11434。请等待推理结束，退出重复服务，仅保留一个 Ollama 后刷新；当前模型状态仅来自 127.0.0.1。':statusStart;
    $('local-vision-status').setAttribute('data-port-conflict',String(state.portConflict===true));
    $('local-vision-review-inline').hidden=!needsReview;
    $('local-vision-review-label').textContent=currentReview;
    $('local-vision-status-tail').textContent=`${active?(state.visionEnabled===true?' · 后台已启用此型号':' · 已保存此型号，但视频观察关闭'):''}${downloading&&belongs?' · '+downloadStatus:''}${progress.error&&belongs?' · '+progress.error:''}`;
    $('local-vision-progress').hidden=!downloading;
    $('local-vision-progress').value=downloading?Number(progress.percent)||0:0;
    $('local-vision-ensure').disabled=downloading;
    $('local-vision-install').hidden=Boolean(model?.installed)||model?.downloadable===false;
    $('local-vision-install').disabled=mobileViewOnly||downloading||!view.canInstall;
    $('local-vision-review-open').disabled=mobileViewOnly||downloading||!view.canReview;
    $('local-vision-select').disabled=mobileViewOnly||downloading||!view.canActivate;
    $('local-vision-select').textContent='启用';$('local-vision-select').hidden=!view.canActivate;
    $('local-vision-disable').hidden=!view.activated;$('local-vision-disable').disabled=mobileViewOnly||!view.activated;
    for(const id of ['local-vision-install','local-vision-review-open','local-vision-select'])
      $(id).dataset.readinessDisabled=String($(id).disabled);
    $('local-vision-delete').disabled=!state.running||!model?.installed||downloading;
    $('local-vision-cancel').hidden=!downloading;
    $('local-vision-cancel').disabled=!downloading||progress.phase==='deleting';
    return state;
  };
  const watchLocalVision=()=>{
    clearInterval(localVisionPoll);
    localVisionPoll=setInterval(async()=>{
      try{const state=await loadLocalVisionStatus();
        if(!['pulling','checking','deleting'].includes(state.progress?.phase)){
          clearInterval(localVisionPoll);localVisionPoll=null;
        }
      }catch{clearInterval(localVisionPoll);localVisionPoll=null;}
    },1700);
  };
  const checkOllama=async()=>{
    const result=await request('/local-vision/ensure',{});
    if(result.ok)message(result.message||'Ollama 服务已可访问');
    await loadLocalVisionStatus();
    return result;
  };
  const focusLocalVisionReview=()=>{
    $('models-vision-settings').open=true;const panel=$('vision-unified-probe-panel');
    revealTarget(panel);
    panel?.scrollIntoView({behavior:'smooth',block:'center'});
    panel?.classList.remove('vision-approval-flash');
    void panel?.offsetWidth;
    panel?.classList.add('vision-approval-flash');
    setTimeout(()=>panel?.classList.remove('vision-approval-flash'),3000);
  };
  $('local-vision-review-open').addEventListener('click',focusLocalVisionReview);
  $('local-vision-ensure').addEventListener('click',()=>run(checkOllama));
  $('local-vision-model').addEventListener('change',()=>run(loadLocalVisionStatus));
  // Both refresh and the explicit service check are read-only; neither starts Ollama.
  $('local-vision-install').addEventListener('click',()=>run(async()=>{
    const id=$('local-vision-model').value;
    const ready=await request('/local-vision/status');
    if(ready.models?.find(m=>m.id===id)?.installed){message('模型已经下载，无需重复安装；可直接验收或启用。');await loadLocalVisionStatus();return;}
    if(id==='minicpm-v4.7-1b')throw Error('MiniCPM 1B 仅兼容旧安装，不再提供下载，请选择 Qwen3.5 2B 或 4B');
    if(!await confirmAction({title:'下载本地视觉模型？',description:'由本机 Ollama 下载缺失的模型并首次识别大肥鱼图片。结果仍须人工认可；已安装模型无需下载和重验。',confirmLabel:'确认下载'}))return;
    await request('/local-vision/install',{model:id});message('已开始下载缺失模型；完成后查看图片回答并人工认可。');watchLocalVision();await loadLocalVisionStatus();
  }));
  $('local-vision-cancel').addEventListener('click',()=>run(async()=>{await request('/local-vision/cancel',{});await loadLocalVisionStatus()}));
  const activateLocalVision=async id=>{
    const selected=await request('/local-vision/select',{model:id});
    if(selected.active!==id||selected.visionEnabled!==true)throw Error('模型启用未通过配置回读，不能显示成功');
    $('models-vision-mode').value='independent_local';$('models-vision-enabled').checked=true;$('bili-video-vision-enabled').checked=true;
    savedVisionRoute={...savedVisionRoute,mode:'independent_local'};if(loadedModelConfig)Object.assign(loadedModelConfig,{visionMode:'independent_local',visionEnabled:true});syncVisionModeUI();
    settingDraftTracker.committed($('models-vision-mode'));settingDraftTracker.committed($('models-vision-enabled'));summarizeSaveDrafts();
    await loadLocalVisionStatus();message('已启用所选 Ollama 视觉模型。');
    if(wizardMounted==='vision')$('fs-wizard-feedback').textContent='画面理解已启用，可点击继续下一步。';
  };
  const reviewLocalVision=async(accepted,record=displayedLocalReview)=>{
    const id=$('local-vision-model').value;
    if(!record?.reviewId||record.model!==id||!visionIsLocal())throw Error('识图记录或所选方式已变化，请重新检查');
    const state=await request('/local-vision/status');
    const latest=state.models?.find(m=>m.id===id)?.verification;
    if(latest?.status!=='awaiting_review'||latest.reviewId!==record.reviewId)throw Error('识图记录已失效，请重新识别');
    await request('/local-vision/review',{model:id,reviewId:record.reviewId,accepted});
    if(accepted&&visionIsLocal()&&$('local-vision-model').value===id)await activateLocalVision(id);
    else{await loadLocalVisionStatus();message(accepted?'已认可；当前选择已变化，未自动切换。':'已记录本次识图不满意，可重新识别。');}
  };
  $('local-vision-select').addEventListener('click',()=>run(async()=>{
    const id=$('local-vision-model').value;
    if(!await confirmAction({title:'启用此前已认可的模型？',description:'保存当前 Ollama 模型并开启视频观察，不改变社交图片权限。',confirmLabel:'确认切换并开启视频观察'}))return;
    if(visionIsLocal()&&$('local-vision-model').value===id)await activateLocalVision(id);
  }));
  $('local-vision-delete').addEventListener('click',()=>run(async()=>{
    const id=$('local-vision-model').value;
    if(!await confirmAction({title:'删除 Ollama 全局模型？',description:'此操作会从 Ollama 中删除该模型，可能影响同一电脑上的其他程序。如果它是鱼鱼当前使用的视觉模型，会同步关闭视频预览识图。',confirmLabel:'确认删除全局模型',danger:true}))return;
    await request('/local-vision/delete',{model:id,confirm:'DELETE_LOCAL_VISION_MODEL'});await loadModels();
    message('已请求删除选中模型。');
  }));
  // One-click repair is optional and runs in the DSH host, not in PowerShell.
  // Polling is read-only; never claim visual understanding from Python readiness.
  let visionRepairPollTimer=null;
  const renderVisionRepair=(repair,runtime)=>{
    const el=$('vision-python-auto-repair-status'),button=$('vision-python-auto-repair');
    if(!el||!button)return;
    const stage={discover:'寻找健康 Python',prepare_temp:'准备视觉专用临时目录',create:'创建独立视觉环境',install:'安装 MCP 依赖',verify:'检查读写与模块',save:'保存已验证路径'};
    const reason={no_healthy_base_python:'没有找到具备普通权限的 Python 3.10–3.13；需要检查本机执行限制',
      vision_venv_creation_failed:'独立环境创建失败',vision_dependencies_install_failed:'依赖安装失败，请检查网络和安装环境',
      vision_environment_unhealthy:'新建视觉环境未通过检查',vision_path_save_failed:'环境已创建，但设置保存失败',
      trusted_host_runtime_required:'检测到模型缓存已外迁，不能在尚未经过宿主鉴权的目录继续重建或切换 Python；需要 DSH 宿主提供隔离的可信运行时安装与启动能力。未修改现有环境。',
      runtime_permission_error:'视觉 Python 对专用临时目录、插件目录或当前模型缓存目录的写入测试未通过',vision_temp_unavailable:'无法安全使用插件专属临时目录（tmp/vision），请检查 Duty Home 权限',missing_mcp_dependencies:'MCP 模块未就绪',repair_retry_cooldown:'本轮修复未通过，已暂停重复重建以避免生成更多无效环境；稍后重试或重启 DSH 后再检查',
      unsupported_or_missing_installation:'当前系统或插件环境不支持自动修复',healthy_installed:'独立视觉环境准备完成',already_healthy:'已有健康视觉环境，无需重装'};
    button.disabled=mobileViewOnly||repair?.installing===true;
    if(repair?.state==='ready'||runtime?.status==='healthy'){button.classList.remove('vision-repair-attention');$('vision-runtime-alert').hidden=true}
    el.textContent=repair?.installing?'正在'+(stage[repair.stage]||'修复')+'…':
      repair?.state==='ready'?'视觉 Python 已通过读写与 MCP 依赖检查；仍须人工图片验收':
      repair?.state==='failed'?'自动修复失败：'+(reason[repair.reason]||'请检查本机 Python 安全策略'):
      runtime?.status==='healthy'?'视觉运行时已就绪，无需额外安装':'出现运行时错误时可点击一键修复，无需命令行';
    if(repair?.installing&&visionRepairPollTimer===null){
      visionRepairPollTimer=setInterval(()=>{loadDshVisionStatus().catch(()=>{});},2500);
    }else if(!repair?.installing&&visionRepairPollTimer!==null){clearInterval(visionRepairPollTimer);visionRepairPollTimer=null}
  };
  const visualHealthAlert=$('vision-runtime-alert')
  const checkVisionEnvironmentOnEntry=async(pageScope=null)=>{pageScope?.check();
    const repair=$('vision-python-auto-repair')
    visualHealthAlert.hidden=true;repair.classList.remove('vision-repair-attention')
    visualHealthAlert.hidden=false
    $('vision-runtime-alert-text').textContent='正在进行只读的视觉运行环境检查…'
    $('vision-runtime-alert-open').hidden=true
    try{
      const result=await request('/dsh-vision/runtime-health',undefined, {pageScope})
      if(result.status==='healthy'||result.status==='unsupported'){
        visualHealthAlert.hidden=true;return
      }
      const location={media_cache:'外迁模型缓存无法由当前 Python 写入',temp:'视觉专用临时目录不可写',duty_home:'插件工作目录不可写'};
      $('vision-runtime-alert-text').textContent='视频 Python 运行环境异常（'+(location[result.stage]||result.reason||'未找到健康 Python')+'），可能阻断本地 Ollama 或 DSH 视频观察。可使用内置一键修复。'
      $('vision-runtime-alert-open').hidden=false
      repair.classList.add('vision-repair-attention')
    }catch{pageScope?.check();
      $('vision-runtime-alert-text').textContent='视觉运行环境检查暂不可用，请打开视觉识别模型查看诊断。'
      $('vision-runtime-alert-open').hidden=false
    }
  }
  $('vision-runtime-alert-open').addEventListener('click',()=>{
    const section=$('models-vision-settings'),repair=$('vision-python-auto-repair')
    section.open=true
    revealTarget(repair)
    repair.scrollIntoView({behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?'auto':'smooth',block:'center'})
    repair.classList.add('vision-repair-attention')
    repair.focus({preventScroll:true})
  })
  $('vision-python-auto-repair').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'自动准备视频 Python 运行环境？',
      description:'插件会在自己的数据目录使用专用视觉临时文件夹，寻找可用 Python，必要时创建隔离环境并联网安装 MCP 依赖。无需 Conda，不修改系统 TEMP、主 .venv、B站登录、Life 数据或授权；最终检查通过才保存。',confirmLabel:'开始修复'}))return;
    const result=await request('/dsh-vision/repair',{});
    message(result.started?'已启动视觉环境修复；无需运行 PowerShell。':result.reason==='repair_retry_cooldown'?'上次修复未通过，已暂停重复创建环境；请查看诊断提示。':'视觉环境修复正在进行。');
    await loadDshVisionStatus();
  }));
  let dshVisionStatusRequestSeq=0,dshVisionReviewBusy=false;
  const renderDshVisionStatus=status=>{
    dshVisionStatus=status;refreshModelRouteStatus();
    if(!visionIsLocal()&&!visionIsNative()){
      $('vision-probe-source').textContent='DSH · 配置的 Provider';
      const current=resolveVisionRouteForm(),actual=status.route||{};
      const provider=actual.provider||current.provider||'未配置 Provider';
      const model=actual.model||current.model||'未配置模型';
      const sourceLabels={vision:'视觉任务独立指定',default:'继承全局默认模型',host:'继承 DSH 当前模型',mixed:'Provider / 模型分别继承'};
      const sourceLabel=sourceLabels[actual.source]||sourceLabels[current.source]||'当前有效路由';
      $('vision-probe-route').textContent=visionRouteHasUnsavedChanges()?
        `当前表单路由：${current.provider||'未配置'} / ${current.model||'未配置'}；尚未保存。下方诊断仍对应上一次保存的 ${provider} / ${model}。`:
        `当前验收：DSH / ${provider} / ${model} · ${sourceLabel} · ${actual.reasoningEffort||'模型默认思考深度'}（已保存有效路由）`;
      const labels={idle:'尚未执行 DSH 图片识别',running:actual.execution==='host'?'正在请求 DSH 宿主视觉模型…':'正在启动旧版后台视觉会话…',awaiting_review:'识图完成 · 等待人工验收',approved:'你已认可本次识图结果',rejected:'本轮结果不满意',failed:'DSH 图片识别未成功',route_changed:'模型配置已变更，结果失效'};
      $('vision-probe-result').textContent=visionRouteHasUnsavedChanges()?'DSH 模型配置尚未保存，请保存后再验收。':(labels[status.status]||status.status||'未验证');
      $('vision-probe-answer').textContent=status.answer||'(无最终回答)';
      $('vision-probe-error').textContent=(status.error||'')+(status.diagnosticCode?' · 诊断码：'+status.diagnosticCode:'');
      const runtime=status.pythonRuntime||{};
      $('vision-probe-python-runtime').textContent=(actual.execution==='host'?'视频采样 Python（不影响固定图直连测试）：':'DSH 视觉 Python：')+(runtime.status==='healthy'?'健康':runtime.status==='unhealthy'?'不可用':'待检查')+(runtime.source==='fallback'?' · 使用已验证的备用运行时':'')+(runtime.status==='unhealthy'?' · '+(runtime.reason||'unknown'):'');
      renderVisionDiagnostics(status);
      const last=status.lastRun;
      $('vision-probe-last-run').textContent=last?
        `最近持久化诊断：${last.at||'未知时间'} · ${last.status||'unknown'} · ${last.diagnosticCode||'无错误码'}${actual.execution!=='host'&&last.headlessConfig&&last.headlessConfig!=='not_run'?' · Headless 配置 '+last.headlessConfig+(last.headlessConfigReason&&last.headlessConfigReason!=='not_run'?' / '+last.headlessConfigReason:'')+(last.headlessConfigFailureLayer&&last.headlessConfigFailureLayer!=='unknown'?' / 失败层级 '+last.headlessConfigFailureLayer:'')+(last.headlessConfigFailureKind&&last.headlessConfigFailureKind!=='unknown'?' / 原因 '+last.headlessConfigFailureKind:'')+(last.headlessConfigHostRejectCode&&last.headlessConfigHostRejectCode!=='unknown'?' / 宿主拒绝码 '+last.headlessConfigHostRejectCode:''):''}${actual.execution!=='host'&&last.cliProcess==='exited'?' · CLI exit='+last.cliExitCode+' · stderr '+(last.cliStderr||'unknown')+' / '+(last.cliStderrKind||'unknown')+(last.cliNodeExceptionType&&last.cliNodeExceptionType!=='unknown'?' / '+last.cliNodeExceptionType:''):''}（不是跨重启识图认可）`:
        '暂无持久化的 DSH 图片验收诊断';
      const routeReady=actual.execution==='host'?actual.complete===true:!preferHostCatalog()&&actual.headlessVerified===true;
      $('vision-probe-verify').disabled=status.status==='running'||visionRouteHasUnsavedChanges()||!routeReady;
      $('vision-probe-verify').title=routeReady?'验证当前已保存的 DSH 图片路由':(preferHostCatalog()?'请先保存完整的 DSH 宿主视觉模型路线':'先在旧后台模型目录完成真实文字连接验证');
      const reviewable=status.status==='awaiting_review'&&Boolean(status.reviewId)&&!visionRouteHasUnsavedChanges();
      const approved=status.status==='approved'&&status.verified===true&&!visionRouteHasUnsavedChanges();
      displayedDshVisionReview=reviewable?status.reviewId:null;
      $('vision-probe-approve').textContent=approved?'✓ 已认可本次识图':'识别正确，认可';
      $('vision-probe-verify').textContent=approved?'重新识图测试':'开始识图测试';
      $('vision-probe-approve').disabled=mobileViewOnly||!reviewable||dshVisionReviewBusy;
      $('vision-probe-reject').disabled=mobileViewOnly||!reviewable||dshVisionReviewBusy;
      $('vision-probe-verify').disabled=mobileViewOnly||$('vision-probe-verify').disabled||dshVisionReviewBusy;
      for(const id of ['vision-probe-verify','vision-probe-approve','vision-probe-reject'])$(id).dataset.readinessDisabled=String($(id).disabled);
      updateVisionJourney({
        ready:routeReady&&!visionRouteHasUnsavedChanges(),
        running:status.status==='running',
        reviewable,
        approved,
        failed:status.status==='failed'||status.status==='rejected',
      });
    }
    // A local Ollama model still needs the same Python frame worker.
    renderVisionRepair(status.visionRepair||{},status.pythonRuntime||{});
    renderHeadlessBoard();
    return status;
  };
  const loadDshVisionStatus=async(pageScope=null)=>{pageScope?.check();
    const seq=++dshVisionStatusRequestSeq;
    const status=await request('/dsh-vision/status',undefined, {pageScope}).catch(error=>{pageScope?.check();if(seq===dshVisionStatusRequestSeq){dshVisionStatus=null;refreshModelRouteStatus()}throw error});
    if(seq!==dshVisionStatusRequestSeq)return null;
    return renderDshVisionStatus(status);
  };
  const reviewDshVision=async (accepted,reviewId=displayedDshVisionReview)=>{
    if(dshVisionReviewBusy)return;
    const current=dshVisionStatus;
    if(visionIsLocal()||visionIsNative()||visionRouteHasUnsavedChanges()||current?.status!=='awaiting_review'||!reviewId||reviewId!==displayedDshVisionReview||reviewId!==current.reviewId)throw Error('DSH 图片验证结果已失效，请刷新状态');
    dshVisionReviewBusy=true;
    renderDshVisionStatus(current);
    let settled=false;
    try{
      const receipt=await request('/dsh-vision/review',{reviewId,accepted});
      // Invalidate status reads that began before the write. The response is
      // the authoritative projection, not an optimistic UI-only approval.
      ++dshVisionStatusRequestSeq;
      const expected=accepted?'approved':'rejected';
      const status=receipt.reviewStatus||await request('/dsh-vision/status');
      if(status?.reviewId!==reviewId||status.status!==expected||status.verified!==accepted){
        if(status)renderDshVisionStatus(status);
        throw Error('未取得当前识图结果的验收回执，请刷新状态，勿重复识图');
      }
      renderDshVisionStatus(status);settled=true;
    }catch(error){
      // A failed transport is not proof that the write failed. Read back once;
      // the server permits only the exact same already-committed decision.
      try{const status=await loadDshVisionStatus();settled=status?.reviewId===reviewId&&status.status===(accepted?'approved':'rejected')&&status.verified===accepted}catch{}
      if(!settled)throw error;
    }finally{
      dshVisionReviewBusy=false;
      if(dshVisionStatus)renderDshVisionStatus(dshVisionStatus);
    }
    if(visionIsLocal()||visionIsNative()||visionRouteHasUnsavedChanges())throw Error('识图配置已变化，请查看当前模型的验收状态');
    if(accepted){
      const enabled=$('models-vision-enabled').checked;
      message(enabled?'已认可当前 DSH 图片识别结果。下一步请到「开发者工具」执行全流程视频感知测试；图片验收不等于视频链路通过。':
        '已认可当前 DSH 图片识别结果，但视频感知尚未启用。请开启视频视觉开关并保存，然后运行全流程 Debug。');
      $('vision-journey-next').textContent=enabled?
        '人工识图已认可；还需运行「开发者工具 → 全流程视频感知」确认生产执行路由和实际视频帧回执。':
        '人工识图已认可；视频感知开关仍为关闭，开启并保存后再运行全流程视频 Debug。';
    }else message('已记录本次识图不满意；不会将其视为通过验收。');
    // Health chips and the model card share the same committed backend review.
    closeHealthBubble();void loadSystemHealth({background:false}).catch(()=>{});
  };
  $('vision-probe-verify').addEventListener('click',()=>run(async()=>{
    if(visionIsNative()){
      const id=$('llama-vision-model').value;
      if(!await confirmAction({title:'开始图片识别测试？',description:'必要时补下载独立 GPU 运行时（复用已有权重），默认尝试 GPU，可能占用显存、内存和 CPU；结束后停止，不自动改变后台配置。',confirmLabel:'开始测试'}))return;
      $('vision-probe-result').textContent='正在准备视觉进程，请等待实际回答…';$('vision-probe-answer').textContent='等待模型返回…';updateVisionJourney({ready:true,running:true});
      try{await request('/llama-vision/verify',{model:id})}catch(error){await loadLlamaVision();$('vision-probe-result').textContent='无法开始图片识别：'+String(error?.message||error);throw error}await loadLlamaVision();
    }else if(visionIsLocal()){
      const id=$('local-vision-model').value;
      const pending=request('/local-vision/verify',{model:id});
      watchLocalVision();
      await pending;
      message('本地模型已返回识图结果，请查看完整回答后决定是否认可。');
      await loadLocalVisionStatus();
    }else{
      if(visionRouteHasUnsavedChanges())throw Error('请先保存识图方式、DSH 视觉 Provider／模型／思考深度，再执行图片验收');
      if(!await confirmAction({title:'测试已保存的 DSH 视觉模型？',description:dshVisionStatus?.route?.execution==='host'?'将直接调用已保存的 DSH 宿主视觉模型识别固定原图，可能产生模型费用；图片声明不等于实际识图能力。':'将通过当前旧版后台路线识别原图，可能产生模型费用；普通 Session 能识图不代表该路线正常。',confirmLabel:'执行 DSH 识图'}))return;
      $('vision-probe-result').textContent='正在识图，请查看返回结果…';
      updateVisionJourney({ready:true,running:true});
      $('vision-probe-verify').disabled=true;
      try{await request('/dsh-vision/verify',{});message('DSH 模型已返回识图结果，请人工验收。');}
      finally{await loadDshVisionStatus();}
    }
  }));
  $('vision-probe-approve').addEventListener('click',()=>run(async()=>{
    const route=$('models-vision-mode').value,record=displayedLocalReview,remoteReviewId=displayedDshVisionReview,nativeId=$('llama-vision-model').value,nativeTest=llamaVisionState?.models?.find(x=>x.id===nativeId)?.result?.testedAt;
    if(!await confirmAction({title:'认可当前模型的图片理解？',description:visionIsNative()||visionIsLocal()?'请确认实际回答正确；认可后会启用当前本地视觉模型。':'请确认回答确实来自对大肥鱼原图的视觉理解；只认可当前选中方式的本轮结果。',confirmLabel:visionIsNative()||visionIsLocal()?'认可并启用':'认可结果'}))return;
    if($('models-vision-mode').value!==route)throw Error('识图方式已变化，请重新验收');
    if(visionIsNative()){if($('llama-vision-model').value!==nativeId||llamaVisionState?.models?.find(x=>x.id===nativeId)?.result?.testedAt!==nativeTest)throw Error('识图记录已变化，请重新验收');await reviewNativeVision(true)}else if(visionIsLocal())await reviewLocalVision(true,record);else await reviewDshVision(true,remoteReviewId);
  }));
  $('vision-probe-reject').addEventListener('click',()=>run(async()=>{
    if(visionIsNative())await reviewNativeVision(false);else if(visionIsLocal())await reviewLocalVision(false);else await reviewDshVision(false);
  }));
  const setDependencyStyle=(element,ok)=>{
    element.classList.toggle('dependency-check-success',ok===true);
    element.classList.toggle('dependency-check-failed',ok===false);
  };
  let whisperPollTimer=null,whisperPolling=false;
  const stopWhisperPoll=()=>{if(whisperPollTimer!==null){clearTimeout(whisperPollTimer);whisperPollTimer=null;}};
  const startWhisperPoll=()=>{
    stopWhisperPoll();
    whisperPollTimer=setTimeout(async()=>{
      whisperPollTimer=null;
      if(document.hidden){startWhisperPoll();return;}
      if(whisperPolling){startWhisperPoll();return;}
      whisperPolling=true;
      try{
        const {whisper}=await request('/video-dependencies/whisper/status',undefined,{background:true});
        renderWhisper(whisper||{});
      }catch(e){$('models-whisper-progress-label').textContent='状态读取失败，自动重试：'+String(e?.message||e).slice(0,120);startWhisperPoll();}
      finally{whisperPolling=false;}
    },1500);
  };
  const renderWhisper=whisper=>{
    const enabled=whisper.enabled===true,ready=whisper.environmentReady===true;
    const cached=whisper.modelCached===true,modelReady=ready&&cached,verified=modelReady&&whisper.loadTest?.ok===true;
    $('models-whisper-badge').textContent=verified?'模型已就绪':modelReady?'待加载自测':!ready?'依赖缺失':'模型待确认';
    $('models-whisper-badge').classList.toggle('pending',!verified);
    $('models-whisper-badge').classList.toggle('dependency-ready-badge',verified);
    $('models-whisper-status').textContent=`${enabled?'已授权按需转写':'开关关闭'} · ${ready?'转写环境已安装':'运行环境缺失'} · ${cached?'所选 Whisper 模型文件就绪':'未找到有效的所选模型文件'} · ${whisper.installing?'正在安装中':'未在安装'}${whisper.modelPathError?' · 自定义模型目录校验失败':''} · 实际加载：${verified?'通过':whisper.loadTest?.ok===false?'失败':'尚未验证'}`;
    setDependencyStyle($('models-whisper-status'),verified);
    const last=whisper.lastRun;
    $('models-whisper-last').textContent=!last?'最近实际转写：暂无可信回执（安装成功不算实际转写)':
      `最近实际转写：${new Date(last.at).toLocaleString('zh-CN',{hour12:false})} · ${last.model} · ${last.outcome==='success'?'成功，'+last.segments+'段':last.outcome==='started'?'已发起，尚未获完成回执':'失败（'+(last.reason||'未分类')+'）'}`;
    const log=$('models-whisper-log');
    const nearBottom=log.scrollTop+log.clientHeight>=log.scrollHeight-30;
    log.textContent=String(whisper.installLogTail||'').slice(-6000)||'暂无安装日志';
    if(nearBottom)log.scrollTop=log.scrollHeight;
    const progress=whisper.installProgress||{};
    const phaseLabels={idle:'尚无进行中的模型安装',environment:'正在准备 Python 环境…',packages:'正在安装 Python 转写依赖…',
      'download-start':'正在连接模型仓库…',download:'正在下载模型权重',verify:'正在校验并加载模型…',
      ready:'权重下载完成，等待本机推理核验',finished:'所选模型安装与验证已完成',failed:'安装未完成，请查看安装日志'};
    const current=Number(progress.currentBytes),total=Number(progress.totalBytes);
    const measurable=progress.phase==='download'&&Number.isFinite(current)&&Number.isFinite(total)&&total>1024&&current>=0&&current<=total;
    $('models-whisper-progress-label').textContent=(phaseLabels[progress.phase]||'模型安装状态未知')+
      (measurable?` · 当前文件 ${Math.floor(current*100/total)}%（${(current/1048576).toFixed(1)} / ${(total/1048576).toFixed(1)} MiB）`:'')+
      (progress.source?' · '+progress.source:'')+(progress.runner?' · '+progress.runner:'')+
      (whisper.installing&&!measurable?' · 暂无可计算的总下载量':'')+
      (whisper.installing&&progress.lastOutputAt?' · 最近进展 '+new Date(progress.lastOutputAt).toLocaleTimeString('zh-CN',{hour12:false}):'')+
      (progress.reason?' · '+progress.reason:'');
    const bar=$('models-whisper-progress-bar');bar.style.display=(measurable||whisper.installing===true)?'block':'none';
    if(measurable)bar.value=Math.floor(current*100/total);else bar.removeAttribute('value');
    $('models-whisper-install').dataset.readinessDisabled=String(whisper.installing===true||verified);
    $('models-whisper-install').disabled=mobileViewOnly||whisper.installing===true||verified;
    $('models-whisper-install').textContent=verified?'已验证所选 Whisper 模型':cached?(ready?'验证本机模型':'安装转写依赖（复用已有模型）'):(ready?'下载所选模型':'安装转写环境及模型');
    const installed=$('models-whisper-installed');installed.replaceChildren();
    for(const item of whisper.installedModels?.models||[]){
      const row=node('div','','toolbar');row.style.margin='8px 0';
      const size=Number.isFinite(Number(item.bytes))?(Number(item.bytes)/1048576).toFixed(1)+' MiB':'未知';
      const label=node('span',`${item.model} · ${item.ready?'已安装':'未完整下载'} · 估计占用 ${size}${item.selected?' · 当前选择':''}`);
      const del=node('button','删除 '+item.model);del.type='button';
      del.disabled=mobileViewOnly||item.selected||whisper.installing===true||whisper.installedModels?.externalModelPath===true;
      del.title=item.selected?'请先切换并保存其他模型':whisper.installedModels?.externalModelPath?'使用外部模型目录时不允许删除缓存':'';
      del.addEventListener('click',()=>run(async()=>{
        if(!await confirmAction({title:'删除插件缓存中的 '+item.model+'？',
          description:`仅删除插件内 ${item.model} 的已下载模型文件（估计 ${size}）。不可撤销；当前运行中的模型不可删除。不会删除外部模型目录或 Python 环境。`,
          confirmLabel:'确认删除 '+item.model}))return;
        await request('/video-dependencies/whisper/delete',{model:item.model,confirm:'DELETE_WHISPER_'+item.model});
        message(item.model+' 模型缓存已删除');await loadVideoAux();
      }));
      row.append(label,del);installed.appendChild(row);
    }
    if(whisper.installing===true)startWhisperPoll();else stopWhisperPoll();
  };
  window.addEventListener('beforeunload',stopWhisperPoll);
  let ffmpegPollTimer=null,ffmpegPolling=false,ffmpegObservedTask='',ffmpegNotifiedTask='';
  const stopFFmpegPoll=()=>{if(ffmpegPollTimer!==null){clearTimeout(ffmpegPollTimer);ffmpegPollTimer=null;}};
  const startFFmpegPoll=()=>{
    if(ffmpegPollTimer!==null||ffmpegPolling)return;
    ffmpegPollTimer=setTimeout(async()=>{
      ffmpegPollTimer=null;
      if(document.hidden){startFFmpegPoll();return;}
      ffmpegPolling=true;
      let again=true;
      try{
        const {ffmpeg={},ffmpegInstall={}}=await request('/video-dependencies/status?ffmpegOnly=1',undefined,{background:true});
        renderFFmpeg(ffmpeg,ffmpegInstall);again=ffmpegInstall.phase==='installing';
      }catch{$('models-ffmpeg-install-progress').textContent='暂时无法读取安装状态，仍会重新检查；不代表安装失败。';}
      finally{ffmpegPolling=false;if(again)startFFmpegPoll();}
    },1500);
  };
  const renderFFmpeg=(ffmpeg={},ffmpegInstall={})=>{
    const installing=ffmpegInstall.phase==='installing';
    const ffmpegReady=!installing&&ffmpeg.available===true&&ffmpeg.decodeTest?.ok===true;
    const ffmpegText=installing?'FFmpeg 安装中，请保持 DSH 引擎运行。':ffmpegReady?'实际 FFmpeg 合成视频帧解码自测通过':ffmpeg.available?'FFmpeg 已检测到，但实际合成视频帧解码自测未通过：'+(ffmpeg.decodeTest?.reason||'未知原因'):
      '未检测到可运行的 FFmpeg；'+(ffmpegInstall.result||'如刚安装完毕，请重新检测或重启 DSH。');
    $('models-ffmpeg-go-note').hidden=document.documentElement?.dataset?.goLocalManagement!=='1'&&document.documentElement?.dataset?.dshaLocalManagement!=='1';
    $('models-ffmpeg-status').textContent=ffmpegText;
    setDependencyStyle($('models-ffmpeg-status'),ffmpegReady);
    $('models-ffmpeg-badge').textContent=installing?'安装中':ffmpegReady?'已就绪 · 解码成功':ffmpeg.available?'可运行 · 待修复解码':'未就绪';
    $('models-ffmpeg-badge').classList.toggle('pending',!ffmpegReady);
    $('models-ffmpeg-badge').classList.toggle('dependency-ready-badge',ffmpegReady);
    $('models-ffmpeg-install').dataset.readinessDisabled=String(ffmpeg.available||installing);
    $('models-ffmpeg-install').disabled=mobileViewOnly||ffmpeg.available||installing;
    $('models-ffmpeg-test').disabled=mobileViewOnly||installing;
    $('models-ffmpeg-test').dataset.readinessDisabled=String(installing);
    $('models-ffmpeg-install').textContent=installing?'正在安装 FFmpeg…':ffmpeg.available?'已安装 FFmpeg':'安装 FFmpeg';
    $('models-ffmpeg-test-result').textContent=installing?'安装未完成，等待真实解码自测':ffmpegReady?'实际 FFmpeg 合成视频帧解码自测通过':
      ffmpeg.available?'解码自测未通过：'+(ffmpeg.decodeTest?.reason||'未知原因'):'FFmpeg 未就绪，未通过解码自测';
    setDependencyStyle($('models-ffmpeg-test-result'),ffmpegReady);
    const progress=$('models-ffmpeg-install-progress'),bar=$('models-ffmpeg-install-bar');
    const pct=ffmpegInstall.percent,kind=ffmpegInstall.progressKind;
    const measured=installing&&['download','packages'].includes(kind)&&Number.isFinite(pct)&&pct>=0&&pct<=100;
    const elapsed=Date.parse(ffmpegInstall.startedAt||'');
    progress.textContent=installing?[(ffmpegInstall.result||'系统安装器正在运行'),Number.isFinite(elapsed)?'已用 '+Math.max(0,Math.floor((Date.now()-elapsed)/1000))+' 秒':'',measured?(kind==='download'?'apt 下载进度 ':'apt 软件包安装进度 ')+pct.toFixed(1)+'%':'暂无可量化进度'].filter(Boolean).join(' · '):
      ffmpegInstall.phase==='finished'?(ffmpegReady?'安装完成 · 解码自测通过':ffmpegInstall.result||'安装器已结束，尚未确认解码'):ffmpegInstall.phase==='failed'?(ffmpegInstall.result||'安装未完成'):'';
    bar.hidden=!installing;if(measured)bar.value=pct;else bar.removeAttribute('value');
    if(installing){ffmpegObservedTask=ffmpegInstall.startedAt||'';startFFmpegPoll();}
    else{
      stopFFmpegPoll();
      if(ffmpegObservedTask&&ffmpegObservedTask===ffmpegInstall.startedAt&&ffmpegNotifiedTask!==ffmpegObservedTask&&['finished','failed'].includes(ffmpegInstall.phase)){
        ffmpegNotifiedTask=ffmpegObservedTask;message(ffmpegReady?'FFmpeg 安装完成，解码自测通过。':ffmpegInstall.result||'FFmpeg 安装尚未通过实际验证',!ffmpegReady);
      }
    }
    return ffmpegReady;
  };
  window.addEventListener('pagehide',stopFFmpegPoll);
  const loadVideoAux=async(pageScope=null)=>{pageScope?.check();
    const [{config:c={}},{ffmpeg={},ffmpegInstall={},whisper={}}]=await Promise.all([
      request('/config',undefined, {pageScope}),request('/video-dependencies/status',undefined, {pageScope})]);
    $('models-transcribe').checked=c.transcribe===true;
    $('models-asr-model').value=['tiny','base','small','medium','large-v3'].includes(c.asrModel)?c.asrModel:'small';
    $('models-asr-language').value=['auto','zh','en'].includes(c.asrLanguage)?c.asrLanguage:'auto';
    // Comment meme switches are owned by the Recent Comments page, not this model page.
    const ffmpegReady=renderFFmpeg(ffmpeg,ffmpegInstall);
    $('models-ffmpeg-path').value=c.ffmpegPath||'';

    renderWhisper(whisper);
    $('models-whisper-model-path').value=c.asrModelPath||'';
    const modelReady=whisper.environmentReady===true&&whisper.modelCached===true;
    $('models-whisper-repo-link').href='https://huggingface.co/Systran/faster-whisper-'+$('models-asr-model').value;
    return {ffmpegReady,modelReady,whisper};
  };
  const selectExistingDependency=async(kind,path)=>{
    const saved=await request('/video-dependencies/paths',{kind,path});
    const status=await loadVideoAux();
    const element=$(kind==='ffmpeg'?'models-ffmpeg-path-result':'models-whisper-path-result');
    const label=kind==='ffmpeg'?'FFmpeg':'Whisper 模型目录';
    element.textContent=(path?'已保存本机路径：':'已恢复默认路径：')+label+'。'+
      (kind==='ffmpeg'?(status.ffmpegReady?'实际 FFmpeg 合成视频帧解码自测通过':'当前尚未通过实际解码自测'):
      (status.whisper.loadTest?.ok?'本机模型已通过加载自测':status.whisper.modelCached?(status.whisper.environmentReady?'模型文件已找到，点击「验证本机模型」完成加载自测。':'模型文件已找到，点击「安装转写依赖（复用已有模型）」。'):'未找到有效模型文件，请核对目录。'));
    setDependencyStyle(element,kind==='ffmpeg'?status.ffmpegReady:status.whisper.loadTest?.ok===true);
    message(saved.message||'本机路径设置已保存');
  };
  $('models-ffmpeg-path-save').addEventListener('click',()=>run(()=>selectExistingDependency('ffmpeg',$('models-ffmpeg-path').value.trim())));
  $('models-ffmpeg-path-clear').addEventListener('click',()=>run(()=>selectExistingDependency('ffmpeg','')));
  $('models-whisper-path-save').addEventListener('click',()=>run(()=>selectExistingDependency('whisper',$('models-whisper-model-path').value.trim())));
  $('models-whisper-path-clear').addEventListener('click',()=>run(()=>selectExistingDependency('whisper','')));
  $('models-aux-save').addEventListener('click',()=>run(async()=>{
    if(wizardMounted==='voice'&&wizardReadFailed)throw Error('请先重新读取配置');
    const payload={transcribe:$('models-transcribe').checked,asrModel:$('models-asr-model').value,asrLanguage:$('models-asr-language').value};
    const result=await request('/config',payload);
    const aux=await loadVideoAux();
    if(wizardMounted==='voice'&&wizardIsActive()&&result.localVerified===true){const c=(await request('/config')).config||{};if(c.transcribe===payload.transcribe&&c.asrModel===payload.asrModel&&c.asrLanguage===payload.asrLanguage){for(const id of ['models-transcribe','models-asr-model','models-asr-language'])settingDraftTracker.committed($(id));summarizeSaveDrafts();$('fs-wizard-feedback').textContent=!payload.transcribe||aux.ffmpegReady&&aux.modelReady?'语音设置已保存并通过回读，可点击继续下一步。':'语音设置已保存；请完成依赖及模型安装，或选择稍后设置。';}}
    $('models-aux-save-status').textContent=localSaveNotice(result,'辅助能力已保存');
    message(localSaveNotice(result,'辅助能力已保存'));
  }));
  $('models-memes-save').addEventListener('click',()=>run(async()=>{
    const result=await request('/config', {commentMemesEnabled:$('models-comment-memes').checked,
      commentMemesDebug:$('models-comment-memes-debug').checked});
    $('models-memes-save-status').textContent=localSaveNotice(result,'评论梗图设置已保存');
    message(localSaveNotice(result,'评论梗图设置已保存'));
  }));
  $('models-ffmpeg-install').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'安装 FFmpeg？',description:((document.documentElement?.dataset?.goLocalManagement==='1'||document.documentElement?.dataset?.dshaLocalManagement==='1')?'在手机内置 Ubuntu 中使用系统软件包管理器安装 FFmpeg（需要容器内 root 权限），无需图形授权；请保持本机引擎运行。':'使用当前操作系统可用的系统包管理器安装 FFmpeg；可能需要权限确认。')+' 预计额外下载 40 MB～1 GB 或更多；不会修改代理或安装任何视频模型。',confirmLabel:'确认安装 FFmpeg'}))return;
    const result=await request('/video-dependencies/ffmpeg/install',{});
    message(result.message||'已发起 FFmpeg 安装，页面将自动检查实际解码能力。');
    // Start watching even if the first status read temporarily fails.
    if(result.started){ffmpegObservedTask=result.startedAt||ffmpegObservedTask;startFFmpegPoll();}
    const {ffmpeg={},ffmpegInstall={}}=await request('/video-dependencies/status?ffmpegOnly=1',undefined,{background:true});
    renderFFmpeg(ffmpeg,ffmpegInstall);
  }));
  $('models-whisper-install').addEventListener('click',()=>run(async()=>{
    const model=$('models-asr-model').value;
    const sizes={tiny:'约 75 MB',base:'约 145 MB',small:'约 485 MB',medium:'约 1.5 GB','large-v3':'约 3 GB'};
    const saved=(await request('/config')).config||{};
    if(saved.asrModel!==model)throw Error('请先保存当前 Whisper 模型选择，再安装；防止安装错误型号。');
    const {whisper={}}=await request('/video-dependencies/whisper/status');
    if(!await confirmAction({title:'准备 Whisper '+model+'？',description:whisper.modelCached?'已找到本机模型；仅补齐缺失的转写依赖并进行离线自测，不重复下载模型。':'模型权重'+(sizes[model]||'大小未知')+'，还需额外 Python 依赖/缓存；仅安装，不会开启转写，也不会自动观看视频。',confirmLabel:'确认准备 Whisper'}))return;
    const result=await request('/install-asr',{});
    message(result.hint||'已提交 Whisper 安装，请查看日志和最近真实转写记录。');
    await loadVideoAux();
  }));
  $('models-ffmpeg-refresh').addEventListener('click',()=>run(loadVideoAux));
  $('models-whisper-refresh').addEventListener('click',()=>run(loadVideoAux));
  $('models-asr-model').addEventListener('change',()=>{
    $('models-whisper-repo-link').href='https://huggingface.co/Systran/faster-whisper-'+$('models-asr-model').value;
  });
  $('models-ffmpeg-test').addEventListener('click',()=>run(async()=>{
    const response=await request('/video-dependencies/ffmpeg/test',{});
    $('models-ffmpeg-test-result').textContent=response.test?.ok?'实际 FFmpeg 合成视频帧解码自测通过':'解码自测未通过：'+(response.test?.reason||'未知原因');
    setDependencyStyle($('models-ffmpeg-test-result'),response.test?.ok===true);
    await loadVideoAux();
  }));
  const loadModels=async({wizard=false}={},pageScope=null)=>{pageScope?.check();
    const {config:c={},hostTaskRoutes=null}=await request('/config',undefined, {pageScope});
    overviewProbes.clear();overviewErrors.clear();$('model-ready-test-feedback').textContent='';
    for(const task of modelTaskIds){const e=$('models-'+task+'-test-result');delete e.dataset.probeRoute;delete e.dataset.probeProvider;delete e.dataset.probeModel;delete e.dataset.probeEffort;delete e.dataset.probeOutcome;e.textContent='';}
    const catalog=wizard&&wizardMounted==='vision'?true:await loadHeadlessModels(pageScope);if(wizard&&!catalog)throw Error('模型目录读取失败，请重试');
    renderModelDropdowns(c,hostTaskRoutes);
    $('main-memory-semantic').checked=c.mainSessionMemorySemanticEnabled===true;
    if(platformSettingsUnavailable()&&!(wizard&&wizardMounted==='vision')){
      $('main-memory-model-effort').value=String(c.mainSessionMemoryReasoningEffort||'');
      $('memory-model-route').open=true;if(!wizard)await renderEmbeddingStatus(pageScope).catch(()=>{pageScope?.check();embeddingOverview=null;});refreshModelRouteStatus();
      return;
    }
    for(const key of modelFields.filter(k=>!modelRouteControls.some(x=>x.provider===k||x.model===k)))$('model-'+key).value=String(c[key]||'');
    for(const [id,key] of memoryModelFields.filter(([,key])=>key==='mainSessionMemoryReasoningEffort'))$(id).value=String(c[key]||'');
    $('models-interaction-context-mode').value=c.interactionContextMode==='full'?'full':'compact';
    $('models-vision-enabled').checked=c.visionEnabled===true;
    $('models-incoming-image-enabled').checked=c.incomingImageRecognitionEnabled===true;
    $('models-vision-debug').checked=c.visionDebug===true;
    $('models-vision-mode').value=['independent_dsh','independent_local','independent_native'].includes(c.visionMode)?c.visionMode:(mobileLocal()?'independent_dsh':'independent_native');
    if(wizard&&c.visionEnabled!==true&&!mobileLocal())$('models-vision-mode').value='independent_native';
    if(['qwen3.5-2b','qwen3.5-4b'].includes(c.visionLocalModel)&&c.visionMode==='independent_native')$('llama-vision-model').value=c.visionLocalModel;
    $('models-vision-python-path').value=String(c.visionPythonPath||'');
    // The select defaults to its first option on every page load. Restore the
    // actual durable model choice before requesting any Ollama status.
    if(['qwen3.5-2b','qwen3.5-4b','minicpm-v4.7-1b'].includes(c.visionLocalModel))
      $('local-vision-model').value=c.visionLocalModel;
    $('local-vision-thinking').value=['default','off','on','low','medium','high'].includes(c.visionLocalThinking)?c.visionLocalThinking:'off';
    await loadLocalVisionThinking(pageScope).catch(e=>{pageScope?.check();if(!wizard)throw e});
    savedVisionRoute=resolveVisionRouteConfig(c);
    renderHeadlessBoard();
    syncVisionModeUI();
    // Keep optional video observation's saved-on state discoverable, while
    // never preventing manual expansion when video is off.
    if(c.visionEnabled===true)visionSection.open=true;
    if(!wizard&&pageScope)deferPageSection(pageScope,$('model-dialog-interaction'),()=>loadInteractionContextUsage(pageScope),{disclosure:true});
    await Promise.all([loadVideoAux(pageScope),...(wizard?[]:[loadModelUsage(pageScope),...(!pageScope?[loadInteractionContextUsage()]:[])])]);
    await loadLocalVisionStatus(pageScope).catch(e=>{pageScope?.check();$('local-vision-status').textContent=String(e?.message||e).slice(0,160)});
    await loadLlamaVision(pageScope);
    await loadDshVisionStatus(pageScope).catch(e=>{pageScope?.check();if(!visionIsLocal())$('vision-probe-error').textContent=String(e?.message||e).slice(0,200)});
    if(!wizard){await renderEmbeddingStatus(pageScope).catch(()=>{pageScope?.check();embeddingOverview=null;});}
    refreshModelRouteStatus();
    if(!wizard)await checkVisionEnvironmentOnEntry(pageScope);
  };
  for(const field of ['model-visionModelProvider','model-visionModelId','model-visionReasoningEffort','model-videoReasoningEffort','models-default-provider','models-default-model','models-default-effort'])$(field)?.addEventListener('change',()=>{if(!visionIsLocal()&&!visionIsNative())syncVisionModeUI()});
  for(const id of ['main-memory-semantic','models-vision-mode','models-vision-enabled'])$(id)?.addEventListener('change',()=>refreshModelRouteStatus());
  $('models-refresh').addEventListener('click',()=>run(async()=>{
    const drafts=[...settingDrafts.entries()].filter(([,draft])=>draft.panel.id==='panel-models');
    if(drafts.length&&!await confirmAction({title:'重新读取模型配置？',description:'尚未保存的模型页修改将被已保存配置替换。',confirmLabel:'放弃修改并重新读取'}))return;
    await loadModels();for(const [id,draft] of drafts){for(const field of draft.fields)settingDraftTracker.committed(field);settingDrafts.delete(id)}summarizeSaveDrafts();
  }));
  $('models-save').addEventListener('click',()=>run(async()=>{
    const payload={clear:[],mainSessionMemorySemanticEnabled:$('main-memory-semantic').checked};
    if(platformSettingsUnavailable()){
      for(const [id,key] of memoryModelFields){payload[key]=$(id).value.trim();if(!payload[key])payload.clear.push(key)}
      if(Boolean(payload.mainSessionMemoryModelProvider)!==Boolean(payload.mainSessionMemoryModelId))throw Error('请选择完整的记忆 Provider 和模型');
      const r=await request('/config',payload);await loadModels();message(localSaveNotice(r,hostModelAvailable===true?'记忆模型配置已保存；请测试实际宿主路线':'记忆模型配置已保存；请确认所选模型通过 Headless 文字验证'));return;
    }
    payload.pluginDefaultModelProvider=$('models-default-provider').value.trim();
    payload.pluginDefaultModelId=$('models-default-model').value.trim();
    payload.pluginDefaultModelReasoningEffort=$('models-default-effort').value.trim();if(!payload.pluginDefaultModelReasoningEffort)payload.clear.push('pluginDefaultModelReasoningEffort');
    if(Boolean(payload.pluginDefaultModelProvider)!==Boolean(payload.pluginDefaultModelId))throw Error('请选择完整的默认 Provider 和模型');
    if(!payload.pluginDefaultModelProvider)payload.clear.push('pluginDefaultModelProvider');
    if(!payload.pluginDefaultModelId)payload.clear.push('pluginDefaultModelId');
    for(const key of modelFields){payload[key]=$('model-'+key).value.trim();if(!payload[key])payload.clear.push(key)}
    for(const [id,key] of memoryModelFields){payload[key]=$(id).value.trim();if(!payload[key])payload.clear.push(key)}
    for(const entry of modelRouteControls){
      const provider=payload[entry.provider],model=payload[entry.model];
      if(provider&&!model)throw Error('「'+entry.group+'」已选择 Provider，请同时选择模型');
    }
    const nextVideo=effectiveModelForm('video'),oldVideo=loadedModelPairs.video;
    if(!oldVideo||nextVideo.provider!==oldVideo.provider||nextVideo.model!==oldVideo.model){
      if(!await loadHeadlessModels()||!videoRouteVerified(nextVideo.provider,nextVideo.model))throw Error('视频 Agent 只能使用后台文字已验证的模型。请先完成后台同步与验证，或在专用模型配置中保留已验证的视频模型。');
    }
    payload.interactionContextMode=$('models-interaction-context-mode').value;
    payload.visionEnabled=$('models-vision-enabled').checked;
    payload.visionDebug=$('models-vision-debug').checked;
    payload.visionMode=$('models-vision-mode').value;
    if(['independent_local','independent_native'].includes(payload.visionMode)&&payload.visionMode!==savedVisionRoute.mode)throw Error('请先在所选本地视觉卡片完成图片验收并启用。');
    payload.visionPythonPath=$('models-vision-python-path').value.trim();
    if(!payload.visionPythonPath)payload.clear.push('visionPythonPath');
    const r=await request('/config',payload);await loadModels();
    if(payload.visionMode==='independent_dsh'){
      const verified=dshVisionStatus?.verified===true;
      const enabled=payload.visionEnabled===true;
      const next=verified?
        (enabled?'图片验收仍有效；请到开发者工具执行全流程视频感知，确认正式执行路由。':'图片验收仍有效，但视频视觉未启用。'):
        'DSH 模型选择已保存，但尚未完成当前模型的图片识别验收。请留在本页点击「开始识图测试」并人工认可，之后再到开发者工具测试视频全链路。';
      $('vision-journey-next').textContent=next;
      message(localSaveNotice(r,verified?'AI 模型设置已保存；请到开发者工具测试真实视频链路':
        'DSH 模型已保存，但还不能视为配置完成！请先完成图片识别验收，再运行视频全链路 Debug。'));
    }else message(localSaveNotice(r,'AI 模型配置已保存，下次 Agent 运行生效'));
  }));

  // 方案卡片只预览当前表单；唯一写入点仍是各页面已有的保存接口。
  const setChoice=(group,value)=>{
    const choices=[...document.querySelectorAll('input[name="'+group+'"]')];
    for(const radio of choices)radio.checked=radio.value===value;
  };
  const selectedChoice=group=>[...document.querySelectorAll('input[name="'+group+'"]')].find(x=>x.checked)?.value||'custom';
  // 两组配置分别保存在自己所属的页面，防止视频页保存时覆盖动态页尚未保存的改动。
  const biliFields=[
    ['bili-home-recommend','homeRecommendationsEnabled'],['bili-auto-comment','autoComment'],
    ['bili-auto-like','autoVideoLike'],['bili-auto-collect','autoVideoCollect'],['bili-favorite-delete','autoFavoriteDelete'],['bili-agent-follow','agentFollowEnabled'],['bili-dm-follow','dmFollowAutonomyEnabled'],
  ];
  const biliDynamicFields=[
    ['bili-sync-comment','commentSyncDynamic'],['bili-daily-enabled','dailyDynamicEnabled'],
    ['bili-daily-draft','dailyDynamicDraftOnly'],
  ];
  const biliPlanFields=['autoComment','autoVideoLike','autoVideoCollect','agentFollowEnabled','autoFavoriteDelete'];
  const biliPlans={
    free:{autoComment:true,autoVideoLike:true,autoVideoCollect:true,agentFollowEnabled:true,autoFavoriteDelete:true},
    balanced:{autoComment:false,autoVideoLike:true,autoVideoCollect:true,agentFollowEnabled:false,autoFavoriteDelete:false},
    observe:{autoComment:false,autoVideoLike:false,autoVideoCollect:false,agentFollowEnabled:false,autoFavoriteDelete:false}
  };
  const biliPlanName={free:'自由互动',balanced:'适度互动',observe:'只看不互动',custom:'自定义'};
  const renderBiliPlan=()=>{
    // Keep the existing save flow: this is only a preview of form values.
    const enabledByToggle=$('bili-auto-comment').dataset.invertedPermission==='true'
      ?!$('bili-auto-comment').checked:$('bili-auto-comment').checked;
    const commentStatus=$('bili-proactive-comment-status');
    if(commentStatus)commentStatus.textContent=!enabledByToggle
      ?'当前编辑值：自主原创评论权限关闭；回复别人评论由独立社交链处理。修改后须保存。'
      :'当前编辑值：可自主考虑原创评论；仍须通过视频证据、Life 意愿、评论额度及平台回执。修改后须保存。';
    const choice=selectedChoice('bili-interaction-choice');
    $('bili-interaction-choice-status').textContent=choice==='custom'
      ?'保留逐项设置；修改后点击下方保存。'
      :'已选择「'+biliPlanName[choice]+'」：仅预览，点击保存才生效。自由互动含管理自建收藏夹，仍有限额。';
  };
  document.querySelectorAll('input[name="bili-interaction-choice"]').forEach(r=>r.addEventListener('change',()=>{
    if(r.checked&&biliPlans[r.value]){
      for(const [id,key] of biliFields)if(Object.hasOwn(biliPlans[r.value],key))$(id).checked=$(id).dataset.invertedPermission==='true'?!biliPlans[r.value][key]:biliPlans[r.value][key];
    }
    $('bili-interaction-advanced').open=r.value==='custom';renderBiliPlan();
  }));
  for(const [id,key] of biliFields)if(biliPlanFields.includes(key))$(id).addEventListener('change',()=>{setChoice('bili-interaction-choice','custom');renderBiliPlan()});
  const loadBili=async(pageScope=null)=>{pageScope?.check();
    await loadBiliAccount(pageScope).catch(()=>{pageScope?.check();$('bili-account-state').textContent='暂时无法读取鱼鱼身份，请刷新重试。'});
    const {config:c={}}=await request('/config',undefined, {pageScope});
    for(const [id,key] of biliFields)$(id).checked=$(id).dataset.invertedPermission==='true'?c[key]!==true:c[key]===true;
    $('bili-video-vision-enabled').checked=c.visionEnabled===true;
    $('bili-disable-incoming-vision').checked=c.incomingImageRecognitionEnabled===true;
    $('bili-favorite-visibility').value=['auto','private','public'].includes(c.autoFavoriteVisibility)?c.autoFavoriteVisibility:'auto';
    const preset=Object.keys(biliPlans).find(name=>biliPlanFields.every(key=>c[key]===biliPlans[name][key]))||'custom';
    setChoice('bili-interaction-choice',preset);$('bili-interaction-advanced').open=preset==='custom';renderBiliPlan();
    if($('bili-extra-keywords'))$('bili-extra-keywords').value=(c.keywords||[]).join('\n');
    $('quota-vision-frames').value=String([12,24,48].includes(Number(c.visionFrames))?c.visionFrames:24);
    syncVisionFramePlan();
    $('bili-vision-plan-status').textContent='当前已保存的方案：'+($('quota-vision-frames').value==='12'?'轻量':$('quota-vision-frames').value==='48'?'详查':'均衡')+'档（最多 '+$('quota-vision-frames').value+' 个真实采样时刻）。';
    renderBiliPlan();
    try{
      const x=await request('/follow-readiness',undefined, {pageScope});
      $('bili-agent-follow-readiness').textContent=x.enabled
        ?`自主关注已授权 · 今天判重表记录 ${x.selectedToday||0} 条明确入选视频（不含旧推荐标签；仅写日报的不计）；${x.opportunity?'可以在视频探索时考虑是否关注，但绝不保证执行':'当前没有满足前置条件的关注机会'}。`
        :'自主关注开关目前关闭，因此鱼鱼不会执行自主关注。';
    }catch{pageScope?.check();$('bili-agent-follow-readiness').textContent='暂时无法读取自主关注条件，请查看视频探索日志。'}
  };
  $('bili-refresh').addEventListener('click',()=>run(loadBili));
  $('bili-vision-plan-save').addEventListener('click',()=>run(async()=>{
    const frames=Number($('quota-vision-frames').value);
    if(![12,24,48].includes(frames))throw Error('请选择轻量、均衡或详查档');
    const saved=await request('/video-vision/plan',{visionFrames:frames});
    await loadBili();
    $('bili-vision-plan-status').textContent=localSaveNotice(saved,'视频感知方案已保存：最多 '+frames+' 个采样时刻，低清预览每张固定12格（不强制观看）');
    message($('bili-vision-plan-status').textContent);
  }));
  $('bili-save').addEventListener('click',()=>run(async()=>{
    const payload={};for(const [id,key] of biliFields)payload[key]=$(id).dataset.invertedPermission==='true'?!$(id).checked:$(id).checked;
    payload.autoFavoriteVisibility=$('bili-favorite-visibility').value;
    // Deprecated keyword editor is absent from 2.8.1 UI. Do not rewrite
    // old settings while saving the independent homepage exploration switch.
    if($('bili-extra-keywords')){
      payload.keywords=$('bili-extra-keywords').value.split(/\r?\n/).map(s=>s.trim()).filter(Boolean).slice(0,30);
      if(!payload.keywords.length)payload.clear=['keywords'];
    }
    const previous=(await request('/config')).config||{};
    const newlyAllowed=[['autoComment','原创评论'],['autoVideoLike','点赞'],['autoVideoCollect','收藏'],['agentFollowEnabled','关注／取关'],['dmFollowAutonomyEnabled','长期私信联系人自主关注'],['autoFavoriteDelete','删除自建收藏夹']]
      .filter(([key])=>payload[key]===true&&previous[key]!==true).map(([,name])=>name);
    if(newlyAllowed.length&&!await confirmAction({title:'确认新增自主互动权限',description:'将允许鱼鱼自主执行：'+newlyAllowed.join('、')+'。仍遵守原有账号、限额和发送回执门禁。确定保存？',confirmLabel:'确认授权'}))return;
    const r=await request('/config',payload);await loadBili();
    message(localSaveNotice(r,'视频探索设置已保存'))
  }));

  const loadDynamicConfig=async(pageScope=null)=>{pageScope?.check();
    const {config:c={}}=await request('/config',undefined, {pageScope});
    for(const [id,key] of biliDynamicFields)$(id).checked=c[key]===true;
    $('bili-daily-draft').checked=c.dailyDynamicDraftOnly!==false;
    $('daily-dynamic-limit').value=String(c.dailyDynamicDailyLimit??1);
  };
  $('bili-dynamic-save').addEventListener('click',()=>run(async()=>{
    const payload={};for(const [id,key] of biliDynamicFields)payload[key]=$(id).checked;
    payload.dailyDynamicDailyLimit=boundedInt('daily-dynamic-limit',0,10,'每日生活动态额度');
    const r=await request('/config',payload);
    await loadDynamicConfig();
    // Only refresh the dynamic status after a successful save, not on every toggle.
    await loadDailyDynamicStatus();
    message(localSaveNotice(r,'动态创作设置已保存'))
  }));
  const dailyDynamicStatusText=r=>'自主生活动态：'+(r.enabled?'已开启':'关闭')+' · '+(r.draftOnly?'仅草稿':'允许自动发布')+
    ' · 每日最多 '+r.limit+' 条 · 今日本地发布尝试 '+(r.usedToday??'未知')+' 条 · 自动构思尝试 '+(r.autoAttemptsToday??'未知')+' 次';
  const loadDailyDynamicStatus=async()=>{
    const r=await request('/daily-dynamic');
    $('daily-dynamic-status').textContent=dailyDynamicStatusText(r);
  };
  const loadDailyDynamic=async(pageScope=null)=>{pageScope?.check();
    await loadDynamicConfig(pageScope);
    const r=await request('/daily-dynamic',undefined, {pageScope});
    $('daily-dynamic-status').textContent=dailyDynamicStatusText(r);
    if(r.canDeleteDraft!==true)$('daily-dynamic-action-status').textContent='当前加载的插件后端还不支持草稿删除：请安装/加载 dev.2 或更新版本源码并重启 DSH，再用 Ctrl+F5 刷新管理页面。';
    const list=$('daily-dynamic-list');list.replaceChildren();
    if(!(r.drafts||[]).length){list.appendChild(info('还没有草稿。鱼鱼可以从真实视频和已确认的公开交流中寻找想分享的感受，也可以选择保持安静。'));return}
    for(const d of r.drafts){
      const card=node('article','','record');add(card,node('strong',d.day+' · '+({draft:'待发布草稿',published:'B站接口已接受（未核验公开）',confirmed:'B站独立回查已确认',uncertain:'结果不确定，请勿重复发送',publishing:'正在发布'}[d.status]||d.status)));
      const evidenceInfo=[];
      if((d.source_bvids||[]).length)evidenceInfo.push('真实 BV：'+d.source_bvids.join('、'));
      if((d.source_memory_ids||[]).length)evidenceInfo.push('公开交流回忆：'+d.source_memory_ids.length+' 条（仅鱼鱼本人已确认的公开表达）');
      if(d.sourcePool)evidenceInfo.push('构思时参考候选：视频 '+d.sourcePool.consideredVideos+' 条 / 公开交流 '+d.sourcePool.consideredSocial+' 条（不是只看最近一条）');
      if(d.qualityIssue)evidenceInfo.push('已阻止发布：'+d.qualityIssue+'。请删除草稿并重新生成');
      else if(d.requiresManualReview)evidenceInfo.push('包含可能需要核对的内容：'+(d.reviewReason||'请主人确认后发布'));
      else if((d.source_memory_ids||[]).length)evidenceInfo.push('匿名交流感受 · 安全检查通过，可按自动发布授权执行');
      add(card,node('p',d.text||''),info(evidenceInfo.join(' · ')||'历史草稿'));
      if(d.status==='draft'){
        const actions=node('div','','actions');
        if(!d.qualityIssue)add(actions,btn('确认公开发布这条动态',async()=>{
          if(!await confirmAction({title:'公开发布这条动态？',description:'这条内容将用你的 B站账号公开发布。发送结果可能无法实时核实，请确认后再继续。',confirmLabel:'确认发布'}))return;
          $('daily-dynamic-action-status').textContent='正在向 B站请求发布，发送期间请勿重复操作…';
          try{
            const result=await request('/daily-dynamic/publish',{id:d.id,confirm:true});
            await loadDailyDynamic();
            $('daily-dynamic-action-status').textContent=result.ok?'B站接口已接受发布（尚未核验公开可见）。':'发布状态：'+result.status;
            message($('daily-dynamic-action-status').textContent);
          }catch(e){
            const reason=String(e?.message||e)
            const beforeSend=/今日生活动态额度已用完|主人尚未开启生活动态|草稿不存在或已处理|草稿来源已无法核验|草稿包含内部流程|发布前检查未通过/.test(reason)
            $('daily-dynamic-action-status').textContent=(beforeSend?'没有发出动态：':'发布结果待核实：')+reason
            if(beforeSend){message($('daily-dynamic-action-status').textContent,true);return}
            throw e
          }
        },'primary'));
        if(r.canDeleteDraft!==true)add(actions,info('此后端版本尚不能删除本地草稿；更新插件并重启 DSH 后可用。'));
        else add(actions,btn('删除本地草稿',async()=>{
          if(!await confirmAction({title:'删除未发布的动态草稿？',description:'只删除这条本地未发布草稿，不会向 B站发送，也不会删除真实视频经历。此操作无法撤销。',confirmLabel:'删除草稿',danger:true}))return;
          await request('/daily-dynamic/delete',{id:d.id,confirm:true});await loadDailyDynamic();
          $('daily-dynamic-action-status').textContent='已删除一条未发布草稿。';message('已删除本地草稿');
        },'danger'));
        card.appendChild(actions);
      }
      list.appendChild(card);
    }
  };
  $('daily-dynamic-refresh').addEventListener('click',()=>run(loadDailyDynamic));
  $('daily-dynamic-generate').addEventListener('click',()=>run(async()=>{
    const status=$('daily-dynamic-action-status');
    status.dataset.tone='pending';status.textContent='正在整理真实视频经历并请求 AI 构思草稿，可能需要一段时间…';
    try{
      const r=await request('/daily-dynamic/draft',{});
      await loadDailyDynamic();
      status.dataset.tone=r.skipped?'warning':'success';
      status.textContent=r.skipped?'本次没有生成草稿：'+(r.reason||r.skipped)+'（这不等于发布额度用完）':'已生成生活动态草稿，请检查下方内容后决定是否公开发布。';
      message(status.textContent);
    }catch(e){status.dataset.tone='error';status.textContent='生成失败：'+String(e?.message||e)+'。请检查近期真实入选视频、互动模型连接和错误日志；生成草稿本身不消耗每日发布额度。';throw e}
  }));

  // v2.6.0-dev.4: authoritative presets are served by the backend with /config.
  // All reset controls are non-destructive: they only stage individual numeric
  // fields and require the corresponding existing Save button to persist.
  const recommendedFieldGroups={
    reflection:{mainSessionReflectionMinCandidates:'main-reflection-min',mainSessionReflectionBatchSize:'main-reflection-batch',mainSessionReflectionIntervalHours:'main-reflection-hours',mainSessionReflectionDailyBatches:'main-reflection-daily'},
    recall:{mainSessionMemoryHalfLifeDays:'main-memory-half-life',mainSessionMemoryThreshold:'main-memory-threshold',mainSessionMemoryMaxItems:'main-memory-max-items',mainSessionMemoryMaxChars:'main-memory-max-chars',mainSessionMemoryFactsMax:'main-memory-facts'},
    retrieval:{mainSessionMemoryCandidates:'main-memory-candidates',mainSessionMemorySearchDailyLimit:'main-memory-search-daily'},
    commentContext:{commentReplyHotCount:'comment-reply-hot-count'},
    dmContext:{dmContextMessages:'dm-context-messages'},
  };
  const recommendedGroupNames={reflection:'人生反思调度',recall:'遗忘与召回质量',retrieval:'AI 检索预算',commentContext:'热门评论读取',dmContext:'私信上下文'};
  const memoryRecommendGroups=['reflection','recall','retrieval'];
  const quotaRecommendGroups=['commentContext','dmContext'];
  const groupDifferences=(config,groups,presets)=>groups.filter(group=>Object.keys(recommendedFieldGroups[group]).some(key=>Number(config?.[key])!==Number(presets?.[group]?.[key])));
  const recommendStatus=(id,config,groups,presets)=>{
    const el=$(id);if(!el||!presets)return;
    const differing=groupDifferences(config,groups,presets);
    el.textContent=differing.length?`当前配置与 dev.4 推荐值不同：${differing.map(x=>recommendedGroupNames[x]).join('、')}。可以按组恢复；不会自动覆盖旧设置。`:'当前这些参数组已使用 dev.4 推荐值。个性化设置也可以继续保留。';
  };
  const stageRecommendedGroup=async group=>{
    const fields=recommendedFieldGroups[group];if(!fields)throw Error('不支持的推荐参数组');
    const r=await request('/config');const preset=r.recommendedSettings?.groups?.[group];
    if(!preset||Object.keys(fields).some(key=>typeof preset[key]!=='number'||!Number.isFinite(preset[key])))
      throw Error('插件后端未提供 dev.4 推荐值；请确认已重启插件并刷新管理中心，避免前后端版本不一致');
    let changed=0;
    for(const [key,id] of Object.entries(fields)){
      const el=$(id);if(!el)throw Error('推荐参数对应的界面控件不存在：'+id);
      if(Number(el.value)!==Number(preset[key]))changed++;
      if(memoryRecommendGroups.includes(group))settingDraftTracker.capture(el);el.value=String(preset[key]);el.classList.add('recommended-pending');
      if(memoryRecommendGroups.includes(group))settingDraftTracker.change(el,$('main-memory-save'),settingPanel(el));
    }
    if(memoryRecommendGroups.includes(group)){describeOrganicParameters();summarizeSaveDrafts();}
    const isQuota=quotaRecommendGroups.includes(group);
    const name=recommendedGroupNames[group],saveButton=isQuota?'保存次数与额度':'保存记忆与反思设置';
    const status=$(isQuota?'quota-recommend-status':'main-memory-recommend-status');
    if(status)status.textContent=`${name}：已填入最新推荐值（${changed} 项调整），尚未保存。点击「${saveButton}」才会写入；其他参数和开关保持不变。`;
    message(`${name}推荐值已填入，点击「${saveButton}」后生效`);
  };
  document.querySelectorAll('[data-recommend-group]').forEach(button=>button.addEventListener('click',()=>run(()=>stageRecommendedGroup(button.dataset.recommendGroup))));
  const clearRecommendPending=groups=>{for(const group of groups)for(const id of Object.values(recommendedFieldGroups[group]))$(id)?.classList.remove('recommended-pending')};

  // The plugin is authoritative after an independent durable/effective readback.
  // DSH native settings are an optional mirror on desktop profiles without a
  // writable settings form. Never misrepresent a missing mirror as a failed save.
  const localSaveNotice=(result,label)=>{
    if(result?.localVerified!==true)throw Error('插件本地设置未得到回读确认，请刷新并核对，不能报告保存成功');
    return label+(result?.host?.skipped===true?'；已核验插件配置生效（当前 DSH 无可写原生设置表单，无需同步）':result?.host?.ok===false?'；已核验插件本地生效（可选原生镜像同步失败）':'；已核验生效');
  };
  // v2.4.41: 所有数字输入都只在「次数与额度」提交。
  // 将旧评论/私信页的 DOM 控件物理搬迁，保留字段 ID 与原有验证规则，避免双入口覆盖设置。
  const quotaFields=[
    ['quota-comment-daily','commentDailyLimit',0,1000,500],['quota-comment-round','commentPerRound',0,20,5],
    ['quota-bili-read-minute','biliReadMinuteLimit',5,180,30],['quota-bili-read-hour','biliReadHourLimit',30,6000,450],
    ['quota-dynamic-daily','dynamicDailyLimit',0,30,3],
    ['quota-like-daily','autoVideoLikeDailyLimit',0,100,10],
    ['comment-reply-hot-count','commentReplyHotCount',1,30,12],
    ['comment-per-poll','commentReplyPerPoll',1,1000,12],['comment-per-day','commentReplyPerDay',1,1000,1000],
    ['comment-own-top-per-user','commentOwnTopPerUser',1,1000,5],['comment-own-nested-per-user','commentOwnNestedPerUser',1,1000,3],
    ['dm-reply-per-day','dmReplyPerDay',0,1000,200],
    ['dm-context-messages','dmContextMessages',0,80,40],['dm-stranger-max','dmStrangerMaxReplies',1,20,1],
    ['quota-meme-day','commentMemesPerDay',0,10000,2],['quota-meme-round','commentMemesPerRound',0,5,1],
    ['quota-meme-max','memeMemoryMaxEntries',10,2000,300],['quota-vision-frames','visionFrames',12,48,24],
    ['quota-min-views','minVideoViews',0,100000000,1000],['quota-min-likes','minVideoLikes',0,100000000,10],
    ['quota-min-replies','minVideoReplies',0,100000000,3]
  ];
  for (const [target,ids] of [
    ['quota-fields-comment',['comment-per-poll','comment-per-day','comment-own-top-per-user','comment-own-nested-per-user','comment-reply-hot-count']],
    ['quota-fields-dm',['dm-reply-per-day','dm-context-messages','dm-stranger-max']]
  ]) {
    for(const id of ids){const el=$(id);if(el?.parentElement)$(target).appendChild(el.parentElement)}
  }
  const quotaReadout=(id,text)=>{
    const input=$(id),wrap=input?.parentElement;if(!wrap)return;
    let out=wrap.querySelector('.quota-readout');if(!out){out=node('small','','quota-readout');wrap.appendChild(out)}
    out.textContent=text;
  };
  const quotaTile=(target,title,value,window)=>{
    const card=node('div','','quota-tile');add(card,node('span',title),node('strong',value),node('span',window));target.appendChild(card);
  };
  const loadQuotas=async(pageScope=null)=>{pageScope?.check();
    const [config,quota,stat,dm,traffic]=await Promise.all([
      request('/config',undefined, {pageScope}),request('/comment-quota',undefined, {pageScope}).catch(()=>((pageScope?.check(),{ok:false}))),
      request('/status',undefined, {pageScope}).catch(()=>((pageScope?.check(),{ok:false}))),request('/dm-quota-usage',undefined, {pageScope}).catch(()=>((pageScope?.check(),{ok:false}))),
      request('/video-vision-traffic',undefined, {pageScope}).catch(()=>((pageScope?.check(),{ok:false})))
    ]);
    const c=config.config||{};
    for(const [id,key,,,fallback] of quotaFields)$(id).value=String(c[key]??fallback);
    syncVisionFramePlan();
    // A saved preset is a maintained state, not a one-time button that forgot
    // which plan was selected. Never show a named plan with mismatched fields.
    const savedQuotaPlan=['gentle','natural','active'].includes(c.quotaPreset)&&
      Object.entries(quotaPresetValues[c.quotaPreset]).every(([id,v])=>Number($(id)?.value)===v)
      ?c.quotaPreset:'custom';
    setQuotaPresetChoice(savedQuotaPlan);
    clearRecommendPending(quotaRecommendGroups);recommendStatus('quota-recommend-status',c,quotaRecommendGroups,config.recommendedSettings?.groups);
    const meter=(used,limit)=>used==null?'暂不可读':`${used} / ${limit}`;
    const daily=(used,limit)=>used==null?'今日已用：暂不可读':`今日已用 ${used} / ${limit}`;
    const commentUsed=quota.ok!==false && Number.isFinite(Number(quota.used))?Number(quota.used):null;
    const picked=stat.ok!==false&&Number.isFinite(Number(stat.pickedToday))?Number(stat.pickedToday):null;
    const dynamic=stat.ok!==false&&Number.isFinite(Number(stat.dynamicSyncUsage?.used))?Number(stat.dynamicSyncUsage.used):null;
    const reply=stat.ok!==false&&Number.isFinite(Number(stat.commentInteractStatus?.sentLast24Hours))?Number(stat.commentInteractStatus.sentLast24Hours):null;
    const dmUsed=dm.ok===true?Number(dm.sentToday):null;
    const dmRolling=dm.ok===true?Number(dm.sent24h):null;
    const memeUsed=quota.memeError||quota.memeUsed==null?null:Number(quota.memeUsed);
    const visionUsed=quota.visionError||quota.visionUsed==null?null:Number(quota.visionUsed);
    const dmCap=Number(c.dmReplyPerDay||0);
    $('quota-usage-summary').textContent=`本机日期 ${stat.today||quota.day||localDay()} · 设置值在下方修改；修改前显示当前真实使用量。`;
    const target=$('quota-usage-tiles');target.replaceChildren();
    quotaTile(target,'公开评论',meter(commentUsed,c.commentDailyLimit??500),'今日 · 发布接口尝试');
    quotaTile(target,'同步动态',meter(dynamic,c.dynamicDailyLimit??3),'今日 · 同步尝试');
    quotaTile(target,'后台评论回复',meter(reply,c.commentReplyPerDay??1000),'滚动 24 小时 · 成功回执');
    quotaTile(target,'自动私信',meter(dmUsed,dmCap===0?'不限':dmCap),'今日 · 普通联系人成功发送（主人独立，不受此额度限制）');
    quotaTile(target,'附图',meter(memeUsed,c.commentMemesPerDay??2),'今日 · 占用的附图尝试');
    const visionMode=!c.visionEnabled?'预览识图未开启':c.visionMode==='independent_dsh'?'DSH 识图模型':c.visionMode==='independent_native'?'内置本地视觉':c.visionMode==='independent_local'?'本地 Ollama 视觉模型':'DSH 识图模型';
    quotaTile(target,'独立视觉调用（仅统计）',visionUsed===null?'暂不可读':String(visionUsed),`今日 · ${visionMode} · 不设每日次数上限`);
    // These are measured HTTP response-body bytes, not inferred video sizes,
    // operating-system network usage, or earlier historical traffic.
    const fmtTraffic=n=>Number.isSafeInteger(n)&&n>=0?(n/(1024*1024)).toFixed(2)+' MiB':'暂不可读';
    const trafficTracked=traffic?.ok===true&&traffic.tracked===true;
    quotaTile(target,'视频视觉流量 · 今日',traffic?.ok!==true?'暂不可读':trafficTracked?fmtTraffic(traffic.todayBytes):'尚无统计',
      '实际已接收 HTTP 字节（含失败/重试）；不是每日额度，不会按此计数自动停用');
    quotaTile(target,'视频视觉流量 · 累计',traffic?.ok!==true?'暂不可读':trafficTracked?fmtTraffic(traffic.totalBytes):'尚无统计',
      trafficTracked?'自 '+traffic.since+' 启用统计 · 不包含历史、Whisper 音频和其他 B站请求':'只累计启用流量账本后的响应字节，不是实际系统总流量');
    if(trafficTracked){
      const kinds=traffic.categories||{};
      quotaTile(target,'今日视觉流量明细',
        '原视频 '+fmtTraffic(kinds.original?.todayBytes),
        '低清拼图 '+fmtTraffic(kinds.preview?.todayBytes)+' · 相关元数据 '+fmtTraffic(kinds.metadata?.todayBytes));
    }

    quotaReadout('quota-comment-daily',daily(commentUsed,c.commentDailyLimit??500));
    quotaReadout('quota-dynamic-daily',daily(dynamic,c.dynamicDailyLimit??3));
    quotaReadout('comment-per-day',reply==null?'近24小时：暂不可读':`近24小时已成功 ${reply} / ${c.commentReplyPerDay??1000}`);
    quotaReadout('dm-reply-per-day',dmRolling==null?'滚动24小时：暂不可读':`滚动24小时普通自动私信 ${dmRolling} / ${dmCap===0?'不限制':dmCap}；主人不受此上限限制`);
    quotaReadout('quota-meme-day',daily(memeUsed,c.commentMemesPerDay??2));
    const tierDetails=({12:{candidates:4,perBatch:2,windows:2,frames:12,seconds:30,bytes:24},24:{candidates:6,perBatch:3,windows:4,frames:24,seconds:90,bytes:50},48:{candidates:8,perBatch:4,windows:6,frames:48,seconds:180,bytes:100}})[Number(c.visionFrames)||24]||{candidates:6,perBatch:3,windows:4,frames:24,seconds:90,bytes:50};
    quotaReadout('quota-vision-frames',`当前模式：${visionMode}。全片低清概览最多 ${c.visionFrames??24} 个时刻（每张低清分镜固定12格）；Life 自主规划后的局部真实视频复查，每条 Episode 共享上限：可信候选 ${tierDetails.candidates}、单批可选 ${tierDetails.perBatch}、最多 ${tierDetails.windows} 个窗口、累计 ${tierDetails.frames} 帧／${tierDetails.seconds} 秒／${tierDetails.bytes} MiB。局部解码输出最高640×360，若源视频低于此值，不会凭空提升清晰度。今日视觉流量是已接收字节统计，不等于上述预算。`);
  };
  const quotaPresetValues={gentle:{'quota-comment-daily':100,'dm-reply-per-day':50,'comment-per-day':100,'comment-per-poll':8,'quota-dynamic-daily':2,'quota-like-daily':30},natural:{'quota-comment-daily':500,'dm-reply-per-day':200,'comment-per-day':500,'comment-per-poll':20,'quota-dynamic-daily':6,'quota-like-daily':80},active:{'quota-comment-daily':800,'dm-reply-per-day':300,'comment-per-day':800,'comment-per-poll':30,'quota-dynamic-daily':12,'quota-like-daily':100}};
  const quotaPresetButtons=[...document.querySelectorAll('[data-quota-preset]')];
  const quotaPresetName={gentle:'轻松生活',natural:'自然生活',active:'活跃生活',custom:'自定义'};
  let selectedQuotaPlan='custom';
  const setQuotaPresetChoice=choice=>{
    selectedQuotaPlan=Object.hasOwn(quotaPresetValues,choice)?choice:'custom';
    for(const button of quotaPresetButtons)button.setAttribute('aria-pressed',String(button.dataset.quotaPreset===selectedQuotaPlan));
    $('quota-preset-preview').textContent=selectedQuotaPlan==='custom'
      ?'当前为自定义方案：手动填写的额度将单独保存，不再显示为某张预设卡片。'
      :'当前选中「'+quotaPresetName[selectedQuotaPlan]+'」；所选数值将在点击保存后生效，不会开启发送授权。';
  };
  quotaPresetButtons.forEach(button=>button.addEventListener('click',()=>{
    const choice=button.dataset.quotaPreset;
    const selected=quotaPresetValues[choice];
    if(selected)for(const [id,value] of Object.entries(selected))if($(id))$(id).value=String(value);
    setQuotaPresetChoice(choice);
  }));
  for(const [id] of quotaFields)$(id)?.addEventListener('input',()=>setQuotaPresetChoice('custom'));

  function syncVisionFramePlan(){
    const selected=Number($('quota-vision-frames')?.value)||24;
    for(const card of document.querySelectorAll('[data-vision-frame-plan]')){
      card.setAttribute('aria-pressed',String(Number(card.dataset.visionFramePlan)===selected));
    }
  }
  for(const card of document.querySelectorAll('[data-vision-frame-plan]'))card.addEventListener('click',()=>{
    $('quota-vision-frames').value=card.dataset.visionFramePlan;
    syncVisionFramePlan();
    $('bili-vision-plan-status').textContent='已选择 '+card.dataset.visionFramePlan+' 时刻方案，尚未保存；点击「保存视频感知方案」生效。';
    // The budget is independent of social quota presets and never authorizes sending.
  });
  $('quota-refresh').addEventListener('click',()=>run(loadQuotas));
  $('quota-save').addEventListener('click',()=>run(async()=>{
    const payload={};
    for(const [id,key,min,max] of quotaFields)payload[key]=boundedInt(id,min,max,key);
    payload.quotaPreset=selectedQuotaPlan;
    const saved=await request('/config',payload);
    await loadQuotas();
    message(localSaveNotice(saved,'全部次数与额度已保存'))
  }));

  // Unified notification sentinels: independently configured HTTP counters, demand-driven details,
  // configurable reconciliation and a separate targeted active-DM lane.
  const pollClock=timestamp=>timestamp?new Date(timestamp).toLocaleString():'暂无';
  // Read-only, account-scoped projection. No local recovery decision and no B站 probe.
  let rateFlowGeneration=0,rateFlowBusy=false,rateFlowManualReads=0,pollingOverviewSignature=null;
  let recoveryPending=false;
  const renderRateFlow=(budget,scheduler={})=>{
    const recoveryButton=$('polling-end-observation'),recoveryStatus=$('polling-end-observation-status');
    const manual=budget?.manualRecovery,scope=scheduler.readProtectionScope;
    const available=Boolean(scope&&manual?.available===true&&manual.expected&&!mobileViewOnly);
    recoveryButton.dataset.expected=available?JSON.stringify({scope,expected:manual.expected}):'';
    recoveryButton.dataset.readinessDisabled=String(!available||recoveryPending);
    recoveryButton.disabled=!available||recoveryPending;
    recoveryStatus.textContent=mobileViewOnly?'请在电脑端操作。':!scope||!manual?'当前账号或保护状态未核验。':available?'可以手动结束降频；若平台仍有限制，后续请求可能再次触发保护。':budget.rateProtection?.globalCooldownUntil>budget.rateProtection?.observedAt?'全局强制冷却尚未结束，不能提前解除。':'没有可手动解除的限流后降频，或当前仍有强制保护。';
    const target=$('polling-rate-flow-lanes'),status=$('polling-rate-flow-status');
    const r=budget?.rateProtection;
    target.replaceChildren();
    if(!r||!Number.isFinite(r.observedAt)||!Array.isArray(r.dmIntervalsMinutes)||!Array.isArray(r.cooldownMinutes)){
      status.textContent='当前账号保护状态不可用，无法确定阶段；请刷新或检查登录。';return;
    }
    const t=r.observedAt,globalActive=r.globalCooldownUntil>t,dmLevel=r.dmLevel,socialActive=r.socialUntil>t;
    const cooldownStep=Number.isInteger(budget.backoffCount)&&budget.backoffCount>0?r.cooldownMinutes[Math.min(budget.backoffCount-1,r.cooldownMinutes.length-1)]:null;
    const blocks=(budget.activeBlocks||[]).filter(b=>b.code!=='platform-cooldown');
    const blockNames={'account-auth':'登录状态待核验','minute-budget':'分钟预算已满','hour-budget':'小时预算已满'};
    status.textContent='状态核对：'+pollClock(t)+(blocks.length?' · 其他当前门禁：'+blocks.map(b=>(blockNames[b.code]||'读取门禁')+' 至 '+pollClock(b.retryAt)).join('；'):'')+' · 页面可见时每 30 秒刷新本机状态（不访问 B站）';
    const lane=(title,steps,current,detail,tone)=>{
      const row=node('div','','rate-flow-lane'),heading=node('strong',title),flow=node('div','','rate-flow-steps');
      flow.setAttribute('aria-label',title);
      steps.forEach((label,i)=>{if(i){const arrow=node('span','→','rate-flow-arrow');arrow.setAttribute('aria-hidden','true');flow.appendChild(arrow)}const step=node('span',label,'rate-flow-step');if(i===current){step.setAttribute('aria-current','step');step.dataset.tone=tone}flow.appendChild(step)});
      row.append(heading,flow,node('p',detail,'muted rate-flow-detail'));target.appendChild(row);
    };
    lane('全局冷却',['未冷却','限流 / 验证','强制冷却 '+r.cooldownMinutes.join('/')+' 分钟','到期可尝试'],globalActive?2:0,
      globalActive?'当前全局冷却'+(cooldownStep?'（'+cooldownStep+' 分钟档）':'')+'至 '+pollClock(r.globalCooldownUntil)+'；期间共享门禁拦截读取。':'当前无全局限流冷却；账号、预算与各通道门禁仍有效。',globalActive?'blocked':'normal');
    lane('私信自适应',r.dmIntervalsMinutes.map((m,i)=>i+' 级 · '+m+' 分钟'),Number.isInteger(dmLevel)&&dmLevel>=0&&dmLevel<r.dmIntervalsMinutes.length?dmLevel:-1,
      dmLevel>0?(r.dmEligibleAt>t?'观察期内，最早可降级 '+pollClock(r.dmEligibleAt):'观察期已满，等待正常列表解析成功，每次降一级')+'；再次私信限流升一级并重计 '+r.observationMinutes/60+' 小时。':'基础档；私信相关接口限流才升档；档位约束未读计数；正常会话列表至少间隔 10 分钟；限流观察期间至少 30 分钟。主人定向详情独立。',dmLevel>0?'observing':'normal');
    lane('私信恢复',['基础档',r.observationMinutes/60+' 小时观察期','等待正常列表成功','逐级降至基础档'],dmLevel===0?0:r.dmEligibleAt>t?1:2,
      '一次正常列表成功只降一级；时间到期本身不降档，且不会额外探测。',dmLevel>0?'observing':'normal');
    lane('互动通知',['正常调度','跟随全局冷却','低频 ≥ '+r.socialIntervalMinutes+' 分钟','观察结束'],globalActive?1:socialActive?2:0,
      (socialActive?'观察期至 '+pollClock(r.socialUntil)+'；每个通知接口最小 '+r.socialIntervalMinutes+' 分钟，到期恢复原调度。':'当前无额外互动低频观察。')+' 不设额外暂停；全局冷却优先，任一平台限流重新计算 '+r.observationMinutes/60+' 小时观察期。',globalActive?'blocked':socialActive?'observing':'normal');
    const channelNames={dm:'私信',replies:'评论回复',mentions:'@ 与点赞'};
    const channelProtection=Object.entries(scheduler.networkBackoff||{}).filter(([key,value])=>Object.hasOwn(channelNames,key)&&value?.category==='rate-limit');
    if(channelProtection.length)target.appendChild(node('p','独立通道平台恢复保护（不会被本按钮解除）：'+channelProtection.map(([key,value])=>channelNames[key]+' · '+(value.nextAt?'最早 '+pollClock(value.nextAt):'等待正常调度')+(key==='dm'?' · 恢复回执 '+(value.recoverySuccesses||0)+'/3':'')).join('；'),'muted rate-flow-detail'));
  };
  // Read-only scheduler projection, not a live handshake or a platform permission.
  const receiveMode=(scheduler,lane)=>scheduler.running===false?'stopped':scheduler.running!==true?'unknown':
    ['http','push','blocked'].includes(scheduler.notificationTransport?.[lane])?scheduler.notificationTransport[lane]:'unknown';
  const receiveModeName={http:'HTTP 轮询',push:'实时消息',blocked:'接收受限',stopped:'后台已停止',unknown:'状态待核验',disabled:'未启用',recovering:'等待实时恢复'};
  const receiveNext=(scheduler,lane,enabled,...dates)=>receiveMode(scheduler,lane)==='http'&&enabled===true?dates.find(Boolean)||0:0;
  const renderNotificationReceive=scheduler=>{
    const transport=scheduler.notificationTransport||{},checks=scheduler.checks||{},target=$('polling-receive-status');
    const summary=$('polling-receive-summary');
    const allDisabled=['dm','replies','mentions'].every(key=>checks[key]?.enabled===false);
    summary.textContent=scheduler.running===false?'后台调度已停止。':scheduler.running!==true?'当前接收状态不可读取。':allDisabled?'自动消息接收已停用；实时消息与 HTTP 轮询都不会自动派发。独立任务和手动读取仍可按权限执行。':transport.recoveryPending?'读取保护结束后优先恢复实时接收；常规 HTTP 轮询暂缓。':(transport.dm==='blocked'||transport.social==='blocked')?'存在接收保护；受限通道不进行 HTTP 降级。':transport.adapterConfigured===false?'当前未接入实时接收来源；符合原权限及预算时使用 HTTP 备用路径。原生私信接收复用当前账号授权。':transport.adapterConfigured===true?'已配置实时消息接收；以下为当前接收保护与通道状态，不代表具体消息已读取。':'实时消息接收配置状态待核验。';
    target.replaceChildren();
    for(const [label,lane,key] of [['私信','dm','dm'],['普通评论回复','social','replies'],['@ 通知','social','mentions']]){
      const mode=receiveMode(scheduler,lane),enabled=checks[key]?.enabled;
      const accountUnavailable=scheduler.readAvailability?.lanes?.[lane==='dm'?'dmUnread':'socialUnread']?.reason==='account-unavailable';
      const display=mode==='stopped'?'stopped':enabled===false?'disabled':transport.recoveryPending?'recovering':mode==='blocked'?mode:enabled!==true||accountUnavailable?'unknown':mode;
      const modeLabel=display==='push'?'备用轮询待机':display==='http'?'HTTP 备用调度':receiveModeName[display];
      const card=node('article');card.dataset.mode=display;
      const next=receiveNext(scheduler,lane,enabled,checks[key]?.nextAt);
      const futureNext=next>Date.now()?next:0;
      const detail=display==='http'?(futureNext?'HTTP 备用轮询 · 下次计数检查 '+pollClock(futureNext):'HTTP 备用轮询 · 等待正常调度'):display==='push'?'实时消息感知中；仅保留必要 HTTP 核对':display==='recovering'?'优先恢复 WebSocket；暂停常规 HTTP 轮询':display==='blocked'?'该来源受限，不进行 HTTP 降级':display==='disabled'?'对应通知开关已关闭；不执行该通道的自动读取':display==='stopped'?'不执行后台接收':'尚无可核验的接收状态';
      card.append(node('strong',label),node('strong',modeLabel,'receive-mode'),node('small',detail));target.append(card);
    }
    $('polling-receive-observed').textContent=transport.observedAt?'最近传输状态观察：'+pollClock(transport.observedAt):'暂无传输状态观察时间。';
    const dmMode=receiveMode(scheduler,'dm');
    $('polling-targeted-mode').textContent=dmMode==='push'?'当前以实时消息接收为主；私信有业务变化才定向核对近期活跃联系人，空闲不定时检查；主人日常补查仅在 HTTP 备用时启用。':dmMode==='blocked'||dmMode==='stopped'||checks.dm?.enabled===false||scheduler.repliesPaused===true?'当前不会派发自动定向补查；以下设置仍保留，待 HTTP 备用路径恢复时使用。':'主人日常补查仅在 HTTP 备用时启用；最近活跃会话允许短时定向核对，不代表高频全量轮询。';
  };
  // All bars use the total configured shared capacity in that time window.
  // A truncated backend diagnostic projection is reconciled with the total,
  // rather than silently hiding dispatches or claiming a separate quota.
  const readBudgetBreakdownRows=(budget,window)=>{
    const total=budget?.[window+'Used'],limit=budget?.[window+'Limit'];
    if(!Number.isSafeInteger(total)||total<0||!Number.isSafeInteger(limit)||limit<=0)return null;
    const rows=(Array.isArray(budget.byKind)?budget.byKind:[]).filter(row=>typeof row?.kind==='string'&&Number.isSafeInteger(row[window])&&row[window]>0)
      .map(row=>({kind:row.kind,count:row[window]}));
    const known=rows.reduce((sum,row)=>sum+row.count,0);
    if(known>total)return null;
    if(total>known)rows.push({kind:null,count:total-known});
    return {limit,total,rows:rows.sort((a,b)=>b.count-a.count)};
  };
  const renderReadBudgetBreakdown=(card,budget,window)=>{
    const labels={'dm-unread':'私信未读计数','social-unread':'互动通知计数','dm-list':'私信会话列表','dm-messages':'私信消息详情',
      'mcp:bili_unread_messages':'主 Session 未读计数','mcp:bili_received_replies':'评论回复详情','mcp:bili_received_at_and_likes':'@ 与点赞详情',
      'public-nickname':'公开昵称','uid-lookup':'昵称查询 UID','cover-metadata':'视频封面资料','cover-image':'视频封面图片',
      'mcp:bili_video_info':'视频资料核验','mcp:bili_search':'公开搜索','mcp:bili_home_recommendations':'首页推荐','mcp:bili_video_comments':'视频评论读取'};
    const panel=node('div','','polling-kind-panel'),data=readBudgetBreakdownRows(budget,window);
    panel.append(node('h5','分类占用明细'));
    card.querySelector('.polling-kind-panel')?.remove();
    card.append(panel);
      if(!data){panel.append(info('当前分类数据未核验'));return}
      if(!data.rows.length){panel.append(info('此窗口暂无已预约读取'));return}
      for(const row of data.rows){
        const item=node('div','','polling-kind-row');
        const label=row.kind===null?'其他／未单列请求':Object.hasOwn(labels,row.kind)?labels[row.kind]:row.kind;
        const ratio=row.count/data.limit,track=node('div','','polling-kind-track'),fill=node('span');
        fill.style.width=Math.min(100,ratio*100)+'%';track.setAttribute('aria-hidden','true');track.append(fill);
        item.append(node('span',label,'polling-kind-label'),track,node('span',row.count+' 次 · '+(ratio*100).toFixed(1)+'%','polling-kind-value'));
        panel.append(item);
      }
  };
  const ordinaryReadInterval=lane=>lane?.state==='deferred'&&Array.isArray(lane.blockers)&&lane.blockers.length>0&&lane.blockers.every(b=>b.source==='endpoint-read-budget'&&['dm-unread-interval','dm-list-interval','social-unread-interval'].includes(b.code));
  const renderPollingBudget=scheduler=>{
    renderNotificationReceive(scheduler);
    const budget=scheduler.readBudget||{},sentinels=scheduler.sentinels||{},privateSentinel=sentinels.private||{},socialSentinel=sentinels.interaction||{},runs=scheduler.checks||{};
    const reasonName={'platform-cooldown':'B站限流保护中','minute-budget':'分钟预算已满','hour-budget':'小时预算已满',
      'account-auth':'登录状态需要重新核验','network-retry':'网络故障恢复等待','platform-recovery':'平台限制后低频恢复',
      'dm-unread-interval':'私信未读最小读取间隔','dm-list-interval':'私信列表最小读取间隔',
      'social-unread-interval':'互动通知最小读取间隔','social-rate-protection':'互动接口保护间隔',
      'scheduler-stopped':'后台调度已停止','not-enabled':'未启用','account-unavailable':'当前账号未核验',
      'read-budget-unavailable':'读取预算状态未知','read-budget-unknown':'读取保护原因待核对',
      'network-unknown':'网络保护原因待核对','receive-protected':'接收保护未解除'};
    const readAvailability=scheduler.readAvailability?.lanes||{};
    const explainLane=(key,label)=>{
      const lane=readAvailability[key];if(!lane)return label+'：状态尚未就绪';
      if(lane.state==='ready')return label+'：本地已知门禁未阻断（非平台成功保证）';
      const reasons=[...new Set((lane.blockers||[]).map(b=>reasonName[b.code]||'限制原因待核对'))];
      const why=lane.state==='deferred'&&reasons.length?reasons.join('、'):reasonName[lane.reason]||'状态未知';
      return label+'：'+why+(lane.retryAt?(ordinaryReadInterval(lane)?' · 最早允许读取 ':' · 已知最早解除 ')+pollClock(lane.retryAt):'')+(ordinaryReadInterval(lane)?'（间隔门禁，非请求失败或调度计划）':'');
    };
    const lastRestriction=(Array.isArray(budget.rateLimitEvents)?budget.rateLimitEvents:[]).at(-1);
    const incidentText=lastRestriction
      ?`\n最近历史限流／验证（非当前冷却状态）：${pollClock(lastRestriction.at)} · 信号 ${String(lastRestriction.signal||'未知').slice(0,35)} · 入口 ${String(lastRestriction.kind||'未知').slice(0,35)}\n限流前 15 分钟已接入门禁 ${Number(lastRestriction.last15Minutes?.total)||0} 次 / 60 分钟 ${Number(lastRestriction.last60Minutes?.total)||0} 次\n15 分钟端点分布：${Object.entries(lastRestriction.last15Minutes?.byKind||{}).map(([kind,n])=>kind+' '+n).join('、')||'无记录'}\n以上是限流时保存的快照，并非 B站所有真实 HTTP 请求。`
      :'\n暂无新版本保存的限流现场快照；升级前的历史无法补录。';
    const nextDm=receiveNext(scheduler,'dm',privateSentinel.enabled,privateSentinel.nextAt,runs.dm?.nextAt);
    const dmInterval=Number(privateSentinel.intervalMinutes)||Number(runs.dm?.intervalMinutes)||Number(budget.dmUnreadIntervalMinutes??budget.dmListIntervalMinutes)||0;
    const adaptiveLevel=Number(budget.dmListRateLevel);
    const adaptiveText=Number.isInteger(adaptiveLevel)&&adaptiveLevel>=0
      ?adaptiveLevel>0?'私信自适应低频：'+adaptiveLevel+' 级 · 当前最小间隔 '+(Number(budget.dmUnreadIntervalMinutes??budget.dmListIntervalMinutes)||'未知')+' 分钟（不是全局冷却）'+(budget.dmListDecayEligibleAt?' · 最早可降级 '+pollClock(budget.dmListDecayEligibleAt)+'，且需成功读取私信列表':' · 最早可降级时间未知')+(budget.dmListLastDecayAt?' · 最近降级 '+pollClock(budget.dmListLastDecayAt):''):'私信自适应：基础档（0 级）'
      :'私信自适应状态未知';
    const nextSocial=receiveNext(scheduler,'social',socialSentinel.enabled,socialSentinel.nextAt,runs.replies?.nextAt);
    $('polling-budget-status').textContent=budget.minuteLimit
      ?`近 1 分钟 ${budget.minuteUsed}/${budget.minuteLimit} · 近 1 小时 ${budget.hourUsed}/${budget.hourLimit}\n${budget.blocked?'⏸ '+(reasonName[scheduler.readAvailability?.global?.reason]||reasonName[budget.reason]||'读取冷却')+'，最早恢复 '+pollClock(budget.retryAt):'✓ 共享额度层未阻断（各通道的最小读取间隔与网络退避另计）'}\n${[explainLane('dmUnread','私信未读'),explainLane('dmList','私信列表'),explainLane('socialUnread','互动未读'),explainLane('replies','评论回复详情读取'),explainLane('mentions','@ 与点赞详情读取')].join('\n')}\n${adaptiveText}\n私信接收：${receiveModeName[receiveMode(scheduler,'dm')]} · HTTP 最小间隔 ${dmInterval||'未知'} 分钟 · 下次 ${pollClock(nextDm)}\n互动接收：${receiveModeName[receiveMode(scheduler,'social')]} · HTTP 基础间隔 ${Number(socialSentinel.configuredIntervalMinutes??socialSentinel.intervalMinutes)||'未知'} 分钟 · 下次 ${pollClock(nextSocial)}${Number(budget.socialSafeUntil)>Number(budget.rateProtection?.observedAt||Date.now())?'\nB站限流后互动通知低频保护至 '+pollClock(budget.socialSafeUntil):''}\n仅显示已接入本地门禁的只读诊断；已知最早解除不代表请求一定成功，也不涉及发送权限。${incidentText}`
      :'尚无请求预算数据';
    const overview=$('polling-overview');
    const signature=JSON.stringify([budget.minuteLimit,budget.minuteUsed,budget.hourLimit,budget.hourUsed,budget.blocked,budget.reason,budget.retryAt,scheduler.readAvailability?.global?.reason,readAvailability,nextDm,nextSocial,budget.byKind]);
    if(pollingOverviewSignature!==signature){
      pollingOverviewSignature=signature;
      for(const child of [...overview.children])if(!child.classList.contains('polling-meter'))child.remove();
      const meter=(key,label,used,limit)=>{
        const valid=Number.isFinite(used)&&used>=0&&Number.isFinite(limit)&&limit>0;
        let card=overview.querySelector('[data-meter="'+key+'"]');
        if(!card){card=node('div','','polling-meter');card.dataset.meter=key;card.append(node('small',label,'muted'),node('strong'));overview.append(card)}
        card.dataset.state=budget.blocked?'blocked':'normal';card.querySelector('strong').textContent=valid?used+' / '+limit:'未知';
        let track=card.querySelector('.polling-meter-track');
        if(valid){if(!track){track=node('div','','polling-meter-track');track.setAttribute('aria-hidden','true');track.append(node('span'));card.append(track)}track.firstChild.style.width=Math.min(100,used/limit*100)+'%'}else track?.remove();
        renderReadBudgetBreakdown(card,budget,key);
      };
      meter('minute','近 1 分钟 · 共享读取额度',budget.minuteUsed,budget.minuteLimit);
      meter('hour','近 1 小时 · 共享读取额度',budget.hourUsed,budget.hourLimit);
      const summary=budget.minuteLimit?budget.blocked?'共享读取受限 · '+(reasonName[scheduler.readAvailability?.global?.reason]||reasonName[budget.reason]||'读取冷却')+' · 最早 '+pollClock(budget.retryAt):'共享额度层未阻断 · 最小读取间隔与网络退避另计':'请求预算尚未核验';
      overview.append(node('p',summary,'polling-summary-line'));
      const lanes=node('div','','polling-lanes');
      for(const [key,label,next] of [['dmUnread','私信未读',nextDm],['dmList','私信列表',0],['socialUnread','互动未读',nextSocial],['replies','评论回复详情读取',0],['mentions','@ 与点赞详情读取',0]]){
        const card=node('div','','polling-lane-card');const lane=readAvailability[key];card.dataset.state=ordinaryReadInterval(lane)?'interval':lane?.state||'unknown';
        card.append(node('strong',label),node('small',lane?.state==='ready'?'本地门禁未阻断':explainLane(key,label).slice(label.length+1)));
        if(next)card.append(node('small','HTTP 下次预计检查 '+pollClock(next)));
        lanes.append(card);
      }
      overview.append(lanes,node('p','仅本机已知状态，不代表平台请求成功；不涉及发送权限。','muted polling-summary-line'));
    }
    return {nextDm,nextSocial};
  };
  const refreshRateFlow=async(scope=navigationScope)=>{
    if(!scope||scope.cancelled||scope.loading||active!=='polling'||document.hidden||rateFlowBusy||rateFlowManualReads)return;
    rateFlowBusy=true;const read=++rateFlowGeneration;
    try{const data=await request('/status?view=settings',undefined,{background:true,pageScope:scope});if(read===rateFlowGeneration&&!scope.cancelled&&active==='polling'){const scheduler=data.interactionSchedulerStatus||{};renderRateFlow(scheduler.readBudget,scheduler);renderPollingBudget(scheduler);renderPollingRecent(scheduler,data.config||{})}}
    catch{if(read===rateFlowGeneration&&!scope.cancelled&&active==='polling'){renderRateFlow(null);renderPollingBudget({});renderPollingRecent({})}}
    finally{rateFlowBusy=false}
  };
  let net01ReadGeneration=0;
  const loadNet01=async(pageScope=navigationScope)=>{
    if(!$('net01-diagnostics-details').open)return;
    const read=++net01ReadGeneration,status=$('net01-diagnostics-status'),content=$('net01-diagnostics-content');
    const current=()=>read===net01ReadGeneration&&!pageScope?.cancelled&&active==='polling';
    pageScope?.onDispose(()=>{if(read===net01ReadGeneration){net01ReadGeneration++;content.hidden=true;status.textContent='展开后读取当前账号的本地诊断。';}});
    status.textContent='正在读取本机诊断…';content.hidden=true;
    for(const id of ['net01-current-windows','net01-before-windows','net01-endpoints'])$(id).replaceChildren();
    try{
      const data=await request('/runtime-net01-diagnostics',undefined,{pageScope});
      if(!current())return;
      const report=data.report,before=data.beforeLatest509;
      if(!report?.windows)throw Error('诊断数据暂不可用');
      const count=n=>Number.isSafeInteger(n)&&n>=0?String(n):'未知';
      const readReasonNames={'startup-baseline':'启动基线','push-notification':'实时消息提示','periodic-reconciliation':'定期一致性核对','http-fallback':'HTTP 备用检查','reconnect-catchup':'重连补偿','manual-contact-check':'手动检查遗漏私信','manual-reconsider':'手动重新考虑','pre-send-verification':'发送前核验','browser-background':'浏览器页面请求','owner-priority-check':'主人优先检查','active-session-check':'活跃会话检查','life-continuation':'Life 续办','post-send-continuation':'送达后续想核验','manual-network-check':'手动连通性检测','owner-conversation-read':'主人授权会话读取','pending-discovery':'既有待核对（原因未记录）','pause-reconciliation':'暂停后补偿','mixed-discovery':'多项核对义务合并','counter-change':'HTTP 计数变化','direct-contact-probe':'其他定向核验','unknown':'未知（旧记录或未接入）'};
      const reasonSummary=rows=>Object.entries(rows||{}).filter(([key])=>Object.hasOwn(readReasonNames,key)).map(([key,value])=>readReasonNames[key]+' '+count(value.attempts)+' 次 / 拦截 '+count(value.localBlocks)).join('；');
      const windowRows=(target,windows)=>{
        $(target).replaceChildren();
        for(const minutes of [1,5,15,60]){
          const row=windows?.[minutes];
          $(target).appendChild(node('span',row?`近 ${minutes} 分钟\n已观测请求 ${count(row.attempts)} · 本地拦截 ${count(row.localBlocks)}\n-509 ${count(row.code509)} · 状态未知 ${count(row.unknownStatus)}\n显式重试 ${count(row.explicitRetries)} · 非重试同目标 ${count(row.sameTargetNonRetry)}\n已观测区间重叠峰值 ${count(row.peakObservedOverlap)}${row.byReadReason?'\n业务来源：'+(reasonSummary(row.byReadReason)||'暂无记录'):''}`:`近 ${minutes} 分钟：未知`));
        }
      };
      status.textContent=(report.earliestObservation?'已观测记录自 '+pollClock(report.earliestObservation):'暂无已观测记录（实际请求未知）')+'；最近 -509：'+(report.last509?pollClock(report.last509.finishedAt):'未记录')+'；统计时间 '+pollClock(report.anchor)+((report.invalidRows||report.unreadableFiles)?'；部分记录不可用（无效行 '+count(report.invalidRows)+'，跳过文件 '+count(report.unreadableFiles)+'）':'');
      const observed=report.lastObservedSuccessByKind||{};
      status.textContent+='\n最近 HTTP 200 且业务码 0（仅已观测记录）：'+[['dm-list','私信列表'],['dm-unread','私信未读'],['dm-messages','私信详情']].map(([kind,label])=>label+' '+(observed[kind]?pollClock(observed[kind]):'未记录')).join('；');
      status.textContent+='\n非重试同目标包含正常周期轮询，不能单凭此数判断重复请求故障。';
      windowRows('net01-current-windows',report.windows);
      $('net01-before-509').hidden=!before?.windows;
      if(before?.windows)windowRows('net01-before-windows',before.windows);
      const endpoints=Object.entries(report.windows[60]?.byEndpoint||{}).sort((a,b)=>(b[1].attempts||0)-(a[1].attempts||0));
      for(const [name,row] of endpoints)$('net01-endpoints').appendChild(node('span',name+'\n已观测 '+count(row.attempts)+' · 本地拦截 '+count(row.localBlocks)+' · -509 '+count(row.code509)+(row.byReadReason?'\n'+reasonSummary(row.byReadReason):'')));
      if(!endpoints.length)$('net01-endpoints').appendChild(node('span','本窗口暂无已观测端点。'));
      content.hidden=false;
    }catch(e){if(current()){status.textContent='诊断暂不可用，请在当前账号核验后刷新。'+String(e?.message||'').slice(0,90);content.hidden=true;}}
  };
  $('net01-diagnostics-details').addEventListener('toggle',()=>{
    if($('net01-diagnostics-details').open&&active==='polling')void loadNet01();
    else{net01ReadGeneration++;$('net01-diagnostics-content').hidden=true;$('net01-diagnostics-status').textContent='展开后读取当前账号的本地诊断。';}
  });
  const renderPollingRecent=(scheduler,c={})=>{
    const target=$('polling-status-list');
    if(typeof scheduler.running!=='boolean'){target.replaceChildren(node('p','最近检查状态暂不可读取。','muted'));return}
    const budget=scheduler.readBudget||{},sentinels=scheduler.sentinels||{},privateSentinel=sentinels.private||{},socialSentinel=sentinels.interaction||{},runs=scheduler.checks||{},fast=scheduler.activeDm||{};
    const nextDm=receiveNext(scheduler,'dm',privateSentinel.enabled,privateSentinel.nextAt,runs.dm?.nextAt),nextSocial=receiveNext(scheduler,'social',socialSentinel.enabled,socialSentinel.nextAt,runs.replies?.nextAt);
    target.replaceChildren();
    const addCard=(title,lines)=>{
      const card=node('article','','settings-section');add(card,node('h4',title));
      for(const line of lines)add(card,node('p',line,'muted'));
      target.appendChild(card);
    };
    const privateUnread=privateSentinel.unread===null||privateSentinel.unread===undefined?'未知':String(Number(privateSentinel.unread)||0);
    addCard('私信未读计数哨兵',[
      `状态：${receiveModeName[receiveMode(scheduler,'dm')]} · ${!privateSentinel.enabled?'未启用':privateSentinel.pending?'发现变化，等待详情核对':'按当前接收模式调度'}`,
      `最近计数检查：${pollClock(privateSentinel.lastCheckedAt)} · 下次预计：${pollClock(nextDm)}`,
      `当前会话未读数（关注/未关注/垃圾箱）：${privateUnread} · 最近详情核对：${pollClock(privateSentinel.lastDetailAt)}`,
      ...(privateSentinel.pending&&Number.isSafeInteger(runs.dmDetails?.lastDetails?.scanRemaining)&&runs.dmDetails.lastDetails.scanRemaining>0?[`最近详情扫描仍有 ${runs.dmDetails.lastDetails.scanRemaining} 个可见会话待核对；按原读取预算继续`]:[]),
      `${privateSentinel.bootstrapped?'已完成安全基线':'尚未完成首次安全基线'} · 一致性核对间隔：${Number(privateSentinel.reconciliationMinutes)||30} 分钟`
    ]);
    const snap=socialSentinel.snapshot||{};
    const socialCounts=snap.mode==='split'
      ?`评论回复 ${snap.replyCount??'未知'} · @ ${snap.atCount??'未知'} · 点赞 ${snap.likeCount??'未知'}`
      :`回复与 @ 合计 ${snap.replyAtTotal??'未知'} · 点赞 ${snap.likeCount??'未知'}（当前接口返回聚合计数）`;
    addCard('互动通知计数哨兵',[
      `状态：${receiveModeName[receiveMode(scheduler,'social')]} · ${!socialSentinel.enabled?'未启用':(socialSentinel.pendingCategories||[]).length?'发现变化，等待详情核对':'按当前接收模式调度'}`,
      `最近计数检查：${pollClock(socialSentinel.lastCheckedAt)} · 下次预计：${pollClock(nextSocial)}`,
      `当前计数：${socialCounts}`,
      `评论回复详情：${pollClock(socialSentinel.lastDetailAt?.replies)} · @/点赞详情：${pollClock(socialSentinel.lastDetailAt?.mentions)}`,
      `待核对类别：${(socialSentinel.pendingCategories||[]).join('、')||'无'} · 一致性核对间隔：${Number(socialSentinel.reconciliationMinutes)||30} 分钟`
    ]);
    addCard('活跃私信快速通道',[
      fast.enabled===undefined?'状态未知':fast.enabled===false||runs.dmFast?.enabled===false?'当前关闭或暂停':receiveMode(scheduler,'dm')==='push'?`实时事件驱动 · 活跃会话 ${Number(fast.activeCount)||0} 个 · 待定向核对 ${Number(scheduler.fastLane?.pendingTargets)||0} 个 · 基础间隔 ${Number(fast.baseIntervalSeconds)||60} 秒`:receiveMode(scheduler,'dm')==='http'?`当前活跃会话：${Number(fast.activeCount)||0} 个 · 基础间隔 ${Number(fast.baseIntervalSeconds)||Number(c.dmActivePollSeconds)||60} 秒 · 当前自适应间隔 ${Number(fast.nextIntervalSeconds)||Number(fast.baseIntervalSeconds)||60} 秒`:'当前不派发定向检查',
      `最近定向检查：${pollClock(fast.lastFastAt)} · 已检查 ${Number(fast.checks)||0} 次`,
      '实时模式有变化才检查已确认活跃联系人，不取消未知来信发现；HTTP 备用时连续无新消息逐步放缓。'
    ]);
    const owner=scheduler.ownerPriority||{};
    addCard('主人私信优先检测',[
      c.dmOwnerPollEnabled===false||!Number(c.dmOwnerUid)?'未启用或尚未配置有效主人':receiveMode(scheduler,'dm')!=='http'?'当前接收模式不派发主人定向检查':!scheduler.running||runs.dmOwner?.enabled!==true?'已配置主人 · 后台调度未启用':owner.enabled?'已配置主人 · 目标间隔 '+owner.intervalSeconds+' 秒':'已配置主人 · 等待安全基线',
      '最近检查：'+pollClock(owner.lastCheckedAt)+' · 已检查 '+(Number(owner.checks)||0)+' 次 · 下次最早 '+pollClock(receiveNext(scheduler,'dm',runs.dmOwner?.enabled,owner.nextAt)),
      '只定向读取主人消息；共享请求预算、账号校验与限流退避仍优先。'
    ]);
    addCard('详情读取与保护',[
      `私信详情待核对：${privateSentinel.pending?'是':'否'} · 会话列表下次允许：${pollClock(budget.dmListNextAt)}`,
      `互动详情待核对：${(socialSentinel.pendingCategories||[]).length?'是':'否'} · B站共享冷却：${budget.blocked?pollClock(budget.retryAt):'当前无全局冷却'}`,
      `无新增通知时按配置核对详情：私信 ${Number(privateSentinel.reconciliationMinutes)||30} 分钟，互动 ${Number(socialSentinel.reconciliationMinutes)||30} 分钟；Life 技术续办及发送前安全复核仍保留。`
    ]);
  };
  const loadPolling=async(pageScope=navigationScope)=>{pageScope?.check();
    const flowRead=++rateFlowGeneration;renderRateFlow(null);renderPollingBudget({});renderPollingRecent({});
    if($('net01-diagnostics-details').open){net01ReadGeneration++;$('net01-diagnostics-content').hidden=true;$('net01-diagnostics-status').textContent='正在核验当前账号…';}
    let data;rateFlowManualReads++;
    try{data=await request('/status?view=settings',undefined,{pageScope})}finally{rateFlowManualReads--}
    const c=data.config||{},scheduler=data.interactionSchedulerStatus||{};
    if(flowRead!==rateFlowGeneration)return;
    renderRateFlow(scheduler.readBudget,scheduler);
    renderPollingBudget(scheduler);
    $('dm-sentinel-minutes').value=String(c.dmSentinelMinutes??10);
    $('social-sentinel-minutes').value=String(c.socialSentinelMinutes??10);
    $('dm-reconciliation-minutes').value=String(c.dmReconciliationMinutes??60);
    $('social-reconciliation-minutes').value=String(c.socialReconciliationMinutes??30);
    $('dm-active-enabled').checked=c.dmActivePollEnabled!==false;
    $('dm-active-seconds').value=String(c.dmActivePollSeconds??60);
    $('dm-owner-poll-enabled').checked=c.dmOwnerPollEnabled!==false;
    $('dm-owner-poll-seconds').value=String(c.dmOwnerPollSeconds??120);
    $('dm-owner-active-seconds').value=String(c.dmOwnerActivePollSeconds??30);
    $('dm-detail-max-sessions').value=String(c.dmDetailMaxSessions??3);
    $('dm-detail-spacing-ms').value=String(c.dmDetailSpacingMs??1500);
    $('dm-active-window').value=String(c.dmActiveWindowSeconds??180);
    showFastLevels();

    renderPollingRecent(scheduler,c);
    void loadBrowserLogin();
    if($('net01-diagnostics-details').open)await loadNet01(pageScope||navigationScope);
  };
  const showFastLevels=()=>{
    const base=Math.max(10,Math.min(60,Number($('dm-active-seconds').value)||60));
    $('dm-fast-levels').textContent=`自适应档位：${base} 秒 → ${base*2} 秒 → ${base*3} 秒（最多 300%）`;
    const owner=Math.max(30,Math.min(300,Number($('dm-owner-active-seconds').value)||30));
    $('dm-owner-fast-levels').textContent='自适应档位：'+[1,2,3].map(n=>owner*n+' 秒').join(' → ');
  };
  for(const id of ['dm-active-seconds','dm-owner-active-seconds','dm-owner-poll-seconds'])$(id).addEventListener('input',showFastLevels);
  $('polling-end-observation').addEventListener('click',()=>run(async()=>{
    const button=$('polling-end-observation');let snapshot;
    try{snapshot=JSON.parse(button.dataset.expected||'null')}catch{}
    if(mobileViewOnly||recoveryPending||!snapshot)return;
    recoveryPending=true;
    try{
      if(!await confirmAction({title:'结束限流后降频',confirmLabel:'确认结束降频',
        description:'仅将当前私信自适应恢复至基础档、结束互动通知观察期。不会提前解除全局强制冷却或独立通道平台风控，不清除历史、额度和发送权限，也不会立即发起 B站请求。平台可能仍有限制，再次限流会重新保护。'})){message('已取消，未修改保护状态。');return;}
      await request('/read-protection/end-observation',{confirm:true,...snapshot});
      message('已结束本地限流后降频；其他门禁仍有效，等待正常调度。');
    }finally{
      recoveryPending=false;
      if(active==='polling'){
        const scope=navigationScope,read=++rateFlowGeneration;
        renderRateFlow(null);
        try{const data=await request('/status?view=settings',undefined,{background:true});if(active==='polling'&&scope===navigationScope&&read===rateFlowGeneration){const scheduler=data.interactionSchedulerStatus||{};renderRateFlow(scheduler.readBudget,scheduler);renderPollingBudget(scheduler);renderPollingRecent(scheduler,data.config||{})}}catch{if(active==='polling'&&scope===navigationScope&&read===rateFlowGeneration){renderRateFlow(null);renderPollingBudget({});renderPollingRecent({})}}
      }
    }
  }));
  $('polling-refresh').addEventListener('click',()=>run(loadPolling));
  $('polling-reload').addEventListener('click',()=>run(loadPolling));
  $('polling-save').addEventListener('click',()=>run(async()=>{
    const payload={
      dmSentinelMinutes:boundedInt('dm-sentinel-minutes',5,120,'私信未读计数间隔'),
      socialSentinelMinutes:boundedInt('social-sentinel-minutes',5,120,'互动未读计数间隔'),
      dmReconciliationMinutes:boundedInt('dm-reconciliation-minutes',30,120,'私信详情一致性核对'),
      socialReconciliationMinutes:boundedInt('social-reconciliation-minutes',30,120,'互动详情一致性核对'),
      dmActivePollEnabled:$('dm-active-enabled').checked,
      dmActivePollSeconds:boundedInt('dm-active-seconds',10,60,'活跃私信检查秒数'),
      dmOwnerPollEnabled:$('dm-owner-poll-enabled').checked,
      dmOwnerPollSeconds:boundedInt('dm-owner-poll-seconds',90,3600,'主人私信检查秒数'),
      dmOwnerActivePollSeconds:boundedInt('dm-owner-active-seconds',30,300,'主人活跃检查秒数'),
      dmDetailMaxSessions:boundedInt('dm-detail-max-sessions',1,12,'每轮私信详情联系人'),
      dmDetailSpacingMs:boundedInt('dm-detail-spacing-ms',500,5000,'详情读取间隔毫秒'),
      dmActiveWindowSeconds:boundedInt('dm-active-window',60,600,'活跃会话时长'),
    };
    const saved=await request('/config',payload);await loadPolling();
    message(localSaveNotice(saved,'HTTP 接收设置已保存；独立一致性核对与推送补偿不受此间隔影响'))
  }));

  // 显式加载内置默认提示词，旧用户已有非空自定义优先。不存在自动覆盖和自动保存。
  const promptEntries=[
    ['persona','personaPrompt','/persona-prompt-default','18000','大肥鱼人设'],
    ['meme-prompt','commentMemePrompt','/comment-meme-prompt-default','4000','AI 选图提示词'],
    ['vision-prompt','visionPrompt','/vision-prompt-default','4000','视觉观察重点'],
    ['lore','characterLore','/character-lore-default','4000','角色背景']
  ];
  const promptDefaults={};
  let friendProfilesDraft={};
  let friendsDirectory=[];
  let selectedOwnerUid='';
  let savedOwnerUid='';
  const uidValid=v=>/^[1-9]\d{0,18}$/.test(String(v||''));
  const friendName=r=>r.name||('UID '+r.uid);
  const normalizeFriends=rows=>{
    const seen=new Set();return rows.filter(r=>r&&uidValid(r.uid)).map(r=>({
      uid:String(r.uid), name:String(r.name||'').replace(/[<>|\r\n]/g,' ').trim().slice(0,40),
      dm:r.dm===true,mention:r.mention===true,atInvite:r.atInvite===true,
      recommend:['dm','mention','both','off'].includes(r.recommend)?r.recommend:
        (r.dm===true?(r.mention===true?'both':'dm'):(r.mention===true?'mention':'off'))
    })).filter(r=>{if(seen.has(r.uid))return false;seen.add(r.uid);return true}).slice(0,120);
  };
  const readNames=text=>String(text||'').split(/[\r\n,，;；]+/).map(x=>x.trim()).filter(Boolean).map(x=>{
    const [left='',right='']=x.split('|').map(v=>v.trim());
    return uidValid(left)?{uid:left,name:right}:uidValid(right)?{uid:right,name:left}:null;
  }).filter(Boolean);
  const importPriorDirectory=c=>{
    let current=[];try{current=JSON.parse(c.friendDirectory||'[]')}catch{}
    const existing=normalizeFriends(Array.isArray(current)?current:[]);
    const map=new Map(existing.map(r=>[r.uid,r]));
    for(const [key,flag] of [['dmWhitelist','dm'],['mentionTargets','mention'],['commentAtWhitelist','atInvite']]){
      for(const item of readNames(c[key])){
        const r=map.get(item.uid)||{uid:item.uid,name:item.name,dm:false,mention:false,atInvite:false,recommend:'off'};
        if(!r.name&&item.name)r.name=item.name;
        if(!r[flag]){
          r[flag]=true;
          if(flag==='dm')r.recommend=r.recommend==='mention'?'both':'dm';
          if(flag==='mention')r.recommend=r.recommend==='dm'?'both':'mention';
        }
        map.set(r.uid,r);
      }
    }
    return normalizeFriends([...map.values()]);
  };
  const drawFriendDirectory=()=>{
    const target=$('friend-directory-editor');target.replaceChildren();
    if(!friendsDirectory.length){target.appendChild(info('还没有好友。请先添加 UID；昵称可留空。'));return}
    // 显示顺序只看唯一授权主人 UID；昵称、画像角色不授予主人权限。
    const displayRows=[...friendsDirectory].sort((a,b)=>Number(b.uid===selectedOwnerUid)-Number(a.uid===selectedOwnerUid));
    for(const row of displayRows){
      const isOwner=!!selectedOwnerUid&&selectedOwnerUid===row.uid;
      const card=node('article','','settings-section friend-directory-card'+(isOwner?' is-owner':''));
      const heading=node('div','','friend-directory-heading');
      const title=node('div','','friend-directory-title');
      add(title,node('strong',friendName(row)+' · UID '+row.uid),node('span',isOwner?(selectedOwnerUid===savedOwnerUid?'👑 唯一授权主人':'👑 主人身份待保存'):'好友','friend-role-tag'));
      add(heading,title, btn('移除',async()=>{
        if(!await confirmAction({title:'请确认操作',description:'移除 UID '+row.uid+' 的名册权限和画像？请点击保存后才正式生效。'}))return;
        friendsDirectory=friendsDirectory.filter(x=>x.uid!==row.uid);
        if(selectedOwnerUid===row.uid)selectedOwnerUid='';
        delete friendProfilesDraft[row.uid];drawFriendDirectory();
      },'danger'));
      card.appendChild(heading);
      card.appendChild(node('p','当前草稿：'+(row.dm?'可私信':'未开放私信')+' · '+({dm:'私信推荐',both:'私信 + 公开 @',mention:'公开 @ 推荐',off:'不主动推荐'}[row.recommend]||'未设置')+' · 修改后须点击下方保存','friend-directory-status'));
      const editor=node('details','','friend-editor');
      editor.appendChild(node('summary',isOwner?'编辑主人资料与权限':'编辑好友资料与权限'));
      card.appendChild(editor);
      const nameWrap=node('div','','fields');const nameL=node('label','昵称备注（不参与权限判断）');const nameInput=node('input');
      nameInput.value=row.name;nameInput.maxLength=40;nameInput.addEventListener('input',()=>{row.name=nameInput.value.trim();heading.querySelector('strong').textContent=friendName(row)+' · UID '+row.uid});
      add(nameWrap,add(node('div'),nameL,nameInput));const editorBody=node('div','','friend-editor-body');editorBody.appendChild(nameWrap);
      const checks=node('div','','friend-role-row');
      const dmWrap=node('label','','checkline');const dmCheck=document.createElement('input');dmCheck.type='checkbox';dmCheck.checked=row.dm;
      dmCheck.addEventListener('change',()=>{row.dm=dmCheck.checked});
      add(dmWrap,dmCheck,node('span','允许与这位好友私信往来（互动与手动发送权限）'));checks.appendChild(dmWrap);
      const channelWrap=node('div');const channelLabel=node('label','主动视频推荐渠道');const channelSelect=node('select');
      for(const [value,label] of [['dm','私信优先（推荐）'],['both','私信 + 公开 @（两项都可用）'],['mention','只在公开视频中 @（可选）'],['off','不主动推荐（仍可聊天和学习偏好）']])channelSelect.add(new Option(label,value));
      channelSelect.value=row.recommend;channelSelect.addEventListener('change',()=>{row.recommend=channelSelect.value;row.mention=['mention','both'].includes(row.recommend)});
      add(channelWrap,channelLabel,channelSelect,node('small','「私信优先」只表示允许使用这个渠道；还须在下方「主动视频兴趣推荐」授权自主分享；任何逐条外发都由鱼鱼决定，且须允许与这位好友私信。','muted'));checks.appendChild(channelWrap);
      const atWrap=node('label','','checkline');const atCheck=document.createElement('input');atCheck.type='checkbox';atCheck.checked=row.atInvite;
      atCheck.addEventListener('change',()=>{row.atInvite=atCheck.checked});
      add(atWrap,atCheck,node('span','授权读取这位好友通过 @ 提出的偏好反馈（不限制接收 @ 的回复）'));checks.appendChild(atWrap);
      editorBody.appendChild(checks);
      const profile=friendProfilesDraft[row.uid]||{};
      const fields=node('div','','fields');
      const makeField=(label,value,onUpdate,multiline=false)=>{
        const wrap=node('div');const lab=node('label',label);const el=node(multiline?'textarea':'input');
        el.value=value||'';el.maxLength=multiline?700:120;if(multiline)el.rows=3;
        el.addEventListener('input',()=>{const v=friendProfilesDraft[row.uid]||{};onUpdate(v,el.value);friendProfilesDraft[row.uid]=v});
        add(wrap,lab,el);return wrap;
      };
      fields.appendChild(makeField('与大肥鱼的关系',profile.relationship,(v,x)=>v.relationship=x));
      const ownerWrap=node('div');const ownerLab=node('label','授权主人（最多一个 UID）','');
      const ownerCheck=document.createElement('input');ownerCheck.type='checkbox';ownerCheck.checked=selectedOwnerUid===row.uid;
      ownerCheck.addEventListener('change',async()=>{
        if(ownerCheck.checked&&selectedOwnerUid&&selectedOwnerUid!==row.uid){
          if(!await confirmAction({title:'请确认操作',description:'切换授权主人将撤销原 UID '+selectedOwnerUid+' 的主人私信及公开评论 Agent 权限。确定切换到 '+row.uid+' 吗？'})){ownerCheck.checked=false;return}
        }
        selectedOwnerUid=ownerCheck.checked?row.uid:'';
        drawFriendDirectory();
      });
      add(ownerWrap,ownerLab,add(node('label','设为唯一授权主人（控制主人私信及评论 Agent）','checkline'),ownerCheck),node('small','勾选并保存：授予此 UID 主人身份；取消并保存：撤销主人身份。点赞、发布评论等写操作仍须单独授权。','muted'));fields.appendChild(ownerWrap);
      fields.appendChild(makeField('性格爱好',profile.personalityInterests||[profile.personality,profile.interests].filter(Boolean).join('；'),(v,x)=>v.personalityInterests=x,true));
      editorBody.appendChild(fields);
      const peers=node('div','','settings-section');add(peers,node('h4','与其他白名单用户的关系'),info('选一位 UID，填入这位好友与对方的关系；不能选择自己。'));
      const peerRows=Array.isArray(profile.peerRelationships)?profile.peerRelationships:[];
      const makePeer=(peer)=>{
        const line=node('div','','peer-line');const select=node('select');
        add(select, new Option('选择好友',''));
        for(const r of friendsDirectory.filter(x=>x.uid!==row.uid))add(select,new Option(friendName(r)+' · '+r.uid,r.uid));
        select.value=peer.uid||'';const description=node('input');description.placeholder='这两位是什么关系';description.maxLength=120;description.value=peer.relationship||'';
        const rm=btn('移除关系',async()=>{line.remove()});
        add(line,select,description,rm);peers.appendChild(line);
        // Persist draft from live editor in a safe, deterministic way.
        line.dataset.peer='1';line.dataset.forUid=row.uid;
        select.addEventListener('change',syncPeers);description.addEventListener('input',syncPeers);rm.addEventListener('click',syncPeers);
      };
      const syncPeers=()=>{const links=[...peers.querySelectorAll('.peer-line')].map(l=>({uid:l.querySelector('select')?.value||'',relationship:l.querySelector('input')?.value.trim()||''})).filter(x=>x.uid&&x.relationship&&x.uid!==row.uid);friendProfilesDraft[row.uid]={...(friendProfilesDraft[row.uid]||{}),peerRelationships:links}};
      for(const peer of peerRows)makePeer(peer);
      add(peers,btn('添加一项好友关系',async()=>{makePeer({uid:'',relationship:''})}));editorBody.appendChild(peers);editor.appendChild(editorBody);
      target.appendChild(card);
    }
  };
  const loadFriendLearning=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/friend-learning',undefined, {pageScope});
    const target=$('friend-learning-list');target.replaceChildren();
    const rows=data.rows||[];
    $('friend-learning-status').textContent=rows.length+' 位白名单好友有明确兴趣线索（不会收集非白名单用户）';
    for(const friend of rows){
      const card=node('article','','record');
      add(card,node('strong','UID '+friend.uid),info((friend.interests||[]).map(x=>({tentative:'待确认',cooling:'较久未提及','changed-recently':'近期表达有变化','observed-repeated':'多次明确提到'}[x.status]||'观察中')+(x.directRequest?' · 明确请求多推荐':'')+' · '+(x.stance==='uncertain'?'兴趣减弱／待确认':x.stance==='like'?'喜欢':'不喜欢')+'「'+x.topic+'」'+(x.support180!==undefined?'（近半年 '+x.support180+' 次）':'')).join('；')+(friend.rejectedVideos?'；明确拒绝重复推荐的 BV：'+friend.rejectedVideos+' 条':'')+(friend.contactOptOuts?.length?'；明确拒绝的联系渠道：'+friend.contactOptOuts.map(x=>x==='mention'?'公开 @':'私信').join('、') :'')+(friend.recommendationConsent==='off'?'；已明确拒绝所有主动视频推荐':'')));
      add(card,btn('清除这个 UID 的兴趣学习',async()=>{
        if(!await confirmAction({title:'请确认操作',description:'确定清空 UID '+friend.uid+' 的后天兴趣观察？原始好友画像不变。'}))return;
        await request('/friend-learning/clear',{uid:friend.uid,confirm:'CLEAR_FRIEND_OBSERVATIONS'});
        await loadFriendLearning();message('已清理该好友兴趣观察');
      },'danger'));
      target.appendChild(card);
    }
    if(!target.children.length)target.append(info('暂无观察。仅当白名单好友自己在私信或评论里明确说出兴趣，才会产生线索。'));
  };
  // Person-scoped, lazy review. One platform-local ID per card; never merge
  // identities by nickname or similarity. No need to maintain a manual profile.
  const loadPersonPortrait=async(row,container)=>{
    const uid=String(row.platformUserId||row.uid||'');
    if(row.platform!=='bilibili'){
      container.replaceChildren(info('此平台尚未接入真实关系与画像数据，不会虚构联系人。'));return;
    }
    const data=await request('/friend-portrait?'+new URLSearchParams({platform:'bilibili',uid}));
    const profile=data.profile||{},items=profile.items||[];
    container.replaceChildren();
    const depth=profile.depth||{};
    add(container,node('h4','🐟 交流画像 · '+(depth.label||'相遇摘要')),
      info('身份：哔哩哔哩 · UID '+uid+' · 独立于其他平台账号'),
      info(depth.note||'仅使用可核实的互动证据。此处不会推断性格、授予发送权限或合并平台账号。'));
    if(!items.length){container.append(info('尚无可用的明确交流偏好与边界证据；鱼鱼不会根据互动次数猜测这个人的性格。'));return}
    add(container,info('已保存 '+items.length+' 条可撤回线索；当前阶段用于模型的最多 '+(depth.cap||0)+' 条。只在合法渠道使用；私信线索不会进入公开回复。'));
    for(const item of items){
      const line=node('div','','toolbar');
      add(line,info(item.value+' · '+(item.scope==='public'?'公开表达':'仅私信／主人纠正')+' · '+new Date(item.at).toLocaleDateString()));
      add(line,btn('撤回错误线索',async()=>{
        if(!await confirmAction({title:'请确认操作',description:'确定撤回这条由 UID '+uid+' 产生的交流线索？'}))return;
        await request('/friend-portrait',{action:'retract',uid,evidenceId:item.id,confirm:'REVIEW_FRIEND_PORTRAIT'});
        await loadPersonPortrait(row,container);message('已撤回错误证据');
      },'danger'));
      container.append(line);
    }
    const review=node('details','','inset');review.appendChild(node('summary','可选：纠错与遗忘（不影响对外授权）'));
    const select=node('select');
    for(const [code,label] of [
      ['style:brief','喜欢简短回复'],['style:detailed','喜欢详细解释'],['style:gentle','希望温和交流'],
      ['style:ask-first','先问清楚再解释'],['style:no-spoilers','不希望剧透'],
      ['boundary:no-followup','不主动追问或延迟补充'],['boundary:no-public-mention','不希望公开被 @'],['boundary:no-dm','不希望被主动私信']]){
      const option=node('option',label);option.value=code;select.append(option);
    }
    const actions=node('div','','toolbar');actions.append(select);
    add(actions,btn('标注人工纠正',async()=>{
      if(!await confirmAction({title:'请确认操作',description:'确认写入主人纠正？只有已核实的同一平台联系人可操作，且不会增加外发权限。'}))return;
      await request('/friend-portrait',{action:'correct',uid,code:select.value,confirm:'REVIEW_FRIEND_PORTRAIT'});
      await loadPersonPortrait(row,container);message('已标注纠正');
    }));
    add(actions,btn('清空此人的交流画像',async()=>{
      if(!await confirmAction({title:'请确认操作',description:'永久清空哔哩哔哩 UID '+uid+' 的所有交流画像证据？不影响关系统计和发送权限。'}))return;
      await request('/friend-portrait',{action:'clear',uid,confirm:'REVIEW_FRIEND_PORTRAIT'});
      await loadPersonPortrait(row,container);message('已清空此平台身份的交流画像');
    },'danger'));
    review.append(actions);container.append(review);
    if(mobileViewOnly)for(const control of container.querySelectorAll('button,select')){
      control.disabled=true;control.title=mobileDesktopHint;
    }
  };
  const loadDev5Social=async(pageScope=null)=>{pageScope?.check();
    const r=await request('/dev5-social',undefined, {pageScope}),target=$('social-dev5-records');target.replaceChildren();
    const rows=r.social?.items||[];
    $('social-dev5-status').textContent=`社交事件待补偿 ${r.socialEvents?.pending||0} 条 · 候选意愿 ${rows.filter(x=>x.status==='candidate').length} 条 · 陌生灵感 ${r.social?.inspirations?.join('、')||'无'} · 主人评论最近 ${r.ownerComment?.recent?.length||0} 条`;
    for(const x of rows.slice(0,15)){
      const name=x.kind==='friend-invitation'?'好友只读邀请':'陌生人临时灵感';
      add(target,node('div',`${name} · ${x.status} · ${x.bvid||x.topics?.join('、')||''} · ${new Date(x.at).toLocaleString()}`,'record'));
    }
    if(!rows.length)target.append(info('尚无新意愿；首次监听会跳过旧通知。'));
    const last=r.ownerComment?.recent?.at(-1);
    $('owner-comment-agent-status').textContent=last?`最近：${last.type} · ${last.status} · ${last.replyStatus||'无公开回执'}`:'尚无主人评论动作记录。';
  };
  $('social-dev5-refresh').addEventListener('click',()=>run(loadDev5Social));
  $('social-dev5-save').addEventListener('click',()=>run(async()=>{
    const patch={strangerInspirationEnabled:$('social-stranger-inspiration').checked,socialInvitationEnabled:$('social-friend-invitations').checked,socialInvitationAutoInspectEnabled:$('social-invitation-auto').checked};
    await request('/config',patch);const current=(await request('/config')).config||{};
    if(Object.keys(patch).some(k=>patch[k]!==current[k]))throw Error('社会认知权限回读与保存不一致');
    await loadDev5Social();message('dev.5 社会认知权限已保存并校验');
  }));
  $('friend-learning-refresh').addEventListener('click',()=>run(loadFriendLearning));
  const checkPersonaCard=()=>{
    const el=$('persona-text'),text=String(el.value||''),notes=[];
    if(!text.trim())notes.push('为空时采用内置人设');
    if(text.length>8000)notes.push('超过 8000 字：聊天/视频主提示词只采用前 8000 字，其余段落可能不会生效，请精简或把重要设定前置');
    if(text.length>=18000)notes.push('已达到保存上限 18000 字');
    if(/send_message|replyToMessageId|send_poke|web_search|web_fetch|SillyTavern|QQ\s*群/.test(text))notes.push('包含外部平台/工具指令：本插件只作为人设风格文本使用，不会提供这些工具或放宽安全授权');
    $('persona-compat-status').textContent=notes.length?notes.join('；'):'长度符合当前提示词预算，可用于人设风格；实际工具和安全规则仍由插件控制';
  };
  $('persona-text').addEventListener('input',checkPersonaCard);
  const loadPersona=async(pageScope=null)=>{pageScope?.check();
    const [config,...defaults]=await Promise.all([request('/config',undefined, {pageScope}),...promptEntries.map(x=>request(x[2],undefined, {pageScope}))]);
    const c=config.config||{};
    for(let i=0;i<promptEntries.length;i++){
      const [id,key]=promptEntries[i];const d=promptDefaults[key]=String(defaults[i].prompt||'');
      $(id+'-text').value=String(c[key]||d);
      $(id+'-status').textContent=String(c[key]||'').trim()?'已自定义':'内置默认';
    }
    checkPersonaCard();
  };
  const loadSocialFriends=async(pageScope=null)=>{pageScope?.check();
    const c=(await request('/config',undefined, {pageScope})).config||{};
    $('friends-mode').value=['ai','ai_select','off','always'].includes(c.mentionMode)?c.mentionMode:'ai_select';
    $('friend-at-feedback-enabled').checked=c.friendAtFeedbackEnabled===true;
    $('social-stranger-inspiration').checked=c.strangerInspirationEnabled===true;
    $('social-friend-invitations').checked=c.socialInvitationEnabled===true;
    $('social-invitation-auto').checked=c.socialInvitationAutoInspectEnabled===true;
    friendsDirectory=importPriorDirectory(c);
    savedOwnerUid=String(c.dmOwnerUid||'');
    selectedOwnerUid=friendsDirectory.some(r=>r.uid===savedOwnerUid)?savedOwnerUid:'';
    $('friend-owner-status').textContent=selectedOwnerUid?'当前授权主人 UID：'+selectedOwnerUid:'当前没有名册内的授权主人'+(savedOwnerUid?'（旧授权 UID '+savedOwnerUid+' 不在名册；保存时会要求确认撤销或重新勾选）':'')+'。';
    try{friendProfilesDraft=JSON.parse(c.mentionProfiles||'{}');if(!friendProfilesDraft||Array.isArray(friendProfilesDraft)||typeof friendProfilesDraft!=='object')friendProfilesDraft={}}catch{pageScope?.check();friendProfilesDraft={}}
    // Import old profile names by a one-off display-name match. Afterwards only UID keys are saved.
    for(const r of friendsDirectory){if(!friendProfilesDraft[r.uid]&&friendProfilesDraft[r.name])friendProfilesDraft[r.uid]=friendProfilesDraft[r.name]}
    drawFriendDirectory();
    await Promise.all([loadFriendLearning(pageScope),loadDev5Social(pageScope)]);
  };
  const saveFriends=async()=>{
    friendsDirectory=normalizeFriends(friendsDirectory);
    for(const r of friendsDirectory){
      r.mention=['mention','both'].includes(r.recommend);
      if(['dm','both'].includes(r.recommend)&&!r.dm)throw Error('UID '+r.uid+' 使用私信推荐渠道，但尚未允许私信往来');
    }
    if(friendsDirectory.filter(r=>r.mention).length>8)throw Error('可公开 @ 的好友最多 8 位，请调整他们的推荐渠道');
    const names=r=>r.uid+(r.name?'|'+r.name:'');
    const targets=friendsDirectory.filter(r=>r.mention).map(names).join('\n');
    const dm=friendsDirectory.filter(r=>r.dm).map(names).join('\n');
    const invite=friendsDirectory.filter(r=>r.atInvite).map(names).join('\n');
    if(selectedOwnerUid&&!friendsDirectory.some(r=>r.uid===selectedOwnerUid))throw Error('授权主人 UID 不在好友名册中');
    if(selectedOwnerUid!==savedOwnerUid&&!await confirmAction({title:'请确认操作',description:selectedOwnerUid?'确认将唯一授权主人变更为 UID '+selectedOwnerUid+'？原主人权限将立即撤销。':'确认撤销当前主人 UID 的所有主人私信及公开评论 Agent 操作权限？'}))return;
    const selected={};for(const r of friendsDirectory){const p={...(friendProfilesDraft[r.uid]||{})};p.role=r.uid===selectedOwnerUid?'owner':'friend';selected[r.uid]=p}
    const payload={friendDirectory:JSON.stringify(friendsDirectory),mentionProfiles:JSON.stringify(selected),dmOwnerUid:selectedOwnerUid?Number(selectedOwnerUid):0,mentionMode:$('friends-mode').value,friendAtFeedbackEnabled:$('friend-at-feedback-enabled').checked,mentionTargets:targets,dmWhitelist:dm,commentAtWhitelist:invite,
      clear:[...(!targets?['mentionTargets']:[]),...(!dm?['dmWhitelist']:[]),...(!invite?['commentAtWhitelist']:[])]};
    const saved=await request('/config',payload);
    const readBack=(await request('/config')).config||{};
    if(String(readBack.dmOwnerUid||'')!==selectedOwnerUid)throw Error('主人 UID 保存后回读不一致，请不要发送操作指令');
    await loadSocialFriends();message(localSaveNotice(saved,'好友互动名册、推荐渠道、@ 意愿监听及画像已保存'));
  };
  $('friend-add').addEventListener('click',()=>run(async()=>{
    const uid=$('friend-new-uid').value.trim();if(!uidValid(uid))throw Error('请输入有效的纯数字 UID');
    if(friendsDirectory.some(r=>r.uid===uid))throw Error('这个 UID 已存在，可直接编辑该条');
    if(friendsDirectory.length>=120)throw Error('好友名册最多 120 人');
    friendsDirectory.push({uid,name:$('friend-new-name').value.trim(),dm:true,mention:false,atInvite:true,recommend:'dm'});
    $('friend-new-uid').value='';$('friend-new-name').value='';drawFriendDirectory();message('已加入草稿，勾选权限后点击保存');
  }));
  $('friend-save-all').addEventListener('click',()=>run(saveFriends));
  for(const [id,key,,,label] of promptEntries){
    $(id+'-save').addEventListener('click',()=>run(async()=>{
      const text=$(id+'-text').value.trim();if(!text)throw Error(label+'不能为空；需要默认规则，请点击「恢复默认」');
      const isDefault=text===promptDefaults[key];
      const saved=await request('/config',{[key]:isDefault?'':text,clear:isDefault?[key]:[]});
      $(id+'-status').textContent=isDefault?'内置默认':'已自定义';
      message(localSaveNotice(saved,label+'已保存'));
    }));
    $(id+'-reset').addEventListener('click',()=>run(async()=>{
      if(!await confirmAction({title:'请确认操作',description:'恢复「'+label+'」为官方默认？当前自定义内容将清除。'}))return;
      const saved=await request('/config',{[key]:'',clear:[key]});
      $(id+'-text').value=promptDefaults[key]||'';
      $(id+'-status').textContent='内置默认';
      message(localSaveNotice(saved,label+'已恢复默认'));
    }));
  }
  $('persona-refresh').addEventListener('click',()=>run(loadPersona));

  const localDay=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
  const safeVideoLink=(bvid)=>{const bv=/^BV[0-9A-Za-z]{10}$/.test(String(bvid||''))?String(bvid):'';const a=node('a',bv||'打开视频');a.href='https://www.bilibili.com/video/'+encodeURIComponent(bv);a.target='_blank';a.rel='noopener noreferrer';return a};
  // B站 webpage deep links are best-effort: the site decides whether to expand and scroll.
  // Never confuse a nested comment's immediate parent (targetId) with its real root.
  const commentCoordinates=(c)=>{
    const bv=/^BV[0-9A-Za-z]{10}$/.test(String(c?.bvid||''))?String(c.bvid):'';
    const rid=/^[1-9]\d{0,29}$/.test(String(c?.rpid||''))?String(c.rpid):'';
    const rawRoot=/^[1-9]\d{0,29}$/.test(String(c?.root||''))?String(c.root):'';
    const fromNotice=/^[1-9]\d{0,29}$/.test(String(c?.locationRoot||''))?String(c.locationRoot):'';
    const kind=c?.kind==='reply'?'reply':'top';
    const root=fromNotice||(kind==='top'?rid:rawRoot);
    const confidence=fromNotice?'通知原始根评论ID':kind==='top'?'顶层评论ID':root?'历史记录推定的根评论ID':'无根评论ID';
    return {bv,rid,root,kind,confidence,precise:!!(bv&&rid&&root)};
  };
  const safeCommentLink=(c)=>{
    const x=commentCoordinates(c);
    const bv=x.bv;const videoLabel=bv||'视频 ID 未记录';
    const a=node('a',videoLabel);
    const base=x.bv?'https://www.bilibili.com/video/'+encodeURIComponent(x.bv)+'/':'https://www.bilibili.com/';
    if(x.precise){
      const params=new URLSearchParams({comment_on:'1',comment_root_id:x.root});
      if(x.kind==='reply'&&x.root!==x.rid)params.set('comment_secondary_id',x.rid);
      a.href=base+'?'+params.toString()+'#reply'+encodeURIComponent(x.rid);
    }else a.href=base;
    a.target='_blank';a.rel='noopener noreferrer';
    a.title=x.precise?'点击定位具体评论 · rpid '+x.rid+' · '+x.confidence+'；B站网页可能不自动滚动':
      '缺少可靠根评论 ID，仅打开视频；可查看卡片内已保存的原文与评论 ID';
    return a;
  };
  const reasonLabel=(x)=>({ai_declined:'AI 决定不 @',ai_selected_no_names:'AI 想 @，但未选中名单内好友',no_mention_targets:'没有配置 @ 名单',mention_disabled:'@ 策略已关闭',mentioned_text_only_missing_uid:'缺少有效 UID',mention_requested:'已按设置尝试 @',reply_no_group_mentions:'后台回复不群发 @'}[x]||x||'未提供原因');
  const dynamicStatusLabel=(x)=>({api_accepted_unverified:'B站接口接受（公开状态未核实）',ai_skipped:'AI 选择不同步',disabled:'同步开关关闭',blocked_by_setting:'被用户设置阻止',receipt_unverified:'评论回执不完整，无法安全同步',daily_limit:'达到每日动态上限',already_attempted:'同 BV 今日已尝试',reservation_failed_no_publish:'额度锁失败，未发布',comment_receipt_unverified_no_publish:'评论回执不完整，未发布',uncertain_no_retry:'发送结果不确定，不重试',failed:'动态接口失败',paused:'插件已暂停',not_requested:'未选择同步',comment_failed:'评论失败',not_applicable:'不适用于楼中楼回复'}[x]||x||'状态未知');
  const diagFields=[['diag-mention-enabled','diagMentionEnabled'],['diag-dynamic-enabled','diagDynamicEnabled'],['diag-vision-enabled','diagVisionEnabled'],['diag-meme-enabled','diagMemeEnabled'],['diag-at-invite-enabled','diagAtInviteEnabled'],['diag-reply-inbox-enabled','diagReplyInboxEnabled']];
  $('diag-save').addEventListener('click',()=>run(async()=>{
    const patch={};for(const [id,key] of diagFields)patch[key]=$(id).checked;
    const saved=await request('/config',patch);
    message(localSaveNotice(saved,'诊断开关已保存，后续任务按新开关记录；历史日志保留'));
  }));
  const loadDiscussionDiagnostics=async()=>{
    const summary=$('discussion-read-summary'),list=$('discussion-read-list');
    try{
      const data=await request('/video-discussion-diagnostics');
      list.replaceChildren();
      if(!data.accountReady){summary.textContent=data.hint||'当前 B站账号未就绪';return}
      const x=data.summary||{};
      summary.textContent=`最近 ${data.days} 天 · 成功读评论区 ${x.readLists||0} 次（成功但空评论 ${x.emptyLists||0} 次） · 列表失败/部分失败 ${x.failedLists||0} 次 · 成功读楼中楼 ${x.readThreads||0} 次 · 楼中楼失败 ${x.failedThreads||0} 次 · 临时感受 ${x.provisionalNotes||0} 条 · 感受保存被拒 ${x.noteRejections||0} 次 · 写日报时未附感受 ${x.noteNotProvided||0} 条`;
      if(data.truncated||data.unreadable)add(list,info('部分历史文件过大或无法读取；统计可能不完整，请检查本地日志。'));
      for(const e of (data.events||[])){
        const card=node('div','','record');const head=node('div');
        const type=e.kind==='comment_list_read'?'评论列表':e.kind==='comment_thread_read'?'楼中楼':e.kind==='provisional_note_rejected'?'感受保存请求':e.kind==='provisional_note_not_provided'?'日报未附感受':'鱼鱼的暂时感受';
        const result=e.kind==='provisional_fish_reaction'?'主观记录（非事实）':e.kind==='provisional_note_rejected'?'被拒绝（未保存）':e.kind==='provisional_note_not_provided'?'无主观记录':e.status==='read'?(e.count===0?'成功读取 · 0条':'成功读取 · '+e.count+'条'):(e.status==='partial_failure'?'部分失败':'读取失败');
        add(head,safeVideoLink(e.bvid),node('span',' · '+type+' · '+result));
        add(card,head,info(formatLocalTime(e.at)+(e.root?' · 根评论 ID '+e.root:'')));
        if(e.kind==='provisional_note_not_provided')add(card,info('本轮成功读取此 BV 后，日报工具没有附带主观感受。这不是鱼鱼明确表示没有感受；之后仍可能单独保存。'));
        if(e.kind==='provisional_note_rejected'){
          const descriptions={duplicate:'这轮同一视频已有感受',missing_read:'缺少本轮成功读取证据',invalid_reaction:'反应类别无效',invalid_question:'疑问不符合脱敏或长度要求',write_failed:'本地文件写入失败'};
          add(card,info('实际调用了保存工具，但未成功登记：'+(descriptions[e.reason]||'未分类原因')+'。此记录不包含模型传入的疑问或私人数据。'));
        }
        if(e.kind==='provisional_fish_reaction'){
          const label={curious:'好奇',amused:'觉得有趣',skeptical:'存疑',neutral:'平静',none:'没有特别感受'}[e.reaction]||'未分类';
          add(card,info('鱼鱼当时自述：'+label+'；这是临时主观反馈，不是长期记忆、外部事实或社交行为。'));
          if(e.question)add(card,node('div','当时的疑问：'+e.question,'preview'));
        }
        list.appendChild(card);
      }
      if(!list.children.length)add(list,info('近 7 天没有当前账号的阅读记录。不能据此判定“模型决定不看”；请先确认视频 Agent 真正跑过一轮。'));
      add(list,info(data.hint||''));
    }catch(e){summary.textContent='阅读记录暂不可用：'+String(e.message||e);list.replaceChildren(info('请确认插件后端与管理页面均已更新到包含验收入口的版本，并完全重启 DSH。'))}
  };
  $('discussion-read-refresh').addEventListener('click',()=>run(loadDiscussionDiagnostics));
  let developmentSocialPending=false,developmentSocialRevision=0,developmentSocialLast=null;
  const renderDevelopmentSocial=state=>{
    developmentSocialLast=state;
    const active=state?.active===true,disabled=mobileViewOnly||developmentSocialPending||state?.busy===true;
    const control=(id,off)=>{const el=$(id);el.disabled=off;el.dataset.readinessDisabled=String(off);};
    control('dev-social-start',disabled||active);control('dev-social-stop',disabled||!active);control('dev-social-inject',disabled||!active);
    for(const el of $('dev-social-faults').querySelectorAll('button')){el.disabled=disabled||!active;el.dataset.readinessDisabled=String(el.disabled);}
    const r=state?.report||{};
    $('dev-social-status').textContent=active?'独立模拟运行中 · '+(r.mode==='push'?'模拟推送':r.mode==='http'?'模拟 HTTP 备用':r.mode||'准备中')+' · '+(r.repliesPaused?'回复暂停':'回复可处理')+' · '+(r.dmSendRestricted?'模拟私信发送受限':'模拟私信发送未受限'):'独立模拟未启动';
    const list=(id,rows,format)=>{const dest=$(id);dest.replaceChildren();for(const row of rows)dest.append(node('div',format(row),'preview'));if(!rows.length)dest.append(node('p','暂无记录','muted'));};
    list('dev-social-inbox',r.received||[],x=>({dm:'私信',comment:'评论',at:'@'}[x.kind]||x.kind)+' · '+x.text);
    list('dev-social-decisions',r.decisions||[],x=>x.kind+' · '+JSON.stringify(x.result));
    list('dev-social-outbox',[...(r.confirmed||[]).map(text=>({text,kind:'私信'})),...(r.commentConfirmed||[])],x=>'模拟确认 · '+x.text);
  };
  const loadDevelopmentSocial=async()=>{
    if(mobileViewOnly){$('development-social-workbench').hidden=true;return;}
    if(developmentSocialPending)return;
    const revision=++developmentSocialRevision;
    try{const state=await request('/runtime-development-social',undefined,{background:true});if(revision===developmentSocialRevision&&!developmentSocialPending)renderDevelopmentSocial(state);}
    catch{if(revision===developmentSocialRevision&&!developmentSocialPending)$('dev-social-status').textContent='工作台状态暂不可读取';}
  };
  const developmentSocialAction=async body=>{
    if(developmentSocialPending||mobileViewOnly)return;
    developmentSocialPending=true;developmentSocialRevision++;
    renderDevelopmentSocial(developmentSocialLast);
    $('dev-social-status').textContent='模拟操作处理中，等待结算…';
    try{const state=await request('/runtime-development-social',body);developmentSocialPending=false;renderDevelopmentSocial(state);}
    finally{developmentSocialPending=false;await loadDevelopmentSocial();}
  };
  $('dev-social-start').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'启动独立模拟测试？',description:'使用当前互动模型，产生真实模型消耗。仅工作台收发是模拟的，不改变真实 Life 及真实外发权限。',confirmLabel:'确认启动'}))return;
    await developmentSocialAction({action:'start',confirmModelUse:true});
  }));
  $('dev-social-stop').addEventListener('click',()=>run(()=>developmentSocialAction({action:'stop'})));
  $('dev-social-refresh').addEventListener('click',()=>run(loadDevelopmentSocial));
  $('dev-social-inject').addEventListener('click',()=>run(async()=>{const field=$('dev-social-message');await developmentSocialAction({action:$('dev-social-kind').value,text:field.value});field.value='';}));
  for(const el of $('dev-social-faults').querySelectorAll('button'))el.addEventListener('click',()=>run(()=>developmentSocialAction({action:el.dataset.devSocialAction})));
  const loadDiagnostics=async(pageScope=null)=>{pageScope?.check();
    void loadDevelopmentSocial();
    await refreshVideoDebug(undefined,pageScope);
    await loadLifeDecisionTraces(pageScope);
    // Existing published-comment ledger only: no additional B站 reads or AI calls.
    const [m,im,vi,config,status,receipts]=await Promise.all([request('/mention-diagnostics',undefined, {pageScope}),request('/meme-diagnostics',undefined, {pageScope}),request('/vision-diagnostics',undefined, {pageScope}),request('/config',undefined, {pageScope}),request('/status?view=settings',undefined, {pageScope}),request('/recent-comments?limit=200',undefined, {pageScope}).catch(()=>((pageScope?.check(),{rows:[]})))]);
    // 仅保留底层诊断路由供开发工具使用，普通运行诊断页不主动请求。
    const exactReceipts=new Map((receipts.rows||[]).filter(r=>r.rpid&&r.bvid).map(r=>[r.bvid+':'+r.rpid,r]));
    const hydrateDiag=(x)=>{
      const rec=exactReceipts.get(String(x.bvid||'')+':'+String(x.rpid||''));
      if(!rec)return x;
      return {...x, root:x.root&&x.root!=='0'?x.root:(rec.root||x.root),kind:x.kind||rec.kind,
        content:x.content||rec.snippet||'',contentFromReceipt:!x.content&&!!rec.snippet};
    };
    const addDiagContext=(card,x)=>{
      if(x.content)add(card,node('div',(x.contentFromReceipt?'已有判重账本节选：':'这条评论（本地记录）：')+String(x.content),'preview'));
      else add(card,info('这条诊断未保存评论正文；旧记录无法无成本补出原文。'));
      const c=commentCoordinates(x);
      if(c.precise){
        add(card,info('评论定位 ID：root '+c.root+' · rpid '+c.rid+'（B站网页不保证自动滚动）'));
        add(card,btn('复制评论 ID',()=>{navigator.clipboard?.writeText?.('BV='+c.bv+' root='+c.root+' rpid='+c.rid);message('已请求复制定位 ID')}));
      }else add(card,info('本条缺少可靠评论 ID，BV 链接仅打开视频，无法精准跳转。'));
    };
    for(const [id,key] of diagFields)$(id).checked=config.config?.[key]!==false;
    $('mention-summary').textContent=`${m.day||localDay()} · 已发表评论 ${m.total||0} 条 · 尝试 @ ${m.attempted||0} 条 · 未 @ ${m.notMentioned||0} 条 · 失败 ${m.failed||0} 条`;
    $('mention-list').replaceChildren();
    for(const raw of (m.recent||[]).slice(0,12)){
      const x=hydrateDiag(raw);
      const card=node('div','','record');const top=node('div');add(top,(x.rpid?safeCommentLink(x):safeVideoLink(x.bvid)),node('span',' · '+(x.kind==='reply'?'楼中楼':'顶层')+' · '+(x.success?(x.mention_attempted?'尝试 @':'未 @'):'发送失败')));
      add(card,top,info((x.time||'')+' · '+reasonLabel(x.reason)+(x.mention_delivery?' · '+x.mention_delivery:'')));
      addDiagContext(card,x);
      if(x.success&&x.reason==='ai_declined'&&x.ai_reason)add(card,info('AI说明：'+x.ai_reason));
      $('mention-list').appendChild(card);
    }
    if(!$('mention-list').children.length)$('mention-list').append(info('今天还没有 @ 诊断记录。'));
    const dy=m.dynamic||{};
    $('dynamic-summary').textContent=`顶层评论决策 ${dy.evaluated??0} 条 · AI 选择同步 ${dy.aiSelected??0} 条 · 接口接受 ${dy.accepted??0} 条 · AI 选择不同步 ${dy.aiSkipped??0} 条 · 设置／额度阻止 ${dy.blocked??0} 条`;
    $('dynamic-list').replaceChildren();
    for(const raw of (m.dynamicRecent||[]).slice(0,12)){
      const x=hydrateDiag(raw);
      const card=node('div','','record');const top=node('div');
      add(top,(x.rpid?safeCommentLink(x):safeVideoLink(x.bvid)),node('span',' · '+(x.dynamic_ai_decision===true?'AI 选择同步':'AI 选择不同步')+' · '+dynamicStatusLabel(x.dynamic_status)));
      add(card,top,info((x.time||'')+(x.dynamic_reason?' · AI说明：'+x.dynamic_reason:'')));
      addDiagContext(card,x);
      $('dynamic-list').appendChild(card);
    }
    if(!$('dynamic-list').children.length)$('dynamic-list').append(info('今天还没有动态决策诊断记录。'));
    $('vision-summary').textContent=`${vi.enabled?'识图开启':'识图关闭'} · Debug ${vi.debug?'开启':'关闭'} · 今日自动识图调用记录 ${vi.attempts||0} 次 · 本地已保存 ${vi.savedBvs||0} 个 BV / ${vi.savedJpegs||0} 张 JPEG · 路径：${vi.pathHint||'vision-debug/BV号/'}。没有记录时请先确认有自动刷片轮次，或到设置页手动测试一个 BV。`;
    $('vision-list').replaceChildren();
    for(const x of (vi.events||[]).slice(0,12)){
      const card=node('div','','record');const top=node('div');
      add(top,safeVideoLink(x.bvid),node('span',' · '+x.source+' · '+x.status+(x.debug_saved?' · 已保存JPEG':'')));
      add(card,top,info((x.time||'')+(x.times?.length?' · 预览秒数：'+x.times.join('、'):'')+(x.error?' · '+x.error:'')));
      $('vision-list').appendChild(card);
    }
    if(!$('vision-list').children.length)$('vision-list').append(info('今天没有实际识图工具调用／取帧日志。仅开启 Debug 不会产生文件。'));
    $('meme-summary').textContent=`${im.day||localDay()} · 顶层评论 ${im.total||0} 条 · 选图 ${im.attempted||0} 次 · 尝试附图 ${im.submitted||0} 次 · 未附图 ${im.notAttached||0} 条 · 失败 ${im.failed||0} 条`;
    $('meme-diag-list').replaceChildren();
    for(const raw of (im.recent||[]).slice(0,12)){
      const x=hydrateDiag(raw);
      const card=node('div','','record');const top=node('div');add(top,(x.rpid?safeCommentLink({...x,kind:'top'}):safeVideoLink(x.bvid)),node('span',' · '+(x.success?'评论已成功':'评论未成功')+' · '+(x.selected?'选图':'未选图')+' · '+(x.status||'')));
      add(card,top,info((x.time||'')+(x.image?' · 图片：'+x.image:'')));
      if(x.reason)add(card,info('原因：'+x.reason));
      if(!x.selected&&Array.isArray(x.local_candidates)&&x.local_candidates.length){
        const safe=x.local_candidates.filter(n=>typeof n==='string'&&n.length<=180).slice(0,3);
        if(safe.length)add(card,node('div','本地名称检索可参考：'+safe.join('、')+'（仅匹配文件名；不是已识图或确认适配）','preview'));
      }
      addDiagContext(card,x);
      $('meme-diag-list').appendChild(card);
    }
    if(!$('meme-diag-list').children.length)$('meme-diag-list').append(info('今天还没有表情包诊断记录。'));
    const c=status.commentInteractStatus||{};
    const drawHistory=(fetchId,listId,fetchInfo,events,reasons,empty)=>{
      const atHistory=fetchId==='comment-at-fetch';
      const atStatus=atHistory?` · ${c.watchAt?'@ 监听已启用':'@ 监听未启用'} · ${c.replyAt?'允许自主回复判断':'仅观察，不自动回复'} · 入站 @ 无回复者白名单${c.lastError?' · 轮询错误：'+String(c.lastError).slice(0,160):''}`:'';
      const ignoredLabels={not_video_comment:'非支持的评论@',sender_missing_or_self:'本人或发送者UID缺失',mention_not_for_account:'未确认@当前账号',video_reference_missing:'视频ID缺失',comment_id_missing:'评论ID缺失',mention_only_or_text_missing:'旧版过滤：仅 @ 或正文缺失（请更新）',waiting_for_mention_source:'正在核对原评论正文和作者（稍后重试）',mention_source_unverified:'评论原文或作者未能核实，不发送',mention_only_verified:'仅 @ 的原评论已核实，进入处理',mention_text_recovered:'已核验原评论与作者，正文已恢复',mention_source_verified_ambiguous:'原评论已核验，但 @ 昵称与正文无分隔；保留原文供 AI 判断',dynamic_reference_unverified:'动态ID不可核验',dynamic_reference_missing:'动态来源缺失',account_uid_missing:'登录UID缺失'};
      const ignoredSummary=atHistory&&fetchInfo?.ignoredReasons
        ?Object.entries(fetchInfo.ignoredReasons).slice(0,8).map(([reason,count])=>(ignoredLabels[reason]||reason)+' '+count+' 条').join('、'):'';
      const latestNotice=atHistory&&Number(fetchInfo?.newestNoticeAt)>0?' · 本轮最新有效通知发送于 '+new Date(fetchInfo.newestNoticeAt).toLocaleString():'';
      const distribution=atHistory&&fetchInfo&&Number.isFinite(fetchInfo.recent24h)
        ?` · 近24小时 ${fetchInfo.recent24h} 条 · 本轮初见且未处理 ${fetchInfo.newlySeenRecent??0} 条 · 过期 ${fetchInfo.stale??0} 条 · 时间不明 ${fetchInfo.unknownTime??0} 条${latestNotice}${ignoredSummary?' · 解析过滤原因：'+ignoredSummary:''}`:'';
      $(fetchId).textContent=fetchInfo?`上次接口读取：${new Date(fetchInfo.at).toLocaleString()} · 接口 ${fetchInfo.rawCount} 条 · 有效解析 ${fetchInfo.recognized} 条 · 解析过滤 ${fetchInfo.invalid} 条${distribution}${atStatus}`:
        '尚未成功读取通知；请检查后台轮询、开关与最近错误。'+atStatus;
      const target=$(listId);target.replaceChildren();
      for(const e of (events||[]).slice(0,30)){
        const card=node('div','','record');
        const uid=/^[1-9]\d{0,19}$/.test(String(e.uid||''))?String(e.uid):'';
        const who=e.name||'昵称未知';
        const rawReason=reasons[e.reason]||e.reason||'未知状态';
        const noticeTime=Number(e.timestampMs)||0;
        const expiredNotice=noticeTime>0 && noticeTime<=Date.now()-24*3600_000;
        const reason=atHistory&&expiredNotice&&e.reason==='not_in_whitelist'
          ?'历史记录：当时标为不在白名单；该通知现在也已超过24小时':rawReason;
        const title=node('div','','title-line');
        add(title,node('strong',who),node('span','· '+reason));
        const meta=node('div','','meta-line muted');
        const scopeLabel=({ 'self-top':'我发布的主评论下','self-nested':'我发布的楼中楼下','self-dynamic':'鱼鱼发布的动态下',notice:'其他评论通知',at:'被 @ 邀请' })[e.scope];
        const validNoticeTime=noticeTime>1500000000000&&noticeTime<4102444800000;
        meta.appendChild(node('span',validNoticeTime?'通知发送：'+new Date(noticeTime).toLocaleString():'通知发送时间未知'));
        meta.appendChild(node('span',' · 诊断记录：'+(Number(e.at)>0?new Date(e.at).toLocaleString():'时间未知')));
        const nextReview=Math.max(Number(e.retryAt)||0,Number(e.preflightRetryAt)||0);
        if(nextReview>Date.now())meta.appendChild(node('span',' · 等待重新考虑：'+new Date(nextReview).toLocaleString()));
        if(scopeLabel)meta.appendChild(node('span','· '+scopeLabel));
        const kind=(e.kind==='reply'||e.scope==='self-nested'||(String(e.root||'')&&String(e.root)!==String(e.rpid||'')))?'reply':'top';
        if(e.bvid && /^BV[0-9A-Za-z]{10}$/.test(String(e.bvid||''))){
          const link=safeCommentLink({...e,kind});
          link.textContent=e.bvid;
          meta.appendChild(node('span','· '));meta.appendChild(link);
        }else if(/^\d{6,20}$/.test(String(e.dynamicId||''))){
          const link=node('a','动态 '+String(e.dynamicId));
          link.href='https://t.bilibili.com/'+String(e.dynamicId);link.target='_blank';link.rel='noopener noreferrer';
          meta.appendChild(node('span','· '));meta.appendChild(link);
        }else meta.appendChild(node('span','· 视频或动态定位未核实'));
        if(uid){
          meta.appendChild(node('span','· '));
          const a=node('a',`${uid}${who&&who!=='昵称未知'?' | '+who:''}`);a.href='https://space.bilibili.com/'+uid;a.target='_blank';a.rel='noopener noreferrer';a.title='点击进入对方主页';meta.appendChild(a);
        }
        add(card,title,meta);
        // All displayed text is already in the local comment ledger / fetched reply context.
        // Rendering this card never calls AI or a B站 comment API.
        if(atHistory&&e.reason==='video_reference_missing')add(card,info('原通知'+(e.sourceRawMissing?'没有提供评论正文':'包含评论正文或摘要')+'；但没有核验出视频 BV/AID。请检查 B站通知链接与视频 ID；字幕可用不代表能定位这条评论。'));
        if(e.text)add(card,node('div','对方这条：'+String(e.text),'preview'));
        if(e.context)add(card,node('div','上一层上下文：'+String(e.context),'preview'));
        if(e.rootPreview)add(card,node('div','楼层主评论（已缓存）：'+String(e.rootPreview),'preview'));
        if(e.threadPreview){
          const d=node('details','','comment-thread-preview');
          add(d,node('summary','展开本轮已读取的附近楼中楼评论'),node('div',String(e.threadPreview),'preview'));
          card.appendChild(d);
        }
        if(e.contextSummary)add(card,node('div','AI 上下文来源：'+String(e.contextSummary).slice(0,300),'preview'));
        if(e.replyDecision&&['ai_skipped','sent'].includes(e.reason)){
          const d=e.replyDecision;const state=d.moodEnabled?'· 当前模拟心情：'+String(d.mood||'平稳')+'（强度 '+Number(d.moodIntensity||0)+'/100，社交意愿 '+Number(d.sociality||0)+'/100）':'· 当前情绪数据未启用或不可用';
          add(card,info('本轮连续互动：近30分钟同一人已确认回复 '+Number(d.recent30m||0)+' 次，近2小时 '+Number(d.recent2h||0)+' 次 '+state+'。这些是模型决策背景，不代表必回或必跳过。'));
        }
        if(e.reason==='ai_skipped')add(card,info(
          ['model-skip','model-close','legacy-skip'].includes(e.silenceOrigin)
            ?'本轮模型明确选择不回复；已按自主沉默登记。' :
          e.silenceOrigin==='suppressed'
            ?'本轮未发送：输出被安全／契约检查抑制，不能作为模型自主沉默的证据。' :
          e.silenceOrigin==='empty-reply'
            ?'本轮未发送：模型没有给出有效正文，不足以证明它自主选择了沉默。' :
          '本轮未发送；历史版本未记录具体的模型沉默或输出校验来源，不能据此断定模型自主跳过。'
        ));
        if(e.generatedReply)add(card,node('div',(e.reason==='sent'?'大肥鱼本次回复（B站接口已接受，公开状态待核实）：':'AI 已生成（仅本地草稿，未必发送成功）：')+String(e.generatedReply),'preview manual-generated-reply'));
        const coords=commentCoordinates({...e,kind});
        if(coords.bv&&coords.rid){
          const details=node('details','','comment-location-details');
          const source=coords.confidence+(coords.confidence==='历史记录推定的根评论ID'?'（不一定准确）':'');
          const text='BV：'+coords.bv+'\nAID：'+String(e.aid||'未记录')+'\n目标 rpid：'+coords.rid+'\n楼层 root：'+(coords.root||'未记录')+'\n定位依据：'+source;
          const line=node('div',text,'preview');
          const copy=btn('复制评论定位信息',async()=>{
            if(navigator.clipboard?.writeText){try{await navigator.clipboard.writeText(text);message('已复制 BV、AID 与评论 ID');return}catch{}}
            await inputAction({title:'复制评论定位信息',description:'手动选中复制以下信息',initial:text,readOnly:true});
          });
          add(details,node('summary','评论定位信息（跳转不准时查看）'),line,copy);
          card.appendChild(details);
        }
        if(e.errorDetail)add(card,node('div','详细原因：'+String(e.errorDetail).slice(0,320),'preview manual-error-detail'));
        else if(['send_failed','send_uncertain','manual_send_failed','manual_send_uncertain'].includes(e.reason))
          add(card,node('div','详细原因：旧版本未保存 B站 接口返回的错误原文，无法准确追溯。','preview manual-error-detail'));
        const validTarget=/^(?:at|comment):[A-Za-z0-9_-]{1,40}$/.test(String(e.id||''))
          && /^[1-9]\d{0,19}$/.test(String(e.uid||''))
          && /^BV[0-9A-Za-z]{10}$/.test(String(e.bvid||''))
          && /^[1-9]\d{0,29}$/.test(String(e.rpid||'')) && !!String(e.text||'').trim();
        // Ordinary AI reply is only for unseen/skipped comments. Failed sends stay
        // blocked unless the user explicitly confirms no visible B站 reply.
        const finished=e.reason==='sent'||e.retryBlocked===true||['send_failed','send_uncertain','manual_send_failed','manual_send_uncertain'].includes(e.reason);
        const verifiedRetry=validTarget&&e.manualRetryAllowed===true;
        if(validTarget&&finished&&e.reason!=='sent'&&!verifiedRetry){
          const exhausted=e.manualRetryRemaining===0&&['send_failed','send_uncertain','manual_send_failed','manual_send_uncertain'].includes(e.reason);
          add(card,info(exhausted?'已达到24小时内人工核对重发次数上限（3次），暂不允许继续发送。':'发送可能已到达 B站。当前记录不可直接重复发送。'));
        }
        if(validTarget&&(!finished||verifiedRetry)){
          const act=node('div','','actions');
          const status=node('p','','muted manual-reply-status');
          if(verifiedRetry)add(act,info('你已自行核对 B站该楼层没有这条回复时，才使用下方按钮；评论可能延迟审核，重发仍有重复风险。剩余核对重试 '+e.manualRetryRemaining+' 次。'));
          const label=verifiedRetry?(e.generatedReply?'已核对未发出，重发 AI 草稿':'已核对未发出，重新生成并发送'):'要求 AI 回复这条';
          const actionButton=btn(label,async()=>{
            const warning=verifiedRetry
              ? '请确认：你已在 B站检查该楼层和大肥鱼已发评论，确认此前回复没有公开显示。\n若 B站仍在审核，重新发送可能造成重复。\n仍要由你人工确认并再次发送吗？'
              : '确认让大肥鱼针对这条评论生成并发送一条公开回复？\n仍会遵守每日额度、去重与内容安全检查。';
            if(!await confirmAction({title:'请确认操作',description:warning}))return;
            actionButton.disabled=true;actionButton.textContent='正在处理…';
            status.textContent=verifiedRetry
              ?(e.generatedReply?'已确认：正在重发此前保存的 AI 草稿，等待 B站回执。':'已确认：正在重新读取上下文并让 AI 生成，然后发送。')
              :'请求已提交：正在重新读取视频、字幕、主评论、楼中楼和热门评论，再请求 AI 生成回复。';
            try{
              const answer=await request('/comment-force-reply',{id:e.id,...(verifiedRetry?{confirmedMissing:true}:{})});
              e.reason='sent';e.forced=true;e.contextSummary=answer.contextSummary||e.contextSummary||'';
              title.replaceChildren(node('strong',who),node('span','· 手动回复已获得发送回执'));
              actionButton.remove();
              status.textContent='发送回执已确认：'+String(answer.reply||'（回复正文未返回）')+(answer.contextSummary?' · 上下文：'+answer.contextSummary:'')+'。B站公开显示状态仍建议刷新确认。';
              message('手动回复成功：已获得发送接口回执。');
            }catch(err){
              const detail=String(err?.message||'手动回复失败');
              status.textContent='本次未确认成功：'+detail;
              message('手动回复未成功：'+detail,true);
              // Re-read the durable ledger: verified retries remain possible ONLY
              // with another deliberate confirmation; never infer safety from UI state.
              await loadDiagnostics().catch(()=>{});
            }
          },'primary');
          add(act,actionButton,status);card.appendChild(act);
        }
        target.appendChild(card);
      }
      if(!target.children.length)target.appendChild(info(empty));
    };
    const common={received:'通知已识别，等待处理',first_poll_baseline:'首次启动：旧通知不补发',source_already_processed:'相同评论已被另一通知处理',ai_generation_error:'AI 生成失败',life_authorization_review_required:'Life 授权账本需要复核（不是模型拒绝）',life_authorization_blocked:'Life 授权暂不可用，原通知保留并重试',life_expression_validation_failed:'回复正文未通过 Life 表达校验，原通知保留并重试',manual_ai_generation_error:'手动要求回复：AI 生成失败',manual_ai_skipped:'手动要求回复：AI 仍未生成可发送内容',proactive_at_blocked:'草稿带有未经授权的主动 @，未尝试发布',manual_context_unavailable:'手动要求回复：视频/评论上下文不足',manual_send_uncertain:'手动发送结果不确定，已禁止重复发送',manual_send_failed:'手动发送失败',ai_skipped:'AI 选择不回复（不等于社交意愿低；也可能是话题已结束或没有适合的回应）',sent:'回复接口已接受（公开状态未核实）',reply_limit:'每轮／近24小时限额',per_user_limit:'同一用户回复额度',quota_exhausted:'每日公开评论额度已满',quota_store_blocked:'额度账本暂不可用',stranger_budget:'旧版已跳过：为防意外补发请人工核对',stranger_budget_deferred:'旧版陌生人考虑额度延期（升级后重新核验）',legacy_stranger_hold_released:'已取消旧版隐藏考虑额度，重新判断中',send_uncertain:'发送结果不确定，不自动重发',send_failed:'发送失败，不自动重发'};
    drawHistory('comment-at-fetch','comment-at-events',c.atLastFetch,c.atDiagnostics,{...common,
      dynamic_reference_unverified:'动态 ID 无可信页面链接，未进入回复',not_own_dynamic:'旧版校验未通过：动态归属未被认可',unrelated_dynamic:'未确认回复的是鱼鱼，已安全跳过',waiting_for_dynamic_context:'动态评论正在核验，读取失败会自动重试',dynamic_context_unavailable:'旧版连续核验失败记录（仍在有效期内可恢复）',dynamic_verification_resumed:'旧版技术停止已解除，重新核验中',dynamic_source_mismatch:'已核验评论来源与通知不匹配，禁止发送',parser_upgrade_baseline:'解析器更新：旧通知不补发',video_reference_missing:'缺少视频链接/AID',comment_id_missing:'缺少评论ID',comment_text_missing:'缺少原文',waiting_for_mention_source:'正在核实原评论正文和作者',mention_source_unverified:'原评论或作者无法核实，未进入AI',mention_only_verified:'确认对方只 @ 鱼鱼',mention_text_recovered:'已核实原评论正文',not_video_comment:'不是已支持的评论@',dynamic_not_owned:'不是鱼鱼账本中的已发布动态',dynamic_oid_unresolved:'没有找到匹配的本人动态评论区',dynamic_context_unverified:'动态详情或作者身份未核验',dynamic_target_unverified:'动态目标评论未核验',dynamic_reference_missing:'动态评论区信息缺失',mention_not_for_account:'没有@本账号',account_uid_missing:'无法获取登录 UID',sender_missing_or_self:'来自本账号或UID无效',not_in_whitelist:'旧版记录：曾因回复者白名单跳过（本版已移除）',proactive_at_blocked:'草稿含未经授权的主动 @，已在发送前拦截',out_of_window:'通知已超出24小时处理窗口（按原始发送时间）',waiting_for_video_context:'视频资料读取失败，稍后重试',feedback_only:'被@回复已关闭，仅用于好友反馈观察',disabled:'被@邀请回复监听关闭',video_context_unavailable:'视频上下文多次读取失败'},
      '暂无被 @ 处理记录。请确认后台轮询已开启，并在首次检查完成后发送新的 @。');
    drawHistory('comment-reply-fetch','comment-reply-events',c.replyLastFetch,c.replyDiagnostics,{...common,
      dynamic_reference_unverified:'动态 ID 无可信页面链接，未进入回复',not_own_dynamic:'旧版校验未通过：动态归属未被认可',unrelated_dynamic:'未确认回复的是鱼鱼，已安全跳过',waiting_for_dynamic_context:'动态评论正在核验，读取失败会自动重试',dynamic_context_unavailable:'旧版连续核验失败记录（仍在有效期内可恢复）',dynamic_verification_resumed:'旧版技术停止已解除，重新核验中',dynamic_source_mismatch:'已核验评论来源与通知不匹配，禁止发送',parser_upgrade_baseline:'解析器升级：旧通知不补发',not_video_comment:'不属于已支持的评论类型',dynamic_not_owned:'不是鱼鱼账本中的已发布动态',dynamic_oid_unresolved:'没有找到匹配的本人动态评论区',dynamic_context_unverified:'动态详情或作者身份未核验',dynamic_target_unverified:'动态目标评论未核验',comment_reference_missing:'缺少视频AID或评论ID',sender_missing_or_self:'本人回复或UID缺失',comment_text_missing:'通知未包含评论原文',video_context_partial:'视频上下文不完整，仍按已有真实内容判断'},
      '暂无收到评论回复的诊断。确认「收到评论回复」开关已开启并发生新回复。');
  };
  // Complete read-only video handoff inspection (no synthetic text generated in UI).
  let videoDebugState=null,videoDebugMode='test',videoDebugTimer=null;
  let videoDebugLocalStatus=null,videoDebugLocalCheckedAt=0;
  const videoDebugUsesLocal=()=>videoDebugState?.visionRoute?.enabled===true&&videoDebugState?.visionRoute?.mode==='independent_local';
  const checkVideoDebugService=async({force=false}={},pageScope=null)=>{pageScope?.check();
    if(!videoDebugUsesLocal()){videoDebugLocalStatus=null;return null;}
    if(!force&&videoDebugLocalStatus&&Date.now()-videoDebugLocalCheckedAt<12000)return videoDebugLocalStatus;
    try{videoDebugLocalStatus=await request('/local-vision/status',undefined, {pageScope});}
    catch(error){pageScope?.check();videoDebugLocalStatus={running:null,error:'暂时无法检查本地 Ollama 状态，请检查管理中心连接'};}
    videoDebugLocalCheckedAt=Date.now();return videoDebugLocalStatus;
  };
  const requireVideoDebugService=async()=>{
    if(!videoDebugUsesLocal())return;
    const state=await checkVideoDebugService({force:true});
    renderVideoDebug();
    if(state?.portConflict)throw Error('检测到多个 Ollama 监听进程，请先处理冲突；未开始视频识图。');
    if(state?.running===false){
      await new Promise(resolve=>setTimeout(resolve,350));
      const retry=await checkVideoDebugService({force:true});renderVideoDebug();
      if(retry?.portConflict)throw Error('检测到多个 Ollama 监听进程，请先处理冲突。');
      if(retry?.running!==true)throw Error('本地 Ollama 模型清单暂不可用，视频识图未开始。请检查服务或稍后重试，不必重复启动。');
      const model=retry.models?.find(x=>x.id===retry.active);
      if(!model?.installed||model.verified!==true)throw Error('所选模型未安装或未通过图片人工验收。');
      return;
    }
    if(state?.running!==true)throw Error('暂时无法确认 Ollama 服务状态；请检查连接后重试，避免消耗 B站读取流量。');
    const selected=state.models?.find(x=>x.id===state.active);
    if(!selected?.installed)throw Error('所选 Ollama 视觉模型尚未安装；不会回退到 DSH，请先在「视觉模型管理」安装。');
    if(selected.verified!==true)throw Error('所选 Ollama 视觉模型尚未通过图片人工验收；请先在「视觉模型管理」验证，不会切换到 DSH。');
  };
  const debugViewPayload=()=>videoDebugMode==='life'?videoDebugState?.lastLife?.lifeInput:
    videoDebugState?.job?.status==='done'?videoDebugState.job.lifeInput:null;
  const debugCard=(title,value)=>{
    const e=node('div','','video-debug-tile');
    add(e,node('strong',title),node('div',value));return e;
  };
  const renderVideoDebug=()=>{
    const job=videoDebugState?.job||videoDebugState?.lastSummary,actual=videoDebugState?.lastLife;
    const progress=$('video-debug-progress'),cards=$('video-debug-summary');
    if(!videoDebugState){progress.textContent='尚未加载视频感知数据';return;}
    const busy=job?.status==='running';
    const service=$('video-debug-service-status'),local=videoDebugUsesLocal(),localState=videoDebugLocalStatus;
    const selectedLocal=localState?.models?.find(x=>x.id===videoDebugState?.visionRoute?.localModel);
    if(service){
      service.textContent=!local?'当前视频视觉路由：'+(videoDebugState?.visionRoute?.enabled?(videoDebugState?.visionRoute?.mode==='independent_native'?'内置本地视觉 / '+(videoDebugState?.visionRoute?.localModel||'未选模型'):'DSH 视觉模型'):'未开启识图')+'；本地 Ollama 状态不适用。':
        localState?.running===false?'已选择 Ollama / '+(videoDebugState?.visionRoute?.localModel||'未选模型')+'；本地服务暂不可用，可重新检查，绝不切换到 DSH 模型。':
        localState?.running===true?'当前视频视觉：Ollama / '+(selectedLocal?.name||videoDebugState?.visionRoute?.localModel||'未选择')+' · '+(selectedLocal?.installed?'模型已安装':'所选模型尚未安装')+'；不会自动改用 DSH 模型。':
        '当前视频视觉：Ollama / '+(videoDebugState?.visionRoute?.localModel||'未选模型')+'。尚未确认服务状态，不能推断为 DSH 识图。';
      service.dataset.state=localState?.running===false?'blocked':localState?.running===true?'ready':'unknown';
    }
    const modelLink=$('video-debug-open-vision-model');
    if(modelLink)modelLink.hidden=!local||localState?.running===true&&localState.models?.some(x=>x.id===localState.active&&x.installed);
    const localBlocked=local&&localState?.portConflict===true;
    $('video-debug-run').disabled=busy||mobileViewOnly||localBlocked;
    $('video-debug-run').textContent=busy?'视频感知执行中…':'开始只读视频感知验收';
    const ownerFocus=videoDebugMode==='test'?job?.ownerFocus:null;
    const ownerPanel=$('video-debug-owner-focus-panel');
    ownerPanel.style.display=ownerFocus?.status==='awaiting-selection'?'block':'none';
    if(ownerFocus?.status==='awaiting-selection'){
      const chooser=$('video-debug-owner-focus-anchor');
      const current=chooser.value;
      chooser.replaceChildren();
      for(const t of (ownerFocus.anchors||[])){
        const option=document.createElement('option');option.value=String(t);
        option.textContent=`${Math.floor(t/60)}:${String(Math.floor(t%60)).padStart(2,'0')}（${t}秒）`;
        chooser.appendChild(option);
      }
      if([...chooser.options].some(x=>x.value===current))chooser.value=current;
      $('video-debug-owner-focus-help').textContent=`已验证 ${ownerFocus.anchors?.length||0} 个采样时间点。选择一处并单独启动局部原视频识图，不需要 Life 同意。`;
    }
    $('video-debug-owner-focus-run').disabled=busy||mobileViewOnly||localBlocked||!ownerFocus?.anchors?.length;
    const bar=$('video-debug-progressbar');bar.style.display=busy?'block':'none';
    if(busy){
      // The downloader currently reports stages, not exact bytes. Never show a
      // fabricated percentage while FFmpeg / Ollama are working.
      bar.removeAttribute('value');
      bar.setAttribute('aria-valuetext','正在执行第 '+(Number(job.step)||0)+'／6 阶段，下载字节进度暂不可用');
    }
    const phase=job?.visualDiagnostic?.phase
    const phaseLabels={'worker-starting':'正在启动独立 Python 调试进程',
      'tool-started':'Python 视觉工具已开始','reservation-waiting':'等待 B站 只读取帧预约',
      'frames-reading':'正在读取或处理 B站 视频画面','frames-settled':'画面读取已结算',
      'model-running':'画面已取得，正在等待 Ollama 推理','tool-finished':'Python 视觉工具已返回'};
    const phaseName=Object.hasOwn(phaseLabels,phase)?phaseLabels[phase]:'尚未取得底层阶段回执';
    const phaseAge=Number(job?.visualDiagnostic?.at)>0?Math.max(0,Math.floor((Date.now()-job.visualDiagnostic.at)/1000)):null;
    const phaseNote=job?.visualDiagnostic?' · 最后确认：'+phaseName+(phaseAge===null?'':`（约 ${phaseAge} 秒前）`):'';
    const ollama=job?.visualDiagnostic?.ollama;
    const eventNames={'request-start':'已发出 Ollama 请求，等待完整响应',
      'http-received':'已取得 HTTP 响应','response-parsed':'已解析模型回答，正在核验',
      'response-validated':'模型回答已通过初检','request-failed':'模型请求失败',
      'board-verified':'分镜验证成功','board-invalid':'分镜验证失败'};
    const codes={'ollama_request_timeout':'请求超时','ollama_service_offline':'服务离线',
      'ollama_connection_failed':'连接失败','ollama_http_error':'HTTP 错误',
      'ollama_model_missing':'模型未安装','vision_board_deadline':'预算用尽',
      'vision_board_time_mismatch':'时间码错误','vision_board_grid_mismatch':'格号错误',
      'vision_board_truncated':'回答截断','vision_board_empty_answer':'空回答',
      'vision_board_unsegmented':'无法拆分分镜','vision_board_unclassified':'未分类错误'};
    const ollamaNote=ollama&&Number.isInteger(ollama.attempt)&&ollama.attempt>=1&&ollama.attempt<=40&&
      Object.hasOwn(eventNames,ollama.event)&&Number.isInteger(ollama.elapsedMs)&&ollama.elapsedMs>=0&&ollama.elapsedMs<=9999999?
      ` · Ollama 请求 ${ollama.attempt}：${eventNames[ollama.event]}`+
      (Object.hasOwn(codes,ollama.code)?`（${codes[ollama.code]}）`:'')+`，耗时 ${ollama.elapsedMs} 毫秒`:'';
    progress.textContent=job?.status==='running'?'本次试运行 · 阶段 '+(Number(job.step)||0)+'/6：'+(job.stage||'运行中')+' · 已等待 '+Math.max(0,Math.floor((Date.now()-Number(job.at||Date.now()))/1000))+' 秒'+phaseNote+ollamaNote+'。模型首次加载可能很慢；超过8分钟会返回超时和最后确认的阶段，不能把阶段当作已确定的故障原因。后台任务由程序安全收尾，不需要手动解锁。':
      job?.status==='error'?'本次试运行失败：'+String(job.error||job.stage||'未知错误'):
      job?.status==='interrupted'?'上次视频验收被中断：'+String(job.error||job.stage||'插件重启，原始视觉回执不可恢复'):
      job?.status==='done'&&job.ownerFocus?.status==='focused'?'主人局部识图专项成功：原视频解码、视觉模型回执和证据校验均通过；不代表 Life 自主观看。':
      job?.status==='done'&&job.ownerFocus?.status==='focus-unavailable'?'主人局部识图专项失败：'+String(job.ownerFocus.reason||'无法验证局部回执'):job?.status==='done'&&job.ownerFocus?.status==='awaiting-selection'?'全局分镜有效：请选择下面的实际采样时间点，再执行主人局部专项。':
      job?.status==='done'?(videoDebugState?.lastSummary&&!videoDebugState?.job?'上一轮只读试运行已结束；模型原文和图片不会跨重启保存，不能从状态推定是否识图成功。':job.visionOutcome==='model_answer_returned'?'本次只读试运行已获得真实模型回答；仍需检查具体画面证据。':'本次资料整理已结束，但没有可信视觉模型回答；下方内容不等于已看懂画面。'):
      '暂无试运行；也可以检查真实 Life 最近的观看回执。';
    const payload=debugViewPayload(),handoff=payload?.perceptionHandoff||{},speech=handoff.speech||{};
    const failure=videoDebugMode==='test'?(job?.visionFailure||null):null;
    cards.replaceChildren();
    cards.appendChild(debugCard('当前查看',videoDebugMode==='life'?'真实 Life 的最后一次观察':'主人只读验收（仅 Life 两阶段会请求真实 Life 决策）'));
    const currentRoute=videoDebugState?.visionRoute||{};
    cards.appendChild(debugCard('当前视觉模型配置（不是 DSH 主对话模型）',
      !currentRoute.enabled?'视觉功能未开启':
      currentRoute.mode==='independent_native'?'内置本地 / '+String(currentRoute.localModel||'未选择'):currentRoute.mode==='independent_local'?'Ollama 本地 / '+String(currentRoute.localModel||'未选择'):
      'DSH 独立视觉路由；请在 AI 模型页查看视觉 Provider / 模型'));
    const observedVisual=debugViewPayload()?.visual;
    if(observedVisual&&typeof observedVisual==='object'){
      cards.appendChild(debugCard('本轮视觉回执（与当前配置分开）',
        (observedVisual.mode==='independent_local'?(observedVisual.provider==='llama.cpp'?'内置本地':'Ollama 本地'):
        observedVisual.mode==='independent_dsh'?'DSH 视觉':'未收到可确认的视觉执行模式')+
        (observedVisual.model?' / '+String(observedVisual.model).slice(0,90):'')+
        ' · '+String(observedVisual.status||observedVisual.errorCode||'未取得完整识图回执')));
      if(observedVisual.cacheSaved===false)cards.appendChild(debugCard('视觉缓存告警',
        '模型已返回结果，但视觉缓存没有写入成功（'+String(observedVisual.cacheErrorCode||'vision_cache_write_failed')+'）。请检查迁移后的 vision-cache 权限或占用；不是切换到其他模型。'));
    }
    if(videoDebugMode!=='life'){
      const requested=job?.sourceMode==='life-two-stage'?'life-two-stage':payload?.debugPerceptionSourceRequested||job?.sourceMode;
      cards.appendChild(debugCard('主人调试请求',requested==='life-two-stage'?'完整两阶段 · Life 自主多候选规划':requested==='owner-focus'?'主人局部识图专项 · 无 Life 决策':requested==='adaptive'?'单阶段 · 原视频 FFmpeg 专项':'单阶段 · 官方 videoshot 全局预览'));
    }
    cards.appendChild(debugCard('图像来源',handoff.video?.observationCoverage?.sampleSource||handoff.video?.source||'尚无成功结果'));
    const twoStage=payload?.debugTwoStage||job?.twoStage;
    const ownerFocusResult=videoDebugMode==='test'?(job?.ownerFocus||payload?.debugOwnerFocus):null;
    if(ownerFocusResult){
      const labels={'awaiting-selection':'全局识图有效，等待主人选择一处已验证时刻',
        'overview-not-verified':failure?.message||'全局识图尚未完成，主人局部专项未启动',
        focused:'主人选中的原视频局部已解码、识图并通过证据验证',
        'focus-unavailable':'局部识图未完成或证据没有通过验证',
        running:'已选中局部，原视频识图执行中'};
      cards.appendChild(debugCard('主人局部专项',labels[ownerFocusResult.status]||String(ownerFocusResult.status)+
        ' · 不属于 Life 自主观看'+(ownerFocusResult.reason?' · 原因：'+ownerFocusResult.reason:'')));
      if(ownerFocusResult.focusDiagnosis){
        const d=ownerFocusResult.focusDiagnosis;
        const meanings={'tool-result-unavailable':'原视频工具没有返回可用结果（旧版会掩盖原始失败类别）','visual-model-incomplete':'图片已准备，但视觉模型未取得完整回答',
          'ffmpeg_not_installed':'本机找不到FFmpeg','ffprobe_not_installed':'缺少FFprobe索引工具',
          'video_download_timeout':'原视频下载超时','video_download_failed':'原视频下载失败',
          'video_network_budget_exhausted':'原视频下载超过流量预算',
          'video_window_budget_insufficient':'当前预算不足以读取所选窗口',
          'video_range_not_supported':'CDN不支持所需的字节Range读取',
          'video_range_download_failed':'视频分段下载失败',
          'video_mp4_index_unavailable':'无法取得MP4随机定位索引',
          'dash_sidx_unavailable':'DASH媒体没有可靠的时间索引',
          'dash_indexed_video_unavailable':'没有可用的带索引DASH轨道',
          'public_playurl_unavailable':'B站官方播放地址不可用',
          'platform_rate_limited':'B站读取触发限流',
          'video_decode_failed':'FFmpeg解码失败',
          'ollama_service_offline':'本地 Ollama 未就绪或中途不可用',
          'ollama_model_missing':'本地 Ollama 缺少选中的视觉模型',
          'ollama_request_timeout':'本地 Ollama 识图超时',
          'ollama_connection_failed':'本地 Ollama 连接失败',
          'ollama_http_error':'本地 Ollama 返回 HTTP 错误',
          'no_decoded_frames':'本轮没有可用的原视频解码画面',
          'adaptive_internal_error':'原视频取帧内部异常',
          'invalid_network_budget':'局部网络预算参数被工具拒绝',
          'invalid_frame_budget_limit':'局部帧预算参数被工具拒绝',
          'decoded-frame-provenance-rejected':'实际解码帧的采样来源或预算元数据未通过验证',
          'decoded-visual-receipt-rejected':'模型文字未被认可为实际解码画面观察',
          'focus-window-budget-time-rejected':'局部时间范围、字节额度或时间点未对齐',
          'focus-evidence-verified':'模型和局部证据均通过结构校验'};
        cards.appendChild(debugCard('主人局部分阶段验收',
          (meanings[d.code]||'原视频读取失败（见安全错误码）')+' · 错误码：'+String(d.code||'unknown')+' · 阶段：'+String(d.stage||'unknown')+
          ' · 解码帧：'+Number(d.decodedFrames||0)+' · 候选帧：'+Number(d.decodedCandidates||0)+
          ' · 额度：'+Number(d.frameBudget||0)+
          (d.provenanceReason?' · 具体未通过：'+({source:'视频来源或采样器身份',
            'video-duration':'视频总时长', 'sampled-windows':'原视频片段时间窗',
            'sampled-times':'取样时间点与片段不一致', 'transfer-mode':'分段下载方式',
            'transfer-bytes':'下载字节或跨轨道流量证明', 'frame-plan':'帧预算或观看深度',
            'frame-counts':'帧数/拼图数量', 'heat-source':'热度提示来源',
            accepted:'其他证据回执字段'}[d.provenanceReason]||'未知')+'（'+String(d.provenanceReason)+'）':'')));
      }
      for(const window of (ownerFocusResult.focusWindows||[]))cards.appendChild(debugCard('主人已验证局部窗口',
        window.startSeconds+'–'+window.endSeconds+' 秒 · '+window.frameCount+' 帧 · '+
        (Number(window.inputBytes||0)/1048576).toFixed(2)+' MiB · 原视频最高360p'));
      for(const v of (ownerFocusResult.visuals||[]))cards.appendChild(debugCard('局部视觉模型描述（未逐帧独立核实）',
        String(v.description||'').slice(0,2800)));
    }
    if(twoStage){
      const meanings={focused:'Life 已自主选择局部，原视频解码和第二次视觉识别均已核验',
        'life-declined':'Life 看过全局后明确选择跳过深入；没有第二次取帧',
        'life-deferred':'Life 选择延期，不代表不感兴趣；没有第二次取帧',
        'no-verified-preview-candidates':'全局预览缺少可信时间候选，没有询问 Life',
        'overview-not-verified':'全局识图尚未核验，禁止开启局部',
        'network-budget-exhausted':'全局读取后无足够网络预算，禁止局部',
        'not-offered':'第二阶段条件不成立，没有请求局部',
        'account-or-job-changed':'账号或调试任务发生变化，本次安全中止',
        'focus-unavailable':'Life 有意补看，但原视频局部证据未通过核验',
        'choice-unavailable':'Life 意愿模型或决策门禁本轮未产生有效选择，不能当成主动拒绝',
        'choice-expired':'Life 选择凭据已过期，没有读取局部',
        'stale-choice':'Life 选择或账户失效，没有读取局部'};
      cards.appendChild(debugCard('Life 看后多候选自主探索', (meanings[twoStage.status]||'第二阶段：'+String(twoStage.status||'未知'))+
        ' · 可信候选 '+(twoStage.candidates?.length||0)+' 个'+
        (twoStage.focusWindows?.length?' · 已核验 '+twoStage.focusWindows.length+' 个窗口':'')));
      // Explain the *existing* decision receipt before listing candidates. This
      // is local Debug rendering only: no additional Life/model prompt or tokens.
      // Untrusted model reason is rendered via node().textContent, never HTML.
      const existingReason=typeof twoStage.reason==='string'
        ?twoStage.reason.replace(/[\u0000-\u001f\u007f]/g,' ').replace(/\s+/g,' ').trim().slice(0,180):'';
      if(twoStage.status==='life-declined'){
        const description=existingReason==='life-chose-no-local-window'
          ?'Life 本轮没有选中任何局部片段；未提供更具体解释。'
          :existingReason||'Life 选择了跳过，但本轮没有提供具体理由。';
        cards.appendChild(debugCard('Life 本次不继续深入的理由',
          description+'（仅代表 Life 本次判断，不是对视频内容的事实认证）'));
      }else if(twoStage.status==='life-deferred'){
        cards.appendChild(debugCard('Life 本次决定延期的理由',
          (existingReason||'Life 选择稍后再考虑，但未提供具体理由。')+'（本轮未读取局部）'));
      }else if(['choice-unavailable','invalid-focus-plan','focus-unavailable','network-budget-exhausted',
        'overview-not-verified','no-verified-preview-candidates'].includes(twoStage.status)){
        cards.appendChild(debugCard('本轮局部深入未完成的技术原因',
          existingReason||'当前没有可展示的具体错误回执；这不代表 Life 主动拒绝。'));
      }
      for(const [i,p] of (Array.isArray(twoStage.candidates)?twoStage.candidates:[]).slice(0,8).entries()){
        const at=Number(p.atSeconds)||0;
        const caption=typeof p.nearbySpeech==='string'&&p.nearbySpeech?' · 同期'+
          (p.speechSource==='machine-asr'?'机器转写':'字幕')+'：'+p.nearbySpeech:' · 无已核验的同期字幕';
        cards.appendChild(debugCard('可信局部候选 '+(i+1),
          `${Math.floor(at/60)}:${String(Math.floor(at%60)).padStart(2,'0')} · ${p.startSeconds}–${p.endSeconds} 秒`+
          (p.visualCue?' · 视觉模型推测（未核实）：'+p.visualCue:' · 无逐帧视觉说明')+
          caption+
          (p.semanticSuggested?' · 语义候选（视觉模型建议、未确认）':'')+
          (Number.isFinite(p.heat)?' · 观众热度 '+p.heat+'（辅助线索）':'')+
          ' · '+(Number.isFinite(p.pixelChange)?'Python 缩略差异 '+p.pixelChange+'（仅技术线索）':'时间分层选取')+
          ' · '+(p.scanCoverage==='scanned-under-limits'?'已在资源上限内扫描时间线':'可能存在未覆盖区域')));
      }
      for(const [i,window] of (twoStage.focusWindows||[]).entries())cards.appendChild(debugCard('已核验局部 '+(i+1),
        window.startSeconds+'–'+window.endSeconds+' 秒 · 原视频 '+window.frameCount+' 帧 · 取流 '+
        (Number(window.inputBytes||0)/1048576).toFixed(2)+' MiB · 最高360p'));
      if(twoStage.usage)cards.appendChild(debugCard('本轮多局部累计',
        twoStage.usage.windows+' 个窗口 · '+twoStage.usage.frames+' 帧 · '+
        (Number(twoStage.usage.bytes||0)/1048576).toFixed(2)+' MiB（含全局实际流量／可统计部分）'));
      if(twoStage.selectedTargets?.length)cards.appendChild(debugCard('Life 本批自主选择',
        twoStage.selectedTargets.map(t=>t.atSeconds+'s×'+t.durationSeconds+'s').join(' · ')));
    }
    const fallback=payload?.visual?.adaptive_fallback;
    const sourceReasons={
      video_source_scheme_rejected:'视频源不是 HTTPS',
      video_source_authority_rejected:'媒体地址结构校验失败',
      video_source_domain_rejected:'视频源主机名不合法',
      video_source_path_rejected:'媒体路径未通过结构校验',
      video_source_format_rejected:'媒体容器类型不受支持',
      unsafe_video_source:'视频源未通过安全校验',
      video_cdn_connection_failed:'视频 CDN 连接或证书验证失败',
      video_source_dns_unavailable:'视频 CDN DNS 解析失败',
      public_playurl_unavailable:'官方播放地址请求失败',
      video_download_timeout:'原视频完整下载超过本档安全传输时限',
      video_download_failed:'原视频下载连接失败',
      video_http_error:'原视频 CDN 返回 HTTP 错误',
      video_network_budget_exhausted:'单视频真实解码网络预算不足',
      video_sampling_budget_exhausted:'真实视频分段读取时间预算不足',
      video_window_budget_insufficient:'真实视频片段所需字节超过剩余预算',
      video_range_not_supported:'CDN 未正确支持受控 Range 请求',
      video_range_http_error:'Range 请求返回 HTTP 错误',
      video_range_download_failed:'Range 片段下载连接失败',
      dash_range_probe_failed:'DASH 媒体字节探针连接失败',
      dash_range_probe_http_error:'DASH 媒体字节探针 HTTP 错误',
      dash_indexed_video_unavailable:'没有可校验索引的 DASH 视频轨',
      dash_stream_unavailable:'平台未提供可用 DASH 视频轨',
      dash_sidx_unavailable:'DASH 视频缺少可信时间索引',
      video_mp4_index_unavailable:'MP4 随机取帧索引无法读取',
      ffmpeg_not_installed:'缺少本机 FFmpeg'
    };
    if(fallback?.actual_source==='videoshot'){
      const reason=String(fallback.reason||'').slice(0,70);
      const authorityHints={userinfo:'URL 存在用户信息', 'explicit-port':'URL 存在显式端口',
        'url-fragment':'URL 包含片段标识', 'malformed-authority':'URL 地址格式异常'};
      const trackHints={durl:'DURL 视频轨',dash:'DASH 视频轨'};
      const hint=reason==='video_source_authority_rejected'&&Object.hasOwn(authorityHints,fallback.authorityDetail)
        ?' · '+authorityHints[fallback.authorityDetail]:'';
      const track=Object.hasOwn(trackHints,fallback.rejectedTrack)?' · '+trackHints[fallback.rejectedTrack]:'';
      const stageNames={'durl-complete':'DURL 完整下载','durl-mp4-indexed':'MP4 按需分段','dash-indexed':'DASH SIDX 分段'};
      const attempts=Array.isArray(fallback.attemptedStages)?fallback.attemptedStages.filter(x=>Object.hasOwn(stageNames,x)).slice(0,3):[];
      const extra=attempts.length?' · 已尝试：'+attempts.map(x=>stageNames[x]).join(' → '):'';
      cards.appendChild(debugCard('原视频降级原因',
        (sourceReasons[reason]||'真实视频读取未完成：未知错误码')+hint+track+extra+
        '（'+(Object.hasOwn(sourceReasons,reason)?reason:'未收录代码 '+reason.replace(/[^a-z0-9_-]/g,'').slice(0,60))+'），已改用官方低清分镜，不是原视频取帧'));
    }
    const boardReports=Array.isArray(payload?.visual?.visionBoardReceipts)?payload.visual.visionBoardReceipts:[];
    const boardTotal=Number(payload?.visual?.sampling?.storyboard_count)||0;
    const boardDone=boardReports.filter(r=>r.status==='analyzed').length;
    const analyzed=payload?.visual?.status==='analyzed'||payload?.visual?.status==='cached';
    cards.appendChild(debugCard('模型实际视觉回答',
      analyzed&&handoff.video?.modelDescription?
        (boardReports.length?`已完成 ${boardDone}/${boardTotal} 张分镜 · ${handoff.video?.frameCount||0} 个采样时刻；时间-画面语义未经独立逐帧核实`:
          '已取得模型回答 · '+(handoff.video?.frameCount||0)+' 个采样时刻；未经逐帧语义核实'):
        payload?.visual?.status==='vision_incomplete'?
          `识图不完整 · ${boardDone}/${boardTotal} 张分镜收到可用回答；不能算全局识图完成`:'尚无可信回答'));
    if(failure)cards.appendChild(debugCard('视觉模型运行问题',failure.message+' · '+failure.code));
    const verifiedKinds=new Set((payload?.videoEvidence?.sources||[]).map(s=>s.kind));
    const evidenceAccepted=verifiedKinds.has('preview_visual_analysis')||verifiedKinds.has('decoded_visual_analysis');
    const handedBoards=Array.isArray(handoff.video?.boardInterpretations)?handoff.video.boardInterpretations:[];
    const partialCells=Array.isArray(handoff.video?.partialCellObservations)?handoff.video.partialCellObservations:[];
    const visualCoverage=handoff.video?.observationCoverage;
    if(visualCoverage)cards.appendChild(debugCard('视觉观察覆盖',`采样 ${visualCoverage.sampledFrameCount} 帧 · 有描述 ${visualCoverage.describedFrameCount} 帧 · 未描述 ${visualCoverage.missingFrameTimesMs.length} 帧；不代表逐帧语义核实或完整播放。`));
    cards.appendChild(debugCard('Life 视觉证据接收',
      evidenceAccepted?`证据验证器已接受画面与模型描述；Life 收到 ${handedBoards.length}/${boardTotal||handedBoards.length} 张独立分镜（仍不等于内容语义全部正确）`:
      partialCells.length?`Life 收到 ${partialCells.length} 个有采样对应的局部模型描述；未核实语义，不算完整视觉回执`:
      failure?'视觉模型未完成识图，所以 Life 没有画面结果可以接收；不是 Life 拒绝观看，也不是证据校验器拒绝有效回答。':
      boardReports.length&&boardReports.every(x=>x.status!=='analyzed')?'分镜模型未得到有效回答，Life 没有画面证据可接收。':
      !analyzed?'本轮尚无有效视觉模型回答；未进入画面证据接收阶段。':
      '模型已有回答，但视觉来源验证没有通过；Life 不会据此声称看懂画面。'));
    for(const r of boardReports.slice(0,12)){
      const passed=handedBoards.some(x=>x.index===r.index);
      const partial=partialCells.filter(x=>x.boardIndex===r.index).length;
      const parsed=r.parseDiagnostics;
      const detail=Number.isInteger(parsed?.parsedCells)&&Number.isInteger(parsed?.expectedCells)?` · 格子 ${parsed.parsedCells}/${parsed.expectedCells} · 未知 ${Number(parsed.unknownCells)||0}`:'';
      cards.appendChild(debugCard(`分镜图 ${r.index} · 模型回执与 Life 接收`,
        r.status==='analyzed'?
          `模型已返回 · ${(r.times||[]).length} 个时刻 · ${r.inferencePath==='paired'?'双图同次识别':r.inferencePath==='single-recovery'?'仅补救本张分镜':r.inferencePath==='dsh-independent'?'独立 DSH 识别':'单张识别'}${detail} · ${passed?'Life 已接收（语义仍未核实）':partial?`Life 局部接收 ${partial} 格（语义仍未核实）`:'Life 未接收，需检查证据协议与格数'}`:
          `模型未完成 · ${String(r.error||'模型回答不可用').slice(0,135)} · ${String(r.errorCode||'unclassified').replace(/[^a-z0-9_-]/g,'').slice(0,50)}${detail} · ${partial?`Life 局部接收 ${partial} 格`:'Life 未接收'}`));
    }
    if(payload?.subtitle?.source==='local-asr'||payload?.speechAttempt?.status==='asr-success'){
      const cacheHit=payload?.subtitle?.cacheHit===true||payload?.speechAttempt?.cacheHit===true;
      const lang=payload?.subtitle?.languageMode||payload?.speechAttempt?.languageMode||'未知';
      const inferenceDevice=payload?.subtitle?.inferenceDevice||payload?.speechAttempt?.inferenceDevice;
      const deviceLabel=cacheHit?'命中缓存，本轮未推理':inferenceDevice==='cuda'?'NVIDIA GPU (CUDA)':inferenceDevice==='cpu'?'CPU':'未报告';
      cards.appendChild(debugCard('Whisper 转写复用与语种',
        (cacheHit?'本轮复用之前的本机转写缓存（未重新推理）':'本轮没有缓存命中记录（可能执行了新的转写）')+
        ' · 语言模式：'+({auto:'自动检测',zh:'中文',en:'英文'}[lang]||'未提供')+
        ' · 本轮设备：'+deviceLabel+
        ' · 机器识别内容仍需核对'));
    }
    cards.appendChild(debugCard('语音／字幕',speech.source==='machine-asr'&&speech.audioCoverage==='representative-windows'
      ?'本地 Whisper：仅抽样语音片段，不代表全片转写':speech.source==='machine-asr'&&speech.audioCoverage==='full-audio-attempt'
      ?'本地 Whisper：已尝试整段音轨转写（不代表逐句准确或真正听音频）':speech.source||'未取得'));
    const diagnostic=payload?.phaseDiagnostics||{};
    if(diagnostic.schema==='life-video-phase-diagnostics/v1'){
      const framesUsed=Number(payload?.visual?.sampling?.frames_selected)||Number(payload?.visual?.times?.length)||0;
      const sheetsUsed=Number(payload?.visual?.sampling?.storyboard_count)||0;
      const depthLabels={skim:'略看',standard:'标准',deep:'详看','not-invoked':'未调用'};
      const requested=depthLabels[diagnostic.visualRequestedDepth]||'未知';
      const actual=depthLabels[diagnostic.visualSamplerDepth]||'未知';
      const source={preview:'官方低清预览',adaptive:'真实视频优先','not-invoked':'未调用'}[diagnostic.visualSource]||'未知';
      cards.appendChild(debugCard('本次视觉读取实际配置',
        `请求 ${requested} · 实际采样 ${actual} · ${source} · ${framesUsed} 帧 / ${sheetsUsed} 张分镜；`+
        (diagnostic.globalOverviewMode==='full-global'?'完整全局档位':'常规档位')+
        '。对比 Life 识图时应核对实际帧数与分镜数，而非仅核对 BV。'));
      const seconds=v=>Number.isFinite(v)?(v/1000).toFixed(1)+' 秒':'未测量';
      cards.appendChild(debugCard('本轮实际耗时',
        '元数据 '+seconds(diagnostic.metadataMs)+' · 字幕/语音 '+seconds(diagnostic.speechMs)+
        ' · 视觉 '+seconds(diagnostic.visualMs)+' · 汇总 '+seconds(diagnostic.assemblyMs)+
        ' · 总计 '+seconds(diagnostic.totalMs)+
        (diagnostic.visualCompletedBeforeSpeech?' · 视觉先于语音完成':'')));
      const asrTools=[];
      if(Number.isFinite(diagnostic.subtitleToolMs))asrTools.push('字幕工具 '+seconds(diagnostic.subtitleToolMs));
      if(Number.isFinite(diagnostic.asrToolMs))asrTools.push('ASR MCP 调用 '+seconds(diagnostic.asrToolMs));
      const mt=diagnostic.asrMcpTimings;
      if(mt?.schema==='life-asr-mcp-worker-timings/v1'&&Number.isFinite(mt.handlerMs)){
        asrTools.push('MCP 处理 '+seconds(mt.handlerMs));
        asrTools.push('ASR 子进程启动 '+seconds(mt.spawnMs));
        asrTools.push('子进程运行及管道回收 '+seconds(mt.childAndPipeMs));
        if(Number.isFinite(diagnostic.asrToolMs))asrTools.push('MCP 调度/传输等未归属等待 '+
          seconds(Math.max(0,diagnostic.asrToolMs-mt.handlerMs)));
      }
      if(asrTools.length)cards.appendChild(debugCard('字幕与 ASR 外层耗时',asrTools.join(' · ')));
      const asrTimes=payload?.subtitle?.timings||payload?.speechAttempt?.timings;
      if(asrTimes?.schema==='life-asr-phase-timings/v1')cards.appendChild(debugCard('Whisper 耗时拆分',
        '完整音轨下载 '+seconds(asrTimes.audioDownloadMs)+' · 模型加载 '+seconds(asrTimes.modelLoadMs)+
        ' · 音频切片 '+seconds(asrTimes.clipExtractionMs)+' · 推理 '+seconds(asrTimes.inferenceMs)+
        ' · 总计 '+seconds(asrTimes.totalMs)));
    }
    cards.appendChild(debugCard('静帧 OCR',Array.isArray(handoff.ocr)?String(handoff.ocr.length)+' 个时间点':'无结果'));
    cards.appendChild(debugCard('Life 时间轴',String(handoff.timeAlignment?.anchors?.length||0)+' 个锚点，语义互证待 Life 判断'));
    cards.appendChild(debugCard('证据覆盖等级',handoff.coverageAssessment?.level||'无可信视频证据'));
    const imageGallery=$('video-debug-images');
    const imageLightbox=$('video-debug-lightbox');
    const imageReceipts=(videoDebugMode==='life'?videoDebugState?.lastLife?.images:job?.images)||[];
    imageGallery.replaceChildren();
    const validImageReceipts=imageReceipts.filter(r=>/^[a-f0-9]{32}$/.test(String(r.id||''))&&Array.isArray(r.images));
    // Polling every 1.8s must NOT close a user-opened viewer. Only invalidate
    // it if this image disappears from the account/job-scoped receipts.
    if(imageLightbox?.open && !validImageReceipts.some(r=>
      r.images.some(x=>r.id+'/'+x.file===imageLightbox.dataset.imageKey)))imageLightbox.close();
    if(!validImageReceipts.length){imageGallery.textContent='这轮没有可展示的实际 JPEG：可能尚未识图、命中了旧缓存，或原图已超过 30 分钟保留期。';}
    else for(const receipt of validImageReceipts){
      const isLowRes=receipt.images.some(x=>String(x.resolution||'').includes('低清'));
      const heading=node('strong',receipt.kind==='focus'?(isLowRes?'局部复查 · 官方低清预览分镜':'局部复查 · 原视频12格分镜与逐帧图片（最高360p）'):(isLowRes?'全局观察 · 官方低清预览分镜':'全局观察 · 原视频分镜拼图'));
      imageGallery.appendChild(heading);
      const strip=node('div','','video-debug-image-grid');
      for(const item of receipt.images){
        if(!/^(?:storyboard|focus)-\d{2}\.jpg$/.test(item.file))continue;
        const figure=document.createElement('figure'),img=document.createElement('img'),caption=document.createElement('figcaption');
        img.src='/api/bili-duty/video-perception-debug/image/'+receipt.id+'/'+item.file;
        img.alt=(String(item.resolution||'').includes('低清')?'官方低清预览分镜':receipt.kind==='focus'&&item.file==='focus-00.jpg'?'真实局部视频分镜拼图':receipt.kind==='focus'?'真实局部复查帧':'真实解码分镜图')+'，采样时刻 '+(item.times||[]).join('、')+' 秒';
        img.loading='lazy';img.decoding='async';
        caption.textContent=(item.times||[]).map(t=>Number(t).toFixed(1)+'s').join(' · ')+' · '+(item.resolution||'实际采样');
        const zoomButton=document.createElement('button');
        zoomButton.type='button';zoomButton.className='video-debug-image-zoom';
        zoomButton.setAttribute('aria-label','放大查看：'+img.alt);
        zoomButton.title='点击放大查看';zoomButton.appendChild(img);
        zoomButton.addEventListener('click',()=>{
          // Only copy the URL generated from a validated same-account image receipt.
          // Keep the user on this same-origin management page; no public image URL.
          if(!imageLightbox||typeof imageLightbox.showModal!=='function')return;
          const enlarged=$('video-debug-lightbox-image');
          imageLightbox.dataset.imageKey=receipt.id+'/'+item.file;
          enlarged.src=img.src;enlarged.alt=img.alt;
          $('video-debug-lightbox-caption').textContent=caption.textContent;
          showNativeDialog(imageLightbox);
        });
        figure.append(zoomButton,caption);strip.appendChild(figure);
      }
      imageGallery.appendChild(strip);
    }
    // The full JSON below remains an exact diagnostic/replay export. This tab
    // is a readable visual view: retain original attempts and normalized board
    // receipts; reference identical downstream descriptions instead of copying.
    const visualView={...(payload?.visual||{})};
    const visualReceipts=Array.isArray(visualView.visionBoardReceipts)?visualView.visionBoardReceipts.filter(Boolean):[];
    const normalizedBoards=visualReceipts.filter(r=>r.status==='analyzed'&&r.description);
    const combined=normalizedBoards.map(r=>`分镜图${r.index}（模型生成；时间与画面语义未经逐帧核实）：\n${r.description}`).join('\n\n');
    const combinedRef='overviewVisual.visionBoardReceipts (analyzed boards in index order)';
    if(combined&&visualView.description===combined){delete visualView.description;visualView.descriptionRef=combinedRef;}
    if(combined&&visualView.visionPartialDescription===combined.slice(0,4800)){
      delete visualView.visionPartialDescription;visualView.visionPartialDescriptionRef=combinedRef;
    }
    const perceptionView={...(handoff.video||{})};
    if(perceptionView.modelDescription&&perceptionView.modelDescription===payload?.visual?.description){
      delete perceptionView.modelDescription;
      perceptionView.modelDescriptionRef=visualView.descriptionRef||'overviewVisual.description';
    }
    perceptionView.boardInterpretations=(perceptionView.boardInterpretations||[]).map(r=>{
      const raw=visualReceipts.find(b=>b.index===r.index);
      if(!raw||r.description!==raw.description)return r;
      const {description,...rest}=r;
      return {...rest,descriptionRef:'overviewVisual.visionBoardReceipts[index='+r.index+'].description'};
    });
    perceptionView.observations=(perceptionView.observations||[]).map(r=>{
      const raw=visualReceipts.find(b=>b.index===r.boardIndex);
      const ref=raw&&r.description===raw.description?'overviewVisual.visionBoardReceipts[index='+r.boardIndex+'].description':
        r.description&&r.description===payload?.visual?.description?(visualView.descriptionRef||'overviewVisual.description'):null;
      if(!ref)return r;
      const {description,...rest}=r;
      return {...rest,descriptionRef:ref};
    });
    if(Array.isArray(perceptionView.partialCellObservations))perceptionView.partialCellObservations=perceptionView.partialCellObservations.map(r=>{
      const raw=visualReceipts.find(b=>b.index===r.boardIndex);
      const text=raw?.status==='analyzed'?raw.description?.split(/\r?\n/)[r.cellIndex-1]:raw?.partialCells?.find(c=>c.cellIndex===r.cellIndex)?.description;
      const match=typeof text==='string'?/^R\d+C\d+ \[\d{1,3}:[0-5]\d\]：([^\r\n]+)$/u.exec(text):null;
      if(!match||match[1].slice(0,160)!==r.description)return r;
      const {description,...rest}=r;
      return {...rest,descriptionRef:'overviewVisual.visionBoardReceipts[index='+r.boardIndex+'] cell '+r.cellIndex};
    });
    $('video-debug-visual').textContent=payload?JSON.stringify({overviewVisual:visualView,overviewEvidence:payload.videoEvidence?.sources?.filter(x=>/visual|frames/.test(x.kind)),overviewPerception:perceptionView,...(twoStage?{postOverviewLifeChoice:twoStage}:{}),...(ownerFocusResult?{ownerManualFocus:ownerFocusResult}:{})},null,2):'尚无视觉回执';
    $('video-debug-speech').textContent=payload?JSON.stringify({subtitleOrAsr:payload.subtitle,speech:handoff.speech},null,2):'尚无字幕或语音回执';
    $('video-debug-timeline').textContent=payload?JSON.stringify({ocr:handoff.ocr,perceptionTimeline:payload.perceptionTimeline,review:handoff.review,coverageAssessment:handoff.coverageAssessment},null,2):'尚无 OCR 或时间轴';
    $('video-debug-json').textContent=payload?JSON.stringify(payload,null,2):
      videoDebugMode==='life'?(actual?'真实记录暂不可读取':'最近 30 分钟无真实 Life 观看回执'):'试运行尚未产生成功的 Life 输入';
  };
  $('video-debug-lightbox-close').addEventListener('click',()=>$('video-debug-lightbox').close());
  $('video-debug-lightbox').addEventListener('close',()=>{
    // Images are short-lived diagnostics; avoid retaining an old JPEG after close.
    $('video-debug-lightbox-image').removeAttribute('src');
    $('video-debug-lightbox-image').alt='';
    delete $('video-debug-lightbox').dataset.imageKey;
    $('video-debug-lightbox-caption').textContent='';
  });
  const refreshVideoDebug=async(force=false,pageScope=null)=>{pageScope?.check();
    try{videoDebugState=await request('/video-perception-debug',undefined, {pageScope});
      await checkVideoDebugService({force},pageScope);renderVideoDebug();
      if(videoDebugState.job?.status==='running'){
        if(!videoDebugTimer)videoDebugTimer=setTimeout(()=>{videoDebugTimer=null;refreshVideoDebug()},1800);
      }else{clearTimeout(videoDebugTimer);videoDebugTimer=null;}
    }catch(e){pageScope?.check();$('video-debug-progress').textContent='视频调试暂不可用：'+String(e?.message||e).slice(0,180);
      clearTimeout(videoDebugTimer);videoDebugTimer=null;}
  };
  const explainVideoDebugSource=()=>{
    const mode=$('video-debug-source').value,depth=$('video-debug-depth');
    if(['life-two-stage','owner-focus'].includes(mode))depth.value='standard';
    depth.disabled=['life-two-stage','owner-focus'].includes(mode);
    const label=$('video-debug-source-explain');
    if(label)label.textContent=mode==='life-two-stage'
      ?'真正的两阶段链路：先按已保存的12/24/48帧档位全局识图（每张12格），再由真实 Life 决定是否深入；拒绝即停止。'
      :mode==='owner-focus'
      ?'主人专项：先全局识图并展示已验证的采样时间，再由你选择一处读取原视频最高360p画面，校验识图回执。不会请求 Life 同意或写入观看经历。'
      :'单阶段专项仅运行当前来源，不触发 Life 看后的二次判断。要测试完整链路请切换到「完整两阶段」。';
  };
  $('video-debug-source').addEventListener('change',explainVideoDebugSource);
  explainVideoDebugSource();
  $('video-debug-run').addEventListener('click',()=>run(async()=>{
    const bvid=String($('video-debug-bvid').value||'').trim();
    if(!/^BV[A-Za-z0-9]{10}$/.test(bvid))throw Error('请填写真实有效的 BV 号');
    const sourceMode=$('video-debug-source').value;
    if($('video-debug-depth').value!=='skim'||['life-two-stage','owner-focus'].includes(sourceMode))await requireVideoDebugService();
    const sourceLabel=sourceMode==='life-two-stage'?'完整两阶段 · Life 真实二次决策':sourceMode==='owner-focus'?'主人局部识图专项 · 先选可信时间点':sourceMode==='adaptive'?'单阶段原视频 FFmpeg 取帧专项':'单阶段官方 videoshot 全局概览';
    const proceed=await confirmAction({title:'开始视频感知只读验收',description:'本次验证「'+sourceLabel+'」。'+(sourceMode==='life-two-stage'?'先按所选分镜档位进行官方 videoshot 全局识图，之后调用真实 Life 意愿模型，由她决定是否使用第二次视觉模型识别真实片段；如果拒绝就停止。':sourceMode==='owner-focus'?'先生成官方全局分镜及可信时间选项，下一步再由你指定局部原视频片段，不请求 Life 的自主决定。':'仅执行当前指定的一次视觉识别，不触发 Life 第二次判断。')+' 可能产生视觉模型费用和 B站读取流量。不会创建 Life 观看经历或公开发送。',confirmLabel:'开始只读验收'});
    if(!proceed)return;
    const data=await request('/video-perception-debug/run',{bvid,depth:$('video-debug-depth').value,sourceMode});
    videoDebugMode='test';videoDebugState={ok:true,job:{id:data.id,status:'running',stage:'后台任务已受理',step:0,sourceMode}};renderVideoDebug();message('已启动'+sourceLabel+'只读验收：'+String(data.id||'').slice(0,8));
    await refreshVideoDebug();
  }));
  $('video-debug-owner-focus-run').addEventListener('click',()=>run(async()=>{
    const job=videoDebugState?.job;
    if(job?.sourceMode!=='owner-focus'||job.ownerFocus?.status!=='awaiting-selection')throw Error('先完成主人专项的全局识图，再选择时间点');
    const atSeconds=Number($('video-debug-owner-focus-anchor').value);
    const durationSeconds=Number($('video-debug-owner-focus-duration').value);
    if(!job.ownerFocus.anchors.includes(atSeconds))throw Error('时间必须来自本轮经过验证的采样列表');
    await requireVideoDebugService();
    const proceed=await confirmAction({title:'验收局部原视频识图',description:`将从已验证 ${atSeconds} 秒附近读取 ${durationSeconds} 秒的原视频片段，最高360p。产生B站读取流量和视觉模型调用；不经过 Life 意愿、不记真实观看经历、不外发。`,confirmLabel:'执行主人局部验收'});
    if(!proceed)return;
    const data=await request('/video-perception-debug/focus',{jobId:job.id,atSeconds,durationSeconds});
    videoDebugState.job.status='running';videoDebugState.job.stage='主人局部原视频识图开始';
    message('主人局部专项已启动：'+String(data.id||'').slice(0,8));await refreshVideoDebug();
  }));
  $('video-debug-read-review').addEventListener('click',()=>run(async()=>{
    await loadReadActionExecutions();
    $('read-action-executions-section').scrollIntoView({behavior:'smooth',block:'start'});
  }));
  $('video-debug-refresh').addEventListener('click',()=>run(()=>refreshVideoDebug(true)));
  $('video-debug-show-test').addEventListener('click',()=>{videoDebugMode='test';renderVideoDebug()});
  $('video-debug-show-life').addEventListener('click',()=>{videoDebugMode='life';renderVideoDebug()});
  $('video-debug-copy').addEventListener('click',()=>run(async()=>{
    const payload=debugViewPayload();if(!payload)throw Error('当前没有可复制的完整 Life 输入');
    await navigator.clipboard.writeText(JSON.stringify(payload,null,2));message('已复制当前完整 Life JSON；请谨慎分享第三方文字内容');
  }));
  $('diag-refresh').addEventListener('click',()=>run(loadDiagnostics));

  let pluginStatusBusy=false;
  const pluginText=(id,value)=>{$('plugin-'+id).textContent=value};
  const pluginPercent=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=100?n:null;
  const pluginGiB=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0?(n/1073741824).toFixed(1)+' GiB':'未知';
  const pluginRatio=(used,total)=>typeof used==='number'&&typeof total==='number'&&total>0?pluginPercent(Math.round(used/total*100)):null;
  const renderPluginStatus=(data)=>{
    const r=data?.resources||{},gpu=r.gpu,storage=data?.storage;
    for(const [id,value,detail] of [['gpu',pluginRatio(gpu?.used,gpu?.total),gpu?`${pluginGiB(gpu.used)} / ${pluginGiB(gpu.total)} · ${gpu.count} 张 NVIDIA`:'遥测不可用'],['cpu',pluginPercent(r.cpu),'整机 · 两次采样']]){
      const liquid=$('plugin-'+id+'-liquid');liquid.hidden=value===null||value===0;liquid.style.height=(value??0)+'%';pluginText(id+'-value',value===null?'未知':value+'%');pluginText(id+'-detail',detail);
    }
    for(const [id,used,total,label] of [['ram',r.ram?.used,r.ram?.total,r.ram?`${pluginGiB(r.ram.used)} / ${pluginGiB(r.ram.total)}`:'未知'],['core',storage?.core?storage.core.total-storage.core.free:null,storage?.core?.total,storage?.core?'剩余 '+pluginGiB(storage.core.free):'未知'],['large',storage?.large?storage.large.total-storage.large.free:null,storage?.large?.total,storage?.configured===false?'未单独分盘':storage?.large?'剩余 '+pluginGiB(storage.large.free):'路径或容量未知']]){
      const value=pluginRatio(used,total),fill=$('plugin-'+id+'-fill');fill.hidden=value===null;fill.style.width=(value??0)+'%';pluginText(id+'-detail',label);
    }
    pluginText('host',r.hostRam!=null?`DSH 宿主进程 CPU ${r.hostCpu==null?'未知':r.hostCpu+'%'} · RSS ${pluginGiB(r.hostRam)}；不含独立模型子进程。`:'宿主进程资源未知；不含独立模型子进程。');
    const mode=x=>x==='cpu'?'仅 CPU':x==='auto'?'自动适配':'未知',rt=data?.runtime;
    pluginText('runtime',rt?`已配置：${mode(rt.requested)} · 当前：${mode(rt.effective)}${rt.effective&&rt.requested!==rt.effective?' · 待重启':''}`:'运行模式未知');
    const labels={ready:'已就绪',running:'观察任务中',starting:'启动中',preparing:'准备中',assets:'资源已齐',missing:'资源未齐',failed:'未完成',unknown:'未知'};
    for(const id of ['embedding','vision','whisper']){
      const m=data?.models?.[id],state=Object.hasOwn(labels,m?.state)?m.state:'unknown',row=$('plugin-'+id+'-model'),p=$('plugin-'+id+'-progress');row.dataset.state=state;
      pluginText(id+'-state',labels[state]);pluginText(id+'-detail',m?[m.name,m.enabled===true?'已启用':m.enabled===false?'未启用':'启用状态未知',m.backend?`后端 ${m.backend}`:m.lastBackend?`最近启动 ${m.lastBackend}（非当前推理证明）`:'实际后端未确认'].filter(Boolean).join(' · '):'尚未取得状态');
      p.hidden=state!=='preparing';const percent=pluginPercent(m?.progress);if(percent===null)p.removeAttribute('value');else p.value=percent;
    }
    const life=data?.life,state=!life?'unknown':life.busy?'busy':life.running?'waiting':'stopped';
    $('plugin-life-current').dataset.state=state;
    pluginText('life-active',({unknown:'状态未知',busy:'正在处理 Life 轮次',waiting:'等待下一次考虑',stopped:'调度未运行'})[state]);
    const nextReason=({'allowed-hours':'等待活动时段','daily-quota-reset':'等待每日额度重置','model-retry':'等待模型退避结束','base-interval':'等待考虑间隔','episode-due':'已有探索待考虑','disabled':'调度已关闭','session-integration-paused':'宿主会话已暂停'})[life?.nextDecisionReason];
    pluginText('life-detail',!life?'尚未取得调度回执。':life.busy?'具体执行与回执见自主生活页。':life.running?(nextReason||'本地调度运行中；尚无新行动回执。'):'本地调度未运行，不等于鱼鱼主动休息。');
    pluginText('life-wait',life?.running&&life.nextDecisionAt?formatLocalTime(life.nextDecisionAt):'尚未安排');
    pluginText('life-last',life?.lastAt?formatLocalTime(life.lastAt):'暂无记录');
    const h=$('plugin-health');h.replaceChildren(node('p',data?.health?.state==='no-current-alert'?'当前本机记录未发现告警（不代表实时联网验证）。':data?.health?.state==='degraded'?'存在需要检查的运行状态。':'健康状态未知'));
    for(const issue of data?.health?.issues||[])h.append(node('p',issue.title,'ps-alert'));
    const b=data?.bridge,p=data?.platform,e=data?.models?.embedding,bk=data?.backup;
    pluginText('bridge',!b?'未知':b.archived?'绑定已归档':b.live?'绑定会话在线':b.bound?'已绑定 · 未确认在线':'尚未绑定');pluginText('platform',!p?'未知':!p.enabled?'未启用':p.ready?'平台前置条件就绪':'前置条件未就绪');pluginText('index',!e?'未知':e.indexReady?'已就绪':'尚未就绪');pluginText('backup',!bk?'未知':!bk.enabled?'自动备份关闭':bk.configured?'已配置 · 不代表备份成功':'待指定目录');
    pluginText('sampled',data?.at?'本机采样 · '+formatLocalTime(data.at):'本机状态不可用，请检查宿主连接后重试');
    const build=data?.pluginBuild,buildEl=$('plugin-build');if(buildEl)buildEl.textContent=build?'版本 '+(build.version||'未知')+' · 启动时接收核心源码 SHA-256：'+(build.fingerprint||'未知')+' · 包元数据 Git Commit：'+(build.gitHead||'未提供')+' · 启动采样：'+(build.observedAt?formatLocalTime(build.observedAt):'未知'):'启动源码标识尚未读取';
  };
  const refreshPluginStatus=async({background=false}={})=>{
    if(!document.hidden){void loadRuntimeControls({background:true});if($('disaster-restore-dialog')?.open||runtimeControlState?.disasterPending||['waiting','running'].includes(disasterJob?.status)||(disasterJob?.status==='completed'&&!$('restore-reservation-banner').hidden))void disasterStatus().catch(()=>{})}
    if(document.hidden||active!=='reports'||pluginStatusBusy)return;pluginStatusBusy=true;$('plugin-refresh').disabled=true;
    try{const data=await request('/runtime-status',undefined,{background});if(active==='reports'&&!document.hidden)renderPluginStatus(data)}catch{if(active==='reports')renderPluginStatus(null)}
    finally{pluginStatusBusy=false;$('plugin-refresh').disabled=false}
  };
  $('plugin-refresh').addEventListener('click',()=>void refreshPluginStatus());
  $('plugin-motion').addEventListener('click',()=>{const root=$('plugin-status'),pause=root.dataset.paused!=='true';root.dataset.paused=String(pause);$('plugin-motion').setAttribute('aria-pressed',String(pause));pluginText('motion',pause?'恢复动画':'暂停动画')});
  const logCategory={other:'其他',memory:'记忆',video:'视频',model:'模型',network:'网络',timeout:'超时','rate-limit':'请求保护',auth:'授权',storage:'存储'};
  let reportEpoch=0,reportSummary=null;
  const loadReport=async(pageScope=null)=>{pageScope?.check();
    const epoch=++reportEpoch,content=$('report-content'),meta=$('report-meta');
    reportSummary=null;$('report-summary-text').hidden=true;$('report-summary-text').value='';
    meta.textContent='正在读取本机日志…';content.setAttribute('aria-busy','true');
    try{
      const data=await request('/runtime-logs?level='+$('report-level').value,undefined, {pageScope});
      if(epoch!==reportEpoch)return;
      $('report-matched').textContent=String(data.matched??'—');$('report-errors').textContent=String(data.errors??'—');$('report-omitted').textContent=String(data.omitted??'—');
      reportSummary=data.format==='runtime-log-summary/v2'&&data.rawIncluded===false?data:null;
      const retention=data.retention;
      meta.textContent='显示最近最多 80 条安全事件摘要；时间按浏览器本地时区显示。'+(retention?` 日志保留策略：${retention.days} 天，每文件上限 ${retention.maxBytesPerFile/1048576} MiB，启动及每 ${retention.sweepMinutes} 分钟清理；占用时下次重试。`:'')+(data.omitted?' 列表仅显示最近匹配事件，可导出原始日志文件。':'');
      $('report-coverage').replaceChildren(...(data.coverage||[]).map(c=>node('p',`${c.source}：${c.status==='read'?(c.truncated?'仅读取尾部':'已读取')+' · '+(c.records??'—')+' 条事件':c.status==='absent'?'文件不存在':'读取不可用'}`)));
      const fragment=document.createDocumentFragment();let historical=false;
      for(const r of data.rows||[]){
        if(!r.time&&!historical){fragment.append(node('h3','历史输出 · 未记录时间','runtime-log-history'));historical=true}
        const level=['error','warning','info'].includes(r.level)?r.level:'info',card=node('article','','runtime-log-event');card.dataset.level=level;
        const title=node('div','','runtime-log-heading');add(title,node('strong',r.message||'未分类运行记录'),node('span',{error:'ERROR · 错误',warning:'WARN · 警告',info:'INFO · 运行'}[level],'runtime-log-level'));card.append(title);
        if(r.detail)card.append(node('p',r.detail,'runtime-log-detail'));
        if(Array.isArray(r.counts)&&r.counts.length){const counts=node('div','','runtime-log-counts');for(const item of r.counts)counts.append(node('span',`${item.label} ${item.value}`));card.append(counts)}
        const details=node('div','','runtime-log-meta');add(details,node('span',r.time?formatLocalTime(r.time):'未记录时间'),node('span',logCategory[r.category]||'其他'),node('span',r.source||'来源未知'),r.reason?node('span',r.reason):null,r.lineCount>1?node('span',`${r.lineCount} 行相关输出`):null);card.append(details);fragment.append(card);
      }
      content.replaceChildren(fragment);if(!content.childElementCount)content.append(node('p','当前日志范围内没有匹配事件。','runtime-log-empty'));
    }catch(e){pageScope?.check();if(epoch===reportEpoch){meta.textContent='日志读取失败，请重试。';content.replaceChildren(node('p','未取得日志数据。','runtime-log-empty'));$('report-coverage').replaceChildren();for(const id of ['report-matched','report-errors','report-omitted'])$(id).textContent='—';throw e}}
    finally{if(epoch===reportEpoch)content.removeAttribute('aria-busy')}
  };
  $('report-load').addEventListener('click',()=>run(loadReport));$('report-level').addEventListener('change',()=>run(loadReport));
  $('report-summary-copy').addEventListener('click',async()=>{
    // Re-read the original safe projection for this click; never copy raw ZIP data.
    try{await loadReport();if(!reportSummary)throw Error('尚未取得安全日志摘要');
      const {capturedAt,matched,errors,omitted,rows}=reportSummary,field=$('report-summary-text');
      field.value=['大肥鱼安全运行日志摘要 '+String(capturedAt||''),'匹配 '+matched+' · 错误 '+errors+' · 省略 '+omitted,...rows.map(r=>[r.time,r.level,r.source,r.message,r.detail,r.reason,...(r.counts||[]).map(c=>c.label+' '+c.value)].filter(Boolean).join(' · '))].join('\n');
      field.hidden=false;try{await navigator.clipboard.writeText(field.value);message('已复制安全日志摘要（不包含原始日志）。')}catch{field.focus();field.select();message('请长按摘要手动复制。')}
    }catch(e){message(String(e?.message||'读取日志摘要失败'),true)}
  });
  let reportDownloadUrl='',reportDownloadFile=null;
  const showReportDownload=(blob,filename,downloadPath='')=>{
    if(reportDownloadUrl)URL.revokeObjectURL(reportDownloadUrl);
    reportDownloadUrl=URL.createObjectURL(blob);reportDownloadFile=null;
    try{if(typeof navigator.share==='function'&&typeof navigator.canShare==='function'){const file=new File([blob],filename,{type:'application/zip'});if(navigator.canShare({files:[file]}))reportDownloadFile=file}}catch{}
    const link=$('report-download-link');
    const direct=mobileLocal()&&/^\/api\/bili-duty\/runtime-report-download\?ticket=[a-f0-9-]{36}$/i.test(downloadPath);
    link.href=direct?downloadPath:reportDownloadUrl;link.download=filename;link.referrerPolicy='no-referrer';
    if(direct)link.removeAttribute('download'); // native WebView receives an HTTP attachment, not a blob URL
    $('report-download-copy-link').hidden=!direct;$('report-download-address').hidden=true;$('report-download-address').value=direct?link.href:'';
    $('report-download-feedback').textContent=direct?(document.documentElement?.dataset?.goLocalManagement==='1'?'推荐使用日志区「保存简单日志到手机」或「保存运行诊断到手机」：先在 DSH Go 设置中开启「访问手机文件」，无需外部浏览器。':'若内置页面未响应，可尝试系统分享。')+' HTTP 地址仅在已认证的同一 DSH 会话中有效（10 分钟），外部浏览器可能无法访问。请勿公开，也可复制安全日志摘要。':'保存请求是否落盘由客户端决定。';
    $('report-download-detail').textContent='ZIP 已生成：'+filename+'（'+(blob.size/1048576).toFixed(2)+' MiB）。请点击保存 ZIP；系统支持时也可分享／保存到文件。保存位置由客户端决定，插件无法确认。';
    $('report-download-result').hidden=false;
    $('report-download-share').hidden=!reportDownloadFile;
    if(!mobileLocal())link.click();
    message('ZIP 已生成，请查看日志区的保存入口。');
  };
  $('report-download-link').addEventListener('click',()=>{if(mobileLocal())$('report-download-feedback').textContent='已请求客户端下载；插件无法确认保存。若无反应，请使用手机下载目录（Go）、系统分享或安全日志摘要。'});
  $('report-download-copy-link').addEventListener('click',async()=>{const field=$('report-download-address');field.hidden=false;try{await navigator.clipboard.writeText(field.value);message('已复制本机下载地址；仍需 DSH 宿主 owner 登录。')}catch{field.focus();field.select();message('请长按地址手动复制。')}});
  $('report-download-share').addEventListener('click',async()=>{if(!reportDownloadFile)return;try{await navigator.share({files:[reportDownloadFile]});message('已交给系统分享；请确认保存位置。')}catch(e){if(e?.name!=='AbortError')message('系统分享失败，请使用保存 ZIP 或在支持下载的浏览器打开管理中心。',true)}});
  if(typeof window.addEventListener==='function')window.addEventListener('pagehide',()=>{if(reportDownloadUrl)URL.revokeObjectURL(reportDownloadUrl);reportDownloadUrl='';reportDownloadFile=null},{once:true});
  const goReportLocal=document.documentElement?.dataset?.goLocalManagement==='1';
  $('report-phone-save').hidden=!goReportLocal;
  if(goReportLocal){
    $('report-export').textContent='保存简单日志到手机';
    $('report-export-full').textContent='保存运行诊断到手机（推荐）';
    $('report-export-private').hidden=true;
  }
  const exportReportToPhone=async(full=false)=>{
    if(!goReportLocal||mobileViewOnly)throw Error('仅支持 DSH Go 本机引擎');
    if(!await confirmAction({title:full?'保存运行诊断到手机？':'保存简单日志到手机？',description:(full?'本包为跨平台运行诊断，不含完整原始业务目录、SQLite 快照及私人账本文件。':'本包为简单运行日志 ZIP。')+' 将写入手机共享 Download；原始日志可能含敏感信息，保存后请核查内容再分享。请先在 DSH Go 设置中开启「访问手机文件」。不会上传日志或覆盖已有文件。',confirmLabel:'保存到手机'}))return;
    const feedback=$('report-phone-feedback');feedback.textContent='正在收集、写入并核验手机下载目录…';
    try{
      const response=await fetch(API+(full?'/runtime-diagnostics-export':'/runtime-logs-export')+'?delivery=phone',{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',cache:'no-store',headers:{'Content-Type':'application/json','x-dafeiyu-management-intent':'1'},body:JSON.stringify(full?{confirmation:'EXPORT_BUSINESS_LOGS',phoneConfirmation:'EXPORT_TO_PHONE'}:{confirmation:'EXPORT_TO_PHONE'}),signal:AbortSignal.timeout(full?330000:30000)});
      let saved;try{saved=await response.json()}catch{}
      if(!response.ok||saved?.ok!==true||typeof saved.filename!=='string'||typeof saved.bytes!=='number')throw Error(saved?.error||'未取得文件保存回执（HTTP '+response.status+'）');
      feedback.textContent='已写入并核验 Download/'+saved.filename+'（'+saved.bytes+' 字节）。请打开手机文件管理器 → 下载 查找；若不可见，请检查 Go 手机文件访问权限。';message('日志 ZIP 已写入并核验。');
    }catch(e){feedback.textContent=String(e?.message||'手机文件保存未确认')+' 可重试或复制安全日志摘要；若请求超时，请先查看下载目录，避免重复导出。';throw e}
  };
  $('report-export').addEventListener('click',()=>run(async()=>{
    if(goReportLocal)return exportReportToPhone(false);
    const response=await fetch(API+'/runtime-logs-export'+(mobileLocal()?'?delivery=link':''),{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',cache:'no-store',headers:{'Content-Type':'application/json','x-dafeiyu-management-intent':'1'},body:'{}',signal:AbortSignal.timeout(30000)});
    if(!response.ok||!/^application\/zip(?:;|$)/i.test(response.headers.get('content-type')||'')){let data;try{data=await response.json()}catch{}throw Error(data?.error||'简单日志导出失败（HTTP '+response.status+'）')}
    const blob=await response.blob();if(blob.size<22||blob.size>9*1024*1024)throw Error('未取得有效的简单日志 ZIP');
    showReportDownload(blob,'dafeiyu-simple-logs.zip',response.headers.get('x-dafeiyu-report-download')||'');
  }));

  if(mobileLocal()&&!goReportLocal){$('report-export-full').textContent='运行诊断（推荐）';$('report-export-private').textContent='完整私人诊断（电脑端）';}
  const exportFullDiagnostics=async(privateExport=false)=>{
    if(privateExport&&mobileLocal())throw Error('手机端暂不支持完整私人诊断；可先导出运行诊断。');
    if(mobileViewOnly)throw Error(mobileDesktopHint);
    if(!await confirmAction(privateExport?{title:'导出完整私人诊断？',description:'包含私信正文、私人记忆、关系、业务记录、实时调度诊断及开发版模型原始输入输出。原始日志和自由文本仍可能含敏感信息；请仅在可信电脑保存，核查后再分享。默认不包含二进制视觉证据。',confirmLabel:'确认导出私人诊断'}:{title:'导出完整运行诊断？',description:mobileLocal()?'导出原始运行日志、业务与实时状态摘要；不含完整原始业务目录及 SQLite 快照。排除私信和私人记忆账本文件。':'导出运行日志、业务、请求保护及实时调度记录；排除私信和私人记忆账本文件。',confirmLabel:'导出运行诊断'}))return;
    message('正在收集完整日志和业务记录，请勿关闭页面…');
    const response=await fetch(API+'/runtime-diagnostics-export'+(mobileLocal()?'?delivery=link':''),{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',cache:'no-store',headers:{'Content-Type':'application/json','x-dafeiyu-management-intent':'1'},body:JSON.stringify({confirmation:privateExport?'EXPORT_PRIVATE_MEMORY_DIAGNOSTICS':'EXPORT_BUSINESS_LOGS'}),signal:AbortSignal.timeout(330000)});
    if(!response.ok||!/^application\/zip(?:;|$)/i.test(response.headers.get('content-type')||'')){let data;try{data=await response.json()}catch{}throw Error(data?.error||'完整日志导出失败（HTTP '+response.status+'），可使用原 BAT 工具。')}
    const blob=await response.blob();if(blob.size<22||blob.size>128*1024*1024)throw Error('未取得有效完整日志 ZIP');
    const portable=(response.headers.get('content-disposition')||'').includes('dafeiyu-portable-diagnostics.zip');
    showReportDownload(blob,portable?'dafeiyu-portable-diagnostics.zip':privateExport?'dafeiyu-private-diagnostics.zip':'dafeiyu-full-logs.zip',response.headers.get('x-dafeiyu-report-download')||'');
    if(portable)$('report-download-detail').textContent+=' 本包为跨平台运行诊断摘要，不含原始业务目录及 SQLite 快照。';
  };
  $('report-export-full').addEventListener('click',()=>run(()=>goReportLocal?exportReportToPhone(true):exportFullDiagnostics(false)));
  $('report-export-private').addEventListener('click',()=>run(()=>exportFullDiagnostics(true)));

  // 展示排序与磁盘存储顺序分离：待审核优先，已拒绝放最后，同状态最近修改在前。
  // 不修改 persona-growth/v1.json 的条目顺序或审计记录。
  // Every sandbox step is a read-only simulation of the real reducer. The
  // browser stores only a playback cursor, never real or fictional episodes.
  const loadPersonalityEvolution=async(sandbox=false,count=12,overrideData=null,pageScope=null)=>{pageScope?.check();
    const isSandbox=sandbox===true||Boolean(overrideData),epoch=++sandboxRenderEpoch;
    const data=overrideData||await request(isSandbox?'/personality-evolution-sandbox?step='+encodeURIComponent(count):'/personality-evolution',undefined, {pageScope});
    if(epoch!==sandboxRenderEpoch)return;
    $('personality-evolution-enabled').disabled=isSandbox;
    $('personality-evolution-save').disabled=isSandbox;
    $('personality-evolution-sandbox-run').hidden=isSandbox;
    $('personality-evolution-sandbox-exit').hidden=!isSandbox;
    $('personality-evolution-sandbox-area').hidden=!isSandbox||aiDebugActive;
    if(isSandbox&&!aiDebugActive){
      $('personality-evolution-timeline-details').open=true;
      $('personality-evolution-sandbox-note').textContent=data.note||'纯内存演示，不更改真实业务数据';
      $('personality-evolution-sandbox-context').textContent=data.previewContext||'尚未形成影响提示词的成长倾向';
      $('personality-evolution-sandbox-progress').textContent='模拟第 '+data.step+' 段经历 · 虚构日期 '+data.simulatedDay+' · 第 '+data.cycle+' 轮 · '+(sandboxPlaying?'正在播放':'已暂停');
      $('personality-evolution-sandbox-latest').textContent=data.latest?('最新经历：'+data.latest.detail+' · 评估影响 '+(data.latest.impact??1)+' · 当前阶段：'+({'observed':'萌芽','mixed':'矛盾','developing':'发展中','seed':'起点'}[data.latest.stage]||data.latest.stage)):'尚未发生模拟经历；点击播放或「下一段经历」';
      $('personality-evolution-sandbox-pause').textContent=sandboxPlaying?'⏸ 暂停':'▶ 继续';
      $('personality-evolution-sandbox-speed').value=String(sandboxSpeed);
    }else $('personality-evolution-enabled').checked=data.enabled===true;
    const growing=(data.traits||[]).filter(t=>t.stage==='developing').length;
    $('personality-evolution-status').textContent=isSandbox?(aiDebugActive?'🤖 AI 已评价虚构互动 '+data.step+' 段 · '+growing+' 项发展中（真实数据不受影响）':'🧪 虚构人生第 '+data.step+' 步 · '+growing+' 项发展中（真实数据不受影响）'):data.enabled?'已开启 · 发展中的倾向 '+growing+' 项':'已关闭 · 既有记录保留';
    const traits=$('personality-evolution-traits');traits.replaceChildren();
    const stageName={seed:'尚无成长证据',observed:'萌芽',developing:'发展中',mixed:'存在不同方向的经历'};
    for(const t of data.traits||[]){
      const card=node('article','','card personality-trait');card.dataset.trait=t.id;
      const heading=node('div','','trait-heading');
      const emoji=({social_openness:'💞',curiosity:'✨',assertiveness:'💬',patience:'⏳',boundaries:'🛡️'})[t.id]||'🌱';
      const traitTitle=node('div');add(traitTitle,node('h4',t.label),node('span',stageName[t.stage]||t.stage,'trait-stage'));
      add(heading,node('span',emoji,'trait-icon'),traitTitle);
      add(card,heading,info(t.meaning));
      const evidence=node('div','','trait-evidence'),bar=node('span');bar.style.width=Math.min(100,Math.max(0,(Number(t.evidenceCount)||0)*12))+'%';evidence.setAttribute('role','img');evidence.setAttribute('aria-label',`证据数量显示到约 9 条即满格，实际为 ${t.evidenceCount||0} 条；不代表结识意愿或人格强度`);evidence.title='证据数量示意：约 9 条满格，不代表人格或意愿强度';evidence.appendChild(bar);card.appendChild(evidence);
      add(card,info('证据数量条（约 9 条满格，仅说明记录累积，并非意愿强度） · 可用证据 '+t.evidenceCount+' 条 · 相关日期 '+t.distinctDays+' 天 · 净影响 '+(t.impactScore??0)+'（规则加权，非心理测量） · '+(t.id==='social_openness'?'支持方向的不同陌生观众 '+(t.supportiveStrangers??0)+' 位 · ':'')+'提示词引用 '+t.referenced+' 次（非行为验证）'));
      if(isSandbox){
        const meter=node('progress');meter.max=100;meter.value=t.score;meter.style.width='100%';
        add(card,info('模拟倾向刻度 '+t.score+'/100（并非真实人格测量或目标等级）'),meter);
      }
      if(t.evidenceCount&&!isSandbox){
        add(card,btn('清除此项成长记录',async()=>{
          const yes=await confirmAction({title:'清除人格成长',description:'只清除此项成长人格的本地证据聚合，不会删除原始人生记忆或初始人设。确定吗？',confirmLabel:'确认清除',danger:true});
          if(!yes)return;
          await request('/personality-evolution',{action:'reset-trait',trait:t.id,confirm:true});await loadPersonalityEvolution();message('这条成长倾向已清除');
        },'danger'));
      }
      traits.appendChild(card);
    }
    const timeline=$('personality-evolution-timeline');timeline.replaceChildren();
    for(const e of data.timeline||[]){
      const label=(data.traits||[]).find(t=>t.id===e.trait)?.label||e.trait;
      const stage=e.stage==='reset-by-owner'?'主人清除记录':(stageName[e.stage]||e.stage);
      timeline.appendChild(info((isSandbox?'第 '+e.number+' 段 · ':'')+formatLocalTime(e.at)+' · '+label+' · '+stage+' · 当时证据 '+e.count+' 条'+(e.weight?' · 本次权重 '+e.weight:'')+(isSandbox&&e.detail?' · '+e.detail:'')));
    }
    if(!(data.timeline||[]).length)timeline.append(info(isSandbox?'模拟尚无变化：请推进下一段虚构样本。':'尚无真实人格变化：需要开启实验功能，并积累多次符合校验的真实经历。虚构样本只用于独立沙盒，不会进入真实时间线。'));
  };
  const tickSandbox=async()=>{
    if(!sandboxActive||sandboxBusy||active!=='personality')return;
    sandboxBusy=true;
    try{
      const previous=sandboxStep,next=Math.min(100000,previous+1);
      const epoch=sandboxRenderEpoch;
      await loadPersonalityEvolution(true,next);
      // A reset, exit or navigation can invalidate an in-flight response.
      if(!sandboxActive||active!=='personality'||sandboxStep!==previous||sandboxRenderEpoch!==epoch+1)return;
      sandboxStep=next;rememberSandbox();
      if(next===100000){sandboxPlaying=false;haltSandboxTimer();message('沙盒已达到安全演示上限，点击「从头模拟」可重新开始。')}
    }catch(e){sandboxPlaying=false;haltSandboxTimer();rememberSandbox();$('personality-evolution-sandbox-pause').textContent='▶ 继续';message('沙盒暂停：'+(e?.message||'请求失败'),true)}
    finally{sandboxBusy=false}
  };
  const startSandboxTimer=()=>{
    haltSandboxTimer();
    if(!sandboxActive||!sandboxPlaying||active!=='personality')return;
    sandboxTimer=setInterval(()=>{if(!document.hidden)void tickSandbox()},sandboxSpeed);
  };
  $('personality-evolution-save').addEventListener('click',()=>run(async()=>{
    const enabled=$('personality-evolution-enabled').checked;
    await request('/personality-evolution',{action:'set-enabled',enabled});
    await loadPersonalityEvolution();message(enabled?'已开启人格成长（需要未来的真实经历和反思）':'已暂停人格成长，记录保留');
  }));
  $('personality-evolution-refresh').addEventListener('click',()=>run(async()=>{
    haltSandboxTimer();sandboxActive=false;sandboxPlaying=false;aiDebugActive=false;sandboxRenderEpoch++;rememberSandbox();rememberAiDebug();
    await loadPersonalityEvolution(false);
  }));
  $('personality-evolution-sandbox-run').addEventListener('click',()=>run(async()=>{
    aiDebugActive=false;rememberAiDebug();sandboxActive=true;sandboxPlaying=true;sandboxStep=0;rememberSandbox();
    await tickSandbox();startSandboxTimer();
  }));
  $('personality-evolution-sandbox-pause').addEventListener('click',()=>{
    sandboxPlaying=!sandboxPlaying;rememberSandbox();startSandboxTimer();
    $('personality-evolution-sandbox-pause').textContent=sandboxPlaying?'⏸ 暂停':'▶ 继续';
    $('personality-evolution-sandbox-progress').textContent='模拟第 '+sandboxStep+' 段经历 · '+(sandboxPlaying?'正在播放':'已暂停');
  });
  $('personality-evolution-sandbox-next').addEventListener('click',()=>run(async()=>{
    sandboxPlaying=false;haltSandboxTimer();rememberSandbox();await tickSandbox();
  }));
  $('personality-evolution-sandbox-reset').addEventListener('click',()=>run(async()=>{
    sandboxStep=0;sandboxRenderEpoch++;rememberSandbox();
    await loadPersonalityEvolution(true,0);startSandboxTimer();
  }));
  $('personality-evolution-sandbox-speed').addEventListener('change',()=>{
    sandboxSpeed=Number($('personality-evolution-sandbox-speed').value)||1400;rememberSandbox();startSandboxTimer();
  });
  $('personality-evolution-sandbox-exit').addEventListener('click',()=>run(async()=>{
    haltSandboxTimer();sandboxActive=false;sandboxPlaying=false;aiDebugActive=false;sandboxStep=0;sandboxRenderEpoch++;rememberSandbox();rememberAiDebug();
    await loadPersonalityEvolution(false);
  }));
  const updateAiDebugCount=()=>{$('personality-ai-debug-count').textContent=aiDebugHistory.length+' / 24 段'};
  updateAiDebugCount();
  const syncAiDebugOutcome=()=>{
    const state=$('personality-ai-debug-outcome').value;
    $('personality-ai-debug-reply').disabled=state!=='replied';
    $('personality-ai-debug-decline-row').hidden=state!=='declined';
  };
  $('personality-ai-debug-outcome').addEventListener('change',syncAiDebugOutcome);
  syncAiDebugOutcome();
  $('personality-ai-debug-load-example').addEventListener('click',()=>{
    const type=$('personality-ai-debug-example').value;
    const samples={friendly:['鱼鱼，上次推荐的视频真有意思，谢谢你！下次还想和你聊聊。','哼，既然你喜欢，鱼鱼以后再给你找点有趣的～'],greeting:['你好','你好呀，鱼鱼在这里哦。'],negative:['我不想再和你聊天了，别来找我！','嗯，鱼鱼尊重你的想法，就到这里吧。'],curiosity:['我推荐一个你没接触过的新领域，你愿意了解看看吗？','鱼鱼也很好奇，我想先去了解这方面的知识。'],assertiveness:['我觉得你说的不对，你必须认同我','我有自己的看法，我认为我们可以不同意，但不必吵架。'],patience:['我还是不理解这个问题，能不能再解释一下？','好，鱼鱼可以耐心解释一遍，我们慢慢说。']};
    const row=samples[type]||samples.friendly;
    $('personality-ai-debug-incoming').value=row[0];$('personality-ai-debug-reply').value=row[1];
    $('personality-ai-debug-outcome').value=type==='negative'?'declined':'replied';syncAiDebugOutcome();
  });
  $('personality-ai-debug-evaluate').addEventListener('click',()=>run(async()=>{
    if(aiDebugHistory.length>=24)throw Error('AI沙盒最多24段，请先清空虚构历史');
    const body={history:aiDebugHistory,turn:{
      incoming:$('personality-ai-debug-incoming').value,reply:$('personality-ai-debug-reply').value,
      day:$('personality-ai-debug-day').value,actor:Number($('personality-ai-debug-actor').value),tier:$('personality-ai-debug-tier').value,
      outcome:$('personality-ai-debug-outcome').value,declineReason:$('personality-ai-debug-decline-reason').value
    }};
    // No automatic model loop: this one explicit click sends one fictional chat.
    const result=await request('/personality-evolution-ai-debug',body);
    haltSandboxTimer();sandboxActive=false;sandboxPlaying=false;rememberSandbox();
    aiDebugActive=true;aiDebugHistory.push(result.record);aiDebugPreview=result.preview;
    aiDebugRaw=result.rawModelOutput||'';aiDebugResult=result;rememberAiDebug();updateAiDebugCount();
    $('personality-ai-debug-output').hidden=false;
    $('personality-ai-debug-verdict').textContent=result.accepted?'✓ 已通过真实人格规则，当前影响 '+result.appliedWeight:'未采纳为人格证据（不等于模型调用失败）';
    $('personality-ai-debug-explanation').textContent='AI观察：'+(result.observation||'未提供')
      +'\n本次实际选择：'+(result.record.outcome||'replied')+'\n观众反馈分析：'+JSON.stringify(result.feedbackAssessment||'未单独提供',null,2)
      +'\nAI候选（允许多项）：'+JSON.stringify(result.judgments||[],null,2)
      +'\n逐项核验：'+JSON.stringify(result.evaluations||[],null,2)
      +'\n反馈置信度与人格证据可信度分别列出；不代表心理测量。'
      +'\n模型路由：当前 DSH 宿主无工具模型请求（旧宿主兼容 headless）';
    $('personality-ai-debug-raw').textContent=aiDebugRaw;
    // Advance fictional date/audience for the next explicit click, never run an AI loop.
    const simulatedDay=Date.parse(result.record.day+'T12:00:00Z')+86_400_000;
    if(Number.isFinite(simulatedDay))$('personality-ai-debug-day').value=new Date(simulatedDay).toISOString().slice(0,10);
    $('personality-ai-debug-actor').value=String(Number(result.record.actor)%3+1);
    $('personality-ai-debug-context').textContent=aiDebugPreview.previewContext||'尚无发展中的人格倾向';
    await loadPersonalityEvolution(true,aiDebugHistory.length,aiDebugPreview);
    message('AI 虚构对话评估完成；已推进独立沙盒，真实人格未改变');
  }));
  $('personality-ai-debug-clear').addEventListener('click',()=>run(async()=>{
    aiDebugHistory=[];aiDebugPreview=null;aiDebugActive=false;aiDebugRaw='';aiDebugResult=null;
    $('personality-ai-debug-output').hidden=true;rememberAiDebug();updateAiDebugCount();
    await loadPersonalityEvolution(false);
    message('已清空浏览器会话中的虚构 AI 调试记录');
  }));
  const growthPriority={pending:0,approved:1,rejected:2};
  const growthDisplayOrder=entries=>[...entries].sort((a,b)=>{
    const priorityA=growthPriority[a.status]??3;
    const priorityB=growthPriority[b.status]??3;
    if(priorityA!==priorityB)return priorityA-priorityB;
    const changedA=Date.parse(a.updatedAt||a.createdAt||'')||0;
    const changedB=Date.parse(b.updatedAt||b.createdAt||'')||0;
    return changedB-changedA;
  });
  const growthList=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/persona-growth',undefined, {pageScope});$('growth-list').replaceChildren();
    const entries=(data.data?.entries||[]).filter(e=>e.type==='style');
    badge('growth-count',entries.filter(e=>e.status==='pending').length);
    const filter=$('growth-filter').value;
    for(const e of growthDisplayOrder(entries.filter(e=>!filter||e.status===filter))){
      const card=node('article','','card');
      add(card,pill(e.status),pill(e.type),info('原始反馈（仅存档）：'+e.text),info('来源：'+(e.source==='owner-direct'?'主人直接编写':e.source==='owner'?'主人反馈':'日报')+(e.evidence?' · '+e.evidence:'')));
      const candidate=e.status==='approved'?(e.approvedText||e.text):(e.suggestedText||(e.source==='report'?e.text:''));
      const title=node('h4',e.status==='approved'?'已批准 · '+({style:'评论风格',interest:'长期兴趣',experience:'视频经历',relationship:'角色关系'}[e.type]||e.type):e.source==='report'?'日报统计候选 · 主人直接审核':(e.source==='owner-direct'||e.directReview)?'主人直接编写 · 待审核':'模型建议 · 审核前可修改');
      add(card,title);
      if(e.status==='approved'){
        add(card,info(candidate));
      }else{
        const edit=node('textarea',candidate);
        edit.value=candidate;edit.maxLength=230;edit.rows=4;edit.readOnly=e.source==='report';edit.placeholder=e.source==='report'?'日报已提供主题观察；直接批准即可':(e.source==='owner-direct'||e.directReview)?'直接审核稿：可修改后保存，再批准':'先点击「AI 提炼建议」，也可以选择直接审核原始反馈';
        edit.style.width='100%';
        add(card,edit);
        if(e.suggestionReason)add(card,info('提炼说明：'+e.suggestionReason));
        const draftActions=node('div','','actions');
        if(e.source==='owner'&&!e.suggestedText&&!e.modelSuggestedAt)add(draftActions,btn('不调用 AI，直接审核原始反馈',async()=>{await request('/persona-growth',{action:'direct',id:e.id});await growthList();message('已将原始反馈转为直接审核稿，可修改后批准。');}));
        if(e.source==='owner')add(draftActions,btn(e.suggestedText?'重新让 AI 提炼':'AI 提炼建议',async()=>{
          message('正在调用 DSH 模型提炼成长建议…');
          const output=await request('/persona-growth',{action:'suggest',id:e.id});
          await growthList();message('模型建议已生成。请先阅读／修改，再决定是否批准。');
        }));
        if(e.source!=='report' && (e.modelSuggestedAt||e.source==='owner-direct'||e.directReview))add(draftActions,btn('保存修改',async()=>{
          if(edit.value.trim().length<((e.source==='owner-direct'||e.directReview)?6:12))throw Error((e.source==='owner-direct'||e.directReview)?'请填写至少 6 字的成长经验':'请填写至少 12 字的建议');
          await request('/persona-growth',{action:'revise',id:e.id,suggestion:edit.value.trim()});
          await growthList();
        }));
        if(e.suggestedText||e.source==='report')add(draftActions,btn(e.source==='report'?'批准该兴趣':(e.source==='owner-direct'||e.directReview)?'批准这条经验':'批准这条建议',async()=>{
          if(e.source!=='report' && edit.value.trim()!==e.suggestedText)throw Error('你修改了审核稿，请先点击「保存修改」，再批准');
          await request('/persona-growth',{action:'approve',id:e.id});await growthList();
        }));
        add(card,draftActions);
      }
      if(e.type==='relationship'){
        const field=node('div','','inset');
        const name=node('input');name.placeholder='人物名称，例如 Claude';name.value=e.personName||'';name.maxLength=48;
        const aliases=node('input');aliases.placeholder='人物别名，用逗号分隔，例如 克劳德, Claude小姐';aliases.value=(e.personAliases||[]).join(', ');aliases.maxLength=600;
        add(field,info('人物名称和别名（仅影响本地检索，不修改已批准正文）'),name,aliases,btn('保存人物索引',async()=>{
          await request('/persona-growth',{action:'person',id:e.id,personName:name.value,personAliases:aliases.value.split(/[,，\n]/).map(x=>x.trim()).filter(Boolean)});
          await growthList();message('人物名称和别名已保存；主题预览和 AI 记忆召回立即生效。');
        }));add(card,field);
      }
      const actions=node('div','','actions');
      if(e.status!=='rejected'&&e.status!=='approved')add(actions,btn('忽略',async()=>{await request('/persona-growth',{action:'reject',id:e.id});await growthList()}));
      add(actions,btn('删除',async()=>{if(e.status==='approved'&&!await confirmAction({title:'请确认操作',description:'这条成长经验已批准并生效，确定删除？'}))return;await request('/persona-growth',{action:'delete',id:e.id});await growthList()},'danger'));
      add(card,actions);$('growth-list').appendChild(card);
    }
    if(!entries.length)$('growth-list').append(info('目前还没有行为与表达改进规则。'));
    $('growth-context').textContent='【刷视频与选片的表达规则】\n'+(data.contexts?.duty||'（暂无）')+'\n【公开评论的表达规则】\n'+(data.contexts?.comment||'（暂无）')+'\n兴趣、经历、关系请在「人生记忆」中检索，不作为行为规则直接注入。';
  };
  $('growth-add').addEventListener('click',()=>run(async()=>{
    const text=$('growth-draft').value.trim();if(text.length<6)throw Error('请输入至少 6 字的反馈');
    const button=$('growth-add');button.disabled=true;
    try {
      const added=await request('/persona-growth',{action:'add',type:$('growth-type').value,text});
      const entry=added.result;
      if(entry.status==='approved'){
        await growthList();message('相同原始反馈已经批准，未重复提交。');return;
      }
      $('growth-draft').value='';
      message('反馈已存档，正在调用 DSH 模型提炼…');
      try {
        await request('/persona-growth',{action:'suggest',id:entry.id});
        await growthList();message('AI 建议已经生成。请审核候选内容，确认后再点击批准。');
      } catch(error) {
        await growthList();
        message('反馈已保存为待审核，但模型提炼失败：'+String(error?.message||error)+'。可以在列表中点击「AI 提炼建议」重试。',true);
      }
    } finally {button.disabled=false}
  }));
  $('growth-add-direct').addEventListener('click',()=>run(async()=>{
    const text=$('growth-draft').value.trim();if(text.length<6)throw Error('请输入至少 6 字的成长经验');
    const button=$('growth-add-direct');button.disabled=true;
    try {
      const added=await request('/persona-growth',{action:'add-direct',type:$('growth-type').value,text});
      if(added.result.status==='approved'){await growthList();message('相同内容已经批准，未重复提交。');return;}
      $('growth-draft').value='';await growthList();message('已直接提交待审核，没有调用 AI。检查内容后即可批准。');
    } finally {button.disabled=false}
  }));
  $('growth-undo').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'撤销最近一次成长库修改？'}))return;await request('/persona-growth',{action:'undo'});await growthList();
  }));
  $('growth-filter').addEventListener('change',()=>run(growthList));

  const memeList=async(pageScope=null)=>{pageScope?.check();
    const q=$('meme-search').value.trim();const data=await request('/meme-memory?q='+encodeURIComponent(q),undefined, {pageScope});$('meme-list').replaceChildren();
    const entries=data.entries||[];const counts=data.counts||{};
    badge('meme-count',counts.pending||0);
    try {
      const r=await request('/meme-learning',undefined, {pageScope}),hints=Array.isArray(r.pendingTitleHints)?r.pendingTitleHints:[];
      setLearningState('meme-learning-status',r.enabled===true,'正在收集梗知识','自动收集已关闭');
      $('meme-title-hints').hidden=!hints.length;
      $('meme-title-hints-count').textContent=hints.length?' · '+hints.length+' 类':'暂无';
      const list=$('meme-title-hints-list');list.replaceChildren();
      for(const hint of hints){
        const card=node('article','','record');add(card,node('strong',String(hint.name||'').slice(0,48)));
        for(const source of (hint.sources||[]).slice(0,12)){
          if(!/^BV[0-9A-Za-z]{10}$/.test(String(source?.bvid||'')))continue;
          const line=node('div','','meta-line'),a=node('a',source.bvid);
          a.href='https://www.bilibili.com/video/'+source.bvid;a.target='_blank';a.rel='noopener noreferrer';
          add(line,a,info(String(source.evidence||'公开视频标题').slice(0,140)));card.appendChild(line);
        }
        list.appendChild(card);
      }
    }catch(e){pageScope?.check();setLearningState('meme-learning-status',false,'','状态暂不可读取');$('meme-title-hints').hidden=true}
    $('meme-stats').textContent='共 '+(data.total||0)+' 条 · 待审核 '+(counts.pending||0)+' · 已批准 '+(counts.approved||0)+' · 已拒绝 '+(counts.rejected||0)+'。待核实通用标题只保留线索，不会直接形成梗知识。最多显示 50 条，支持搜索。';
    for(const e of entries){
      const card=node('article','','card');
      add(card,pill(e.review_status),node('h3',e.name),info(e.meaning),info('别名：'+(e.aliases||'无')+' · '+e.kind+' · 证据：'+(e.confidence==='有文字依据'?'已核对文字来源':'待核实，AI 只能作为线索')));
      for(const src of (e.sources||[]).slice(0,2))add(card,info(src.bvid+' · '+src.evidence_type+'：'+src.evidence));
      const actions=node('div','','actions');
      add(actions,btn('编辑',()=>editMeme(card,e)));
      if(e.review_status!=='approved')add(actions,btn('批准',async()=>{await request('/meme-memory/review',{id:e.id,status:'approved'});await memeList()}));
      if(e.review_status!=='rejected')add(actions,btn('拒绝',async()=>{await request('/meme-memory/review',{id:e.id,status:'rejected'});await memeList()}));
      add(actions,btn('删除',async()=>{if(!await confirmAction({title:'请确认操作',description:'永久删除梗「'+e.name+'」及其来源？'}))return;await request('/meme-memory/delete',{id:e.id});await memeList()},'danger'));
      add(card,actions);$('meme-list').appendChild(card);
    }
    if(!entries.length)$('meme-list').append(info('没有匹配的梗记录。'));
  };
  const editMeme=(card,e)=>{
    if(card.querySelector('.inset'))return;
    const wrap=node('div','','inset');const fields=node('div','','fields');const values={};
    const input=(key,title,value,max)=>{
      const box=node('div');const label=node('label',title);const item=node('input');item.value=value||'';item.maxLength=max;values[key]=item;add(box,label,item);fields.appendChild(box);
    };
    input('name','梗名称',e.name,48);input('aliases','别名',e.aliases,140);
    input('meaning','解释',e.meaning,220);
    const select=(key,title,current,options)=>{const box=node('div');const label=node('label',title);const s=node('select');for(const o of options){const op=node('option',o);op.value=o;s.appendChild(op)}s.value=current;values[key]=s;add(box,label,s);fields.appendChild(box)};
    select('kind','类型',e.kind,['梗','角色','人物','系列','其他']);select('confidence','释义证据',e.confidence,['待核实','有文字依据']);
    const actions=node('div','','actions');
    add(actions,btn('保存修改',async()=>{const payload={id:e.id};for(const [k,v]of Object.entries(values))payload[k]=v.value;await request('/meme-memory/edit',payload);await memeList()}),btn('取消',()=>wrap.remove()));
    add(wrap,fields,info('修改释义不会伪造或删除来源；新梗自动启用，历史待审条目仍可手动批准。'),actions);card.appendChild(wrap);
  };
  $('meme-new-save').addEventListener('click',()=>run(async()=>{
    const name=$('meme-new-name').value.trim(),meaning=$('meme-new-meaning').value.trim();
    if(name.length<2||!meaning)throw Error('请填写至少两个字的名称和释义');
    await request('/meme-memory/add',{name,meaning,aliases:$('meme-new-aliases').value.trim(),kind:$('meme-new-kind').value,confidence:$('meme-new-confidence').value});
    $('meme-new-name').value='';$('meme-new-aliases').value='';$('meme-new-meaning').value='';
    await memeList();message('已人工新增并启用梗知识');
  }));
  $('meme-find').addEventListener('click',()=>run(memeList));
  $('meme-search').addEventListener('keydown',e=>{if(e.key==='Enter')run(memeList)});

  // v2.4.71: Local, deterministic matching rule editor. No dangerous HTML injection.
  let ruleSet={schema:1,rules:[]},rulesCustomized=false,memeRulesLoaded=false;
  const ruleWords=s=>String(s||'').split(/[，,、\n]+/).map(x=>x.trim()).filter(Boolean);
  const rulesStatus=text=>{ $('meme-rule-status').textContent=String(text) };
  // v2.4.72: ruleSet stores *all* rules, not only the DOM page. Filtering cannot drop edits.
  let memeRulePage=1;
  const RULE_PAGE_DEFAULT=6;
  const captureMemeRules=()=>({schema:1,rules:ruleSet.rules.map(r=>({
    id:r.id,label:String(r.label||'').trim(),enabled:!!r.enabled,
    ...Object.fromEntries(['triggers','targets','requireAny','excludeAny'].map(k=>[k,[...(r[k]||[])]]))
  }))});
  const updateRuleNote=()=>{rulesStatus('编辑区共 '+ruleSet.rules.length+' 条 · '+ruleSet.rules.filter(r=>r.enabled).length+' 条已启用 · '+(rulesCustomized?'主人自定义':'出厂默认')+' · 修改后需保存全部规则')};
  const renderMemeRules=()=>{
    const target=$('meme-rule-list');target.replaceChildren();
    const query=$('meme-rule-search').value.trim().toLocaleLowerCase();
    const status=$('meme-rule-filter').value;
    const filtered=ruleSet.rules.filter(rule=>{
      if(status==='enabled'&&!rule.enabled||status==='disabled'&&rule.enabled)return false;
      return !query||[rule.label,...rule.triggers,...rule.targets,...(rule.requireAny||[]),...(rule.excludeAny||[])].join(' ').toLocaleLowerCase().includes(query);
    });
    const size=Math.max(1,Number($('meme-rule-page-size').value)||RULE_PAGE_DEFAULT);
    const pages=Math.max(1,Math.ceil(filtered.length/size));
    memeRulePage=Math.min(Math.max(1,memeRulePage),pages);
    const visible=filtered.slice((memeRulePage-1)*size,memeRulePage*size);
    for(const rule of visible){
      const el=node('details','','settings-section');el.dataset.ruleId=rule.id;
      const summary=node('summary',`${rule.enabled?'●':'○'} ${rule.label}  ·  ${rule.triggers.slice(0,3).join(' / ')}${rule.triggers.length>3?'…':''}`);
      summary.style.cursor='pointer';summary.style.fontWeight='600';summary.style.padding='4px 0';
      el.appendChild(summary);
      const heading=node('div','','toolbar');heading.style.marginTop='10px';
      const label=node('input');label.className='meme-rule-label';label.value=rule.label;label.maxLength=65;label.setAttribute('aria-label','规则名称');
      label.addEventListener('input',()=>{rule.label=label.value;summary.textContent=`${rule.enabled?'●':'○'} ${rule.label} · ${rule.triggers.slice(0,3).join(' / ')}`;rulesStatus('有未保存的修改，点击保存全部规则')});
      const toggle=node('input');toggle.type='checkbox';toggle.className='meme-rule-enabled';toggle.checked=rule.enabled;
      toggle.addEventListener('change',()=>{rule.enabled=toggle.checked;summary.textContent=`${rule.enabled?'●':'○'} ${rule.label} · ${rule.triggers.slice(0,3).join(' / ')}`;rulesStatus('有未保存的修改，点击保存全部规则')});
      const tw=node('label','启用');tw.style.display='flex';tw.style.alignItems='center';tw.style.gap='5px';tw.appendChild(toggle);
      const remove=btn('移除规则',async()=>{if(!await confirmAction({title:'请确认操作',description:'确认移除「'+rule.label+'」？保存后才正式生效。'}))return;ruleSet.rules=ruleSet.rules.filter(x=>x.id!==rule.id);renderMemeRules();rulesStatus('规则已从编辑区移除；点击保存全部规则后生效');},'danger');
      add(heading,label,tw,remove);el.appendChild(heading);
      const fields=node('div','','fields');
      for(const [headingText,key] of [['当评论包含任意词','triggers'],['表情包文件名／分类包含任意词','targets'],['且必须出现至少一个词（可留空）','requireAny'],['出现这些词则排除（可留空）','excludeAny']]){
        const cell=node('div');const title=node('label',headingText);const input=node('textarea');
        input.rows=2;input.className='meme-rule-'+key;input.value=(rule[key]||[]).join('、');
        input.addEventListener('input',()=>{rule[key]=ruleWords(input.value);rulesStatus('有未保存的修改，点击保存全部规则')});
        add(cell,title,input);fields.appendChild(cell);
      }
      el.appendChild(fields);target.appendChild(el);
    }
    if(!filtered.length)target.appendChild(info('没有匹配的规则。可以清空搜索词，或新增一条规则。'));
    $('meme-rule-page-status').textContent=`第 ${memeRulePage} / ${pages} 页 · 匹配 ${filtered.length} 条 · 总计 ${ruleSet.rules.length} 条（全部规则仍会一起保存）`;
    $('meme-rule-prev').disabled=memeRulePage<=1;
    $('meme-rule-next').disabled=memeRulePage>=pages;
  };
  $('meme-rule-search').addEventListener('input',()=>{memeRulePage=1;renderMemeRules()});
  $('meme-rule-filter').addEventListener('change',()=>{memeRulePage=1;renderMemeRules()});
  $('meme-rule-page-size').addEventListener('change',()=>{memeRulePage=1;renderMemeRules()});
  $('meme-rule-prev').addEventListener('click',()=>{memeRulePage--;renderMemeRules()});
  $('meme-rule-next').addEventListener('click',()=>{memeRulePage++;renderMemeRules()});
  const loadMemeRules=async(pageScope=null)=>{pageScope?.check();
    const r=await request('/comment-meme-rules',undefined, {pageScope});ruleSet=r.data;rulesCustomized=r.customized;memeRulesLoaded=true;
    renderMemeRules();updateRuleNote();
  };
  let memeRulePromptDefault='';
  let memeRulePromptSaved='';
  const loadMemeRulePrompt=async(pageScope=null)=>{pageScope?.check();
    const [config,defaults]=await Promise.all([request('/config',undefined, {pageScope}),request('/comment-meme-rules/ai-prompt-default',undefined, {pageScope})]);
    memeRulePromptDefault=String(defaults.prompt||'');
    memeRulePromptSaved=String(config.config?.memeRulesPrompt||'').trim()||memeRulePromptDefault;
    $('meme-rule-ai-prompt').value=memeRulePromptSaved;
    $('meme-rule-ai-prompt-status').textContent=String(config.config?.memeRulesPrompt||'').trim()?'已自定义':'使用内置默认提示词';
  };
  const saveMemeRulePrompt=async({reset=false,quiet=false}={})=>{
    const text=reset?memeRulePromptDefault:$('meme-rule-ai-prompt').value.trim();
    if(!text)throw Error('提示词不能为空；需要恢复内置提示词时请点击“恢复默认提示词”');
    if(text.length>8000)throw Error('提示词最多 8000 个字符');
    const isDefault=text===memeRulePromptDefault;
    const saved=await request('/config',isDefault?{memeRulesPrompt:'',clear:['memeRulesPrompt']}:{memeRulesPrompt:text});
    memeRulePromptSaved=text;
    $('meme-rule-ai-prompt').value=text;
    $('meme-rule-ai-prompt-status').textContent=isDefault?'使用内置默认提示词':'已自定义并保存';
    if(!quiet)message(localSaveNotice(saved,isDefault?'已恢复内置默认提示词':'AI 规则维护提示词已保存'));
    return saved;
  };
  $('meme-rule-ai-prompt-save').addEventListener('click',()=>run(()=>saveMemeRulePrompt()));
  $('meme-rule-ai-prompt-reset').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'恢复内置默认的 AI 表情包规则维护提示词？当前自定义提示词将被清除。'}))return;
    await saveMemeRulePrompt({reset:true});
  }));
  $('meme-rule-ai-prompt').addEventListener('input',()=>{
    const dirty=$('meme-rule-ai-prompt').value.trim()!==memeRulePromptSaved;
    $('meme-rule-ai-prompt-status').textContent=dirty?'有未保存修改':'已保存';
  });
  const runMemeRuleAIUpdate=async(requestedMode='incremental')=>{
    let mode=requestedMode;
    if($('meme-rule-ai-prompt').value.trim()!==memeRulePromptSaved){
      const promptConfirm=mode==='full'
        ?'AI 维护提示词有未保存修改。先保存这些修改，再运行全量优化吗？这会调用模型并可能消耗较多 Token。'
        :'AI 维护提示词有未保存修改。增量更新只处理图库变化；若图库没变化，新提示词不会触发模型调用。是否保存提示词并改用全量优化，让新提示词重新整理现有规则？这可能消耗较多 Token。';
      if(!await confirmAction({title:'提示词有未保存修改',description:promptConfirm,confirmLabel:'保存并继续',danger:mode!=='incremental'}))return;
      await saveMemeRulePrompt({quiet:true});
      if(mode==='incremental')mode='full';
    }
    const full=mode==='full';
    const confirmText=full
      ?'将使用 AI 全量整理当前图库名称与规则，可能消耗数千至上万 Token。更新前会备份当前规则；只有输出通过格式与真实图库名称校验才会应用。继续？'
      :'将让 AI 根据新增/删除的表情包名称增量更新本地规则。若图库没有变化，会跳过模型调用以节省 Token。更新前会备份当前规则。继续？';
    if(!await confirmAction({title:full?'AI 全量优化表情包规则':'AI 增量更新本地规则',description:confirmText,confirmLabel:full?'开始全量优化':'开始增量更新',danger:full}))return;
    const status=$('meme-rule-ai-status');status.textContent=full?'正在让 AI 全量优化规则…':'正在检查图库变化并增量更新规则…';
    for(const id of ['meme-rule-ai-update','meme-rule-ai-full','meme-rule-ai-restore'])$(id).disabled=true;
    try{
      const r=await request('/comment-meme-rules/ai-update',{mode});
      if(r.noChanges){status.textContent=r.message||'图库未变化，已跳过模型调用';message(status.textContent);return;}
      await loadMemeRules();await loadModelUsage();
      status.textContent=`已应用 AI 规则：${r.previousCount} → ${r.count} 条；本次处理新增/变更名称 ${r.addedNames||0} 个、删除名称 ${r.removedNames||0} 个。${r.remainingNames?`还有 ${r.remainingNames} 个名称待分批处理；可再次点击增量更新。`:'已处理完当前图库变化。'} 已保存更新前备份。`;
      message('AI 已更新本地表情包规则；下次检索立即生效');
    }catch(e){status.textContent='更新失败，旧规则保持不变：'+String(e?.message||e).slice(0,180);throw e}
    finally{for(const id of ['meme-rule-ai-update','meme-rule-ai-full','meme-rule-ai-restore'])$(id).disabled=false;}
  };
  $('meme-rule-ai-update').addEventListener('click',()=>run(()=>runMemeRuleAIUpdate('incremental')));
  $('meme-rule-ai-full').addEventListener('click',()=>run(()=>runMemeRuleAIUpdate('full')));
  $('meme-rule-ai-restore').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'恢复 AI 更新前规则',description:'恢复最近一次 AI 更新前的规则？这会覆盖当前编辑区并保存为本地规则。',confirmLabel:'确认恢复',danger:true}))return;
    const r=await request('/comment-meme-rules/ai-restore',{});await loadMemeRules();
    $('meme-rule-ai-status').textContent=r.message+'（'+r.count+' 条）';message(r.message);
  }));
  $('meme-rule-add').addEventListener('click',()=>run(async()=>{
    ruleSet=captureMemeRules();
    if(ruleSet.rules.length>=100)throw Error('最多100条规则');
    ruleSet.rules.unshift({id:'user-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7),label:'新规则',enabled:true,triggers:['待替换触发词'],targets:['待替换图片名称词'],requireAny:[],excludeAny:[]});
    $('meme-rule-search').value='';$('meme-rule-filter').value='all';memeRulePage=1;renderMemeRules();rulesStatus('已添加一条新规则；点击首条展开编辑，再保存全部规则');
  }));
  $('meme-rule-save').addEventListener('click',()=>run(async()=>{
    const data=captureMemeRules();
    if(!await confirmAction({title:'请确认操作',description:'确认保存 '+data.rules.length+' 条表情包检索规则？保存后下一次本地检索立即使用。'}))return;
    const r=await request('/comment-meme-rules',data);await loadMemeRules();
    rulesStatus('已保存 '+r.count+' 条规则；下一次表情包检索立即生效');message('表情包检索规则已保存');
  }));
  $('meme-rule-default').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'加载出厂默认规则到编辑区？未保存的更改会丢失，保存后才会生效。'}))return;
    const r=await request('/comment-meme-rules?defaults=1');ruleSet=r.data;memeRulePage=1;renderMemeRules();rulesStatus('已加载出厂默认规则到编辑区，尚未保存');
  }));
  const exportMemeRules=async()=>{
    const data=captureMemeRules(),blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob);
    const link=node('a');link.href=url;link.download='dafeiyu-meme-rules.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
    rulesStatus('已导出当前编辑区规则（含尚未保存的修改）');
  };
  $('meme-rule-export').addEventListener('click',()=>run(exportMemeRules));
  $('sticker-workflow-export-rules').addEventListener('click',()=>run(exportMemeRules));
  $('meme-rule-import').addEventListener('change',()=>run(async()=>{
    const file=$('meme-rule-import').files?.[0];if(!file)return;
    if(file.size>100000)throw Error('规则 JSON 不能超过100KB');
    const parsed=JSON.parse(await file.text());if(parsed?.schema!==1||!Array.isArray(parsed.rules)||parsed.rules.length>100 || !parsed.rules.every(r=>r&&typeof r.id==='string'&&typeof r.label==='string'&&typeof r.enabled==='boolean'&&Array.isArray(r.triggers)&&Array.isArray(r.targets)&&Array.isArray(r.requireAny||[])&&Array.isArray(r.excludeAny||[])))throw Error('导入文件不是兼容的表情包检索规则');
    if(!await confirmAction({title:'请确认操作',description:'导入 '+parsed.rules.length+' 条规则到编辑区？尚未保存的改动会被替换。'}))return;
    ruleSet=parsed;memeRulePage=1;$('meme-rule-search').value='';$('meme-rule-filter').value='all';renderMemeRules();rulesStatus('已导入 '+parsed.rules.length+' 条规则到编辑区；请先检查，再点击保存全部规则');$('meme-rule-import').value='';
  }));
  $('meme-rule-test').addEventListener('click',()=>run(async()=>{
    const q=$('meme-rule-test-text').value.trim();if(!q)throw Error('请填写测试文本');
    const result=await request('/comment-meme-rules/preview',{query:q,rules:captureMemeRules()});const target=$('meme-rule-test-result');target.replaceChildren();
    add(target,info(`本次使用编辑区规则（含尚未保存的修改） · 插件图库实际扫描 ${result.searched||0} 张 · 候选 ${result.matches?.length||0} 个；仅按名字，未识别图片内容。`));
    const matched=result.matchedRules||[];
    if(matched.length)add(target,info('已触发规则：'+matched.map(r=>r.label).join('、')));
    else add(target,info('本次没有规则被触发；若希望针对这个词检索，请编辑规则的「当评论包含任意词」。'));
    if(!(result.searched>0))add(target,info('插件当前图库为 0 张！请先在「已保存的表情包」确认图片已真正导入到插件图库（而非只存在另一文件夹）。'));
    else if(matched.length&&!(result.matches||[]).length)add(target,info('规则已经命中，但已扫描的图库名称没有对应候选。请导出插件图库名称 TXT，核对图片名称和存放位置。'));
    for(const candidate of result.matches||[]){const row=node('article','','record');add(row,node('strong',candidate.name),node('div','分数 '+candidate.score+' · '+(candidate.signals||[]).join('，'),'muted'));target.appendChild(row)}
    if(!result.matches?.length)target.appendChild(info('没有命中：可调整规则或表情包文件名。'));
  }));

  // 本地文件库管理：与自动评论使用同一个 comment-memes 目录；前端不持有绝对路径。
  let stickerItems=[];
  let stickerPage=1;
  const STICKERS_PER_PAGE=24;
  const stickerFolder=s=>{const i=s.name.lastIndexOf('/');return i<0?'':s.name.slice(0,i)};
  const stickerDirectories=items=>{
    const directories=new Set();
    for(const item of items){
      const parts=stickerFolder(item).split('/').filter(Boolean);
      for(let i=1;i<=parts.length;i++)directories.add(parts.slice(0,i).join('/'));
    }
    return [...directories].sort((a,b)=>a.localeCompare(b,'zh-CN'));
  };
  const updateStickerFolders=()=>{
    const select=$('sticker-folder-filter');const selected=select.value;
    select.replaceChildren();
    const option=(value,label)=>{const o=node('option',label);o.value=value;select.appendChild(o)};
    option('all','全部文件夹（'+stickerItems.length+'）');
    option('root','根目录 · 未分类（'+stickerItems.filter(s=>!stickerFolder(s)).length+'）');
    for(const dir of stickerDirectories(stickerItems)){
      const count=stickerItems.filter(s=>stickerFolder(s)===dir||stickerFolder(s).startsWith(dir+'/')).length;
      option('folder:'+dir,dir+'（'+count+'）');
    }
    if([...select.options].some(o=>o.value===selected))select.value=selected;
  };
  const renderStickers=()=>{
    const query=$('sticker-search').value.trim().toLowerCase();
    const folder=$('sticker-folder-filter').value;
    const filtered=stickerItems.filter(s=>{
      const dir=stickerFolder(s);
      const inFolder=folder==='all'||(folder==='root'?!dir:folder.startsWith('folder:')&&(dir===folder.slice(7)||dir.startsWith(folder.slice(7)+'/')));
      return inFolder&&s.name.toLowerCase().includes(query);
    });
    const totalPages=Math.max(1,Math.ceil(filtered.length/STICKERS_PER_PAGE));
    stickerPage=Math.min(Math.max(1,stickerPage),totalPages);
    const offset=(stickerPage-1)*STICKERS_PER_PAGE;
    const visible=filtered.slice(offset,offset+STICKERS_PER_PAGE);
    $('sticker-list').replaceChildren();
    for(const s of visible){
      const card=node('article','','card');
      const img=node('img','','sticker-preview');img.loading='lazy';img.alt=s.name;
      img.src=API+'/stickers/file?name='+encodeURIComponent(s.name);
      const name=node('h3',s.name);const desc=info((stickerFolder(s)||'未分类')+' · '+s.ext.toUpperCase()+' · '+Math.ceil(s.bytes/1024)+' KB');
      const actions=node('div','','actions');
      add(actions,btn('重命名',async()=>{
        const name=await inputAction({title:'重命名表情包',description:'新名称（可使用 分类/图片名）',initial:s.name});
        if(name===null||name===s.name)return;
        await request('/stickers?action=rename',{name:s.name,newName:name.trim()});await loadStickers();message('已重命名表情包');
      }),btn('删除',async()=>{
        if(!await confirmAction({title:'请确认操作',description:'确定永久删除表情包「'+s.name+'」？此操作不可撤销。'}))return;
        await request('/stickers?action=delete',{name:s.name});await loadStickers();message('已删除表情包');
      },'danger'));
      add(card,img,name,desc,actions);$('sticker-list').appendChild(card);
    }
    if(!filtered.length)$('sticker-list').append(info('这个分类下没有匹配的表情包。'));
    $('sticker-page-status').textContent='第 '+stickerPage+' / '+totalPages+' 页 · 本页 '+visible.length+' 张';
    $('sticker-page-prev').disabled=stickerPage<=1;
    $('sticker-page-next').disabled=stickerPage>=totalPages;
    $('sticker-summary').textContent='图库共 '+stickerItems.length+' 张 · 筛选结果 '+filtered.length+' 张 · 只加载本页图片；底层仍使用 comment-memes 文件夹。';
  };
  const loadStickers=async(pageScope=null)=>{pageScope?.check();const [data,rules,prompt]=await Promise.allSettled([request('/stickers',undefined, {pageScope}),memeRulesLoaded?Promise.resolve():loadMemeRules(pageScope),loadMemeRulePrompt(pageScope)]);pageScope?.check();if(rules.status==='rejected')rulesStatus('规则读取失败：'+String(rules.reason?.message||rules.reason).slice(0,180)+'；图片库仍可管理');if(prompt.status==='rejected')$('meme-rule-ai-prompt-status').textContent='提示词读取失败：'+String(prompt.reason?.message||prompt.reason).slice(0,120);if(data.status==='rejected')throw data.reason;stickerItems=data.value.items||[];updateStickerFolders();renderStickers()};
  $('sticker-search').addEventListener('input',()=>{stickerPage=1;renderStickers()});
  $('sticker-folder-filter').addEventListener('change',()=>{stickerPage=1;renderStickers()});
  $('sticker-page-prev').addEventListener('click',()=>{if(stickerPage>1){stickerPage--;renderStickers()}});
  $('sticker-page-next').addEventListener('click',()=>{stickerPage++;renderStickers()});
  $('sticker-reload').addEventListener('click',()=>run(loadStickers));
  const exportStickerNames=async()=>{
    // Export the full current *safe* inventory, never the filtered/current page.
    const data=await request('/stickers');
    const exportItems=data.items||[];
    if(!exportItems.length)throw Error('当前图库没有可导出的表情包名称');
    if(exportItems.length>=2000)throw Error('图库达到单次扫描上限2000张，无法保证导出完整，请先整理或分批导出');
    const text='\uFEFF'+exportItems.map(s=>s.name).sort((a,b)=>a.localeCompare(b,'zh-CN')).join('\r\n')+'\r\n';
    const blob=new Blob([text],{type:'text/plain;charset=utf-8'}),url=URL.createObjectURL(blob);
    const link=node('a');link.href=url;link.download='大肥鱼表情包名称列表.txt';document.body.append(link);link.click();link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
    message('已导出 '+exportItems.length+' 张表情包的全部可用名称（不含扩展名／图片数据）');
  };
  $('sticker-export-names').addEventListener('click',()=>run(exportStickerNames));
  $('sticker-workflow-export-names').addEventListener('click',()=>run(exportStickerNames));

  $('sticker-archive-export').addEventListener('click',()=>run(async()=>{
    const status=$('sticker-archive-status');status.textContent='正在打包当前表情包图库…';
    const res=await fetch(API+'/stickers/archive/export',{credentials:'same-origin'});
    if(!res.ok){let data={};try{data=await res.json()}catch{};throw Error(String(data?.error||'表情包 ZIP 导出失败').slice(0,180))}
    const blob=await res.blob(),url=URL.createObjectURL(blob),link=node('a');
    link.href=url;link.download='大肥鱼表情包-'+localDay()+'.zip';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),10000);
    status.textContent='已导出整库 ZIP；目录结构和真实文件名均已保留。';message('表情包整库 ZIP 已导出');
  }));
  $('sticker-archive-import-button').addEventListener('click',()=>run(async()=>{
    const file=$('sticker-archive-import').files?.[0];if(!file)throw Error('请先选择 ZIP');
    if(file.size<=0||file.size>128*1024*1024)throw Error('ZIP 必须在 0～128MB 以内');
    if(!/\.zip$/i.test(file.name))throw Error('请选择 .zip 压缩包');
    if(!await confirmAction({title:'请确认操作',description:'批量导入会完全按照 ZIP 内现有目录和文件名追加到图库，不会逐张询问重命名，也不会覆盖同名图片。确认目录结构和命名已经整理好吗？'}))return;
    const status=$('sticker-archive-status');status.textContent='正在校验 ZIP 内的路径、重名、图片格式与尺寸…';
    const res=await fetch(API+'/stickers/archive/import',{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/zip','x-dafeiyu-management-intent':'1'},body:file});
    let data={};try{data=await res.json()}catch{}
    if(!res.ok||data?.ok===false)throw Error(String(data?.error||'批量导入失败').slice(0,220));
    $('sticker-archive-import').value='';status.textContent=`批量导入完成：新增 ${data.imported||0} 张，图库现有 ${data.total||0} 张。`;
    await loadStickers();message('表情包批量导入完成');
  }));
  $('sticker-file').addEventListener('change',()=>{
    const file=$('sticker-file').files?.[0];if(!file)return;
    if(!$('sticker-name').value.trim())$('sticker-name').value=file.name.replace(/\.[^.]+$/,'').slice(0,64);
  });
  $('sticker-upload').addEventListener('click',()=>run(async()=>{
    const file=$('sticker-file').files?.[0];if(!file)throw Error('请先选择图片');
    if(file.size<=0||file.size>8*1024*1024)throw Error('图片需要小于8MB');
    const ext=(file.name.match(/\.(png|jpe?g|gif|webp)$/i)||[])[0]?.toLowerCase();
    if(!ext)throw Error('仅支持 PNG、JPG、GIF、WebP');
    const category=$('sticker-category').value.trim(),stem=$('sticker-name').value.trim();
    const name=(category?category+'/':'')+stem;if(!stem)throw Error('请填写表情包名称');
    const raw=await new Promise((resolve,reject)=>{
      const reader=new FileReader();reader.onload=()=>resolve(String(reader.result||''));reader.onerror=()=>reject(Error('读取图片失败'));reader.readAsDataURL(file);
    });
    const content=raw.split(',')[1]||'';
    const button=$('sticker-upload');button.disabled=true;$('sticker-upload-status').textContent='正在校验并保存…';
    try{
      await request('/stickers?action=upload',{name,ext,data:content});
      $('sticker-file').value='';$('sticker-name').value='';$('sticker-upload-status').textContent='上传成功';
      await loadStickers();message('已上传表情包：'+name);
    }finally{button.disabled=false}
  }));

  // 主人私信 Agent 不隶属于自主待办，读取与保存有自己的端点校验和反馈。
  const ownerDmPermissionInputs = [
    ['owner-dm-like','ownerDmLikeEnabled'],['owner-dm-collect','ownerDmCollectEnabled'],
    ['owner-dm-follow','ownerDmFollowEnabled'],['owner-dm-comment-draft','ownerDmCommentDraftEnabled'],
    ['owner-dm-comment-publish','ownerDmCommentPublishEnabled'],['owner-dm-dynamic-draft','ownerDmDynamicDraftEnabled'],
    ['owner-dm-dynamic-publish','ownerDmDynamicPublishEnabled'],['owner-dm-friend-message','ownerDmFriendMessageEnabled']
  ];
  const loadOwnerDmAgentSettings=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/config',undefined, {pageScope});const cfg=data.config||{};
    $('owner-dm-authorized-uid').textContent=cfg.dmOwnerUid?'唯一授权主人 UID：'+cfg.dmOwnerUid:'没有授权主人 UID，请先在「社交互动 → 好友关系与互动」勾选并保存';
    $('owner-dm-agent-enabled').checked=cfg.ownerDmAgentEnabled===true;
    $('owner-dm-agent-read-main').checked=cfg.ownerDmAgentReadMainContext===true;
    $('owner-dm-agent-sync-main').checked=cfg.ownerDmAgentSyncMain===true;
    $('owner-dm-agent-turns').value=String(cfg.ownerDmAgentContextTurns??6);
    $('owner-dm-agent-chars').value=String(cfg.ownerDmAgentContextChars??1500);
    $('owner-dm-read-commands').checked=cfg.ownerDmReadCommandsEnabled===true;
    for(const [id,key] of ownerDmPermissionInputs)$(id).checked=cfg[key]===true;
    try{
      const todos=await request('/owner-todos',undefined, {pageScope});const recent=todos.config?.ownerDmAgent?.recent||[];
      const last=recent.at(-1);const labels={done:'已确认回复','partial':'部分气泡已确认，剩余已停止','continuation-muted':'短句已接续已完成任务，不重复回复','reply-reserved':'回执发送中','failed':'未发送','failed-or-uncertain':'处理失败或结果不确定',uncertain:'发送结果不确定',claimed:'正在处理',baseline:'历史消息基线'};
      const todoLabels={'saved':'自主接受并保存待办','already-saved':'待办已存在，未重复添加','candidate':'识别到待办候选','invalid-evidence':'建议证据未通过核实','willingness-defer':'鱼鱼选择延期考虑','willingness-refuse':'鱼鱼选择不接受','model-defer':'鱼鱼不想现在接受','model-refuse':'鱼鱼拒绝这条建议','save-failed':'保存待办失败','read-permission-off':'主人私信只读待办未授权','no-proposal':'本次没有成立的待办候选'};
      $('owner-dm-agent-status').textContent='最近 '+recent.length+' 条记录；最新：'+(labels[last?.status]||last?.status||'暂无记录')+(Number.isFinite(last?.proposedBubbles)?`（气泡 ${Number(last.confirmedBubbles)||0}/${Number(last.proposedBubbles)||0}）`:'')+(last?.sendReason?'（'+String(last.sendReason).slice(0,100)+'）':'')+(last?.reason?'（'+String(last.reason).slice(0,120)+'）':'')+(last?.todoIntake?'；待办：'+(todoLabels[last.todoIntake]||'未成立的候选'):'')+'。';
    }catch(e){pageScope?.check();$('owner-dm-agent-status').textContent='Agent 状态暂不可读：'+String(e?.message||e).slice(0,100)}
  };
  $('owner-dm-agent-reload').addEventListener('click',()=>run(async()=>{await loadOwnerDmAgentSettings();message('已重新读取主人私信 Agent 设置')}));
  $('owner-dm-agent-save').addEventListener('click',()=>run(async()=>{
    const patch={
      ownerDmAgentEnabled:$('owner-dm-agent-enabled').checked,
      ownerDmAgentReadMainContext:$('owner-dm-agent-read-main').checked,
      ownerDmAgentSyncMain:$('owner-dm-agent-sync-main').checked,
      ownerDmAgentContextTurns:boundedInt('owner-dm-agent-turns',1,20,'主 Session 上下文轮数'),
      ownerDmAgentContextChars:boundedInt('owner-dm-agent-chars',200,4000,'主 Session 上下文字符上限'),
      ownerDmReadCommandsEnabled:$('owner-dm-read-commands').checked
    };
    for(const [id,key] of ownerDmPermissionInputs)patch[key]=$(id).checked;
    // 仍保留底层双重验证，但不需要用户面对重复的总开关。
    patch.ownerDmActionsEnabled=ownerDmPermissionInputs.some(([,key])=>patch[key]===true);
    const status=$('owner-dm-agent-save-status');status.textContent='正在保存并校验生效配置…';
    try{
      const saved=await request('/config',patch);
      const latest=(await request('/config')).config||{};
      const wrong=Object.keys(patch).filter(key=>latest[key]!==patch[key]);
      if(wrong.length)throw Error('配置已提交但回读不一致：'+wrong.join('、')+'；请重启 DSH 后重新检查');
      await loadOwnerDmAgentSettings();
      status.textContent='已保存并通过配置回读校验。'+(saved.host?.ok===false?'（DSH 原生设置未同步，但插件本地配置已生效）':'');
      message(localSaveNotice(saved,'主人私信 Agent 与独立权限已保存。运行中后端会使用新配置'));
    }catch(e){status.textContent='保存或校验失败：'+String(e?.message||e);throw e}
  }));
  const dmPlans={
    free:{dmWatch:true,dmStrangerAutonomyEnabled:true,dmApprovalEnabled:false},
    friends:{dmWatch:true,dmStrangerAutonomyEnabled:false,dmApprovalEnabled:false},
    paused:{dmWatch:false,dmStrangerAutonomyEnabled:false,dmApprovalEnabled:false}
  };
  let dmRecommendationPending=false;
  const dmPlanNames={free:'自由交流',friends:'仅限授权联系人',paused:'暂停交流',custom:'自定义'};
  const renderDmChoice=()=>{
    const choice=selectedChoice('dm-conversation-choice');
    $('dm-conversation-choice-status').textContent=choice==='custom'?'沿用当前已有的自定义授权。修改陌生人回复范围，请重新选择「自由交流」或「仅限授权联系人」，保存前会校验新增授权。'
      :(dmRecommendationPending&&choice==='free'?'推荐（尚未授权）：':'已选择')+'「'+dmPlanNames[choice]+'」'+(choice==='free'?'（包含陌生人回复授权，新增时保存前需确认）':choice==='friends'?'（仅主人和启用私信权限的好友白名单可回复，不继承旧人工审批）':'（停止后台私信监听）')+'。点击保存后生效；不会改动每日额度和已保存的好友名单。';
  };
  document.querySelectorAll('input[name="dm-conversation-choice"]').forEach(r=>r.addEventListener('change',()=>{
    if(r.checked&&dmPlans[r.value]){
      const p=dmPlans[r.value];
      for(const [id,key] of [['dm-watch','dmWatch'],['dm-stranger-enabled','dmStrangerAutonomyEnabled'],['dm-approval-enabled','dmApprovalEnabled']])$(id).checked=p[key];
    }
    $('dm-conversation-advanced').open=r.value==='custom';renderDmChoice();
  }));
  for(const id of ['dm-watch','dm-stranger-enabled','dm-approval-enabled'])$(id).addEventListener('change',()=>{setChoice('dm-conversation-choice','custom');renderDmChoice()});
  // Independent from the DM recipient-authorisation cards above.
  const dmNaturalPlans={
    gentle:{owner:5,intimate:15,familiar:30,stranger:90,chance:12,enabled:true,bubbles:2},
    balanced:{owner:2,intimate:5,familiar:10,stranger:30,chance:25,enabled:true,bubbles:3},
    lively:{owner:1,intimate:3,familiar:6,stranger:15,chance:40,enabled:true,bubbles:3}
  };
  const naturalFields={owner:'natural-owner-minutes',intimate:'natural-intimate-minutes',familiar:'natural-familiar-minutes',stranger:'natural-stranger-minutes',chance:'natural-chance-percent'};
  const naturalKeys={owner:'naturalThoughtOwnerMinutes',intimate:'naturalThoughtIntimateMinutes',familiar:'naturalThoughtFamiliarMinutes',stranger:'naturalThoughtStrangerMinutes',chance:'naturalThoughtChancePercent'};
  const readNaturalFields=()=>({...Object.fromEntries(Object.entries(naturalFields).map(([key,id])=>[key,Number($(id).value)])),enabled:$('dm-p6-enabled').checked,bubbles:Number($('dm-p6-max-bubbles').value)});
  const fillNaturalFields=profile=>{Object.entries(naturalFields).forEach(([key,id])=>$(id).value=String(profile[key]));$('dm-p6-enabled').checked=profile.enabled;$('dm-p6-max-bubbles').value=String(profile.bubbles)};
  const naturalPlanMatch=values=>Object.entries(dmNaturalPlans).find(([,p])=>Object.keys(p).every(k=>p[k]===values[k]))?.[0]||'custom';
  const showNaturalPlan=()=>{const name=selectedChoice('dm-natural-choice');$('dm-natural-choice-status').textContent=({
    gentle:'安静陪伴：更少额外模型调用。',balanced:'自然适中：主人 2、亲密朋友 5、熟悉朋友 10、其他人 30 分钟；额外思考机会 25%。',
    lively:'更爱分享：冷却较短；不意味着必须主动发言。',custom:'自己设定：只更改自然表达与续想，不改变私信对象授权。'
  })[name]||'';};
  document.querySelectorAll('input[name="dm-natural-choice"]').forEach(r=>r.addEventListener('change',()=>{
    if(r.checked&&dmNaturalPlans[r.value])fillNaturalFields(dmNaturalPlans[r.value]);
    $('dm-natural-advanced').open=r.value==='custom';showNaturalPlan();
  }));
  for(const id of [...Object.values(naturalFields),'dm-p6-enabled','dm-p6-max-bubbles'])$(id).addEventListener('change',()=>{
    setChoice('dm-natural-choice',naturalPlanMatch(readNaturalFields()));showNaturalPlan();
  });
  const loadDmSettings=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/config',undefined, {pageScope});const cfg=data.config||{};
    $('dm-watch').checked=cfg.dmWatch===true;
    $('dm-p6-enabled').checked=cfg.dmP6Enabled!==false;
    const naturalValues={...Object.fromEntries(Object.keys(naturalKeys).map(k=>[k,cfg[naturalKeys[k]]??dmNaturalPlans.balanced[k]])),enabled:cfg.dmP6Enabled!==false,bubbles:Number(cfg.dmP6MaxBubbles??3)};
    fillNaturalFields(naturalValues);const naturalChoice=naturalPlanMatch(naturalValues);
    setChoice('dm-natural-choice',naturalChoice);$('dm-natural-advanced').open=naturalChoice==='custom';showNaturalPlan();
    $('social-rhythm-cooldown').value=String(cfg.socialRhythmCrossChannelMinutes??30);
    $('dm-stranger-enabled').checked=cfg.dmStrangerAutonomyEnabled===true;
    dmRecommendationPending=data.recommendDm===true;
    const dmPreset=dmRecommendationPending?'free':cfg.dmStrangerOnce===true?'custom':Object.keys(dmPlans).find(k=>Object.entries(dmPlans[k]).every(([key,value])=>(cfg[key]===true)===value))||'custom';
    if(dmRecommendationPending){$('dm-watch').checked=true;$('dm-stranger-enabled').checked=true;}
    setChoice('dm-conversation-choice',dmPreset);$('dm-conversation-advanced').open=dmPreset==='custom';renderDmChoice();
    $('dm-stranger-legacy-note').textContent=cfg.dmApprovalEnabled===true?'检测到已退役的人工审批设置：不会再创建申请或执行旧审批待发队列。请明确选择并保存自主交流方案；不会自动扩大旧授权。':cfg.dmStrangerOnce===true&&cfg.dmStrangerAutonomyEnabled!==true
      ?'检测到旧版「陌生人首次回复」授权：旧额度仍有效，不会自动升级为多轮自主私信；如需自由交流，请明确勾选上方的新授权并保存。':'';
    $('dm-whitelist').value=cfg.dmWhitelist||'';

    $('dm-approval-enabled').checked=cfg.dmApprovalEnabled===true;

  };
  const boundedInt=(id,min,max,label)=>{const n=Number($(id).value);if(!Number.isInteger(n)||n<min||n>max)throw Error(label+'必须是 '+min+'–'+max+' 的整数');return n};
  $('dm-settings-save').addEventListener('click',()=>run(async()=>{
    const payload={dmWatch:$('dm-watch').checked,dmP6Enabled:$('dm-p6-enabled').checked,
      dmP6MaxBubbles:boundedInt('dm-p6-max-bubbles',1,3,'私信自然续聊每轮条数'),
      naturalThoughtOwnerMinutes:boundedInt('natural-owner-minutes',1,1440,'主人续想冷却'),
      naturalThoughtIntimateMinutes:boundedInt('natural-intimate-minutes',1,1440,'亲密朋友续想冷却'),
      naturalThoughtFamiliarMinutes:boundedInt('natural-familiar-minutes',1,1440,'熟悉朋友续想冷却'),
      naturalThoughtStrangerMinutes:boundedInt('natural-stranger-minutes',1,1440,'普通联系人续想冷却'),
      naturalThoughtChancePercent:boundedInt('natural-chance-percent',0,100,'额外思考机会比例'),
      socialRhythmCrossChannelMinutes:boundedInt('social-rhythm-cooldown',0,1440,'跨渠道冷却'),
      dmStrangerAutonomyEnabled:$('dm-stranger-enabled').checked,
      ...(selectedChoice('dm-conversation-choice')!=='custom'||$('dm-stranger-enabled').checked ? {dmStrangerOnce:false} : {}),
      dmApprovalEnabled:$('dm-approval-enabled').checked};
    const previous=(await request('/config')).config||{};
    if(payload.dmApprovalEnabled===true)throw Error('历史严格审核已停用。请先选择「自由交流」「仅限授权联系人」或「暂停交流」后，再保存自主模式。');
    if(payload.dmWatch&&payload.dmStrangerAutonomyEnabled&&
      (!previous.dmWatch||!previous.dmStrangerAutonomyEnabled||previous.dmApprovalEnabled===true)&&
      !await confirmAction({title:'确认开放陌生人私信',description:'鱼鱼将可以考虑回复新的陌生人并自然续聊；不是每条必回，仍受额度、拒联和事务门禁限制。确定开启？',confirmLabel:'确认授权'}))return;
    const saved=await request('/config',payload);await loadDmSettings();await loadDmStatus();await dmList();message(localSaveNotice(saved,'后台私信规则已保存'))
  }));
  $('dm-settings-reload').addEventListener('click',()=>run(loadDmSettings));
  const loadDmStatus=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/status?view=settings',undefined, {pageScope});const x=data.dmAutoReplyStatus||{};
    const dmScheduler=data.interactionSchedulerStatus?.checks?.dm||{};
    const readBudget=data.interactionSchedulerStatus?.readBudget||{};
    const networkLane=data.interactionSchedulerStatus?.networkBackoff?.dm||{};
    const recovery=networkLane.category==='rate-limit'
      ?`历史平台 -509 限流 · 已完成读取恢复探测 ${Math.min(3,Number(networkLane.recoverySuccesses)||0)}/3 · 下次最早探测 ${pollClock(networkLane.nextAt)}（连续失败 ${Number(networkLane.streak)||1} 为历史限流记录，不代表最后一次私信发送失败）`
      :networkLane.category==='network'?`网络连接退避 · 下次探测 ${pollClock(networkLane.nextAt)}`:'当前没有持久化的私信平台退避';
    const lastChecked=Number(dmScheduler.lastFinishedAt)||0;
    const checkedState=dmScheduler.lastResult==='completed'?'本轮监听任务已结束（不等于回复已发送）':
      dmScheduler.lastResult==='error'?'本轮监听检查发生错误':dmScheduler.lastResult==='skipped'?'本轮监听未运行':'尚无本进程检查记录';
    $('dm-status').textContent=!x.enabled?'私信倾听已暂停。开启后鱼鱼才会查看新的私信。':
      readBudget.blocked?'私信读取暂时受限，预计 '+pollClock(readBudget.retryAt)+' 后重新尝试。':
      `${checkedState} · ${lastChecked?'最近检查 '+pollClock(lastChecked):'尚未检查'}${dmScheduler.nextAt?' · 计划下次 '+pollClock(dmScheduler.nextAt):''}`;
    $('dm-network-recovery-status').textContent=recovery+'。'+checkedState+'。'+(readBudget.dmListNextAt?'普通会话列表最早下次读取 '+pollClock(readBudget.dmListNextAt)+'；':'')+(readBudget.lastDmMessagesAttemptAt?'上次定向详情读取 '+pollClock(readBudget.lastDmMessagesAttemptAt)+'；':'')+'模型做出回复意愿、平台实际发送和真实收到回复是不同阶段；具体以本页最近一次私信决策的“平台确认条数”为准。';
    const fast=data.interactionSchedulerStatus?.activeDm||x.fast||{};
    const life=x.lifeQueue||{},detail=data.dmDetailQueueStatus||{};
    const admission=data.lifeWillingnessStatus?.admission||{};
    const ownerLabels={dm:'私信',comment:'评论',video:'视频',other:'其他行动',unknown:'未分类行动'};
    const admissionLabel=admission.ok!==true?'Life 准入状态待检查':admission.needsReview?'Life 准入需人工核验（不自动解除）':admission.held
      ?`Life 当前占用：${ownerLabels[admission.ownerChannel]||'未分类行动'} · ${Math.max(0,Math.round(Number(admission.ageMs)||0)/1000)} 秒`
      :`Life 准入空闲${admission.lastReleaseReason&&admission.lastReleaseReason!=='none'?' · 上次释放 '+admission.lastReleaseReason:''}`;
    const reviewHint=Number(life.reviewRequired)>0?' · 有消息已暂停自动重试，请到下方最近私信会话先检查平台是否已经回复，再明确确认定向复核':'';
    $('dm-life-queue-status').textContent=`待读取会话 ${Math.max(0,Number(detail.pending)||0)} · 待 Life 决策 ${Math.max(0,Number(life.pending)||0)} · 技术延期 ${Math.max(0,Number(life.technicalDeferred)||0)} · 发送待核验 ${Math.max(0,Number(life.sendUnknown)||0)} · 需人工核查 ${Math.max(0,Number(life.reviewRequired)||0)}。${admissionLabel}。技术延期不等于鱼鱼选择沉默${reviewHint}。`;
    $('dm-fast-status').textContent=!x.enabled?'活跃快通道未运行：普通私信监听已暂停。'
      :fast.enabled===false?'活跃快通道已关闭。'
      :`活跃快通道：当前 ${Number(fast.activeCount)||0} 个会话 · 本进程定向检查 ${Number(fast.checks)||0} 次 · ${receiveMode(data.interactionSchedulerStatus||{},'dm')==='push'?'实时事件驱动，空闲不轮询':`当前自适应间隔 ${Number(fast.nextIntervalSeconds)||Number(fast.baseIntervalSeconds)||60} 秒`}${Number(fast.lastFastAt)>0?' · 最近 '+pollClock(fast.lastFastAt):' · 尚未观察到定向检查' }。${Number(fast.activeCount)>0?'':' 当前没有活跃会话，不会定向扫描；新会话仍依赖普通监听。'}`;
    $('dm-p6-status').textContent=x.p6Enabled===false?'自然表达已关闭。':
      '自然多气泡继续运行；主 Session 可能为空的额外可见续想暂缓，私信冷却机制不变。';
    const t=x.p6LastTurn||{};const p6Phase={prepared:'已产生发送计划',confirmed:'平台逐条确认',partial:'部分发送后安全停止',error:'发送失败或结果不确定',skipped:'模型选择沉默',invalid:'模型输出不合法','technical-failure':'模型或服务不可用','technical-deferred':'Life 准入占用，尚未调用模型',deferred:'本轮主动选择延期','defer-unavailable':'本轮延期未发送',reconsidered:'独立续想结束'};
    // Only show bounded enums derived from the receipt ledger; do not display
    // private message text, message IDs, raw provider errors or model prompts.
    $('dm-p6-last-turn').textContent=t.at
      ?`最近一次私信决策 · ${pollClock(t.at)} · ${p6Phase[t.status]||'结果待核查'} · 本轮计划 ${Number(t.planned||t.proposed||0)} 条 / 平台确认 ${Number(t.confirmed||0)} 条`
      :'暂时没有新的私信决策记录。自然多气泡和沉默续聊由模型自主选择，开启开关并不保证发生。';
    $('dm-error').textContent=x.lastError?'最近一次连接有异常，详情请打开「开发者工具」。':'';
  };
  const identityLink=(uid,nickname)=>{const span=node('span');const name=String(nickname||'').trim();const id=String(uid||'');span.appendChild(node('strong',(name||'昵称未获取')+' · '));const a=node('a','UID '+id);if(/^[1-9]\d{0,18}$/.test(id)){a.href='https://space.bilibili.com/'+id;a.target='_blank';a.rel='noopener noreferrer';}span.appendChild(a);return span};
  const loadDmMemoryGovernance=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/dm-memory-governance',undefined, {pageScope});
    $('dm-memory-governance-status').textContent=data.ok
      ?`当前普通私信会话 ${data.conversations} 位联系人，近期交流 ${data.historyCount} 条；${data.staleCount?'有 '+data.staleCount+' 条过期内容可清理':'目前无需清理过期内容'}。只处理普通私信临时上下文，不会删除鱼鱼的人生记忆。`
      :(data.error||'暂时无法读取私信上下文治理状态');
  };
  $('dm-memory-prune').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'仅清理后台普通私信中过期的聊天原文和无日期的旧片段；不会清除审批、拒绝联系、发送回执或其他记忆系统。是否继续？'}))return;
    const result=await request('/dm-memory-prune',{confirm:'PRUNE_EXPIRED_DM_CONTEXT'});
    await Promise.all([loadDmMemoryGovernance(),loadDmRecent()]);
    message(`已清理：过期近期消息 ${result.historyRemoved||0} 条，旧片段 ${result.olderRemoved||0} 条。未触发任何 AI 或 B站交互。`);
  }));
  const loadDmRecent=async(pageScope=null)=>{pageScope?.check();
    const summary=$('dm-outcome-summary');summary.value='尚未取得当前入站处理摘要。';
    const data=await request('/dm-recent',undefined, {pageScope});const list=$('dm-recent-list');list.replaceChildren();
    const summaryRows=[];
    for(const c of (data.conversations||[])){
      const card=node('article','','record');add(card,identityLink(c.uid,c.nickname));
      const roleHint=c.dmRole==='owner'?'主人 · 后台普通私信通道':c.dmRole==='trusted'?'好友白名单 · 后台私信通道':'陌生人 · 后台私信通道';
      const limited=c.dmRole==='stranger'&&c.strangerRepliesLimit!=null;
      const strangerUsage=c.dmRole==='stranger'&&c.strangerStatus
        ?(limited?'旧有限次回复额度 '+(c.strangerRepliesUsed??0)+'/'+c.strangerRepliesLimit+(c.strangerRepliesRemaining===0?'（该通道已用尽）':'')
          :'自主交流累计回复 '+(c.strangerRepliesUsed??0)+' 次')+' · '+c.strangerStatus:'';
      const approvalHint=c.approvalStatus?(c.approvalStatus==='pending'&&c.approvalModeEnabled===false
        ?'历史申请记录（人工审批已退役；实际回复由当前交流许可决定）':'历史审批记录（不授予权限） '+c.approvalStatus):'';
      const status=[roleHint,approvalHint,strangerUsage,c.lastRepliedAt?'后台私信最近回复 '+new Date(c.lastRepliedAt).toLocaleString():''].filter(Boolean).join(' · ');
      if(status)add(card,info(status));
      if(Number(c.seenCount)>0)add(card,info(`本地防重登记 ${Number(c.seenCount)} 条（含历史基线，不代表已读或回复）`));
      if(c.lastInboundOutcome?.at){
        const labels={'model-skip':'鱼鱼选择暂不回复','model-close':'鱼鱼选择结束对话',
          'model-defer':'鱼鱼选择延期','delivered':'平台已确认回复',
          'model-failed':'模型请求失败','model-invalid':'模型决定无效',
          'send-unknown':'发送结果不确定','send-blocked':'发送被拦截',
          'safety-blocked':'安全核验未通过','permission-denied':'权限阻止回复',
          'approval-pending':'历史申请记录（已退役）','life-admission-deferred':'Life 准入暂不可用，技术延期',
          'model-capacity-deferred':'模型资源暂不可用，技术延期','model-reply-selected':'已选择回复，尚未确认送达',
          'pre-send-read-blocked':'发送前平台核验未通过','pre-send-superseded':'收到新消息，原回复未继续发送'};
        const policyLabels={'stranger-dm-not-authorized':'未开启全局陌生人自主回复许可','recipient-opted-out':'联系人已拒绝私信',
          'master-disabled':'总开关关闭','interaction-replies-paused':'互动回复已暂停','dm-watch-disabled':'私信监听关闭',
          'strict-approval-pending':'等待历史审批','legacy-stranger-reply-limit':'历史单次回复额度已用尽',
          'strict-approval-reply-limit':'历史审批回复额度已用尽','platform-dm-send-restricted':'平台私信发送能力受限',
          'previous-send-unresolved':'上一条发送结果待核验','dm-disabled':'私信通道未就绪','policy-gate-error':'权限核验失败','invalid-uid':'联系人身份无效'};
        const policy=policyLabels[c.lastInboundOutcome.policyReason];
        const outcomeLabel=labels[c.lastInboundOutcome.status]||'结果待复核';
        add(card,info(`最近入站处理 · ${formatLocalTime(c.lastInboundOutcome.at)} · ${outcomeLabel}${policy?' · '+policy:''}（不等于平台未读状态）`));
        summaryRows.push(`${formatLocalTime(c.lastInboundOutcome.at)} · ${roleHint} · ${outcomeLabel}${policy?' · '+policy:''}`);
      }
      const checkActions=node('div','','actions');
      const checkNote=info('仅核对这位联系人最近72小时的平台来信与本地回执；检查不发送私信。');
      const checkButton=btn('检查遗漏私信',async()=>{
        checkNote.textContent='正在从 B站 定向读取最近消息…';
        const checked=await request('/dm-contact-check',{uid:c.uid});
        const dispositionLabels={'history-baseline':'首次历史基线，仅登记防重，未请求模型','permission-denied':'曾被权限阻止，未获回复授权','model-skip':'鱼鱼曾选择沉默','model-close':'鱼鱼曾选择结束','model-defer':'鱼鱼曾选择延期','approval-pending':'曾登记审批','recipient-opted-out':'联系人曾拒绝交流','send-reserved':'存在发送占位','send-unknown':'发送结果未知','send-blocked':'发送受阻','delivered':'本地已有发送确认','safety-blocked':'安全检查阻止','legacy-unknown':'旧防重记录，原处理原因无法还原','recorded-unspecified':'已登记防重，具体结果未记录','not-seen':'不在本地防重账本'};
        const permissionLabels={'stranger-dm-not-authorized':'尚未保存全局陌生人自主交流许可（无需逐人审批）','strict-approval-pending':'严格审核待审批','legacy-stranger-reply-limit':'旧单次回复额度已用尽','strict-approval-reply-limit':'严格审核额度已用尽','platform-dm-send-restricted':'平台发送能力受限','previous-send-unresolved':'上一条发送结果未核验','policy-gate-error':'权限核验失败','manual-review-restricted':'当前为历史受限交流方案，未开放该联系人复核','policy-denied':'当前权限检查未通过'};
        checkNote.textContent=[checked.message||'检查完成',dispositionLabels[checked.seenDisposition],permissionLabels[checked.permissionReason]].filter(Boolean).join(' · ');
        if(checked.state!=='eligible')return;
        const agree=await confirmAction({title:'请鱼鱼重新考虑这条未回复的私信？',
          description:'已确认平台近期没有更晚的己方回复。点击继续将再核实一次平台及本地账本，然后把这一条消息交给原私信模型自主决定；鱼鱼可以沉默。不会强制补发，不能绕过授权、额度、账号隔离与限流。'});
        if(!agree)return;
        checkNote.textContent='正在重新核验并请鱼鱼考虑（不会强制回复）…';
        const outcome=await request('/dm-contact-reconsider',{uid:c.uid,token:checked.token,confirm:true});
        const states={'delivered':'已取得平台确认回复','model-skip':'鱼鱼决定暂不回复',
          'model-close':'鱼鱼决定结束对话','model-defer':'鱼鱼决定延期',
          'model-failed':'模型调用失败，未发送','model-invalid':'模型输出无效，未发送',
          'send-unknown':'平台送达未知，已冻结避免重复','send-blocked':'发送前检查阻止',
          'safety-blocked':'安全核验阻止','reserved':'流程未完成，安全保留复核占位'};
        const line=states[outcome.manualStatus]||outcome.message||'已完成本轮重新考虑（没有确认发送）';
        checkNote.textContent=line;
        message('私信复核：'+line);
      });
      // Unified Life owns the same review path for owner, DM-enabled whitelist friend and consented free chat.
      // The backend still performs identity, current-account and send-receipt checks.
      checkButton.disabled=mobileViewOnly;
      if(c.dmRole==='owner')checkNote.textContent='主人私信也由统一 Life 决策；定向复核只在二次确认后重新考虑，不强制回复或解除未知发送冻结。';
      add(checkActions,checkButton);add(card,checkActions,checkNote);
      add(card,info(`可用近期消息 ${c.contextEntries||0} 条 · 可用旧片段 ${c.olderContextEntries||0} 条${c.staleContextEntries?' · 有 '+c.staleContextEntries+' 条过期内容待清理':''}（不代表长期记忆）`));
      // Privacy by construction: the recent-message text is never placed in
      // the document, including hidden, blurred, aria, title or data attributes.
      // Render a decorative frosted placeholder instead; backend logs/receipts
      // and short-term conversation memory are deliberately unchanged.
      const preview=node('div','','dm-private-preview');
      const lines=node('div','','dm-private-preview-lines');lines.setAttribute('aria-hidden','true');
      for(let i=0;i<3;i++)lines.appendChild(node('span'));
      preview.appendChild(lines);
      const cover=node('div','','dm-private-preview-overlay');
      cover.appendChild(node('span','聊天内容留给鱼鱼与朋友 · 此处只展示会话状态'));
      preview.appendChild(cover);
      card.appendChild(preview);
      list.appendChild(card);
    }
    if(!list.children.length)list.append(info(data.error||'本地还没有保存过私信入站处理回执或会话记录。'));
    if(data.ok===true)summary.value=['最近私信入站处理（脱敏，仅当前列表内每位联系人最近一次，不代表平台未读状态）',...summaryRows.length?summaryRows:['暂无可用入站处理回执。']].join('\n');
  };
  $('dm-outcome-copy').addEventListener('click',async()=>{
    const summary=$('dm-outcome-summary');try{await navigator.clipboard.writeText(summary.value);message('已复制脱敏入站处理摘要。')}catch{summary.focus();summary.select();message('请长按摘要并手动复制。')}
  });
  const checkMcpIntegrity=async()=>{
    const button=$('mcp-integrity-repair');
    button.disabled=true;button.dataset.readinessDisabled='true';
    try{
      const result=await request('/mcp-integrity');
      const mismatched=Array.isArray(result.files)?result.files.filter(file=>!file.matched).map(file=>file.name+'（'+(file.present?'内容不一致':'缺失')+'）'):[];
      $('mcp-integrity-status').textContent=(result.message||'检查完成')+(mismatched.length?'；具体文件：'+mismatched.join('、'):'');
      button.disabled=mobileViewOnly||result.needsRepair!==true;button.dataset.readinessDisabled=String(button.disabled);
    }catch(error){$('mcp-integrity-status').textContent='无法核验 MCP：'+String(error?.message||error);throw error;}
  };
  $('mcp-integrity-check').addEventListener('click',()=>run(checkMcpIntegrity));
  $('mcp-integrity-repair').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'确认修复 Python MCP？将先在插件家目录备份当前脚本，再替换为当前插件安装包内置的受审版本。请确保已另行备份自己的修改。'}))return;
    const result=await request('/mcp-integrity',{confirm:'BACKUP_AND_INSTALL_BUNDLED_MCP'});
    await checkMcpIntegrity();
    message((result.message||'修复完成')+'；请重启 DSH 插件');
  }));
  const loadDmAll=async(pageScope=null)=>{pageScope?.check();await Promise.all([loadDmSettings(pageScope),loadDmStatus(pageScope),dmList(pageScope),loadDmRecent(pageScope),loadDmMemoryGovernance(pageScope)])};
  $('dm-network-test').addEventListener('click',()=>run(async()=>{
    $('dm-error').textContent='正在只读测试 api.vc.bilibili.com，会话不会被回复…';
    try {
      const result=await request('/dm-network-check',{});
      $('dm-error').textContent=result.deferred===true
        ?`B站限流保护中，本次没有发起请求 · 下次最早 ${pollClock(result.retryAt)}`
        :`连接成功：${result.host} · ${result.sessionCount} 个会话 · ${result.elapsedMs} ms · ${result.checkedAt}`;
      await loadDmStatus();
    } catch(e) {
      $('dm-error').textContent='连接测试失败：'+String(e?.message||e);
      throw e;
    }
  }));
  $('dm-refresh').addEventListener('click',()=>run(loadDmAll));
  $('dm-recent-reload').addEventListener('click',()=>run(async()=>{await Promise.all([loadDmRecent(),loadDmMemoryGovernance()])}));

  const loadCommentSettings=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/config',undefined, {pageScope});const c=data.config||{};
    $('owner-comment-authorized-uid').textContent=c.dmOwnerUid?'唯一授权主人 UID：'+c.dmOwnerUid:'未授权主人 UID；请先在「社交互动」勾选并保存';
    $('comment-watch-replies').checked=c.commentWatchReplies===true;
    $('comment-at-enabled').checked=c.commentAtEnabled===true;
    for(const [id,key] of [['owner-comment-agent-enabled','ownerCommentAgentEnabled'],['owner-comment-like','ownerCommentLikeEnabled'],['owner-comment-publish','ownerCommentSocialPublishEnabled'],['owner-comment-ack','ownerCommentNaturalAckEnabled']])$(id).checked=c[key]===true;
    try{const d=await request('/dev5-social',undefined, {pageScope});const last=d.ownerComment?.recent?.at(-1);$('owner-comment-agent-status').textContent=last?`最近：${last.type} · ${last.status} · ${last.replyStatus}`:'尚无主人评论动作记录。'}catch{pageScope?.check();}


  };
  let commentsOffset=0,commentsTotal=0;
  const loadRecentComments=async(pageScope=null)=>{pageScope?.check();
    const limit=Number($('comments-limit').value)||50;
    const day=$('comments-day').value||'';
    const kind=$('comments-kind').value;
    const search=String($('comments-search').value||'').trim();
    const query=new URLSearchParams({limit:String(limit),offset:String(commentsOffset)});
    if(day)query.set('day',day);
    if(kind==='top'||kind==='reply')query.set('kind',kind);
    if(search)query.set('search',search.slice(0,120));
    const data=await request('/recent-comments?'+query.toString(),undefined, {pageScope});
    commentsTotal=Number(data.total)||0;
    const list=$('recent-comments-list');list.replaceChildren();
    const counts=data.counts||{};
    $('comments-summary').textContent=(day?day+' · ':'全部日期 · ')+`主评论 ${counts.top??0} 条 · 回复别人评论 ${counts.reply??0} 条 · 当前分类 ${commentsTotal} 条`+
      (counts.withoutId?` · 当前分类中 ${counts.withoutId} 条没有评论 ID`:'')+
      (counts.unknownRecipientUid?` · 回复中 ${counts.unknownRecipientUid} 条无可靠 UID`:'')+
      (counts.identityConflicts?` · ${counts.identityConflicts} 条身份数据冲突（未显示）`:'')+
      (search?' · 搜索「'+search.slice(0,60)+'」':'')+'。含一次性补录的旧成功回执；这里不代表 B站 已公开可见。';
    for(const c of (data.rows||[])){
      const card=node('article','','record');const top=node('div');
      add(top,safeCommentLink(c));
      if(c.kind==='reply'){
        top.appendChild(node('span',' · 对方：'));
        const uid=/^[1-9]\d{0,19}$/.test(String(c.recipientUid||''))?String(c.recipientUid):'';
        const nickname=String(c.recipientName||'').trim();
        const spaceLink=()=>{const a=node('a');a.href='https://space.bilibili.com/'+uid;a.target='_blank';a.rel='noopener noreferrer';return a};
        if(uid){
          const name=spaceLink();name.textContent=nickname||'昵称未记录';name.title='进入对方 B站主页';top.appendChild(name);
          top.appendChild(node('span','（'));
          const idLink=spaceLink();idLink.textContent='UID '+uid;idLink.title='进入对方 B站主页';top.appendChild(idLink);
          top.appendChild(node('span','）'));
        }else{top.appendChild(node('span',c.recipientIdentityStatus==='conflict'?'身份来源存在 UID/昵称冲突，已隐藏':nickname?nickname+'（UID 未记录）':'昵称及 UID 未记录（旧回执缺少身份，或平台核验未成功）'));}
      }else top.appendChild(node('span',' · 原创主评论'));
      add(card,top,info(c.time||'时间未记录'),info(c.snippet||'（历史记录没有保存评论正文）'),
        ...(c.memeImageName&&c.memeStatus==='submitted_unverified'?[(()=>{const wrap=node('div','','meme-receipt-preview');
          add(wrap,info('评论提交时附图：'+c.memeImageName+'（平台公开显示未核实）'));
          const img=document.createElement('img');img.alt='本地梗图库原图（非 B站 展示回执）';img.loading='lazy';
          img.style.cssText='max-width:200px;max-height:160px;object-fit:contain;border-radius:8px';
          img.src='/api/bili-duty/stickers/file?name='+encodeURIComponent(c.memeImageName);wrap.appendChild(img);return wrap})()]:[]),
        ...(c.kind==='reply'?[(()=>{const d=node('details');const summary=node('summary','预览对方上一条评论');d.appendChild(summary);d.appendChild(info(c.recipientComment||'旧记录未保存对方原评论'));return d})()]:[]),
        info('来源：'+(c.source||'本地记录')+' · 公开状态未核实'));
      list.appendChild(card);
    }
    if(!list.children.length)list.append(info(search?'没有找到匹配的本地公开评论记录。':day?'这一天没有找到本地评论记录。':data.note||'暂时没有记录。'));
    $('comments-prev').disabled=commentsOffset===0;
    $('comments-next').disabled=commentsOffset+limit>=commentsTotal;
    $('comments-page-info').textContent=commentsTotal?`${commentsOffset+1}–${Math.min(commentsOffset+limit,commentsTotal)} / ${commentsTotal}`:'0 条';
  };
  const loadCommentsStatus=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/status?view=settings',undefined, {pageScope});const c=data.commentInteractStatus||{};
    $('comments-status').textContent=`后台评论互动：${c.lifeSelectedHotPending?`Life 已阅读的热评待考虑 ${c.lifeSelectedHotPending} 条 · `:''}旧版已跳过的历史评论 ${c.legacyStrangerBudgetCount||0} 条（不自动补发） · ${c.busy?'正在运行':'空闲'} · 上次检查：${c.lastPollAt?new Date(c.lastPollAt).toLocaleString():'暂无'}${c.lastError?' · 错误：'+c.lastError:''}`;
    $('comments-usage').textContent=`近24小时后台回复成功回执：${c.sentLast24Hours??0} / ${c.replyPerDay??1000} 条。我的主评论下：${c.sentOnOwnTop24h??0}；我的楼中楼回复下：${c.sentOnOwnNested24h??0}。这是后台互动自己的滚动24小时上限，不是全局每日额度。`;
    $('comments-send-stats').textContent=`近24小时后台发送记录：成功回执 ${c.sentLast24Hours??0} · 明确失败 ${c.sendFailedLast24Hours??0} · 结果不确定 ${c.sendUncertainLast24Hours??0} · 全局额度／配额安全拦截 ${c.sendBlockedByGlobalQuotaLast24Hours??0} · 其他拦截 ${c.sendBlockedOtherLast24Hours??0} · 中断后待核实 ${c.sendPendingLast24Hours??0}。`;
    const historyStarted=c.sendAttemptHistoryStartedAt?new Date(c.sendAttemptHistoryStartedAt).toLocaleString():'';
    const quotaPauseNote=c.globalQuotaBlocked
      ? (c.globalQuotaBlockReason==='store-error'?'公开评论额度账本暂不可用：后台暂停5分钟后重试，避免每轮重复撞错误。':'全局额度已耗尽：本轮停止继续生成／发送，避免每次后台轮询重复撞额度；新自然日或修改全局上限后会重新检查。')
      : '发送结果分类已启用。';
    $('comments-history-note').textContent=c.sendAttemptHistoryAvailable
      ? `${quotaPauseNote}${historyStarted?' 发送结果分类从 '+historyStarted+' 开始记录；此前的历史失败数无法追溯。':''} “成功回执”仍不代表 B 站当前公开可见。`
      : '旧版本没有保存完整的发送失败时间线；升级后开始记录新发送的成功、失败、额度拦截和中断待核实状态。旧历史失败数无法追溯。';
  };
  const loadCommentGlobalQuota=async(pageScope=null)=>{pageScope?.check();
    const target=$('global-comment-quota'),note=$('global-comment-quota-note');
    try{
      const q=await request('/comment-quota',undefined, {pageScope});
      if(q.ok!==true)throw Error(q.error||'读取失败');
      const used=Math.max(0,Number(q.used)||0),limit=Math.max(0,Number(q.limit)||0),day=String(q.day||localDay());
      if(limit===0)target.textContent=`${day} · 全局公开评论已禁用（上限为 0）· 本地账本仍记录 ${used} 次历史发送尝试。`;
      else target.textContent=`${day} · 今日已占用 ${used} / ${limit} 次 · 剩余 ${Math.max(0,limit-used)} 次。`;
      note.textContent='自然日硬上限：主动发表的公开主评论 + 后台楼中楼／评论回复共用；以即将调用 B 站发布接口的发送尝试计数。失败或结果不确定的真实发布尝试也会占用名额。旧版本当天记录可能包含发送前校验失败的占位，升级后新记录已调整为临近发布接口时才占位。';
    }catch(e){pageScope?.check();
      target.textContent='今日全局额度暂不可读取：'+String(e?.message||e).slice(0,140);
      note.textContent='无法读取时不要根据后台回复的 55/100 推断全局额度；两套计数相互独立。';
    }
  };
  const loadCommentsAll=async(pageScope=null)=>{pageScope?.check();await Promise.all([loadCommentSettings(pageScope),loadRecentComments(pageScope),loadCommentsStatus(pageScope),loadCommentGlobalQuota(pageScope),(async()=>{const {config:c={}}=await request('/config',undefined, {pageScope});$('models-comment-memes').checked=c.commentMemesEnabled===true;$('models-comment-memes-debug').checked=c.commentMemesDebug===true})()])};
  $('comments-settings-save').addEventListener('click',()=>run(async()=>{
    const payload={commentWatchReplies:$('comment-watch-replies').checked,commentWatchTop:false,
      commentAtEnabled:$('comment-at-enabled').checked,
      commentAllowGeneralTop:false,
};
    const saved=await request('/config',payload);await loadCommentsAll();message(localSaveNotice(saved,'后台评论互动设置已保存'))
  }));
  $('owner-comment-settings-reload').addEventListener('click',()=>run(loadCommentSettings));
  $('owner-comment-settings-save').addEventListener('click',()=>run(async()=>{
    const patch={ownerCommentAgentEnabled:$('owner-comment-agent-enabled').checked,
      ownerCommentLikeEnabled:$('owner-comment-like').checked,
      ownerCommentSocialPublishEnabled:$('owner-comment-publish').checked,
      ownerCommentNaturalAckEnabled:$('owner-comment-ack').checked};
    await request('/config',patch);
    const current=(await request('/config')).config||{};
    if(Object.keys(patch).some(k=>current[k]!==patch[k]))throw Error('主人公开评论权限保存后回读不一致');
    await loadCommentSettings();message('主人公开评论 Agent 权限已保存并验证');
  }));
  let commentsSearchTimer;
  $('comments-search').addEventListener('input',()=>{
    clearTimeout(commentsSearchTimer);
    commentsSearchTimer=setTimeout(()=>run(()=>{commentsOffset=0;return loadRecentComments()}),320);
  });
  $('comments-search').addEventListener('keydown',event=>{
    if(event.key==='Enter'){event.preventDefault();clearTimeout(commentsSearchTimer);run(()=>{commentsOffset=0;return loadRecentComments()})}
  });
  $('comments-load').addEventListener('click',()=>run(()=>{commentsOffset=0;return loadRecentComments()}));
  $('comments-day').addEventListener('change',()=>run(()=>{commentsOffset=0;return loadRecentComments()}));
  $('comments-day-clear').addEventListener('click',()=>run(()=>{$('comments-day').value='';commentsOffset=0;return loadRecentComments()}));
  $('comments-kind').addEventListener('change',()=>run(()=>{commentsOffset=0;return loadRecentComments()}));
  $('comments-prev').addEventListener('click',()=>run(()=>{commentsOffset=Math.max(0,commentsOffset-(Number($('comments-limit').value)||50));return loadRecentComments()}));
  $('comments-next').addEventListener('click',()=>run(()=>{commentsOffset+=Number($('comments-limit').value)||50;return loadRecentComments()}));
  $('comments-refresh').addEventListener('click',()=>run(loadCommentsAll));

  const dmList=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/dm-approvals',undefined, {pageScope});const entries=data.approvals||[];$('dm-list').replaceChildren();
    badge('dm-count',0);
    const f=$('dm-filter').value;
    for(const e of entries.filter(x=>!f||x.status===f)){
      const card=node('article','','card');add(card,pill(e.status),identityLink(e.uid,e.nickname),info('申请消息：'+(e.lastText||'（无）')),
        info('历史记录 · 不授予私信权限'));
      const resumeInfo={queued:'历史待发承诺（已退役，不会执行）',reserved:'自动回复发送中／等待确认',sent:'已自动回复'+(e.autoReplyAt?' · '+new Date(e.autoReplyAt).toLocaleString():''),
        uncertain:'发送回执不确定：为防重复发送已暂停自动重试，请检查 B站私信',cancelled:'自动回复已取消'};
      if(e.autoReplyStatus) add(card,info(resumeInfo[e.autoReplyStatus]||'自动回复状态：'+e.autoReplyStatus));
      // Legacy requests are read-only; no owner approve / reject / resume actions.
$('dm-list').appendChild(card);
    }
    if(!$('dm-list').children.length)$('dm-list').append(info('当前没有符合条件的聊天申请。'));
  };
  $('dm-filter').addEventListener('change',()=>run(dmList));
  // v2.4.79: 主 Session 是当前房间；大肥鱼身份记忆跨 Session，共同与精确 B站档案分层协作。
  // One garden, two evidence-backed sources. Pills filter the visible garden
  // itself, not only the unrelated long-term-memory maintenance list.
  let gardenEpisodes=[],gardenMemories=[],gardenRoute='本地检索',gardenCounts={},gardenWarning='';
  const gardenKindOf=m=>{
    if(m.gardenKind)return m.gardenKind;
    if(m.memoryKind==='interest'||m.source==='life-interest'||/^(大肥鱼\.兴趣|兴趣\.)/.test(m.事实键||''))return 'interest';
    if(m.memoryKind==='relationship'||m.source==='relationship-observation'||/^(关系|人物)\./.test(m.事实键||''))return 'relationship';
    if(m.category==='stable_profile'||m.事实键||m.source==='owner-manual')return 'fact';
    return 'experience';
  };
  const displayMemoryTime=row=>{for(const value of [row.at,row.createdAt,row.time,row.day]){const n=typeof value==='number'?value:Date.parse(value);if(Number.isFinite(n)&&n>0)return n}return 0};
  const recentMemoryRows=rows=>[...rows].sort((a,b)=>displayMemoryTime(b)-displayMemoryTime(a));
  const paintMemoryGarden=()=>{
    const view=$('main-memory-kind')?.value==='emotion'?'':($('main-memory-kind')?.value||''),q=$('main-session-history-query').value.trim();
    const labels={watch:'入选视频经历',comment:'已发表的评论',social:'评论区互动',experience:'通用经历'};
    const stages={clear:'清晰',fuzzy:'模糊',trace:'印象'};
    const kinds={experience:'🎬 经历',relationship:'💞 人物',interest:'🌱 兴趣',fact:'📜 事实'};
    const episodes=(!view||view==='experience')?gardenEpisodes:[];
    const memories=recentMemoryRows(gardenMemories.filter(m=>['relationship-observation','life-interest'].includes(m.source)&&m.gardenEvidence!=='identity-memory'&&(!view||gardenKindOf(m)===view))).slice(0,30);
    const datedCards=[];
    const target=$('main-session-history');target.replaceChildren();
    for(const e of episodes){
      const card=node('details','','memory-experience-row');
      // Legacy memory timestamps at UTC midnight encode a date, not 08:00
      // Beijing viewing activity. The API supplies an explicit precision bit.
      const date=e.dateOnly&&/^\d{4}-\d{2}-\d{2}$/.test(String(e.day||''))
        ?e.day+' · 具体时刻未记录':e.at?(e.kind==='watch'?'入选记账于 ':'')+formatLocalTime(e.at):'';
      const summary=node('summary'),tag=node('span',`${labels[e.kind]||'生活经历'} · ${stages[e.stage]||'当前可记得'}`,'memory-experience-tag');tag.dataset.stage=e.stage||'';
      const shortDate=e.dateOnly&&/^\d{4}-\d{2}-\d{2}$/.test(String(e.day||''))?e.day:displayMemoryTime(e)?new Date(displayMemoryTime(e)).toLocaleDateString():'';
      add(summary,tag,node('span',e.summary||'','memory-experience-preview'),node('span',shortDate,'memory-experience-date'));
      const detail=node('div','','memory-experience-detail');add(detail,info(date),info(e.summary||''));add(card,summary,detail);
      if(e.kind==='watch'&&/^BV[A-Za-z0-9]{10}$/.test(String(e.bvid||''))){
        const link=node('a','查看对应 B站视频');link.href='https://www.bilibili.com/video/'+e.bvid;link.target='_blank';link.rel='noopener noreferrer';add(detail,link);
      }
      datedCards.push({card,at:displayMemoryTime(e)});
    }
    for(const m of memories){
      const kind=gardenKindOf(m),card=node('details','','memory-experience-row memory-garden-insight');
      const sourceLabel=m.source==='relationship-observation'?'真实互动线索（不是长期认识）':'多次真实选片形成的后天兴趣';
      const summary=node('summary');add(summary,node('span',kinds[kind],'memory-experience-tag'),node('span',m.text||'','memory-experience-preview'));const detail=node('div','','memory-experience-detail');add(detail,info(`${sourceLabel} · ${formatLocalTime(m.at||m.createdAt)}`),info(m.text||''));add(card,summary,detail);
      datedCards.push({card,at:displayMemoryTime(m)});
    }
    for(const {card} of datedCards.sort((a,b)=>b.at-a.at))target.appendChild(card);
    const category=view?(kinds[view]||view):'✨ 全部';
    $('main-session-history-status').textContent=platformSettingsUnavailable()?`${category} · 平台经历未接入，长期记忆请看下方。`:`${category} · ${episodes.length} 条经历 / ${memories.length} 条兴趣与互动线索 · ${gardenRoute} · 点击展开${gardenWarning?' · '+gardenWarning:''}`;
    if(!target.children.length){
      const why=view==='interest'?'后天兴趣要求多个不同真实入选 BV、跨日形成；核心兴趣是主人设定，不冒充后天记忆。':view==='relationship'?'只展示已有互动计数的联系人；没有互动的人不会因为在白名单就自动成为朋友。':view==='fact'?'事实与约定只展示已有长期身份认识，不从视频标题或未核实的推断自动生成。':'没有相关且当前可回忆的经历；长期认识请看下方。不会从封存档案补造细节。';
      target.append(info(`当前没有${view?(kinds[view]||view):'符合条件'}的可显示记录${q?'，可以换个关键词搜索':''}。${why}`));
    }
  };
  // dev49: 3D perspective is a VIEW of the existing memory index, not a new
  // memory store. Interaction never writes to Life or calls an external model.
  let neuralRequestVersion=0,neuralNodes=[],neuralEdges=[],neuralSelected='',neuralLayoutMode='structured';
  let neuralQueryPosition=null,neuralQueryReady=false,neuralAnimationProgress=1;
  let neuralFocusPage=0,neuralLoadedQuery='',neuralFocusLoading=false;
  const neuralFocusMode=()=>$('neural-view-mode').value==='focus';
  let neuralEvidenceTotals={},neuralEmotionTotal=0,neuralAssociationTypes={};
  const neuralAssociationLabels={similarity:'相似',context:'情境',concept:'概念',contrast:'对比',temporal:'时间',emotion:'情绪'};
  const neuralAssociationDefinitions={similarity:'不同经历中有相似特征',context:'不同经历共享具体场景或背景',concept:'不同经历指向共同主题或认识',contrast:'不同经历之间有值得记住的差异',temporal:'实际先后或时间联系，不等于因果',emotion:'两次公开互动中各自记录的相同角色情绪，不代表第三方心理'};
  const neuralAssociationColors={similarity:'#16a6a0',context:'#528ddd',concept:'#9972cf',contrast:'#d99a3a',temporal:'#789bb6',emotion:'#d276a5'};
  const neuralAssociationEnabled=e=>e.type!=='association'||Object.hasOwn(neuralAssociationLabels,e.associationType)&&Boolean(document.querySelector('#neural-association-types [data-association-type="'+e.associationType+'"]')?.checked);
  const neuralEdgeLabel=e=>e.type==='association'?(neuralAssociationLabels[e.associationType]||'联想')+'联想':({interest:'兴趣证据',relationship:'互动证据',source:'共享来源'}[e.type]||'证据关系');
  // Hit geometry is shared by SVG and Canvas; no hidden/filtered edges are clickable.
  let neuralHitLines=[],neuralBeamHits=[];
  const neuralSegmentDistance=(x,y,a,b)=>{
    const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
    const t=len?Math.max(0,Math.min(1,((x-a.x)*dx+(y-a.y)*dy)/len)):0;
    return Math.hypot(x-a.x-t*dx,y-a.y-t*dy);
  };
  const neuralLineHits=(lines,x,y,scale)=>lines.map(line=>({line,distance:neuralSegmentDistance(x,y,line.a,line.b)*scale})).filter(h=>h.distance<=7).sort((a,b)=>a.distance-b.distance).filter((h,i,all)=>h.distance<=all[0].distance+2).map(h=>h.line);
  const neuralRelationColor=line=>line.edge?.type==='association'?neuralAssociationColors[line.edge.associationType]||'#16a6a0':({interest:'#2a9b7c',relationship:'#ca85b3',source:'#789bb6',emotion:'#9467cc',semantic:'#26bcd3'}[line.edge?.type||line.kind]||'#789bb6');
  const neuralDialog=(title,color)=>{
    let dialog=$('neural-association-dialog');if(!dialog){dialog=document.createElement('dialog');dialog.id='neural-association-dialog';dialog.setAttribute('aria-labelledby','neural-relation-title');neuralViewport.closest('.neural-recall-board').appendChild(dialog)}
    dialog.style.setProperty('--relation-color',color);
    const heading=node('div');const h=node('h3',title);h.id='neural-relation-title';heading.append(node('div','NEURAL RECALL · 关系详情','neural-dialog-kicker'),h);
    const close=node('button','关闭','neural-dialog-close');close.type='button';close.addEventListener('click',()=>dialog.close());
    const head=node('header','','neural-dialog-head'),body=node('div','','neural-dialog-body');head.append(heading,close);dialog.replaceChildren(head,body);
    return {dialog,body,open:()=>{if(!dialog.open)showNativeDialog(dialog);body.scrollTop=0;try{close.focus({preventScroll:true})}catch{}}};
  };
  const neuralDialogIntro=(title,text)=>{
    const box=node('section','','neural-dialog-intro'),label=node('div','','neural-dialog-type');label.append(node('i'),node('span',title));box.append(label,node('p',text));return box;
  };
  const neuralDialogMetrics=entries=>{
    const wrap=node('div','','neural-dialog-metrics');for(const [label,value] of entries){const item=node('div','','neural-dialog-metric');item.append(node('small',label),node('strong',value));wrap.append(item)}return wrap;
  };
  const neuralDialogEndpoint=(m,label,dialog)=>{
    const card=node('article','','neural-dialog-endpoint');card.append(node('small',label+' · '+(neuralKindTitle[m.kind]||'记忆')),node('h4',m.title),node('p',m.summary),node('small','来源：'+(m.source||'原有记忆记录')+(m.time?' · '+formatLocalTime(m.time):'')));
    const select=node('button','查看此记忆','life-action life-sky');select.type='button';select.addEventListener('click',()=>{dialog.close();neuralDetail(m.id);setNeuralInspector(true)});card.append(select);return card;
  };
  const showNeuralRelation=e=>{
    const a=neuralNodes.find(n=>n.id===e.from),b=neuralNodes.find(n=>n.id===e.to);if(!a||!b)return;
    const {dialog,body,open}=neuralDialog(neuralEdgeLabel(e),neuralRelationColor({edge:e}));
    const definition=e.type==='association'?(neuralAssociationDefinitions[e.associationType]||'模型形成的解释性联系'):({interest:'后天兴趣与实际自主选看经历之间的证据关系。',relationship:'人物互动线索与实际交流经历之间的证据关系。',source:'两段记忆共享可核验的原始经历。'}[e.type]||'当前仍有效的可核验证据关系。');
    body.append(neuralDialogIntro(e.type==='association'?'持久联想 · '+neuralEdgeLabel(e):'可核验来源 · '+neuralEdgeLabel(e),definition));
    const metrics=[['实际来源关系数',String(e.sourceCount??1)]];
    if(e.type==='association')metrics.push(['当前关联强度',Number.isFinite(e.strength)?Math.round(e.strength*100)+'%':'未记录'],['确认次数（合并最大值）',String(e.confirmations??'未记录')],['最近确认',e.updatedAt?formatLocalTime(e.updatedAt):'未记录']);
    body.append(neuralDialogMetrics(metrics));const pair=node('div','','neural-dialog-endpoints');pair.append(neuralDialogEndpoint(a,'记忆 A',dialog),neuralDialogEndpoint(b,'记忆 B',dialog));body.append(pair);
    body.append(node('small',e.type==='association'?'模型历史反思形成的关联，不是新的客观事实。旧关联只保存证据哈希，不能恢复当时引用的原句。':'当前仍有效的可核验证据关系，不是人物亲密度或授权。','neural-dialog-footnote'));open();
  };
  const showNeuralLine=line=>{
    if(line.edge){showNeuralRelation(line.edge);return}
    const m=neuralNodes.find(n=>n.id===line.nodeId);if(!m)return;
    const emotion=line.kind==='emotion';if(emotion?!m.emotion:!Number.isFinite(m.similarity))return;
    neuralDetail(m.id);
    const {dialog,body,open}=neuralDialog(emotion?'当时情绪回声':'本次搜索相似度',neuralRelationColor(line));
    body.append(neuralDialogIntro(emotion?'同源模型情绪观察':'真实本地 Embedding 余弦相似度',emotion?'此信号来自当前经历当时的模型情绪记录，不代表现在。':'该分数反映本次查询的高维语义相关程度，不是三维距离。'));
    body.append(neuralDialogMetrics(emotion?[['当时情绪',m.emotion],['记录时间',m.emotionAt?formatLocalTime(m.emotionAt):'未记录']]:[['余弦相似度',m.similarity.toFixed(3)]]),neuralDialogEndpoint(m,'关联经历',dialog),node('small',emotion?'这不是经历之间的情绪联想。':'这不是已保存的持久联想。','neural-dialog-footnote'));open();
  };
  const showNeuralLineChoices=lines=>{
    if(lines.length===1){showNeuralLine(lines[0]);return}
    const {body,open}=neuralDialog('此处有多条连线','#789bb6');body.append(node('p','选择一条关系，查看对应的真实来源和记忆。'));
    const list=node('div','','neural-relation-list');for(const line of lines){const e=line.edge;const title=id=>neuralNodes.find(n=>n.id===id)?.title||'记忆';const label=e?neuralEdgeLabel(e)+' · '+title(e.from)+' ↔ '+title(e.to):(line.kind==='emotion'?'情绪回声':'搜索相似度')+' · '+title(line.nodeId);const btn=node('button','','neural-dialog-choice');btn.type='button';btn.style.setProperty('--relation-color',neuralRelationColor(line));btn.append(node('strong',label),node('small',e?.type==='association'?'持久联想 · 查看关系':line.kind==='semantic'?'本次检索 · 查看分数':'证据关系 · 查看来源'));btn.addEventListener('click',()=>showNeuralLine(line));list.append(btn)}body.append(list);open();
  };
  const appendNeuralHit=(group,line,label)=>{
    const hit=svgEl('line',{x1:line.a.x,y1:line.a.y,x2:line.b.x,y2:line.b.y,class:'neural-edge-hit',tabindex:0,role:'button','aria-label':label});
    const tip=svgEl('title');tip.textContent=label;hit.appendChild(tip);hit.addEventListener('keydown',event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();showNeuralLine(line)}});group.appendChild(hit);
  };
  const neuralScene={yaw:-.28,pitch:.18,zoom:1,panX:0,panY:0,dragMode:'rotate',focus:{x:0,y:0,z:0},focusToken:0,dragging:false,moved:false,lastX:0,lastY:0,pointer:null,positions:new Map()};
  const neuralKindColor={experience:'var(--neural-exp)',relationship:'var(--neural-rel)',interest:'var(--neural-int)',fact:'var(--neural-fact)'};
  const neuralKindTitle={experience:'经历',relationship:'人物互动线索',interest:'跨日兴趣',fact:'长期认识'};
  const svgEl=(tag,attrs={})=>{
    const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;
  };
  // Fallback positions are deterministic structural points, NOT semantic
  // clustering and NOT guessed embedding coordinates.
  const neuralFallback=(m,i,total)=>{
    const angle=(i+1)*2.399963229728653,layer=.38+1.23*Math.sqrt((i+1)/(total+1));
    const seed=parseInt(String(m.id||'0').slice(0,7),16)||0;
    return {x:Math.cos(angle)*layer,y:Math.sin(angle)*layer,z:Math.sin(seed*.000017)*.86};
  };
  const neuralPoint=(position)=>{
    const {yaw,pitch,zoom}=neuralScene;
    const a=Math.cos(yaw),b=Math.sin(yaw),c=Math.cos(pitch),d=Math.sin(pitch);
    const rel={x:position.x-neuralScene.focus.x,y:position.y-neuralScene.focus.y,z:position.z-neuralScene.focus.z};
    const x=rel.x*a-rel.z*b,z=rel.x*b+rel.z*a;
    const y=rel.y*c-z*d,depth=rel.y*d+z*c;
    const perspective=3.6/(3.6-depth*.30);
    const scale=zoom*perspective;
    return {x:500+neuralScene.panX+x*172*scale,y:285+neuralScene.panY+y*172*scale,z:depth,scale};
  };
  // Canvas and SVG must share the same letterboxed 1000×570 projection.
  // Independent x/y scaling made round nodes look stretched and fuzzy on
  // tall management panels, and misaligned semantic beams and hit targets.
  const neuralViewportGeometry=(width,height)=>{
    const scale=Math.min(width/1000,height/570);
    return {scale,offsetX:(width-1000*scale)/2,offsetY:(height-570*scale)/2};
  };
  let neuralDeepSelected='',neuralDeepToken=0;
  const neuralDeepSetText=text=>{$('neural-deep-hint').textContent=text};
  const deepRange=fragment=>{const [a,b]=fragment.timeAnchorMs||[];return Number.isFinite(a)?videoClock(a/1000)+(a===b?'':'～'+videoClock(b/1000)):'时间未知'};
  const closeNeuralDeep=()=>{if($('neural-deep-dialog').open)$('neural-deep-dialog').close()};
  $('neural-deep-close').addEventListener('click',closeNeuralDeep);
  $('neural-deep-dialog').addEventListener('close',()=>{++neuralDeepToken;$('neural-deep-fragments').replaceChildren();$('neural-deep-timeline').replaceChildren();$('neural-deep-preview').textContent='';$('neural-deep-expand').disabled=!neuralDeepSelected});
  const renderNeuralDeep=(records,sources,failed)=>{
    const container=$('neural-deep-fragments'),timeline=$('neural-deep-timeline'),preview=$('neural-deep-preview');
    container.replaceChildren();timeline.replaceChildren();
    const max=records.reduce((m,x)=>Math.max(m,Number(x.timeAnchorMs?.[1])||0),sources.reduce((m,x)=>Math.max(m,Number(x.observationRangeMs?.[1])||0),1));
    const axis=node('div','','deep-timeline-axis');
    for(let i=0;i<=5;i++){const mark=node('span',videoClock(max*i/5000));mark.style.left=i*20+'%';axis.append(mark)}timeline.append(axis);
    const sorted=records.slice().sort((a,b)=>(a.timeAnchorMs?.[0]??Infinity)-(b.timeAnchorMs?.[0]??Infinity)||a.observedAt-b.observedAt);
    const cards=new Map(),groups=new Map();
    for(const fragment of sorted){
      const [a,b]=fragment.timeAnchorMs||[];const key=Number.isFinite(a)&&Number.isFinite(b)?JSON.stringify([a,b]):Symbol();
      if(!groups.has(key))groups.set(key,[]);groups.get(key).push(fragment);
    }
    let idx=0;
    for(const group of groups.values()){
      const fragment=group[0];
      const card=node(group.length>1?'details':'article','','neural-deep-fragment'),head=node(group.length>1?'summary':'div','','neural-deep-fragment-head');
      head.append(node('b','采样时间 '+(++idx)+' · '+deepRange(fragment)),node('span',group.length>1?group.length+' 次记录 · 语义可能不同':fragment.certainty==='model-observation'?'模型画面观察 · 未独立核实':'已核验动作回执'));
      card.append(head);
      for(const observation of group){
        const entry=node('div');
        if(group.length>1)entry.append(node('small',observation.certainty==='model-observation'?'模型画面观察 · 未独立核实':'已核验动作回执'));
        entry.append(node('p',String(observation.content||'')));
        if(Number.isSafeInteger(observation.observedAt))entry.append(node('small','观察时间：'+formatLocalTime(observation.observedAt)));
        entry.append(node('small',observation.observationSource==='low-resolution-preview'?'全局低清预览采样':'真实解码采样'));
        if(observation.uncertainties?.length)entry.append(node('small','不确定性：'+observation.uncertainties.join('；')));
        card.append(entry);cards.set(observation,{card,entry});
      }
      container.append(card);
    }
    for(const source of sources){
      const list=records.filter(f=>f.sourceMemoryId===source.memoryId);
      timeline.append(node('div',(source.observationSource==='low-resolution-preview'?'全局预览':'真实解码')+' · '+formatLocalTime(source.observedAt)+' · '+list.length+'/'+source.totalFragments+' 片段'+(!source.available?' · '+source.reason:failed.has(source.memoryId)?' · 未能加载':''),'deep-track-label'));
      const track=node('div','','deep-timeline-track');
      for(const f of list){const [start,end]=f.timeAnchorMs||[];if(!Number.isFinite(start)||!Number.isFinite(end))continue;
        const point=node('button','','deep-time-point');point.type='button';point.style.left=(start/max*100)+'%';
        if(end>start){point.dataset.range='true';point.style.width=Math.max(1,(end-start)/max*100)+'%'}
        const label=deepRange(f)+' · '+(end>start?'区间合并描述（离散采样，非连续观看） · ':'单点观察 · ')+String(f.content||'');point.title=label;point.setAttribute('aria-label',label);
        const show=()=>{preview.textContent=label};point.addEventListener('mouseenter',show);point.addEventListener('focus',show);point.addEventListener('click',()=>{show();const target=cards.get(f);if(target){if(target.card.tagName==='DETAILS')target.card.open=true;target.entry.scrollIntoView({block:'nearest',behavior:'auto'})}});track.append(point);
      }timeline.append(track);
    }
    if(!records.length)container.append(node('p','当前没有可展示的有效深层片段；不从旧摘要或日志重建。'));
  };
  const openNeuralDeep=async()=>{
    const id=neuralDeepSelected,token=++neuralDeepToken;if(!id)return;
    const button=$('neural-deep-expand'),dialog=$('neural-deep-dialog'),status=$('neural-deep-status');button.disabled=true;
    const base='/main-session/memory/neural/deep?node='+encodeURIComponent(id);
    $('neural-deep-title').textContent='深层记忆 · '+(neuralNodes.find(n=>n.id===id)?.bvid||'证据时间线');
    status.textContent='正在核验当前账号与有效附件…';$('neural-deep-timeline').replaceChildren();$('neural-deep-fragments').replaceChildren();$('neural-deep-preview').textContent='圆点＝独立采样描述；条带＝多格或区间合并描述（非连续观看）。悬停或聚焦查看，点击定位。';
    if(!dialog.open)showNativeDialog(dialog);
    const current=()=>token===neuralDeepToken&&id===neuralDeepSelected&&dialog.open;
    try{
      const payload=await request(base);if(!current())return;
      const sources=Array.isArray(payload.sources)?payload.sources:[],records=[],failed=new Set();
      if(!sources.length){status.textContent='没有当前有效附件：'+(payload.reason||'no-detail');return}
      for(const source of sources){if(!source.available)continue;
        try{const page=await request(base+'&source='+encodeURIComponent(source.memoryId));if(!current())return;
          if(!page.available||page.truncated||page.totalFragments!==source.totalFragments||page.fragments?.length!==source.totalFragments){failed.add(source.memoryId);continue}
          records.push(...page.fragments.map(f=>({...f,sourceMemoryId:source.memoryId})));
        }catch{if(!current())return;failed.add(source.memoryId)}
        status.textContent='已加载 '+records.length+' / '+payload.totalFragments+' 个当前存储片段…';
      }
      if(!current())return;
      // Re-prove the list after reading; a changed/forgotten group must not display a stale snapshot.
      const latest=await request(base);if(!current())return;
      if(JSON.stringify(latest.sources)!==JSON.stringify(sources)){status.textContent='记忆范围已变化，请关闭后重新打开。';return}
      renderNeuralDeep(records,sources,failed);
      status.textContent='已加载 '+records.length+' / '+payload.totalFragments+' 片段 · '+sources.length+' 次视觉观察 · '+sources.filter(x=>!x.available).length+' 次无可用附件'+(failed.size?' · '+failed.size+' 次读取未完成':'')+'；未观察区间保持未知。';
    }catch(error){if(current())status.textContent='深层读取未完成：'+String(error.message||error).slice(0,110)}
    finally{if(token===neuralDeepToken)button.disabled=false;}
  };
  $('neural-deep-expand').addEventListener('click',()=>run(openNeuralDeep));
  const neuralDetail=id=>{
    const changedSelection=neuralSelected!==id;
    neuralSelected=id;
    const m=neuralNodes.find(x=>x.id===id);
    if(!m)return;
    closeNeuralDeep();++neuralDeepToken;neuralDeepSelected=m.clarity==='clear'&&m.kind==='experience'&&
      /^BV[0-9A-Za-z]{10}$/.test(String(m.bvid||''))?id:'';
    $('neural-deep-expand').disabled=!neuralDeepSelected;
    neuralDeepSetText(neuralDeepSelected?'可按需查看当前同一视频各次清晰经历下真实保存的深层证据；不读取已遗忘或其他账号的记录。':
      '当前节点不是清晰且可核验的视频经历，不会推断或展开其他记忆的深层详情。');
    $('neural-memory-detail').textContent=[m.summary,(neuralKindTitle[m.kind]||'记忆')+' · '+(m.time?formatLocalTime(m.time):'时间未记载'),
      m.clarity==='clear'&&/^BV[0-9A-Za-z]{10}$/.test(String(m.bvid||''))?'对应视频 BV：'+m.bvid:'',
      '证据来源：'+(m.source||'原有记忆记录'),'清晰程度：'+({clear:'清晰',fuzzy:'模糊',trace:'印象',unmarked:'未标注'}[m.clarity]||'未标注'),
      m.emotion?'当时的同源模型情绪观察：'+m.emotion+(m.emotionAt?' · '+formatLocalTime(m.emotionAt):'')+'（角色模拟信号，不代表现在）':'没有可核验的当时情绪关联',
      Number.isFinite(m.similarity)?'与本次查询向量的真实余弦相似度：'+m.similarity.toFixed(3)+'（高维，非三维距离）':'没有本次查询的向量相似度分数',
      m.partialCoverage?`本次公开经历：局部观察 ${m.partialCoverage.describedCount}/${m.partialCoverage.sampledCount} 格；缺口 ${m.partialCoverage.missingTimesMs.map(t=>t/1000).join('、')} 秒（结构覆盖，不代表语义核实）`:''].filter(Boolean).join('\n');
    const detail=$('neural-memory-detail');detail.classList.add('is-updated');
    const related=neuralEdges.filter(e=>e.from===id||e.to===id),links=node('div','','neural-relation-list');
    for(const e of related.slice(0,30)){const other=neuralNodes.find(n=>n.id===(e.from===id?e.to:e.from));if(!other)continue;const btn=node('button',neuralEdgeLabel(e)+' · '+other.title,'life-action');btn.type='button';btn.addEventListener('click',()=>showNeuralRelation(e));links.appendChild(btn)}
    if(related.length>30)links.append(node('small','先显示30条已载入关系。','muted'));
    if(related.length)detail.appendChild(links);
    if(changedSelection)detail.scrollTop=0;
    $('neural-memory-results').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.nodeId===id)));
    $('neural-memory-nodes').querySelectorAll('[data-node-id]').forEach(g=>g.dataset.active=String(g.dataset.nodeId===id));
    const button=Array.from($('neural-memory-results').querySelectorAll('button')).find(b=>b.dataset.nodeId===id);
    if(button){
      const list=$('neural-memory-results');
      // Scroll only the result list; do not jump the entire page.
      const top=button.getBoundingClientRect().top-list.getBoundingClientRect().top+list.scrollTop;
      const bottom=top+button.offsetHeight;
      if(top<list.scrollTop||bottom>list.scrollTop+list.clientHeight)
        list.scrollTop=Math.max(0,top-list.clientHeight/2+button.offsetHeight/2);
    }
    if(!neuralFocusMode())try{detail.focus({preventScroll:true})}catch{}
    if(neuralFocusMode()||$('neural-memory-viewport').classList.contains('is-canvas'))renderNeuralScene();
  };
  // Only the authoritative memory stage controls fading; unknown records are never assigned a made-up decay score.
  const neuralClarityOpacity=clarity=>({clear:.97,fuzzy:.66,trace:.34,unmarked:.76})[clarity]??.76;
  const neuralCategoryMatches=m=>{const kind=$('main-memory-kind').value;return !kind||(kind==='emotion'?Boolean(m.emotion):m.kind===kind)};
  const neuralVisibleNodes=()=>neuralNodes.filter(m=>neuralCategoryMatches(m)&&($('neural-show-all').checked||m.matched!==false));
  // A bounded read-only view of the SAME returned graph; rank is retrieval relevance, not memory strength.
  const neuralFocusSlice=(nodes,edges,page,selected,edgeEnabled)=>{
    const hits=nodes.filter(m=>m.matched!==false).sort((a,b)=>(Number(b.relevanceScore)||0)-(Number(a.relevanceScore)||0));
    const size=8,pages=Math.max(1,Math.ceil(hits.length/size)),current=Math.max(0,Math.min(pages-1,Math.trunc(page)||0));
    const lookup=new Map(nodes.map(m=>[m.id,m]));
    const related=lookup.has(selected)?edges.filter(e=>(e.from===selected||e.to===selected)&&e.from!==e.to&&lookup.has(e.from)&&lookup.has(e.to)&&edgeEnabled(e)):[];
    return {hits:hits.slice(current*size,(current+1)*size),total:hits.length,page:current,pages,related:related.slice(0,6),relatedTotal:related.length};
  };
  const renderNeuralFocus=()=>{
    const host=$('neural-focus-view'),visible=neuralVisibleNodes();
    const v=neuralFocusSlice(visible,neuralEdges,neuralFocusPage,neuralSelected,e=>neuralAssociationEnabled(e)&&Boolean($('neural-show-'+e.type)?.checked));
    neuralFocusPage=v.page;
    const scroll=host.scrollTop,active=document.activeElement?.dataset?.focusKey;
    host.replaceChildren();
    if(neuralFocusLoading){host.append(info('正在读取当前可回忆节点…'));return;}
    const header=node('div','','neural-focus-query');header.append(node('small','本次搜索 · 按相关性排序'),node('strong',neuralLoadedQuery||'当前回忆'),node('small',`${v.total} 个已载入命中 · 每页最多8个；位置只表示阅读顺序，不代表记忆强度`));host.append(header);
    const pages=node('div','','neural-focus-pagination');
    const pageButton=(label,delta,disabled,key)=>{const b=node('button',label);b.type='button';b.dataset.focusKey=key;b.disabled=disabled;b.addEventListener('click',()=>{neuralFocusPage+=delta;renderNeuralFocus();host.scrollTop=0});return b};
    pages.append(pageButton('上一页',-1,v.page===0,'prev'),node('span',`第 ${v.page+1} / ${v.pages} 页`),pageButton('下一页',1,v.page+1>=v.pages,'next'));host.append(pages);
    const grid=node('div','','neural-focus-grid');
    for(const [i,m] of v.hits.entries()){
      const b=node('button','','neural-focus-card');b.type='button';b.dataset.focusKey='hit:'+m.id;b.setAttribute('aria-pressed',String(neuralSelected===m.id));
      const meta=node('small',`${v.page*8+i+1} · ${neuralKindTitle[m.kind]||'记忆'} · ${Number.isFinite(m.similarity)?'余弦 '+m.similarity.toFixed(3):'关键词命中'}`);
      b.append(meta,node('strong',m.title),node('span',m.summary||'', 'neural-focus-excerpt'));
      if(m.partialCoverage)b.append(node('small',`局部视觉 ${m.partialCoverage.describedCount}/${m.partialCoverage.sampledCount} 格 · 非完整观看`));
      b.addEventListener('click',()=>{neuralDetail(m.id);setNeuralInspector(true)});grid.append(b);
    }
    if(!v.total)grid.append(info('没有匹配的记忆。可修改搜索词，或切换关系全图查看背景。'));
    host.append(grid);
    const selected=visible.find(m=>m.id===neuralSelected);
    if(selected){const links=node('section','','neural-focus-relations');links.append(node('strong','选中记忆的直接关系'),node('small',selected.title+' · '+v.relatedTotal+' 条当前筛选内关系'));
      const list=node('div','','neural-focus-links');
      for(const [i,e] of v.related.entries()){const other=visible.find(m=>m.id===(e.from===selected.id?e.to:e.from));if(!other)continue;const b=node('button',neuralEdgeLabel(e)+' → '+other.title);b.type='button';b.dataset.focusKey='edge:'+i;b.addEventListener('click',()=>showNeuralRelation(e));list.append(b)}
      if(!v.relatedTotal)list.append(info('当前可见节点没有已核验的直接关系；搜索相似度不等于持久联想。'));
      if(v.relatedTotal>6)list.append(info('这里只展示前6条；可在详情中查看更多或切换关系全图。'));
      links.append(list);host.append(links);
    }
    host.scrollTop=scroll;
    if(active){const buttons=[...host.querySelectorAll('[data-focus-key]')],next=buttons.find(b=>b.dataset.focusKey===active&&!b.disabled)||buttons.find(b=>!b.disabled);if(next)try{next.focus({preventScroll:true})}catch{}}
    $('neural-memory-count').textContent=`${v.hits.length} 个聚焦 / ${v.total} 个已载入命中`;
  };
  const neuralPositionOf=(m,i,n)=>m.position&&['x','y','z'].every(k=>Number.isFinite(m.position[k]))
    ?m.position:neuralFallback(m,i,n);
  // Dense maps use Canvas rather than 10,000 SVG nodes; the SVG remains the
  // accessible keyboard interaction surface for smaller scenes.
  const neuralCanvas=$('neural-memory-canvas'),neuralViewport=$('neural-memory-viewport');
  const renderSemanticConnections=()=>{
    const group=$('neural-semantic-beams');group.replaceChildren();neuralBeamHits=[];
    if(!['search','graph'].includes($('neural-view-mode').value)||!neuralQueryReady||!neuralQueryPosition||!neuralLoadedQuery)return;
    const origin=neuralPoint(neuralQueryPosition);
    // Full embedding cosine, NEVER projected Euclidean distance. The same
    // semantic relationship remains visible even when the nodes look far away.
    const targets=neuralVisibleNodes().filter(m=>m.matched&&Number.isFinite(m.similarity)&&neuralScene.positions.has(m.id))
      .sort((a,b)=>b.similarity-a.similarity).slice(0,320);
    const amount=Math.max(0,Math.min(1,neuralAnimationProgress));
    for(const [i,m] of targets.entries()){
      const pt=neuralScene.positions.get(m.id),sim=Math.max(0,Math.min(1,m.similarity));
      const phase=Math.max(0,Math.min(1,amount*1.55-i/Math.max(20,targets.length)*.5));
      if(!phase)continue;
      const beam=svgEl('line',{x1:origin.x,y1:origin.y,x2:origin.x+(pt.x-origin.x)*phase,y2:origin.y+(pt.y-origin.y)*phase,
        class:'neural-semantic-beam','stroke-width':(.5+sim*5).toFixed(2),'stroke-opacity':(.12+.84*sim).toFixed(3)});
      const title=svgEl('title');title.textContent='真实 Embedding 余弦相似度 '+m.similarity.toFixed(3)+'（与屏幕距离无关）';beam.appendChild(title);
      group.appendChild(beam);neuralBeamHits.push({kind:'semantic',nodeId:m.id,a:origin,b:{x:origin.x+(pt.x-origin.x)*phase,y:origin.y+(pt.y-origin.y)*phase}});
    }
    const anchor=svgEl('circle',{cx:origin.x,cy:origin.y,r:Math.max(6,10*origin.scale),class:'neural-query-anchor'});
    const hint=svgEl('title');hint.textContent='当前搜索词的真实本地查询向量 · PCA 三维位置';anchor.appendChild(hint);group.appendChild(anchor);
  };
  const animateSemanticQuery=version=>{
    neuralAnimationProgress=neuralQueryReady?0:1;
    const label=$('neural-query-stage');
    if(!neuralQueryReady){label.textContent='关键词匹配（未生成可用的本地查询向量；没有语义关联线）';renderSemanticConnections();return}
    if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches||typeof requestAnimationFrame!=='function'){
      neuralAnimationProgress=1;label.textContent='查询词 → 本地 Embedding → PCA 投影 → 高维余弦相似度关联';renderSemanticConnections();return;
    }
    const start=performance.now();
    const tick=at=>{
      if(version!==neuralRequestVersion)return;
      neuralAnimationProgress=Math.min(1,(at-start)/1450);
      label.textContent=neuralAnimationProgress<.18?'查询词 → 本地 Embedding 已完成':neuralAnimationProgress<.40?'查询向量 → 投入 PCA 三维空间':
        neuralAnimationProgress<1?'语义信号 → 按真实余弦相似度点亮命中记忆':'高维语义关联已显示（线粗／亮＝余弦分数，与空间距离无关）';
      renderSemanticConnections();
      if(neuralAnimationProgress<1)requestAnimationFrame(tick);
    };requestAnimationFrame(tick);
  };
  // Retain birth timestamps so a refresh during entrance does not cancel a star's animation.
  const neuralStarBirths=new Map();
  let neuralCanvasStarKey='',neuralCanvasStarStart=0,neuralCanvasStarQueued=false;
  const renderNeuralScene=()=>{
    const edges=$('neural-memory-edges'),nodes=$('neural-memory-nodes');
    edges.replaceChildren();nodes.replaceChildren();neuralScene.positions.clear();neuralHitLines=[];
    neuralViewport.classList.toggle('is-focus-view',neuralFocusMode());
    $('neural-memory-reset').textContent=neuralFocusMode()?'⟲ 回到首页':'⟲ 重置视角';
    $('neural-memory-reset').title=neuralFocusMode()?'回到聚焦阅读第一页':'回到初始视角';
    $('neural-focus-view').hidden=!neuralFocusMode();
    if(neuralFocusMode()){neuralViewport.classList.remove('is-canvas');renderSemanticConnections();drawRecentNeuralActivation();renderNeuralFocus();return;}
    const shown=neuralVisibleNodes(),large=shown.length>400;
    $('neural-memory-count').textContent=`${shown.length} 个可见 / ${neuralNodes.length} 个真实节点`;
    const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const starKey=large?[shown.length,...shown.slice(0,3).map(m=>m.id),...shown.slice(-3).map(m=>m.id)].join('|'):'';
    if(large&&starKey!==neuralCanvasStarKey){neuralCanvasStarKey=starKey;neuralCanvasStarStart=performance.now();}
    const starElapsed=large&&!reducedMotion?performance.now()-neuralCanvasStarStart:2000;
    if(large&&!reducedMotion&&starElapsed<1250&&!neuralCanvasStarQueued&&typeof requestAnimationFrame==='function'){
      neuralCanvasStarQueued=true;
      requestAnimationFrame(()=>{neuralCanvasStarQueued=false;if(!$('panel-life')?.hidden&&neuralViewport.classList.contains('is-canvas'))renderNeuralScene();});
    }
    neuralViewport.classList.toggle('is-canvas',large);
    const projected=shown.map((m,i)=>({m,pt:neuralPoint(neuralPositionOf(m,i,shown.length))})).sort((a,b)=>a.pt.z-b.pt.z);
    for(const {m,pt} of projected)neuralScene.positions.set(m.id,pt);
    const selectedEdges=neuralEdges.filter(e=>neuralScene.positions.has(e.from)&&neuralScene.positions.has(e.to));
    const count={interest:0,relationship:0,source:0,association:0};
    for(const e of selectedEdges)if(e.type in count&&neuralAssociationEnabled(e))count[e.type]++;
    for(const type of Object.keys(count)){
      const el=$('neural-'+type+'-edge-count');if(el)el.textContent='('+count[type]+'/'+Number(neuralEvidenceTotals[type]??count[type])+')';
      const toggle=$('neural-show-'+type);
      if(toggle)toggle.title=count[type]?'这批记忆里有 '+count[type]+' 条经来源验证的连线':'当前可见节点没有此类来源交集，无法绘制';
    }
    const moodVisible=shown.filter(m=>m.emotion&&m.matched!==false).length;
    for(const id of ['neural-emotion-count','neural-emotion-filter-count'])if($(id))$(id).textContent='('+moodVisible+'/'+neuralEmotionTotal+')';
    for(const input of $('neural-association-types').querySelectorAll('[data-association-type]')){const type=input.dataset.associationType,n=Number(neuralAssociationTypes[type]||0),v=selectedEdges.filter(e=>e.type==='association'&&e.associationType===type).length;input.disabled=!$('neural-show-association').checked;const countEl=$('neural-association-types').querySelector('[data-association-count="'+type+'"]');if(countEl)countEl.textContent='('+(input.checked?v:0)+'/'+n+')';}
    $('neural-evidence-explanation').textContent='可绘制 / 本次读取有效；最近联想只显示真实近期路径，搜索命中点亮真实检索节点，关系全图展示已存关系。筛选仅隐藏线条，不删除记忆。旧情绪无同源凭据不回填。';
    const fullGraph=$('neural-view-mode').value==='graph';
    const showType={interest:fullGraph&&$('neural-show-interest').checked,relationship:fullGraph&&$('neural-show-relationship').checked,source:fullGraph&&$('neural-show-source').checked,association:fullGraph&&$('neural-show-association').checked};
    if(large){
      const ctx=neuralCanvas.getContext?.('2d');if(!ctx)return;
      const rect=neuralViewport.getBoundingClientRect(),dpr=Math.min(3,Math.max(1,window.devicePixelRatio||1));
      const width=Math.max(1,Math.round(rect.width)),height=Math.max(1,Math.round(rect.height));
      if(neuralCanvas.width!==Math.round(width*dpr))neuralCanvas.width=Math.round(width*dpr);
      if(neuralCanvas.height!==Math.round(height*dpr))neuralCanvas.height=Math.round(height*dpr);
      ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,neuralCanvas.width,neuralCanvas.height);
      const geometry=neuralViewportGeometry(width,height);
      ctx.setTransform(dpr*geometry.scale,0,0,dpr*geometry.scale,dpr*geometry.offsetX,dpr*geometry.offsetY);
      const edgeColors={interest:'#2a9b7c',relationship:'#ca85b3',source:'#789bb6'};
      for(const e of selectedEdges){
        if(!showType[e.type]||!neuralAssociationEnabled(e))continue;
        const a=neuralScene.positions.get(e.from),b=neuralScene.positions.get(e.to);
        if(!a||!b)continue;
        if(starElapsed>0)neuralHitLines.push({edge:e,a,b});
        ctx.strokeStyle=e.type==='association'?(neuralAssociationColors[e.associationType]||'#16a6a0'):(edgeColors[e.type]||'#8fa1b5');ctx.globalAlpha=(e.type==='association'?.25+.5*Number(e.strength||0):.4)*Math.min(1,starElapsed/630);
        ctx.lineWidth=e.type==='association'?1+2*Number(e.strength||0):1.2;ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();
      }
      const nodeColors={experience:'#3688cf',relationship:'#ca70a7',interest:'#1f9c78',fact:'#d6a04a'};
      const showSheen=projected.length<=2500;
      const starBatch=Math.max(1,Math.ceil(projected.length/10));
      for(const [starIndex,{m,pt}] of projected.entries()){
        const active=m.id===neuralSelected,hit=m.matched!==false;
        const starDelay=Math.floor(starIndex/starBatch)*72;
        const starProgress=Math.max(0,Math.min(1,(starElapsed-starDelay)/410));
        const starAlpha=starProgress*starProgress*(3-2*starProgress);
        const opacity=(hit?neuralClarityOpacity(m.clarity):.085)*starAlpha;
        const radius=Math.max(3.5,Math.min(7.8,5.1*pt.scale));
        ctx.globalAlpha=opacity;ctx.fillStyle=hit?(nodeColors[m.kind]||'#3688cf'):'#8393a7';
        ctx.beginPath();ctx.arc(pt.x,pt.y,radius,0,Math.PI*2);ctx.fill();
        ctx.globalAlpha=hit?Math.min(.88,opacity*.9):.12;
        ctx.strokeStyle=hit?'#eef8ff':'#d9e0e8';ctx.lineWidth=.95;ctx.stroke();
        if(hit&&(showSheen||active)){
          ctx.globalAlpha=opacity*.68;ctx.fillStyle='#ffffff';ctx.beginPath();
          ctx.arc(pt.x-radius*.24,pt.y-radius*.27,Math.max(.8,radius*.22),0,Math.PI*2);ctx.fill();
        }
        if(active){
          ctx.globalAlpha=.9;ctx.strokeStyle='#176eaa';ctx.lineWidth=2.2;ctx.beginPath();
          ctx.arc(pt.x,pt.y,radius+3.2,0,Math.PI*2);ctx.stroke();
          ctx.globalAlpha=1;ctx.font='600 13px sans-serif';ctx.fillStyle='#23658f';
          ctx.fillText(String(m.title||'').slice(0,22),pt.x+radius+10,pt.y-9);
        }
        if(fullGraph&&hit&&m.emotion&&$('neural-show-emotion').checked&&starAlpha>0){const echo={x:pt.x+radius+14,y:pt.y-radius-15};neuralHitLines.push({kind:'emotion',nodeId:m.id,a:pt,b:echo});ctx.globalAlpha=opacity*.85;ctx.strokeStyle='#9467cc';ctx.lineWidth=1.3;ctx.beginPath();ctx.moveTo(pt.x,pt.y);ctx.lineTo(echo.x,echo.y);ctx.stroke();ctx.fillStyle='#9467cc';ctx.beginPath();ctx.arc(echo.x,echo.y,4,0,Math.PI*2);ctx.fill()}
      }
      ctx.globalAlpha=1;renderSemanticConnections();drawRecentNeuralActivation();return;
    }
    for(const e of selectedEdges){
      if(!showType[e.type]||!neuralAssociationEnabled(e))continue;
      const a=neuralScene.positions.get(e.from),b=neuralScene.positions.get(e.to);
      const line=svgEl('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,class:'neural-edge','data-type':e.type,
        'stroke-opacity':Math.max(.15,.55+(a.z+b.z)*.05)});
      if(e.type==='association'){line.style.stroke=neuralAssociationColors[e.associationType]||'#16a6a0';line.style.strokeOpacity=String(.25+.5*Number(e.strength||0));line.style.strokeWidth=String(1+2*Number(e.strength||0));}
      edges.appendChild(line);const hit={edge:e,a,b};neuralHitLines.push(hit);appendNeuralHit(edges,hit,neuralEdgeLabel(e));
    }
    for(const [starIndex,{m,pt}] of projected.entries()){
      const hit=m.matched!==false;
      const g=svgEl('g',{class:'neural-node',tabindex:0,role:'button','aria-label':'查看回忆：'+m.title,
        'data-node-id':m.id,'data-active':String(m.id===neuralSelected),'data-matched':String(hit),'data-clarity':m.clarity||'unmarked'});
      const starId=String(m.id),now=performance.now();
      if(!neuralStarBirths.has(starId))neuralStarBirths.set(starId,now);
      const age=now-neuralStarBirths.get(starId);
      if(!reducedMotion&&age<1800){g.classList.add('is-appearing');
        g.style.setProperty('--neural-stagger',(Math.min(1150,Math.floor(starIndex/10)*68)-age).toFixed(0)+'ms');}
      const radius=Math.max(4,Math.min(11,5.5*pt.scale));
      g.appendChild(svgEl('circle',{class:'neural-dot',cx:pt.x,cy:pt.y,r:radius,
        fill:hit?(neuralKindColor[m.kind]||'var(--neural-exp)'):'var(--muted)',
        opacity:hit?Math.min(1,Math.max(.22,neuralClarityOpacity(m.clarity)*(.94+pt.z*.035))):.12}));
      if(hit)g.appendChild(svgEl('circle',{class:'neural-sheen',cx:pt.x-radius*.24,cy:pt.y-radius*.27,
        r:Math.max(.8,radius*.22),opacity:(neuralClarityOpacity(m.clarity)*.68).toFixed(2)}));
      const tip=svgEl('title');tip.textContent=m.title+' · '+(hit?'检索命中':'当前检索未命中')+' · '+({clear:'清晰',fuzzy:'模糊',trace:'印象',unmarked:'衰减未标注'}[m.clarity]||'衰减未标注');g.appendChild(tip);
      if(m.id===neuralSelected&&hit){const label=svgEl('text',{x:pt.x,y:pt.y+radius+15});label.textContent=String(m.title||'').slice(0,12);g.appendChild(label)}
      g.addEventListener('click',()=>{if(!neuralScene.moved){neuralDetail(m.id);setNeuralInspector(true)}});
      g.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();neuralDetail(m.id);setNeuralInspector(true)}});
      nodes.appendChild(g);
      if(fullGraph&&hit&&m.emotion&&$('neural-show-emotion').checked){
        const x=pt.x+radius+14,y=pt.y-radius-15;
        edges.appendChild(svgEl('line',{x1:pt.x,y1:pt.y,x2:x,y2:y,class:'neural-emotion-link'}));const line={kind:'emotion',nodeId:m.id,a:pt,b:{x,y}};neuralHitLines.push(line);appendNeuralHit(edges,line,'当时情绪回声 · '+m.title);
        const echo=svgEl('circle',{cx:x,cy:y,r:6,class:'neural-emotion-echo'});
        const note=svgEl('title');note.textContent='当时的情绪观察：'+m.emotion;echo.appendChild(note);nodes.appendChild(echo);
      }
    }
    renderSemanticConnections();drawRecentNeuralActivation();
  };
  const drawNeuralMemory=()=>{
    const results=$('neural-memory-results');results.replaceChildren();
    if(neuralFocusLoading){closeNeuralDeep();++neuralDeepToken;neuralDeepSelected='';$('neural-deep-expand').disabled=true;$('neural-memory-detail').textContent='正在读取当前可回忆记录…';results.append(info('正在读取…'));renderNeuralScene();return;}
    const visible=neuralVisibleNodes(),hits=visible.filter(m=>m.matched!==false).sort((a,b)=>(Number(b.relevanceScore)||0)-(Number(a.relevanceScore)||0));
    // Result cards are an accessible window into the graph, not a second
    // unbounded 10k-element DOM. Canvas clicks still access ALL node details.
    const listed=(hits.length?hits:(!$('main-session-history-query').value.trim()?visible:[])).slice(0,120);
    for(const [i,m] of listed.entries()){
      const btn=node('button','','neural-memory-result');btn.type='button';btn.dataset.nodeId=m.id;
      btn.setAttribute('aria-pressed',String(neuralSelected===m.id));
      btn.append(node('strong',m.title),node('small',(neuralKindTitle[m.kind]||'记忆')+' · '+(m.source||'证据来源')+
        (Number.isFinite(m.similarity)?' · 余弦 '+m.similarity.toFixed(3):'')));
      if(!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)btn.style.animationDelay=Math.min(450,i*16)+'ms';
      btn.addEventListener('click',()=>neuralDetail(m.id));results.appendChild(btn);
    }
    if(hits.length>120)results.append(info('详情列表先显示前 120 个命中；聚焦分页或关系全图仍可选择其余已载入命中。'));
    if(!hits.length)neuralSelected='';
    renderNeuralScene();
    if(!hits.length){
      neuralSelected='';closeNeuralDeep();++neuralDeepToken;neuralDeepSelected='';$('neural-deep-expand').disabled=true;
      results.append(info(visible.length?'没有与关键词匹配的回忆；关系全图可查看暗色背景。':'当前没有可显示的可回忆记录。'));
      $('neural-memory-detail').textContent='没有证据支持的匹配结果，不会编造记忆。';
    }else neuralDetail(hits.some(m=>m.id===neuralSelected)?neuralSelected:hits[0].id);
  };
  const focusNeuralHits=version=>{
    if(version!==neuralRequestVersion)return;
    fitNeuralView();
  };
  // Fit actual projected nodes once at first load/reset, never during drag.
  const fitNeuralView=()=>{
    neuralScene.focusToken++;neuralScene.yaw=-.28;neuralScene.pitch=.18;neuralScene.zoom=1;neuralScene.panX=0;neuralScene.panY=0;neuralScene.focus={x:0,y:0,z:0};
    const shown=neuralVisibleNodes(),points=shown.map((m,i)=>neuralPoint(neuralPositionOf(m,i,shown.length))).filter(p=>Number.isFinite(p.x)&&Number.isFinite(p.y));
    if(neuralLoadedQuery&&neuralQueryReady&&neuralQueryPosition){const p=neuralPoint(neuralQueryPosition);if(Number.isFinite(p.x)&&Number.isFinite(p.y))points.push(p);}
    if(!points.length)return;
    const bounds=points.reduce((b,p)=>({left:Math.min(b.left,p.x),right:Math.max(b.right,p.x),top:Math.min(b.top,p.y),bottom:Math.max(b.bottom,p.y)}),{left:Infinity,right:-Infinity,top:Infinity,bottom:-Infinity});
    const zoom=Math.min(1.35,860/Math.max(1,bounds.right-bounds.left),460/Math.max(1,bounds.bottom-bounds.top));
    neuralScene.zoom=zoom;neuralScene.panX=(500-(bounds.left+bounds.right)/2)*zoom;neuralScene.panY=(285-(bounds.top+bounds.bottom)/2)*zoom;
  };
  // Replay only a real, current-account, revalidated public planner return.
  // The server sends opaque graph IDs; a hidden/unloaded edge is never drawn.
  let neuralActivationToken=0,neuralActivationRequest=0,neuralActivationBusy=false;
  let recentNeuralActivation=null,neuralActivationStarted=0,neuralActivationExpiry=null,neuralActivationReloaded='';
  const clearNeuralActivation=()=>{
    neuralActivationToken++;recentNeuralActivation=null;
    if(neuralActivationExpiry!==null)clearTimeout(neuralActivationExpiry);
    neuralActivationExpiry=null;$('neural-activation-path').replaceChildren();
  };
  const neuralActivationDrawable=steps=>Array.isArray(steps)&&steps.length>0&&steps.length<=2&&$('neural-show-association').checked&&steps.every(step=>neuralScene.positions.has(step.from)&&neuralScene.positions.has(step.to)&&(step.associationType==='immediate'||neuralEdges.some(e=>e.type==='association'&&e.associationType===step.associationType&&neuralAssociationEnabled(e)&&((e.from===step.from&&e.to===step.to)||(e.from===step.to&&e.to===step.from)))));
  // Keep the latest verified path visible after the animation. Redraw on camera
  // movement and filter changes; static graph edges are a separate view.
  const drawRecentNeuralActivation=()=>{
    const group=$('neural-activation-path');group.replaceChildren();
    const activation=recentNeuralActivation;
    if(!activation||activation.at+86400000<=Date.now()||$('neural-view-mode').value!=='recent'||document.hidden||!neuralActivationDrawable(activation.steps))return;
    const age=performance.now()-neuralActivationStarted,reduced=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    for(const [i,step] of activation.steps.entries()){
      const a=neuralScene.positions.get(step.from),b=neuralScene.positions.get(step.to),phase=reduced?1:Math.min(1,Math.max(0,(age-i*720)/720));
      if(phase<=0)continue;
      const x=a.x+(b.x-a.x)*phase,y=a.y+(b.y-a.y)*phase;
      const line=svgEl('line',{x1:a.x,y1:a.y,x2:x,y2:y});line.style.stroke=step.associationType==='immediate'?'#e2b45e':neuralAssociationColors[step.associationType]||'#16a6a0';if(step.associationType==='immediate')line.style.strokeDasharray='7 5';
      group.append(line,svgEl('circle',{cx:a.x,cy:a.y,r:5}),svgEl('circle',{cx:x,cy:y,r:5}));
    }
  };
  const playNeuralActivation=activation=>{
    clearNeuralActivation();recentNeuralActivation=activation;neuralActivationStarted=performance.now();
    // A receipt is only retained for 24 hours by the host. Do not keep a
    // path on screen beyond that time, even when a refresh is delayed.
    const remaining=Math.min(86400000,Math.max(0,activation.at+86400000-Date.now()));
    if(!remaining){clearNeuralActivation();return false}
    const token=neuralActivationToken;
    neuralActivationExpiry=setTimeout(()=>{if(token===neuralActivationToken){clearNeuralActivation();$('neural-activation-status').textContent='暂无近期核验的联想召回'}},remaining);
    const tick=()=>{
      if(token!==neuralActivationToken)return;
      drawRecentNeuralActivation();
      if(!document.hidden&&performance.now()-neuralActivationStarted<activation.steps.length*720)requestAnimationFrame(tick);
    };tick();return true;
  };
  const recallChannels={'life':'自主探索','main-chat':'主 Session','owner-dm':'主人私信','friend-dm':'好友私信','owner-comment':'主人评论','friend-comment':'好友评论','video-comment':'自主视频评论','reflection':'人生反思'};
  const recallLabels={'no-observation':'尚未记录公开回忆','no-hit':'这次没有找到公开经历','ordinary-recall':'已回忆，暂无可回放联想','no-association':'已回忆，未找到可回放联想','rejected':'候选未通过核验','verified':'已核验联想','expired':'最近真实联想已超过 24 小时回放窗口','invalidated':'路径已失效（可能遗忘或证据变化）','unavailable':'当前账号或记忆未就绪','selection-unavailable':'所选联想已过期、失效或不再保留','path-not-in-current-projection':'已核验但不在当前图谱'};
  const replayFeedback=text=>{const el=$('neural-replay-feedback');if(el)el.textContent=text;};
  const clearRecallHistory=()=>{const picker=$('neural-replay-selection'),list=$('neural-recall-activity-list');if(picker){picker.replaceChildren();picker.value='';}if(list)list.replaceChildren();};
  const refreshNeuralActivation=async({replay=false}={},pageScope=null)=>{pageScope?.check();
    if(platformSettingsUnavailable()){clearNeuralActivation();clearRecallHistory();if(replay)replayFeedback('尚未接入平台经历。');$('neural-activation-status').textContent='平台经历未接入';if($('neural-recall-diagnostic'))$('neural-recall-diagnostic').textContent='当前未接入平台经历，无法核验公开经历联想。';return;}
    if(neuralActivationBusy&&!replay)return;
    const version=++neuralActivationRequest,graphVersion=neuralRequestVersion;neuralActivationBusy=true;
    const status=$('neural-activation-status'),picker=$('neural-replay-selection'),selected=picker?.value||'';
    if(replay){clearNeuralActivation();status.textContent='正在核验联想…';replayFeedback('正在核验所选联想…');}
    try{
      const data=await request('/main-session/memory/neural/activation'+(selected?'?receipt='+encodeURIComponent(selected):''),undefined, {pageScope});
      if(version!==neuralActivationRequest||graphVersion!==neuralRequestVersion)return;
      const d=data.diagnostic,diagnostic=$('neural-recall-diagnostic');if(!Array.isArray(data.paths))clearRecallHistory();
      if(diagnostic){diagnostic.textContent=(d?.state==='no-observation'&&data.paths?.length?'本次运行尚无新公开回忆，仍有 '+data.paths.length+' 条历史联想可回放':recallLabels[d?.state]||recallLabels[data.reason]||'暂无可核验联想')+(d?.at?' · '+formatLocalTime(d.at):'')+(d?' · 本次运行回忆 '+(d.observed||0)+' 次，命中 '+(d.matched||0)+' 次，候选 '+(d.candidates||0)+' 次，核验联想 '+(d.verified||0)+' 次':'')+(!localEmbeddingEnabled?' · 语义图谱未就绪，动画暂不可用':'')+(d?.historyStorage==='unavailable'?' · 本地联想记录暂不可用，无法保证重启保留':'')+'。回放不调用模型。';}
      if(picker&&Array.isArray(data.paths)){
        picker.replaceChildren();const addOption=(id,label)=>{const o=document.createElement('option');o.value=id;o.textContent=label;picker.append(o);};
        addOption('','最近有效联想');for(const p of data.paths.slice(0,20))addOption(p.id,formatLocalTime(p.at)+' · '+(recallChannels[p.channel]||'回忆')+' · '+(p.mode==='immediate'&&Object.hasOwn(neuralAssociationLabels,p.relationType)?'AI 主动联想 · '+neuralAssociationLabels[p.relationType]:(p.mode==='immediate'?'即时':'持久')+'联想'));
        // Keep the invalid selection visible; never replay another path silently.
        if(selected&&!data.paths.some(p=>p.id===selected))addOption(selected,'所选联想已不可用');picker.value=selected;
      }
      const activityList=$('neural-recall-activity-list');if(activityList&&Array.isArray(data.activities)){
        activityList.replaceChildren();if(!data.activities.length)activityList.textContent='尚无近期公开回忆记录。';
        for(const row of data.activities.slice(0,20)){const el=document.createElement('p');el.className='muted';el.style.margin='6px 0';el.textContent=formatLocalTime(row.at)+' · '+(recallChannels[row.channel]||'回忆')+' · '+(recallLabels[row.state]||'不可回放');activityList.append(el);}
      }
      const a=data.activation;
      if(!a||!Array.isArray(a.steps)||!a.steps.length||a.steps.length>2||!Number.isFinite(a.at)||a.at+86400000<=Date.now()){clearNeuralActivation();status.textContent=recallLabels[data.reason]||'暂无近期核验的联想召回';if(replay||selected||data.reason==='unavailable'||data.reason==='invalidated'){const message='无法回放：'+status.textContent;replayFeedback(message);if(replay)status.textContent=message;}return}
      if(!localEmbeddingEnabled){clearNeuralActivation();status.textContent='已核验真实联想；语义图谱未就绪，暂不能回放';if(replay)replayFeedback(status.textContent);return;}
      // New memories/edges may have appeared since the graph snapshot. Refresh
      // at most once per receipt in the unfiltered recent view; never create
      // synthetic nodes or remove user filters to force a path onto the graph.
      const missing=a.steps.some(step=>!neuralScene.positions.has(step.from)||!neuralScene.positions.has(step.to)||step.associationType!=='immediate'&&!neuralEdges.some(e=>e.type==='association'&&e.associationType===step.associationType&&((e.from===step.from&&e.to===step.to)||(e.from===step.to&&e.to===step.from))));
      if(missing&&$('neural-view-mode').value==='recent'&&!$('main-session-history-query').value.trim()&&neuralActivationReloaded!==a.id){
        neuralActivationReloaded=a.id;clearNeuralActivation();status.textContent='正在更新回忆场…';if(replay)replayFeedback('正在更新图谱；若节点仍不可见，请检查筛选。');void renderNeuralMemory(pageScope).catch(e=>{/* optional refresh; visible retry remains available */});return;
      }
      const drawable=neuralActivationDrawable(a.steps);
      const recallSource=({'life':'自主探索','main-chat':'聊天回忆','owner-dm':'主人私信','friend-dm':'好友私信','owner-comment':'主人评论','friend-comment':'好友评论','video-comment':'自主视频评论','reflection':'人生反思'})[a.channel]||'记忆回忆';
      const aiRelation=a.mode==='immediate'&&Object.hasOwn(neuralAssociationLabels,a.relationType)?neuralAssociationLabels[a.relationType]:'';
      status.textContent=recallSource+(aiRelation?' · AI 主动联想（临时） · '+aiRelation+' · ':a.mode==='immediate'?' · 即时联想（临时） · ':' · 持久联想 · ')+a.steps.length+' 跳 · '+formatLocalTime(a.at)+(drawable?'':' · 当前节点或筛选未包含此路径');
      status.title=aiRelation?'模型主动提出、两段原文已核验的临时关系；未保存为长期关系，也不代表新的事实。':a.mode==='immediate'?'本次检索发现的临时联系（虚线），未保存为长期关系。':'来自真实回忆的公开经历关联，不代表已采用或行动。只保留最近24小时，回放前重新核验。';
      if(!drawable){clearNeuralActivation();if(replay)replayFeedback('无法回放：当前节点或筛选未包含该路径。');return;}
      if(replay||a.id!==recentNeuralActivation?.id)playNeuralActivation(a);else drawRecentNeuralActivation();if(replay)replayFeedback('已核验并回放 '+formatLocalTime(a.at)+' 的联想。');
    }catch{pageScope?.check();if(version===neuralActivationRequest){clearNeuralActivation();clearRecallHistory();status.textContent='近期联想核验暂不可用';if(replay)replayFeedback('无法回放：请检查管理中心连接。');if($('neural-recall-diagnostic'))$('neural-recall-diagnostic').textContent='真实联想诊断暂不可用，请检查本机权限或连接。'}}
    finally{if(version===neuralActivationRequest)neuralActivationBusy=false;}
  };
  $('neural-view-mode').addEventListener('change',()=>{neuralScene.focusToken++;if(!neuralFocusMode())fitNeuralView();renderNeuralScene();if($('neural-view-mode').value==='recent')void refreshNeuralActivation({replay:true})});
  const replaySelected=()=>{$('neural-view-mode').value='recent';renderNeuralScene();void refreshNeuralActivation({replay:true})};
  $('neural-activation-replay').addEventListener('click',replaySelected);$('neural-history-replay')?.addEventListener('click',replaySelected);$('neural-replay-selection')?.addEventListener('change',replaySelected);
  const sceneSVG=neuralViewport;
  sceneSVG.addEventListener('pointerdown',e=>{
    if(neuralFocusMode()||e.button!==0&&e.button!==2)return;
    if(e.target.closest?.('button'))return;
    neuralScene.dragMode=e.button===2?'pan':'rotate';
    neuralScene.dragging=true;neuralScene.moved=false;neuralScene.pointer=e.pointerId;
    neuralScene.lastX=e.clientX;neuralScene.lastY=e.clientY;
    sceneSVG.classList.add('is-dragging');
  });
  sceneSVG.addEventListener('pointermove',e=>{
    if(!neuralScene.dragging||neuralScene.pointer!==e.pointerId)return;
    const dx=e.clientX-neuralScene.lastX,dy=e.clientY-neuralScene.lastY;
    if(Math.abs(dx)+Math.abs(dy)>2)neuralScene.moved=true;
    neuralScene.lastX=e.clientX;neuralScene.lastY=e.clientY;
    if(!neuralScene.moved)return;
    if(!sceneSVG.hasPointerCapture?.(e.pointerId))try{sceneSVG.setPointerCapture?.(e.pointerId)}catch{}
    if(neuralScene.dragMode==='pan'){
      const rect=sceneSVG.getBoundingClientRect(),geometry=neuralViewportGeometry(rect.width,rect.height);
      neuralScene.panX+=dx/geometry.scale;neuralScene.panY+=dy/geometry.scale;
    }else{neuralScene.yaw+=dx*.008;neuralScene.pitch+=dy*.008;}
    renderNeuralScene();
  });
  const stopNeuralDrag=e=>{
    if(e.pointerId!==neuralScene.pointer)return;
    neuralScene.dragging=false;neuralScene.pointer=null;sceneSVG.classList.remove('is-dragging');
    try{sceneSVG.releasePointerCapture?.(e.pointerId)}catch{}
    // Delay reset until after the synthetic click generated by pointerup.
    if(neuralScene.moved)setTimeout(()=>{neuralScene.moved=false},0);
  };
  sceneSVG.addEventListener('contextmenu',e=>e.preventDefault());
  sceneSVG.addEventListener('pointerup',stopNeuralDrag);
  sceneSVG.addEventListener('pointercancel',stopNeuralDrag);
  sceneSVG.addEventListener('wheel',e=>{
    if(neuralFocusMode())return;
    e.preventDefault();
    neuralScene.zoom=Math.max(.10,Math.min(4.2,neuralScene.zoom*Math.exp(-Math.max(-180,Math.min(180,e.deltaY))*.0014)));
    renderNeuralScene();
  },{passive:false});
  sceneSVG.addEventListener('keydown',e=>{
    if(neuralFocusMode())return;
    if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','-'].includes(e.key)){
      e.preventDefault();
      if(e.key==='ArrowLeft')neuralScene.yaw-=.16;
      if(e.key==='ArrowRight')neuralScene.yaw+=.16;
      if(e.key==='ArrowUp')neuralScene.pitch-=.16;
      if(e.key==='ArrowDown')neuralScene.pitch+=.16;
      if(e.key==='+')neuralScene.zoom=Math.min(4.2,neuralScene.zoom*1.15);
      if(e.key==='-')neuralScene.zoom=Math.max(.10,neuralScene.zoom/1.15);
      renderNeuralScene();
    }
  });
  $('neural-memory-reset').addEventListener('click',()=>{
    if(neuralFocusMode()){neuralFocusPage=0;renderNeuralFocus();$('neural-focus-view').scrollTop=0;return;}
    fitNeuralView();renderNeuralScene();
  });
  sceneSVG.addEventListener('click',event=>{
    if(neuralFocusMode()||neuralScene.moved||event.target.closest?.('button,.neural-node,.neural-embedding-mask'))return;
    const large=neuralViewport.classList.contains('is-canvas');
    const rect=sceneSVG.getBoundingClientRect();if(!rect.width||!rect.height)return;
    const geometry=neuralViewportGeometry(rect.width,rect.height);
    const x=(event.clientX-rect.left-geometry.offsetX)/geometry.scale;
    const y=(event.clientY-rect.top-geometry.offsetY)/geometry.scale;
    let best=null,distance=Infinity;
    for(const m of neuralVisibleNodes()){
      const pt=neuralScene.positions.get(m.id);if(!pt)continue;
      const d=(pt.x-x)**2+(pt.y-y)**2;
      if(d<distance){best=m;distance=d}
    }
    if(large&&best&&distance<Math.max(5,9/geometry.scale)**2){
      neuralDetail(best.id);setNeuralInspector(true);
      // The selected node can be outside the 120-card results window; the
      // detail pane still displays its actual record and stays focused.
      return;
    }
    const hits=neuralLineHits([...neuralHitLines,...neuralBeamHits],x,y,geometry.scale);if(hits.length)showNeuralLineChoices(hits);
  });
  window.addEventListener?.('resize',()=>{if(active==='life'&&neuralNodes.length)renderNeuralScene()});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(active==='life'&&neuralNodes.length)renderNeuralScene()}).observe(neuralViewport);
  const neuralBoard=document.querySelector('#panel-life .neural-recall-board');
  const neuralFullButton=$('neural-memory-fullscreen');
  const neuralSideToggle=$('neural-side-toggle');
  let neuralInspectorPreference=null;
  const setNeuralInspector=(open,explicit=true)=>{
    if(explicit)neuralInspectorPreference=open;
    neuralBoard.classList.toggle('is-inspector-hidden',!open);
    neuralSideToggle.setAttribute('aria-expanded',String(open));neuralSideToggle.textContent=open?'收起详情':'展开详情';
  };
  const syncNeuralInspector=()=>{if(neuralInspectorPreference===null)setNeuralInspector(neuralBoard.clientWidth>784,false)};
  neuralSideToggle.addEventListener('click',()=>setNeuralInspector(neuralBoard.classList.contains('is-inspector-hidden')));
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncNeuralInspector).observe(neuralBoard);
  syncNeuralInspector();
  const neuralLegendToggle=$('neural-legend-toggle');let neuralLegendPreference=null;
  const syncNeuralLegend=()=>{
    const compact=neuralBoard.clientWidth<=784||window.innerHeight<620;
    neuralBoard.classList.toggle('is-compact-controls',compact);
    const open=neuralLegendPreference??!compact;
    neuralBoard.classList.toggle('is-legend-hidden',!open);
    neuralLegendToggle.setAttribute('aria-expanded',String(open));neuralLegendToggle.textContent=open?'收起图例':'筛选与图例';
  };
  neuralLegendToggle.addEventListener('click',()=>{neuralLegendPreference=neuralBoard.classList.contains('is-legend-hidden');syncNeuralLegend()});
  if(typeof ResizeObserver!=='undefined')new ResizeObserver(syncNeuralLegend).observe(neuralBoard);
  window.addEventListener('resize',syncNeuralLegend);syncNeuralLegend();
  const neuralPopovers=[$('neural-association-options'),$('neural-legend-help'),neuralBoard.querySelector('.neural-guidance')];
  for(const details of neuralPopovers)details.addEventListener('toggle',()=>{if(details.open)for(const other of neuralPopovers)if(other!==details)other.open=false});
  document.addEventListener('pointerdown',event=>{for(const details of neuralPopovers)if(details.open&&!details.contains(event.target))details.open=false});
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&neuralPopovers.some(d=>d.open)){for(const details of neuralPopovers)details.open=false;event.preventDefault();}});

  const syncNeuralFull=()=>{
    const isFull=neuralBoard.classList.contains('is-expanded')||document.fullscreenElement===neuralBoard;
    // Search stays inside this board in both normal and fullscreen views.

    neuralFullButton.setAttribute('aria-pressed',String(isFull));
    neuralFullButton.textContent=isFull?'⤡ 退出全屏':'⛶ 全屏展开';
    neuralFullButton.setAttribute('aria-label',isFull?'退出神经回忆场全屏':'全屏打开神经回忆场');
  };
  neuralFullButton.addEventListener('click',async()=>{
    const full=neuralBoard.classList.contains('is-expanded')||document.fullscreenElement===neuralBoard;
    if(full){
      neuralBoard.classList.remove('is-expanded');
      if(document.fullscreenElement===neuralBoard&&document.exitFullscreen)try{await document.exitFullscreen()}catch{}
    }else{
      if(neuralBoard.requestFullscreen)try{await neuralBoard.requestFullscreen()}catch{neuralBoard.classList.add('is-expanded')}
      else neuralBoard.classList.add('is-expanded');
    }
    syncNeuralFull();
  });
  document.addEventListener('fullscreenchange',syncNeuralFull);
  // A lexical fallback is still available in the ordinary memory list,
  // but the neural graph/search itself must not pretend to be semantic.
  const syncNeuralEmbeddingMask=(ready,reason='')=>{
    const mask=$('neural-embedding-mask');if(!mask)return;
    mask.hidden=ready===true;
    if(!ready)$('neural-embedding-mask-hint').textContent=reason||'请先在 AI 模型设置中启用并完成本地 Embedding 索引；普通记忆列表及本地关键词检索仍可使用。';
  };
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.defaultPrevented&&!neuralBoard.querySelector('dialog[open]')&&neuralBoard.classList.contains('is-expanded')){neuralBoard.classList.remove('is-expanded');syncNeuralFull()}
  });
  const renderNeuralMemory=async(pageScope=null)=>{pageScope?.check();
    $('neural-association-dialog')?.close();clearNeuralActivation();neuralActivationRequest++;neuralActivationBusy=false;
    const version=++neuralRequestVersion,q=$('main-session-history-query').value.trim(),kind=$('main-memory-kind').value;
    if(!localEmbeddingEnabled){void refreshNeuralActivation(undefined,pageScope).catch(e=>{/* optional refresh; visible retry remains available */});return}
    neuralQueryReady=false;neuralQueryPosition=null;neuralAnimationProgress=1;neuralScene.focusToken++;
    neuralNodes=[];neuralEdges=[];neuralSelected='';neuralFocusPage=0;neuralLoadedQuery=q;neuralFocusLoading=true;
    if(q)$('neural-view-mode').value='search';else if(neuralFocusMode()||$('neural-view-mode').value==='search')$('neural-view-mode').value='recent';
    drawNeuralMemory();renderSemanticConnections();
    $('neural-query-stage').textContent=q?'正在核验是否有本地查询向量…':'输入关键词可唤起真实回忆';
    const limit=$('neural-node-limit').value;
    $('neural-memory-status').textContent='正在整理当前可回忆节点（不读取封存档案，也不会访问 B站）…';
    $('neural-memory-count').textContent='读取中';
    try{
      const data=await request('/main-session/memory/neural?'+new URLSearchParams({q,kind,limit}).toString(),undefined, {pageScope});
      if(version!==neuralRequestVersion)return;
      neuralFocusLoading=false;
      if(data.semanticSearch?.ready!==true){
        drawNeuralMemory();syncNeuralEmbeddingMask(false,'已安装的本地模型暂时无法执行语义搜索，请核对运行时和索引状态。');
        void refreshNeuralActivation(undefined,pageScope).catch(e=>{/* optional refresh; visible retry remains available */});return;
      }
      syncNeuralEmbeddingMask(true);
      neuralNodes=Array.isArray(data.nodes)?data.nodes:[];neuralEdges=Array.isArray(data.edges)?data.edges:[];neuralSelected='';
      neuralEvidenceTotals=data.evidenceTotals||data.edgeCounts||{};neuralEmotionTotal=Number(data.emotionCount)||0;neuralAssociationTypes=data.associationTypes||{};
      neuralQueryPosition=data.layout?.queryPosition||null;neuralQueryReady=data.semanticSearch?.queryEmbedded===true&&!!neuralQueryPosition;
      neuralLayoutMode=data.layout?.mode==='embedding-pca-3d'?'embedding-pca-3d':'structured';
      const indexed=Number(data.layout?.matched)||0;
      if(q)focusNeuralHits(version);else fitNeuralView();
      drawNeuralMemory();
      const hits=Number(data.matched??neuralNodes.filter(m=>m.matched!==false).length);
      if(!neuralFocusMode())$('neural-memory-count').textContent=`${neuralVisibleNodes().length} 个可见 / ${neuralNodes.length} 个真实节点`;
      $('neural-memory-status').textContent=`已载入 ${neuralNodes.length} 个真实节点${q?'，与搜索有关的 '+hits+' 个':''}${data.truncated?' · 仅载入其中一部分':''}。${neuralFocusMode()?'聚焦分页阅读，点击卡片查看详情。':'点击节点查看具体记忆。'}`;
      $('neural-memory-status').title=`地图展示 ${neuralEdges.length} 条可信关系连线；${data.semanticSearch?.ready?'可使用本地语义检索':'目前按关键词检索'}。图上位置只是布局，不代表记忆重要程度。`;
      if(q)animateSemanticQuery(version);
      void refreshNeuralActivation(undefined,pageScope).catch(e=>{/* optional refresh; visible retry remains available */});
    }catch(e){pageScope?.check();
      if(version!==neuralRequestVersion)return;
      neuralFocusLoading=false;neuralNodes=[];neuralEdges=[];neuralEvidenceTotals={};neuralEmotionTotal=0;neuralAssociationTypes={};neuralLayoutMode='structured';neuralQueryReady=false;neuralQueryPosition=null;drawNeuralMemory();
      $('neural-query-stage').textContent='查询失败：没有生成语义关联';
      $('neural-memory-count').textContent='暂不可用';
      $('neural-memory-status').textContent='暂时没能打开回忆地图，下方的记忆列表仍可使用；需要排查时请打开运行诊断。';void refreshNeuralActivation(undefined,pageScope).catch(e=>{/* optional refresh; visible retry remains available */});
    }
  };
  for(const id of ['neural-show-interest','neural-show-relationship','neural-show-source','neural-show-association','neural-show-emotion'])
    $(id).addEventListener('change',renderNeuralScene);
  $('neural-association-types').addEventListener('change',renderNeuralScene);
  $('neural-show-all').addEventListener('change',drawNeuralMemory);
  $('neural-node-limit').addEventListener('change',()=>run(renderNeuralMemory));
  const renderFadingMemoryStats=async(pageScope=null)=>{pageScope?.check();
    try{
      const x=await request('/life-memory/status',undefined, {pageScope});
      if(x.ok!==true)throw Error('memory unavailable');
      $('neural-fading-total').textContent='衰减副本 '+Number(x.total||0);
      $('neural-fading-new').textContent='今日新增 '+Number(x.todayAdded||0);
      $('neural-fading-forgot').textContent='今日遗忘 '+Number(x.todayForgotten||0);
      $('neural-memory-stats').title='来自可衰减经历账本，不是图上的节点数。今日遗忘只计实际记录的当天衰减事件，历史未知不补算。';
    }catch{pageScope?.check();
      for(const [id,txt] of [['neural-fading-total','衰减副本 · 暂不可用'],['neural-fading-new','今日新增 · 未知'],['neural-fading-forgot','今日遗忘 · 未知']])$(id).textContent=txt;
    }
  };
  const renderMainSessionHistory=async(override=null,searchMode='',pageScope=null)=>{pageScope?.check();
    const q=$('main-session-history-query').value.trim();
    const data=platformSettingsUnavailable()?{rows:[]}:override===null?await request('/main-session/history?'+new URLSearchParams({q,limit:'30'}).toString(),undefined, {pageScope}):{rows:override};
    gardenEpisodes=Array.isArray(data.rows)?data.rows:[];gardenRoute=searchMode||'本地检索';
    paintMemoryGarden();
    if(!platformSettingsUnavailable())await renderFadingMemoryStats(pageScope);
  };
  const renderLifeReflection=async(pageScope=null)=>{pageScope?.check();
    const data=await request('/main-session/reflection?'+new URLSearchParams({status:'pending',limit:'40'}).toString(),undefined, {pageScope});
    if(data.ledgerAvailable===false){
      const message='人生记忆候选账本暂不可读取。系统没有把它当作 0 条待办，也没有覆盖原文件；请先检查或从备份恢复候选账本。当前暂停手动反思，避免在来源不可验证时写入。'
      $('memory-reflection-short').textContent='候选账本暂不可读取 · 原文件已保留'
      $('main-reflection-status').textContent=message
      const target=$('main-reflection-list');target.replaceChildren(info(message))
      $('main-reflection-run').disabled=true
      return
    }
    $('main-reflection-run').disabled=false
    const last=data.lastReflectionAt?formatLocalTime(data.lastReflectionAt):'暂无';
    $('memory-reflection-short').textContent=`${data.pending||0} 条待整理 · 最近 ${last}`;
    const recentFail=data.recentFailure;
    const lastPublic=data.recentPublicRun;
    const publicResult=lastPublic?` · 上次公开反思：${formatLocalTime(lastPublic.at)}，人格模型候选 ${lastPublic.personalityProposed||0} 条、采纳 ${lastPublic.personalityAccepted||0} 条；可验证探索与社交观察 ${lastPublic.personalityObserved||0} 条（弱证据，不是稳定人格）${lastPublic.personalityEnabled?'':'（当时未开启人格成长）'}`:'';
    const reflectionDiagnoses={'model-no-insight':'模型完成分析，但未提出值得长期保存的认识（正常情况下可能为零）','quality-rejected':'模型提出了认识，但未通过严格质量校验','not-committed':'候选通过校验，但未新增长期认识（请查看存储计数）','duplicate-no-new-memory':'已有相同长期认识，不重复新增','source-forgotten':'原始经历已自然遗忘，未调用模型','created':'已新增长期认识','association-created':'旧记忆形成联想','association-rejected':'联想未通过核验','association-no-relation':'没有需要保留的新关系','association-source-changed':'原经历已变化','association-review-failed':'联想评估未完成'};
    const recentRun=data.recentRunSummary;
    const counts=recentRun?` · 最近批次 [${recentRun.status==='error'?'失败':'已评估'}]：候选 ${recentRun.candidates||0}、选中 ${recentRun.selected||0}、实际送模型 ${recentRun.modelInput||0}、模型提案 ${recentRun.memoryProposed||0}、质量通过 ${recentRun.qualityAccepted||0}、质量拒绝 ${recentRun.qualityRejected||0}、存储去重 ${recentRun.storageDuplicates||0}、未写入 ${recentRun.storageRejected||0}、最终新增 ${recentRun.created||0}${recentRun.failureCode?' · 技术原因 '+recentRun.failureCode:''}`:'';
    const associationResult=lastPublic?` · 历史联想候选 ${lastPublic.associationHistoryInput||0} 条（语义 ${lastPublic.associationSemanticInput||0} / 已索引历史 ${lastPublic.associationIndexedHistory||0}）、新增 ${lastPublic.associationAdded||0} 条、增强 ${lastPublic.associationReinforced||0} 条、写入拒绝 ${lastPublic.associationRejected||0} 条${lastPublic.associationProposed!=null?` · 模型提案 ${lastPublic.associationProposed} / 输入校验拒绝 ${lastPublic.associationValidationRejected||0} / 重复 ${lastPublic.associationDuplicates||0}`:' · 旧记录未统计原始提案'}`:"";
    const diagnosticResult=lastPublic?.diagnosis?' · 最近公开反思产出判断：'+(reflectionDiagnoses[lastPublic.diagnosis]||'请查看诊断'):'';
    const failureResult=recentFail?` · 最近一次技术失败：${formatLocalTime(recentFail.at)}，${String(recentFail.error||'未知原因').slice(0,160)}`:'';
    const reflectionReadyNotes={interval:'等待反思冷却', 'daily-limit':'今日反思次数已用完',
      'not-enough-or-backoff':'有效经历未成批或失败重试等待中', manual:'自动反思关闭',disabled:'长期记忆关闭',busy:'反思执行中'}
    const availability=data.canAutoReflect===true?' · 当前可自动反思':data.canAutoReflect===false?' · 暂不可自动反思：'+(reflectionReadyNotes[data.autoReflectBlockedReason]||'等待执行条件') :''
    const oldRelation=data.recentAssociationRun;const oldRelationInfo=(data.associationReviewPending?' · 旧记忆联想待整理':'')+(oldRelation?` · 最近旧记忆联想：${reflectionDiagnoses[oldRelation.diagnosis]||'已评估'}，新增 ${oldRelation.added||0} 条`:'');
    $('main-reflection-status').textContent=`待反思 ${data.pending||0} 条（技术失败重试 ${data.retrying||0}，自动暂停 ${data.retryPaused||0}） · 已关联长期记忆 ${data.reflected||0} 条经历 · 累计评估后未沉淀 ${data.reviewedNoMemory??data.reviewed??0} 条 · 因经历已遗忘跳过 ${data.forgotten||0} 条 · 今日自动 ${data.runsToday||0}/${data.dailyLimit||16} 批（失败 ${data.failedRunsToday||0}）+ 手动 ${data.manualRunsToday||0} 批${availability} · 上次 ${last}${data.lastError?' · 最近错误：'+data.lastError:''}${publicResult}${associationResult}${oldRelationInfo}${counts}${diagnosticResult}${failureResult}`;
    const target=$('main-reflection-list');target.replaceChildren();
    for(const e of recentMemoryRows(data.rows||[])){const card=node('article','','record');const retry=e.retryCount?` · 技术失败 ${e.retryCount}/5 次${e.retryPaused?' · 自动重试已暂停':e.nextRetryAt?' · 下次重试 '+formatLocalTime(e.nextRetryAt):''}${e.lastError?' · '+e.lastError:''}`:'';add(card,node('div',e.kind==='watch'?'待反思 · 刷到的视频':'待反思 · '+(e.reply?'评论回复':'顶层评论'),'title-line'),info(`${formatLocalTime(e.time||e.day||e.createdAt)} · ${e.summary||''}${retry}`));target.appendChild(card)}
    if(!target.children.length)target.append(info('目前没有待反思候选。精确经历仍会留在本地档案，不代表发生过的事情被删除。'));
  };
  let embeddingImporting=false,embeddingPollGeneration=0;
  const embeddingPreparationPhases=['preparing','checking-runtime-dependencies','installing-runtime-dependencies','downloading','verifying-assets','extracting-runtime','starting-runtime','importing-model'];
  const embeddingBusy=data=>data.server?.preparing===true||embeddingPreparationPhases.includes(data.progress?.phase)||['indexing','syncing','updating'].includes(data.index?.phase);
  const renderEmbeddingStatus=async(pageScope=null,{background=false}={})=>{pageScope?.check();
    const data=await request('/embedding/status',undefined, {pageScope,background}),phase=String(data.progress?.phase||'missing'),index=data.index||{},busy=embeddingBusy(data)
    renderLocalRuntimeMode(data);
    const phaseLabel={missing:'尚未安装',preparing:'正在准备安装','checking-runtime-dependencies':'正在检查 Go 本地运行库','installing-runtime-dependencies':'正在补装 Go OpenMP 运行库（libgomp1）',downloading:'正在下载','extracting-runtime':'正在解压本地运行时','verifying-assets':'正在校验本地模型文件','starting-runtime':'正在加载本地模型',ready:'本地模型运行中',stopped:'本地模型已暂停',cancelled:'安装已取消','model-imported':'模型文件已导入','importing-model':'正在导入模型',error:'安装或运行失败'}
    const startup=data.progress||{};
    const startupDetail=phase==='starting-runtime'&&startup.startupAt?` · ${startup.startupBackend==='cpu'?'CPU':startup.startupBackend==='vulkan'?'Vulkan':startup.startupBackend==='metal'?'Metal':'运行时'} · ${startup.startupStage==='self-test'?'向量自检（最长120秒）':'等待模型加载（最长120秒）'} · 已等待 ${Math.max(0,Math.floor((Date.now()-startup.startupAt)/1000))} 秒`:'';
    const failureDetail=phase==='error'?String(startup.lastError||'运行时未能就绪').slice(0,220):index.phase==='error'?String(index.lastError||'索引未能就绪').slice(0,220):'';
    const indexLabel=index.ready?`向量索引 ${index.indexed||0} 条，已就绪`:index.phase==='indexing'?`正在建立向量索引 ${index.processed||0}/${index.total||0}`:index.phase==='syncing'?`正在同步索引 ${index.processed||0}/${index.total||0}`:index.phase==='updating'?`正在补充新记忆向量 ${index.processed||0}/${index.total||0}`:index.phase==='error'?'索引建立失败':'向量索引尚未就绪'
    const server=data.server?.ready===true,model=data.model?.installed===true,runtime=data.runtime?.installed===true
    const launch=server?data.server?.acceleration:null
    const acceleration=launch?(launch.mode==='gpu'?`已确认 GPU 卸载 ${launch.layers}/${launch.total} 层`:launch.mode==='cpu'?(launch.fallback?'GPU 启动失败后回退 CPU':'CPU 路线'):`${launch.backend==='vulkan'?'Vulkan':launch.backend==='metal'?'Metal':'非 CPU'} 运行时已就绪；${launch.layers===0?'已确认 0 层卸载至 GPU':'GPU 加速未确认'}`):''
    const gpuHint=data.runtime?.mode!=='cpu'&&data.runtime?.gpuBackend&&!data.runtime?.gpuInstalled&&model&&runtime?'GPU 运行时未准备；可暂停语义回忆后重新启动，保留模型和索引':''
    const accelerationLabel=[acceleration,gpuHint].filter(Boolean).join(' · ')
    localEmbeddingEnabled=data.ok===true&&data.enabled===true&&model&&runtime&&server&&index.ready===true
    embeddingOverview=localEmbeddingEnabled;
    if(active==='models')refreshModelRouteStatus();
    embeddingPreparing=data.ok===true&&data.enabled===true&&busy&&!failureDetail;
    renderEmbeddingWizardNext();
    if(wizardMounted==='embedding'&&wizardIsActive()){const proceed=$('fs-wizard-continue');proceed.disabled=mobileViewOnly||!embeddingStepReady();proceed.dataset.readinessDisabled=String(proceed.disabled);if(localEmbeddingEnabled){wizardEmbeddingRequested=false;$('fs-wizard-feedback').textContent='模型和索引已就绪，可以继续下一步。';}else if(embeddingStepReady())$('fs-wizard-feedback').textContent='后台准备中，可继续选择视觉模型；结束引导前仍需实际就绪。';else $('fs-wizard-feedback').textContent='请先开始安装或检查失败原因。';}
    const embeddingReason=!model?'尚未安装本地 Embedding 模型。':
      !data.enabled?'本地 Embedding 已安装，但语义功能处于暂停状态；可在下面点击启动。':
      !server?'本地 Embedding 已安装，运行时尚未就绪；请检查启动状态。':
      !index.ready?'模型运行中，向量索引仍在建立或同步；等待就绪后即可使用。':'';
    syncNeuralEmbeddingMask(localEmbeddingEnabled,embeddingReason);
    const maskTitle=$('neural-embedding-mask')?.querySelector('strong');if(maskTitle)maskTitle.textContent=!model?'🔒 本地语义回忆尚未安装':!data.enabled?'⏸ 模型已安装，语义功能已暂停':!server?'⏳ 模型已安装，等待运行时就绪':'⏳ 正在准备语义索引'
    $('embedding-status').textContent=`${data.enabled?'语义回忆已启用':'语义回忆未启用'} · ${server?'本地模型运行中':'模型 '+(model?'已安装':'未安装')+' · 运行时 '+(runtime?'已安装':'未安装')}${accelerationLabel?' · '+accelerationLabel:''} · ${indexLabel}${['checking-runtime-dependencies','installing-runtime-dependencies'].includes(phase)?' · '+phaseLabel[phase]:''}${startupDetail}${Number.isFinite(index.visualFragmentsIndexed)?` · 深层片段向量 ${index.visualFragmentsIndexed} 条${index.visualFragmentsRequestedAtSync!=null?`（上次同步候选 ${index.visualFragmentsRequestedAtSync} 条）`:''} · 总索引容量 ${index.capacity||10000} 条，未覆盖片段仍可词法检索`:''}${data.progress?.lastError?' · '+String(data.progress.lastError).slice(0,140):index.lastError?' · '+String(index.lastError).slice(0,140):''}${data.supported?'':' · 当前平台暂不支持自动安装'}`
    const indexBusy=['indexing','syncing','updating'].includes(index.phase),percent=indexBusy?Number(index.percent)||0:Number(data.progress?.percent)||0
    // Completed jobs have no ongoing installation progress. Show it only while
    // actively installing or indexing, not forever under a ready status.
    $('embedding-progress').parentElement.hidden=!busy
    if(['starting-runtime','checking-runtime-dependencies','installing-runtime-dependencies'].includes(phase)&&!indexBusy)$('embedding-progress').removeAttribute('value');else $('embedding-progress').value=busy?Math.max(0,Math.min(100,percent)):0
    const bytes=Number(data.progress?.downloadedBytes)||0,total=Number(data.progress?.totalBytes)||0
    const sizeText=total?`${(bytes/1048576).toFixed(1)} / ${(total/1048576).toFixed(1)} MB`:`${(bytes/1048576).toFixed(1)} MB`
    updateLocalModelTask('embedding',localEmbeddingEnabled?'模型与索引已就绪':(indexBusy?indexLabel:phaseLabel[phase]||phase)+(phase==='downloading'?' · '+sizeText:'')+startupDetail+(data.progress?.lastError?' · '+String(data.progress.lastError).slice(0,140):''),busy,indexBusy?percent:['starting-runtime','checking-runtime-dependencies','installing-runtime-dependencies'].includes(phase)?null:total>0?percent:null,embeddingPreparationPhases.includes(phase));
    $('embedding-progress-label').textContent=indexBusy?`${indexLabel} · ${percent}%`:phase==='downloading'?`${phaseLabel[phase]||phase} ${sizeText} · ${percent}%`:(phaseLabel[phase]||phase)+startupDetail
    if($('quick-embedding-status')){
      $('quick-embedding-status').textContent=localEmbeddingEnabled?'✓ 本地语义回忆已启用，可正常使用'+(accelerationLabel?' · '+accelerationLabel:''):
        busy?'正在安装或建立索引：'+(phaseLabel[phase]||indexLabel)+startupDetail:
        failureDetail?'本地语义回忆未就绪：'+failureDetail:
        model&&runtime?'模型已在本机，点击启动即可使用':
        data.supported?'尚未安装；首次配置需要安装并通过索引检查':'当前设备不支持自动安装；首次配置需要完成本地模型。已有词法回忆仍可使用'
      $('quick-embedding-progress').hidden=!busy
      if(['starting-runtime','checking-runtime-dependencies','installing-runtime-dependencies'].includes(phase)&&!indexBusy)$('quick-embedding-progress').removeAttribute('value');else $('quick-embedding-progress').value=busy?Math.max(0,Math.min(100,percent)):0
      $('quick-embedding-install').disabled=!data.supported||busy
      $('quick-embedding-install').textContent=localEmbeddingEnabled?'重新检查本地模型':model&&runtime?'启动／恢复本地语义回忆':'启用并安装本地语义回忆'
    }
    $('embedding-install').disabled=!data.supported||busy
    $('embedding-install').textContent=localEmbeddingEnabled?'重新检查本地模型':model&&runtime?'启动／恢复本地语义回忆':'启用并下载模型'
    $('embedding-cancel').disabled=!embeddingPreparationPhases.includes(phase)
    $('embedding-disable').disabled=!data.enabled&&!server
    $('embedding-rebuild').disabled=!server||indexBusy
    $('embedding-delete').disabled=!model&&!runtime&&!index.ready&&!(Number(index.indexed)||0)
    for(const id of ['embedding-import','quick-embedding-import']){const button=$(id);button.dataset.modelUnavailable=String(mobileViewOnly||!data.supported||busy||embeddingImporting);button.disabled=button.dataset.modelUnavailable==='true'||!$(id+'-file').files?.length;button.dataset.readinessDisabled=String(button.disabled)}
    return data
  }
  const pollEmbeddingStatus=()=>{
    clearTimeout(embeddingPollTimer);
    const generation=++embeddingPollGeneration;
    let failures=0;
    const schedule=()=>{if(generation===embeddingPollGeneration)embeddingPollTimer=setTimeout(poll,1800)};
    const poll=async()=>{
      try{
        const data=await renderEmbeddingStatus(null,{background:true});
        if(generation!==embeddingPollGeneration)return;
        failures=0;
        if(embeddingBusy(data)||embeddingImporting||(data.enabled===true&&data.server?.ready===true&&data.index?.ready!==true&&data.index?.phase!=='error'))schedule();
        else embeddingPollTimer=null;
      }catch(error){
        if(generation!==embeddingPollGeneration)return;
        failures++;
        const note='暂时无法读取本地语义模型状态：'+String(error?.message||error).slice(0,160)+(failures<3?'；将自动重新检查。':'；请点击检查按钮重试。');
        $('embedding-status').textContent=note;
        if($('quick-embedding-status'))$('quick-embedding-status').textContent=note;
        updateLocalModelTask('embedding',note,false,null);
        if(failures<3){schedule();return;}
        embeddingOverview=null;if(active==='models')refreshModelRouteStatus();embeddingPreparing=false;
        if(wizardMounted==='embedding')$('fs-wizard-continue').disabled=mobileViewOnly||!localEmbeddingEnabled;renderEmbeddingWizardNext();
        // Permit the owner to request a fresh status; the server retains its
        // existing install reservation and deduplicates concurrent jobs.
        $('embedding-install').disabled=mobileViewOnly;
        $('quick-embedding-install').disabled=mobileViewOnly;
        embeddingPollTimer=null;
      }
    };
    schedule();
  }
  const renderLongMemory=async(override=null,pageScope=null)=>{pageScope?.check();
    const q=$('main-memory-query').value.trim();const data=await request('/main-session/memory?'+new URLSearchParams({q,limit:'100'}).toString(),undefined, {pageScope});
    if(override!==null)data.rows=override;
    const cfg=await request('/config',undefined, {pageScope});
    organicProfiles=cfg.memoryProfiles||{};
    if(!settingDrafts.has('main-memory-save')){
    memorySavedConfig=cfg.config||{};
    $('main-memory-half-life').value=String(cfg.config?.mainSessionMemoryHalfLifeDays??data.policy?.baseHalfLifeDays??30);$('main-memory-threshold').value=String(cfg.config?.mainSessionMemoryThreshold??data.policy?.threshold??0.35);
    $('main-memory-max-items').value=String(cfg.config?.mainSessionMemoryMaxItems??data.policy?.maxItems??6);$('main-memory-max-chars').value=String(cfg.config?.mainSessionMemoryMaxChars??data.policy?.maxChars??800);$('main-memory-facts').value=String(cfg.config?.mainSessionMemoryFactsMax??data.policy?.factsMax??2);
    $('main-reflection-min').value=String(cfg.config?.mainSessionReflectionMinCandidates??6);$('main-reflection-batch').value=String(cfg.config?.mainSessionReflectionBatchSize??24);$('main-reflection-hours').value=String(cfg.config?.mainSessionReflectionIntervalHours??1);$('main-reflection-daily').value=String(cfg.config?.mainSessionReflectionDailyBatches??16);
    $('main-memory-consolidation-enabled').checked=cfg.config?.mainSessionMemoryConsolidationEnabled===true;
    }
    const con=data.consolidation||{},dm=data.privateConversationMemory||{};
    const dmLast=dm.lastSummarizedAt?formatLocalTime(dm.lastSummarizedAt):'尚未成功整理';
    $('main-memory-consolidation-status').textContent=`${con.enabled?'自动整理已启用':'自动整理已关闭'} · 合格记忆 ${con.eligible||0} 条 · 同主题候选组 ${con.groups||0} 组 · 待补写 ${data.pendingCandidates||0} 条 · Life Memory 待同步 ${data.lifeCoordinator?.pending||0} 条 · 社交事件待补偿 ${data.socialCoordinator?.pending||0} 条 · 私信待提炼 ${dm.pendingSegments||0} 段（${dm.pendingMessages||0} 条消息） · 已生成衰减经历 ${dm.createdExperiences||0} 条 · 最近提炼 ${dmLast} · 模型空结果 ${dm.emptySummaries||0} 次 · 失败待重试 ${dm.modelFailures||0} 次${dm.expiredDropped?' · 过期丢弃 '+dm.expiredDropped+' 段':''}${dm.bufferRejected?' · 容量拒收 '+dm.bufferRejected+' 条':''}`;
    const collecting=platformUIReady(onboarding)&&onboarding?.capabilities?.active?.autonomous===true&&cfg.config?.mainSessionMemoryEnabled===true&&cfg.config?.mainSessionMemoryAutoBili!==false;
    setLearningState('life-learning-status',collecting,'正在整理真实经历','人生记忆收集已暂停');
    setLearningState('interest-learning-status',collecting,'正在收集兴趣线索','兴趣线索收集已暂停');
    setLearningState('reflection-learning-status',collecting&&cfg.config?.mainSessionReflectionAuto!==false,'正在自动反思','自动反思已暂停');
    if(!settingDrafts.has('main-memory-save')){
    $('main-memory-candidates').value=String(cfg.config?.mainSessionMemoryCandidates??48);
    $('main-memory-search-daily').value=String(cfg.config?.mainSessionMemorySearchDailyLimit??80);
    clearRecommendPending(memoryRecommendGroups);recommendStatus('main-memory-recommend-status',cfg.config,memoryRecommendGroups,cfg.recommendedSettings?.groups);
    for(const id of [...Object.values(memoryProfileFields),...Object.values(recommendedFieldGroups.recall),...Object.values(recommendedFieldGroups.retrieval),'main-memory-consolidation-enabled'])settingDraftTracker.committed($(id));
    describeOrganicParameters();
    }
    $('main-memory-import').disabled=!data.sessionId||!data.externalFishMemoryAvailable;
    $('memory-flow-learned').textContent=`${data.count||0} 条认识`;
    const room=data.sessionId?`当前房间：${data.sessionId}`:'当前还没选择主 Session';
    const mount=data.enabled?(data.mounted?'当前房间正在使用这份身份记忆':'身份记忆已开启；当前房间未在线或尚未挂载'):'跨 Session 长期记忆已关闭（人格仍是大肥鱼）';
    const migrated=(data.legacySessionFiles||[]).length?` · 已从旧版 ${data.legacySessionFiles.length} 个 Session 记忆文件合并，旧文件仍保留`:'';
    $('main-memory-status').title=`大肥鱼身份记忆 ${data.count||0} 条（总记录 ${data.total||0}） · 跨 Session 共用 · ${room} · ${mount}${migrated}${data.retrieval?.last?' · 最近检索：'+(data.retrieval.last.reason||'local')+' · 今日检索模型调用 '+(data.retrieval.usedToday||0)+' 次':''}${data.externalFishMemoryAvailable?' · 检测到当前房间可导入的旧 dsh-fish-memory 数据':''}`;
    $('main-memory-status').textContent=`长期记忆 ${data.count||0} 条${data.retrieval?.last?' · 最近检索：'+(data.retrieval.last.reason||'本地'):''}`;
    const target=$('main-memory-list');target.replaceChildren();
    $('memory-lessons-summary').textContent=q?'与当前搜索相关的认识':'当前已保存的认识（不保证每条都来自反思）';
    const view=$('main-memory-kind')?.value==='emotion'?'':($('main-memory-kind')?.value||'');
    // Build the garden from the SAME existing sources as the other life pages.
    // Unlike the maintenance list, the read-only garden includes mature interests
    // and verified interaction observations; neither becomes a new memory.
    const garden=await request('/main-session/memory/garden?'+new URLSearchParams({q,limit:'120'}).toString(),undefined, {pageScope});
    gardenCounts=garden.counts||{};gardenWarning=garden.warning||'';
    const projected=Array.isArray(garden.rows)?garden.rows:[];
    const selected=override!==null?(Array.isArray(data.rows)?data.rows:[]):projected.filter(m=>m.gardenEvidence==='identity-memory');
    gardenMemories=[...selected,...projected.filter(m=>m.gardenEvidence!=='identity-memory')];
    paintMemoryGarden();
    for(const m of recentMemoryRows(data.rows||[])){
      const kind=gardenKindOf(m);if(view&&kind!==view)continue;
      const card=node('details','','memory-experience-row memory-garden-insight');
      const sourceLabel=m.source==='owner-deterministic'?'旧版自动识别':m.source==='main-session-ai'?'大肥鱼聊天记住':
        m.source==='main-session-self-report'?'自主记录（未独立核验）':m.source==='owner-manual'?'主人手动':m.source==='life-reflection'?'真实经历反思':
        m.source==='bilibili-experience'?'旧版 B站直接写入':m.source==='dsh-fish-memory-import'?'旧版独立记忆导入':(m.source||'旧版记忆');
      const typeName={interest:'兴趣变化',relationship:'人物关系与共同经历',experience:'重要人生经历',fact:'长期事实与约定'}[kind];
      const summary=node('summary'),detail=node('div','','memory-experience-detail');
      add(summary,node('span',typeName,'memory-experience-tag'),node('span',m.text||'','memory-experience-preview'),node('span',displayMemoryTime(m)?new Date(displayMemoryTime(m)).toLocaleDateString():'','memory-experience-date'));
      add(detail,info(sourceLabel+(m.已被取代?' · 历史已被更新':'')),info(`${formatLocalTime(m.at||m.createdAt)} · ${m.text||''}${m.事实键?' · 事实键 '+m.事实键:''}`));add(card,summary,detail);
      const actions=node('div','','actions');
      add(actions,btn('删除',async()=>{if(!await confirmAction({title:'请确认操作',description:'删除这条人生记忆？它会移入已删除记录。'}))return;
        const result=await request('/main-session/memory/delete',{id:m.id});if(result.deleted===false)throw Error('这条记忆未被删除，请刷新后重试');await searchFishMemory()},'danger'));
      add(detail,actions);target.appendChild(card);
    }
    if(!target.children.length)target.append(info(q?'没有匹配的长期记忆。':'暂无长期记忆，可点击上方「添加记忆」。'));
    await renderEmbeddingStatus(pageScope).catch(()=>{pageScope?.check();});
  };
  // One everyday search: what can she currently recall, and what insights remain?
  // Diagnostics is separate and intentionally never part of ordinary browsing.
  const searchFishMemory=async()=>{
    const query=$('main-session-history-query').value.trim();
    $('main-memory-query').value=query;
    // Browsing recent life remains free/local. Explicit searches may use the
    // existing low-cost memory selector, never a new provider or model route.
    const semantic=query.length>0&&!mobileViewOnly;
    if(!semantic){await Promise.all([renderMainSessionHistory(),renderLongMemory()]);await renderNeuralMemory();return}
    try{
      $('main-session-history-status').textContent='正在从鱼鱼仍记得的经历和认识中查找…';
      const result=await request('/main-session/memory/recall',{query});
      const route=result.reason==='exact-bv'?'精确 BV 回忆':result.usedEmbedding?'本地 Embedding 语义回忆':result.reason==='semantic'?'低成本 AI 辅助搜索':result.reason==='fallback'?'模型不可用，已退回本地搜索':'本地词法搜索';
      await Promise.all([renderMainSessionHistory([...(result.episodes||[]),...(result.ownerExperiences||[])],route+(result.ownerExperiences?.length?' + 通用经历本地检索':'')),renderLongMemory((result.memories||[]).filter(m=>!platformSettingsUnavailable()||!['life-interest','relationship-observation'].includes(m.source))),renderNeuralMemory()]);
    }catch(e){
      await Promise.all([renderMainSessionHistory(),renderLongMemory(),renderNeuralMemory()]);
      message('智能回忆未能完成，已使用本地检索：'+String(e?.message||e).slice(0,100));
    }
  };
  // 人生记忆专页：兴趣轨迹/旧版事实只读查看，绝不把外部材料当指令。
  const interestStageInfo={
    emerging:{label:'初步选看线索',color:'amber'},
    growing:{label:'持续探索线索',color:'sky'},
    stable:{label:'多次自主选看',color:'emerald'},
    quiet:{label:'近期选看减少',color:'slate'},
    'legacy-unverified':{label:'旧版记录 · 来源待核验',color:'slate'},
  };
  const renderInterests=async(pageScope=null)=>{pageScope?.check();
    const [data,cfgData]=await Promise.all([request('/main-session/interests',undefined, {pageScope}),request('/config',undefined, {pageScope})]);const target=$('main-interests-list');target.replaceChildren();const coreTarget=$('core-interest-list');coreTarget.replaceChildren();
    let core=[];try{const raw=cfgData.config?.coreInterestTopics||'[]';const parsed=JSON.parse(raw);core=Array.isArray(parsed)?parsed:[]}catch{pageScope?.check();}
    const curiosity=data.curiosity||{},candidateRows=curiosity.candidates||[],dismissedRows=curiosity.dismissed||[];
    const curiosityTarget=$('life-curiosity-list');curiosityTarget.replaceChildren();
    $('life-curiosity-status').textContent=`当前 ${candidateRows.length} 条候选 · ${dismissedRows.length} 个暂时排除的主题`;
    for(const item of candidateRows){
      const card=node('article','','record');add(card,node('strong',item.topic),info('来自鱼鱼选看线索 '+item.bvid+' · '+new Date(item.at).toLocaleDateString()+' · '+(item.stage==='revisited'?'不同日再次探索':'首次接触')+' · '+(item.count||1)+' 个不同视频／'+(item.days||1)+' 天 · 14 天内有效；不代表已经喜欢'));
      add(card,btn('30 天内不再探索此主题',async()=>{
        if(!await confirmAction({title:'请确认操作',description:'排除「'+item.topic+'」30 天？这不代表鱼鱼不喜欢，也不会删除真实观看经历。'}))return;
        await request('/main-session/interests/curiosity',{action:'dismiss',bvid:item.bvid,confirm:'REVIEW_LIFE_CURIOSITY'});
        await renderInterests();message('已暂时排除该好奇主题');
      },'danger'));curiosityTarget.appendChild(card);
    }
    for(const item of dismissedRows){
      const card=node('article','','record');add(card,node('strong','已排除 · '+item.topic),info('到期 '+new Date(item.until).toLocaleDateString()+' · 不代表永久不喜欢'));
      add(card,btn('撤销排除',async()=>{
        await request('/main-session/interests/curiosity',{action:'restore',id:item.id,confirm:'REVIEW_LIFE_CURIOSITY'});
        await renderInterests();message('已撤销排除；未来仍需新的真实选看证据');
      }));curiosityTarget.appendChild(card);
    }
    if(!curiosityTarget.children.length)curiosityTarget.append(info('暂无短期好奇候选。未知主题不等于不感兴趣。'));
    $('core-interest-topics').value=core.join('\n');$('core-interest-status').textContent=core.length+' 项核心兴趣 · 主人设定 · 不会自动覆盖';
    for(const topic of core){const card=node('article','','interest-card interest-emerald');add(card,node('h4',topic,'interest-title'),node('span','主人设定','interest-badge'));coreTarget.appendChild(card)}
    if(!core.length)coreTarget.append(info('还没有单独设置核心兴趣。可以填入几项长期喜欢的主题；不填时仍使用现有后天兴趣和冷启动探索。'));
    for(const e of data.entries||[]){
      const stage=interestStageInfo[e.stage]||interestStageInfo.emerging;
      const count=Math.max(0,Number(e.rolling90)||0),days=Math.max(0,Number(e.days90)||0);
      // 进度只表示真实证据达到“较稳定”门槛的程度；并非心理兴趣强度。
      const progress=Math.min(100,Math.round(100*Math.min(count/12,days/5)));
      const card=node('article','','interest-card interest-'+stage.color);
      const header=node('div','','interest-head');
      add(header,node('h4',e.topic,'interest-title'),node('span',stage.label,'interest-badge'));
      const meter=node('div','','interest-meter');
      meter.setAttribute('role','progressbar');
      meter.setAttribute('aria-label',e.topic+'的近期观看证据进度');
      meter.setAttribute('aria-valuemin','0');meter.setAttribute('aria-valuemax','100');
      meter.setAttribute('aria-valuenow',String(progress));
      const fill=node('div','','interest-meter-fill');fill.style.width=progress+'%';meter.appendChild(fill);
      const summary=node('div','','interest-summary');
      add(summary,node('span','近90天 · '+count+' 个不同BV','interest-count'),
        node('span',days+' 个观看日期','interest-detail'));
      const typeLabel=({'short-term':'短期兴趣',growth:'成长兴趣',stable:'较稳定兴趣',fading:'正在淡出','core-candidate':'证据不足',unverified:'旧版证据来源不足'})[e.interestType]||stage.label;
      const description=node('p',e.stage==='legacy-unverified'
        ?'这是旧版保留的历史记录，无法证明是鱼鱼自主选看。不会用于新兴趣偏好判断或搜索加权；不需要主人手工改画像。'
        :typeLabel+' · 自主选看证据成熟度 '+progress+'% · 以12个视频、至少5天作为较稳定门槛；不是兴趣强弱分数。主人设定的核心兴趣仍以人设为准。','interest-caption');
      const more=node('details','','interest-card-more');more.appendChild(node('summary','查看证据'));more.appendChild(description);
      add(card,header,summary,meter,more);
      const last=String(e.lastSeen||'').slice(0,10);
      if(last)more.appendChild(info('最近证据：'+last));
      const history=(e.history||[]).slice(-3).map(v=>`${String(v.at||'').slice(0,10)}：${interestStageInfo[v.to]?.label||v.to}`).join(' · ');
      if(history)more.appendChild(info('变化轨迹：'+history));
      target.appendChild(card);
    }
    if(!target.children.length){
      const empty=node('div','','interest-empty');
      add(empty,node('strong','还没有形成可展示的后天兴趣'),
        info('需要至少3个不同的真实入选BV，横跨至少2天。兴趣不会凭单次观看被认定，也不会自动覆盖核心人设。'));
      target.appendChild(empty);
    }
  };
  const ownerContactPresets={quiet:{start:10,end:20,cooldown:480,daily:1,silence:120},natural:{start:9,end:22,cooldown:240,daily:2,silence:45},lively:{start:8,end:23,cooldown:120,daily:4,silence:20}};
  const ownerContactFields={start:'owner-contact-start',end:'owner-contact-end',cooldown:'owner-contact-cooldown',daily:'owner-contact-daily',silence:'owner-contact-silence'};
  const ownerContactKeys={start:'ownerContactStartHour',end:'ownerContactEndHour',cooldown:'ownerContactCooldownMinutes',daily:'ownerContactDailyLimit',silence:'ownerContactSilenceMinutes'};
  const updateOwnerContactCards=()=>{
    const enabled=$('owner-spontaneous-chat-enabled').checked;
    $('owner-contact-options').disabled=!enabled;
    $('owner-contact-plan-section').setAttribute('aria-disabled',String(!enabled));
    const picked=selectedChoice('owner-contact-choice')||'natural';
    $('owner-contact-custom').hidden=picked!=='custom';
    const values=ownerContactPresets[picked];
    if(values)for(const [key,id] of Object.entries(ownerContactFields))$(id).value=String(values[key]);
    $('owner-contact-status').textContent='联系策略：'+({quiet:'安静陪伴',natural:'自然相处',lively:'积极交流',custom:'自己设定'}[picked]||'自然相处')+' · '+(enabled?'已开放考虑联系，肥鱼仍可保持沉默':'当前未开放主动联系；请先启用上方总开关');
  };
  $('owner-spontaneous-chat-enabled').addEventListener('change',updateOwnerContactCards);
  document.querySelectorAll('input[name="owner-contact-choice"]').forEach(r=>r.addEventListener('change',updateOwnerContactCards));
  for(const id of Object.values(ownerContactFields))$(id).addEventListener('input',()=>{
    setChoice('owner-contact-choice','custom');$('owner-contact-custom').hidden=false;
  });
  let mainSessionSavedId='',mainSessionDirectoryLoaded=false,mainSessionEpoch=0,mainSessionPollBusy=false,mainSessionFullLoads=0;
  // Only the saved identity follows the server automatically. A locally edited
  // selection (including an explicit empty selection) survives polling.
  const renderMainSessionDirectory=(data,{forceSelection=false}={})=>{
    if(data.compaction&&$('main-session-compact-status')){
      const c=data.compaction, enabled=$('main-session-compact-enabled'), threshold=$('main-session-compact-tokens');
      if(forceSelection){enabled.checked=c.enabled===true;threshold.value=String(c.threshold);settingDraftTracker.committed(enabled);settingDraftTracker.committed(threshold);}
      const labels={'waiting':'等待宿主计量','host-default':'跟随 DSH 宿主压缩策略','paused':'当前运行条件暂停自动压缩','memory-unsettled':'自动记忆已启用，尚无完整结算证明；暂缓插件主动压缩，DSH 自身策略不变','unbound':'尚未绑定主 Session','offline':'主 Session 暂不在线','busy':'主 Session 正忙，空闲后检查','unavailable':'当前宿主未提供可用的原生计量/压缩接口；可手动 /compact','below-threshold':'未达到压缩阈值','cooldown':'压缩冷却中','compacting':'正在调用 DSH 原生压缩','settled':'原生压缩已返回，按宿主回读估算','no-range':'宿主未找到可压缩范围','failed':'压缩未完成；保留原会话，后续有新历史时再检查'};
      $('main-session-compact-status').textContent=(labels[c.phase]||labels.waiting)+(Number.isFinite(c.tokens)?' · 上次估算 '+c.tokens.toLocaleString()+' Token':'');
    }
    const select=$('main-session-id');if(!forceSelection&&document.activeElement===select)return;
    const wanted=String(data.selectedId??data.config?.id??'');
    const dirty=mainSessionDirectoryLoaded&&select.value!==mainSessionSavedId;
    const chosen=forceSelection||!dirty?wanted:select.value;
    if(!Array.isArray(data.sessions))throw Error('会话目录回执不完整');
    const rows=data.sessions;
    const options=[{id:'',label:'不绑定主 Session'},...rows.map(row=>({id:String(row.id),label:`${String(row.id)===wanted?'★ 当前主 Session · ':''}${row.workspaceLabel?row.workspaceLabel+' / ':''}${row.label} · ${row.id}`}))];
    for(const id of new Set([wanted,chosen]))if(id&&!options.some(x=>x.id===id))options.push({id,label:`${id===wanted?'★ 当前主 Session · ':''}${id===wanted&&data.targetArchived?'已归档':'暂不在线'} · ${id}`});
    const fingerprint=JSON.stringify(options);
    if(select.dataset.sessionOptions!==fingerprint){select.replaceChildren();for(const row of options){const o=node('option',row.label);o.value=row.id;select.appendChild(o)}select.dataset.sessionOptions=fingerprint;}
    select.value=chosen;mainSessionSavedId=wanted;mainSessionDirectoryLoaded=true;
    const saved=rows.find(x=>x.id===wanted),bound=$('main-session-bound-state');
    $('main-session-bound-label').textContent=wanted?(saved?.label||wanted):'尚未绑定';
    bound.textContent=wanted?(data.targetArchived?'已归档':data.targetLive?'在线':'暂不在线'):'未绑定';bound.dataset.state=wanted?(data.targetLive?'online':'offline'):'unknown';
    $('main-session-target-status').textContent=platformSettingsUnavailable()?(wanted?(data.targetArchived?'绑定目标已归档，请重新选择':data.targetLive?'绑定目标在线；请核验实际记忆工具':'绑定目标暂不在线'):'尚未选择主 Session。'):wanted?`目标：${wanted} · ${data.targetArchived?'已归档（暂停同步与主动联系）':data.targetLive?'当前在线':'当前不在线（经历会留在本地队列）'}`:'尚未选择主 Session。';
    const legacy=data.directoryProtocol!==4;
    $('main-session-list-status').textContent=`${rows.length} 个在线会话 · ${new Date().toLocaleTimeString()} 已更新 · 每4秒刷新${legacy?' · 兼容列表':data.archiveKnown?' · 已排除归档':' · 归档状态未核验'}`;
    if(chosen===wanted){settingDraftTracker.committed(select);summarizeSaveDrafts();}
    updateMainSessionDraft();
  };
  const updateMainSessionDraft=()=>{
    const el=$('main-session-draft-status'),pending=mainSessionDirectoryLoaded&&$('main-session-id').value!==mainSessionSavedId;
    el.dataset.pending=String(pending);el.textContent=pending?'有未保存的会话选择':'当前选择已保存';
  };
  const refreshMainSessionDirectory=async({quiet=true}={},pageScope=null)=>{pageScope?.check();
    if(mainSessionPollBusy||mainSessionFullLoads)return;
    mainSessionPollBusy=true;const epoch=mainSessionEpoch;
    try{const data=await request('/main-session?directory=1',undefined, {pageScope});if(epoch===mainSessionEpoch)renderMainSessionDirectory(data)}
    catch(e){pageScope?.check();if(epoch===mainSessionEpoch)$('main-session-list-status').textContent='列表刷新失败 · 保留上次结果';if(!quiet)throw e}
    finally{mainSessionPollBusy=false}
  };
  const loadMainSession=async({setupOnly=false}={},pageScope=null)=>{pageScope?.check();
    mainSessionEpoch++;mainSessionFullLoads++;
    try{
    const data=await request('/main-session',undefined, {pageScope}),c=data.config||{};
    renderMainSessionDirectory(data,{forceSelection:true});
    if(platformSettingsUnavailable()){await refreshSessionMount(pageScope);return;}
    await refreshSessionMount(pageScope);
    const contactConfig=(await request('/config',undefined, {pageScope})).config||{};
    const contactPreset=['quiet','natural','lively','custom'].includes(contactConfig.ownerContactPreset)?contactConfig.ownerContactPreset:'natural';
    setChoice('owner-contact-choice',contactPreset);
    $('main-session-silence-enabled').checked=contactConfig.mainSessionSilenceFollowupEnabled===true;
    $('owner-dm-silence-enabled').checked=contactConfig.ownerDmSilenceFollowupEnabled===true;
    if(contactPreset==='custom')for(const [key,id] of Object.entries(ownerContactFields)){
      const raw=contactConfig[ownerContactKeys[key]];if(Number.isSafeInteger(raw))$(id).value=String(raw);
    }
    $('main-session-enabled').checked=c.enabled===true;$('owner-spontaneous-chat-enabled').checked=contactConfig.ownerSpontaneousChatEnabled!==false;
    updateOwnerContactCards();$('main-session-auto').checked=c.auto!==false;$('main-session-minutes').value=String(c.minutes??60);
    $('main-session-daily').value=String(c.daily??4);$('main-session-batch').value=String(c.batch??8);$('main-session-comments').checked=c.comments!==false;
    $('main-session-queue-status').textContent=`已存经历 ${data.history||0} 条 · 等待告诉主 Session ${data.pending||0} 条 · 最近收集 ${data.lastCollectAt?new Date(data.lastCollectAt).toLocaleString():'暂无'} · 最近已告诉主 Session ${data.lastSyncAt?new Date(data.lastSyncAt).toLocaleString():'暂无'}${data.lastError?' · 最近错误：'+data.lastError:''}`;
    // First Start is allowed to configure the target Session, but must not
    // load unrelated memory/business endpoints (HTTP 423 before unlock).
    if(setupOnly)return;
    await renderMainSessionHistory(undefined,undefined,pageScope);
    await renderLongMemory(undefined,pageScope);
    await renderLifeReflection(pageScope);
    }finally{mainSessionFullLoads--}
  };
  // One-off sender approval is intentionally not exposed: Life decides every message.
  // No fixed default share quota. Permission and interest still govern each action.
  const socialSharePlans={free:{enabled:true,auto:true},off:{enabled:false,auto:false}};
  const socialShareNames={free:'自主分享',off:'暂不分享',custom:'保留当前授权'};
  const renderSocialShare=()=>{
    const choice=selectedChoice('social-share-choice');
    $('social-share-choice-status').textContent=choice==='custom'?'保留原有权限；旧次数额度不再生效。':'已选择「'+socialShareNames[choice]+'」，尚未保存；接收人仍须独立允许收到推荐。';
  };
  document.querySelectorAll('input[name="social-share-choice"]').forEach(r=>r.addEventListener('change',()=>{
    if(r.checked&&socialSharePlans[r.value]){
      const p=socialSharePlans[r.value];$('social-life-intent-enabled').checked=p.enabled;$('social-auto-send').checked=p.auto;
    }
    if(r.value==='custom'){$('social-life-intent-enabled').checked=true;$('social-auto-send').checked=true;}
    $('social-share-advanced').open=r.value==='custom';renderSocialShare();
  }));
  for(const id of ['social-life-intent-enabled'])$(id).addEventListener('change',()=>{setChoice('social-share-choice','custom');renderSocialShare()});
  const loadSocialIntents=async(pageScope=null)=>{pageScope?.check();
    const [record,settings,friendState]=await Promise.all([request('/social-intentions',undefined, {pageScope}),request('/config',undefined, {pageScope}),request('/life-friend-initiatives',undefined, {pageScope}).catch(()=>((pageScope?.check(),{ok:false})))]);
    const c=settings.config||{};
    $('social-life-intent-enabled').checked=c.socialOutreachEnabled===true&&c.socialLifeIntentEnabled===true&&c.socialVideoRecommendationsAuthorizedV2===true;
    $('life-friend-dm-enabled').checked=c.lifeProactiveFriendDmEnabled===true;
    $('life-natural-dm-enabled').checked=c.lifeNaturalDmOutreachEnabled===true;
    $('life-public-interaction-enabled').checked=c.lifePublicInteractionEnabled===true;
    $('life-public-interaction-status').textContent=(c.lifePublicInteractionEnabled===true?'统一公开互动已授权':'公开互动关闭，仍可只读探索')+' · Life 自主决定 · 原作者和目标每次核验';
    $('life-friend-dm-status').textContent=(c.lifeProactiveFriendDmEnabled===true?'已授权：仍需双向私信证据':'原白名单自主联系未授权')+
      (friendState.ok===true?' · 当前可信候选 '+friendState.available+' · 未知结果 '+friendState.uncertain:
        ' · 当前账号关系候选暂不可读取');
    $('social-auto-send').checked=c.socialAutoSend===true;
    const legacyDraftOnly=$('social-life-intent-enabled').checked&&!$('social-auto-send').checked;
    const sharePreset=Object.keys(socialSharePlans).find(name=>{
      const p=socialSharePlans[name];
      return $('social-life-intent-enabled').checked===p.enabled&&$('social-auto-send').checked===p.auto&&
        true;
    })||'custom';
    setChoice('social-share-choice',sharePreset);$('social-share-advanced').open=sharePreset==='custom';renderSocialShare();
    if(legacyDraftOnly)$('social-share-choice-status').textContent='当前保留旧版仅草稿配置，未自动开启发送。请选择自主分享或暂不分享并显式保存。';
    const consent=c.socialVideoRecommendationsAuthorizedV2===true;
    const reasons={'consent-required':'旧配置尚未启用推荐','disabled':'全局权限未开启','no-trusted-friends':'没有允许私信推荐的白名单 UID','no-profile-match':'本轮没有符合权限和兴趣条件的收件人','draft-created':'已产生推荐草稿','model-skipped':'鱼鱼本轮选择不联系'};
    const latest=record.lastScan;
    $('social-status').textContent=(consent?'视频推荐已允许':'此账号的推荐权限仍关闭（保存设置后生效）')+' · 尚未发出的候选 '+(record.items||[]).filter(x=>x.status==='draft'&&x.type==='interest-share').length+' 条 · 今日确认发送 '+(record.sentToday||0)+' 条 · 有资格的私信好友 '+(record.eligibleFriends||0)+' 位 · '+(latest?('最近判断：'+(reasons[latest.reason]||latest.reason)+'（'+new Date(latest.at).toLocaleString()+'）'):'当前进程尚无新入选视频触发判断')+(c.socialAutoSend===true?' · 自主发送已授权':' · 自主发送未授权')+(record.ownerEligible?' · 主人已允许接收推荐':record.ownerConfigured?' · 主人在白名单中尚未允许「私信推荐」':' · 尚未设置主人 UID')+(latest?.delivery?' · 最近投递：'+String(latest.delivery).slice(0,120):'');
    const target=$('social-drafts');target.replaceChildren();
    for(const row of record.items||[]){
      const card=node('article','','record');
      add(card,node('strong',({draft:'暂未发出 · 内部候选',sent:'已发送',uncertain:'发送结果不确定，请勿重试',dismissed:'已结束',skipped:'自主选择不联系',reserved:'发送操作已保留'}[row.status]||row.status)+' · '+(row.type==='interest-share'?'自主分享':'好友推荐回访')+' · BV '+row.bvid),
        info('推荐者 UID '+row.uid+' · '+(row.title||'公开选片')));
      if(row.text)add(card,node('p',row.text));
      if(row.reason)add(card,info('决定原因：'+row.reason));
      // Internal candidates are read-only in management UI: no human approval or dismissal.
      target.appendChild(card);
    }
    if(!target.children.length)target.append(info('暂无推荐记录。需有新入选视频，且主人／好友已在白名单中允许私信推荐。主人无须填写兴趣关键词，其他好友仍需兴趣匹配；鱼鱼也可以选择沉默。'));
  };
  $('social-refresh').addEventListener('click',()=>run(loadSocialIntents));
  $('life-friend-dm-save').addEventListener('click',()=>run(async()=>{
    const enabled=$('life-friend-dm-enabled').checked;
    const naturalEnabled=$('life-natural-dm-enabled').checked;
    const cfgNow=(await request('/config')).config||{};
    if(enabled&&cfgNow.lifeProactiveFriendDmEnabled!==true&&
      !await confirmAction({title:'开启熟人自主联系',description:'鱼鱼可在没有视频的情况下，自主私信有真实双向互动记录并授权私信的熟人。不会逐条等待主人审稿；仍执行事实、账号、冷却、平台及防重检查。确认开启？'}))return;
    if(naturalEnabled&&cfgNow.lifeNaturalDmOutreachEnabled!==true&&
      !await confirmAction({title:'允许自然私信关系的主动联系',description:'这是新的独立授权：即使对方不在白名单，只要已经有当前账号持续跨日双向私信历史、没有拒联，而且鱼鱼自己决定主动联系，就可能发出一条私信。评论区熟悉绝不会触发。是否明确允许？'}))return;
    const response=await request('/config',{lifeProactiveFriendDmEnabled:enabled,
      lifeNaturalDmOutreachEnabled:naturalEnabled,
      ...(enabled?{confirmFriendDm:'ENABLE_LIFE_FRIEND_CHAT'}:{}),
      ...(naturalEnabled?{confirmNaturalDm:'ENABLE_ESTABLISHED_PRIVATE_OUTREACH'}:{})});
    if(response.ok!==true)throw Error(response.error||'自主联系配置保存失败');
    const after=(await request('/config')).config||{};
    if(after.lifeProactiveFriendDmEnabled!==enabled||after.lifeNaturalDmOutreachEnabled!==naturalEnabled)throw Error('自主联系配置回读不一致');
    await loadSocialIntents();message('熟人自主联系授权已保存并回读验证');
  }));

  $('life-public-interaction-save').addEventListener('click',()=>run(async()=>{
    const enabled=$('life-public-interaction-enabled').checked;
    const current=(await request('/config')).config||{};
    if(enabled&&current.lifePublicInteractionEnabled!==true&&
      !await confirmAction({title:'开启 Life 统一公开互动',description:'鱼鱼可在了解经过核验的公开动态后，自主选择点赞或发表评论，包括他人被转发的原动态。不自动互动，不以私人分享内容为写入指令；仍执行账号、真实作者、Life 凭据、全局额度与平台回执检查。你确认允许吗？'}))return;
    const response=await request('/config',{lifePublicInteractionEnabled:enabled,
      ...(enabled?{confirmPublicInteraction:'ENABLE_LIFE_PUBLIC_INTERACTION'}:{})});
    if(response.ok!==true)throw Error(response.error||'统一公开互动授权保存失败');
    const after=(await request('/config')).config||{};
    if(after.lifePublicInteractionEnabled!==enabled)throw Error('公开互动授权回读不一致');
    await loadSocialIntents();message('统一公开互动授权已保存并回读验证');
  }));

  $('social-save').addEventListener('click',()=>run(async()=>{
    const enabled=$('social-life-intent-enabled').checked;
    const oldDraftOnly=enabled&&!$('social-auto-send').checked;
    if(oldDraftOnly)throw Error('旧版仅草稿配置不能在此直接保存；请选择「自主分享」或「暂不主动分享」后再保存');
    const auto=enabled; // No review-only mode for autonomous social sharing.
    const previous=(await request('/config')).config||{};
    if(enabled&&auto&&(!previous.socialAutoSend||!previous.socialVideoRecommendationsAuthorizedV2)&&!await confirmAction({title:'请确认操作',description:'这会真实向已授权接收推荐的白名单好友（含主人）发送 B站私信。鱼鱼可以选择不发，保留收件人授权与防重保护，确认开启？'}))return;
    const r=await request('/config',{socialOutreachEnabled:enabled,socialLifeIntentEnabled:enabled,socialAutoSend:enabled&&auto,
      socialVideoRecommendationsAuthorizedV2:enabled,confirm:enabled?'ENABLE_VIDEO_RECOMMENDATIONS':''});
    if(r.localVerified!==true)throw Error('未能回读确认自主视频推荐设置，请刷新复核');
    await loadSocialIntents();message(localSaveNotice(r,'自主视频推荐设置已保存'));
  }));
  const moodNames={joyful:'开心',curious:'好奇',warm:'温暖',calm:'平静',tired:'疲惫',sad:'低落',irritated:'烦躁',neutral:'平稳'};
  let moodCurrentFingerprint='';
  const renderMoodCurrent=s=>{
    applyMoodTheme(s);
    const fingerprint=JSON.stringify([s.enabled,s.mood,s.label,s.updatedAt,s.intensity,s.valence,s.energy,s.curiosity,s.sociality]);
    if(fingerprint===moodCurrentFingerprint&&$('emotion-current').children.length>1)return;
    moodCurrentFingerprint=fingerprint;
    $('emotion-status').textContent=s.enabled?'● 情绪状态正在自然变化与衰减':'● 情绪系统已暂停';
    const target=$('emotion-current');target.replaceChildren();
    const metrics=[['情绪强度',Number(s.intensity)||0,'由近期事件逐渐衰减'],['情绪正向度',Math.round(((Number(s.valence)||0)+100)/2),'只表示角色状态，不是心理诊断'],['活力',Number(s.energy)||0,'恢复基准约 56'],['好奇心',Number(s.curiosity)||0,'会影响探索倾向'],['社交意愿',Number(s.sociality)||0,'意愿状态评分，并非回复概率；AI 仍可决定沉默']];
    const head=node('article','','emotion-card mood-atmosphere');
    const orbit=node('div','','mood-orbit');orbit.setAttribute('aria-hidden','true');orbit.appendChild(node('span',({joyful:'☀️',curious:'✨',warm:'🌷',calm:'🌊',tired:'🌙',sad:'🌧️',irritated:'🌩️',neutral:'🐟'})[s.mood]||'🐟'));
    add(head,node('span','当前心情 · 模拟状态','emotion-chip'),node('strong',moodNames[s.mood]||s.label||'平稳'),info(s.updatedAt?'最近变化：'+new Date(s.updatedAt).toLocaleString():'还没有情绪事件；当前是平稳初始状态'),orbit);target.appendChild(head);
    for(const [name,value,desc] of metrics){const card=node('article','','emotion-card');add(card,node('strong',name),node('div',name==='情绪正向度'?(Number(s.valence)>0?'+':'')+String(Number(s.valence)||0):Math.max(0,Math.min(100,value))+'/100'));const meter=node('div','','emotion-meter'),fill=node('span');if(name==='情绪正向度'){meter.classList.add('emotion-bipolar');const signed=Math.max(-100,Math.min(100,Number(s.valence)||0));fill.style.left=(signed<0?50+signed/2:50)+'%';fill.style.width=Math.abs(signed)/2+'%';}else fill.style.width=Math.max(0,Math.min(100,value))+'%';meter.appendChild(fill);add(card,meter,info(desc));target.appendChild(card)}
  };
  const renderEmotion=async(pageScope=null)=>{pageScope?.check();
    const [data,cfgData]=await Promise.all([request('/emotion-state',undefined, {pageScope}),request('/config',undefined, {pageScope})]);
    const s=data.state||data;
    const c=cfgData.config||{};
    $('emotion-recall-enabled').checked=c.emotionRecallEnabled===true;
    $('emotion-recall-main').checked=c.emotionRecallMainEnabled===true;
    $('emotion-recall-dm').checked=c.emotionRecallDmEnabled===true;
    $('emotion-recall-daily').value=String(c.emotionRecallDailyLimit??1);
    $('emotion-recall-unlimited').checked=c.emotionRecallUnlimited===true;
    $('emotion-recall-daily').disabled=$('emotion-recall-unlimited').checked;
    $('emotion-recall-cooldown').value=String(c.emotionRecallCooldownHours??24);
    for(const [id,key,def] of [['emotion-recall-candidates','emotionRecallCandidateLimit',12],['emotion-recall-history','emotionRecallHistoryLimit',300],['emotion-recall-recent-days','emotionRecallRecentDays',3],['emotion-recall-old-days','emotionRecallMinAgeDays',2],['emotion-recall-min-intensity','emotionRecallEmotionMinIntensity',30],['emotion-recall-emotion-hours','emotionRecallEmotionMaxAgeHours',12]])$(id).value=String(c[key]??def);
    $('emotion-recall-start').value=String(c.emotionRecallStartHour??9);
    $('emotion-recall-end').value=String(c.emotionRecallEndHour??22);
    // 2.6.0: show all old permissions as grey/off; keep old values in config for 2.6.1.
    for(const id of ['emotion-recall-enabled','emotion-recall-main','emotion-recall-dm','emotion-recall-unlimited']){
      $(id).checked=false;$(id).disabled=true;
    }
    for(const id of ['emotion-recall-daily','emotion-recall-cooldown','emotion-recall-candidates','emotion-recall-history',
      'emotion-recall-recent-days','emotion-recall-old-days','emotion-recall-min-intensity','emotion-recall-emotion-hours',
      'emotion-recall-start','emotion-recall-end','emotion-recall-save','emotion-recall-preview'])$(id).disabled=true;
    try{const rs=await request('/emotion-recall',undefined, {pageScope});const st=$('emotion-recall-status');st.textContent=`状态：${rs.config?.paused?'2.6.0 暂停，等待 2.6.1 重构':rs.config?.enabled?'允许自主分析':'关闭'} · 今日已分析 ${rs.checks||0} 次 · 今日已发送 ${rs.sent||0} 条 · 最近结果：${rs.lastResult||'暂无'}${rs.lastError?' · 最近错误：'+rs.lastError:''}`;
      if(rs.lastInsight)st.textContent+=' · 最近内心小念头：'+String(rs.lastInsight).slice(0,80);
      const target=$('emotion-recall-diagnostics'),overview=$('emotion-recall-overview'),flow=$('emotion-recall-flow');target.replaceChildren();overview.replaceChildren();flow.replaceChildren();
      const last=(rs.recentDecisions||[]).at(-1)||{};
      const activeStep=!rs.config?.enabled?-1:last.reason==='no-recent-emotion'||last.reason==='quiet-hours'?0:last.reason==='no-verified-recurrence'||last.reason==='no-recent-events'?1:last.result==='未进入模型评估'?0:/已分享|已主动/.test(last.result||'')?3:/模型|沉默|分享|评估/.test(last.result||'')?2:0;
      const steps=[['💗','情绪变化','等待真实触发'],['🔎','找回忆','查证新旧经历'],['💭','自主选择','表达或保持沉默'],['💌','分享','获得授权才发送']];
      steps.forEach(([emoji,name,desc],i)=>{const card=node('div','','recall-step'+(i===activeStep?' is-current':''));const emojiEl=node('span',emoji,'step-icon');emojiEl.setAttribute('aria-hidden','true');add(card,emojiEl,node('strong',name),node('small',i===activeStep?(i===0&&last.reason==='no-recent-emotion'?'等待新情绪':desc):desc));flow.appendChild(card)});
      if(activeStep<0)flow.setAttribute('aria-label','自主回忆未开启，以下为流程介绍');else flow.setAttribute('aria-label','自主回忆流程，当前阶段：'+steps[activeStep][1]);
      const decisions=(rs.recentDecisions||[]).slice(-25).reverse();
      const quietReasons={
        'no-recent-emotion':'最近没有达到触发条件的情绪变化，正在安静等待',
        'quiet-hours':'还没到允许主动分享的时间，先安静休息',
        'daily-limit':'今天的分享额度已经用完',
        'cooldown':'刚刚评估过，等冷却时间结束再考虑',
        'no-channel':'暂未开放主动分享渠道',
        'offline-or-no-owner':'主人尚未在线或没有可用授权渠道',
        'no-verified-recurrence':'仍然没有找到足够的旧记忆关联；已允许只进行内部情绪分析',
        'no-recent-events':'近期没有可用的清晰公开经历，尚未进行分析',
        'emotion-reviewed':'这一轮情绪和经历已经考虑过',
      };
      const quiet=decisions.filter(d=>d.result==='未进入模型评估'||/沉默|跳过/.test(d.result||'')).length;
      const shared=decisions.filter(d=>/已分享|已主动|已给/.test(d.result||'')).length;
      for(const [name,value,tone] of [['最近记录',decisions.length,'normal'],['安静等待 / 沉默',quiet,'quiet'],['已分享',shared,'share']]){
        const tile=node('div','','recall-summary');tile.dataset.tone=tone;add(tile,node('strong',String(value)),node('span',name));overview.appendChild(tile)
      }
      const grouped=[];
      for(const d of decisions){
        const previous=grouped.at(-1);
        if(previous&&previous.row.reason===d.reason&&previous.row.result===d.result&&previous.row.channel===d.channel){previous.count++;continue}
        grouped.push({row:d,count:1})
      }
      for(const {row:d,count} of grouped){
        const tone=/失败|错误/.test(d.result||'')?'error':/已分享|已主动|已给/.test(d.result||'')?'share':'quiet';
        const text=quietReasons[d.reason]||({'未进入模型评估':'暂未开始模型评估','决定保持沉默':'大肥鱼觉得这次先不打扰主人','已自主分析':'大肥鱼认真想了一下，但这次没有主动打扰','准备分享':'找到值得分享的回忆','已分享':'已确认分享'}[d.result]||d.reason||'本轮已完成评估');
        const card=node('article','','record recall-event');card.dataset.tone=tone;
        const body=node('div'),heading=node('div','','event-heading');
        const title=node('strong',text+(count>1?` · 相同情况共 ${count} 次`:''));
        const time=node('time',Number.isFinite(Number(d.at))?new Date(d.at).toLocaleString():'时间未知');
        add(heading,title,time);body.appendChild(heading);
        if(Number(d.candidates)>0)body.appendChild(node('p',`找到 ${Number(d.candidates)} 条可核验的回忆线索`));
        const details=node('details'),summary=node('summary','查看技术细节');
        add(details,summary,info(`阶段：${d.result||'未知'} · 原因码：${d.reason||'无'} · 候选：${Number(d.candidates)||0} · 渠道：${({main:'主 Session',dm:'B站私信'})[d.channel]||'未选择'}`));
        body.appendChild(details);card.appendChild(body);target.appendChild(card);
      }
      if(!target.children.length)target.append(info('还没有评估记录。真实情绪与经历满足条件后，会在这里呈现决策过程。'));
    }
    catch{pageScope?.check();$('emotion-recall-status').textContent='自主回忆状态读取失败'}
    renderMoodCurrent(s);
    // Safe summary of actual recorded willingness decisions, not inferred "activity".
    const activity=$('emotion-agency-activity');activity.replaceChildren();
    try{
      const r=await request('/emotion-agency-activity',undefined, {pageScope});
      const summary=node('details','','agency-summary');
      const counts=r.decisions||{};
      summary.appendChild(node('summary',`🐟 最近社交意愿 · ${r.total||0} 次考虑`));
      add(summary,node('p',`愿意 ${counts.allow||0} · 等一等 ${counts.defer||0} · 不打扰 ${counts.refuse||0} · 被拦截 ${counts.blocked||0}`,'muted'));
      const names={explore:'探索视频',publish:'公开表达',like:'点赞',collect:'收藏',follow:'关注',chat:'交流',coin:'投币请求'};
      const decisions={allow:'愿意尝试',defer:'暂缓',refuse:'选择拒绝',blocked:'权限或能力限制'};
      const sources={'bili-comment':'评论','bili-dm':'私信'};
      for(const x of (r.recent||[]).slice(0,3)){
        add(summary,node('p',`${new Date(x.at).toLocaleString()} · ${sources[x.source]||'社交'} · ${names[x.intent]||'互动'}：${decisions[x.decision]||'未确定'}`,'muted'));
      }
      if(!(r.recent||[]).length)add(summary,info('暂无记录；不意味着鱼鱼必须去社交。'));
      activity.appendChild(summary);
    }catch{pageScope?.check();add(activity,info('暂无可读的社交意愿记录，或该功能尚未初始化。'))}
    const trend=$('emotion-trend');trend.replaceChildren();
    // All five metrics are recorded together on each real event snapshot.
    // Valence is mapped from -100..100 to the shared 0..100 chart axis only for display.
    const metricSeries=[
      {key:'sociality',label:'社交意愿',color:'#5878e8'},
      {key:'intensity',label:'情绪强度',color:'#e18a45'},
      {key:'energy',label:'活力',color:'#239b78'},
      {key:'curiosity',label:'好奇心',color:'#9564c7'},
      {key:'valence',label:'情绪正向度',color:'#cf6688',toAxis:v=>(v+100)/2},
    ];
    // Legacy rows without state snapshots are intentionally omitted; no past values are invented.
    const points=(s.history||[])
      .filter(x=>x.state&&Number.isFinite(Date.parse(x.at)))
      .map(x=>({at:Date.parse(x.at),state:x.state}))
      .sort((a,b)=>a.at-b.at).slice(-20);
    if(points.length){
      const nowMs=Date.now(),lastAt=points.at(-1).at;
      const currentState={};
      for(const metric of metricSeries)currentState[metric.key]=Number(s[metric.key]);
      if(nowMs>lastAt&&metricSeries.every(metric=>Number.isFinite(currentState[metric.key]))){
        points.push({at:nowMs,state:currentState});
      }
    }
    if(points.length>=2){
      const header=node('div','','trend-head');
      add(header,node('strong','五项指标 · 真实事件快照'),info('好奇心加粗显示；横轴为真实时间。正向度换算至 0–100。'));
      trend.appendChild(header);
      const legend=node('div','','trend-legend');
      for(const metric of metricSeries){
        const item=node('span','','trend-legend-item'),swatch=node('span','','trend-legend-swatch');
        swatch.style.setProperty('--trend-color',metric.color);
        add(item,swatch,node('span',metric.label));legend.appendChild(item);
      }
      trend.appendChild(legend);
      const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
      svg.setAttribute('viewBox','0 0 360 132');svg.setAttribute('role','img');
      svg.setAttribute('aria-label',`五项真实状态指标变化，共 ${points.length} 个时间点`);
      const makeSvg=(tag,attrs,cl)=>{const el=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,String(v));if(cl)el.setAttribute('class',cl);svg.appendChild(el);return el};
      const left=30,right=348,top=13,bottom=103;
      for(const value of [100,50,0]){
        const y=bottom-value*.9;
        makeSvg('line',{x1:left,y1:y,x2:right,y2:y},'trend-grid');
        makeSvg('text',{x:2,y:y+3},'trend-axis-label').textContent=String(value);
      }
      const minT=points[0].at,maxT=points.at(-1).at;
      const xOf=at=>left+(right-left)*(at-minT)/Math.max(1,maxT-minT);
      for(const metric of metricSeries){
        const valid=points.filter(p=>Number.isFinite(Number(p.state[metric.key])));
        if(valid.length<2)continue;
        const xy=valid.map(p=>{
          const raw=Number(p.state[metric.key]);
          const normalized=Math.max(0,Math.min(100,metric.toAxis?metric.toAxis(raw):raw));
          return {x:xOf(p.at),y:bottom-normalized*.9,at:p.at,raw};
        });
        const d=xy.map((p,i)=>`${i?'L':'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
        const path=makeSvg('path',{d},'trend-line');path.dataset.metric=metric.key;path.style.setProperty('--trend-color',metric.color);
        xy.forEach(p=>{
          const dot=makeSvg('circle',{cx:p.x,cy:p.y,r:3.1},'trend-dot');dot.style.setProperty('--trend-color',metric.color);
          const tooltip=document.createElementNS('http://www.w3.org/2000/svg','title');
          tooltip.textContent=`${metric.label} · ${new Date(p.at).toLocaleString()}：${p.raw.toFixed(0)}${metric.key==='valence'?'（原始 -100～100）':''}`;
          dot.appendChild(tooltip);
        });
      }
      const startLabel=new Date(minT).toLocaleDateString(),endLabel=new Date(maxT).toLocaleDateString();
      makeSvg('text',{x:left,y:124},'trend-date-label').textContent=startLabel;
      makeSvg('text',{x:right,y:124,'text-anchor':'end'},'trend-date-label').textContent=endLabel;
      trend.appendChild(svg);
    }else trend.appendChild(info('还没有足够的真实状态快照。旧版仅记录事件强度 1～3，无法还原过去的 0–100 状态；至少出现两个新格式的真实状态快照后，五条指标曲线会一起显示。'));
    const history=$('emotion-history');history.replaceChildren();for(const row of s.history||[]){
      const card=node('article','','record');add(card,node('strong',(moodNames[row.mood]||row.label||row.mood)+' · 强度 '+row.intensity+'/3'),info(new Date(row.at).toLocaleString()+' · 来源类型：'+({dm:'私信互动',comment:'评论互动','life-reflection':'生活经历反思','social-reflection':'社交反思','owner-reset':'主人重置'}[row.source]||'内部事件')));
      const preview=row.preview,lines=[];
      if(preview?.incoming)lines.push('对方：'+preview.incoming);
      if(preview?.generated)lines.push('鱼鱼（本轮生成，非发送回执）：'+preview.generated);
      if(row.summary)lines.push('来自生活反思：'+row.summary);
      if(row.source==='dm'&&!lines.length)lines.push('私信片段不长期保存；重启后不显示原文');
      if(lines.length){const extra=node('div','','emotion-preview');for(const line of lines)extra.appendChild(node('div',line));card.appendChild(extra)}
      history.appendChild(card)
    }if(!history.children.length)history.append(info('暂无变化记录；后续互动可显示已有的简短来源片段，不会另外请求 AI。'));
  };
  const applyJournalFilter=()=>{
    const filter=$('life-journal-filter').value;
    const groups={explore:['video','video-round','video-round-start','life-visual','life-read'],social:['comment','life-write','relationship'],emotion:['emotion'],reflection:['life-reflection'],choice:['life-rest','life-consider','life-action']};
    let heading=null,dayVisible=false,count=0;
    for(const el of $('life-timeline-list').children){
      if(el.dataset.journalKey?.startsWith('day:')){if(heading)heading.hidden=!dayVisible;heading=el;dayVisible=false;}
      else if(el.dataset.journalType){el.hidden=filter!=='all'&&!groups[filter]?.includes(el.dataset.journalType);if(!el.hidden){dayVisible=true;count++;}}
    }
    if(heading)heading.hidden=!dayVisible;
    $('life-journal-filter-empty').hidden=filter==='all'||count>0;
  };
  $('life-journal-filter').addEventListener('change',applyJournalFilter);
  const timelineAtMs=value=>typeof value==='number'?value:Date.parse(String(value||''));
  let lifeTimelineFirstRead=false,lifeTimelineFingerprint='',lifeTimelineKnownIds=new Set(),lifeTimelineRequestEpoch=0;
  const renderLifeTimeline=async({background=false}={},pageScope=null)=>{pageScope?.check();
    const epoch=++lifeTimelineRequestEpoch,days=Math.max(1,Math.min(90,Number($('life-timeline-days').value)||30));let data;
    try{data=await request('/life-timeline?days='+days,undefined,{background,pageScope})}catch(e){pageScope?.check();if(epoch!==lifeTimelineRequestEpoch)return false;throw e}
    if(epoch!==lifeTimelineRequestEpoch||days!==(Math.max(1,Math.min(90,Number($('life-timeline-days').value)||30))))return false;
    const target=$('life-timeline-list');target.classList.add('life-continuity-layout');
    const cards=data.rows||[];
    // Keep exact receipt ordering, but the diary displays ordinary clock time.
    const millis=new Map();
    for(const row of cards){if(row.dateOnly)continue;const ms=timelineAtMs(row.at);if(!Number.isFinite(ms))continue;
      millis.set(ms,(millis.get(ms)||0)+1);
    }
    const fingerprint=JSON.stringify([days,cards]);
    const changed=fingerprint!==lifeTimelineFingerprint;
    const oldScroll=target.scrollTop;
    const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const cardKey=row=>String(row.id??[row.type,row.at,row.bvid,row.title].join(':'));
    const oldRows=changed&&lifeTimelineFirstRead&&!reducedMotion?[...target.querySelectorAll('.record[data-life-row-key]')]:[];
    const oldRects=new Map(oldRows.map(el=>[el.dataset.lifeRowKey,el.getBoundingClientRect()]));
    const priorNodes=new Map([...target.children].filter(el=>el.dataset.journalKey).map(el=>[el.dataset.journalKey,el]));
    const nextNodes=[];
    let arrivedCount=0;
    const addCard=(row)=>{
      const card=node('article','','record'),stamp=timelineAtMs(row.at);
      card.dataset.lifeRowKey=cardKey(row);card.dataset.journalKey='row:'+cardKey(row);
      card.dataset.journalType=row.type||'';card.dataset.journalIcon=({emotion:'♡',comment:'◌','life-write':'◌','life-reflection':'◇','life-rest':'☾','life-visual':'▷',video:'▷'})[row.type]||'✧';
      const timeLabel=row.dateOnly?'日期记录（时间未知）':new Date(row.at).toLocaleTimeString('zh-CN',{hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'})+
        (millis.get(stamp)>1?'（顺序未核实）':'');
      const rowFingerprint=JSON.stringify([row,timeLabel]);const prior=priorNodes.get(card.dataset.journalKey);
      if(prior?.dataset.rowFingerprint===rowFingerprint)return prior;
      card.dataset.rowFingerprint=rowFingerprint;
      const timeLine=node('div',timeLabel+' · '+row.label,'title-line');
      if(!row.dateOnly&&Number.isFinite(stamp))timeLine.title=new Date(stamp).toISOString();
      add(card,timeLine,node('strong',row.title||'',row.type==='comment'?'journal-quote':''));
      if(row.continuity?.key&&row.continuity?.evidence){const tags=node('div','','journal-tags');add(tags,node('span',row.continuity.evidence));card.appendChild(tags);}
      if(row.detail)add(card,info(row.detail));
      const links=node('div','','life-timeline-links');
      if(row.bvid){const a=node('a',row.bvid+' · 打开视频 ↗');a.href=row.url||'https://www.bilibili.com/video/'+row.bvid;a.target='_blank';a.rel='noopener noreferrer';links.appendChild(a)}
      const uid=String(row.creatorUid||row.uid||'');
      if(/^[1-9]\d{0,18}$/.test(uid)){const a=node('a','UID '+uid+' · 打开主页 ↗');a.href=row.creatorUrl||row.profileUrl||'https://space.bilibili.com/'+uid;a.target='_blank';a.rel='noopener noreferrer';links.appendChild(a)}
      for(const video of (Array.isArray(row.relatedVideos)?row.relatedVideos:[]).slice(0,5)){
        if(!/^BV[0-9A-Za-z]{10}$/.test(String(video?.bvid||'')))continue;
        const a=node('a','相关投稿：'+video.bvid+' ↗');a.href=video.url||'https://www.bilibili.com/video/'+video.bvid;a.target='_blank';a.rel='noopener noreferrer';links.appendChild(a)
      }
      const exactGallery=/^[a-f0-9]{32}$/.test(String(row.visualGalleryId||''));
      if(exactGallery||(['life-visual','life-read'].includes(row.type)&&/^BV[0-9A-Za-z]{10}$/.test(String(row.bvid||''))&&
        (row.type==='life-visual'||Number.isFinite(Number(row.mergedVisualAt))))){
        const open=node('button','查看已核验画面','life-timeline-gallery-open');open.type='button';
        open.dataset.bvid=row.bvid||'';open.dataset.observedAt=String(Number(row.mergedVisualAt)||stamp);
        if(exactGallery)open.dataset.galleryId=row.visualGalleryId;
        open.disabled=true;open.title='同一次观察的画面仅保留12小时；未核验或已过期时不可查看';
        open.addEventListener('click',async()=>{
          if(open.dataset.replayState==='error')await loadLifeVideoGallery();
          const evidence=galleryForTimelineButton(open);
          if(evidence)openLifeGallery(evidence);
        });links.appendChild(open);
      }
      if(links.childNodes.length)card.appendChild(links);
      if(lifeTimelineFirstRead&&!lifeTimelineKnownIds.has(cardKey(row))){card.classList.add('is-arriving');card.style.animationDelay=Math.min(arrivedCount++*65,260)+'ms'}
      return card;
    };
    // A single chronological day view is easier to read than permanently
    // empty continuity panels. Provenance still lives in the original records
    // and developer diagnostics; never infer a story from nearby timestamps.
    if(changed){
      const keyedText=(key,tag,text,cls)=>{const old=priorNodes.get(key);if(old&&old.textContent===text)return old;const el=node(tag,text,cls);el.dataset.journalKey=key;return el;};
      nextNodes.push(keyedText('note','p','最近发生的记录在前；按真实回执时间排序。关联仅依据真实回执。','life-independent-note'));
      const dates=new Map();
      for(const row of cards){const day=String(row.day||'').slice(0,10)||'日期未记录';if(!dates.has(day))dates.set(day,[]);dates.get(day).push(row)}
      for(const [day,rows] of dates){nextNodes.push(keyedText('day:'+day,'div',day,'life-independent-heading'));for(const row of rows)nextNodes.push(addCard(row));}
      if(!cards.length)nextNodes.push(keyedText('empty','p','最近没有可展示的真实经历。','muted'));
      const retained=new Set(nextNodes);for(const el of [...target.children])if(!retained.has(el))el.remove();
      let cursor=target.firstElementChild;for(const el of nextNodes){if(el===cursor)cursor=cursor.nextElementSibling;else target.insertBefore(el,cursor);}
      target.scrollTop=oldScroll;
      lifeTimelineFingerprint=fingerprint;
      if(lifeTimelineFirstRead&&!reducedMotion&&typeof requestAnimationFrame==='function'){
        requestAnimationFrame(()=>{
          if(!target.isConnected)return;
          for(const card of target.querySelectorAll('.record[data-life-row-key]')){
            const old=oldRects.get(card.dataset.lifeRowKey);if(!old||typeof card.animate!=='function')continue;
            const next=card.getBoundingClientRect(),dx=old.left-next.left,dy=old.top-next.top;
            if(Math.abs(dx)+Math.abs(dy)<2)continue;
            card.animate([{transform:`translate3d(${dx}px,${dy}px,0)`},{transform:'translate3d(0,0,0)'}],{duration:480,easing:'cubic-bezier(.22,.72,.26,1)'});
          }

        });
      }
    }
    applyJournalFilter();refreshGalleryTimelineActions();
    lifeTimelineKnownIds=new Set(cards.map(cardKey));lifeTimelineFirstRead=true;
    const indicator=$('life-timeline-update-state');if(indicator){indicator.textContent='已同步 · 每 4 秒对账';indicator.dataset.state='live'}
    const videos=(data.rows||[]).filter(row=>row.type==='video');
    const picked=videos.filter(row=>row.label==='入选视频').length;
    const rounds=(data.rows||[]).filter(row=>row.type==='video-round');
    const summary=$('life-timeline-summary');
    const counts=data.counts||{};
    if(summary)summary.textContent=`最近 ${days} 天：挑选视频 ${picked} 条，视频探索 ${rounds.length} 轮，了解资料 ${counts['life-read']??0} 次，评论 ${counts.comment??0} 条，其他互动 ${counts['life-write']??0} 次，生活自主考虑 ${counts['life-consider']??0} 次，自主休息 ${counts['life-rest']??0} 次，反思 ${counts['life-reflection']??0} 次，心情变化 ${counts.emotion??0} 次。`;

    if(!target.children.length)target.append(info('这个时间范围内没有可展示的记录。请先确认真实视频探索已经写入判重表、视频归档或日报，再回来刷新。'));
  };
  const socialHalfLifeFields=[["socialMemoryHalfLifeNewDays", "social-memory-half-new", 1.3], ["socialMemoryHalfLifeKnownDays", "social-memory-half-known", 3], ["socialMemoryHalfLifeFamiliarDays", "social-memory-half-familiar", 10], ["socialMemoryHalfLifeFriendDays", "social-memory-half-friend", 24], ["socialMemoryHalfLifeWhitelistDays", "social-memory-half-whitelist", 30], ["socialMemoryHalfLifeOwnerDays", "social-memory-half-owner", 50]];
  const loadRelationshipSettings=async(pageScope=null)=>{pageScope?.check();
    const {config:c={}}=await request('/config',undefined, {pageScope});
    for(const [key,id,def] of socialHalfLifeFields)$(id).value=String(c[key]??def);
    $('social-memory-policy-status').textContent='关系记忆参数已读取。仅保存后生效；普通记忆半衰期在「心情与记忆 → 记忆与检索设置」。';
  };
  $('social-memory-policy-save').addEventListener('click',()=>run(async()=>{
    const body={};for(const [key,id] of socialHalfLifeFields){const raw=$(id).value.trim(),v=Number(raw);if(!raw||!Number.isFinite(v)||v<.25||v>120)throw Error('关系记忆基准半衰期必须在 0.25–120 天之间');body[key]=v}
    await request('/config',body);
    await loadRelationshipSettings();await loadFriendRelationships();
    message('关系敏感记忆衰减策略已保存；只影响仍可访问的公开社交经历，不恢复已遗忘细节。');
  }));
  $('social-memory-policy-restore').addEventListener('click',()=>{
    for(const [,id,def] of socialHalfLifeFields)$(id).value=String(def);
    $('social-memory-policy-status').textContent='已填入初始建议值，尚未保存。';
  });
  let relationNextCursor='',relationSearch='',relationRows=[];
  const loadFriendRelationships=async({more=false}={},pageScope=null)=>{pageScope?.check();
    const query=String($('friend-relationships-query').value||'').trim();
    if(!more||query!==relationSearch){relationSearch=query;relationNextCursor='';relationRows=[]}
    const params=new URLSearchParams({query:relationSearch,limit:'30'});
    if(more&&relationNextCursor)params.set('cursor',relationNextCursor);
    const data=await request('/relationships?'+params.toString(),undefined, {pageScope});
    if(data.ok!==true)throw Error('关系索引读取失败');
    relationNextCursor=data.nextCursor||'';
    relationRows.push(...(data.rows||[]));
    const target=$('friend-relationships-list');target.replaceChildren();
    $('friend-relationships-status').textContent='已显示 '+relationRows.length+' 位联系人 · 自然熟悉度不由白名单加分；旧版历史未必能区分账号或渠道';
    $('friend-relationships-more').hidden=!relationNextCursor;
    for(const row of relationRows){
      const privilege=row.permissionRole==='owner'?'主人 · 稳定身份':row.whitelisted?'白名单 · 有特殊授权':'普通用户 · 权限独立';
      const card=node('article','','relation-card');
      card.dataset.stage=row.stage||'new';
      card.dataset.platform=row.platform||'bilibili';
      card.dataset.personKey=row.personKey||('bilibili:'+row.uid);
      const head=node('div','','relation-card-head');
      const nameLine=node('strong','','relation-name');
      const userLink=node('a');
      if(row.platform==='bilibili'){userLink.href='https://space.bilibili.com/'+row.uid;userLink.target='_blank';userLink.rel='noopener noreferrer'}
      const showName=name=>{userLink.textContent=(name?name+' · ':'')+(row.platformLabel||'哔哩哔哩')+' UID '+row.uid};
      showName(row.nickname||row.name);nameLine.appendChild(userLink);
      const stage=node('span',row.stageLabel||'刚认识','relation-stage');
      add(head,nameLine,stage);
      const scoreLine=node('div','','relation-score-caption');
      add(scoreLine,node('b','历史熟悉度 '+row.score+'/100'),node('span',privilege));
      const progress=node('div','','relation-score-track');progress.setAttribute('role','progressbar');progress.setAttribute('aria-label','关系熟悉度');progress.setAttribute('aria-valuenow',String(row.score));progress.setAttribute('aria-valuemin','0');progress.setAttribute('aria-valuemax','100');
      const fill=node('div','','relation-score-fill');fill.style.width=Math.max(0,Math.min(100,Number(row.score)||0))+'%';progress.appendChild(fill);
      const summary=node('p',`历史索引累计 ${row.count} 次互动 · 当前账号：${row.continuity?.seenHere?'有已核验交流':'尚无可信交流记录'} · 对方是否认识当前账号：未核实`,'relation-brief');
      const details=node('details','','relation-details');details.dataset.uid=row.uid;
      add(details,node('summary','展开人物详情 · 交流画像与互动经历'));
      const both=Number(row.incoming)>0&&Number(row.outgoing)>0;
      const backAndForth=both?'有双向交流':Number(row.incoming)>0?'以对方来访为主':Number(row.outgoing)>0?'以鱼鱼主动互动为主':'互动证据有限';
      const recencyDays=row.lastAt?Math.floor(Math.max(0,Date.now()-Number(row.lastAt))/86400000):null;
      const recentLabel=recencyDays===null?'暂无记录':recencyDays<2?'最近有互动':recencyDays<14?'近期接触过':'较久未互动';
      const impressions=both&&row.activeDays>=3?'多次双向交流，有持续交往的迹象':both?'已有双向交流，仍在相互了解':row.activeDays>=2?'在不同日期碰面过，交流深度尚不明确':'接触证据还少，暂不推断个性';
      const traits=node('div','','relation-dimensions');
      const channelNames={ongoing:'有持续双向交流',encountered:'已有交流证据',none:'尚无交流证据',unknown:'旧记录渠道未核实'};
      const privateNames={established:'已建立自然双向私信习惯',not_established:'尚不适合主动私信',restricted:'对方联系边界限制',unknown:'旧记录不足以证明私信关系'};
      for(const [label,value] of [['🌷 自然熟悉度',(row.stageLabel||'刚认识')+' · '+(row.score||0)+'/100'],
        ['🐟 当前账号关系阶段',row.continuity?.stage||'new'],
        ['💬 评论区亲密度',channelNames[row.channels?.public]||'证据未知'],
        ['✉️ 私信渠道亲密度',channelNames[row.channels?.private]||'证据未知'],
        ['🔒 主动私信开放程度',privateNames[row.dmOpenness?.state]||'尚不具备资格'],
        ['🤝 往来方式',backAndForth],['🕒 近期活跃',recentLabel],['🛡️ 管理权限',privilege]]){
        const dim=node('div','','relation-dimension');add(dim,node('small',label),node('b',value));traits.appendChild(dim)
      }
      add(details,traits,info('🐟 互动印象（仅基于次数、日期和方向）：'+impressions),
        info(`往来证据：收到 ${row.incoming||0} 次 · 发出 ${row.outgoing||0} 次。公开社交经历参考半衰期 ${Number(row.publicMemoryHalfLifeDays||0).toFixed(1)} 天；不等于全部遗忘。`),
        info('鱼鱼自己的历史认识可以延续，但旧账号的互动不表示对方认识新账号。当前账号关系只用此账号核实的交流；旧版熟悉度不得作为主动私信资格，未经主人授权也不自动向旧友宣告换号。'),
        info('性格简评：目前没有经过核实的表达证据，不会仅凭互动次数猜测陌生人的性格或好感。互动倾向与边界也不等同于熟悉度。'));
      const portrait=node('div','','relation-person-portrait');
      portrait.append(info('展开后读取此人的已核实交流画像；默认不加载其他人的私密证据。'));
      details.append(portrait);
      details.addEventListener('toggle',()=>{if(details.open)run(()=>loadPersonPortrait(row,portrait))});
      if(!row.nickname&&row.platform==='bilibili'){
        const look=btn('读取公开昵称',async()=>{
          const result=await request('/relationships/nicknames?uids='+encodeURIComponent(row.uid));
          const name=result.names?.[row.uid]||'';
          if(name){row.nickname=name;showName(name);look.remove()}else{look.textContent='暂无公开昵称';look.disabled=true}
        },'life-action life-sky');look.dataset.nicknameUid=row.uid;details.appendChild(look)
      }
      const clear=btn('清除关系元数据',async()=>{
        if(!await confirmAction({title:'请确认操作',description:'清除这位平台用户的关系统计及交流画像证据？不改变白名单权限，也不删除其他人生记忆。'}))return;
        await request('/relationships/clear',{uid:row.uid,confirm:'CLEAR_RELATIONSHIP'});
        await loadFriendRelationships();message('关系索引已清除');
      },'relation-danger');
      if(mobileViewOnly){clear.disabled=true;clear.title=mobileDesktopHint}
      add(details,clear);add(card,head,scoreLine,progress,summary,details);target.appendChild(card)
    }
    if(!relationRows.length)target.append(info('暂时还没有接触记录。鱼鱼将在真实互动后自然认识新朋友。'));
    // At most eight profile lookups per page; never trigger unbounded Bilibili
    // requests just because a large contact list was opened.
    const unresolved=(data.rows||[]).filter(r=>!r.nickname).slice(0,8);
    if(unresolved.length){
      const currentQuery=relationSearch;
      void request('/relationships/nicknames?uids='+encodeURIComponent(unresolved.map(r=>r.uid).join(',')),undefined, {pageScope})
        .then(result=>{pageScope?.check();
          if(currentQuery!==relationSearch||!result.ok)return;
          for(const r of unresolved){const name=result.names?.[r.uid];if(name)r.nickname=name}
          for(const link of target.querySelectorAll('a[href^="https://space.bilibili.com/"]')){
            const uid=link.href.split('/').pop(),person=relationRows.find(r=>r.uid===uid);
            if(person?.nickname&&link.closest('.relation-name')){
              link.textContent=person.nickname+' · 哔哩哔哩 ID '+uid+' · '+person.stageLabel;
              for(const button of link.closest('article')?.querySelectorAll('button[data-nickname-uid]')||[])if(button.dataset.nicknameUid===uid)button.remove();
            }
          }
        }).catch(()=>{}); // Network errors or navigation cancellation do not block relation browsing.
    }
  };
  $('life-curiosity-refresh').addEventListener('click',()=>run(renderInterests));
  $('life-curiosity-clear').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'清空当前短期好奇候选？这不会清除长期兴趣、观看证据或已排除主题。'}))return;
    await request('/main-session/interests/curiosity',{action:'clear',confirm:'REVIEW_LIFE_CURIOSITY'});
    await renderInterests();message('已清空短期候选');
  }));
  $('core-interest-save').addEventListener('click',()=>run(async()=>{const topics=$('core-interest-topics').value.split(/[\n、，,；;|]+/).map(x=>x.trim()).filter(Boolean).slice(0,12);await request('/config',{coreInterestTopics:JSON.stringify(topics)});await renderInterests();message('核心兴趣已保存；后天兴趣不会覆盖它们')}));
  $('emotion-reset').addEventListener('click',()=>run(async()=>{if(!await confirmAction({title:'请确认操作',description:'把当前模拟情绪重置为平稳？历史变化会保留。'}))return;await request('/emotion-state',{action:'reset'});await renderEmotion();await renderLifeTimeline();message('当前情绪已重置为平稳')}));
  $('emotion-recall-unlimited').addEventListener('change',()=>{$('emotion-recall-daily').disabled=$('emotion-recall-unlimited').checked});
  $('emotion-recall-save').addEventListener('click',()=>run(async()=>{
    const body={emotionRecallEnabled:$('emotion-recall-enabled').checked,emotionRecallMainEnabled:$('emotion-recall-main').checked,emotionRecallDmEnabled:$('emotion-recall-dm').checked,emotionRecallUnlimited:$('emotion-recall-unlimited').checked,
      emotionRecallDailyLimit:boundedInt('emotion-recall-daily',0,Number.MAX_SAFE_INTEGER,'每日分享上限'),emotionRecallCooldownHours:boundedInt('emotion-recall-cooldown',1,48,'评估间隔'),
      emotionRecallCandidateLimit:boundedInt('emotion-recall-candidates',1,100,'候选回忆条数'),emotionRecallHistoryLimit:boundedInt('emotion-recall-history',20,1000,'历史检索条数'),emotionRecallRecentDays:boundedInt('emotion-recall-recent-days',1,30,'事件回看天数'),emotionRecallMinAgeDays:boundedInt('emotion-recall-old-days',1,365,'旧记忆最短年龄'),emotionRecallEmotionMinIntensity:boundedInt('emotion-recall-min-intensity',1,100,'情绪最低强度'),emotionRecallEmotionMaxAgeHours:boundedInt('emotion-recall-emotion-hours',1,72,'情绪有效期'),
      emotionRecallStartHour:boundedInt('emotion-recall-start',0,23,'开始小时'),emotionRecallEndHour:boundedInt('emotion-recall-end',1,24,'结束小时')};
    if(body.emotionRecallEnabled&&body.emotionRecallUnlimited&&!await confirmAction({title:'请确认操作',description:'你选择了「不限每天发送次数」。每次仍需满足冷却、情绪、证据和授权，但可能增加模型调用或通知。确定要保存吗？'}))return;
    if(body.emotionRecallEnabled&&body.emotionRecallDmEnabled&&!await confirmAction({title:'请确认操作',description:'已确认你在「社交互动」名册中勾选的唯一授权主人 UID 正确？开启后大肥鱼可在符合条件时自主发送真实 B站私信，无需逐条确认。'}))return;
    await request('/config',body);await renderEmotion();message('情绪回忆与两个发送渠道的授权设置已保存');
  }));
  $('emotion-recall-preview').addEventListener('click',()=>run(async()=>{const r=await request('/emotion-recall',{action:'preview'});$('emotion-recall-status').textContent=r.decision?.action==='share'?`试运行建议：向 ${r.decision.channel==='main'?'主 Session':'主人 B站私信'} 分享旧记忆 ${r.decision.memoryId}（未发送）`:r.analyzed?'只做内部情绪分析（未发送）：'+(r.insight||'大肥鱼选择保持沉默'):r.skipped?'本次未进入分析：'+r.skipped:'本次决定保持沉默（未发送）';message('评估完成，没有向任何渠道发送消息')}));
  // Timeline DOM lives under life-agent; it must not depend on visiting the memory tab.
  let lifeNowTimelineLoaded=false;
  let lifeNowTimelinePending=null;
  const loadLifeNowTimeline=({background=false}={},pageScope=null)=>{pageScope?.check();
    if(lifeNowTimelinePending)return lifeNowTimelinePending;
    const status=$('life-timeline-summary'),target=$('life-timeline-list');
    if(!lifeNowTimelineLoaded&&!lifeTimelineFirstRead){
      if(status)status.textContent='正在读取已保存的真实生活记录…';
      if(target)target.replaceChildren(info('正在加载时间线…'));
    }
    const pending=renderLifeTimeline({background},pageScope),epoch=lifeTimelineRequestEpoch;
    lifeNowTimelinePending=pending.then(result=>{pageScope?.check();if(result!==false&&epoch===lifeTimelineRequestEpoch)lifeNowTimelineLoaded=true}).catch(e=>{pageScope?.check();
      if(epoch!==lifeTimelineRequestEpoch)return;
      lifeNowTimelineLoaded=false;
      if(status)status.textContent='时间线读取失败，将随行动树自动重试。';
      if(target&&!lifeTimelineFirstRead)target.replaceChildren(info('读取失败：'+String(e?.message||e).slice(0,110)));
      const indicator=$('life-timeline-update-state');if(indicator){indicator.textContent='状态待同步 · 自动重试';indicator.dataset.state='reconnecting';}
      throw e;
    }).finally(()=>{lifeNowTimelinePending=null});
    return lifeNowTimelinePending;
  };
  // The timeline is always visible directly beneath the decision tree.

  $('life-timeline-days').addEventListener('change',()=>run(async()=>{lifeNowTimelineLoaded=false;await renderLifeTimeline()}));$('friend-relationships-refresh').addEventListener('click',()=>run(()=>loadFriendRelationships()));
  $('friend-relationships-more').addEventListener('click',()=>run(()=>loadFriendRelationships({more:true})));
  $('friend-relationships-query').addEventListener('keydown',event=>{if(event.key==='Enter'){event.preventDefault();run(()=>loadFriendRelationships())}});
  const todoTypeNames={watch_video:'看看视频',like_video:'点赞视频',inspect_my_space:'看看自己的空间投稿',inspect_creator_videos:'看看 UP 主投稿',search_videos:'搜索视频',check_notifications:'检查 B站通知',collect_video:'收藏视频',follow_creator:'关注 UP 主'};
  const todoStatusNames={open:'待处理',deferred:'稍后处理',running:'执行中',done:'已完成',dismissed:'已忽略',uncertain:'结果待核实',blocked:'受权限限制'};
  let ownerTodoFilter='active',lastOwnerTodos=null,todoPageCursor='',todoPageTrail=[],todoNextCursor=null,selectedTodoRoot='';
  const activeTodoStatuses=new Set(['open','deferred','running','uncertain','blocked']);
  const showTodoFilter=(filter)=>{
    ownerTodoFilter=filter;
    for(const value of ['active','all','finished']){
      const el=$('owner-todo-filter-'+value);
      el.classList.toggle('is-selected',value===filter);
      el.setAttribute('aria-pressed',String(value===filter));
    }
  };
  const renderTodoList=(data)=>{
    const target=$('owner-todo-list');target.replaceChildren();
    const all=data.items||[];
    const pending=all.filter(r=>activeTodoStatuses.has(r.status));
    const finished=all.filter(r=>!activeTodoStatuses.has(r.status));
    const counts=data.page?.counts||{};
    const countItems=[['待考虑',counts.open===undefined?pending.filter(r=>r.status==='open'||r.status==='blocked').length:counts.open],['稍后再看',counts.deferred??pending.filter(r=>r.status==='deferred').length],['待核实',counts.uncertain??pending.filter(r=>r.status==='uncertain').length],['已结束',counts.finished??finished.length]];
    const overview=$('owner-todo-overview');overview.replaceChildren();
    for(const [name,value] of countItems){const tile=node('div','','todo-count');add(tile,node('strong',String(value)),node('span',name));overview.appendChild(tile)}
    const rows=(data.page?all:ownerTodoFilter==='active'?pending:ownerTodoFilter==='finished'?finished:all)
      .slice().sort((a,b)=>{
        const priority={uncertain:0,open:1,blocked:2,deferred:3,running:4,done:5,dismissed:6};
        const diff=ownerTodoFilter==='all'?(priority[a.status]??9)-(priority[b.status]??9):0;
        return diff||String(b.createdAt||b.updatedAt||'').localeCompare(String(a.createdAt||a.updatedAt||''));
      });
    $('owner-todo-status').textContent=`● ${counts.active??pending.length} 件进行中 · ${counts.finished??finished.length} 件已结束`;
    $('owner-todo-status').classList.toggle('paused',(counts.active??pending.length)===0);

    // The cursor page may contain children without their (completed) parent.
    // Resolve root titles and siblings from the existing read-only status snapshot;
    // never infer relationships from a shared UID or a similar video title.
    const catalog=[...(data.allItems||[]),...all];
    const todoById=new Map(catalog.map(row=>[String(row.id),row]));
    const parentId=row=>String(row.parentTodoId||'')||
      (String(row.sourceKey||'').match(/^(?:owner-ai-watch|social-ai-watch|explore-watch):([0-9a-f-]{36}):BV[0-9A-Za-z]{10}$/i)?.[1]||'');
    const groups=new Map();
    for(const row of rows){
      const root=parentId(row)||String(row.id);
      if(!groups.has(root))groups.set(root,{id:root,parent:todoById.get(root)||null,visible:[]});
      groups.get(root).visible.push(row);
    }
    if(!groups.size){
      const empty=node('div','','todo-empty');
      empty.textContent=ownerTodoFilter==='finished'?'还没有已结束的事情。':ownerTodoFilter==='active'?'当前没有待考虑的事情。鱼鱼有空时可以再接受新的推荐。':'还没有待办。可通过主 Session 交代，或在下方手动添加。';
      target.appendChild(empty);return;
    }
    if(!groups.has(selectedTodoRoot))selectedTodoRoot=groups.keys().next().value;
    const layout=node('div','','todo-parent-child-layout');
    const parents=node('nav','','todo-parent-pane');parents.setAttribute('aria-label','父待办');
    const children=node('section','','todo-child-pane');children.setAttribute('aria-label','选中父待办与子待办');
    add(parents,node('strong','父待办 / 原始请求','todo-column-heading'));
    add(children,node('strong','关联子待办与执行记录','todo-column-heading'));
    const groupRows=group=>catalog.filter(row=>parentId(row)===group.id);
    for(const group of groups.values()){
      const root=group.parent||group.visible[0];
      const siblings=groupRows(group);
      const done=siblings.filter(row=>row.status==='done').length;
      const choice=btn((root?.title||root?.topic||'原始请求')+' · '+(todoStatusNames[root?.status]||root?.status||'待查看')+(siblings.length?' · 子任务 '+done+'/'+siblings.length:''),()=>{
        selectedTodoRoot=group.id;renderTodoList(data)
      });
      choice.classList.add('todo-parent-choice');choice.setAttribute('aria-pressed',String(selectedTodoRoot===group.id));
      parents.appendChild(choice);
    }
    const selected=groups.get(selectedTodoRoot),selectedParent=selected.parent;
    const siblings=groupRows(selected);
    const detailRows=[...(selectedParent?[selectedParent]:[]),...siblings];
    if(!detailRows.length)detailRows.push(...selected.visible);
    // A fallback for legacy tasks with absent original parent: show their actual
    // recorded child row without inventing what the owner said.
    if(!selectedParent&&siblings.length)children.appendChild(info('父待办不在最近记录中；下方显示已核实的子待办。'));
    for(const row of detailRows){
      const card=node('article','','record todo-item');card.dataset.status=row.status||'open';
      const head=node('div','','title-line');add(head,node('strong',row.title||todoTypeNames[row.type]||row.type),node('span',todoStatusNames[row.status]||row.status,'pill '+(row.status==='done'?'approved':row.status==='dismissed'?'rejected':row.status==='uncertain'?'rejected':'pending')));
      const sourceLabel=row.origin?.kind==='bilibili-comment'||['friend','stranger'].includes(row.origin?.kind)||row.origin?.kind==='owner'&&row.origin?.messageId?'来自评论互动':row.source==='recommendation'?'来自 B站用户推荐':row.origin?.kind==='owner-dm'?'来自主人私信':'来自主 Session / 手动安排';
      add(card,head,info(`${todoTypeNames[row.type]||row.type} · ${sourceLabel}${row.bvid?' · '+row.bvid:''}${row.uid?' · UID '+row.uid:''}${row.topic?' · '+row.topic:''}`));
      if(row.origin?.kind==='bilibili-dm'){
        const sender=row.origin.senderName||'UID '+(row.origin.uid||'未知');
        add(card,info('来自 B站私信 · '+sender+(row.origin.at?' · '+new Date(row.origin.at).toLocaleString('zh-CN',{hour12:false}):'')));
        if(row.origin.quotedText){const details=node('details'),summary=node('summary','查看原始推荐内容');add(details,summary,node('blockquote',row.origin.quotedText,'todo-origin-quote'));add(card,details)}
        if(row.origin.messageId)add(card,info('原消息 ID：'+row.origin.messageId));
      } else if(row.origin?.kind==='owner-dm'){
        add(card,info('来源：已验证主人 UID 的 B站私信（只读任务）'+(row.origin.at?' · '+new Date(row.origin.at).toLocaleString('zh-CN',{hour12:false}):'')));
        if(row.origin.quotedText){const details=node('details');add(details,node('summary','查看主人原话'),node('blockquote',row.origin.quotedText,'todo-origin-quote'));add(card,details)}
      } else if(row.origin?.kind==='owner-session'){
        add(card,info('来源：主人在主 Session 安排'+(row.origin.at?' · '+new Date(row.origin.at).toLocaleString('zh-CN',{hour12:false}):'')));
        if(row.origin.quotedText){const details=node('details');add(details,node('summary','查看主人原话'),node('blockquote',row.origin.quotedText,'todo-origin-quote'));add(card,details)}
      } else if(row.origin?.kind==='owner')add(card,info('来源：主人在管理中心添加'));
      if(!row.restoredHistory&&row.planningHint&&['open','deferred'].includes(row.status)){
        const h=row.planningHint;
        const relation=Number(h.relationshipContribution||0),base=Number(h.identityContribution||0),recent=Number(h.recencyContribution||0),wait=Number(h.waitingContribution||0);
        const box=node('details','','todo-planning-hint');
        add(box,node('summary',`💞 关系与待办优先参考 · ${h.priorityHint} 分（熟悉度贡献 +${relation}）`));
        const explanation=node('div','','todo-score-breakdown');
        for(const [label,value] of [['关系熟悉度',`+${relation}（${h.relationshipScore||0}/100 · ${h.relationshipStage||'new'}）`],['身份起点',`+${base}`],['近期程度',`+${recent}`],['等待补偿',`+${wait}`]]){
          const chip=node('span',label+' '+value,'todo-score-chip');explanation.appendChild(chip)
        }
        add(box,explanation,info('这只是候选展示与自主考虑顺序的参考。鱼鱼仍能拒绝、延期或保持沉默；关系不授予操作权限。'));
        card.appendChild(box)
      }
      if(row.note)add(card,info(row.note));
      if(row.dueAt&&row.status==='deferred')add(card,info('计划再考虑：'+new Date(row.dueAt).toLocaleString('zh-CN',{hour12:false})));
      if(row.resultSummary)add(card,info('上次结果：'+row.resultSummary));
      if(row.lastError)add(card,info('最近错误：'+row.lastError));
      const actions=node('div','','actions');
      if(row.restoredHistory===true)add(card,info('恢复的历史待办 · 仅供查阅，保留当时状态；不会自动执行或回访。'))
      else if(['open','deferred'].includes(row.status)){
        add(actions,btn('明天再看',async()=>{await request('/owner-todos',{action:'update',id:row.id,change:'defer',hours:24});await loadOwnerTodos()}),btn('不再考虑',async()=>{await request('/owner-todos',{action:'update',id:row.id,change:'dismiss'});await loadOwnerTodos()},'danger'));
      } else if(row.status==='blocked')add(actions,btn('确认后重新打开',async()=>{if(!await confirmAction({title:'请确认操作',description:'上次只读执行中断，确认重新开始？'}))return;await request('/owner-todos',{action:'update',id:row.id,change:'reopen'});await loadOwnerTodos()}));
      else if(row.status==='uncertain') add(actions,btn('重新打开（先核实）',async()=>{if(!await confirmAction({title:'请确认操作',description:'请先核实 B站实际状态。确认后重新打开，避免重复点赞/收藏/关注。继续？'}))return;await request('/owner-todos',{action:'update',id:row.id,change:'reopen'});await loadOwnerTodos()}));
      if(Array.isArray(row.history)&&row.history.length){const details=node('details'),summary=node('summary','查看状态变化');add(details,summary);for(const h of row.history.slice(-6))add(details,info(`${h.at?new Date(h.at).toLocaleString('zh-CN',{hour12:false}):'未知时间'} · ${todoStatusNames[h.from]||h.from||'已接收'} → ${todoStatusNames[h.to]||h.to||''}${h.reason?' · '+h.reason:''}`));add(card,details)}
      if(actions.children.length)add(card,actions);
      children.appendChild(card);
    }
    add(layout,parents,children);target.appendChild(layout);
  };
  const refreshLifeDecisionMeter=async({background=false}={},pageScope=null)=>{pageScope?.check();
    const label=$('life-decision-usage'),progress=$('life-decision-progress'),detail=$('life-decision-next');
    try{
      const [v2,planner,usage]=await Promise.all([request('/life-agent/settings-v2',undefined,{background,pageScope}),request('/autonomous-planner',undefined,{background,pageScope}),request('/model-invocations',undefined,{background,pageScope}).catch(()=>null)]);
      pageScope?.check();
      const d=usage?.daily;
      $('life-decision-records').textContent=d?.available?'今日留存调用记录 '+d.total+' 条（行为决策路线 '+d.behaviorDecision+'；私信互动 '+d.dm+'；评论互动 '+d.comment+'；其他互动 '+d.otherInteraction+'；专业路线 '+d.professional+'）。其中社交决策流程 '+d.socialDecision+'；表达复核 '+d.expressionReview+'；未标记用途的互动 '+d.untypedInteraction+'。完成 '+d.completed+'，失败 '+d.failed+'（未获路线 '+d.notAdmitted+'；历史或未标记准入 '+d.admissionUnknown+'）。不与预约相加，不代表每条都是独立意愿或完整计费记录。':'今日实际调用记录暂不可核验';
      const budget=Math.max(0,Math.min(288,Number(v2.settings?.budget?.dailyLimit)||0));
      const used=Math.max(0,Number(planner.lifeRuns)||0),global=Math.max(0,Number(planner.runs)||0),willingness=Math.max(0,Number(planner.willingnessRuns)||0);
      label.textContent=used+' / '+budget;
      for(const [id,key] of [['behavior','behaviorDecision'],['dm','dm'],['comment','comment'],['professional','professional']])$('life-call-'+id).textContent=d?.available?String(d[key]??'—'):'—';
      $('life-call-result').textContent=d?.available?'调用 '+d.total+' · 失败 '+d.failed:'调用记录不可用';
      $('life-decision-social').textContent=(planner.socialRuns??'未知')+' / '+(planner.socialDailyLimit??'未知');
      $('life-decision-social-progress').value=Number(planner.socialDailyLimit)>0?Math.min(100,Number(planner.socialRuns||0)/Number(planner.socialDailyLimit)*100):0;
      $('life-decision-willingness').textContent=willingness+' 次';
      $('life-decision-total').textContent='普通生活与社交预约合计 '+global+' / '+(planner.dailyGlobalLimit??'未知')+' 次；不是全部模型调用次数';
      progress.value=budget?Math.min(100,used/budget*100):0;
      const pulse=planner.schedulerPulse||{},active=planner.running===true&&planner.lifeAgentMode!=='off';
      const expected=planner.masterEnabled===true&&planner.plannerEnabled===true&&planner.lifeAgentMode!=='off';
      const lease=planner.runLease||{},leaseBlocked=lease.held&&lease.needsReview;
      const state=leaseBlocked?'⚠️ Life 上次运行未正常结束：调度锁待安全复核':expected&&!planner.running?'⚠️ Life 调度定时器已停止':!active?'调度未运行／已暂停':pulse.stale?'⚠️ 调度心跳超过 150 秒：可能停滞':
        pulse.lastCheckAt?'调度心跳正常（不代表已经调用模型）':'调度已启用，尚未观察到首次心跳';
      const next=planner.nextDecisionAt?formatLocalTime(new Date(planner.nextDecisionAt).toISOString()):'尚未安排';
      $('life-decision-state').textContent=state;
      $('life-decision-next-short').textContent='下次考虑：'+next;
      const skips={'account-not-ready':'等待 B站账号确认、重启或权限复核（不调用模型）',cooldown:'等待考虑冷却',quota:'今日 Life 额度已用尽','global-quota':'共享模型额度已用尽',
        'model-backoff':'模型错误后退避','outside-hours':'当前不在活动时段','nothing-to-do':'本轮无可考虑候选',
        'life-exploration-cooldown':'探索契机在冷却期','planner-already-running':'上次决策仍在执行／锁未释放','planner-lock-review-required':'调度锁异常，自动恢复未通过安全校验','planner-recovery-in-progress':'正在处理上次异常退出的调度锁','planner-recovery-guard-orphaned':'上次锁恢复再次中断，已停止自动处理并保留证据','planner-recovery-guard-review-required':'恢复锁内容不完整，需要安全检查',disabled:'调度已关闭','life-paused':'生活已暂停'};
      const episodeReason=planner.lifeEpisodeStatus?.reason||'';
      const episodeNote=episodeReason==='account-not-ready'
        ?' · 当前账号尚未完成核验，Life Episode 历史暂不可读；调度次数与心跳独立可用'
        :episodeReason&&episodeReason!=='ready'
          ?' · Life Episode 附加诊断暂不可读（'+episodeReason+'）；不影响上方调度次数'
          :'';
      detail.textContent=state+' · 最近检查 '+(pulse.lastCheckAt?formatLocalTime(new Date(pulse.lastCheckAt).toISOString()):'尚无')+
        ' · 下次预计 '+next+'（'+(planner.nextDecisionReason||'未安排')+'）'+
        ' · 最近跳过 '+(skips[pulse.lastSkipReason]||pulse.lastSkipReason||'没有记录')+
        (lease.autoRecovery?.count?' · 已自动恢复异常退出的调度锁 '+lease.autoRecovery.count+' 次':'')+
        (lease.autoRecovery?.lastError?' · ⚠️ 锁恢复未通过校验 '+lease.autoRecovery.lastError:'')+
        (pulse.lastErrorCode?' · ⚠️ 最近模型／调度错误 '+String(pulse.lastErrorCode).slice(0,80):'')+
        episodeNote+
        (pulse.stale?'。若断网后仍超过数分钟无新心跳，请检查插件进程／重载状态；不会凭空补记决策。':'。没有新决策不必然是故障。');
    }catch(e){pageScope?.check();label.textContent='无法读取模型预约';for(const id of ['life-decision-social','life-decision-willingness','life-decision-total','life-decision-records'])$(id).textContent='暂不可核验';detail.textContent='⚠️ 当前无法核验调度状态：'+String(e?.message||e).slice(0,100);progress.value=0;$('life-decision-social-progress').value=0;for(const id of ['behavior','dm','comment','professional'])$('life-call-'+id).textContent='—';$('life-decision-state').textContent='状态不可用';$('life-decision-next-short').textContent='下次考虑：—';$('life-call-result').textContent='调用记录不可用';}
  };
  $('life-decision-refresh').addEventListener('click',()=>run(refreshLifeDecisionMeter));
  let lifeHoursSaved=[{startHour:9,endHour:23}];
  const readLifeHours=()=>{
    const count=Number($('life-hours-count').value),windows=[];
    for(let i=1;i<=count;i++){
      const a=$(i===1?'life-v2-start':'life-hours-start-'+i),b=$(i===1?'life-v2-end':'life-hours-end-'+i);
      windows.push({startHour:a.value===''?null:Number(a.value),endHour:b.value===''?null:Number(b.value)});
    }
    return windows;
  };
  const paintLifeHours=()=>{
    const windows=readLifeHours(),hour=n=>String(n).padStart(2,'0')+':00';
    const first=windows[0];$('life-hours-start-value').textContent=hour(first.startHour);$('life-hours-end-value').textContent=hour(first.endHour);
    for(const i of [2,3]){ $('life-hours-row-'+i).hidden=windows.length<i; $('life-hours-start-value-'+i).textContent=hour(Number($('life-hours-start-'+i).value));$('life-hours-end-value-'+i).textContent=hour(Number($('life-hours-end-'+i).value)); }
    const hours=Array(24).fill(false);let valid=true;
    for(const {startHour:a,endHour:b} of windows){
      if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||a>23||b<1||b>24||a===b){valid=false;continue}
      for(let h=0;h<24;h++)if(a<b?h>=a&&h<b:h>=a||h<b){if(hours[h])valid=false;hours[h]=true}
    }
    const display=windows.map(({startHour:a,endHour:b})=>Number.isInteger(a)&&Number.isInteger(b)?hour(a)+'–'+hour(b)+(a>b?' 跨午夜':''):'待填写').join(' · ');
    $('life-hours-display').textContent=display;
    $('life-hours-timeline').setAttribute('aria-label','活动时段：'+display);
    const stops=hours.map((on,i)=>`${on?'#51a78f':'#d5e3e7'} ${i/24*100}% ${(i+1)/24*100}%`).join(',');
    $('life-hours-timeline').style.background=`linear-gradient(90deg,${stops})`;
    const dirty=JSON.stringify(windows)!==JSON.stringify(lifeHoursSaved);
    $('life-hours-pending').classList.toggle('is-dirty',dirty||!valid);
    $('life-hours-pending').textContent=!valid?'请填写有效且互不重叠的整点时段':dirty?'时段尚未保存 · 点击下方「保存生活设置」':'活动时段已同步 · 调整后需保存';
    for(const btn of document.querySelectorAll('[data-life-hours]'))btn.setAttribute('aria-pressed',String(windows.length===1&&btn.dataset.lifeHours===`${first.startHour},${first.endHour}`));
    return valid;
  };
  const loadLifeHours=windows=>{
    const valid=Array.isArray(windows)&&windows.length>=1&&windows.length<=3;
    const rows=valid?windows:[];
    $('life-hours-count').value=String(rows.length||1);
    for(let i=1;i<=3;i++){
      const a=$(i===1?'life-v2-start':'life-hours-start-'+i),b=$(i===1?'life-v2-end':'life-hours-end-'+i);
      if(rows[i-1]||i>1){a.value=rows[i-1]?.startHour??(i===2?2:5);b.value=rows[i-1]?.endHour??(i===2?3:6);}
    }
    lifeHoursSaved=rows;paintLifeHours();
    if(!valid)$('life-hours-pending').textContent='已保存的时段无法核验，请重新设置并保存';
  };
  // Presets are applied only after an intentional choice, never on settings load.
  let lifePaceExplicitlySelected=false;
  const loadUnifiedLifeSettings=async(pageScope=null)=>{pageScope?.check();
    // Phase 6: an independent, versioned facade over the SAME config.
      // A failed read never hides existing TODOs or changes any permission.
      try{
        const v2=await request('/life-agent/settings-v2',undefined, {pageScope});const settings=v2.settings||{};
        $('life-v2-mode').value=settings.mode||'off';
        syncLifeChoiceCards();
        const paceSelect=$('life-v2-pace');
        for(const opt of [...paceSelect.options])if(opt.dataset.legacySelected==='true')opt.remove();
        const savedPace=settings.pace||'custom';
        if(![...paceSelect.options].some(opt=>opt.value===savedPace)){
          const legacy=document.createElement('option');legacy.value=savedPace;
          legacy.textContent='保留当前历史设置（未更改）';legacy.dataset.legacySelected='true';
          paceSelect.appendChild(legacy);
        }
        paceSelect.value=savedPace;lifePaceExplicitlySelected=false;syncLifeChoiceCards();
        $('life-legacy-pace-note').hidden=!savedPace.startsWith('legacy-');
        $('life-v2-mode').dataset.revision=settings.revision||'';
        const budget=settings.budget||{};
        for(const [id,value] of [['life-v2-minutes',budget.minutes??15],['life-v2-limit',budget.dailyLimit??200],
          ['life-v2-start',budget.startHour??9],['life-v2-end',budget.endHour??23],
          ['life-v2-video-min-interval',budget.videoAgentMinIntervalMinutes??20],
          ['life-v2-video-read-target',budget.videoAgentReadTargetPerRound??5],
          ['life-v2-video-pick-target',budget.videoAgentPickTargetPerRound??5]])$(id).value=String(value);
        loadLifeHours(budget.windows??[{startHour:budget.startHour??9,endHour:budget.endHour??23}]);
        $('life-settings-advanced').open=settings.pace==='custom';
        void loadRuntimeControls();const names={off:'暂停',shadow:'观察',active:'自主生活'};
        const driver=settings.driverOwnership?.videoWakeOwner==='life-agent'?'Life Agent':'暂无自动视频驱动';
        void refreshLifeDecisionMeter(undefined,pageScope).catch(e=>{/* optional refresh; visible retry remains available */});
        $('life-v2-status').textContent=`已保存：${names[settings.mode]||'暂停'} · 活跃程度 ${(settings.pace?.startsWith('legacy-')?'历史设置':({quiet:'安静',natural:'自然',lively:'活跃',custom:'自定义'})[settings.pace]||'自定义')}。`+(settings.mode==='off'&&settings.plannerEnabled?'当前仍检测到历史调度，请再次保存「暂停」使其停止。':'社交回复仍遵循单独的授权设置。');
        try{
          const sharing=await request('/social-intentions',undefined, {pageScope});
          const shares=(sharing.items||[]).filter(x=>x.type==='interest-share');
          $('life-link-sharing').textContent=(sharing.paused?'暂不可主动推荐':'按已授权朋友与兴趣筛选')+' · 最近草稿 '+shares.filter(x=>x.status==='draft').length+' 条 / 已发 '+shares.filter(x=>x.status==='sent').length+' 条；仍是独立受限发送链路。';
        }catch{pageScope?.check();$('life-link-sharing').textContent='视频分享状态暂不可用；不代表已获得发送授权';}

      }catch(e){pageScope?.check();$('life-v2-status').textContent='统一生活设置读取失败：'+String(e?.message||e).slice(0,90)}
  };
  const loadOwnerTodos=async({reset=false,background=false}={},pageScope=null)=>{pageScope?.check();
    if(reset){todoPageCursor='';todoPageTrail=[]}
    const data=await request('/owner-todos',undefined,{background,pageScope});
    const page=await request('/owner-todos/page?filter='+encodeURIComponent(ownerTodoFilter)+'&limit=20'+(todoPageCursor?'&cursor='+encodeURIComponent(todoPageCursor):''),undefined,{background,pageScope});
    const intake=(data.socialTodoIntakeRecent||[]).slice(-5).reverse();
    const intakeNames={created:'已建立待办',duplicate:'重复消息未重复建待办','partial-created':'部分入队，另有候选未通过核验','model-revised':'已由模型自行修订回复','suppressed-unverified':'承诺或事实未获核实，已停止外发','model-revision-failed':'模型修订失败，未使用程序代写','no-proposal':'AI 未提出待办','model-defer':'鱼鱼决定延期','model-refuse':'鱼鱼决定拒绝','topic-not-grounded-in-user-evidence':'候选主题缺少用户证据','evidence-not-in-current-user-message':'AI 引用的消息证据未通过','missing-ai-candidate':'AI 接受但未提供候选','unverified-event':'原消息未通过来源/时间校验','willingness-defer':'自主意愿延期','willingness-denied':'自主意愿未通过'};
    $('owner-todo-intake-status').textContent=intake.length?'最近社交 AI 待办判断（仅本次运行）：'+intake.map(x=>`${x.channel==='comment'?'评论':'私信'} ${intakeNames[x.outcome]||x.outcome}`).join('；'):'社交 AI 待办识别：本次运行尚无判断记录；未开启或被额度拦截的消息不会进入 AI。';
    data.allItems=data.items;data.items=page.items;data.page=page;lastOwnerTodos=data;todoNextCursor=page.nextCursor;renderUnifiedLifePlans();
    $('owner-todo-prev').disabled=todoPageTrail.length===0; $('owner-todo-next').disabled=!todoNextCursor;
    $('owner-todo-page-info').textContent=`第 ${todoPageTrail.length+1} 页 · 共 ${page.total} 件`;
    $('owner-todo-completion-followup').value=data.config?.completionFollowup?'true':'false';
    $('social-todo-completion-followup').value=data.config?.socialCompletionFollowup?'true':'false';
    for(const [id,value] of [
      ['owner-todo-followup-cooldown',data.config?.followupCooldownMinutes??60],
      ['owner-todo-followup-daily-limit',data.config?.followupDailyLimit??12],
      ['owner-todo-followup-min-interval',data.config?.followupMinIntervalMinutes??5],
      ['owner-todo-followup-poll',data.config?.followupPollMinutes??2],
      ['owner-todo-followup-quiet-start',data.config?.followupQuietStartHour??22],
      ['owner-todo-followup-quiet-end',data.config?.followupQuietEndHour??9]])$(id).value=String(value);
    $('owner-todo-followup-quiet-enabled').value=data.config?.followupQuietEnabled!==false?'true':'false';
    $('owner-todo-followup-status').textContent=`待回访：${data.followup?.pending??0} 条 · 检查间隔：${data.config?.followupPollMinutes??2} 分钟 · 下次检查：${data.config?.followupNextAt?formatLocalTime(new Date(data.config.followupNextAt).toISOString()):'暂未安排'} · 最近检查：${data.followup?.lastCheck?.at?formatLocalTime(new Date(data.followup.lastCheck.at).toISOString())+' · ':''}${data.followup?.lastCheck?.reason||'尚未检查'}`;
    $('owner-todo-followup-detail').replaceChildren(...(data.followup?.recent||[]).slice(-8).reverse().map(row=>{
      const line=node('p');
      const source=row.parentTitle||row.topic||'尚未找到对应父待办';
      const ids=row.groupRoot||row.taskId||'';
      const state=row.status==='pending'?'待鱼鱼自主决定':row.status==='sent'?'已收到平台发送回执':row.status==='merged'?'已并入父请求':row.status==='uncertain'?'发送结果不确定，禁止重发':row.status;
      const why=row.nextEligibleAt&&row.nextEligibleAt>Date.now()?'本轮未到重新考虑时间（点检查不会跳过延期）':row.lastCheckReason||row.reason||'';
      const decisionNote=row.lastDecisionMode==='debug'?' · 最近一次手动重新考虑 '+({reply:'愿意回访',defer:'延期',skip:'保持沉默','reply-without-grounded-text':'没有可发送的可靠文字'}[row.lastDecision]||row.lastDecision)+(row.lastModelInvoked===false?'（模型未成功调用）':''):'';
      line.textContent=`来自待办「${source}」${ids?'（'+ids.slice(0,8)+'）':''} · ${row.uid||'未知UID'} · ${row.channel==='comment'?'原评论':'私信'} · ${state}${row.groupTotal?' · 子待办已完成 '+(row.groupDone||0)+'/'+row.groupTotal:''} · ${why}${row.nextEligibleAt?' · 预计重新考虑 '+formatLocalTime(new Date(row.nextEligibleAt).toISOString()):''} · ${row.eligibility||''}${decisionNote}`;
      if(row.status==='pending'&&row.key){
        const reconsiderButton=btn('重新考虑此条（忽略延期）',async()=>{
          if(!await confirmAction({title:'请确认操作',description:'仅针对待办「'+source+'」询问鱼鱼一次（可能直接发送）；忽略自主延期时间，但仍检查权限、限额、夜间静默、去重和回执。可能产生模型费用。继续？'}))return;
          const result=await request('/owner-todos/followup',{action:'debug-reconsider',key:row.key});
          await loadOwnerTodos();message(followupReconsiderMessage(result));
        });line.appendChild(reconsiderButton);
      }
      if(row.manualRetryable&&row.key){
        const retry=btn('复核后重新考虑（不会立即发送）',async()=>{
          if(!await confirmAction({title:'请确认操作',description:'这条记录曾因旧私信开关误拦截。仅在确认原私信和任务来源无误时继续；鱼鱼仍可选择不发。确定重新考虑？'}))return;
          const result=await request('/owner-todos/followup',{action:'retry',key:row.key});
          await loadOwnerTodos();message(result.note||'已重新排入待考虑队列');
        });line.appendChild(retry)
      }
      return line
    }));
    try{
      const sched=await request('/autonomous-planner',undefined, {pageScope});
      const life=sched.lifeEvents||{};
      const readiness=sched.experienceReadiness||{};
      const blockNames={
        'master-off':'生活总开关关闭','planner-off':'自主调度开关关闭','not-life-mode':'当前为传统模式',
        'shadow-no-video':'历史观察模式不允许自动启动真实视频 Agent',
        'model-quota':'每日自主模型决策额度不足','planner-run-lease-held':'Life 决策正在进行或异常中断，需查看运行租约','event-ledger-unavailable':'当前账号生活事件账本不可用',
        'no-video-capability':'原视频 Agent 当前不可委派（可能忙碌、账号或视频额度不允许）',
        'video-day-limit':'平台自身报告限制，不是 Life 每日轮次上限',
        'video-cooldown':`视频 Agent 启动间隔尚未结束（当前最短 ${readiness.videoCooldownMinutes??30} 分钟）`
      };
      $('life-readiness').textContent=readiness.mode
        ?`生活模式 ${readiness.mode} · 自主决策额度剩余 ${readiness.remainingDecisions}/${readiness.dailyDecisionLimit} · 当前可用的视频 Agent 能力 ${readiness.offeredVideoCapabilities||0} · 匿名待考虑事件 ${readiness.pendingEvents||0}。${readiness.videoDelegationEligible?'视频委派的初步门禁已通过，但是否启动仍由鱼鱼决定；需要有实际候选且模型成功选择。':'本轮不能通过 Life Agent 自动启动视频：'+(readiness.blockers||[]).map(x=>blockNames[x]||x).join('；')}`
        :'真实门禁状态不可用（请检查当前账号及调度日志）';
      const recentDelegations=(life.timeline||[]).filter(e=>e.result==='capability-launched');
      const rounds=Array.isArray(life.recentVideoRounds)?life.recentVideoRounds:[];
      const roundCounts={completed:rounds.filter(x=>x.state==='completed').length,failed:rounds.filter(x=>x.state==='failed').length,
        interrupted:rounds.filter(x=>['interrupted','unverified-interruption'].includes(x.state)).length,
        running:rounds.filter(x=>x.state==='started').length};
      const lastRound=rounds[0];
      const roundStatus=lastRound?`最近一轮（${new Date(lastRound.startedAt).toLocaleString()}）：${{
        completed:'进程正常结束',failed:'进程失败退出',interrupted:'进程异常中断',
        'unverified-interruption':'旧进程是否结束未能确认',started:'尚在运行或等待退出回执'}[lastRound.state]||'待核查'}${lastRound.state==='failed'&&Number.isSafeInteger(lastRound.exitCode)?`（退出码 ${lastRound.exitCode}）`:''}${lastRound.state==='completed'?(lastRound.pickedCount===null?'，入选数未核实':`，原账本新增入选 ${lastRound.pickedCount} 条`):''}。`:'';
      const homePickedNote=Number.isSafeInteger(lastRound?.homePickedCount)
        ?`，其中真正入选的首页视频 ${lastRound.homePickedCount} 条`
        :(lastRound?.state==='completed'&&lastRound?.homeRead==='candidates'?'，首页来源入选数未核实':'');
      const hasHomeEvidence=lastRound&&(lastRound.entryMode==='home'||lastRound.homeRead!=='not-observed');
      const homeLabel=lastRound?.entryMode==='home'?'首页闲逛':'混合探索中的首页推荐';
      const homeState=hasHomeEvidence
        ?homeLabel+'：'+({candidates:`确实取得 ${lastRound.homeCandidates||0} 条真实首页候选${homePickedNote}`,empty:'已读取首页，但没有符合规则的候选',
          unavailable:'已尝试首页读取，接口不可用或失败','not-observed':'未观察到首页工具读取（不代表已浏览）'}[lastRound.homeRead]||'尚无首页读取证据')+'。'
        :'';
      const funnel=lastRound?.funnel;
      const funnelState=funnel?`本轮工具漏斗：目标内容 ${lastRound.readTarget??'未知'} / 择优 ${lastRound.pickTarget??'未知'}；候选 ${funnel.candidates??'未知'}、成功读取详情 ${funnel.metadataVerified}、取得字幕/非空评论等内容证据 ${funnel.contentRead}、工具入选 ${funnel.selected}；重复 ${funnel.duplicate}、热度不符 ${funnel.heatInsufficient}、详情失败 ${funnel.metadataFailed}、工具错误 ${funnel.toolErrors}、候选未取得内容证据 ${funnel.notDeepRead??'未知'}。不足目标的原因如未由 Agent 实际说明，应标记未知；这是资料读取回执，不等于完整观看，各项可能交叉。`: '本轮尚无可核验的工具漏斗；不能把缺失统计当成零阅读或主动忽略。';
      $('life-actual-proof').textContent=`本账号今日 Life Agent 委派原视频 Agent ${life.videoStartsToday||0} 次（Life 不额外设每日启动轮次上限，最短间隔 ${readiness.videoCooldownMinutes??30} 分钟）；近 7 天记录到委派 ${recentDelegations.length} 次。最近有真实子进程回执：正常结束 ${roundCounts.completed}、失败 ${roundCounts.failed}、中断/待核实 ${roundCounts.interrupted}、启动待结束 ${roundCounts.running}。${roundStatus}${homeState}${funnelState}委派和进程结束均不等于已看完或听过作品。${(life.videoStartsToday||0)===0&&!rounds.length?'目前还没有通过这条新路径启动视频的证据。':''}`;
      await loadUnifiedLifeSettings(pageScope);
      const wakeReasonNames={'base-interval':'基础考虑间隔','experience-followup':'新经历跟进','episode-due':'生活片段到期','model-retry':'模型故障退避重试','daily-quota-reset':'每日额度重置','allowed-hours':'等待允许活动时段','disabled':'调度未开启','daily-limit-zero':'每日模型额度为零','outside-allowed-hours':'当前不在允许活动时段','schedule-evidence-unavailable':'调度证据暂不可读'};
      const pulse=sched.schedulerPulse||{},heartbeat=pulse.lastCheckAt?new Date(pulse.lastCheckAt).toLocaleString():'尚无检查';
      const lastModel=pulse.lastModelTurnAt?new Date(pulse.lastModelTurnAt).toLocaleString():'尚无已记录的模型决策';
      const runLease=sched.runLease||{};
      const pulseText=`${runLease.held&&runLease.needsReview?'⚠️ 调度锁异常阻塞自动考虑 · ':''}${runLease.autoRecovery?.count?'已自动恢复异常退出的调度锁 '+runLease.autoRecovery.count+' 次 · ':''}Life 调度心跳：${heartbeat} · 累计检查 ${pulse.checks||0} 次 · 最近模型决策：${lastModel} · 最近跳过：${pulse.lastSkipReason||'暂无'}${pulse.stale?' · ⚠️ 调度心跳已超过 150 秒，可能停滞':''}${pulse.lastErrorCode?' · 最近错误：'+pulse.lastErrorCode:''}。`;
      $('autonomous-planner-next').textContent=pulseText+'\n'+ '预计下次自动决策：'+(sched.nextDecisionAt?formatLocalTime(new Date(sched.nextDecisionAt).toISOString()):'未安排（可能尚未开启或今日额度为零）')+' · 主导原因：'+(wakeReasonNames[sched.nextDecisionReason]||sched.nextDecisionReason||'未知')+'。本日普通生活模型预约 '+(sched.lifeRuns??'未知')+'/'+(data.config?.plannerDailyLimit??4)+' 次，社交只读快速关注 '+(sched.socialRuns||0)+'/'+(sched.socialDailyLimit??'未知')+' 次，总模型预约 '+(sched.runs||0)+'/'+(sched.dailyGlobalLimit??'未知')+' 次；社交由 Life 统一归属管理，迁移未完成时冻结外发；视频启动另有限制。只表示下一次检查机会，不保证执行。';
    }catch{pageScope?.check();$('autonomous-planner-next').textContent='预计下次自动决策：暂不可用';$('life-readiness').textContent='真实状态无法核查';$('life-actual-proof').textContent='真实委派结果无法核查'}
    renderTodoList(data);
  };
  for(const filter of ['active','all','finished'])$('owner-todo-filter-'+filter).addEventListener('click',()=>{
    showTodoFilter(filter);run(()=>loadOwnerTodos({reset:true}));
  });
  $('owner-todo-refresh').addEventListener('click',()=>run(()=>loadOwnerTodos({reset:true})));
  const followupReconsiderMessage=result=>{
    if(result.status==='sent')return '手动重新考虑结果：鱼鱼决定回访，平台确认发送成功';
    if(result.status==='uncertain')return '手动重新考虑结果：尝试发送，但回执不确定，禁止自动重试';
    if(result.decision==='skip')return '手动重新考虑结果：鱼鱼决定保持沉默，已结束这条回访';
    if(result.decision==='defer'||result.decision==='reply-without-grounded-text')return '手动重新考虑结果：'+(result.modelInvoked===false?'本轮未成功调用模型；':'已重新询问鱼鱼；')+(result.diagnosticReason||result.skipped||'鱼鱼选择稍后考虑');
    return '手动重新考虑结果：'+(result.skipped||result.error||'没有发送，查看对应待办的检查原因');
  };
  $('owner-todo-followup-reconsider').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'这会跳过延期时间，让鱼鱼重新决定一次；如果有多条待回访，请使用每条记录旁的「重新考虑」按钮指定对象。不是模拟测试：确认安全校验后可能真正发消息。继续？'}))return;
    const result=await request('/owner-todos/followup',{action:'debug-reconsider'});
    await loadOwnerTodos();message(followupReconsiderMessage(result));
  }));
  $('owner-todo-followup-check').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'立即执行一次回访检查：鱼鱼可能自主选择发送，仍受发送权限、限额和去重保护。继续？'}))return;
    const result=await request('/owner-todos/followup',{action:'check'});
    await loadOwnerTodos();message(result.status==='sent'?'平台已确认发送':result.skipped?'本轮未发送：'+result.skipped:'回访检查已完成');
  }));
  $('owner-todo-remind').addEventListener('click',()=>run(async()=>{
    const button=$('owner-todo-remind');button.disabled=true;
    try{
      const result=await request('/autonomous-planner/remind',{});
      await loadOwnerTodos({reset:true});
      const messages={'nothing-to-do':'当前没有合适的已接受只读待办',quota:'今日自主决策额度已用完',busy:'鱼鱼正在考虑其他事情',disabled:'鱼鱼生活功能尚未开启'};
      message(result.skipped?messages[result.skipped]||('这轮跳过：'+result.skipped):
        `已提醒鱼鱼考虑一次：${result.action==='execute_read'?'她选择处理只读待办':result.action==='defer'?'她决定延期':result.action==='dismiss'?'她决定放弃':result.action==='reflect'?'她选择反思':'她选择暂不处理'}${result.error?' · '+result.error:''}`);
    }finally{button.disabled=false}
  }));
  $('owner-todo-prev').addEventListener('click',async()=>{await run(async()=>{if(!todoPageTrail.length)return;todoPageCursor=todoPageTrail.pop();await loadOwnerTodos()});$('owner-todo-prev').disabled=todoPageTrail.length===0;$('owner-todo-next').disabled=!todoNextCursor});
  $('owner-todo-next').addEventListener('click',async()=>{await run(async()=>{if(!todoNextCursor)return;todoPageTrail.push(todoPageCursor);todoPageCursor=todoNextCursor;await loadOwnerTodos()});$('owner-todo-prev').disabled=todoPageTrail.length===0;$('owner-todo-next').disabled=!todoNextCursor});
  // The server generates and validates the diff before each explicit save.
  const proposedLifeSettings=async(previewOnly)=>{
    const body={schemaVersion:2,mode:$('life-v2-mode').value,pace:$('life-v2-pace').value,
      paceSelected:lifePaceExplicitlySelected,
      revision:$('life-v2-mode').dataset.revision||'',previewOnly,
      videoAgentMinIntervalMinutes:boundedInt('life-v2-video-min-interval',1,1440,'视频 Agent 最短启动间隔'),
      videoAgentReadTargetPerRound:boundedInt('life-v2-video-read-target',1,30,'每轮阅读视频数'),
      videoAgentPickTargetPerRound:boundedInt('life-v2-video-pick-target',0,12,'每轮挑选视频数'),
      schedule:{windows:readLifeHours()}};
    if(!paintLifeHours())throw Error('请填写有效且互不重叠的整点时段');
    if(body.pace==='custom'&&body.mode!=='off')body.advanced={
      minutes:boundedInt('life-v2-minutes',5,1440,'最短考虑间隔'),
      dailyLimit:boundedInt('life-v2-limit',1,288,'每日模型额度')};
    if(!previewOnly)body.confirm='APPLY_LIFE_SETTINGS_V2';
    return request('/life-agent/settings-v2',body);
  };
  const describeLifeDiff=changes=>Object.entries(changes||{}).map(([k,v])=>`${k}: ${JSON.stringify(v.before)} → ${JSON.stringify(v.after)}`).join('；')||'配置没有变化';
  const lifeVideoPacePresets=Object.freeze({quiet:[30,3,3],natural:[20,5,5],lively:[15,8,5]});
  const fillLifeVideoPreset=pace=>{
    const values=lifeVideoPacePresets[pace];if(!values)return;
    for(const [id,value] of [['life-v2-video-min-interval',values[0]],['life-v2-video-read-target',values[1]],['life-v2-video-pick-target',values[2]]])$(id).value=String(value);
  };
  const chooseLifePace=pace=>{
    lifePaceExplicitlySelected=['quiet','natural','lively'].includes(pace);
    $('life-v2-pace').value=pace;fillLifeVideoPreset(pace);
    const plan={quiet:[30,160],natural:[15,200],lively:[10,250]}[pace];
    if(plan){$('life-v2-minutes').value=String(plan[0]);$('life-v2-limit').value=String(plan[1])}
    $('life-settings-advanced').open=pace==='custom';syncLifeChoiceCards();
  };
  const syncLifeChoiceCards=()=>{
    for(const [name,id] of [['life-mode-card','life-v2-mode'],['life-pace-card','life-v2-pace']]){
      const value=$(id).value;
      document.querySelectorAll('input[name="'+name+'"]').forEach(r=>{r.checked=r.value===value||(name==='life-pace-card'&&r.value==='custom'&&value.startsWith('legacy-'))});
    }
  };
  document.querySelectorAll('input[name="life-mode-card"]').forEach(r=>r.addEventListener('change',()=>{
    if(r.checked){$('life-v2-mode').value=r.value;syncLifeChoiceCards()}
  }));
  document.querySelectorAll('input[name="life-pace-card"]').forEach(r=>r.addEventListener('change',()=>{
    if(r.checked)chooseLifePace(r.value)
  }));
  $('life-v2-mode').addEventListener('change',syncLifeChoiceCards);
  $('life-v2-pace').addEventListener('change',()=>chooseLifePace($('life-v2-pace').value));
  for(const id of ['life-v2-minutes','life-v2-limit'])$(id).addEventListener('change',()=>{lifePaceExplicitlySelected=false;$('life-v2-pace').value='custom';$('life-settings-advanced').open=true;syncLifeChoiceCards()});
  for(const id of ['life-v2-start','life-v2-end','life-hours-count','life-hours-start-2','life-hours-end-2','life-hours-start-3','life-hours-end-3'])$(id).addEventListener('input',paintLifeHours);
  document.querySelectorAll('[data-life-hours]').forEach(btn=>btn.addEventListener('click',()=>{
    const [start,end]=String(btn.dataset.lifeHours||'').split(',').map(Number);
    if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end))return;
    $('life-hours-count').value='1';$('life-v2-start').value=String(start);$('life-v2-end').value=String(end);paintLifeHours();
  }));
  paintLifeHours();
  for(const id of ['life-v2-video-min-interval','life-v2-video-read-target','life-v2-video-pick-target'])$(id).addEventListener('change',()=>{chooseLifePace('custom');$('life-settings-advanced').open=true});
  // The same eight authoritative preset values as quick setup; no Life writes.
  let organicProfiles={},memorySavedConfig=null;
  const memoryProfileFields={...recommendedFieldGroups.reflection,...Object.fromEntries(Object.entries(recommendedFieldGroups.recall).filter(([key])=>!['mainSessionMemoryFactsMax'].includes(key)))};
  const describeOrganicParameters=()=>{
    const current=Object.fromEntries(Object.entries(memoryProfileFields).map(([key,id])=>[key,Number($(id).value)]));
    const entries=Object.entries(organicProfiles),choice=entries.find(([,v])=>Object.entries(v).every(([key,value])=>platformSettingsUnavailable()&&key.startsWith('mainSessionReflection')||current[key]===value))?.[0]||'custom';
    $('life-organic-profile').value=choice;quickSetSelected('life-organic-choice',choice);
    $('life-organic-status').textContent='当前参数：'+({gentle:'慢慢记住',balanced:'自然记忆',curious:'好奇反思',custom:'自定义'}[choice])+' · 方案只填入参数，保存后生效。';
    for(const radio of document.querySelectorAll('input[name="life-organic-choice"]'))radio.disabled=mobileViewOnly||!entries.length;
  };
  document.querySelectorAll('input[name="life-organic-choice"]').forEach(radio=>radio.addEventListener('change',()=>{
    const profile=organicProfiles[radio.value];
    if(profile)for(const [key,value] of Object.entries(profile)){
      const field=$(memoryProfileFields[key]);if(!field||platformSettingsUnavailable()&&key.startsWith('mainSessionReflection'))continue;
      settingDraftTracker.capture(field);field.value=String(value);settingDraftTracker.change(field,$('main-memory-save'),settingPanel(field));
    }
    if(profile)describeOrganicParameters();else{$('life-organic-profile').value='custom';$('life-organic-status').textContent='自定义：可直接编辑下方参数。'}
    summarizeSaveDrafts();
  }));
  for(const id of Object.values(memoryProfileFields))$(id).addEventListener('input',describeOrganicParameters);
  $('life-v2-preview-btn').addEventListener('click',()=>run(async()=>{
    const r=await proposedLifeSettings(true);
    $('life-v2-status').textContent='预览：'+describeLifeDiff(r.plan?.changed)+'。视频 Agent 最短启动间隔同时约束自动和手动启动；目前尚未保存。';
  }));
  $('life-v2-save-btn').addEventListener('click',()=>run(async()=>{
    const plan=(await proposedLifeSettings(true)).plan;
    const diff=describeLifeDiff(plan?.changed);
    if(!await confirmAction({title:'保存生活设置？',description:(Object.keys(plan?.changed||{}).length+' 项设置变化；生活额度可能增加模型费用。社交授权不变。'),confirmLabel:'保存设置'}))return;
    const btn=$('life-v2-save-btn');btn.disabled=true;
    try{
      const r=await proposedLifeSettings(false);
      message(r.unchanged?'生活设置没有变化（运行配置不变）':
        r.localVerified===true?localSaveNotice(r,'生活设置及视频 Agent 启动间隔已保存；旧视频定时器已退出'):
        '生活设置已提交；请读取当前生效值确认，原生设置镜像状态不代表保存失败');
      await loadOwnerTodos();
      await loadUnifiedLifeSettings();
      await loadLifeIntegration();
    }finally{btn.disabled=false}
  }));
  $('life-readiness-refresh').addEventListener('click',()=>run(async()=>{
    await loadOwnerTodos();
    message('已重新读取真实门禁和最近委派记录；未调用模型、未启动视频。');
  }));
  $('life-video-agent-test-run').addEventListener('click',()=>run(async()=>{
    const button=$('life-video-agent-test-run');button.disabled=true;
    try{
      const accepted=await confirmAction({title:'手动启动一轮真实视频 Agent？',
        description:'这会让 Life 考虑一次真实视频探索，从可用的首页或公开主题搜索中自主选择，也可以休息。不会强制评论。若 Agent 自主提出评论、点赞、收藏或关注，仍须通过原 Life 统一意愿审批、账号/隐私/平台门禁及真实回执；当前账号的原有授权保持不变。每次只启动一轮，并受上方配置的最短启动间隔、模型/平台额度和进程忙碌限制。',
        confirmLabel:'启动一轮真实视频探索'});
      if(!accepted)return;
      $('life-video-agent-test-result').textContent='正在等待本轮 Life 视频探索结果；请勿重复启动。';
      const result=await request('/life-agent/video-agent-test-run',{confirm:'START_ONE_REAL_VIDEO_AGENT_ROUND'});
      $('life-video-agent-test-result').textContent=result.result==='voluntary-rest'?'Life 本轮自主休息，没有读取或发送。':result.result==='public-search-voluntary-stop'?'Life 自主结束主题构思，没有发起搜索。':result.result==='invalid-decision'?'模型输出未通过校验，未执行动作：'+(result.diagnosticCode||result.reason||'invalid-decision'):result.result==='verified-search-results'?'已完成真实公开主题搜索；后续观察及互动以决策过程中的实际回执为准。':result.result==='verified-home-candidates'?'已取得真实首页候选；后续观察及互动以决策过程中的实际回执为准。':result.result==='verified-home-empty'?'已读取首页，暂无候选。没有观看或发送回执。':result.started===true
        ?(result.homeStatus==='candidates'?'已取得真实首页候选。'+(result.continuationQueued?'后续探索已交由 Life 自主考虑。':'已保存探索契机，等待正常调度。')+' 不代表已经观看或发送评论。':result.homeStatus==='empty'?'已读取首页，暂无候选。没有观看或发送回执。':'已确认启动一轮真实视频 Agent。它可以挑选、继续探索或结束，也可以自主决定不评论；请稍后刷新「大肥鱼的一天」和「鱼鱼的决策全过程」查看开始、结束及评论诊断。启动成功不代表已经观看或发表评论。')
        :'本轮没有启动：'+({disabled:'Life 未处于 active 模式或自主调度已暂停','account-not-ready':'账号或首次设置未就绪','video-busy':'视频 Agent 正在运行','video-launch-cooldown':'视频启动冷却尚未结束','daily-video-quota':'平台视频额度已用完','report-off-one-round':'报告关闭时本日单轮限制已达到','home-recommendations-disabled':'首页推荐读取未开启'}[result.reason]||result.error||result.reason||'技术门禁未通过');
      await loadLifeIntegration();await reconcileVisibleLife();
    }catch(error){$('life-video-agent-test-result').textContent='本轮请求未完成：'+String(error?.message||error).slice(0,220);throw error}
    finally{button.disabled=false}
  }));
  $('life-agent-wake').addEventListener('click',()=>run(async()=>{
    if($('life-v2-mode').value==='active'&&!await confirmAction({title:'请确认操作',description:'这次考虑可能自主启动已获得原授权的视频 Agent（其中既有社交写入功能仍受原权限门禁）。继续？'}))return;
    const btn=$('life-agent-wake');btn.disabled=true;
    try{
      const r=await request('/life-agent/wake',{});
      await loadOwnerTodos();
      await loadLifeIntegration();
      const reasons={'nothing-to-do':'本轮没有可信候选（包括已核验生活事件、到期意愿、待办或反思）',
        quota:'今天的 AI 自主决策额度已经用完',busy:'鱼鱼正在进行另一轮考虑',
        disabled:'自主生活功能尚未启用',cooldown:'自动调度间隔尚未到期',
        'life-exploration-cooldown':'仅兴趣线索的自动轮次尚在六小时防重复冷却（手动唤醒不应被此规则阻止）'};
      const lifeResults={'no-actionable-options':'本轮没有可执行候选（未调用模型／不消耗额度）',
        'voluntary-rest':'模型明确选择暂时休息',
        'invalid-decision':'模型返回格式不合规或选择了无效动作，不是鱼鱼主动休息',
        'model-or-execution-error':'模型／执行出现错误，不是鱼鱼主动休息',
        'done':'已完成一项有回执的只读任务','failed':'只读任务未完成',
        'completed':'本轮反思已完成','skipped':'鱼鱼暂未继续反思',
        'capability-launched':'已委派视频探索（不代表看完）',
        'capability-not-started':'视频探索未能启动',
        'shadow-would-explore':'观察到探索意愿，未启动视频',
        'video-explore-blocked':'当前不满足视频探索条件',
        'verified-search-results':'已找到公开候选，尚未确认观看',
        'verified-metadata':'已核验公开元数据，尚未确认观看',
        'public-evidence-reviewed':'已核验公开交往线索，未执行外发',
        'opportunity-recorded':'已登记待考虑线索',
        'social-signal-considered':'Life 仅关注到社交事件；回复 Agent 独立处理，未触发发送，不代表已回复',
        'social-shadow-reply':'仅观察到回复倾向，未发送',
        'social-shadow-defer':'仅观察到延期倾向，未发送',
        'social-shadow-silent':'仅观察到沉默倾向，未发送',
        'social-shadow-invalid':'社交观察未获得合规模型输出',
        'search-failed':'公开搜索未成功（技术失败，已按线索冷却）','metadata-read-failed':'元数据读取失败（不是鱼鱼不想了解）',
        'creator-read-failed':'作者公开空间核验未成功',
        'reflection-not-available':'缺少可反思的可信经历',
        'willingness-recheck-blocked':'执行前意愿复核未通过'};
      const noOptionReasons={'video-launch-cooldown':'视频 Agent 启动冷却尚未结束；请在生活状态页查看当前冷却设置',
        'video-daily-limit':'平台自身策略暂不允许启动',
        'video-technical-backoff':'视频启动此前出现技术故障，正在退避；本轮未向 Life 模型提供可执行动作，不代表鱼鱼选择休息',
        'video-agent-busy':'视频 Agent 正忙，本轮没有可执行的视频动作',
        'video-capability-unavailable':'当前原视频 Agent 暂不可委派（可能繁忙或被原额度、授权限制）',
        'no-verified-candidates':'目前没有可用的可信生活候选'};
      const metadataReasons={
        'metadata-read-busy':'同一公开资料正被其他读取入口预约，或存在需要核验的中断记录',
        'metadata-rate-limited':'B站读取频率或插件读取额度已受限',
        'metadata-account-unavailable':'B站账号未就绪或登录作用域发生变化',
        'metadata-timeout':'B站资料读取超时',
        'metadata-response-invalid':'B站返回了无法核实的资料格式',
        'metadata-bvid-mismatch':'平台返回的 BV 与原线索不一致，已拒绝记为成功',
        'metadata-title-missing':'平台未返回可信视频标题，已拒绝记为成功',
        'metadata-api-error':'读取接口失败，具体底层错误请查看本机运行诊断'};
      const failureReasons={'model-json-invalid':'模型没有返回可解析的 JSON','model-response-shape':'模型返回的不是预期对象',
        'model-action-unknown':'模型选择了不支持的动作','model-target-invalid':'模型选择了不存在或无权处理的目标',
        'model-action-forbidden':'动作需要额外权限，已被拒绝'};
      let resultText;
      if(r.skipped)resultText='本次未开始考虑：'+(reasons[r.skipped]||'当前不满足运行条件');
      else if(r.result==='invalid-decision')resultText='本次 AI 决策未通过校验，未执行动作。'+
        (failureReasons[r.diagnosticCode]?'原因：'+failureReasons[r.diagnosticCode]+'。':'可能是返回格式或候选目标不符合要求。')+
        '如反复出现，请在高级诊断检查模型配置和运行记录。';
      else if(r.diagnosticCode==='todo-read-failed')resultText='鱼鱼选择处理只读待办，但执行器没有返回可信成功回执。本次没有标记完成，请查看待办的状态和执行日志。';
      else if(r.result==='metadata-read-failed')resultText='本次尝试读取视频元数据，但未取得同 BV 的可信资料回执。'+
        (metadataReasons[r.diagnosticCode]||'具体失败原因未确定')+'。原线索或探索意愿将按失败退避规则重新考虑；连续失败三次会暂停，避免反复请求平台。没有将这次尝试记录成已观看或自主放弃。';
      else if(r.diagnosticCode==='action-outcome-unknown')resultText='本轮动作已尝试，但实际完成结果无法确认。系统冻结相关匿名事件，不会自动重做。请先核验平台回执和本地账本。';
      else if(['exploration-cue-receipt-failed','exploration-intent-receipt-failed'].includes(r.diagnosticCode))resultText='模型已选择探索，但本地探索账本无法保存可信结果；不能判定为鱼鱼放弃。只读工具可能已经返回，请在本轮决策链查看 read-result 步骤。';
      else if(r.diagnosticCode==='action-preflight-error')resultText='模型已作选择，但执行链内部核验或回执保存失败。只读读取可能已经尝试，具体以决策链 action-start / read-result 为准；未确认成功的资料不会记为已观看。';
      else if(r.result==='model-or-execution-error'||r.ok===false)resultText='本次运行出现错误，不能算作鱼鱼主动休息。请在高级诊断查看运行状态。';
      else resultText='本次结果：'+(lifeResults[r.result]||r.action||'未产生行动')+
        (r.diagnosticCode?' · '+(noOptionReasons[r.diagnosticCode]||'详细信息见高级诊断'):'')+
        ($('life-v2-mode').value==='shadow'?' · 观察模式不会启动视频':'');
      if(r.traceId)resultText+=' · 调试号 '+r.traceId.slice(0,8)+'：开发者工具 → 鱼鱼的决策全过程。';
      $('life-agent-wake-result').textContent=resultText;
      if(r.traceId)await loadLifeDecisionTraces();
      message(resultText);
    }finally{btn.disabled=false}
  }));
  $('owner-todo-settings-save').addEventListener('click',()=>run(async()=>{
    // Life Agent V2 is the only settings writer for mode, quotas and hours.
    const oldSettingsPatch={ownerTodoCompletionFollowupEnabled:$('owner-todo-completion-followup').value==='true',
      socialTodoCompletionFollowupEnabled:$('social-todo-completion-followup').value==='true',
      ownerTodoFollowupCooldownMinutes:boundedInt('owner-todo-followup-cooldown',0,10080,'同一人回访冷却'),
      ownerTodoFollowupDailyLimit:boundedInt('owner-todo-followup-daily-limit',1,1000,'全局回访上限'),
      ownerTodoFollowupMinIntervalMinutes:boundedInt('owner-todo-followup-min-interval',0,1440,'两次发送间隔'),
      ownerTodoFollowupPollMinutes:boundedInt('owner-todo-followup-poll',1,60,'回访检查间隔'),
      ownerTodoFollowupQuietEnabled:$('owner-todo-followup-quiet-enabled').value==='true',
      ownerTodoFollowupQuietStartHour:boundedInt('owner-todo-followup-quiet-start',0,23,'静默开始'),
      ownerTodoFollowupQuietEndHour:boundedInt('owner-todo-followup-quiet-end',0,23,'静默结束'),
    };
    // Compatibility settings save must not touch or reset the unified clock.
    await request('/config',oldSettingsPatch);
    await loadOwnerTodos();message('待办回访设置已保存；生活节奏请在「Life 自主生活」中管理。');
  }));
  $('owner-todo-add').addEventListener('click',()=>run(async()=>{
    const type=$('owner-todo-type').value,targetValue=$('owner-todo-target').value.trim(),title=$('owner-todo-title').value.trim(),body={action:'add',type,title};
    if(type==='watch_video')body.bvid=targetValue;
    else if(type==='inspect_creator_videos')body.uid=targetValue;
    else if(type==='search_videos')body.topic=targetValue;
    if(['watch_video','inspect_creator_videos','search_videos'].includes(type)&&!targetValue)throw Error('请填写目标 BV 号、UID 或搜索关键词');
    const r=await request('/owner-todos',body);if(!r.ok)throw Error(r.error||'新增待办失败');
    $('owner-todo-target').value='';$('owner-todo-title').value='';await loadOwnerTodos();message(r.created?'已加入待办':'这条待办已存在');
  }));
  const renderMemoryFlow=async(pageScope=null)=>{pageScope?.check();
    try{
      const x=await request('/life-memory/status',undefined, {pageScope});const c=x.counts||{};
      const clear=Number(c.clear)||0,fuzzy=Number(c.fuzzy)||0,trace=Number(c.trace)||0,forgotten=Number(c.forgotten)||0;
      $('memory-flow-recorded').textContent=`${x.archiveEvents||0} 条归档事件（含回复等非独立记忆）`;
      $('memory-flow-remembered').textContent=`${clear+fuzzy+trace} / ${x.total||0} 条可衰减副本仍可想起`;
      $('memory-flow-fading').textContent=`副本总数 ${x.total||0}：清晰 ${clear} · 模糊 ${fuzzy} · 印象 ${trace} · 已忘记 ${forgotten}`;
      const oldest=x.oldestEpisodeAt?` · 最早副本约 ${x.oldestEpisodeDays||0} 天前`:'';
      const upcoming=x.nextFuzzyAt?` · 下一条预计变模糊：${new Date(x.nextFuzzyAt).toLocaleDateString()}`:'';
      $('memory-flow-updated').textContent=`归档事件与可衰减记忆不是一一对应；回复可能仅归档，不单独建副本。${oldest}${upcoming}`;
    }catch(e){pageScope?.check();$('memory-flow-updated').textContent='状态暂不可用：'+String(e?.message||e).slice(0,80)}
  };

  // The behavior tree is a read-only visualization of the existing Life action
  // contract. Never infer availability from this catalog; an offered menu is
  // target-specific and exists only within that decision turn.
  const lifeTreeGroups=[
    {title:'生活与待办',items:[['execute_read','完成只读待办'],['defer','决定稍后'],['dismiss','放下机会'],['skip','自由休息']]},
    {title:'发现与探索',items:[['browse_home','逛首页'],['begin_exploration','形成好奇'],['inspect_exploration','核实视频'],['observe_video','观看视频画面'],['focus_video','局部复查视频画面'],['inspect_creator_space','看原作者投稿']]},
    {title:'公开互动',items:[['inspect_opportunity','核实契机'],['inspect_shared_link','查看私信分享链接'],['inspect_related_content','探索关联的原动态/视频'],['like_shared_dynamic','自主点赞公开动态'],['comment_shared_dynamic','自主评论公开动态'],['review_public','回顾公开互动'],['inspect_public_person','看交流对象投稿'],['consider_social','留意社交']]},
    {title:'继续与回忆',items:[['resume_episode','继续一段经历'],['abandon_exploration','结束探索'],['review_video_feedback','回顾视频体验'],['reflect','整理体会']]},
    {title:'自主交流',items:[['review_friend','想起熟人'],['reach_out_friend','适当主动私信'],['talk_to_owner','联系主人'],['video_comment','视频评论意愿']]},
    {title:'专业能力',items:[['use_capability','委托视频 Agent'],['share_video','分享作品意愿'],['like_video','点赞／收藏／关注¹'],['other_write','评论与私信发送¹']]}
  ];
  // ¹ Professional Agent writes are downstream, separately authorized actions.
  const treeSvgNS='http://www.w3.org/2000/svg';
  const makeTreeSvg=(tag,attrs={},content='')=>{const x=document.createElementNS(treeSvgNS,tag);for(const [k,v] of Object.entries(attrs))x.setAttribute(k,String(v));if(content)x.textContent=content;return x};
  // Read only persisted, anonymized origin codes. Older turns had no such
  // fields; a source guessed from the action name would mislead the owner.
  const lifeOriginLabel=(plan)=>{
    if(!plan||!Object.hasOwn(plan,'origin'))return '历史决策未记录来源（升级后新轮次才会显示）';
    const names={
      'self-choice':'鱼鱼自主选择','owner-todo':'主人待办','social-todo':'接受的社交推荐待办',
      'life-cue':'真实生活线索','life-opportunity':'已核验生活契机','life-episode':'已有经历的续行',
      'social-event':'新社交提醒','friend-relationship':'熟人关系线索','reflection':'已有经历触发的反思',
      'video-round':'视频轮次回执','life-event':'已核验生活事件','owner-conversation':'主人对话状态',
      'unknown':'来源无法确认'
    };
    const detail={
      'rest':'选择休息','homepage':'B站首页漫游','owner-chat':'主动找主人聊天','silence':'主人暂时没有新消息',
      'owner-created':'主人添加','dm-recommendation':'私信推荐','accepted-recommendation':'社交建议',
      'discussion-read':'公开讨论中的疑问','interest-milestone':'兴趣趋势','selection-curiosity':'自主选片的好奇',
      'public-person-observation':'跨日公开交流','episode-carryover':'前一章节的新证据',
      'home-browse':'之前的首页探索','inspected-opportunity':'已核实的生活契机',
      'completed-video-todo':'已完成的视频待办','comment-reply-receipt':'公开交流回执','comment-interest':'公开交流中的自主探索意愿',
      'verified-relationship':'真实双向互动','dm-received':'新的私信提醒','comment-received':'新的评论提醒',
      'experience-ready':'新完成的可信读取','eligible-experiences':'待反思经历','confirmed-round-receipt':'已完成的视频轮次',
      'target-unavailable':'目标证据无法关联','unbound-capability-event':'专业能力未绑定单一契机',
      'ambiguous-target':'目标关联有歧义','unattributed-action':'缺少可验证的对应证据',
      'unmatched-owner-event':'主人对话事件未能对应','invalid-decision':'模型输出不合规，不能视为主动休息','other-evidence':'具体来源未细分',
      'unrecognized-todo-source':'待办来源未被识别'
    };
    const title=names[plan.origin]||'来源无法确认';
    const sub=detail[plan.layer]||'';
    const ref=typeof plan.sourceRef==='string'&&/^[a-f0-9]{16}$/.test(plan.sourceRef)?' · 来源指纹 '+plan.sourceRef.slice(0,8):'';
    return title+(sub?' · '+sub:'')+ref;
  };
  // Read-only summary of an actual Life video attempt, never a new viewing
  // ledger. A verified parent metadata read cannot settle a failed child read.
  const describeLifeVideoAttempt=(run,startIndex=null)=>{
    const steps=Array.isArray(run?.steps)?run.steps:[];
    let started=-1;
    for(let i=0;i<steps.length;i++)if(steps[i]?.type==='action-start'&&
      ['observe_video','focus_video'].includes(steps[i]?.action))started=i;
    if(startIndex!==null)started=startIndex;
    if(started<0)return null;
    const action=steps[started].action;
    const remaining=steps.slice(started+1);
    const next=remaining.findIndex(s=>s?.type==='action-start'||s?.type==='model-choice');
    const tail=next<0?remaining:remaining.slice(0,next);
    const isSharedReceipt=s=>action==='observe_video'&&s?.type==='execution-result'&&s.action===action&&['shared-video-visual-observed','shared-video-cached-observation','shared-video-speech-read','shared-video-no-evidence'].includes(s.code);
    const receipt=tail.findLast(s=>s?.type==='action-result'&&s.action===action||isSharedReceipt(s));
    const sharedReceipt=isSharedReceipt(receipt);
    const sharedSuccess=sharedReceipt&&receipt.result==='verified'&&['shared-video-visual-observed','shared-video-cached-observation'].includes(receipt.code);
    const blocked=tail.findLast(s=>s?.type==='blocked'&&(!s.action||s.action===action));
    const error=tail.findLast(s=>s?.type==='error');
    const success=sharedSuccess||receipt?.result==='visual-read-verified'||receipt?.result==='focused-visual-read-verified';
    const codes={
      'vision_incomplete':'分镜识图不完整',
      'vision_unavailable':'视觉模型未返回有效结果',
      'vision-not-ready':'视觉模型或权限未就绪',
      'visual-read-unverified':'视觉证据未通过完整核验',
      'visual-read-failed':'画面读取工具失败',
      'visual-read-receipt-unavailable':'视觉回执未保存',
      'life-vision-resource-unavailable':'视觉资源繁忙',
      'focus-evidence-unverified':'局部画面证据未通过核验',
      'focus-no-new-sampled-evidence':'此次局部复查未取得新增时间点的画面证据',
      'focus-window-already-reviewed':'局部时间窗已核实，没有新增观察范围',
      'focus-frame-budget-exceeded':'局部采样超出预算',
      'focus-budget-exhausted':'局部采样预算已用尽',
      'account-changed':'账号已切换',
      'authorization-changed':'授权状态已变化'
    };
    const diagnostic=blocked||(sharedReceipt&&!sharedSuccess?receipt:null);
    const code=diagnostic?.visualStatus||diagnostic?.code||error?.code||'';
    const visionReasons={
      ollama_service_offline:'Ollama 未启动',ollama_model_missing:'模型未安装',
      ollama_request_timeout:'Ollama 请求超时',ollama_connection_failed:'Ollama 连接失败',
      ollama_http_error:'Ollama 返回错误',
      vision_board_deadline:'分镜识图总时限已到',
      vision_board_time_mismatch:'分镜时间码不匹配',
      vision_board_grid_mismatch:'分镜格号缺失或错误',
      vision_board_truncated:'分镜输出截断',
      vision_board_empty_answer:'模型无有效观察文本',
      vision_board_unsegmented:'多拼图无法可靠拆分',
      vision_board_unclassified:'分镜校验未完成'
    };
    const detail=Object.hasOwn(visionReasons,diagnostic?.visionFailureCode)?
      ' · '+visionReasons[diagnostic.visionFailureCode]:'';
    const total=Number(diagnostic?.visionBoardsTotal)||0;
    const failed=Number(diagnostic?.visionBoardsFailed)||0;
    const progress=total>0&&failed>=0&&failed<=total?
      ' · 分镜完成 '+(total-failed)+'/'+total:'';
    const provenance=tail.findLast(s=>s?.type==='video-visual-attempt'&&s.action===action);
    const sources={'reused-cache':'复用识图缓存','new-overview':'新的全局画面分析',
      'new-focus-evidence':'新增局部画面证据','retry-after-failure':'前次失败后重试',
      'reused-memory':'复用现有清晰记忆'};
    const sourceLabel=provenance?.verification!=='verified'&&provenance?.attemptKind==='new-focus-evidence'?
      '尝试补充局部视觉证据（未核验成功）':
      provenance?.verification!=='verified'&&provenance?.attemptKind==='new-overview'?
      '尝试新的全局画面分析（未核验成功）':sources[provenance?.attemptKind];
    const sourceText=provenance?.attemptKind&&sourceLabel?
      ' · '+sourceLabel+
      (provenance.modelRun==='cache-hit-reported'?'（命中缓存）':
       provenance.modelRun==='analysis-reported'?'（模型报告完成分析）':
       provenance.modelRun==='attempt-reported'?'（已报告尝试识图，未完成核验）':
       provenance.modelRun==='not-invoked'?'（未调用模型）':'（模型调用情况未知）'):'';
    const rawUnavailable=!provenance?'历史记录没有保存原始回答，无法追溯补回。':
      provenance.modelRun==='not-invoked'?'本次未调用视觉模型，没有新的原始回答。':
      provenance.modelRun==='cache-hit-reported'?'本次复用了识图缓存，没有新的模型原始回答。':
      provenance.modelRun==='unknown'?'未找到可留存的原始回答，模型是否实际调用未知。':
      provenance.modelRun==='attempt-reported'?'已报告模型尝试，但没有取得可留存的原始正文。':
      provenance.modelRun==='analysis-reported'?'模型报告完成分析，但本次失败未能关联到原始回答；可能未返回正文或原文已无法留存。':'本次没有可用的原始回答。';
    const result=success?(sharedSuccess&&receipt.code==='shared-video-cached-observation'?'已取得可信视觉回执 · 复用已有观察':'已取得可信视觉回执')+sourceText:
      sharedReceipt?'未完成 · '+(codes[code]||'未取得可信画面')+detail+progress+(receipt.code==='shared-video-speech-read'?' · 仅取得字幕或转写':''):
      blocked||error?'未完成 · '+(codes[code]||codes[blocked?.code]||'技术阻断，详情见决策诊断')+detail+progress+sourceText:
      receipt?'未验证成功 · 回执不符合视觉证据要求':
      run?.state==='running'?'正在读取 · 结果待核验':'已发起，但没有可信完成回执';
    return {at:Number(steps[started].at)||Number(run.at)||0,action,
      settled:success||!!blocked||!!error||!!receipt||run?.state!=='running',
      type:action==='focus_video'?'局部复查画面':'观察视频画面',
      result,success,rawUnavailable,code:codes[code]?code:'',traceId:run.id,diagnosticRef:!success?diagnostic?.visualDiagnosticRef:null};
  };
  // Gallery evidence is read-only and bound to a specific video action.
  // Use the exact gallery receipt of this observation, never a nearby timestamp.
  let lifeGalleryRecords=[],lifeGalleryOpen=null,lifeGalleryRestoreViewport=null,lifeGalleryBodyOverflow="";
  let lifeGalleryLoadState='pending',lifeGalleryRetentionHours=12;
  const lifeGalleryImageUrl=(row,item)=>API+'/life-video-gallery/image/'+row.id+'/'+item.file;
  let lifeGallerySelectedFrame=null,lifeGalleryFocusPolling=false,lifeGalleryFocusContext=null;
  let lifeGalleryViewMode='frames';
  const lifeGalleryGroupKey=row=>row?.groupId||row?.id;
  const lifeGalleryTileKey=(entry,item,index)=>JSON.stringify([entry.id,item.file,index??'board']);
  const lifeGalleryReduceMotion=()=>window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches===true;
  const lifeGalleryDelay=ms=>new Promise(resolve=>setTimeout(resolve,lifeGalleryReduceMotion()?0:ms));
  const videoClock=t=>{const ms=Math.max(0,Math.round(Number(t)*1000)),sec=Math.floor(ms/1000),fraction=ms%1000;return Math.floor(sec/60)+':'+String(sec%60).padStart(2,'0')+(fraction?'.'+String(fraction).padStart(3,'0').replace(/0+$/,''):'')};
  const galleryForAction=(bvid,id)=>{
    if(!bvid||!id)return null;
    return lifeGalleryRecords.find(row=>row.bvid===bvid&&row.id===id&&Number.isFinite(row.at)&&Date.now()-row.at<12*3600_000)||null;
  };
  // A new shared-DM observation uses its exact saved gallery ID. Never fall
  // back to another recent video (including another observation of the same BV).
  const galleryForTimelineButton=button=>button.dataset.galleryId?
    lifeGalleryRecords.find(row=>row.id===button.dataset.galleryId&&(!button.dataset.bvid||row.bvid===button.dataset.bvid)&&Number.isFinite(row.at)&&Date.now()-row.at<12*3600_000)||null:null;
  const refreshGalleryTimelineActions=()=>{
    for(const button of document.querySelectorAll('#life-timeline-list .life-timeline-gallery-open')){
      const row=galleryForTimelineButton(button);
      const observedAt=Number(button.dataset.observedAt);
      const beyondRetention=Number.isFinite(observedAt)&&observedAt>0&&Date.now()-observedAt>=lifeGalleryRetentionHours*3600_000;
      let state,text;
      if(row){state='ready';text='查看画面 · '+row.images.reduce((count,item)=>count+(galleryFrameGeometry(item)?item.times.length:1),0)+' 帧';}
      else if(!button.dataset.galleryId){state='unlinked';text='未关联回放画面';}
      else if(lifeGalleryLoadState==='pending'){state='pending';text='正在核对画面…';}
      else if(lifeGalleryLoadState==='error'){state='error';text='回放加载失败 · 重试';}
      else if(beyondRetention){state='expired';text='已超过 '+lifeGalleryRetentionHours+' 小时保留期';}
      else{state='unavailable';text='画面已不可用';}
      button.dataset.replayState=state;
      button.disabled=mobileViewOnly||!['ready','error'].includes(state);
      button.textContent=text;
      button.title=({ready:'查看这一次观察的已核验画面',unlinked:'该记录缺少精确图库引用，不能确认是否曾保存图片',pending:'正在核对同一次观察的图库',error:'读取图库失败，点击重新核对',expired:'记录时间超过画面保留期；文字经历不受影响',unavailable:'该次图片不在当前可核验图库，可能已清理或未通过完整性校验'})[state];
    }
  };
  const galleryFrameGeometry=item=>{
    const cols=Number(item?.gridCols),rows=Number(item?.gridRows);
    const count=Array.isArray(item?.times)?item.times.length:0;
    return Number.isSafeInteger(cols)&&Number.isSafeInteger(rows)&&cols>=1&&cols<=4&&
      rows>=1&&rows<=4&&cols*rows>=count&&count>0?{cols,rows}:null;
  };
  let lifeGalleryZoomToken=0;
  const clearGalleryTile=()=>{
    $('life-gallery-frame-result').hidden=true;$('life-gallery-frame-result-text').textContent='';
    $('life-gallery-large-image').hidden=false;
    $('life-gallery-tile-canvas').hidden=true;
  };
  const setLifeGalleryViewMode=mode=>{
    lifeGalleryViewMode=['boards','analysis'].includes(mode)?mode:'frames';
    $('life-gallery-grid').hidden=lifeGalleryViewMode!=='frames';
    $('life-gallery-boards').hidden=lifeGalleryViewMode!=='boards';
    $('life-gallery-analysis').hidden=lifeGalleryViewMode!=='analysis';
    $('life-gallery-view-analysis').setAttribute('aria-pressed',String(lifeGalleryViewMode==='analysis'));
    if(lifeGalleryViewMode!=='frames'){++lifeGalleryZoomToken;$('life-gallery-zoom').hidden=true;clearGalleryTile();lifeGallerySelectedFrame=null;$('life-gallery-revisit-frame').disabled=true;for(const button of $('life-gallery-grid').querySelectorAll('.life-gallery-frame-tile'))button.setAttribute('aria-pressed','false');}
    $('life-gallery-view-frames').setAttribute('aria-pressed',String(lifeGalleryViewMode==='frames'));
    $('life-gallery-view-boards').setAttribute('aria-pressed',String(lifeGalleryViewMode==='boards'));
  };
  const lifeGalleryRelatedRows=row=>{
    const groupRoot=lifeGalleryGroupKey(row);
    return lifeGalleryRecords.filter(x=>x.bvid===row.bvid&&(x.id===groupRoot||x.groupId===groupRoot));
  };
  const renderLifeGalleryBoards=row=>{
    const boards=$('life-gallery-boards');
    const sources=lifeGalleryRelatedRows(row).flatMap(entry=>entry.images.map(item=>({entry,item})))
      // Single-frame JPEGs belong only to the clickable timeline.
      .filter(({item})=>new Set((Array.isArray(item.times)?item.times:[]).filter(Number.isFinite)).size>1)
      .sort((a,b)=>(a.item.times?.[0]??Infinity)-(b.item.times?.[0]??Infinity)||a.entry.at-b.entry.at);
    const fragment=document.createDocumentFragment();
    for(const {entry,item} of sources){
      const figure=node('figure','','life-gallery-board-card');
      const image=node('img');image.loading='lazy';image.src=lifeGalleryImageUrl(entry,item);
      image.alt=(item.kind==='focus'?'局部':'全局')+'原始拼图（仅查看，不可直接选择单帧）';
      const times=Array.isArray(item.times)?item.times.filter(Number.isFinite):[];
      const start=times.length?videoClock(times[0]):'时间未标定';
      const end=times.length>1?' ～ '+videoClock(times[times.length-1]):'';
      const label=item.kind==='focus'?'局部采样拼图':'全局预览拼图';
      figure.appendChild(image);
      figure.appendChild(node('figcaption',label+' · '+start+end));
      fragment.appendChild(figure);
    }
    if(!sources.length)fragment.appendChild(node('p','本次没有可查看的完整拼图，真实单帧请切回单帧时间线。','muted'));
    boards.replaceChildren(fragment);
  };
  const setLifeGalleryTileLock=locked=>{
    const modal=$('life-gallery-modal');modal.classList.toggle('is-focus-running',locked);
    for(const button of modal.querySelectorAll('.life-gallery-frame-tile'))button.disabled=locked;
    $('life-gallery-revisit-frame').disabled=locked||!lifeGallerySelectedFrame;
    $('life-gallery-revisit-time').disabled=locked;
    $('life-gallery-revisit-seconds').disabled=locked;
    $('life-gallery-view-frames').disabled=locked;
    $('life-gallery-view-boards').disabled=locked;
    $('life-gallery-view-analysis').disabled=locked;
    $('life-gallery-back').disabled=locked;
  };
  const closeLifeGallery=()=>{
    if($('life-gallery-modal').hidden)return;
    ++lifeGalleryZoomToken;
    $('life-gallery-modal').hidden=true;$('life-gallery-large-image').removeAttribute('src');
    $('life-gallery-modal').classList.remove('is-focus-running','is-focus-revealing');
    lifeGalleryFocusContext=null;lifeGallerySelectedFrame=null;
    clearGalleryTile();lifeGalleryOpen=null;document.body.style.overflow=lifeGalleryBodyOverflow;
    lifeGalleryRestoreViewport?.();lifeGalleryRestoreViewport=null;
  };
  const setLifeGalleryFocusStatus=(text,state='idle')=>{
    const el=$('life-gallery-revisit-status');
    el.textContent=text;el.dataset.state=state;
    el.setAttribute('aria-busy',String(state==='running'));
  };
  const ownerFocusErrorText=reason=>({
    'unverified-video-target':'视频真实时长或来源未通过核实（支持 3 秒～4 小时）；请检查视频信息和登录状态。',
    'invalid-anchor':'时间点不合法，请选择真实采样帧或输入 0～14400 秒。',
    'time-out-of-range':'补看时间超过此视频的真实时长。',
    'frame-not-in-gallery':'该时间码不属于选中的已核验拼图。',
    'invalid-owner-confirmation':'请求参数或主人确认不完整。',
    'gallery-unavailable':'原画面记录已失效或无法通过核验。',
    'gallery-not-found-or-expired':'画面超过 12 小时，或当前账号不再拥有此记录。',
    'video-metadata-unavailable':'B站视频详情读取失败，请检查网络、登录和平台限流。',
    'focus-already-running':'当前已有一次补看在进行中，请查看任务状态。',
    'vision-not-enabled':'视觉功能未开启或视觉模式不可用。',
    'account-not-verified':'当前 B站账号未通过核验，请重新检查登录状态。',
    'account-changed':'观察期间账号或授权状态发生变化，已安全停止。',
    'focus-tool-failed':'原视频读取工具发生错误，未取得可信新画面；请查看运行诊断日志。',
    'focus-execution-failed':'补看后台执行异常，详情已写入本机诊断日志。',
    'focus-unverified':'未取得通过完整核验的新局部视觉回执。',
    'video_duration_outside_supported_range':'视频超过本地解码支持时长（4 小时）。',
    'video_range_not_supported':'视频 CDN 不支持可信的分段读取，已拒绝冒充成功。',
    'video_window_budget_insufficient':'当前网络预算不足以读取这一段原视频。',
    'video_network_budget_exhausted':'本次原视频读取的网络预算已用尽。',
    'public_playurl_unavailable':'B站未返回可用于安全解码的公开视频流。',
    'ffmpeg_not_installed':'当前运行环境没有可用的 FFmpeg。',
    'no_decoded_frames':'该时间窗未解码出可信的新视频帧。',
    'visual-model-incomplete':'视频帧可能已提取，但视觉模型未返回完整有效描述。',
    'focus-window-budget-time-rejected':'局部时间窗、画面来源或预算校验未通过。',
    'decoded-frame-provenance-rejected':'原视频帧来源校验失败，未采纳。',
  })[reason]||'';
  // A selected storyboard tile is a real indexed low-resolution frame, not a
  // fabricated new JPEG. Enlarge it by cropping the verified source sheet.
  const zoomLifeGalleryImage=(row,item,tileIndex=null)=>{
    const zoomToken=++lifeGalleryZoomToken;
    // The upper browser (sampled frames or source mosaics) stays mounted.
    // Only the lower detail stage changes when the user chooses a frame.
    lifeGallerySelectedFrame=null;
    $('life-gallery-revisit-frame').disabled=true;
    clearGalleryTile();$('life-gallery-zoom').hidden=false;
    const image=$('life-gallery-large-image');image.src=lifeGalleryImageUrl(row,item);
    const kind=item.kind==='focus'?'高清局部观察':'全局低清预览';
    const geometry=galleryFrameGeometry(item);
    const times=item.times||[];
    const showTile=async index=>{
      if(!geometry||index<0||index>=times.length)return;
      try{
        if(!image.complete||!image.naturalWidth)await image.decode();
        if(zoomToken!==lifeGalleryZoomToken||!lifeGalleryOpen||$('life-gallery-modal').hidden||$('life-gallery-zoom').hidden)return;
        const cw=image.naturalWidth/geometry.cols,ch=image.naturalHeight/geometry.rows;
        const canvas=$('life-gallery-tile-canvas');canvas.width=Math.max(1,Math.round(cw));canvas.height=Math.max(1,Math.round(ch));
        canvas.getContext('2d').drawImage(image,(index%geometry.cols)*cw,Math.floor(index/geometry.cols)*ch,
          cw,ch,0,0,canvas.width,canvas.height);
        image.hidden=true;canvas.hidden=false;
        $('life-gallery-image-caption').textContent=kind+' · '+videoClock(times[index])+
          ' · 源拼图裁切；请求补看会重新读取真实高清局部';
        const frameResult=item.frameDescriptions?.[index];
        $('life-gallery-frame-result-text').textContent=frameResult?.text?frameResult.text+(frameResult.truncated?'（文字达到展示上限）':''):'此画廊没有可精确对应本帧的视觉文字回执。可切换「视觉结果」查看当次整体描述；不从图片或其他观察推测。';
        $('life-gallery-frame-result').hidden=false;
        lifeGallerySelectedFrame={row,imageFile:item.file,atSeconds:times[index],tileIndex:index};
        $('life-gallery-revisit-frame').disabled=lifeGalleryFocusPolling;
        $('life-gallery-revisit-seconds').value=String(times[index]);
        if(!lifeGalleryFocusPolling)setLifeGalleryFocusStatus('已选择 '+videoClock(times[index])+'，可补看这帧附近的原视频。');
      }catch{if(zoomToken===lifeGalleryZoomToken)setLifeGalleryFocusStatus('选中帧无法解码，请切换另一张图片。','error')}
    };
    if(Number.isSafeInteger(tileIndex)&&geometry)void showTile(tileIndex);
    else $('life-gallery-image-caption').textContent=kind+' · 原始拼图（该文件没有可核验的逐格信息）';
    for(const button of $('life-gallery-grid').querySelectorAll('.life-gallery-frame-tile')){
      button.setAttribute('aria-pressed',String(button.dataset.galleryKey===lifeGalleryTileKey(row,item,tileIndex)));
    }
  };
  // Reconcile by real source-file + tile index: keep existing cards mounted so
  // an arriving verified focus frame can be inserted in chronological order.
  const renderLifeGalleryAnalysis=rows=>{
    const target=$('life-gallery-analysis');target.replaceChildren();
    for(const entry of rows.slice().sort((a,b)=>a.at-b.at)){
      const card=node('article','','neural-deep-fragment'),head=node('div','','neural-deep-fragment-head');
      head.append(node('b',entry.phase==='focus'?'局部高清观察':'全局视觉观察'),node('span',formatLocalTime(entry.at)));
      card.append(head,node('p',entry.analysis||entry.note||'旧画廊没有保存视觉文字回执，不能从图片补造。'));
      card.append(node('small',entry.analysis?'当次模型观察，未经独立核实'+(entry.analysisTruncated?' · 文字达到展示上限':''):'旧画廊仅保留有限描述，非完整结果'));
      const times=entry.images.flatMap(x=>x.times||[]).sort((a,b)=>a-b);
      if(times.length)card.append(node('small','采样：'+times.length+' 帧 · '+videoClock(times[0])+'～'+videoClock(times.at(-1))));
      card.append(node('small',entry.memoryWrite?'记忆状态：'+entry.memoryWrite.status+' / '+(entry.memoryWrite.detailStatus||'未报告')+' '+(entry.memoryWrite.detailReason||''):'该画廊尚无保存状态回执，不能据此判断记忆已写入。'));target.append(card);
    }
  };
  const renderLifeGalleryTiles=(row,{animateNew=false}={})=>{
    if(!row||!Array.isArray(row.images)||!row.images.length)return 0;
    const groupRoot=lifeGalleryGroupKey(row);
    const related=lifeGalleryRelatedRows(row);
    renderLifeGalleryAnalysis(related);
    const tiles=related.flatMap(entry=>entry.images.flatMap(item=>{
      const geometry=galleryFrameGeometry(item);
      return geometry?item.times.map((t,index)=>({entry,item,index,atSeconds:t,geometry})):
        [{entry,item,index:null,atSeconds:item.times?.[0]??Number.POSITIVE_INFINITY,geometry:null}];
    })).sort((a,b)=>a.atSeconds-b.atSeconds||a.entry.at-b.entry.at);
    $('life-gallery-modal-subtitle').textContent=formatLocalTime(row.at)+' · '+related.length+
      ' 个观察阶段 · '+tiles.length+' 个真实采样画面 · 按视频时间排列';
    const grid=$('life-gallery-grid');
    const oldCards=new Map([...grid.querySelectorAll('.life-gallery-frame-tile')].map(card=>[card.dataset.galleryKey,card]));
    const oldRects=new Map([...oldCards].map(([key,card])=>[key,card.getBoundingClientRect()]));
    const imageLoads=new Map();
    const getImage=(entry,item)=>{
      const url=lifeGalleryImageUrl(entry,item);
      if(!imageLoads.has(url))imageLoads.set(url,new Promise((resolve,reject)=>{
        const src=new Image();src.onload=()=>resolve(src);src.onerror=()=>reject(Error('图片读取失败'));src.src=url;
      }));
      return imageLoads.get(url);
    };
    const fragment=document.createDocumentFragment();let newCount=0;
    for(const tile of tiles){
      const {entry,item,index,geometry}=tile;
      const key=lifeGalleryTileKey(entry,item,index);
      let button=oldCards.get(key);
      if(!button){
        button=node('button','','life-gallery-frame life-gallery-frame-tile');button.type='button';
        button.dataset.galleryKey=key;
        button.title=(Number.isSafeInteger(index)?'放大本帧 ':'打开原始拼图 ')+
          (Number.isFinite(tile.atSeconds)?videoClock(tile.atSeconds):'无逐格时间信息');
        const preview=node('div','','life-gallery-frame-preview');
        if(geometry){
          const canvas=node('canvas');canvas.setAttribute('role','img');
          canvas.setAttribute('aria-label',videoClock(tile.atSeconds)+' 的实际低清帧');preview.appendChild(canvas);
          void getImage(entry,item).then(source=>{
            if(!canvas.isConnected||!lifeGalleryOpen||lifeGalleryGroupKey(lifeGalleryOpen)!==groupRoot||lifeGalleryOpen.bvid!==row.bvid)return;
            const sw=source.naturalWidth/geometry.cols,sh=source.naturalHeight/geometry.rows;
            canvas.width=Math.max(1,Math.min(400,Math.round(sw)));
            canvas.height=Math.max(1,Math.round(canvas.width*sh/sw));
            canvas.getContext('2d').drawImage(source,(index%geometry.cols)*sw,Math.floor(index/geometry.cols)*sh,
              sw,sh,0,0,canvas.width,canvas.height);
          }).catch(()=>{if(preview.isConnected)preview.textContent='图片暂时无法读取';});
        }else{
          const image=node('img');image.loading='lazy';image.src=lifeGalleryImageUrl(entry,item);
          image.alt='原始分镜拼图，缺少可验证的逐格布局';preview.appendChild(image);
        }
        button.appendChild(preview);
        button.appendChild(node('small',item.kind==='focus'?'局部采样':'全局预览'));
        button.appendChild(node('strong',Number.isFinite(tile.atSeconds)?videoClock(tile.atSeconds):'未标定时间'));
        button.addEventListener('click',()=>zoomLifeGalleryImage(entry,item,index));
        if(animateNew){
          button.classList.add('life-gallery-new-frame');
          button.style.setProperty('--gallery-stagger',Math.min(newCount,5)*120+'ms');
        }
        newCount++;
      }
      button.disabled=Boolean(lifeGalleryFocusPolling&&lifeGalleryFocusContext);
      fragment.appendChild(button);
    }
    grid.replaceChildren(fragment);
    renderLifeGalleryBoards(row);
    lifeGalleryOpen=row;
    if(animateNew&&!lifeGalleryReduceMotion()){
      requestAnimationFrame(()=>{
        for(const card of grid.querySelectorAll('.life-gallery-frame-tile')){
          const before=oldRects.get(card.dataset.galleryKey);
          if(!before||typeof card.animate!=='function')continue;
          const after=card.getBoundingClientRect();
          const dx=before.left-after.left,dy=before.top-after.top;
          if(Math.abs(dx)+Math.abs(dy)>2)card.animate([
            {transform:`translate(${dx}px, ${dy}px)`},{transform:'translate(0, 0)'}
          ],{duration:850,easing:'cubic-bezier(.22,1,.36,1)'});
        }
      });
    }
    return newCount;
  };
  const openLifeGallery=row=>{
    if(!row||!Array.isArray(row.images)||!row.images.length)return;
    if($('life-gallery-modal').hidden){lifeGalleryRestoreViewport=rememberDialogViewport();lifeGalleryBodyOverflow=document.body.style.overflow;}
    lifeGalleryOpen=row;lifeGallerySelectedFrame=null;
    $('life-gallery-revisit-frame').disabled=true;
    setLifeGalleryFocusStatus('请先选择一张真实采样帧，也可直接输入视频时间。未核验成功不会修改记忆。');
    $('life-gallery-modal-title').textContent='鱼鱼观察 · '+row.bvid;
    ++lifeGalleryZoomToken;clearGalleryTile();$('life-gallery-zoom').hidden=true;
    $('life-gallery-grid').replaceChildren();$('life-gallery-boards').replaceChildren();
    setLifeGalleryViewMode('frames');
    $('life-gallery-modal').hidden=false;
    renderLifeGalleryTiles(row);
    document.body.style.overflow='hidden';$('life-gallery-close').focus({preventScroll:true});
    if(lifeGalleryFocusPolling)setLifeGalleryTileLock(true);
  };
  const loadLifeVideoGallery=async({background=false}={},pageScope=null)=>{pageScope?.check();
    const status=$('life-gallery-status');if(!status)return;
    try{
      const response=await request('/life-video-gallery',undefined,{background,pageScope});
      if(response?.ok===false||!Array.isArray(response?.rows))throw Error('图库响应不可用');
      lifeGalleryRecords=response.rows;lifeGalleryLoadState='ready';
      if(Number.isFinite(response.retentionHours)&&response.retentionHours>0)lifeGalleryRetentionHours=response.retentionHours;
      const latest=lifeGalleryRecords[0];
      status.textContent=latest?`${latest.bvid} · ${formatLocalTime(latest.at)} · ${String(latest.note||'已核验画面').slice(0,85)}`:
        '最近 12 小时暂无可回放的已核验画面；未完成的观察不会生成图片';
      $('life-gallery-open-latest').disabled=!latest;
      refreshGalleryTimelineActions();
      const liveBv=($('life-tree-video-link')?.textContent||'').slice(0,12);
      $('life-gallery-open-current').disabled=!galleryForAction(liveBv,$('life-tree-video-target')?.dataset.galleryId);
    }catch(e){pageScope?.check();lifeGalleryRecords=[];lifeGalleryLoadState='error';refreshGalleryTimelineActions();$('life-gallery-open-latest').disabled=true;$('life-gallery-open-current').disabled=true;status.textContent='视觉回放暂不可读：'+String(e.message||e).slice(0,120)}
  };
  const isLifeGalleryFocusContextCurrent=context=>Boolean(context&&lifeGalleryFocusContext===context&&
    !$('life-gallery-modal').hidden&&lifeGalleryOpen?.bvid===context.bvid&&
    lifeGalleryGroupKey(lifeGalleryOpen)===context.groupRoot);
  const revealLifeGalleryFocus=async context=>{
    // Verification belongs to the server. Animation only reveals newly returned
    // verified JPEG records; it never invents a frame or a memory update.
    if(isLifeGalleryFocusContextCurrent(context)){
      setLifeGalleryViewMode('frames');
      const grid=$('life-gallery-grid');
      const source=context.mode==='frame'?[...grid.querySelectorAll('.life-gallery-frame-tile')]
        .find(card=>card.dataset.galleryKey===context.sourceKey):null;
      if(source){source.classList.add('life-gallery-verified-source');
        $('life-gallery-modal').classList.add('is-focus-revealing');}
      await lifeGalleryDelay(source?1050:250);
      if(source)source.classList.remove('life-gallery-verified-source');
    }
    await loadLifeVideoGallery();
    if(!isLifeGalleryFocusContextCurrent(context))return {visible:false,newCount:0};
    const updated=lifeGalleryRecords.find(row=>row.id===context.rowId)||
      lifeGalleryRecords.find(row=>row.id===context.groupRoot&&row.bvid===context.bvid);
    if(!updated)return {visible:true,newCount:0};
    const added=renderLifeGalleryTiles(updated,{animateNew:true});
    // A late gallery index write may take an extra refresh. Do not fabricate
    // the evidence if the server has no new saved image yet.
    await lifeGalleryDelay(added?1450:350);
    $('life-gallery-modal').classList.remove('is-focus-revealing');
    return {visible:true,newCount:added};
  };
  const pollGalleryFocus=async(id,context)=>{
    if(lifeGalleryFocusPolling)return;
    lifeGalleryFocusPolling=true;
    try{
      let settled=false;
      for(let step=0;step<120;step++){
        await new Promise(resolve=>setTimeout(resolve,4000));
        const response=await request('/life-video-gallery/focus/status');
        const job=response?.job;
        if(!job||job.id!==id){setLifeGalleryFocusStatus('补看任务身份已改变，请先检查当前账号和任务状态，不要盲目重试。','error');settled=true;break}
        if(job.status==='running'){
          const names={'queued':'排队中','video-read':'读取原视频','verification':'核验视觉证据','memory-write':'保存已绑定记忆'};
          setLifeGalleryFocusStatus('补看进行中 · '+(names[job.stage]||'等待可信画面回执')+'…','running');
          continue;
        }
        settled=true;
        if(job.status==='verified'){
          const memory=job.memory||{};
          const desc=memory.status==='updated'?'本次新观察及深层详情已保存，归入同一视频回忆入口。':
            memory.status==='pending'?'本次观察已核验，记忆保存待恢复，请勿重复补看。':
            memory.status==='partial'?'深层已保存、浅层写入失败（'+String(memory.reason||'未知原因')+'），请勿盲目重复补看。':
            memory.reason==='cached-no-new-evidence'?'复用已有缓存，没有新增观察经历。':
            '未能确认新深层附件写入（'+String(memory.reason||'无有效证据')+'），历史记忆保持不变。';
          setLifeGalleryFocusStatus('已核验 '+videoClock(job.anchorSeconds)+' · 正在同步本次局部画面…','running');
          const reveal=await revealLifeGalleryFocus(context);
          const added=reveal.newCount>0?' · 已在当前时间线新增 '+reveal.newCount+' 张局部采样图。':
            ' · 暂未在图库索引中读取到新的局部图片，可稍后刷新本弹窗。';
          setLifeGalleryFocusStatus('已核验 '+videoClock(job.anchorSeconds)+' · '+desc+added,'success');
        }else{
          const code=String(job.reason||'focus-unverified').slice(0,120);
          setLifeGalleryFocusStatus('补看未完成：'+(ownerFocusErrorText(code)||'视觉证据核验未通过')+' ['+code+']，没有新增可信记忆。','error');
        }
        break;
      }
      if(!settled)setLifeGalleryFocusStatus('补看运行时间过长，状态尚未确定；请查看运行诊断，勿重复发起以免产生重复费用。','error');
    }catch(error){setLifeGalleryFocusStatus('补看状态读取失败：'+String(error.message||error).slice(0,100)+'；请勿盲目重试。','error')}
    finally{lifeGalleryFocusPolling=false;
      if(lifeGalleryFocusContext===context){
        lifeGalleryFocusContext=null;
        $('life-gallery-modal').classList.remove('is-focus-revealing');
        setLifeGalleryTileLock(false);
      }else if(!lifeGalleryFocusContext)setLifeGalleryTileLock(false);}
  };
  const requestGalleryFocus=async(mode)=>{
    const chosen=mode==='frame'?lifeGallerySelectedFrame:null;
    const row=chosen?.row||lifeGalleryOpen;
    const raw=$('life-gallery-revisit-seconds').value.trim();
    const seconds=mode==='frame'?chosen?.atSeconds:raw?Number(raw):NaN;
    if(!row||!Number.isFinite(seconds)||seconds<0||seconds>14400){
      setLifeGalleryFocusStatus('请先选择真实已采样帧，或输入 0～14400 秒的视频时间。','error');return;
    }
    const proceed=await confirmAction({title:'确认主人视频局部补看',
      description:'将读取 '+row.bvid+' 在 '+videoClock(seconds)+' 附近约 12 秒的真实视频画面，可能产生网络与视觉模型费用。仅在真实新观察核验成功后建立本次经历并保存深层片段；同一 BV 在回忆中聚合。不会发送评论或点赞。',
      confirmLabel:'确认补看'});
    if(!proceed)return;
    const context={rowId:row.id,groupRoot:lifeGalleryGroupKey(row),bvid:row.bvid,mode,
      atSeconds:seconds,sourceKey:mode==='frame'?lifeGalleryTileKey(chosen.row,
        {file:chosen.imageFile},chosen.tileIndex):null};
    lifeGalleryFocusContext=context;
    // Keep the current dialog open. The verified target will glow before the
    // new focus frames are inserted near their actual video timestamps.
    setLifeGalleryTileLock(true);
    setLifeGalleryFocusStatus('已确认补看请求，正在核对视频来源与时间窗…','running');
    try{
      const result=await request('/life-video-gallery/focus',{confirm:'OWNER_READ_ONLY_REVISIT',
        galleryId:row.id,bvid:row.bvid,mode,atSeconds:seconds,
        ...(mode==='frame'?{imageFile:chosen.imageFile}:{})});
      setLifeGalleryFocusStatus('补看进行中 · 已受理，等待后台任务…','running');
      void pollGalleryFocus(result.id,context);
    }catch(error){
      const code=String(error.message||error).slice(0,120);
      setLifeGalleryFocusStatus('补看未启动：'+(ownerFocusErrorText(code)||code)+' ['+code+']','error');
      if(lifeGalleryFocusContext===context){lifeGalleryFocusContext=null;setLifeGalleryTileLock(false);}
    }
  };
  $('life-gallery-revisit-frame').addEventListener('click',()=>run(()=>requestGalleryFocus('frame')));
  $('life-gallery-revisit-time').addEventListener('click',()=>run(()=>requestGalleryFocus('time')));
  $('life-gallery-refresh').addEventListener('click',()=>run(loadLifeVideoGallery));
  $('life-gallery-open-latest').addEventListener('click',()=>{if(lifeGalleryRecords[0])openLifeGallery(lifeGalleryRecords[0])});
  $('life-gallery-close').addEventListener('click',closeLifeGallery);
  $('life-gallery-modal').addEventListener('click',event=>{if(event.target===$('life-gallery-modal'))closeLifeGallery()});
  $('life-gallery-back').addEventListener('click',()=>{
    ++lifeGalleryZoomToken;clearGalleryTile();lifeGallerySelectedFrame=null;
    $('life-gallery-revisit-frame').disabled=true;
    $('life-gallery-zoom').hidden=true;$('life-gallery-large-image').removeAttribute('src');
    for(const button of $('life-gallery-grid').querySelectorAll('.life-gallery-frame-tile'))button.setAttribute('aria-pressed','false');
  });
  $('life-gallery-view-frames').addEventListener('click',()=>setLifeGalleryViewMode('frames'));
  $('life-gallery-view-boards').addEventListener('click',()=>setLifeGalleryViewMode('boards'));
  $('life-gallery-view-analysis').addEventListener('click',()=>setLifeGalleryViewMode('analysis'));
  document.addEventListener('keydown',event=>{
    if($('life-gallery-modal').hidden)return;
    // Native confirmAction is the topmost dialog; Escape cancels that decision,
    // not the observation gallery behind it.
    if($('action-confirm-dialog').open||$('action-input-dialog').open)return;
    if(event.key==='Escape')closeLifeGallery();
    if(event.key==='Tab'){
      const available=[...$('life-gallery-modal').querySelectorAll('button:not([disabled]):not([hidden])')].filter(x=>x.offsetParent!==null);
      if(available.length){const at=available.indexOf(document.activeElement);if(event.shiftKey&&at<=0){event.preventDefault();available.at(-1).focus({preventScroll:true})}else if(!event.shiftKey&&at===available.length-1){event.preventDefault();available[0].focus({preventScroll:true})}}
    }
  });
  $('life-gallery-open-current').addEventListener('click',()=>{
    const bvid=$('life-tree-video-link').textContent.slice(0,12);
    const row=galleryForAction(bvid,$('life-tree-video-target')?.dataset.galleryId);
    if(row)openLifeGallery(row);else message('当前观察尚未完成核验，请在回执完成后查看。',true)
  });

  let lastLifeTreeId='',lastLifeTreeFingerprint='',lifeTreeRendered=false;
  let visualAttemptHistoryFingerprint='';
  const visualExecutionText=row=>{
    const outcome=row?.visualOutcome;if(!outcome)return '观察阶段已结束 · 结果未记录';
    if(outcome.code==='visual-evidence-verified')return outcome.status==='cached'?'已核验既有观察（缓存）':'本次视觉证据已核验';
    if(outcome.code==='awaiting-evidence')return '模型返回分析，尚未确认视觉证据';
    if(outcome.status==='failed'&&outcome.stage==='sampling'&&outcome.code==='video_source_ip_rejected')return '观察未完成 · 画面采样 · 视频源网络地址校验未通过（video_source_ip_rejected）。当前视频来源未解析到可用的公网 IP。若使用 Clash、TUN 虚拟网卡或 Fake-IP DNS，请检查代理配置，或暂时关闭虚拟网卡后重试。已有核验画面不受影响。';
    const labels={sampling:'画面采样',dispatch:'派发',preflight:'运行前检查',mcp:'图片工具',runtime:'视觉运行时',cleanup:'运行时清理','image-handoff':'图片交接','vision-model':'视觉模型',evidence:'证据核验',execution:'执行'};
    return (outcome.status==='unknown'?'结果未分类':'观察未完成')+' · '+(labels[outcome.stage]||'执行')+' · '+outcome.code;
  };
  const renderVisualAttemptHistory=(runs,recent=[])=>{
    const rows=(runs||[]).flatMap(run=>(run.steps||[]).flatMap((step,i)=>step.type==='action-start'&&['observe_video','focus_video'].includes(step.action)?[describeLifeVideoAttempt(run,i)]:[])).filter(Boolean).sort((a,b)=>b.at-a.at).slice(0,3);
    const history=$('life-video-attempt-history'),panel=$('life-video-attempt-panel');if(!history||!panel)return;
    const executions=(Array.isArray(recent)?recent:[]).filter(row=>row.visualOutcome&&['video-observe','video-observe-debug'].includes(row.kind)).slice(-3).reverse();
    panel.hidden=!rows.length&&!executions.length;
    const fingerprint=JSON.stringify([rows,executions]);if(fingerprint===visualAttemptHistoryFingerprint)return;
    visualAttemptHistoryFingerprint=fingerprint;history.replaceChildren();
    if(executions.length)history.append(info('实际观察执行 · 本次运行（含主 Session、Life 与手动试运行）'));
    for(const row of executions){
      const item=node('div','','record');item.append(node('div',new Date(row.at).toLocaleTimeString('zh-CN',{hour12:false})+' · '+row.bvid+' · '+visualExecutionText(row)));
      if(!row.visualGalleryId&&row.visualCaptures?.length&&!mobileViewOnly){
        const button=node('button','查看本次实际采样（未作为核验回放）');button.type='button';button.setAttribute('aria-expanded','false');
        const output=node('div');output.hidden=true;
        button.addEventListener('click',()=>{
          if(!output.hidden){output.hidden=true;output.replaceChildren();button.setAttribute('aria-expanded','false');return;}
          output.append(info('仅供主人查验真实采样，不代表模型看懂，不进入已观看图库或记忆；采样保留30分钟。'));
          const grid=node('div','','video-debug-image-grid');
          for(const capture of row.visualCaptures)for(const image of capture.images||[]){
            if(!/^[a-f0-9]{32}$/.test(String(capture.id))||!/^(?:storyboard|focus)-\d{2}\.jpg$/.test(String(image.file)))continue;
            const figure=node('figure'),img=document.createElement('img');img.alt='实际采样 · '+(image.times||[]).join('、')+' 秒';
            img.addEventListener('error',()=>{figure.replaceChildren(info('采样图片已过期或当前不可用。'));},{once:true});
            img.src='/api/bili-duty/video-perception-debug/image/'+capture.id+'/'+image.file;figure.append(img,node('figcaption',img.alt));grid.append(figure);
          }
          output.append(grid);output.hidden=false;button.setAttribute('aria-expanded','true');
        });item.append(button,output);
      }
      history.append(item);
    }
    if(rows.length&&executions.length)history.append(info('Life 决策追溯（可能对应上方同一次执行）'));
    for(const row of rows){
      const item=node('div','','record');item.append(node('div',new Date(row.at).toLocaleTimeString('zh-CN',{hour12:false})+' · '+row.type+' · '+row.result));
      if(!row.success&&row.settled&&row.diagnosticRef){
        const button=node('button','查看原始视图结果');button.type='button';button.disabled=mobileViewOnly;
        const output=node('div');output.hidden=true;button.setAttribute('aria-expanded','false');
        button.addEventListener('click',()=>run(async()=>{
          if(mobileViewOnly)return;
          if(!output.hidden){output.hidden=true;output.replaceChildren();button.setAttribute('aria-expanded','false');return;}
          button.disabled=true;
          try{
            const data=await request('/runtime-vision-attempt?traceId='+encodeURIComponent(row.traceId)+'&ref='+encodeURIComponent(row.diagnosticRef));
            output.replaceChildren(info('模型原始可见回答 · 未核验 · 仅诊断 · 到期自动清理'));
            for(const attempt of data.attempts||[]){const labels={'paired':'批量分镜','single':'单张分镜','single-recovery':'单张补救','dsh-final':'独立 DSH 最终回答'};output.append(node('strong',(labels[attempt.path]||'识图尝试')+' · 分镜 '+attempt.boardIndices.join(', ')+(attempt.truncated?' · 已截断':'')));const pre=node('pre',attempt.text);pre.style.cssText='white-space:pre-wrap;overflow-wrap:anywhere;max-height:24rem;overflow:auto;user-select:text';output.append(pre);}
          }catch{output.replaceChildren(info('原始视图结果已过期、账号范围已变化或不可用；不会从模型描述中补造。'));}
          finally{button.disabled=mobileViewOnly;output.hidden=false;button.setAttribute('aria-expanded','true');}
        }));item.append(button,output);
      }else if(!row.success&&row.settled)item.append(info(row.rawUnavailable||'本次没有可用原始回答。'));
      history.append(item);
    }
    if(rows.length||executions.length)history.append(info('只有可信视觉回执才进入已观察经历。'));
  };
  const loadLifeBehaviorTree=async({background=false}={},pageScope=null)=>{pageScope?.check();
    const svg=$('life-behavior-tree'),status=$('life-behavior-status');if(!svg||!status)return;
    try{
      const [snapshot,liveSnapshot]=await Promise.all([request('/life-agent/decision-traces',undefined,{background,pageScope}),readLiveSnapshot({background}).catch(()=>((pageScope?.check(),{ok:false,active:[]})))]);pageScope?.check();
      renderVisualAttemptHistory(snapshot.runs,liveSnapshot?.recent);
      const latest=(snapshot.runs||[])[0];
      const liveRows=Array.isArray(liveSnapshot?.active)?liveSnapshot.active:[];
      const liveVideoObserve=liveRows.find(x=>x.kind==='video-observe');
      const liveOwnerVideoDebug=liveRows.find(x=>x.kind==='video-observe-debug');
      const currentVideoObservation=liveVideoObserve||liveOwnerVideoDebug;
      const videoTarget=$('life-tree-video-target'),videoLink=$('life-tree-video-link');
      const targetBv=/^BV[0-9A-Za-z]{10}$/.test(String(currentVideoObservation?.bvid||''))?currentVideoObservation.bvid:'';
      // A finished visual stage may publish its verified gallery just after
      // stopping. Keep the last actual observation accessible without claiming
      // it is still in flight. A new live observation takes precedence.
      const lastVideo=(Array.isArray(liveSnapshot?.recent)?liveSnapshot.recent:[]).slice().reverse().find(row=>['video-observe','video-observe-debug'].includes(row.kind));
      const displayVideo=currentVideoObservation||lastVideo;
      const displayBv=/^BV[0-9A-Za-z]{10}$/.test(String(displayVideo?.bvid||''))?displayVideo.bvid:'';
      if(videoTarget&&videoLink){videoTarget.hidden=!displayBv;
        if(displayBv){videoLink.href='https://www.bilibili.com/video/'+displayBv;videoLink.textContent=displayBv+' · 打开视频 ↗';
          videoTarget.dataset.galleryId=displayVideo.visualGalleryId||'';
          const label=videoTarget.querySelector('span');if(label)label.textContent=currentVideoObservation?'当前画面观察目标 · ':'最近画面观察 · ';
          const stage=$('life-tree-video-stage');if(stage)stage.textContent=currentVideoObservation?(currentVideoObservation.title||'正在观察视频')+' · '+new Date(currentVideoObservation.since).toLocaleTimeString('zh-CN')+' · '+(currentVideoObservation.detail||'等待视觉回执')+'（不代表已识图）':(displayVideo.kind==='video-observe-debug'?'主人试运行已结束':'观察阶段已结束')+' · '+new Date(displayVideo.at).toLocaleTimeString('zh-CN')+' · '+visualExecutionText(displayVideo)+' · '+(displayVideo.visualGalleryId?'本次画面回执已保存':'暂无本次回放');}
        else delete videoTarget.dataset.galleryId;
        $('life-gallery-open-current').disabled=!galleryForAction(displayBv,videoTarget.dataset.galleryId)}
      let selected='';const steps=latest?.steps||[];
      const plan=steps.find(x=>x.type==='execution-plan');
      // Life may first inspect an exploration, then execute observe_video or
      // focus_video inside it. The first parent plan is not the last action.
      const startedActions=steps.filter(x=>x.type==='action-start');
      const actionStep=startedActions.slice().reverse().find(x=>
        lifeTreeGroups.some(g=>g.items.some(([a])=>a===x.action)))||startedActions.at(-1);
      const originNode=$('life-action-origin');
      const sourceText=liveOwnerVideoDebug?'主人手动只读视频调试（非 Life 自主行动）':
        liveVideoObserve?'Life 自主观看画面（回执待确认）':latest?lifeOriginLabel(plan):'还没有可关联的行动来源';
      if(originNode){const text=originNode.querySelector('span');if(text)text.textContent=sourceText;}
      // A candidate is not a chosen action. Highlight only a real execution
      // plan or an actual action-start record; use kind when plan.action='act'.
      const actions=[actionStep?.action,actionStep?.kind,plan?.action,plan?.kind];
      selected=String(actions.find(action=>action&&action!=='act'&&action!=='none'&&
        lifeTreeGroups.some(group=>group.items.some(([id])=>id===action)))||'');
      const known=lifeTreeGroups.some(group=>group.items.some(([a])=>a===selected));
      if(!known)selected='';
      // A live, account-scoped visual read outranks an older decision trace.
      // It is only an in-flight state, not a claim that the model understood it.
      if(liveVideoObserve)selected='observe_video';
      const result=steps.slice().reverse().find(x=>
        (x.type==='action-result'||x.type==='execution-result')&&x.action===selected)||
        (!actionStep?steps.slice().reverse().find(x=>x.type==='action-result'||x.type==='execution-result'||x.type==='finish'):null);
      const now=Date.now(),age=Number(latest?.updatedAt||latest?.at||0),fresh=age>0&&now-age<45000;
      // A metadata result for the parent must not mark a nested video read
      // as verified. No matching receipt means initiated but unconfirmed.
      const hasReceipt=!!result;
      const running=(!!latest&&latest.state==='running'&&fresh&&!hasReceipt)||!!currentVideoObservation;
      const considering=running&&!selected;
      const executing=running&&!!selected;
      const finished=!!latest&&latest.state!=='running'&&hasReceipt;
      const stageMap={candidate:'可信候选',choice:'鱼鱼自己的选择',execute:'执行或交给专业能力',receipt:'独立核验结果'};
      const rail=$('life-choice-rail');
      if(rail){
        const hasCandidates=steps.some(x=>x.type==='candidate-scan'||x.type==='candidate-detail');
        const choice=steps.find(x=>x.type==='model-choice');
        const started=steps.some(x=>x.type==='action-start'||x.type==='execution-plan');
        const completed=steps.slice().reverse().find(x=>x.type==='action-result'||x.type==='execution-result');
        const finalResult=String(completed?.result||'');
        const statusMap={
          'not-sent':'未发送','verified':'已核验回执','platform-verified':'平台已核验',
          'capability-launched':'已启动，未证实完整执行',
          'no-actionable-options':'暂时没有可执行机会',
          'voluntary-rest':'鱼鱼选择休息',
          'result-uncertain':'回执不确定，不自动重发'};
        const explanation=latest?.explanation;
        const lifeChoice=choice&&['valid','model-accepted'].includes(choice.code);
        const receiptExplanation={
          'platform-verified':'平台回执已核验','action-verified':'已核验动作回执（非平台送达证明）',
          'voluntary-rest':'鱼鱼本轮自主休息','voluntary-defer':'鱼鱼本轮自主延期',
          'no-opportunity':'本轮无可执行机会','invalid-decision':'模型选择未通过校验',
          'result-uncertain':'结果未知，不能自动重发','host-queued':'已交给主会话，未证实送达',
          'delegated-unconfirmed':'已委派，未证实完成','local-result-unverified':'已有本地结果，尚无独立平台回执',
          'model-unavailable':'模型调用或退避阻断','permission-blocked':'当前权限阻断',
          'budget-deferred':'读取或模型预算延期','platform-rate-limit':'平台限流延期',
          'network-deferred':'网络故障延期','reservation-held':'执行预约占用',
          'approval-pending':'已批准，等待执行回执','approval-review-required':'批准未结算，需核查'};
        const stageDetails={
          candidate:[hasCandidates?'已识别候选来源':'本轮未观察到候选',hasCandidates?'finished':''],
          choice:[!choice?'尚未观察到决定':!lifeChoice?'模型选择未通过校验':choice.action==='skip'?'鱼鱼选择暂不行动':choice.action==='defer'?'鱼鱼选择延期':'鱼鱼已选择行动',choice?'finished':''],
          execute:[started?(running?(explanation?.category==='decision-in-progress'?'等待后续模型选择':'正在执行'):hasReceipt?'已有执行记录':'已选择，待回执'):'尚无执行计划',running?'live':started?'finished':''],
          receipt:[explanation?(receiptExplanation[explanation.category]||'结果尚未独立核验'):completed?(statusMap[finalResult]||'本轮结果请查看诊断'):'尚无本轮回执',explanation?.proof==='platform-receipt'?'finished':explanation?.category==='voluntary-rest'?'unsent':explanation?.category==='result-uncertain'?'blocked':'']
        };
        for(const stage of rail.querySelectorAll('[data-stage]')){
          const info=stageDetails[stage.dataset.stage]||[stageMap[stage.dataset.stage],''];
          const title=stage.querySelector('strong');
          const updated=title.textContent!==info[0]||stage.dataset.state!==info[1];
          title.textContent=info[0];stage.dataset.state=info[1];
          if(updated&&lifeTreeRendered&&!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches){
            stage.classList.remove('is-transitioning');void stage.offsetWidth;stage.classList.add('is-transitioning');
            stage.addEventListener('animationend',event=>{if(event.animationName==='life-step-update')stage.classList.remove('is-transitioning')},{once:true});
          }
        }
      }
      const firstSeen=latest?.id!==lastLifeTreeId;lastLifeTreeId=latest?.id||'';
      const treeFingerprint=JSON.stringify([latest?.id,latest?.state,latest?.updatedAt,selected,result?.result,considering,executing,finished,currentVideoObservation?.since||'',currentVideoObservation?.kind||'',targetBv]);
      const redraw=!lifeTreeRendered||treeFingerprint!==lastLifeTreeFingerprint;
      if(!redraw)return;
      lastLifeTreeFingerprint=treeFingerprint;lifeTreeRendered=true;
      svg.dataset.phase=currentVideoObservation?'executing':considering?'thinking':executing?'executing':finished?'settled':selected?'chosen':'idle';
      const previousTreeActionKey=svg.dataset.activeActionKey||'';
      const retiringAction=svg.querySelector('.life-tree-action-group')?.cloneNode(true);
      const retiringLinks=[...svg.querySelectorAll('.life-tree-edge.is-selected')].map(el=>el.cloneNode(true));
      svg.replaceChildren();
      svg.classList.remove('is-new-action');
      if(firstSeen&&latest){void svg.offsetWidth;svg.classList.add('is-new-action')}
      const overlay=makeTreeSvg('g',{class:'life-tree-links'});svg.appendChild(overlay);
      const nodeGroup=makeTreeSvg('g');svg.appendChild(nodeGroup);
      // Compact action tree: only five stable branches. The concrete action
      // leaf enters when observed, never display every possible tool by default.
      const branches=[
        {title:'生活安排',ids:['execute_read','defer','dismiss','skip','inspect_opportunity']},
        {title:'发现与观看',ids:['browse_home','begin_exploration','inspect_exploration','observe_video','focus_video','inspect_creator_space','inspect_shared_link','inspect_related_content']},
        {title:'交流互动',ids:['review_public','inspect_public_person','consider_social','review_friend','reach_out_friend','talk_to_owner','video_comment','like_shared_dynamic','comment_shared_dynamic','share_video','like_video','other_write']},
        {title:'记忆与体会',ids:['resume_episode','abandon_exploration','review_video_feedback','reflect']},
        {title:'专业协助',ids:['use_capability']}
      ];
      const focusedAction=currentVideoObservation?'observe_video':selected;
      const focusBranch=branches.findIndex(branch=>branch.ids.includes(focusedAction));
      const activeActionKey=focusedAction?JSON.stringify([latest?.id||'',focusedAction,targetBv]):'';
      const animateAction=Boolean(activeActionKey)&&activeActionKey!==previousTreeActionKey;
      const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      svg.dataset.activeActionKey=activeActionKey;
      svg.setAttribute('viewBox','0 0 970 400');
      const path=(fromX,fromY,toX,toY,chosen=false,segment=0)=>{
        const d=`M ${fromX} ${fromY} C ${(fromX+toX)/2} ${fromY}, ${(fromX+toX)/2} ${toY}, ${toX} ${toY}`;
        overlay.appendChild(makeTreeSvg('path',{d,class:'life-tree-edge'}));
        if(!chosen)return;
        const edge=makeTreeSvg('path',{d,class:'life-tree-edge is-selected'+(finished?' is-completed':'')+(animateAction&&!reducedMotion?' is-growing':'')});
        overlay.appendChild(edge);
        if(animateAction&&!reducedMotion){const length=Math.ceil(edge.getTotalLength?.()||300)+2;
          edge.style.setProperty('--life-edge-length',String(length));
          edge.style.setProperty('--life-edge-delay',segment===2?'760ms':'110ms');}
        if(running){const delayed=animateAction&&!reducedMotion;
          const flow=makeTreeSvg('path',{d,class:'life-tree-flow-overlay'+(delayed?' is-delayed':'')});
          overlay.appendChild(flow);
          if(delayed)edge.addEventListener('animationend',event=>{
            if(event.animationName==='life-edge-grow')flow.classList.remove('is-delayed');
          },{once:true});}
      };
      const rect=(x,y,w,h,chosen=false,parent=nodeGroup)=>parent.appendChild(makeTreeSvg('rect',{x,y,width:w,height:h,rx:13,class:'life-tree-node'+(chosen?' is-selected':'')+(chosen&&running?' is-executing':'')}));
      const label=(x,y,text,secondary=false,parent=nodeGroup)=>parent.appendChild(makeTreeSvg('text',{x,y,'text-anchor':'middle',class:secondary?'life-tree-subtext':'life-tree-text'},text));
      rect(20,161,188,76,true);label(114,192,liveOwnerVideoDebug?'主人只读调试':'🐟 Life 自主生活');label(114,213,liveOwnerVideoDebug?'仅供诊断 · 非 Life 选择':'真实选择 · 不预设动作',true);
      for(const [i,branch] of branches.entries()){
        const y=18+i*76,active=i===focusBranch;
        path(208,199,330,y+30,active,1);
        if(!active){rect(330,y,210,60);label(435,y+26,branch.title);label(435,y+45,'行为类型',true);continue;}
        const actionGroup=makeTreeSvg('g',{class:'life-tree-action-group'+(animateAction&&!reducedMotion?' is-entering':'')});nodeGroup.appendChild(actionGroup);
        const branchGroup=makeTreeSvg('g',{class:'life-tree-active-branch'});actionGroup.appendChild(branchGroup);
        rect(330,y,210,60,true,branchGroup);label(435,y+26,branch.title,false,branchGroup);label(435,y+45,'本轮有实际行为',true,branchGroup);
        path(540,y+30,640,y+30,true,2);
        const leafGroup=makeTreeSvg('g',{class:'life-tree-active-leaf'});actionGroup.appendChild(leafGroup);
        rect(640,y+3,300,54,true,leafGroup);
        const title=currentVideoObservation?currentVideoObservation.title:
          (lifeTreeGroups.flatMap(g=>g.items).find(([a])=>a===focusedAction)?.[1]||'已选行动');
        label(790,y+25,title.slice(0,18),false,leafGroup);
        label(790,y+43,currentVideoObservation?(targetBv?'当前视频 '+targetBv:(liveOwnerVideoDebug?'主人只读验收 · 非 Life 决策':'真实画面读取 · 回执待确认')):
          (executing?'执行中':finished?'本轮已经结算':'最近一次选择'),true,leafGroup);
      }
      if(previousTreeActionKey&&previousTreeActionKey!==activeActionKey&&!reducedMotion){
        if(retiringAction){retiringAction.classList.remove('is-entering');retiringAction.classList.add('is-leaving');retiringAction.setAttribute('aria-hidden','true');retiringAction.querySelectorAll('[tabindex]').forEach(el=>el.removeAttribute('tabindex'));svg.appendChild(retiringAction);
          retiringAction.addEventListener('animationend',()=>retiringAction.remove(),{once:true});}
        for(const old of retiringLinks){old.classList.remove('is-growing');old.classList.add('is-leaving');overlay.appendChild(old);old.addEventListener('animationend',()=>old.remove(),{once:true});}
      }
      // Click the actual running video action node to inspect already verified
      // stills. Pending/unverified attempts do not create visual gallery data.
      if(liveVideoObserve&&targetBv){
        const selectedNodes=[...nodeGroup.querySelectorAll('rect.life-tree-node.is-selected')];
        const videoNode=selectedNodes.at(-1);
        if(videoNode){
          videoNode.setAttribute('role','button');videoNode.setAttribute('tabindex','0');
          videoNode.setAttribute('aria-label','查看当前视频行动已经核验的画面拼图');
          videoNode.style.cursor='pointer';
          const open=()=>{
            const row=galleryForAction(targetBv,currentVideoObservation.visualGalleryId);
            if(row)openLifeGallery(row);else message('这轮观察的画面尚未核验完成；有结果后会出现拼图。',true);
          };
          videoNode.addEventListener('click',open);
          videoNode.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();open()}});
        }
      }
      const visualAttempt=latest?describeLifeVideoAttempt(latest):null;
      const selectedVisual=visualAttempt?.action===selected?visualAttempt:null;
      const tr=latest?new Date(Number(actionStep?.at||latest.at)).toLocaleTimeString('zh-CN',{hour12:false}):'';
      const outcome=String(result?.result||'');
      const selectedStatus=selectedVisual?.settled?(selectedVisual.success?'is-confirmed':'is-unsent'):outcome==='not-sent'?'is-unsent':
        outcome==='verified'||outcome==='platform-verified'?'is-confirmed':
        outcome?'is-pending':'';
      if(!currentVideoObservation&&selected&&selectedStatus){for(const box of nodeGroup.querySelectorAll('.life-tree-node.is-selected'))box.classList.add(selectedStatus)}
      if(considering){const rootBox=svg.querySelector('.life-tree-node.is-selected');rootBox?.classList.add('is-thinking')}
      if(!currentVideoObservation&&finished&&selected){for(const box of nodeGroup.querySelectorAll('.life-tree-node.is-selected'))box.classList.add('is-completed')}
      const receiptMessage={'not-sent':'未发送','verified':'动作已核验','platform-verified':'平台已核验','capability-launched':'专业 Agent 已启动，不代表观看完成','no-actionable-options':'本轮没有可执行机会','voluntary-rest':'鱼鱼选择休息','video-feedback-considered':'已回顾真实视频反馈','episode-step-limit':'生活片段本轮已到上限'};
      const actionName=lifeTreeGroups.flatMap(g=>g.items).find(x=>x[0]===selected)?.[1];
      const nextStatus=currentVideoObservation?(liveOwnerVideoDebug?'主人视频验收进行中':'Life 视觉观察进行中 · 真实结果待核验'):
        latest?`最近决策 ${tr} · ${actionName||'尚未选中执行动作'} · ${selectedVisual?.result||receiptMessage[outcome]||(!outcome?(selected&&actionStep?'已发起但缺少完成回执':'尚无执行回执'):'具体结果见运行诊断')}${running?' · 执行中':''}`:'还没有可展示的真实决策；下方节点仅是已接线的能力类别。';
      const statusChanged=status.textContent!==nextStatus;
      status.textContent=nextStatus;
      status.dataset.outcome=!currentVideoObservation&&selectedVisual?.settled?(selectedVisual.success?'verified':'failed'):'';
      if(statusChanged&&latest){status.classList.remove('is-arriving');void status.offsetWidth;status.classList.add('is-arriving')}
      if(firstSeen&&selected)svg.setAttribute('data-latest-action',selected);
    }catch(e){pageScope?.check();renderVisualAttemptHistory([]);const target=$('life-tree-video-target');if(target)target.hidden=true;status.textContent='暂时无法取得真实决策轨迹，行动树不会模拟活动。';const span=$('life-action-origin')?.querySelector('span');if(span)span.textContent='来源暂时无法取得';svg.replaceChildren()}
  };
  const loadLifeDecisionTraces=async(pageScope=null)=>{pageScope?.check();
    const status=$('life-traces-status'),list=$('life-traces-list');list.replaceChildren();
    try{
      const data=await request('/life-agent/decision-traces',undefined, {pageScope});
      const runs=data.runs||[];
      status.textContent=`当前账号最近 7 天 ${runs.length} 轮（最多保留 60 轮）。每轮只读归类 Life 选择、执行阻断与真实回执；模型选择不等于执行成功。无私信原文、完整提示词、模型原始理由或目标 ID；无法推断模型内部思维链。`;
      const explanations={
        'decision-in-progress':'正在考虑，尚无可核验决定','execution-in-progress':'已选中动作，执行尚未结算','choice-awaiting-result':'Life 已选择，等待执行结果','decision-review-required':'决策记录长时间未结算，需核查',
        'approval-pending':'Life 已批准，等待独立执行回执','receipt-unsettled':'已有执行回执，但本轮尚未结算，需核查','approval-review-required':'已批准但未结算，需核查原事务，禁止自动补发',
        'platform-verified':'已有平台核验成功回执','action-verified':'有动作核验回执，但不能据此声称平台已送达',
        'delegated-unconfirmed':'已委派专业能力，尚未证实完成','host-queued':'主会话已排队，尚未证实送达',
        'invalid-decision':'模型输出或选择未通过校验，不能视为鱼鱼主动放弃',
        'voluntary-rest':'Life 本轮明确选择休息／不行动','voluntary-defer':'Life 本轮明确选择延期',
        'no-opportunity':'本轮没有可执行机会，不能视为鱼鱼拒绝',
        'evidence-insufficient':'关键证据不足，技术侧未提供完整行动依据',
        'permission-blocked':'当前授权或权限阻断，未执行','budget-deferred':'共享预算或模型额度不足，技术延期',
        'platform-rate-limit':'平台限流，技术延期','network-deferred':'网络退避，技术延期',
        'reservation-held':'已有执行预约或锁占用，技术等待','resource-deferred':'Life 资源调度繁忙，未形成有效执行',
        'account-unavailable':'账号未核验或已切换，拒绝执行','model-unavailable':'模型失败或退避，不是鱼鱼主动沉默',
        'read-unavailable':'平台只读未取得可信结果','technical-blocked':'技术或安全门禁阻断，具体原因见下方步骤',
        'technical-error':'本轮发生技术错误，不能冒充完成','execution-failed':'执行失败或未发送，不能当作成功',
        'result-uncertain':'外部结果未知，保持安全冻结，不自动重发',
        'mixed-outcomes':'本轮包含成功与失败／阻断，无法按单一动作确认整体结果；不自动重发',
        'local-only':'仅本地考虑或处理，未发生平台发送','local-result-unverified':'只有本地结果分类，没有独立平台成功证明',
        'choice-without-receipt':'Life 已选择，但没有对应执行回执','candidates-only':'仅有候选记录，未观察到 Life 决定',
        'evidence-unresolved':'当前记录不足，无法判断本轮最终原因'};
      const commentExplanations={
        'offered':'评论曾出现在本轮可选菜单','no-verified-public-evidence':'评论未提供：缺少可信公开视频证据',
        'comment-permission-off':'评论未提供：主人未开启授权','comment-quota-off':'评论未提供：额度限制',
        'missing-verified-title':'评论未提供：缺少核验标题','episode-or-write-aftercare':'评论未提供：本轮处于片段续行或写入后处理'};
      const labels={start:'开始本轮', 'candidate-scan':'可信候选筛选','candidate-detail':'候选事件详情（匿名类型）','model-input':'模型实际输入范围（摘要／指纹）','model-output':'模型调用返回（长度与耗时）','execution-plan':'执行计划与目标（脱敏）','execution-result':'动作执行结果（不代表平台送达）','event-resolution':'单条事件结算','quota-reserved':'模型额度预约','video-round-feedback':'视频轮次回执（非观看证明）','video-visual-attempt':'视觉观察来源（不代表模型计费账单）','video-comment-summary':'视频 Agent 原创主评论诊断（非观看证明）','unknown-stage':'未识别诊断阶段（不代表动作失败）','model-call':'调用生活模型','model-choice':'模型决策校验','preflight':'执行前核验','action-start':'开始执行能力','action-result':'执行结果／回执','read-result':'平台只读结果（脱敏分类）','memory-projection':'已核验经历写入记忆队列','experience-yield':'本轮只读是否产生新证据','next-wake':'后续自主考虑机会','event-settlement':'事件账本结算',journal:'保存本轮记录',finish:'本轮结束',error:'技术错误',blocked:'安全门禁阻止'};
      for(const [i,item] of runs.entries()){
        const details=node('details','','record');if(i===0)details.open=true;
        const actionResult=(item.steps||[]).slice().reverse().find(step=>step.type==='action-result');
        const onlyShadow=/^social-shadow-/.test(String(actionResult?.result||''));
        const traceLabels={'approval-pending':'Life 已同意 · 等待动作执行与回执','approval-unsettled':'Life 已同意 · 回执超时未结算（需核查）','decision-running':'模型／决策仍在处理','decision-unsettled':'决策记录长时间未结算（需核查）',failed:'本轮技术失败',blocked:'本轮被安全门禁阻止','platform-verified':'平台发送已核验','action-verified':'动作回执已核验', 'result-uncertain':'回执不确定，禁止自动重发','decision-finished':'本轮结束（不等于发送成功）'};
        const p=item.explanation?.progress;
        const readProgress=p?.discussionReads>0&&p?.continuationError==='invalid-model-output'&&['local-result-unverified','mixed-outcomes','invalid-decision'].includes(item.explanation?.category);
        const turnStatus=onlyShadow?'历史影子记录（旧版、未发送）':readProgress?'已读取公开讨论 · 后续模型决策校验失败':
          explanations[item.explanation?.category]||traceLabels[item.presentation]||'状态未识别（需核查）';
        const summary=node('summary',`${formatLocalTime(new Date(item.at).toISOString())} · ${item.trigger==='manual'?'手动考虑':item.trigger==='social'?'社交快速考虑':item.trigger==='video-agent-result'?'视频 Agent 完成回执':item.mode==='willingness'?'Life 意愿判断':'自动生活'} · ${turnStatus} · 调试号 ${item.id.slice(0,8)}`);
        details.appendChild(summary);
        const visualAttempt=describeLifeVideoAttempt(item);
        if(visualAttempt)details.appendChild(node('p',
          '视觉子动作：'+visualAttempt.type+' · '+visualAttempt.result+
          '。上层元数据成功不代表这次识图成功。','muted'));
        if(item.explanation){
          const x=item.explanation;
          if(p?.discussionReads>0)details.appendChild(node('p',`已核验公开讨论读取 ${p.discussionReads} 次，共取得 ${p.discussionEntries} 条讨论证据${p.newEvidenceReads?'（有新增证据）':''}。不代表平台写入成功。`,'muted'));
          if(p?.memoryQueued>0)details.appendChild(node('p',`经历记忆队列已接收 ${p.memoryQueued} 次；最终持久化需另行核验。`,'muted'));
          if(p?.continuationError==='invalid-model-output')details.appendChild(node('p','后续模型输出未通过协议校验，未执行该选择；已核验的前序结果仍然有效。不是主动结束的证明。','muted'));
          const proofNames={'none':'尚无结果证据','model-choice':'仅有模型选择','local-receipt':'仅有本地执行分类／回执','platform-receipt':'平台回执已核验','technical-status':'技术状态／阻断证据'};
          details.appendChild(node('p',`本轮归类：${explanations[x.category]||'尚无法解释'} · 依据：${proofNames[x.proof]||'未核实'}。这是脱敏轨迹归类，不是对模型内心原因的证明。`,'muted'));
          if(commentExplanations[x.commentOpportunity])details.appendChild(node('p',commentExplanations[x.commentOpportunity]+'；是否发表评论还取决于 Life 选择和实际执行回执。','muted'));
          const restReasonNames={'need-rest':'想休息','not-now':'暂时不想行动','not-interested':'暂时不感兴趣','need-evidence':'认为证据不足','avoid-disturb':'不想打扰','no-priority':'暂时没有优先事项'};
          if(x.actor==='life'&&restReasonNames[x.restReason])details.appendChild(node('p',`Life 提供的可公开休息类别：${restReasonNames[x.restReason]}（不是独立验证的内心因果）。`,'muted'));
        }
        for(const step of item.steps||[]){
          const restReasonNames={'need-rest':'想休息一会儿','not-now':'暂时不想继续','not-interested':'对当前机会没有兴趣','need-evidence':'觉得证据不足','avoid-disturb':'不想打扰别人','no-priority':'暂时没有想优先做的事'};
          const visualSourceNames={'reused-memory':'复用已有可回忆证据（未重新识图）','reused-cache':'复用识图缓存',
            'new-overview':'新的全局画面观察','new-focus-evidence':'新增局部画面证据','retry-after-failure':'前一次失败后再次尝试'};
          const modelRunNames={'not-invoked':'未调用识图','cache-hit-reported':'识图接口报告缓存命中',
            'analysis-reported':'识图接口报告已分析（非计费回执）',
            'attempt-reported':'分镜回执记录了模型识图尝试（非计费回执）','unknown':'是否新调用模型未知'};
          const verificationNames={'not-run':'未执行','verified':'可信回执已通过','unverified':'未取得可信回执'};
          const fields=Object.entries(step).filter(([k])=>!['type','at'].includes(k)).map(([k,v])=>
            k==='restReasonCode'?`鱼鱼给出的休息原因类别=${restReasonNames[v]||'未提供安全类别'}`:
            k==='attemptKind'?`观察来源=${step.verification!=='verified'&&v==='new-focus-evidence'?'新增局部画面尚未核实':step.verification!=='verified'&&v==='new-overview'?'全局画面尚未核实':visualSourceNames[v]||'未知'}`:
            k==='modelRun'?`模型状态=${modelRunNames[v]||'未知'}`:
            k==='verification'?`核验结果=${verificationNames[v]||'未知'}`:
            `${k}=${Array.isArray(v)?v.join(','):v&&typeof v==='object'?JSON.stringify(v):v}`).join(' · ');
          const shadowHints={'social-shadow-reply':'只读影子倾向回复，实际没有发送','social-shadow-defer':'只读影子选择延期，实际没有发送','social-shadow-silent':'只读影子选择沉默，实际没有发送','social-shadow-quota':'影子额度不足，实际没有发送','social-shadow-invalid':'影子结果不合规，实际没有发送','social-shadow-revoked':'影子授权已撤销，实际没有发送'};
          const continuationEndNames={'episode-choice-limit':'已达到本轮后续考虑次数上限；并非自主休息，未关闭已有探索','episode-time-limit':'本轮资源时间窗口结束；保留原探索，等待下次自主考虑','episode-step-limit':'历史版本：达到本段探索步骤边界；并非自主休息','model-quota':'当日生活模型额度已用尽；保留原探索','model-global-quota':'总体模型额度已用尽；保留原探索','social-attention-yield':'让行社交；保留原探索供下次自主选择'};
          const voluntaryStopNames={'fish-chose-rest':'Life 选择暂时休息','fish-chose-enough-evidence':'Life 认为现有资料已经足够','fish-chose-prefer-text':'Life 希望先看文字资料','fish-chose-not-interested':'Life 暂无继续兴趣','fish-chose-later':'Life 选择以后再考虑','fish-chose-to-stop':'Life 选择结束本段探索'};
          const hint=step.type==='journal'&&['continuation-verified','continuation-stopped'].includes(step.code)?continuationEndNames[step.reason]||'':step.type==='model-choice'&&step.modelScene==='life-continuation'&&step.action==='stop'?voluntaryStopNames[step.code]||'':step.type==='action-result'?shadowHints[step.result]:'';
          const stepLabel=step.type==='error'&&!step.code?'旧版未识别诊断步骤（不能作为技术错误证据）':labels[step.type]||step.type;
          const line=node('p',`${formatLocalTime(new Date(step.at).toISOString())} · ${stepLabel}${fields?' · '+fields:''}${hint?' · '+hint:''}`,'muted');details.appendChild(line);
        }
        list.appendChild(details);
      }
      if(!runs.length)add(list,info('当前账号尚无新版的决策步骤记录。安装本补丁并重启后，点击「现在让鱼鱼考虑一次」，然后在这里刷新。'));
    }catch(e){pageScope?.check();status.textContent='决策链暂不可用：'+String(e?.message||e).slice(0,120)}
  };
  $('life-traces-refresh').addEventListener('click',()=>run(loadLifeDecisionTraces));
  const loadReadActionExecutions=async()=>{
    const status=$('read-action-executions-status'),list=$('read-action-executions-list');list.replaceChildren();
    try{
      const data=await request('/read-action-executions');
      status.textContent=`Node/Python 共用只读动作 · 正在执行/安全隔离 ${data.active||0} 条 · 已达到核查门槛 ${data.interrupted||0} 条 · 最近回执 ${(data.recent||[]).length} 条。`;
      for(const item of (data.pending||[]).slice(0,12)){
        const line=node('div','','record');add(line,info('动作 '+(item.operation||'unknown')+' · '+(item.source||'unknown')+' · '+(item.state||'unknown')+' · '+(item.at?formatLocalTime(new Date(item.at).toISOString()):'开始时间未知')));
        if(item.needsReview) add(line,info('系统会在确认原进程已退出且安全条件满足后自动结束遗留预约；状态不明时保持隔离，不会重复访问 B站。'));
        list.appendChild(line);
      }
      const label={'tool-returned':'工具已返回（未核验业务事实）','tool-rejected':'工具返回拒绝','call-failed-or-unverified':'调用失败或结果不可核实','manual-review-no-replay':'开发者复核释放，未自动重放','auto-recovered-unverified':'已自动关闭中断预约，未重新访问平台'};
      const failureLabel={'account-auth':'账号未登录或凭据失效','platform-rate-limit':'平台限流／风控','platform-permission':'平台权限拒绝','platform-timeout':'平台超时','not-found':'资源不存在','invalid-response':'返回资料未通过核验','invalid-argument':'平台参数错误','platform-rejected-other':'平台／插件返回失败，原因未明','read-budget-cooldown':'本地读取额度或风控冷却','reservation-held':'同一读取仍被预约','account-unavailable':'账号作用域不可用','network-timeout':'读取超时','transport-or-adapter-error':'工具调用异常'};
      for(const item of (data.recentGroups||data.recent||[]).slice(0,15))add(list,info(
        (label[item.state]||item.state||'未知')+' · '+(item.operation||'unknown')+' · '+(item.source||'unknown')+
        (item.code?' · 原因：'+(failureLabel[item.code]||item.code):'')+
        (item.reservationReason?' · 预约核验：'+({'adapter-proof-mismatch':'内置 Python 身份凭据未匹配','legacy-parent-mismatch':'旧预约的直接父进程不匹配','owner-not-running':'原预约进程不可核验','record-invalid':'预约记录不符合当前调用','other-reservation':'另一读取入口占用／中断待核查'}[item.reservationReason]||'未识别'):'')+
        (item.count>1?' · 近期重复 '+item.count+' 次':'')+
        ' · '+(item.at?formatLocalTime(new Date(item.at).toISOString()):'时间未知')));
      if(!data.active&&!(data.recent||[]).length)add(list,info('还没有经过这条 JavaScript 共享执行入口的真实平台读取回执。'));
    }catch(e){status.textContent='读取共享执行状态失败：'+String(e?.message||e).slice(0,100)}
  };
  $('read-action-executions-refresh').addEventListener('click',()=>run(loadReadActionExecutions));
  const loadOutboundActionExecutions=async()=>{
    const status=$('outbound-action-executions-status'),list=$('outbound-action-executions-list');list.replaceChildren();
    try{
      const data=await request('/outbound-action-executions');
      status.textContent=`当前账号待核查外发记录 ${data.locks||0} 条 · 最近平台已确认回执 ${(data.recent||[]).length} 条。已成功的同日防重锁不算待核查；没有自动重发或解锁入口。`;
      const names={dm:'私信',comment:'视频评论', 'dynamic-comment':'动态评论',follow:'关注',unfollow:'取关'};
      for(const item of (data.pending||[]).slice(-15).reverse())
        add(list,info(`${names[item.kind]||'外发动作'} · ${item.state==='receipt-recorded-marker-review'?'平台回执已记录，但冻结标记仍在，需人工核实':'发送结果未核实，仍禁止自动重发'} · ${item.at?formatLocalTime(new Date(item.at).toISOString()):'时间未知'}`));
      for(const item of (data.recent||[]).slice(0,15))
        add(list,info(`${names[item.kind]||'外发动作'} · 平台已返回可核验回执 · ${item.at?formatLocalTime(new Date(item.at).toISOString()):'时间未知'}`));
      if(!(data.pending||[]).length&&!(data.recent||[]).length)add(list,info('本账号还没有经过新协调层的外发动作记录。'));
    }catch(e){status.textContent='外发状态暂不可用：'+String(e?.message||e).slice(0,100)}
  };
  $('outbound-action-executions-refresh').addEventListener('click',()=>run(loadOutboundActionExecutions));
  const loadTodoTransactions=async()=>{
    const status=$('todo-transactions-status');
    // Repeated refreshes must not leave behind an obsolete unlock control.
    const previous=$('todo-transactions-recover');if(previous)previous.remove();
    try{
      const data=await request('/owner-todos/transactions');
      status.textContent=data.held?'待办事务存在中断或正在由另一进程修改'+(data.needsReview?'，可人工核对后解除':'，暂不可解除'):'待办读改写事务没有未完成锁。';
      if(data.held&&data.needsReview){
        const b=btn('核实进程已结束后解除事务锁',async()=>{
          if(!await confirmAction({title:'请确认操作',description:'务必先核对原待办及进程状态。只解除锁，不补写执行结果。确定？'}))return;
          const r=await request('/owner-todos/transactions/recover',{confirm:true});message(r.note||r.error||'已处理');await loadTodoTransactions();
        });b.id='todo-transactions-recover';status.parentElement.appendChild(b);
      }
    }catch(e){status.textContent='读取待办事务状态失败：'+String(e?.message||e).slice(0,100)}
  };
  $('todo-transactions-refresh').addEventListener('click',()=>run(loadTodoTransactions));

  // The owner-facing board is the primary view. Secondary management reads remain
  // available in exactly one opt-in pane; no duplicate read-only cards on load.
  const showLifePlanTool=(tool,open=true)=>{
    const panel=$('life-plan-admin');
    const normalized=tool==='source'?'source':'todo';
    const todo=$('life-todo-section'),source=$('life-opportunities-section');
    if(!panel||!todo||!source)return;
    todo.hidden=normalized!=='todo';source.hidden=normalized!=='source';
    document.querySelectorAll('[data-life-plan-tool]').forEach(button=>{
      button.setAttribute('aria-pressed',String(button.dataset.lifePlanTool===normalized));
    });
    if(open){panel.open=true;panel.scrollIntoView?.({block:'nearest',behavior:'smooth'});}
  };
  document.querySelectorAll('[data-life-plan-tool]').forEach(button=>{
    button.addEventListener('click',()=>showLifePlanTool(button.dataset.lifePlanTool,false));
  });
  document.querySelectorAll('[data-life-plan-open]').forEach(button=>{
    button.addEventListener('click',()=>showLifePlanTool(button.dataset.lifePlanOpen,true));
  });
  // A record's historical decision and this round's eligibility are distinct facts.
  // Provenance links must be derived only from verified BV/UID fields.
  let lifePlansSource=null, lifePlansFilter='all';
  const planSourceLinks=(row,kind)=>{
    const validBV=bv=>/^BV[0-9A-Za-z]{10}$/.test(String(bv||''));
    const validUID=uid=>/^[1-9]\d{0,18}$/.test(String(uid||''));
    const links=[],seen=new Set();
    const push=(url,label)=>{if(!seen.has(url)){seen.add(url);links.push({url,label})}};
    if(validBV(row?.bvid))push('https://www.bilibili.com/video/'+row.bvid,'来源视频');
    if(validBV(row?.origin?.commentBvid))push('https://www.bilibili.com/video/'+row.origin.commentBvid,'来源评论所在视频');
    if(kind==='opportunity'&&validBV(row?.selectedBvid))push('https://www.bilibili.com/video/'+row.selectedBvid,'本次已选视频');
    if(kind==='opportunity')for(const video of (Array.isArray(row?.videos)?row.videos:[]).slice(0,2)){
      if(validBV(video?.bvid))push('https://www.bilibili.com/video/'+video.bvid,'有核验来源的候选视频');
    }
    // The author of an accepted task is not automatically its original source.
    if(kind==='todo'&&validUID(row?.uid)&&['inspect_creator_videos','unfollow_creator'].includes(row?.type))
      push('https://space.bilibili.com/'+row.uid,'待查看的主页');
    return links.slice(0,3);
  };
  const planOpportunityState=e=>{
    const s=String(e.status||'pending'),eligible=e.eligible===true,at=Number(e.nextAt)||0;
    const nextTime=at>Date.now()?'预计 '+formatLocalTime(new Date(at).toISOString())+' 后可重新考虑':'到下一次符合条件的自主轮次可再考虑';
    if(s==='inspect')return {stage:'已决定核实',next:'历史记录显示鱼鱼曾决定核实；是否真正取得资料以动作回执为准，本次不会重复提交。',tone:'done'};
    if(s==='review')return {stage:'公开证据已复核',next:'这次公开交流证据复核已结束，记录保留供后续回顾。',tone:'done'};
    if(s==='dismiss')return {stage:'鱼鱼已经放下',next:'这是鱼鱼明确结束的决定，不因页面刷新自动重开。',tone:'closed'};
    if(s==='skip'||s==='defer')return {stage:s==='skip'?'本轮暂不继续':'鱼鱼选择稍后',next:eligible?'延期已过；仍需新一轮真实候选筛选，不代表必须采取行动':nextTime,tone:eligible?'ready':'waiting'};
    if(s==='error')return {stage:'读取暂未成功',next:eligible?'可在新一轮核实来源后重新考虑':nextTime,tone:'waiting'};
    if(s==='pending')return {stage:'尚未决定',next:eligible?'等待 Life 从合格菜单自主选择':'来源或条件未满足；此记录尚未成为可选动作',tone:eligible?'ready':'waiting'};
    return {stage:'已有历史决定',next:eligible?'可进入新的候选筛选':'此轮不可重复执行，历史仍保留',tone:'waiting'};
  };
  const renderUnifiedLifePlans=()=>{
    const list=$('life-plan-hub-grid'),badge=$('life-plan-hub-total');if(!list||!badge)return;
    const items=[];
    for(const e of lifePlansSource?.opportunities||[]){
      const state=planOpportunityState(e);
      items.push({kind:['discussion-read','interest-milestone','selection-curiosity','public-person-observation'].includes(e.source)?'cue':'opportunity',
        title:String(e.topic||e.title||e.question||'从真实经历发现的生活线索').slice(0,120),
        origin:({'discussion-read':'来自评论阅读','interest-milestone':'来自跨日选片','selection-curiosity':'来自自主选片或观察的好奇线索（不是待办）','public-person-observation':'来自公开交流'})[e.source]||'已核实的公开资料',
        ...state,links:planSourceLinks(e,'cue'),at:Number(new Date(e.lastAt||e.at||0))||0,createdAt:e.at||e.createdAt,lastAt:e.lastAt||e.updatedAt,nextAt:e.nextAt});
    }
    for(const link of lifePlansSource?.sharedBiliLinksHistory||[]){
      if(link.kind!=='video'||!['owner-shared-bili-link','friend-shared-bili-link'].includes(link.source))continue;
      const v=link.videoObservation,full=['fresh','cached'].includes(v?.kind),partial=v?.kind==='partial';
      items.push({kind:'opportunity',title:String(link.title||'分享视频').slice(0,120),
        origin:link.source==='owner-shared-bili-link'?'主人私信分享':'好友私信分享',
        stage:full?(v.kind==='cached'?'已复用核验画面':'已观察采样画面'):partial?'部分视觉观察':v?.kind==='speech-only'?'已读取字幕或转写':link.status==='inspected'?'公开资料已核实':planOpportunityState(link).stage,
        next:full?`该次已有 ${v.frameCount} 帧可信采样回执；不代表完整播放，是否继续探索仍由 Life 决定。`:partial?`已有 ${v.frameCount} 格局部描述，不是完整观看；不会自动生成补看任务。`:v?.kind==='speech-only'?'尚无完整视觉回执；不是观看完成。':'只表示这次分享的当前状态，不是已接受的待办。',
        tone:full?'done':'waiting',links:[],at:Number(v?.at)||Number(new Date(link.at))||0,createdAt:link.at,lastAt:v?.at});
    }
    for(const x of lifePlansSource?.intentions||[]){
      const state=String(x.status||'');
      items.push({kind:'opportunity',title:String(x.goal||x.selectedTitle||'继续一次自主探索').slice(0,120),
        origin:'来自鱼鱼自己产生的探索意愿',
        stage:({'ready':'准备继续','inspected':'已核实资料','completed':'已经结束','abandoned':'鱼鱼已经放下','paused':'等待技术恢复'})[state]||'正在整理',
        next:['ready','inspected'].includes(state)&&x.episodeStatus!=='review'?'具备后续考虑可能；是否继续仍由 Life 决定':state==='completed'?'探索片段已经结束；不等于所有视频都完整看过':state==='abandoned'?'鱼鱼已经结束这段探索':'当前不自动推进，可在详细记录核对',
        tone:['ready','inspected'].includes(state)?'ready':'done',links:planSourceLinks(x,'opportunity'),at:Number(new Date(x.at||x.episodeStartedAt||0))||0,createdAt:x.at||x.episodeStartedAt,lastAt:x.updatedAt||x.lastAt,nextAt:x.nextAt});
    }
    for(const row of lastOwnerTodos?.allItems||[]){
      items.push({kind:'todo',title:String(row.title||row.topic||todoTypeNames[row.type]||'已接下的一件事').slice(0,120),
        origin:'已接受的待办 · '+(todoTypeNames[row.type]||'只读任务'),
        stage:todoStatusNames[row.status]||'待核实',
        next:row.status==='uncertain'?'结果待核对，不会自动重试':row.status==='done'?'已有完成状态；可在详情核对回执':row.status==='deferred'?'到期后才会重新成为可选行动':row.status==='open'?'可以进入 Life 规划，但不保证本轮选择':'在详情中查看下一步',
        tone:row.status==='done'?'done':row.status==='open'?'ready':'waiting',links:planSourceLinks(row,'todo'),at:Number(new Date(row.updatedAt||row.createdAt||0))||0,createdAt:row.createdAt,lastAt:row.updatedAt,completedAt:row.completedAt,nextAt:row.dueAt});
    }
    const count={cue:0,opportunity:0,todo:0};for(const x of items)count[x.kind]++;
    badge.textContent=items.length+' 条记录 · '+count.cue+' 线索 / '+count.opportunity+' 契机 / '+count.todo+' 待办';
    const overviewCounts={cue:'life-flow-cues',opportunity:'life-flow-opportunities',todo:'life-flow-todos'};
    for(const [kind,id] of Object.entries(overviewCounts)){
      const el=$(id);if(el)el.textContent=String(count[kind])+' 条';
    }
    document.querySelectorAll('[data-life-plan-overview]').forEach(button=>
      button.setAttribute('aria-pressed',String(button.dataset.lifePlanOverview===lifePlansFilter)));
    document.querySelectorAll('[data-life-plan-filter]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.lifePlanFilter===lifePlansFilter)));
    list.replaceChildren();
    const filtered=items.filter(x=>lifePlansFilter==='all'||x.kind===lifePlansFilter).sort((a,b)=>b.at-a.at).slice(0,36);
    if(!filtered.length){list.appendChild(node('div',items.length?'该分类暂时没有记录。':'目前还没有可展示的生活线索或待办。','life-plan-empty'));return}
    const kindNames={cue:'💡 生活线索',opportunity:'🧭 生活契机',todo:'📝 已接受待办'};
    for(const item of filtered){
      const card=node('article','','life-plan-item');card.dataset.kind=item.kind;card.dataset.tone=item.tone||'waiting';
      const head=node('div','','life-plan-item-head');add(head,node('span',kindNames[item.kind],'life-plan-kind'),node('span',item.stage,'life-plan-stage'));
      add(card,head,node('h4',item.title),node('p',item.origin,'life-plan-sub'));
      const times=node('div','','life-plan-times');
      const stamp=(label,value)=>{if(value&&Number.isFinite(new Date(value).getTime())&&new Date(value).getTime()>0)
        times.appendChild(node('span',label+'：'+formatLocalTime(value),'life-plan-time'))};
      stamp('发现',item.createdAt);
      if(item.lastAt&&new Date(item.lastAt).getTime()!==new Date(item.createdAt).getTime())stamp('最近更新',item.lastAt);
      stamp('完成',item.completedAt);
      if(item.nextAt&&new Date(item.nextAt).getTime()>Date.now())stamp('下次可考虑',item.nextAt);
      if(!times.childElementCount)times.appendChild(node('span','原始记录未提供可信时间','life-plan-time'));
      add(card,times,node('div',item.next,'life-plan-next'));
      if(item.links?.length){
        const sources=node('div','','life-plan-sources');
        for(const x of item.links){const a=node('a',x.label+' ↗','life-plan-source-link');a.href=x.url;a.target='_blank';a.rel='noopener noreferrer';sources.appendChild(a)}
        card.appendChild(sources);
      }else add(card,node('span','暂无可核实的原始链接','life-plan-no-source'));
      list.appendChild(card);
    }
  };
  document.querySelectorAll('[data-life-plan-filter]').forEach(button=>button.addEventListener('click',()=>{
    lifePlansFilter=button.dataset.lifePlanFilter;renderUnifiedLifePlans();
  }));
  document.querySelectorAll('[data-life-plan-overview]').forEach(button=>button.addEventListener('click',()=>{
    lifePlansFilter=button.dataset.lifePlanOverview;renderUnifiedLifePlans();
    $('life-plan-hub-filter')?.scrollIntoView?.({block:'nearest',behavior:window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches?'auto':'smooth'});
  }));
  const loadLifeOpportunities=async({background=false}={},pageScope=null)=>{pageScope?.check();
    const status=$('life-opportunities-status'),list=$('life-opportunities-list');list.replaceChildren();
    try{
      const data=await request('/life-opportunities',undefined,{background,pageScope});
      if(!data.accountReady){lifePlansSource=null;renderUnifiedLifePlans();status.textContent='当前 B站账号尚未就绪，无法安全读取契机';if($('life-flow-cues'))$('life-flow-cues').textContent='需登录';if($('life-flow-opportunities'))$('life-flow-opportunities').textContent='需登录';return}
      lifePlansSource=data;renderUnifiedLifePlans();
      const intentions=data.intentions||[];
      const affinity=Array.isArray(data.privateLifeAffinity)?data.privateLifeAffinity:[];
      const affinityDiagnostics=data.privateLifeAffinityDiagnostics||{};
      const intentReady=intentions.filter(x=>['ready','inspected'].includes(x.status)&&x.episodeStatus!=='review'&&!x.writeBundle&&Number(x.expiresAt)>Date.now()&&Number(x.nextAt||0)<=Date.now()).length;
      const entries=data.opportunities||[];
      const sharedLinks=Array.isArray(data.sharedBiliLinks)?data.sharedBiliLinks:[];
      const sharedHistory=Array.isArray(data.sharedBiliLinksHistory)?data.sharedBiliLinksHistory:sharedLinks;
      const publicPermission=data.publicInteractionPermission||{};
      const warnings=data.sourceWarnings||[];
      const cueFailures=data.explorationReadFailures||[];
      const ready=entries.filter(x=>x.eligible).length;
      status.textContent=`当前账号 · 生活线索可考虑 ${ready} 条 · 好友分享 B站 链接 ${sharedLinks.length} 条 · 自主探索进行中 ${intentReady} 条 · 自主探索记录 ${intentions.length} 条 · 独立线索读取冷却 ${cueFailures.filter(x=>!x.paused).length} 条、暂停 ${cueFailures.filter(x=>x.paused).length} 条 · 有可信熟悉好友共同兴趣参考 ${affinity.length} 组（仅内部参考，不代表实际使用或外发许可）。`+(warnings.length?' · 注意：'+warnings.join('、'):'');
      if(sharedHistory.length){
        add(list,info('Life 公开内容探索：只存已经验证的官方对象引用与有限的读取回执，不保存私信原文；原动态、关联视频和作者空间都需要新一轮自主选择。公开互动：'+(publicPermission.enabled?'已明确授权（仍需独立决策）':'关闭（只读探索不受影响）')+'；全局评论额度 '+(publicPermission.commentDailyLimit||0)+'。'));
        for(const link of sharedHistory){
          const item=node('div','','record');
          const state=link.status==='pending'?'等待 Life 自主考虑是否查看':link.status==='inspected'?'已核验公开内容，后续操作需独立 Life 决策':link.status==='error'?'安全链接读取失败，等待退避后再考虑':link.status==='deferred'?'Life 已选择稍后再看':link.status==='dismissed'?'Life 已选择结束，不会继续抓取':link.status==='uncertain'?'公开互动结果未知，已冻结禁止重试':link.status==='interacted'?'已有公开互动回执':'等待独立 Life 判断';
          add(item,node('strong',(link.source==='related-public-content'?'已发现关联内容':link.source==='public-discovery-content'?'自主探索的公开视频':link.kind==='dynamic'?'分享动态':link.kind==='video'?'分享视频':link.kind==='profile'?'分享空间':'分享链接')+' · '+state));
          if(link.title)add(item,info('已核实标题：'+link.title));
          if(link.videoObservation){const v=link.videoObservation;add(item,info(v.kind==='fresh'?'已观察采样画面 '+v.frameCount+' 帧（非完整播放）':v.kind==='cached'?'复用已有核验观察 '+v.frameCount+' 帧（非新观看）':v.kind==='partial'?'部分观察 '+v.frameCount+' 格（语义未核实）':'已读取字幕或转写（非视觉观察）'));}
          if(link.authorName)add(item,info('核验的公开作者：'+link.authorName));
          if(link.parentId)add(item,info('来源：先前已经核验的公开内容 · '+(link.relation==='reposted-original'?'转发原动态':link.relation==='embedded-video'?'关联视频':'作者空间')+'；本条仍需独立阅读。'));
          if(link.relatedCount)add(item,info('从此内容发现 '+link.relatedCount+' 条可信关联目标（尚未代表已阅读）'));
          if(link.failureCode)add(item,info('最近读取失败：'+link.failureCode));
          if(link.commentable)add(item,info('平台确认此动态支持文字/图文评论；是否互动仍由 Life 自己决定'));
          if(link.summary)add(item,info('公开内容摘要（外部不可信资料）：'+link.summary));
          if(link.imageObservations?.length)add(item,info('图片理解：'+link.imageObservations.join('；')));
          if(link.interactions?.length)add(item,info('互动回执：'+link.interactions.map(x=>x.action==='like_shared_dynamic'?'点赞 '+x.status:'评论 '+x.status).join('；')));
          list.appendChild(item);
        }
      }
      if(cueFailures.length)add(list,info('只读探索失败（不同于鱼鱼选择延期）：'+cueFailures.slice(-5).map(x=>
        (x.failureCode==='search-api-error'?'公开搜索异常':({'metadata-rate-limited':'平台风控／限流','metadata-account-unavailable':'平台登录态不可用','metadata-read-busy':'只读预约占用','metadata-timeout':'读取超时','metadata-api-error':'平台读取失败'}[x.failureCode]||'元数据核验失败'))+
        ' · '+x.failures+'/3 次'+(x.paused?' · 已暂停':x.nextAt?' · 下次 '+formatLocalTime(new Date(x.nextAt).toISOString()):'')).join('；')+'。不覆盖原来的可信阅读回执，不算作观看。'));
      if(affinity.length)add(list,info('内部共享兴趣参考：'+affinity.length+' 组；仅与鱼鱼自己的当前账号公开兴趣相交，未读取或展示任何私信正文、好友 UID、姓名。关系熟悉度不等于联系许可。'));
      if(affinityDiagnostics.unavailable)add(list,info('关系参考资料暂不可用：'+affinityDiagnostics.unavailable+' 位已列明好友的证据读取失败；此次未将其视为没有兴趣，也未向模型提供不可信参考。'));
      const names={pending:'尚未考虑',inspect:'已决定核实公开元数据',review:'已复核公开交流证据',defer:'鱼鱼选择延期',dismiss:'鱼鱼选择放下',skip:'鱼鱼本轮暂不继续',error:'平台资料读取失败（并非主动延期）'};
      const metadataFailures={'metadata-read-busy':'读取占用／中断待核验','metadata-rate-limited':'平台限流或读取额度受限',
        'metadata-account-unavailable':'B站账号或会话不可用','metadata-timeout':'读取超时',
        'metadata-response-invalid':'资料格式不能核验','metadata-bvid-mismatch':'BV 与原请求不符',
        'metadata-title-missing':'可信标题缺失','metadata-api-error':'平台接口读取错误'};
      for(const e of entries){
        const item=node('div','','record');const head=node('div');
        if(e.bvid)add(head,safeVideoLink(e.bvid));else add(head,node('span','公开交流线索（无 UID / 私信正文）'));
        add(head,node('span',' · '+(names[e.status]||e.status)));
        add(item,head,info('来源：'+({'discussion-read':'真实评论观察','interest-milestone':'多日自主选片趋势','public-person-observation':'公开评论中明确的交流偏好'}[e.source]||'有证据的生活线索')));
        if(e.topic)add(item,info('选看主题：'+e.topic+' · 阶段 '+e.stage+' · '+(e.evidenceCount||0)+' 个 BV / '+(e.evidenceDays||0)+' 天；不等于已经喜欢'));
        if(e.source==='public-person-observation')add(item,info('公开交流证据跨 '+(e.evidenceDays||0)+' 天、'+(e.evidenceCount||0)+' 条不同互动；不包含私信，也不意味着可主动联系'));
        if(e.source==='discussion-read')add(item,info('阅读时的感受：'+({curious:'好奇',skeptical:'存疑',amused:'觉得有趣',neutral:'平静'}[e.reaction]||'临时观察')+' · '+formatLocalTime(e.at)));
        if(e.question)add(item,info('当时的主观问题：'+e.question+'（非已证实事实）'));
        if(e.lastAt)add(item,info('最近考虑：'+formatLocalTime(new Date(e.lastAt).toISOString())+(e.result?' · 回执 '+e.result:'')+(e.nextAt?' · 下次允许考虑 '+formatLocalTime(new Date(e.nextAt).toISOString()):'')));
        if(e.status==='error')add(item,info('技术失败：'+(metadataFailures[e.failureCode]||'未能核实资料')+' · 连续失败 '+(e.failures||1)+'/3'+
          ((e.failures||0)>=3?' · 已暂停该线索，需人工排查':' · 到期后才允许重新考虑')+'；没有记为已观看。'));
        if(e.title)add(item,info('已核实的公开视频元数据标题：'+e.title+'（不代表已观看）'));
        if(e.reason)add(item,info(e.status==='error'?'先前尝试的只读目的：'+e.reason:'鱼鱼给出的简短决定：'+e.reason));
        list.appendChild(item);
      }
      for(const x of intentions){
        const item=node('div','','record');const title=node('div');
        const episodeSteps=Math.max(1,Number(x.episodeSteps||1));
        const sourceName=({'home-browse':'首页闲逛','discussion-read':'评论阅读后的好奇','interest-milestone':'跨日兴趣趋势',
          'selection-curiosity':'自主选片后的好奇','public-person-observation':'真实公开交流对象'}[x.source]||'自主探索来源');
        const stateName=x.episodeStatus==='review'?'写入结果待复核，已冻结后续':x.receipt==='episode-step-limit'&&x.status==='completed'?'历史分段已结束（旧步骤边界）':Number(x.nextAt||0)>Date.now()&&['ready','inspected'].includes(x.status)?'等待原暂停时间结束':x.status==='ready'?'等待鱼鱼继续':
          x.status==='inspected'?'已有核实结果，可继续探索':x.status==='paused'?'连续读取失败，已暂停等待排查':
          ['completed','abandoned'].includes(x.status)?'本次探索已结束':x.status;
        add(title,node('strong',`🐟 Life Episode · ${stateName} · 已记录 ${episodeSteps} 步`));
        add(item,title,info('探索来源：'+sourceName+' · 自己的探索目的：'+(x.goal||'未记录')));
        add(item,info('最近回执：'+(x.receipt||'未知')+(x.episodeStartedAt?' · 开始 '+formatLocalTime(new Date(x.episodeStartedAt).toISOString()):'')));
        if(x.videos?.length)add(item,info((x.source==='home-browse'?'首页真实候选：':x.source==='discussion-read'?'原评论对应 BV：':'可信公开候选 BV：')+x.videos.map(v=>v.bvid).join('、')+'（候选/元数据不等于完整观看）'));
        if(x.visitedBvids?.length)add(item,info('本 Episode 已核实过 '+x.visitedBvids.length+' 条 BV；后续菜单会排除这些重复目标。'));
        if(x.discussionReadBvids?.length)add(item,info('已独立读取 '+x.discussionReadBvids.length+' 条视频的真实评论区；并不代表必须发表评论。'));
        if(Number(x.homeRefreshCount||0)>0)add(item,info('本次 Episode 已自主额外刷新首页推荐一次；不再重复请求。'));
        if(x.writeAftercare==='read-or-rest')add(item,info('上次已核验写操作后：现在只能继续真实只读探索或选择休息，不能马上连续发第二个写操作。'));
        if(x.writeAftercare==='resting')add(item,info('鱼鱼已主动休息：到达下次允许时间且所有原授权仍有效后，才能重新考虑另一种写入。'));
        if(x.writeAftercare==='read-verified'&&Number(x.writeNextEligibleAt||0)>Date.now())
          add(item,info('上次写操作后已完成只读核实，仍需遵守最短冷却至 '+formatLocalTime(new Date(x.writeNextEligibleAt).toISOString())+'。'));
        if(x.episodeHistory?.length)add(item,info('近期已核验动作序列：'+x.episodeHistory.map(h=>({
          'browse-home':'逛首页','browse-home-more':'继续逛首页','search':'可信搜索',
          'inspect-public-person':'查看公开人物','inspect-video':'核实视频',
          'inspect-creator-space':'查看作者作品','inspect-video-discussion':'阅读评论区',
          'life-write-verified':'已核验写入'}[h.action]||'已完成动作')).join(' → ')+'；这是本次行动证据，不代表视频完整观看。'));

        if(x.selectedBvid)add(item,info('最近核实：'+x.selectedBvid+' · '+(x.selectedTitle||'')+'（仅公开视频元数据）'));
        if(x.creatorExplored)add(item,info('已真实读取当前 BV 作者的公开投稿列表；可选作品 '+(x.creatorVideos||[]).map(v=>v.bvid).join('、')+'（列表不等于观看，也不授予关注／私信权限）'));
        if(x.metadataFailures)add(item,info('元数据读取：'+(metadataFailures[x.metadataFailureCode]||'核验未成功')+' · 连续失败 '+x.metadataFailures+'/3'+
          (x.status==='paused'?' · 已停止自动尝试':' · 将按退避规则重试')+'；没有记为已观看。'));
        if(x.nextAt&&x.nextAt>Date.now()&&x.status!=='paused')add(item,info('下一次最早可继续：'+formatLocalTime(new Date(x.nextAt).toISOString())));
        if(x.reason)add(item,info('决定放下：'+x.reason));
        list.appendChild(item);
      }
      // Planner status shows search errors before a life intention is saved.
      try{
        const plan=await request('/autonomous-planner',undefined, {pageScope});
        const history=(plan.recent||[]).filter(x=>['begin_exploration','inspect_exploration','inspect_creator_space','inspect_public_person','abandon_exploration','reconciled'].includes(x.action)).slice(-5).reverse();
        for(const r of history){
          add(list,info('最近自主行动：'+({begin_exploration:'自主发起只读探索',inspect_exploration:'核实公开视频 BV',inspect_creator_space:'查看作者公开投稿',inspect_public_person:'了解交流对象的公开作品',abandon_exploration:'自己结束探索',reconciled:'同动作去重，未调用模型或执行'}[r.action]||r.action)+
            ' · '+(r.result==='held-overlap'?'同一只读动作被待办或进行中的生活意愿覆盖，未重复执行':r.result==='held-by-accepted-todo'?'与已接受只读待办动作重合，已阻止重复搜索':r.result==='held-by-ongoing-intention'?'已有自主意愿在继续，已阻止重复读取':(r.result||'未有成功回执'))+
            (r.coordination?.heldCues||r.coordination?.heldOpportunities?' · 本轮同动作线索暂缓 '+((r.coordination.heldCues||0)+(r.coordination.heldOpportunities||0))+' 条（不等于完成或取消）':'')+
            (r.affinityMatched?' · 本轮选择的公开探索与可信共同兴趣相交（不代表因果或联系）':'')+' · '+formatLocalTime(new Date(r.at).toISOString())));
        }
      }catch{pageScope?.check();/* 额外的只读诊断不可影响原页面 */}
      if(!entries.length&&!intentions.length&&!sharedLinks.length)add(list,info('当前账号还没有符合条件的线索：评论阅读临时观察、账号证据完整的跨日自主选片或跨日公开交流偏好；无记录不代表鱼鱼拒绝。'));
    }catch(e){pageScope?.check();lifePlansSource=null;renderUnifiedLifePlans();status.textContent='读取生活契机失败：'+String(e.message||e).slice(0,150);if($('life-flow-cues'))$('life-flow-cues').textContent='暂不可用';if($('life-flow-opportunities'))$('life-flow-opportunities').textContent='暂不可用'}
  };
  $('life-opportunities-refresh').addEventListener('click',()=>run(loadLifeOpportunities));
  $('life-opportunities-reconsider').addEventListener('click',()=>run(async()=>{
    if(!await confirmAction({title:'请确认操作',description:'将使用现有自主调度的本日模型额度，让鱼鱼根据真实生活线索与已有探索意愿自行考虑。允许公开搜索、只读视频核实与已有 BV 作者的公开投稿探索；不允许评论、私信、关注或其它外部写入。继续？'}))return;
    const r=await request('/life-opportunities/reconsider',{});
    await loadLifeOpportunities();
    const names={'nothing-to-do':'当前没有可考虑的真实契机',quota:'今天自主决策额度已用完',busy:'当前有其他自主决策正在运行',disabled:'大肥鱼总开关未开启'};
    if(r.result==='metadata-read-failed')message('公开元数据核验未成功（技术失败，并非鱼鱼主动延期）：'+
      ({'metadata-timeout':'读取超时','metadata-rate-limited':'读取受限','metadata-read-busy':'读取预约冲突',
        'metadata-account-unavailable':'账号未就绪','metadata-response-invalid':'返回格式不可信',
        'metadata-bvid-mismatch':'实际 BV 不一致','metadata-title-missing':'标题缺失','metadata-api-error':'平台接口失败'}[r.diagnosticCode]||'原因未确定')+
      '。线索已进入有限重试，连续三次失败将暂停。');
    else if(r.ok===false)message('本轮未完成真实决策或执行：'+(r.diagnosticCode||r.error||'请查看诊断')+'，不算鱼鱼主动延期。',true);
    else message(r.skipped?(names[r.skipped]||'跳过：'+r.skipped):'本轮已记录鱼鱼的选择：'+(r.action||'未知')+(r.result?' · '+r.result:''));
  }));
  // A deferred section is loaded at most once per navigation; an explicit
  // refresh remains available. Opening a previously collapsed section starts
  // its original loader, not an invented summary or an authorization change.
  const deferPageSection=(scope,element,load,{disclosure=false}={})=>{
    if(!element)return;
    let started=false,observer=null,attributeObserver=null;
    const start=()=>{if(started||scope.cancelled)return;started=true;observer?.disconnect();attributeObserver?.disconnect();element.removeEventListener('toggle',onToggle);
      Promise.resolve().then(()=>{scope.check();return load()}).catch(e=>{if(!scope.cancelled){started=false;message(e?.message||'读取区块失败，请刷新重试',true);if(disclosure)element.addEventListener('toggle',onToggle)}})};
    const onToggle=()=>{if(element.open)start()};
    scope.onDispose(()=>{observer?.disconnect();element.removeEventListener('toggle',onToggle)});
    if(disclosure){element.addEventListener('toggle',onToggle);if(element.tagName==='DIALOG'&&typeof MutationObserver==='function'){attributeObserver=new MutationObserver(onToggle);attributeObserver.observe(element,{attributes:true,attributeFilter:['open']})}onToggle()}
    else if(typeof IntersectionObserver==='function'){observer=new IntersectionObserver(entries=>{if(entries.some(e=>e.isIntersecting))start()},{rootMargin:'160px'});observer.observe(element)}
    else start();
  };
  const loadLifeMemory=async(pageScope=null)=>{
    pageScope?.check();
    if(!pageScope){ // explicit refresh retains the full existing read path
      if(platformSettingsUnavailable()){await Promise.all([renderMainSessionHistory(),renderLongMemory(),loadLifeMemoryHealth()]);await renderNeuralMemory();return}
      await Promise.all([renderMainSessionHistory(),renderLongMemory(),loadLifeMemoryHealth(),renderInterests(),loadMainSession({setupOnly:true})]);
      await Promise.all([renderMemoryFlow(),renderLifeReflection(),renderNeuralMemory()]);return;
    }
    // Stop graph animations and ignore any old graph response after leaving.
    pageScope.onDispose(()=>{neuralRequestVersion++;neuralActivationRequest++;neuralActivationBusy=false;neuralScene.focusToken++;clearNeuralActivation()});
    $('main-reflection-run').disabled=true;
    const tasks=[renderMainSessionHistory(undefined,undefined,pageScope),renderLongMemory(undefined,pageScope)];
    if(!platformSettingsUnavailable())tasks.push(renderInterests(pageScope));
    const results=await Promise.allSettled(tasks);pageScope.check();
    deferPageSection(pageScope,$('neural-recall-board'),async()=>{if(!localEmbeddingEnabled)await renderEmbeddingStatus(pageScope);pageScope.check();await renderNeuralMemory(pageScope)});
    deferPageSection(pageScope,$('life-memory-health-panel'),()=>loadLifeMemoryHealth(pageScope));
    if(!platformSettingsUnavailable()){
      deferPageSection(pageScope,$('life-reflection-details'),()=>renderLifeReflection(pageScope),{disclosure:true});
      deferPageSection(pageScope,document.querySelector('.memory-flow-toggle'),()=>renderMemoryFlow(pageScope),{disclosure:true});
      deferPageSection(pageScope,$('life-others'),()=>loadMainSession({setupOnly:true},pageScope),{disclosure:true});
    }
    const failed=results.find(r=>r.status==='rejected');if(failed)throw failed.reason;
  };
  $('main-life-refresh').addEventListener('click',()=>run(loadLifeMemory));
  $('main-memory-kind').addEventListener('change',()=>{document.querySelectorAll('[data-memory-kind]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.memoryKind===$('main-memory-kind').value)));paintMemoryGarden();run(async()=>{await Promise.all([renderLongMemory(),renderNeuralMemory()])})});
  document.querySelectorAll('[data-memory-kind]').forEach(b=>b.addEventListener('click',()=>{$('main-memory-kind').value=b.dataset.memoryKind;document.querySelectorAll('[data-memory-kind]').forEach(x=>x.setAttribute('aria-pressed',String(x===b)));paintMemoryGarden();run(async()=>{await Promise.all([renderLongMemory(),renderNeuralMemory()])})}));
  $('main-session-refresh').addEventListener('click',()=>run(()=>refreshMainSessionDirectory({quiet:false})));
  $('main-session-id').addEventListener('change',updateMainSessionDraft);
  $('main-session-id').addEventListener('blur',()=>{if(active==='home')void refreshMainSessionDirectory()});
  $('main-session-save').addEventListener('click',()=>run(async()=>{
    const id=$('main-session-id').value.trim();
    if(platformSettingsUnavailable()||wizardMounted==='session'){
      if(wizardMounted==='session'){if(!id||!mainSessionDirectoryLoaded)throw Error('请选择主 Session 或点击稍后设置。');const directory=await request('/main-session?directory=1');if(!directory.sessions?.some(s=>s.id===id)&&directory.selectedId!==id&&directory.config?.id!==id)throw Error('当前会话列表已变化，请刷新后重新选择。');}
      const body=id?{mainSessionId:id}:{clear:['mainSessionId']};
      const r=await request('/config',body);if(r.localVerified!==true)throw Error('未取得 Session 保存回执');
      if(wizardMounted==='session'){renderMainSessionDirectory(await request('/main-session'),{forceSelection:true});}else await loadMainSession({setupOnly:true});
      if(mainSessionSavedId!==id)throw Error('Session 绑定回读不一致，请刷新核对');
      if(wizardMounted==='session'){settingDraftTracker.committed($('main-session-id'));summarizeSaveDrafts();wizardAdvance();}
      message(localSaveNotice(r,'Session 绑定已保存；请在 Session 接入页核验工具挂载'));return;
    }
    const contactPreset=selectedChoice('owner-contact-choice')||'natural';
    if(!['quiet','natural','lively','custom'].includes(contactPreset))throw Error('主人联系卡片选择不合法');
    const custom=contactPreset==='custom'?{
      ownerContactStartHour:boundedInt('owner-contact-start',0,23,'允许联系开始小时'),
      ownerContactEndHour:boundedInt('owner-contact-end',0,24,'允许联系结束小时'),
      ownerContactCooldownMinutes:boundedInt('owner-contact-cooldown',30,10080,'联系冷却分钟'),
      ownerContactDailyLimit:boundedInt('owner-contact-daily',1,24,'每日联系上限'),
      ownerContactSilenceMinutes:boundedInt('owner-contact-silence',5,1440,'沉默续聊阈值'),
    }:{};
    if(contactPreset==='custom'&&custom.ownerContactStartHour===custom.ownerContactEndHour)throw Error('联系开始与结束时间不能相同');
    const body={mainSessionBridgeEnabled:$('main-session-enabled').checked,
      ownerSpontaneousChatEnabled:$('owner-spontaneous-chat-enabled').checked,
      ownerContactPreset:contactPreset,...custom,
      mainSessionSilenceFollowupEnabled:$('main-session-silence-enabled').checked,
      ownerDmSilenceFollowupEnabled:$('owner-dm-silence-enabled').checked,
      mainSessionId:id,mainSessionAutoSync:$('main-session-auto').checked};
    if(!id)body.clear=['mainSessionId'];const r=await request('/config',body);await loadMainSession({setupOnly:onboarding?.completed!==true});message(localSaveNotice(r,'主 Session 设置已保存，可返回快速设置继续完成必需步骤'));
  }));
  $('main-session-compact-save').addEventListener('click',()=>run(async()=>{
    const tokens=Number($('main-session-compact-tokens').value);
    if(![0,64000,100000,160000].includes(tokens))throw Error('压缩阈值无效');
    const enabled=$('main-session-compact-enabled').checked;
    const r=await request('/config',{mainSessionAutoCompactEnabled:enabled,mainSessionAutoCompactTokens:tokens});
    if(r.localVerified!==true||r.config?.mainSessionAutoCompactEnabled!==enabled||r.config?.mainSessionAutoCompactTokens!==tokens)throw Error('压缩设置回读不一致，请刷新核对');
    await loadMainSession({setupOnly:onboarding?.completed!==true});message(localSaveNotice(r,'主 Session 压缩设置已保存'));
  }));
  $('main-session-sync-save').addEventListener('click',()=>run(async()=>{
    const body={mainSessionSyncMinutes:boundedInt('main-session-minutes',15,720,'同步间隔'),mainSessionDailyBatches:boundedInt('main-session-daily',1,24,'每日同步批次'),mainSessionBatchSize:boundedInt('main-session-batch',1,20,'每批经历数'),mainSessionIncludeComments:$('main-session-comments').checked};
    const r=await request('/config',body);await loadMainSession({setupOnly:onboarding?.completed!==true});message(localSaveNotice(r,'主 Session 同步频率已保存'));
  }));
  $('main-session-test').addEventListener('click',()=>run(async()=>{await request('/main-session/test',{});message('连接测试已送到主 Session；它应该只回复“连接正常”')}));
  $('main-session-sync').addEventListener('click',()=>run(async()=>{const r=await request('/main-session/sync',{force:true});await loadMainSession();message(r.sent?`已把 ${r.sent} 条经历告诉主 Session，还有 ${r.pending} 条等待汇报`:'目前没有要告诉主 Session 的新经历')}));
  $('main-session-backfill').addEventListener('click',()=>run(async()=>{if(!await confirmAction({title:'请确认操作',description:'把过去 7 天尚未汇报的已选视频及已发评论加入本地队列？这不是等待 7 天，也不会立即发送。开启自动同步后会按设置的间隔尝试发送；未开启则可以手动发送。'}))return;const r=await request('/main-session/backfill',{days:7});await loadMainSession();message(`已从过去 7 天补入 ${r.added||0} 条经历，目前 ${r.pending||0} 条待汇报；本次未发送消息`)}));
  $('main-session-history-search').addEventListener('click',()=>run(searchFishMemory));
  $('main-session-history-query').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();run(searchFishMemory)}});
  $('main-memory-search').addEventListener('click',()=>run(renderLongMemory));
  $('main-reflection-refresh').addEventListener('click',()=>run(renderLifeReflection));
  $('main-reflection-run').addEventListener('click',()=>run(async()=>{if(!await confirmAction({title:'请确认操作',description:'现在让大肥鱼对当前待处理经历做一次人生反思？这会产生一次受限模型调用，但不会给模型 B站发送、文件、Shell 或任意网络工具。'}))return;const r=await request('/main-session/reflection/run',{});await renderLifeReflection();await renderLongMemory();await renderMemoryFlow();await loadLifeMemoryHealth();if(!sandboxActive&&!aiDebugActive)await loadPersonalityEvolution(false);const domainLabel=({'public-event':'公开经历','owner-private':'主人私有经历','friend-private':'好友私有经历'})[r.domain]||'经历';const reasonText=({'model-no-insight':'模型没有提出值得长期保存的新领悟，这可能是正常筛选结果','quality-rejected':'模型提案未通过质量校验，可在已评估候选中查看拒绝原因','not-committed':'已有合格提案，但未新增保存，需查看去重与未写入计数','duplicate-no-new-memory':'认识已存在，未重复保存','source-forgotten':'原始经历已自然遗忘','created':'已形成新的长期认识'})[r.diagnosis]||'';const growth=r.personalityEnabled?`；人格模型候选 ${r.personalityProposed||0} 条，采纳 ${r.personalityAccepted||0} 条；真实探索／社交弱观察 ${r.personalityObserved||0} 条${r.domain==='public-event'?'':'（仅匿名低权重特质，不公开私密内容）'}`:'；这次未开启人格成长';message(`${domainLabel}：候选 ${r.candidates??0}、选中 ${r.selected??0}、送模型 ${r.modelInput??0} 条，模型提案 ${r.memoryProposed??0}、质量通过 ${r.qualityAccepted??0}、质量拒绝 ${r.qualityRejected??0}、存储去重 ${r.storageDuplicates??0}、未写入 ${r.storageRejected??0}、最终新增 ${r.created||0} 条${growth}${reasonText?'；'+reasonText:''}`)}));
  $('main-memory-test').addEventListener('click',()=>run(async()=>{
    const query=$('main-memory-test-query').value.trim();if(!query)throw Error('请输入检索主题');
    $('main-memory-test-result').textContent='正在检索…';
    const result=await request('/main-session/memory/recall',{query});
    const diag=result.diagnostic?.last||{};
    $('main-memory-test-result').textContent=`路径：${result.reason||'local'} · 候选：${diag.candidateCount||0} · 命中：${(result.ids||[]).length} 条 · ${result.usedEmbedding?'使用本地 Embedding':result.usedModel?'使用了独立模型':'未调用独立模型'}\n${result.context||'没有相关记忆'}`;
  }));
  $('main-memory-consolidation-run').addEventListener('click',()=>run(async()=>{if(!await confirmAction({title:'请确认操作',description:'现在尝试凝练同主题的主人聊天普通记忆？将调用受限记忆模型，保留来源 ID；稳定事实与人生经历不参与。'}))return;const r=await request('/main-session/memory/consolidate',{confirm:'CONSOLIDATE_OWNER_CHAT'});await renderLongMemory();message(r.added?`已凝练 ${r.added} 组，原记忆保留可追溯的替代记录。`:`没有生成新凝练记忆（${r.skipped||r.reason||'证据或质量条件不足'}）。`)}));
    const confirmEmbeddingInstall=async()=>{
      if(!await confirmAction({title:'启用本地语义回忆？',description:'无需安装 Ollama 或 Python。插件将下载约 639 MB 的本地模型及平台对应的 llama.cpp 运行时（GPU 优先，CPU 兼容回退）。原始记忆不会上传。首次配置需要模型与索引就绪；确认后才开始下载。',confirmLabel:'确认安装并启用'}))return
      await request('/embedding/install',{});if(wizardMounted==='embedding')wizardEmbeddingRequested=true;message('已开始安装本地语义回忆。下载期间无需在本页等待；引导内出现「后台继续，进入下一步」后即可继续。');pollEmbeddingStatus();await renderEmbeddingStatus()
    }
    const inspectOrEnableEmbedding=async()=>{
      const status=await request('/embedding/status')
      // Never show the ~639 MB install confirmation for an already-running model.
      if(status.server?.ready===true&&status.enabled===true&&status.index?.ready===true){await renderEmbeddingStatus();message('已重新检查本地模型：'+
        (status.enabled===true&&status.index?.ready===true?'模型与语义索引均已就绪。':'本地模型正在运行；请查看索引状态。'));return}
      if(status.model?.installed===true&&status.runtime?.installed===true){
        await request('/embedding/install',{});message('已请求启动本机已安装的模型；如需 GPU 运行时会补充下载，不会重复下载完整模型。');
        pollEmbeddingStatus();await renderEmbeddingStatus();return
      }
      await confirmEmbeddingInstall()
    }
    $('embedding-install').addEventListener('click',()=>run(inspectOrEnableEmbedding))
    $('quick-embedding-install').addEventListener('click',()=>run(inspectOrEnableEmbedding))
    $('embedding-cancel').addEventListener('click',()=>run(async()=>{await request('/embedding/cancel',{});await renderEmbeddingStatus()}))
    $('embedding-disable').addEventListener('click',()=>run(async()=>{
      if(!await confirmAction({title:'暂停本地语义回忆？',description:'将停止本地 Embedding 进程，并保留已下载模型与向量索引。后续记忆召回继续使用原有本地词法方式。',confirmLabel:'暂停'})){message('已取消');return}
      await request('/embedding/disable',{});await renderEmbeddingStatus()
    }))
    $('embedding-rebuild').addEventListener('click',()=>run(async()=>{
      if(!await confirmAction({title:'重建本地语义索引？',description:'将重新为当前仍有效、当前可访问的长期记忆和可衰减经历生成向量。不会读取封存档案，也不会修改原始记忆。',confirmLabel:'重建索引'})){message('已取消');return}
      await request('/embedding/rebuild',{});message('已开始重建索引；期间继续使用词法检索。');pollEmbeddingStatus();await renderEmbeddingStatus()
    }))
    $('embedding-delete').addEventListener('click',()=>run(async()=>{
      if(!await confirmAction({title:'删除本地模型与向量索引？',description:'将删除约 639 MB 的模型文件、llama.cpp 运行时和本地向量索引，并关闭语义回忆。原始长期记忆、可衰减经历、遗忘状态和 B站数据不会删除。',confirmLabel:'删除本地模型',danger:true})){message('已取消');return}
      await request('/embedding/delete',{confirm:'DELETE_LOCAL_EMBEDDING_MODEL'});await renderEmbeddingStatus()
    }))
    const uploadLocalModel=async(path,file)=>{
      const indicator=$('request-indicator');indicator.hidden=false;
      try{
        const response=await fetch(API+path,{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/octet-stream','x-dafeiyu-management-intent':'1'},body:file});
        const data=await response.json().catch(()=>({ok:false,error:'服务器未返回 JSON'}));
        if(!response.ok||data?.ok!==true)throw Error(String(data?.error||'模型导入失败').slice(0,220));
        return data;
      }finally{indicator.hidden=true}
    };
    const importEmbeddingFile=async(inputId)=>{
      if(embeddingImporting||mobileViewOnly)return;
      const file=$(inputId).files?.[0];if(!file)throw Error('请先选择官方 Qwen3 Q8_0 GGUF 文件');
      if(file.size!==639150592)throw Error('文件大小不匹配；需要 639,150,592 字节的 Qwen3-Embedding-0.6B-Q8_0.gguf');
      if(!await confirmAction({title:'校验并导入本地模型？',description:'所选 GGUF 仅传给本机 DSH，校验固定 SHA-256 后保存到插件管理目录，原文件保留，不发送到云端。',confirmLabel:'导入模型'}))return;
      if(embeddingImporting)return;
      embeddingImporting=true;for(const id of ['embedding-import','quick-embedding-import'])$(id).disabled=true;
      pollEmbeddingStatus();
      try{
        await uploadLocalModel('/embedding/import-model',file);$(inputId).value='';
        if(wizardMounted==='embedding')wizardEmbeddingRequested=true;
        message('模型文件已通过校验并保存，正在准备本地运行时和索引。');pollEmbeddingStatus();
      }finally{embeddingImporting=false;await renderEmbeddingStatus()}
    };
    for(const id of ['embedding-import','quick-embedding-import'])$(id+'-file').addEventListener('change',()=>{const b=$(id);b.disabled=b.dataset.modelUnavailable!=='false'||!$(id+'-file').files?.length;b.dataset.readinessDisabled=String(b.disabled)});
    $('embedding-import').addEventListener('click',()=>run(()=>importEmbeddingFile('embedding-import-file')));
    $('quick-embedding-import').addEventListener('click',()=>run(()=>importEmbeddingFile('quick-embedding-import-file')));
    $('main-memory-cancel').addEventListener('click',()=>run(async()=>{
      const current=(await request('/config')).config||{};
      for(const [key,id] of Object.entries({...recommendedFieldGroups.reflection,...recommendedFieldGroups.recall,...recommendedFieldGroups.retrieval,mainSessionMemoryConsolidationEnabled:'main-memory-consolidation-enabled'})){
        const field=$(id);if(!field||current[key]===undefined)continue;
        if(field.type==='checkbox')field.checked=current[key]===true;else field.value=String(current[key]);settingDraftTracker.committed(field);
      }
      memorySavedConfig=current;clearRecommendPending(memoryRecommendGroups);describeOrganicParameters();summarizeSaveDrafts();message('已取消记忆设置草稿，恢复当前保存值');
    }));
    $('main-memory-save').addEventListener('click' ,()=>run(async()=>{const body={mainSessionMemoryCandidates:boundedInt('main-memory-candidates',12,80,'候选条数'),mainSessionMemorySearchDailyLimit:boundedInt('main-memory-search-daily',0,500,'检索每日调用'),mainSessionReflectionMinCandidates:boundedInt('main-reflection-min',2,30,'反思候选阈值'),mainSessionReflectionBatchSize:boundedInt('main-reflection-batch',4,24,'反思批次大小'),mainSessionReflectionIntervalHours:Math.max(1,Math.min(48,Number($('main-reflection-hours').value)||1)),mainSessionReflectionDailyBatches:boundedInt('main-reflection-daily',1,16,'每日反思批次'),mainSessionMemoryHalfLifeDays:Number($('main-memory-half-life').value)||30,mainSessionMemoryThreshold:Number($('main-memory-threshold').value)||0.35,mainSessionMemoryMaxItems:boundedInt('main-memory-max-items',1,12,'召回条数'),mainSessionMemoryMaxChars:boundedInt('main-memory-max-chars',200,3000,'记忆字数'),mainSessionMemoryConsolidationEnabled:$('main-memory-consolidation-enabled').checked,mainSessionMemoryFactsMax:boundedInt('main-memory-facts',0,6,'长期事实条数')};if(platformSettingsUnavailable())for(const key of Object.keys(body))if(key.startsWith('mainSessionReflection'))delete body[key];const current=(await request('/config')).config||{};const changes=Object.fromEntries(Object.entries(body).filter(([k,v])=>v!==memorySavedConfig?.[k]));if(!memorySavedConfig)throw Error('记忆设置尚未读取，请刷新');if(!Object.keys(changes).length){describeOrganicParameters();message('记忆参数没有变化');return}if(Object.keys(changes).some(k=>current[k]!==memorySavedConfig?.[k]))throw Error('记忆参数已被其他入口修改，请取消修改后重试');if(!await confirmAction({title:'保存记忆设置？',description:Object.entries(changes).map(([k,v])=>(quickLabels[k]||({mainSessionMemoryCandidates:'AI 检索候选数',mainSessionMemorySearchDailyLimit:'AI 检索每日额度',mainSessionMemoryFactsMax:'长期事实召回上限',mainSessionMemoryConsolidationEnabled:'主人聊天自动整理'}[k])||k)+'：'+String(current[k])+' → '+String(v)).join('；')+'。不修改生活活跃度或模型。'}))return;const r=await request('/config',changes);if(r.localVerified!==true||Object.entries(changes).some(([k,v])=>r.config?.[k]!==v))throw Error('记忆设置回读不一致，请刷新核对');for(const id of [...Object.values(memoryProfileFields),...Object.values(recommendedFieldGroups.recall),...Object.values(recommendedFieldGroups.retrieval),'main-memory-consolidation-enabled'])settingDraftTracker.committed($(id));memorySavedConfig=r.config;clearRecommendPending(memoryRecommendGroups);describeOrganicParameters();if(!platformSettingsUnavailable())await renderLifeReflection();message(localSaveNotice(r,'记忆设置已保存'))}));
  $('main-memory-import').addEventListener('click',()=>run(async()=>{if(!await confirmAction({title:'请确认操作',description:'把当前主 Session 在 %USERPROFILE%/.dsh/fish-memory/ 下的旧记忆合并到大肥鱼统一身份记忆？不会删除旧文件。'}))return;const r=await request('/main-session/memory/import-fish',{});await renderLongMemory();message(`已导入 ${r.added||0} 条旧记忆；当前共 ${r.total||0} 条`)}));
  $('main-memory-add').addEventListener('click',()=>run(async()=>{const text=$('main-memory-add-text').value.trim();if(!text)throw Error('请输入要加入的记忆');await request('/main-session/memory/add',{text,importance:0.8,tags:['主人手动']});$('main-memory-add-text').value='';$('main-session-history-query').value='';$('main-memory-query').value='';$('main-memory-kind').value='';await searchFishMemory();message('长期记忆已加入')}));
  const pressureLabel={low:'很宽松',medium:'开始积累',high:'接近上限',full:'已满'};
  const renderMemoryHealthBars=(targetId,rows=[],limit=1,empty='暂无数据',includeZero=false)=>{
    const host=$(targetId);if(!host)return;host.replaceChildren();
    const list=Array.isArray(rows)?rows.filter(row=>includeZero||Number(row?.count)>0):[];
    if(!list.length){host.append(info(empty));return}
    for(const row of list){
      const item=node('div','','memory-health-bar');
      const label=node('span',row.label||row.key||'未命名','memory-health-bar-label');
      const track=node('div','','memory-health-bar-track');
      const fill=document.createElement('span');
      const count=Math.max(0,Number(row.count)||0),ratio=Math.max(0,Math.min(1,count/Math.max(1,limit)));
      fill.style.width=`${ratio*100}%`;track.append(fill);
      const value=node('span',`${count} · ${(ratio*100).toFixed(1)}%`,'memory-health-bar-value');
      item.append(label,track,value);host.append(item);
    }
  };
  const renderLifeMemoryHealthPanel=async(source=null,pageScope=null)=>{pageScope?.check();
    const x=source||await request('/life-memory/status',undefined, {pageScope});if(x.ok!==true||!x.health?.capacity)throw Error('记忆健康数据不可用');const c=x.counts||{},health=x.health,capacity=health.capacity;
    const limit=Math.max(1,Number(capacity.limit)||1),used=Math.max(0,Number(capacity.used)||Number(x.total)||0),remaining=Math.max(0,Number(capacity.remaining)||Math.max(0,limit-used));
    const utilization=Math.max(0,Math.min(1,Number(capacity.utilization)||used/limit)),usedPercent=Math.round(utilization*100);
    const remembered=Math.max(0,Number(capacity.remembered)||((c.clear||0)+(c.fuzzy||0)+(c.trace||0))),forgotten=Math.max(0,Number(capacity.forgotten)||c.forgotten||0);
    const pressure=pressureLabel[capacity.pressure]||pressureLabel[used>=limit?'full':used/limit>=.85?'high':used/limit>=.6?'medium':'low'];
    if($('memory-health-overview'))$('memory-health-overview').textContent=`当前可衰减经历窗口已使用 ${used} / ${limit} 个槽位，剩余 ${remaining} 个；还能想起 ${remembered} 条，已遗忘占位 ${forgotten} 条。`;
    if($('memory-health-capacity-headline'))$('memory-health-capacity-headline').textContent=`${used} / ${limit} 槽`;
    if($('memory-health-capacity-subline'))$('memory-health-capacity-subline').textContent=`${usedPercent}% · ${pressure}`;
    if($('memory-health-capacity-fill'))$('memory-health-capacity-fill').style.width=`${utilization*100}%`;
    const meta=$('memory-health-capacity-meta');if(meta){meta.replaceChildren();for(const text of [`还能想起 ${remembered} 条`,`已遗忘占位 ${forgotten} 条`,`活跃联想 ${x.associations?.active||0} 条`,`深层附件 ${x.details?.attachments||0} 条`,`已强化经历 ${health.reinforced||0} 条`])meta.append(node('span',text));}
    renderMemoryHealthBars('memory-health-stage-bars',health.byStage,limit,'暂时没有阶段分布');
    renderMemoryHealthBars('memory-health-occupancy-bars',(health.topOccupants||[]),limit,'暂时没有占用项');
    renderMemoryHealthBars('memory-health-trend',(health.retainedByDay||[]).map(row=>({...row,label:row.date})),limit,'近 7 天没有留存记录',true);
    renderMemoryHealthBars('memory-health-actions',health.actions,limit,'没有未遗忘的平台操作');
    const events=$('memory-health-events');if(events){events.replaceChildren();const days=Array.isArray(health.eventsByDay)?health.eventsByDay:[];if(!days.length)events.textContent='暂无新版实际变动记录；不从旧快照倒推。';else for(const row of days){const kinds=Object.entries(row.byKind||{}).filter(([,n])=>Number(n)>0).map(([k,n])=>({watch:'视频',action:'操作',comment:'评论',social:'社交','private-social':'私密',other:'其他'}[k]||'其他')+' '+n).join(' / ');events.append(node('div',`${row.date} · 新增 ${row.added} · 自然遗忘 ${row.naturallyForgotten} · 容量淘汰 ${row.evicted}（遗忘占位 ${row.evictedForgotten}） · 引用强化 ${row.reinforcedByQuote}${kinds?' · 淘汰分类 '+kinds:''}`));}}
    if($('memory-health-note'))$('memory-health-note').textContent=`半衰期 ${x.halfLifeDays||30} 天 · 归档事件 ${x.archiveEvents||0} 条 / ${x.archiveMonths||0} 个月 · 深层附件 ${x.details?.attachments||0} 条（${storageSize(x.details?.bytes)}） · 磁盘顶层记录 ${x.shallowSlots||0} 条，另有 ${x.nestedVisualObservations||0} 条组内观察（均计入容量）。永久归档不会被日常 AI 直接读取。`;
    if($('life-memory-health'))$('life-memory-health').textContent=`可衰减副本 ${x.total||0} 条：清晰 ${c.clear||0} · 模糊 ${c.fuzzy||0} · 印象 ${c.trace||0} · 已遗忘 ${c.forgotten||0} · 当前容量 ${used}/${limit}（剩余 ${remaining}） · 归档事件 ${x.archiveEvents||0} 条 / ${x.archiveMonths||0} 个月 · 深层附件 ${x.details?.attachments||0} 条（${storageSize(x.details?.bytes)}） · 半衰期 ${x.halfLifeDays||30} 天。两者不是一一对应；永久档案不会被日常 AI 读取。`;
    return x;
  };
  const loadLifeMemoryHealth=async(pageScope=null)=>{pageScope?.check();
    const clearHealth=()=>{for(const id of ['memory-health-stage-bars','memory-health-occupancy-bars','memory-health-trend','memory-health-actions','memory-health-capacity-meta'])$(id)?.replaceChildren();$('memory-health-capacity-headline').textContent='—';$('memory-health-capacity-subline').textContent='暂不可用';$('memory-health-capacity-fill').style.width='0%';$('memory-health-note').textContent='未取得当前账本数据，不显示估算值。';$('memory-health-events').textContent='暂不可用';};
    const reflection=$('memory-health-reflection'),association=$('memory-health-association'),link=$('memory-health-reflection-link');
    if(platformSettingsUnavailable()){clearHealth();$('memory-health-overview').textContent='平台经历未接入；身份长期记忆仍可独立使用。';reflection.textContent='平台反思未接入';association.textContent='暂无平台联想统计';link.hidden=true;if($('life-memory-health'))$('life-memory-health').textContent='平台经历未接入';return;}
    link.hidden=false;
    try{await renderLifeMemoryHealthPanel(undefined,pageScope)}catch{pageScope?.check();clearHealth();$('memory-health-overview').textContent='记忆账本暂不可用，请刷新重试。';if($('life-memory-health'))$('life-memory-health').textContent='记忆状态暂不可用';}
    try{const r=await request('/main-session/reflection?status=pending&limit=1',undefined, {pageScope});if(r.ok!==true)throw Error('unavailable');const d=r.associationDiagnostics;reflection.textContent=`待反思 ${r.pending||0} 条 · 自动暂停 ${r.retryPaused||0} 条 · 已评估 ${r.reviewed||0} 条。暂停候选可由主人手动整理；同域模型成功后有限恢复一次。`;association.textContent=d?.runs?`最近 ${d.runs} 轮有新式诊断的公开反思：提案 ${d.proposed} · 输入校验拒绝 ${d.validationRejected} · 写入拒绝 ${d.storageRejected} · 重复 ${d.duplicates} · 新增 ${d.added} · 增强 ${d.reinforced}。`:'暂无新版联想提案统计（旧记录不推算）。';const detail=r.detailRecallDiagnostics;if(detail?.runs)association.textContent+=` 深层反思：候选 ${detail.offered} 条次 · 请求 ${detail.requested} 次 · 实际交付 ${detail.delivered} 次（${detail.fragments} 片段）。`;}catch{pageScope?.check();reflection.textContent='反思状态暂不可用';association.textContent='联想诊断暂不可用';}
  };
  $('life-memory-health-refresh').addEventListener('click',()=>run(loadLifeMemoryHealth));
  $('memory-health-refresh')?.addEventListener('click',()=>run(loadLifeMemoryHealth));
  $('memory-health-reflection-link')?.addEventListener('click',e=>{e.preventDefault();if(!platformSettingsUnavailable()){const target=$('life-reflection-details');target.open=true;revealTarget(target)}});
  // Storage V2: no legacy partition picker, copy cleanup, or return-home controls.
  const storageSize=bytes=>{const n=Math.max(0,Number(bytes)||0);return n>=1024**3?(n/1024**3).toFixed(2)+' GB':(n/1024**2).toFixed(1)+' MB'};
  const storageNotice=(id,state,title,detail='')=>{const el=$(id);el.dataset.state=state;el.replaceChildren(node('strong',title),...(detail?[node('span',detail)]:[]))};
  let largeV2CheckedTarget='',largeCheckedInput='',largeCheckGeneration=0,storageModelCheckTicket='',storageMigrationJobId='';
  let storageLocationGeneration=0,storageCancelPending=false,storageCancelPolling=false,storageModelCheckRunning=false;
  const loadStorageLocation=async({background=false}={},pageScope=null)=>{pageScope?.check();
   const generation=++storageLocationGeneration;
   try{
   const x=await request('/storage/location',undefined,{background,pageScope});
   if(generation!==storageLocationGeneration)return;
   const v2=x.largeDataV2||{},job=x.migrationJob||{};
   $('storage-current-path').textContent=x.currentDir||'未知目录';
   $('storage-large-v2-current').textContent=v2.configured?v2.target:'默认核心位置（尚未配置外部大型数据区）';
   const busy=['waiting','running'].includes(job.status);
   const priorJobId=storageMigrationJobId;
   storageCancelPending=busy&&job.cancelRequested===true;
   if(busy){
     storageNotice('storage-large-v2-result','attention',storageCancelPending?'正在安全取消':job.status==='waiting'?'已预约 · 请退出 DSH':'离线迁移正在执行',storageCancelPending?'已请求取消，请保持 DSH 运行，等待离线助手结算。':job.status==='waiting'?'离线助手等待停机，尚未复制文件。':'请勿在迁移完成前重新启动 DSH。');
   }else if(priorJobId){
     resetLargeCheck();
     if(job.status==='cancelled')storageNotice('storage-large-v2-result','neutral','迁移已安全取消','可以重新选择目录并检查。');
     else if(job.status==='completed')storageNotice('storage-large-v2-result','success','迁移已完成','新位置已生效，请重启并实测模型。');
     else if(job.status==='failed')storageNotice('storage-large-v2-result','danger','迁移失败',String(job.reason||'请检查迁移状态。'));
   }
   storageMigrationJobId=busy?job.id||'':'';
   $('storage-large-v2-check').disabled=busy;
   $('storage-large-v2-check').dataset.readinessDisabled=String(busy);
   $('storage-large-v2-schedule').disabled=busy;
   $('storage-large-v2-schedule').dataset.readinessDisabled=String(busy);
   $('storage-large-v2-target').disabled=busy;
   if(busy)$('storage-large-v2-confirm').hidden=true;
   $('storage-migration-actions').hidden=!busy;
   $('storage-migration-cancel').disabled=!busy||job.cancelRequested===true;
   $('storage-migration-cancel').dataset.readinessDisabled=String(!busy||job.cancelRequested===true);
   // Runtime verification must work before migration too: the current core
   // directories are authoritative until a verified external route is active.
   $('storage-retained-model-check').disabled=busy||storageModelCheckRunning;
   $('storage-retained-model-check').dataset.readinessDisabled=String(busy||storageModelCheckRunning);
   const title=storageCancelPending?'正在安全取消':job.status==='waiting'?'迁移已预约 · 请完整退出 DSH':job.status==='running'?'离线迁移正在执行':job.status==='failed'?'迁移失败 · 原数据仍保留':v2.configured?'大型数据区已配置':'大型模型仍在核心目录';
   const detail=storageCancelPending?'取消请求已提交，等待离线助手安全结算；无需退出 DSH。':job.status==='waiting'?'离线助手将在 DSH 停止后复制并核验。':job.status==='running'?'请勿在迁移完成前重新启动 DSH。':job.status==='failed'?String(job.reason||'未知原因'):v2.configured?'当前生效目录：'+v2.target+'；Python 与工作缓存留在核心区。':'可选择其他磁盘保存大型模型；不会移动 Python 与 Life 记忆。';
   $('storage-overview').dataset.state=busy?'attention':job.status==='failed'?'danger':v2.configured?'success':'neutral';
   $('storage-overview').querySelector('.storage-overview-symbol').textContent=busy?'…':job.status==='failed'?'!':v2.configured?'✓':'◎';
   $('storage-overview-title').textContent=title;$('storage-overview-detail').textContent=detail;
   storageNotice('storage-migration-job-status',job.status==='failed'?'danger':busy?'attention':job.status==='completed'?'success':'neutral',
     job.status==='completed'?'✓ 上次大型数据迁移已完成':job.status==='failed'?'迁移失败':job.status==='cancelled'?'迁移已安全取消':storageCancelPending?'正在安全取消':busy?'迁移任务处理中':'当前没有待处理迁移',
     job.cancelRequested&&busy?'已请求取消，等待离线助手安全结算；本页自动核对状态。':String(job.reason||job.notice||'迁移必须在退出 DSH 后执行；不会自动删除源文件。').replaceAll('V2 ','').replaceAll(' V2',''));
   const retained=$('storage-migration-retained');retained.replaceChildren();retained.hidden=job.status!=='completed';
   if(!retained.hidden){
     const paths=Array.isArray(job.retainedSourcePaths)?job.retainedSourcePaths:[];
     const locations=[...new Set([...paths,...(job.priorHistoricalArchive?[job.priorHistoricalArchive]:[])])];
     retained.appendChild(node('p',locations.length?'本次保留的旧模型副本位置（迁移时记录）：':'旧任务未记录完整源路径，不能确认当时的外部旧副本位置。'));
     for(const path of locations)retained.appendChild(node('code',path,'storage-v2-path'));
     if(!locations.length)retained.appendChild(node('p','可检查核心目录下的 .hf-cache、embedding-runtime 及其 vision-models；是否存在旧副本以实际文件为准：'+(x.currentDir||'未知目录')));
   }
   const labels={runtime:'AI 运行环境',memory:'记忆数据',cache:'运行缓存',other:'其他数据'};
   const metrics=$('storage-metrics');metrics.replaceChildren();
   for(const entry of x.usage?.buckets||[]){const tile=node('div','','storage-metric');add(tile,node('span',labels[entry.key]||entry.key),node('strong',storageSize(entry.bytes)));metrics.appendChild(tile)}
   if(x.usage?.truncated)metrics.appendChild(node('p','占用统计尚未完整扫描。','muted'));
   $('storage-retained-model-vision-review').hidden=true;
   storageModelCheckTicket='';
   }catch(error){pageScope?.check();
     if(generation!==storageLocationGeneration)return;
     storageNotice('storage-migration-job-status','danger','存储状态读取失败',String(error?.message||error).slice(0,160));
     $('storage-overview').dataset.state='danger';$('storage-overview-title').textContent='存储状态暂不可用';
     $('storage-overview-detail').textContent='未修改任何数据，请检查日志后刷新。';
     $('storage-retained-model-check').disabled=true;
     $('storage-retained-model-check').dataset.readinessDisabled='true';
     throw error;
   }
  };
  // Reuse the visible-page reconciliation cadence; only read while a real cancellation is pending.
  const pollStorageCancellation=async()=>{
    if(!storageCancelPending||storageCancelPolling)return;
    storageCancelPolling=true;
    try{await loadStorageLocation({background:true})}catch{}finally{storageCancelPolling=false}
  };
  $('storage-refresh').addEventListener('click',()=>run(loadStorageLocation));
  $('storage-open-relocate').addEventListener('click',()=>{$('storage-large-v2-panel').scrollIntoView({behavior:'smooth',block:'start'});$('storage-large-v2-target').focus()});
  const resetLargeCheck=()=>{++largeCheckGeneration;largeV2CheckedTarget='';largeCheckedInput='';$('storage-large-v2-confirm').hidden=true;storageNotice('storage-large-v2-result','neutral','请检查目标目录','请重新进行安全预检。')};
  $('storage-large-v2-target').addEventListener('input',resetLargeCheck);
  $('storage-large-v2-back').addEventListener('click',()=>{resetLargeCheck();$('storage-large-v2-target').focus()});
  $('storage-large-v2-check').addEventListener('click',()=>run(async()=>{
    resetLargeCheck();const generation=largeCheckGeneration,input=$('storage-large-v2-target').value.trim();
    storageNotice('storage-large-v2-result','progress','检查目标目录中…','预检不复制或删除文件。');
    try{const plan=await request('/storage/check',{domain:'large',target:input});
      if(generation!==largeCheckGeneration||input!==$('storage-large-v2-target').value.trim())return;
      if(plan.ok!==true||!plan.target)throw Error('未取得有效预检结果');
      largeV2CheckedTarget=plan.target;largeCheckedInput=input;
      storageNotice('storage-large-v2-result','success','✓ 空目录或新目录 · 预检通过 · '+storageSize(plan.bytes),
        '目标：'+plan.target+'；将统一迁移 '+plan.files+' 个模型文件。 Python、Life、运行缓存不参与。');
      $('storage-large-v2-confirm').hidden=false;
    }catch(error){if(generation!==largeCheckGeneration)return;storageNotice('storage-large-v2-result','danger','预检未通过',String(error?.message||error));throw error}
  }));
  $('storage-large-v2-schedule').addEventListener('click',()=>run(async()=>{
    const target=largeV2CheckedTarget,generation=largeCheckGeneration;
    if(!target||largeCheckedInput!==$('storage-large-v2-target').value.trim())throw Error('目标目录已更改，请重新检查');
    if(!await confirmAction({title:'预约大型数据整体迁移？',description:'预约后须完全退出 DSH，离线助手才会复制和校验模型。Python、缓存、Life 与原模型副本不会被删除。',confirmLabel:'确认预约迁移'}))return;
    if(generation!==largeCheckGeneration||largeCheckedInput!==$('storage-large-v2-target').value.trim())throw Error('目标目录已更改，请重新检查');
    const result=await request('/storage/schedule-migration',{domain:'large',target,confirm:'SCHEDULE_STOPPED_MIGRATION'});
    $('storage-large-v2-confirm').hidden=true;
    storageNotice('storage-large-v2-result','attention','已预约 · 请退出 DSH',String(result.message||'离线助手等待停机，尚未复制文件。'));
    await loadStorageLocation();
  }));
  $('storage-migration-refresh').addEventListener('click',()=>run(loadStorageLocation));
  $('storage-migration-cancel').addEventListener('click',()=>run(async()=>{
    const jobId=storageMigrationJobId;if(!jobId)return;
    if(!await confirmAction({title:'取消本次迁移？',description:'离线助手会安全结束，未完成的数据不会接管；原目录保留。',confirmLabel:'确认取消迁移'}))return;
    const receipt=await request('/migration/cancel',{jobId,confirm:true});
    if(receipt.requested!==true)throw Error('未取得取消请求回执，请刷新核对状态。');
    ++storageLocationGeneration;
    storageCancelPending=true;
    $('storage-migration-cancel').disabled=true;
    $('storage-migration-cancel').dataset.readinessDisabled='true';
    storageNotice('storage-large-v2-result','attention','正在安全取消','已请求取消，等待离线助手安全结算。');
    $('storage-overview-title').textContent='正在安全取消';
    $('storage-overview-detail').textContent='取消请求已提交；无需退出 DSH。';
    await loadStorageLocation();
    message(storageCancelPending?'已提交取消请求，正在等待安全结算。':'迁移状态已更新。');
  }));
  const modelCheckLabels={whisper:'Whisper 本地加载与推理',embedding:'Embedding 向量推理',visionCache:'视觉缓存创建、替换与清理',visionPipeline:'视频 Python 实际缓存读写',vision:'视觉图片识别'};
  const renderModelChecks=checks=>{
    const el=$('storage-retained-model-tests');el.replaceChildren();
    for(const [key,label] of Object.entries(modelCheckLabels)){
      const item=checks?.[key];if(!item)continue;
      el.appendChild(node('p',(item.notApplicable?'— ':item.ok===true?'✓ ':item.pendingReview?'◐ ':'✖ ')+label+'：'+String(item.reason||item.status||'未完成'),'muted'));
    }
  };
  $('storage-retained-model-check').addEventListener('click',()=>run(async()=>{
    if(storageModelCheckRunning)return;
    storageModelCheckTicket='';$('storage-retained-model-vision-review').hidden=true;
    $('storage-retained-model-tests').replaceChildren();
    storageNotice('storage-retained-model-check-result','progress','正在执行真实模型检测','不会迁移、删除或修改你的模型和 Life 数据。');
    storageModelCheckRunning=true;const button=$('storage-retained-model-check');button.disabled=true;
    let result;
    try{result=await requestStagedOperation('/storage/verify-model-runtime','model');}
    catch(e){storageNotice('storage-retained-model-check-result','danger','模型实测未完成',String(e?.message||e));throw e}
    finally{storageModelCheckRunning=false;button.disabled=button.dataset.readinessDisabled==='true'||mobileViewOnly;}
    storageModelCheckTicket=result.ticket;renderModelChecks(result.checks);
    if(result.review?.reviewId&&result.checks?.vision?.pendingReview){$('storage-retained-model-vision-answer').textContent=result.review.answer||'没有识别回答，请判定为错误';$('storage-retained-model-vision-review').hidden=false}
    storageNotice('storage-retained-model-check-result',result.ready?'success':result.review?'attention':'danger',
      result.ready?'✓ 当前模型运行正常':result.review?'视觉图片识别待本人确认':'有项目未通过',
      result.ready?'本次使用'+(result.storageLabel||'当前生效目录')+'完成实际检测。':result.review?'请确认本次真实图片识别结果。':'查看上方逐项结果；不会清理任何文件。');
  }));
  for(const [id,accepted] of [['storage-retained-model-vision-accept',true],['storage-retained-model-vision-reject',false]]){
    $(id).addEventListener('click',()=>run(async()=>{
      if(!storageModelCheckTicket)throw Error('实测凭据已失效，请重新检测');
      const result=await request('/storage/review-model-vision',{ticket:storageModelCheckTicket,accepted});
      renderModelChecks(result.checks);$('storage-retained-model-vision-review').hidden=true;
      const row=$('storage-model-check-stages').querySelector('[data-state=review]');if(row){row.dataset.state=result.checks?.vision?.ok?'done':'error';row.querySelector('.backup-stage-dot').textContent=result.checks?.vision?.ok?'✓':'!';row.lastElementChild.textContent=modelCheckLabels.vision+' · '+(result.checks?.vision?.ok?'通过':'未通过');$('storage-model-check-stages').querySelector('.backup-stage-head span').textContent=result.ready?'模型实测通过':'模型实测结束 · 有项目未通过';}
      storageNotice('storage-retained-model-check-result',result.ready?'success':'danger',result.ready?'✓ 模型与视觉实测通过':result.checks?.vision?.ok?'视觉已确认，其他项目未通过':'视觉识别未通过',result.ready?'本轮真实运行已通过。':'当前模型路径保留，未执行任何清理。');
    }));
  }
  // dev.4: automatic backups and integrity-checked, read-only memory browsing.
  const backupBrowserLabels={automatic:'每日自动',manual:'手动完整备份',memory:'人生记忆',recovery:'恢复前保护'};
  const renderBackupFiles=async(pageScope=null)=>{pageScope?.check();
    const list=$('backup-list'),preview=$('backup-preview-memory'),status=$('backup-auto-status');
    list.replaceChildren();
    try{
      const data=await request('/data-backup/list',{}, {pageScope});
      $('backup-auto-enabled').checked=data.autoEnabled!==false;
      status.textContent=`自动备份：${data.autoEnabled?'已开启':'已关闭'} · 最近${data.retentionDays}天自动文件保留 · ${data.lastSuccess?'本次运行最近完成 '+formatLocalTime(data.lastSuccess):'本次运行尚未产生新备份'}${data.lastError?' · 最近失败：'+data.lastError:''}`;
      const contentFilter=$('backup-content-filter').value,originFilter=$('backup-origin-filter').value;
      const files=(data.files||[]).filter(row=>{
        const kind=row.contentType|| (row.type==='memory'?'memory':'business');
        const origin=row.origin || (row.type==='automatic'?'automatic':row.type==='recovery'?'recovery':'manual');
        return (contentFilter==='all'||contentFilter===kind)&&(originFilter==='all'||originFilter===origin);
      });
      if(!files.length)list.appendChild(node('p','当前筛选条件下没有备份文件。','muted'));
      for(const row of files){
        const item=node('div','','backup-file-row');item.setAttribute('role','listitem');
        const button=node('button','','backup-file-entry');button.type='button';button.setAttribute('aria-pressed','false');
        button.appendChild(node('strong',(backupBrowserLabels[row.type]||'备份')+' · '+formatLocalTime(row.createdAt)));
        button.appendChild(node('small',(row.size/1024/1024).toFixed(2)+' MB · '+row.name));
        button.addEventListener('click',()=>run(async()=>{
          for(const entry of list.querySelectorAll('.backup-file-entry'))entry.setAttribute('aria-pressed',String(entry===button));
          preview.replaceChildren();$('backup-preview-status').textContent='正在校验选定文件的完整性…';
          try{
            const result=await request('/data-backup/preview',{name:row.name});
            $('backup-preview-status').textContent=`SHA-256 验证通过 · ${(result.summary.count??0)} 个业务文件 · ${(result.summary.databases??0)} 个数据库 · ${result.summary.createdAt||'无创建时间'}。仅预览，不恢复。`;
            for(const category of result.memories||[]){
              const card=node('div','','backup-memory-card');card.appendChild(node('h5',category.title+' · '+category.count+' 条'));
              if(!category.entries?.length)card.appendChild(node('p','暂无可预览的记忆条目','muted'));
              for(const entry of category.entries||[]){const p=node('p',(entry.at?formatLocalTime(entry.at)+' · ':'')+(entry.kind?entry.kind+' · ':'')+(entry.text||'未提供文本摘要'),'');card.appendChild(p)}
              preview.appendChild(card);
            }
            if(!result.memories?.length)preview.appendChild(node('p','本文件没有可预览的记忆条目。','muted'));
          }catch(error){$('backup-preview-status').textContent='备份内容检查未通过：'+String(error.message||error).slice(0,180)}
        }));
        const remove=btn('删除',async()=>{
          if(!await confirmAction({title:'删除备份文件？',description:'将永久删除 '+row.name+'。'+(row.type==='recovery'?'这是恢复前保护备份，删除后无法用它撤回恢复。':'不会删除当前记忆、配置或其他备份。'),confirmLabel:'确认删除',danger:true}))return;
          await request('/data-backup/delete',{name:row.name,directory:data.directory,size:row.size,createdAt:row.createdAt,confirm:'DELETE_BACKUP_FILE'});
          preview.replaceChildren();$('backup-preview-status').textContent='备份已删除，请重新选择预览。';await renderBackupFiles();message('已删除选中的备份文件。');
        },'danger');remove.classList.add('backup-delete');remove.disabled=mobileViewOnly;
        const use=btn('用于恢复',async()=>{await selectBackupSource(async()=>{const r=await request('/data-backup/preview',{name:row.name,forRestore:true});if(!r.ref||r.ref.directory!==data.directory)throw Error('备份目录已变化，请刷新后选择');return {ref:r.ref,kind:r.kind,summary:r.summary,name:row.name}}, {fromLibrary:true});});use.disabled=mobileViewOnly;const actions=node('div','','backup-library-actions');actions.append(use,remove);item.append(button,actions);list.appendChild(item);
      }
    }catch(error){pageScope?.check();status.textContent='备份列表暂不可读：'+String(error.message||error).slice(0,180)}
  };
  $('backup-auto-enabled').addEventListener('change',()=>run(async()=>{
    const enabled=$('backup-auto-enabled').checked;
    try{await request('/data-backup/auto',{enabled});await renderBackupFiles();message(enabled?'每日自动备份已开启':'每日自动备份已关闭；不会删除已有文件')}
    catch(e){$('backup-auto-enabled').checked=!enabled;throw e}
  }));
  $('backup-list-refresh').addEventListener('click',()=>run(renderBackupFiles));
  $('backup-content-filter').addEventListener('change',()=>run(renderBackupFiles));
  $('backup-origin-filter').addEventListener('change',()=>run(renderBackupFiles));
  // v2.4.69: a user-configured local directory, not system Temp; no extra AI calls.
  const loadBackupDirectory=async(pageScope=null)=>{pageScope?.check();
    const r=await request('/config',undefined, {pageScope});const dir=String(r.config?.backupDirectory||'');
    $('backup-directory').value=dir;
    $('backup-directory-status').textContent=dir?'当前保存位置：'+dir:'尚未设置，请先填写并验证本机目录';
  };
  $('backup-directory-save').addEventListener('click',()=>run(async()=>{
    const path=$('backup-directory').value.trim();
    if(!path)throw Error('请输入备份目录，例如 D:\\大肥鱼备份');
    const btn=$('backup-directory-save');btn.disabled=true;
    try{
      const r=await request('/data-backup/location',{directory:path});
      $('backup-directory').value=r.directory;
      $('backup-directory-status').textContent='目录已验证、可写且已保存：'+r.directory;
      message('备份目录已保存：'+r.directory);await renderBackupFiles();
    }finally{btn.disabled=false}
  }));
  // The backend sends actual milestones, not an estimated byte percentage.
  const backupStageNames={prepare:'核验本机目录与当前角色',sqlite:'读取 SQLite 业务数据库',files:'收集设置、经历、成长及业务文件',manifest:'生成清单并核验 SHA-256',publish:'序列化、压缩（业务备份）、写入并回读核验'};
  function stageOperationView(kind){
    const isModel=kind==='model';
    const panel=$(isModel?'storage-model-check-stages':kind==='business'?'backup-export-stages':'memory-export-stages'),keys=isModel?['visionCache','visionPipeline','whisper','embedding','vision']:kind==='business'?['prepare','sqlite','files','manifest','publish']:['prepare','files','manifest','publish'];
    panel.hidden=false;panel.replaceChildren();
    const head=node('div','','backup-stage-head'),title=node('span',isModel?'等待模型实测开始':'正在准备备份'),count=node('span','0 / '+keys.length),track=node('div','','backup-stage-track'),fill=node('div','','backup-stage-fill'),rows=node('div','','backup-stage-rows');
    head.append(title,count);track.append(fill);panel.append(head,track,rows);track.setAttribute('role','progressbar');track.setAttribute('aria-label',isModel?'已结算模型检查阶段':'已完成备份阶段');track.setAttribute('aria-valuemin','0');track.setAttribute('aria-valuemax',String(keys.length));track.setAttribute('aria-valuenow','0');
    const entries=keys.map((key,i)=>{const row=node('div','','backup-stage-row'),dot=node('span',String(i+1),'backup-stage-dot');row.dataset.state='pending';const label=node('span',isModel?modelCheckLabels[key]:kind==='memory'&&key==='files'?'收集人生档案、经历、长期记忆及附件':kind==='memory'&&key==='publish'?'序列化、写入并回读核验':backupStageNames[key]);row.append(dot,label);rows.append(row);return {row,dot,label}});
    if(isModel){
      const states={};let current='';
      const paint=(stage,state)=>{const i=keys.indexOf(stage);if(i<0)return;states[stage]=state;const {row,dot,label}=entries[i];row.dataset.state=state;label.textContent=modelCheckLabels[stage]+' · '+({active:'执行中',done:'通过',error:'未通过',review:'待本人确认',skipped:'无需检查',interrupted:'未取得结果'}[state]||'等待');dot.textContent=state==='done'?'✓':(state==='error'||state==='interrupted')?'!':state==='review'?'◐':state==='skipped'?'—':String(i+1);const settled=keys.filter(k=>['done','error','review','skipped'].includes(states[k])).length;count.textContent=settled+' / '+keys.length;track.setAttribute('aria-valuenow',String(settled));fill.style.width=(settled/keys.length*100)+'%';};
      return {advance(stage,state){if(!keys.includes(stage))return;current=stage;paint(stage,state||'active');title.textContent=state==='active'?'正在检查：'+modelCheckLabels[stage]:'已取得检查结果：'+modelCheckLabels[stage];},complete(result){for(const key of keys){const item=result.checks?.[key];if(item)paint(key,item.pendingReview?'review':item.notApplicable?'skipped':item.ok===true?'done':'error');}title.textContent=result.ready?'模型实测通过':result.review?'模型实测结束 · 视觉待确认':'模型实测结束 · 有项目未通过';},fail(){if(states[current]==='active')paint(current,'interrupted');title.textContent='模型实测未完成';}};
    }
    let current=-1;const draw=(finished=false,failed=false)=>{const done=finished?keys.length:Math.max(0,current);count.textContent=done+' / '+keys.length;track.setAttribute('aria-valuenow',String(done));fill.style.width=(done/keys.length*100)+'%';entries.forEach(({row,dot},i)=>{const state=i<done?'done':i===current?(failed?'error':'active'):'pending';row.dataset.state=state;dot.textContent=state==='done'?'✓':state==='error'?'!':String(i+1)});title.textContent=finished?'备份已完成':failed?'备份未完成':current<0?'等待后端确认':'正在处理第 '+(current+1)+' 阶段';};
    return {advance(stage){const i=keys.indexOf(stage);if(i>current){current=i;draw()}},complete(){draw(true)},fail(){draw(false,true)}};
  }
  async function requestStagedOperation(path,kind){
    if(mobileViewOnly)throw Error(mobileDesktopHint);
    const isModel=kind==='model',view=stageOperationView(kind),controller=new AbortController(),timer=setTimeout(()=>controller.abort(),isModel?420000:240000);
    try{
      const res=await fetch(API+path,{method:'POST',credentials:'same-origin',referrerPolicy:'no-referrer',headers:{'Content-Type':'application/json','Accept':'application/x-ndjson','x-dafeiyu-management-intent':'1'},body:'{}',signal:controller.signal});
      let result;
      if(!res.ok||!res.headers.get('content-type')?.includes('application/x-ndjson')){result=await res.json();if(!res.ok||!result?.ok)throw Error(result?.error||(isModel?'模型实测请求失败':'备份请求失败'))}
      else{
        const reader=res.body.getReader(),decoder=new TextDecoder();let pending='',ended=false;
        const consume=line=>{if(!line.trim())return;const event=JSON.parse(line);if(ended)throw Error('操作响应出现重复结算');if(event.type==='progress')view.advance(event.stage,event.state);else if(event.type==='error')throw Error(event.error||(isModel?'模型实测未完成':'备份未完成'));else if(event.type==='result'){result=event.data;ended=true}else throw Error('无法识别操作进度响应')};
        try{for(;;){const {done,value}=await reader.read();if(done)break;pending+=decoder.decode(value,{stream:true});if(pending.length>2_000_000)throw Error('操作进度响应异常');let n;while((n=pending.indexOf('\n'))>=0){consume(pending.slice(0,n));pending=pending.slice(n+1)}}pending+=decoder.decode();consume(pending)}finally{reader.releaseLock()}
      }
      if(!result?.ok||!(isModel?result.ticket&&result.checks:result.filePath))throw Error(isModel?'未收到模型实测结算回执':'未收到备份完成回执，请先刷新备份清单核对');view.complete(result);return result;
    }catch(e){view.fail();if(e?.name==='AbortError')throw Error(isModel?'等待模型实测超时；后台可能仍在执行，请检查状态后再试':'等待备份超时；后台可能仍在保存，请先刷新备份清单，不要立即重复备份');throw e}finally{clearTimeout(timer)}
  }
  // Backup import/export stays entirely local. A second explicit confirmation is required.
  let selectedBackup=null,backupSourceGeneration=0,backupRestoreBusy=false;
  $('backup-export').addEventListener('click',()=>run(async()=>{
    const button=$('backup-export');button.disabled=true;$('backup-progress').textContent='正在收集设置、成长经验与 SQLite 梗库…';
    try{
      const r=await requestStagedOperation('/data-backup/export','business');
      const summary=r.summary||{};
      const ruleText=summary.memeRules===null||summary.memeRules===undefined?'未包含自定义表情检索规则':`自定义表情检索规则 ${summary.memeRules} 条`;
      $('backup-progress').textContent=`备份完成，文件已保存到：${r.filePath}。包含 ${summary.count??0} 个业务文件、${summary.databases??0} 个 SQLite 数据库、${summary.configKeys??0} 项设置、${ruleText}。不会触发浏览器下载。`;
      if(summary.memoryCore)$('backup-progress').textContent+=' 记忆范围：经历主记录'+(summary.memoryCore.episodic?'已包含':'未包含')+'，长期记忆层'+(summary.memoryCore.longTerm?'已包含':'未包含')+'。业务备份不等同完整私密人生记忆备份。';
      message('数据备份已保存到指定目录');await renderBackupFiles();
    }catch(e){
      $('backup-progress').textContent='备份未完成：'+String(e?.message||e).slice(0,300);
      throw e;
    }finally{button.disabled=false}
  }));

  $('memory-backup-export').addEventListener('click',()=>run(async()=>{
    const button=$('memory-backup-export');button.disabled=true;$('memory-backup-export-status').textContent='正在保存永久档案、可衰减经历与长期认识…';
    try{
      const r=await requestStagedOperation('/main-session/memory/backup/export','memory'),s=r.summary||{};
      $('memory-backup-export-status').textContent=`已保存：${r.filePath} · ${s.count??0} 个文件 · 永久档案 ${s.archiveMonths??0} 个月 · SHA-256 已校验`;
      message('大肥鱼人生记忆已单独备份');await renderBackupFiles();
    }catch(e){
      $('memory-backup-export-status').textContent='专项备份未完成：'+String(e?.message||e).slice(0,300);
      throw e;
    }finally{button.disabled=false}
  }));
  const localBackupDate=value=>{if(!value)return '未知';const d=new Date(value);return Number.isFinite(d.getTime())?d.toLocaleString('zh-CN',{hour12:false}):'未知'};
  const readBackupFile=async file=>{
    if(!file||file.size<=0||file.size>320_000_000)throw Error('备份文件超过安全上限或为空');
    const compressed=file.name.toLowerCase().endsWith('.gz');
    if(compressed&&typeof DecompressionStream==='undefined')throw Error('当前浏览器不支持 gzip，请解压为 JSON 后导入');
    const reader=(compressed?file.stream().pipeThrough(new DecompressionStream('gzip')):file.stream()).getReader();
    const chunks=[],decoder=new TextDecoder('utf-8',{fatal:true});let total=0;try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.byteLength;if(total>300*1024*1024){await reader.cancel();throw Error('备份解压后超过 300 MiB 安全上限')}chunks.push(decoder.decode(value,{stream:true}))}chunks.push(decoder.decode())}finally{reader.releaseLock()}
    return JSON.parse(chunks.join(''));
  };
  let disasterPreview=null,disasterSources=null,disasterBase=null,disasterSourceGeneration=0,disasterBusy=false,disasterJob=null,disasterMigrationPending=false;
  const disasterReset=()=>{disasterSourceGeneration++;disasterPreview=null;disasterSources=null;$('disaster-local-account').checked=false;$('disaster-local-account-row').hidden=true;$('disaster-confirm').checked=false;$('disaster-confirm').disabled=true;$('disaster-schedule').disabled=true;$('disaster-schedule').dataset.readinessDisabled='true';$('disaster-preview-result').textContent='尚未核验';};
  const disasterStatus=async()=>{
    const data=await request('/disaster-restore/status',undefined,{background:true});const job=data.job||{};disasterJob=job;disasterMigrationPending=data.migrationPending===true;
    const phases={'wait-exit':'等待完整退出 DSH','validate':'核验备份','inventory':'核验待保留原资料','stage':'构建恢复临时目录','verify':'复核文件','switch-wait':'等待目录释放（有限重试）','switch':'原子切换资料目录','verify-live':'复核切换结果','done':'已完成'};
    const status={idle:'尚未预约',waiting:'已预约',running:'恢复中',completed:'恢复完成',failed:'未完成',cancelled:'已取消'};
    const acknowledged=job.status==='completed'&&(Boolean(job.acknowledgedAt)||data.verificationComplete===true);
    const fullResult=job.rollbackVerified===true?'已安全回滚 · 原资料已核验，启动冻结已解除。请核验运行条件后手动开启总开关。':(status[job.status]||'未知')+(job.phase?' · '+(phases[job.phase]||job.phase):'')+(job.reason?' · '+job.reason:'')+(job.status==='waiting'?'。请完全退出 DSH 及相关进程，离线助手才会开始。':job.status==='completed'?'。原资料已保留：'+(job.result?.safeguardPaths||[]).join('、')+(acknowledged?'。恢复后的必要核验已完成；总开关由你决定是否开启。':job.scope==='memory'?'。请完成运行验证，手动开启总开关。':(job.result?.localLoginPreconfirmed?'。已预确认本机登录，请在线核验并复核权限，无需再重启。':'。请核验本机登录并完成运行验证与授权复核。')):'');
    const details=$('disaster-job-details'),expanded=!details.hidden;
    const pending=['waiting','running'].includes(job.status),scope=job.scope==='memory'?'人生记忆回退':'灾难恢复';
    $('disaster-job-card').dataset.acknowledged=String(acknowledged);
    $('disaster-job-status').textContent=acknowledged?(job.scope==='memory'?'✓ 上次人生记忆回退已完成':'✓ 上次覆盖式恢复已完成'):fullResult;
    $('disaster-job-hint').textContent=acknowledged?'原资料仍保留；总开关由你决定是否开启。完整恢复结果已收起，可按需查看。':pending?'总开关已关闭且不能开启。请完全退出 DSH，不要在恢复中重启。'+(job.offlineStatusPath?'在资源管理器打开独立进度页：'+job.offlineStatusPath:'恢复结算后再启动 DSH。'):job.status==='cancelled'?'预约已取消。原资料未覆盖；运行条件满足后可手动打开肥鱼总开关。':disasterMigrationPending?'已有大型数据迁移预约，请先取消或等待结算。':'';
    details.textContent=fullResult;details.hidden=!acknowledged||!expanded;$('disaster-job-expand').hidden=!acknowledged;$('disaster-job-expand').textContent=details.hidden?'查看完整恢复结果':'收起恢复结果';$('disaster-job-expand').setAttribute('aria-expanded',String(!details.hidden));
    $('disaster-job-spin').hidden=!pending;$('disaster-source-form').hidden=pending||disasterMigrationPending;
    $('disaster-offline-open').hidden=!job.offlineStatusPath;$('restore-reservation-offline').hidden=!job.offlineStatusPath;
    const banner=$('restore-reservation-banner');const terminalDismissible=['cancelled','failed'].includes(job.status);banner.hidden=!pending&&(Boolean(job.acknowledgedAt)||(job.status==='completed'?data.verificationComplete===true:!terminalDismissible));$('restore-reservation-dismiss').hidden=!terminalDismissible||pending||Boolean(job.acknowledgedAt);if(job.status==='completed'&&data.verificationComplete===true&&!job.acknowledgedAt)try{await request('/disaster-restore/acknowledge',{id:job.id},{background:true})}catch{/* presentation receipt, never a permission gate */}$('restore-reservation-open').textContent=pending?'查看预约 / 后悔取消':'查看恢复结果';$('restore-reservation-text').textContent=scope+' · '+$('disaster-job-status').textContent+' '+$('disaster-job-hint').textContent;
    $('disaster-job-cancel').hidden=!(job.status==='waiting'||job.canCancel===true);$('disaster-job-cancel').disabled=job.cancelRequested===true;$('disaster-job-cancel').textContent=job.cancelRequested?'等待安全停止…':job.status==='waiting'?'后悔 · 取消预约':'后悔 · 停止恢复';$('disaster-schedule').disabled=disasterBusy||!disasterPreview||!$('disaster-confirm').checked||pending||disasterMigrationPending;$('disaster-schedule').dataset.readinessDisabled=String($('disaster-schedule').disabled);
  };
  const restoreSourcePayload=(source,key='backup')=>source.ref?{[key+'Ref']:source.ref}:{[key]:source.backup};
  const disasterBasePayload=source=>restoreSourcePayload(source,source.kind==='memory'?'memory':'business');
  const setDisasterBase=source=>{
    disasterBase=source;disasterReset();
    $('disaster-business-file').value='';$('disaster-memory-file').value='';
    $('disaster-business-label').hidden=source?.kind==='business';$('disaster-memory-label').hidden=source?.kind==='memory';
    $('disaster-selected-source').hidden=!source;$('disaster-selected-source').textContent=source?'已选 '+(source.kind==='memory'?'独立人生记忆备份':'完整业务资料备份')+'：'+source.name+'。可补充另一类备份，随后重新核验。':'';
  };
  for(const id of ['disaster-open-firststart','restore-reservation-open'])$(id).addEventListener('click',()=>run(async()=>{if(mobileViewOnly)return;if(!$('disaster-restore-dialog').open){setDisasterBase(null);showNativeDialog($('disaster-restore-dialog'))}await disasterStatus();}));
  $('restore-reservation-dismiss').addEventListener('click',()=>run(async()=>{if(!['cancelled','failed'].includes(disasterJob?.status))return;await request('/disaster-restore/acknowledge',{id:disasterJob.id});await disasterStatus();}));
  $('disaster-close').addEventListener('click',()=>$('disaster-restore-dialog').close());
  $('disaster-restore-dialog').addEventListener('cancel',e=>{if(disasterBusy&&$('disaster-close').disabled)e.preventDefault()});
  $('disaster-restore-dialog').addEventListener('close',()=>setDisasterBase(null));
  for(const id of ['disaster-business-file','disaster-memory-file'])$(id).addEventListener('change',disasterReset);
  $('disaster-confirm').addEventListener('change',()=>{$('disaster-schedule').disabled=disasterBusy||!disasterPreview||!$('disaster-confirm').checked||disasterMigrationPending||['waiting','running'].includes(disasterJob?.status);$('disaster-schedule').dataset.readinessDisabled=String($('disaster-schedule').disabled);});
  const showDisasterPreview=p=>{disasterPreview=p;
      $('disaster-local-account-row').hidden=!p.localAccountUid;
      $('disaster-local-account-text').textContent=p.localAccountUid?'恢复后继续使用本机当前 B站账号 UID '+p.localAccountUid+'（可选）。预约前在线核验并确认绑定；首次启动后仍须复核权限，但有效凭据无需再次扫码或二次重启。不继承原业务授权，不推断旧备份账号归属。':'';
      $('disaster-preview-result').textContent=['当前角色：'+p.currentCharacterId,'备份角色：'+(p.characterId||'旧版未记录，恢复时生成身份'), '备份时间：'+localBackupDate(p.createdAt),'校验：'+(p.integrity==='legacy-unsealed'?'旧版仅结构核验':'SHA-256 完整性通过'),'激活文件：'+p.activeFiles+'；历史原件：'+p.heldFiles+' 文件、'+p.heldDatabases+' 数据库（仅可核验的视频历史部分接入）','可核验账号：'+(p.knownAccounts||[]).join('、'),p.unknownProvenance?'旧备份账号归属缺失，不能自动重新绑定私密记录。':'已保留备份中明确的账号归属。','覆盖当前角色，不合并当前资料；恢复后核验本机登录与权限。'].join('\n');
      $('disaster-confirm').disabled=false;
  };
  const verifyDisasterSources=async()=>{
    if(disasterBusy)return;disasterBusy=true;disasterReset();const generation=disasterSourceGeneration;$('disaster-preview').disabled=true;
    try{
      const businessFile=$('disaster-business-file').files[0],memoryFile=$('disaster-memory-file').files[0],base=disasterBase;
      if(!base&&!businessFile&&!memoryFile)throw Error('请选择至少一份备份');
      $('disaster-preview-result').textContent='正在读取并核验备份…';
      const sources={...(base?disasterBasePayload(base):{}),...(businessFile?{business:await readBackupFile(businessFile)}:{}),...(memoryFile?{memory:await readBackupFile(memoryFile)}:{})};
      if(generation!==disasterSourceGeneration)return;
      const {preview:p}=await request('/disaster-restore/preview',sources);if(generation!==disasterSourceGeneration)return;
      disasterSources=sources;showDisasterPreview(p);
    }catch(e){if(generation===disasterSourceGeneration){disasterReset();$('disaster-preview-result').textContent='核验未通过：'+String(e?.message||e);throw e}}finally{disasterBusy=false;$('disaster-preview').disabled=false;}
  };
  $('disaster-preview').addEventListener('click',()=>run(verifyDisasterSources));
  $('disaster-schedule').addEventListener('click',()=>run(async()=>{
    if(disasterBusy||!disasterPreview||!$('disaster-confirm').checked)return;disasterBusy=true;$('disaster-schedule').disabled=true;for(const id of ['disaster-business-file','disaster-memory-file','disaster-preview','disaster-close','disaster-confirm','disaster-local-account'])$(id).disabled=true;
    try{await request('/disaster-restore/schedule',{...disasterSources,revision:disasterPreview.revision,confirmed:true,reuseLocalAccount:$('disaster-local-account').checked,localAccountUid:disasterPreview.localAccountUid||''});if(disasterBase&&selectedBackup===disasterBase)clearBackupSource('已预约停机灾难恢复');setDisasterBase(null);try{await request('/disaster-restore/open-status',{})}catch{/* reservation succeeded; visible button/path remain */}message('已预约恢复！请完全退出 DSH，恢复结束前不要重新启动。请打开独立恢复助手查看进度。');await disasterStatus();await loadRuntimeControls();}finally{disasterBusy=false;for(const id of ['disaster-business-file','disaster-memory-file','disaster-preview','disaster-close','disaster-local-account'])$(id).disabled=false;$('disaster-confirm').disabled=!disasterPreview;await disasterStatus().catch(()=>{});}
  }));
  for(const id of ['disaster-offline-open','restore-reservation-offline'])$(id).addEventListener('click',()=>run(async()=>{await request('/disaster-restore/open-status',{});message('已请求打开离线恢复助手，请确认浏览器显示。')}));
  $('disaster-job-expand').addEventListener('click',()=>{const details=$('disaster-job-details');details.hidden=!details.hidden;$('disaster-job-expand').textContent=details.hidden?'查看完整恢复结果':'收起恢复结果';$('disaster-job-expand').setAttribute('aria-expanded',String(!details.hidden));});
  $('disaster-job-refresh').addEventListener('click',()=>run(disasterStatus));
  $('disaster-job-cancel').addEventListener('click',()=>run(async()=>{if(!(disasterJob?.status==='waiting'||disasterJob?.canCancel===true)||disasterJob?.cancelRequested)return;const result=await request('/disaster-restore/cancel',{id:disasterJob.id});await disasterStatus();await loadRuntimeControls();message(result.requested?'已请求安全停止，等待离线助手结算。':'预约已取消；总开关仍关闭，运行条件满足后可手动打开。');}));
  const previewValue=value=>typeof value==='boolean'?(value?'开启':'关闭'):value===null||value===undefined?'未设置':(value==='active'?'开启':value==='shadow'?'仅观察':value==='off'?'暂停':typeof value==='string'?value:JSON.stringify(value));
  function renderBackupMemoryComparison(target,comparison){
    const grid=node('div','','backup-preview-grid'),before=comparison?.current||{},after=comparison?.backup||{};
    for(const [key,title] of [['episodes','经历记忆'],['longTerm','长期记忆'],['candidates','反思候选'],['details','深层附件'],['associations','持久联想'],['archiveMonths','历史档案（月）']]){
      const card=node('div','','backup-preview-metric'),a=before[key],b=after[key],count=x=>typeof x==='number'?x:x?.count??'—';
      card.append(node('small',title),node('strong',String(count(b))),node('small','当前：'+count(a)));
      if(key==='longTerm')card.append(node('small','未被取代：备份 '+(after.longTermActive??'—')+' · 当前 '+(before.longTermActive??'—')));
      if(['episodes','longTerm','candidates'].includes(key))card.append(node('small','备份最后：'+localBackupDate(b?.lastAt)),node('small','当前最后：'+localBackupDate(a?.lastAt)));
      grid.append(card);
    }
    target.append(node('h4','备份记忆概况'),grid);
    if(after.stages)target.append(node('p',`备份经历：清晰 ${after.stages.clear??0} · 模糊 ${after.stages.fuzzy??0} · 印象 ${after.stages.trace??0} · 遗忘 ${after.stages.forgotten??0}`,'muted'));
    target.append(node('p','条数为备份内全部记录（长期记忆含已被取代记录），与差异统计口径一致，不代表能恢复的条数。缺少记录的旧备份显示 —，不视为零。','muted'));
    const differences=comparison?.differences;if(!differences)return;
    const list=node('div','','backup-difference-list');list.append(node('h4','按记忆 ID 和实际内容比较'));
    for(const [key,label] of [['episodes','经历记忆'],['longTerm','长期记忆'],['candidates','反思候选']]){
      const d=differences[key],card=node('div','','backup-preview-metric');card.append(node('strong',label));
      if(!d?.comparable)card.append(node('p',d?.reason||'一侧未包含此类记录，无法逐条核对。'));
      else{
        card.append(node('p',`仅备份 ${d.backupOnly} 条 · 仅当前 ${d.currentOnly} 条 · 同 ID 内容变化 ${d.changed} 条 · 一致 ${d.same} 条`));
        if(key==='episodes'&&(d.backupOnly||d.changed))card.append(node('p',`仅备份的经历中，${d.archived} 条曾在当前归档索引登记，${d.revoked} 条命中深层撤销保护（可能重叠）；${d.liveForgotten} 条同 ID 的当前记录已遗忘。缺失不是数据丢失的充分证据。`,'backup-preview-reason'));
        if(d.samples?.length){const detail=node('details'),heading=node('summary','查看差异时间与状态（最多12条，不展示私密正文）');detail.append(heading);for(const row of d.samples){const label={backupOnly:'仅备份',currentOnly:'仅当前',changed:'同 ID 内容变化'}[row.type];detail.append(node('p',`${label} · ${localBackupDate(row.at)}${row.backupStage?' · 备份状态 '+row.backupStage:''}${row.currentStage?' · 当前状态 '+row.currentStage:''}`))}card.append(detail)}
      }list.append(card);
    }target.append(list);

  }
  const showBackupRestorePreview=({summary,preview,memoryOnly=false})=>new Promise(resolve=>{
    const dialog=$('backup-restore-dialog');if(dialog.open){resolve(null);return}dialog.returnValue='';
    $('backup-restore-title').textContent=memoryOnly?'记忆恢复预览':'业务恢复预览';
    $('backup-restore-meta').textContent=`${localBackupDate(summary?.createdAt)} · ${summary?.integrity==='legacy-unsealed'?'旧版无原始校验清单，仅结构核验':'SHA-256 完整性通过'}`;
    const notice=$('backup-restore-notice'),overview=$('backup-restore-overview'),groups=$('backup-restore-groups'),accept=$('backup-restore-accept'),cancel=$('backup-restore-cancel'),choices=new Map();notice.replaceChildren();notice.hidden=false;overview.replaceChildren();groups.replaceChildren();groups._syncRestoreChecks=null;
    renderBackupMemoryComparison(overview,memoryOnly?preview:preview.memory);
    const comparison=memoryOnly?preview:preview.memory,missingCount=comparison?.missingEpisodes||0,detailCount=comparison?.repairable||0;
    if(comparison?.continuity){
      const continuity=comparison.continuity,scope=node('div','','backup-preview-group');
      scope.append(node('strong',memoryOnly?'恢复方式：保留当前鱼鱼（仅增量补缺）':'恢复方式：保留当前鱼鱼（仅恢复所选业务设置）'),node('p',continuity.reason||'角色身份尚未核验','backup-preview-reason'));
      const details=node('details');details.append(node('summary','增量补缺与停机回退的区别'),node('p',continuity.fullRestore?.reason||'当前入口不支持完整覆盖'),node('p',continuity.migration?.reason||'当前入口不支持跨设备迁移'));scope.append(details);overview.prepend(scope);
    }
    if(comparison?.missingReason)overview.append(node('p','缺失经历核验：'+comparison.missingReason,'backup-preview-reason'));
    let restoreMissing=false;
    if(memoryOnly){groups.append(node('h4','可安全修复的项目'));
      if(missingCount){const label=node('label'),check=node('input');check.type='checkbox';check.checked=false;label.append(check,node('span',`仅补回 ${missingCount} 条经过核验的缺失公开经历（保留当前经历）`));groups.append(label);check.addEventListener('change',()=>{restoreMissing=check.checked;update()})}
      groups.append(node('p',`缺失深层附件：${detailCount} 个。若选择补回经历，本次只修复经历，附件可在下一次预览中核验。`),node('p','其他历史差异不覆盖当前记录。','muted'))}
    else {
      const selectAll=node('button','全选可恢复项');selectAll.type='button';groups.append(selectAll);
      selectAll.addEventListener('click',()=>{const eligible=[...choices.values()].filter(x=>!x.check.disabled);const next=!eligible.every(x=>x.check.checked);eligible.forEach(x=>x.check.checked=next);update()});
      const groupChecks=[];
      for(const g of preview.groups||[]){
        const box=node('div','','backup-preview-group');box.dataset.blocked=String(!g.available);const label=node('label'),check=node('input');check.type='checkbox';check.disabled=!g.available;check.checked=false;label.append(...(g.available?[check]:[]),node('span',g.title));box.append(label,node('p',`${g.rows?.length||0} 项设置差异 · ${g.recordCount??g.files?.length??0} 项文件差异${g.databases?' · '+g.databases+' 个备份数据库':''} · ${g.available?'可选恢复':'保留当前'}`,'muted'));
        if(g.reason)box.append(node('p',g.reason,g.available?'muted':'backup-preview-reason'));
        if(g.id==='models'||g.id==='protected'){const next=node('button',g.id==='models'?'前往模型设置重新核验':'前往快速设置重新确认权限');next.type='button';next.addEventListener('click',()=>{if(dialog._styledFallbackCleanup)finish('cancel');else dialog.close('cancel');void switchTab(g.id==='models'?'models':'firststart')});box.append(next);}
        const units=Array.isArray(g.units)?g.units:null;
        if(!units){choices.set(g.id,{check,g});check.addEventListener('change',update)}
        const details=node('details'),heading=node('summary','查看差异');details.append(heading);
        if(units){
          const child=[];
          for(const u of units){
            const unitLabel=node('label'),unitCheck=node('input');unitCheck.type='checkbox';unitCheck.disabled=!u.available;unitCheck.checked=false;choices.set(u.id,{check:unitCheck,g});child.push(unitCheck);
            const names=(u.keys||[]).map(k=>g.rows.find(r=>r.key===k)?.label||k).concat(u.files||[]);unitLabel.append(...(u.available?[unitCheck]:[]),node('span',names.join('、')));details.append(unitLabel);
            if(u.reason)details.append(node('p',u.reason,u.available?'muted':'backup-preview-reason'));
            for(const row of g.rows.filter(r=>r.unitId===u.id)){const line=node('div','','backup-preview-delta');line.append(node('span',row.label),node('span','当前：'+previewValue(row.before)),node('span','备份：'+previewValue(row.after)));details.append(line)}
            unitCheck.addEventListener('change',update);
          }
          groupChecks.push(()=>{const enabled=child.filter(c=>!c.disabled);check.disabled=!enabled.length;check.checked=enabled.length>0&&enabled.every(c=>c.checked);check.indeterminate=enabled.some(c=>c.checked)&&!check.checked});
          check.addEventListener('change',()=>{child.filter(c=>!c.disabled).forEach(c=>c.checked=check.checked);update()});
        }else{
          for(const row of g.rows||[]){const line=node('div','','backup-preview-delta');line.append(node('span',row.label),node('span',row.protected?'保持当前':previewValue(row.before)),node('span',row.protected?'需重新确认':previewValue(row.after)));details.append(line)}
          if(g.files?.length)details.append(node('p',g.available?'规则文件：'+g.files.join('、'):'历史记录差异：'+g.files.length+' 项（不会覆盖）','muted'));
        }
        if(g.rows?.length||g.files?.length)box.append(details);groups.append(box);
      }

      groups._syncRestoreChecks=()=>{groupChecks.forEach(fn=>fn());selectAll.hidden=![...choices.values()].some(x=>!x.check.disabled);selectAll.disabled=selectAll.hidden};
    }
    const eligible=memoryOnly?(missingCount+detailCount):[...choices.values()].filter(x=>!x.check.disabled).length;
    const diffs=Object.values(comparison?.differences||{}).filter(x=>x?.comparable),hasMemoryDiff=diffs.some(x=>x.backupOnly||x.currentOnly||x.changed),hasProtected=memoryOnly?preview.retainedRecords>0:(preview.groups||[]).some(g=>!g.available||g.units?.some(u=>!u.available));
    notice.dataset.state=eligible||missingCount||detailCount?'ready':'blocked';const title=eligible&&!memoryOnly?`${eligible} 项设置或规则可以恢复`:missingCount||detailCount?`可核验修复 ${missingCount} 条经历／${detailCount} 个附件`:(hasMemoryDiff?'存在真实记忆差异，但尚无可安全恢复的项目':hasProtected?'存在受保护的备份项目，不能整体覆盖':'未发现可直接恢复的差异');
    const why=eligible||missingCount||detailCount?'请确认实际允许修复的项目；其他历史差异不会被覆盖。':hasProtected||hasMemoryDiff?'备份已通过校验，但历史记录、旧授权和任务受保护。缺失经历可能已经衰减、遗忘或被容量淘汰；不能证明确属意外丢失时不恢复。'+(comparison?.missingReason?' 原因：'+comparison.missingReason:'')+' 请查看下方逐条差异。':'设置相同无需恢复，或备份未包含可比较记录。缺失附件也必须有当前同源清晰经历及完整撤销保护。';
    notice.prepend(node('strong',title),node('p',why));
    if(!memoryOnly){
      if(missingCount||detailCount){const repair=node('button','核验并修复缺失记忆','backup-repair-link');repair.type='button';repair.addEventListener('click',()=>{if(dialog._styledFallbackCleanup)finish('memory-repair');else dialog.close('memory-repair')});notice.append(repair);}
      if(!eligible&&!missingCount&&!detailCount)notice.append(node('p','没有可直接恢复的项目。可返回设置页逐项重新配置，或在数据备份与恢复中选择明确的停机恢复方式。'));
    }
    cancel.textContent=!eligible&&!missingCount&&!detailCount?'关闭预览':'取消';
    function update(){groups._syncRestoreChecks?.();const ids=[...choices].filter(([,x])=>x.check.checked&&!x.check.disabled).map(([id])=>id);$('backup-restore-count').textContent=memoryOnly?(restoreMissing?`已选 ${missingCount} 条缺失经历`:`可补回 ${detailCount} 个附件`):`已选择 ${ids.length} 项恢复单元`;accept.disabled=memoryOnly?!(restoreMissing?missingCount:detailCount):!ids.length;accept.hidden=!eligible;return ids}
    $('backup-restore-caution').textContent=(summary?.legacyUnscoped?'旧备份未绑定角色身份，请仅在原角色资料目录恢复。':'')+'恢复前会保留安全备份。开启生活方案可能恢复自主调度；授权、任务及已遗忘记忆不会回退。';update();
    let settled=false;const finish=value=>{if(settled)return;settled=true;cancel.removeEventListener('click',dismiss);accept.removeEventListener('click',proceed);dialog.removeEventListener('close',closed);dialog._styledFallbackCleanup?.();dialog._styledFallbackCleanup=null;const result=value==='memory-repair'?'memory-repair':value==='confirm'?(memoryOnly?{restoreMissingEpisodes:restoreMissing}:update()):null;groups._syncRestoreChecks=null;overview.replaceChildren();groups.replaceChildren();notice.replaceChildren();notice.hidden=true;resolve(result)};
    const dismiss=()=>{if(dialog._styledFallbackCleanup)finish('cancel');else dialog.close('cancel')};const proceed=()=>{if(accept.disabled)return;if(dialog._styledFallbackCleanup)finish('confirm');else dialog.close('confirm')};const closed=()=>finish(dialog.returnValue);
    cancel.addEventListener('click',dismiss);accept.addEventListener('click',proceed);dialog.addEventListener('close',closed);showStyledDialog(dialog,dismiss);cancel.focus({preventScroll:true});
  });
  // Only project missing core files from a verified source. The server still
  // rechecks character, privacy, integrity and stop requirements at preview.
  const backupMissingCore=source=>{
    const core=source?.summary?.memoryCore;
    return [core?.episodic===false?'经历主记录':'',core?.longTerm===false?'长期记忆核心数据':''].filter(Boolean);
  };
  const toggleBackupSourceActions=()=>{
    const selected=Boolean(selectedBackup),business=selectedBackup?.kind==='business',missing=backupMissingCore(selectedBackup);
    const clearsLongTerm=business&&selectedBackup?.summary?.memoryCore?.episodic===true&&selectedBackup?.summary?.memoryCore?.longTerm===false;
    $('backup-rollback-scope-note').textContent=clearsLongTerm?'旧业务备份未包含长期记忆核心数据；确认回退后将清空当前内置长期记忆，保留恢复前原件。仍须核验同角色及私密资料保护。':missing.length?'此文件缺少'+missing.join('、')+'，不能完整回退。若需保留现有人生并核验旧记录，请选择记忆增量补缺。':'核验同角色与完整记忆范围后停机回退；保留当前业务配置、本机登录和原件。';
    $('backup-business-mode').hidden=selected&&!business;$('backup-restore-modes').dataset.kind=selectedBackup?.kind||'';
    for(const id of ['backup-restore','backup-memory-repair','backup-memory-rollback','backup-disaster-selected','backup-source-clear']){
      const button=$(id),disabled=mobileViewOnly||backupRestoreBusy||!selected||(id==='backup-restore'&&!business)||(id==='backup-memory-rollback'&&missing.length>0&&!clearsLongTerm)||(id==='backup-memory-repair'&&selectedBackup?.summary?.memoryCore?.episodic===false);
      button.dataset.readinessDisabled=String(disabled);button.disabled=disabled;
    }
    $('backup-import-file').disabled=mobileViewOnly||backupRestoreBusy;
  };
  const clearBackupSource=(text='尚未选择文件。也可从上方历史备份列表选择。')=>{
    backupSourceGeneration++;selectedBackup=null;$('backup-import-file').value='';$('backup-inspect').textContent=text;toggleBackupSourceActions();
  };
  const selectBackupSource=async(load,{fromLibrary=false}={})=>{
    if(mobileViewOnly||backupRestoreBusy)return;
    const generation=++backupSourceGeneration;selectedBackup=null;toggleBackupSourceActions();
    if(fromLibrary){$('backup-import-file').value='';$('backup-recovery-tools').open=true;}
    $('backup-inspect').textContent='正在读取并核验备份…';$('backup-restore-progress').textContent='';
    try{
      const source=await load();if(generation!==backupSourceGeneration)return;
      if(!source?.summary||!['business','memory'].includes(source.kind))throw Error('无法识别备份类型');
      selectedBackup=source;const m=source.summary;
      $('backup-inspect').textContent=(source.kind==='memory'?'独立人生记忆备份':'完整业务资料备份')+' · '+source.name+' · '+localBackupDate(m.createdAt)+' · '+(m.integrity==='legacy-unsealed'?'旧版仅结构核验':'SHA-256 完整性校验通过')+' · '+(source.kind==='business'?`${m.configKeys??0} 项设置 · ${m.count??0} 个业务文件 · ${m.databases??0} 个数据库`:`${m.count??0} 个记忆文件 · ${m.archiveMonths??0} 个月档案`)+(source.kind==='memory'?'。不含业务配置，仅提供记忆恢复及覆盖恢复。':'。请选择恢复目标；每项操作将重新核验适用范围。');
      const missing=backupMissingCore(source);if(missing.length)$('backup-inspect').textContent+=' 本文件未包含'+missing.join('、')+'；完整性通过不等于完整人生记忆。';
      toggleBackupSourceActions();if(fromLibrary){$('backup-recovery-tools').scrollIntoView({block:'start'});$('backup-import-file').focus({preventScroll:true})}message('备份核验通过，请选择恢复方式。');
    }catch(e){if(generation===backupSourceGeneration){clearBackupSource('核验未通过：'+String(e?.message||e));throw e}}
  };
  $('backup-source-clear').addEventListener('click',()=>{if(!backupRestoreBusy)clearBackupSource()});
  $('backup-import-file').addEventListener('change',()=>run(async()=>{
    const file=$('backup-import-file').files?.[0];if(!file){clearBackupSource();return}
    await selectBackupSource(async()=>{const backup=await readBackupFile(file);const r=await request('/data-backup/source',{backup});return {backup,kind:r.kind,summary:r.summary,name:file.name}});
  }));
  const withSelectedBackup=async(action)=>{
    const source=selectedBackup;if(mobileViewOnly||backupRestoreBusy||!source)return;
    backupRestoreBusy=true;toggleBackupSourceActions();$('backup-restore-progress').textContent='';
    try{await action(source,()=>{if(source!==selectedBackup)throw Error('备份已变化，请重新核验')})}
    catch(e){$('backup-restore-progress').textContent='未完成恢复核验或操作：'+String(e?.message||e);throw e}
    finally{backupRestoreBusy=false;toggleBackupSourceActions()}
  };
  const repairSelectedMemory=async(source,assertCurrent)=>{
    const payload=restoreSourcePayload(source),inspected=await request('/main-session/memory/backup/inspect',payload);assertCurrent();
    const selection=await showBackupRestorePreview({summary:inspected.summary,preview:inspected.memoryPreview,memoryOnly:true});if(!selection)return;
    assertCurrent();const result=await request('/main-session/memory/backup/restore',{...payload,confirm:'RESTORE_DAFEIYU_MEMORY',restoreRevision:inspected.memoryPreview.revision,...selection});
    $('backup-restore-progress').textContent=result.unchanged?'没有可安全补回的项目。':`已补回 ${result.summary?.restoredEpisodes??0} 条经历、${result.summary?.restoredFiles??0} 个深层附件；恢复前备份：${result.safeguardPath}。请重启 DSH。`;
    message(result.unchanged?'记忆核对完成，未应用改动':'记忆补缺完成，请重启 DSH');await renderBackupFiles();
  };
  $('backup-memory-repair').addEventListener('click',()=>run(()=>withSelectedBackup(repairSelectedMemory)));
  const memoryRollbackContent=preview=>{
    const body=node('div','','memory-rollback-summary');
    const date=node('div','','memory-rollback-date');date.append(node('span','回退至备份时间','muted'),node('strong',localBackupDate(preview.createdAt)));body.append(date);
    const addRow=(label,value,warning=false)=>{
      const row=node('div','','memory-rollback-row');row.classList.toggle('rollback-warning',warning);
      row.append(node('span',label),node('strong',value));body.append(row);
    };
    addRow('人生经历','恢复至备份状态');
    addRow('内置长期记忆',preview.clearMissingLongTerm?'清空当前记忆':'恢复至备份状态',preview.clearMissingLongTerm===true);
    addRow('当前业务配置及授权','保留');
    addRow('恢复前原资料','保留救援副本');
    if(preview.clearMissingLongTerm===true){
      const warning=node('div','','backup-restore-notice');warning.append(node('strong','旧备份未包含长期记忆'),node('p','确认后将清空当前内置长期记忆（含旧会话记忆文件）。'));body.append(warning);
    }
    body.append(node('p','备份后新增或修改的对应记忆将退出当前记忆。未备份的现有私密资料不会被静默覆盖。','memory-rollback-note'),node('p','预约后总开关锁定关闭；完全退出 DSH 后执行。','memory-rollback-note'));
    return body;
  };
  $('backup-memory-rollback').addEventListener('click',()=>run(()=>withSelectedBackup(async(source,assertCurrent)=>{
    const payload={...disasterBasePayload(source),scope:'memory'}, {preview}=await request('/disaster-restore/preview',payload);assertCurrent();
    if(!await confirmAction({title:'回退人生记忆至备份状态？',content:memoryRollbackContent(preview),danger:true,confirmLabel:'确认回退并预约'}))return;
    assertCurrent();await request('/disaster-restore/schedule',{...payload,revision:preview.revision,confirmed:true,clearMissingLongTerm:preview.clearMissingLongTerm===true});try{await request('/disaster-restore/open-status',{})}catch{/* visible manual entry remains */}
    clearBackupSource('已预约停机记忆回退');await disasterStatus();await loadRuntimeControls();message('已预约记忆回退，请完全退出 DSH。');
  })));
  $('backup-disaster-selected').addEventListener('click',()=>run(()=>withSelectedBackup(async(source)=>{
    if(disasterBusy)return;setDisasterBase(source);if(!$('disaster-restore-dialog').open)showNativeDialog($('disaster-restore-dialog'));
    await disasterStatus();if(!['waiting','running'].includes(disasterJob?.status)&&!disasterMigrationPending)await verifyDisasterSources();
  })));
  $('backup-restore').addEventListener('click',()=>run(()=>withSelectedBackup(async(source,assertCurrent)=>{
    if(source.kind!=='business')return;
    const payload=restoreSourcePayload(source), {summary,restorePreview:preview}=await request('/data-backup/inspect',payload);assertCurrent();
    if(!preview)throw Error('宿主未提供分类预览，请升级后重试');
    const selection=await showBackupRestorePreview({summary,preview});if(!selection?.length)return;
    if(selection==='memory-repair'){await repairSelectedMemory(source,assertCurrent);return}
    assertCurrent();if(summary.legacyUnscoped&&!await confirmAction({title:'旧备份缺少身份标记',description:'无法确认属于当前鱼鱼。请确认只用于原来的账号资料目录，并已备份当前数据。',danger:true,confirmLabel:'确认同一条鱼并继续'}))return;
    assertCurrent();$('backup-restore-progress').textContent='正在检查备份和当前业务数据…';
    const result=await request('/data-backup/restore',{...payload,confirm:summary.legacyUnscoped?'RESTORE_LEGACY_UNSCOPED_DATA':'RESTORE_VERIFIED_DATA',selection,restoreRevision:preview.revision});
    const retained=`保留 ${result.retainedSettings??0} 项设置差异及 ${result.retainedRecords??0} 项历史记录差异。`;
    const lifeResult=result.lifeSettings?'当前自主生活：'+previewValue(result.lifeSettings.mode)+'。':'';
    $('backup-restore-progress').textContent=result.unchanged?'未应用改动。'+retained+lifeResult:`已应用 ${result.restoredSettings??0} 项设置及 ${result.restoredFiles??0} 个规则文件。${lifeResult}${retained}恢复前备份：${result.safeguardPath}。请重启 DSH。`;
    message(result.unchanged?'核对完成，未应用改动':'所选设置已恢复，请重启 DSH');await renderBackupFiles();
  })));
  $('meme-auto-save').addEventListener('click',()=>run(async()=>{
    await request('/config',{memeMemoryEnabled:$('meme-auto-enabled').checked});
    await loadMemeLearning();message('梗与网络文化学习设置已保存');
  }));
  const loadMemeLearning=async(pageScope=null)=>{pageScope?.check();
    const r=await request('/meme-learning',undefined, {pageScope});
    $('meme-auto-enabled').checked=r.enabled===true;
    $('meme-reflection-status').textContent='线索池待反思：'+(r.pending||0)+' 条 · '+(r.enabled?'自动收集中':'收集暂停')+(r.lastRunAt?' · 最近反思：'+new Date(r.lastRunAt).toLocaleString():'');
  };
  $('meme-learning-refresh').addEventListener('click',()=>run(loadMemeLearning));
  $('meme-learning-run').addEventListener('click',()=>run(async()=>{
    const r=await request('/meme-learning/reflect',{});
    await loadMemeLearning();await memeList();
    message(r.skipped?'未形成新知识：'+r.skipped:'本次新增 '+(r.created||0)+' 条网络文化知识（待核实证据等级）');
  }));

  const loadHomeOverview=async(pageScope=null)=>{pageScope?.check();
    // 只读生活总览：每张卡独立容错，不因为某个子系统故障掩盖其他信息。
    const resources=await Promise.allSettled([request('/life-memory/status',undefined, {pageScope}),request('/emotion-state',undefined, {pageScope}),request('/relationships?limit=1',undefined, {pageScope})]);pageScope?.check();
    const [memory,mood,friends]=resources.map(r=>r.status==='fulfilled'?r.value:null);
    const counts=memory?.counts||{};
    $('home-overview-memory').textContent=memory?`清晰 ${Number(counts.clear)||0} · 模糊 ${Number(counts.fuzzy)||0} · 印象 ${Number(counts.trace)||0}（已遗忘的细节不会恢复）`:'记忆概况暂不可用，可前往人生记忆查看';
    const emotion=mood?.state||mood||{};
    const labels={joyful:'开心',curious:'好奇',warm:'温暖',calm:'平静',tired:'疲惫',sad:'低落',irritated:'烦躁',neutral:'平稳'};
    $('home-overview-mood').textContent=mood?`当前：${labels[emotion.mood]||emotion.label||'平稳'}（模拟状态） · 活力 ${Math.max(0,Math.min(100,Number(emotion.energy)||0))}`:'心情暂不可用，可前往人生记忆查看';
    $('home-overview-social').textContent=friends?`已记录社会关系 ${Number(friends.total)||0} 位（含白名单基线）· 友情来自真实交流，不代表额外操作授权`:'好友近况暂不可用，可前往社交互动查看';
  };
  const loadHome=async(pageScope=null)=>{pageScope?.check();
    if(platformSettingsUnavailable()){await loadMainSession({setupOnly:true},pageScope);return;}
    if(onboarding && !onboarding.completed){await loadMainSession({setupOnly:true},pageScope);await loadSystemHealth({background:!!pageScope});return;}
    await Promise.all([loadSystemHealth({background:!!pageScope}),loadMainSession({setupOnly:true},pageScope),loadHomeOverview(pageScope)]);
  };
  const loadSocial=async(pageScope=null)=>{pageScope?.check();await Promise.all([loadSocialFriends(pageScope),loadSocialIntents(pageScope),loadOwnerDmAgentSettings(pageScope),loadCommentSettings(pageScope),renderEmotion(pageScope)])};
  // One read-only Life integration view over the existing stores: no second
  // personality/interest/todo/experience database and no model API calls.
  let runtimeControlState=null,runtimeControlBusy=false,runtimeControlRead=0,runtimeControlPending=0,systemHealthPending=0,systemHealthRead=0;
  const migrationBanner=$('episodic-migration-banner');
  let lastEpisodicReceipt=null;
  const renderEpisodicMigration=(receipt,unavailable=false)=>{
    if(!migrationBanner)return;
    if(!unavailable){lastEpisodicReceipt=receipt||null;}
    const current=unavailable?lastEpisodicReceipt:receipt;
    // Routine verification on restart is not a migration notification.
    migrationBanner.hidden=!current||!['migrated','legacy-retained'].includes(current.state);
    if(migrationBanner.hidden)return;
    migrationBanner.dataset.state=unavailable?'unknown':current.state;
    $('episodic-migration-title').textContent=unavailable?'记忆迁移状态暂时无法确认':current.title;
    $('episodic-migration-description').textContent=unavailable?'等待重新连接 DSH；请勿删除或覆盖记忆文件。':current.description;
    const counts=$('episodic-migration-counts');
    counts.hidden=unavailable||current.state!=='migrated'||!Number.isSafeInteger(current.verifiedEpisodes)||!Number.isSafeInteger(current.verifiedPackedRows);
    counts.textContent=counts.hidden?'':`切换时核验：${current.verifiedEpisodes} 条经历 · ${current.verifiedPackedRows} 条存储记录${current.backend==='python:sqlite3'?' · Python 备用导入':current.backend==='node:sqlite'?' · Node SQLite':''}`;
    $('episodic-migration-help').hidden=unavailable||current.state!=='legacy-retained';
    $('episodic-migration-reason').textContent=typeof current.reason==='string'?current.reason:'';
    const command=$('episodic-migration-command'),copy=$('episodic-migration-copy'),next=typeof current.command==='string'?current.command:'';
    if(command.textContent!==next){command.textContent=next;$('episodic-migration-copy-result').textContent='';}
    command.hidden=!next;copy.hidden=!next;
  };
  $('episodic-migration-copy')?.addEventListener('click',async()=>{
    if(mobileViewOnly||migrationBanner?.dataset.state!=='legacy-retained'||!lastEpisodicReceipt?.command)return;
    const result=$('episodic-migration-copy-result');
    try{await navigator.clipboard.writeText(lastEpisodicReceipt.command);result.textContent='已复制';}catch{result.textContent='复制失败，请手动选择命令';}
  });
  const pauseDialog=$('master-pause-dialog');
  let pauseCloseTimer=null;
  const clearPauseClose=()=>{if(pauseCloseTimer!==null){clearTimeout(pauseCloseTimer);pauseCloseTimer=null}};
  const schedulePauseClose=()=>{if(!pauseDialog.open||pauseDialog.dataset.phase!=='observed-idle'){clearPauseClose();return}if(pauseCloseTimer!==null)return;pauseCloseTimer=setTimeout(()=>{pauseCloseTimer=null;if(pauseDialog.open&&pauseDialog.dataset.phase==='observed-idle')pauseDialog.close()},1800)};
  pauseDialog.addEventListener('close',clearPauseClose);
  const renderMasterPause=(state)=>{
    const snapshot=state?.pauseStatus;
    const phase=['running','stopping','observed-idle'].includes(snapshot?.phase)?snapshot.phase:'unknown';
    $('runtime-pause-details').hidden=state?.masterEnabled!==false;
    pauseDialog.dataset.phase=phase;
    pauseDialog.querySelector('.pause-symbol').textContent=phase==='stopping'?'':phase==='observed-idle'?'✓':phase==='running'?'▶':'?';
    const summary=({running:'总开关仍开启',stopping:'总开关已关闭 · 等待在途任务实际结束','observed-idle':'总开关已关闭 · 已观测任务均已结束',unknown:'无法确认停止状态，请刷新重试'})[phase];
    if($('master-pause-summary').textContent!==summary)$('master-pause-summary').textContent=summary;
    $('master-pause-hint').textContent=({running:'当前允许已授权的新任务。',stopping:'正在等待已启动的工作实际结束，状态自动刷新。','observed-idle':'已接入的任务均已结束，总开关仍关闭。窗口即将自动关闭。',unknown:'暂不能确认任务是否结束，等待下一次状态刷新。'})[phase];
    const rows=$('master-pause-rows');
    const items=Array.isArray(snapshot?.rows)?snapshot.rows:[];
    // Reconcile in place so the polling interval does not restart the animation.
    const existing=new Map([...rows.children].map(row=>[row.dataset.label,row]));
    for(const item of items){
      const row=existing.get(item.label)||node('div','','pause-row');row.dataset.label=item.label;
      if(!row.firstChild){const label=node('span',item.label);label.append(node('small','','pause-detail'));row.append(label,node('span','','pause-value'));}
      const detail=row.querySelector('.pause-detail');detail.textContent=Array.isArray(item.details)?item.details.map(x=>x.label+' · '+x.active+' 项').join(' / '):'';detail.hidden=!detail.textContent;
      row.dataset.state=item.active===null?'unknown':item.active>0?'active':'idle';
      row.lastChild.textContent=item.active===null?'状态未知':item.active>0?`等待结束 · ${item.active} 项`:'无在途任务';
      if(!row.parentNode)rows.append(row);existing.delete(item.label);
    }
    for(const row of existing.values())row.remove();
    schedulePauseClose();
  };
  const openMasterPause=()=>{renderMasterPause(runtimeControlState);if(!pauseDialog.open)showNativeDialog(pauseDialog);schedulePauseClose();};
  $('runtime-pause-details').addEventListener('click',openMasterPause);
  $('master-pause-close').addEventListener('click',()=>pauseDialog.close());
  const pausePoll=setInterval(()=>{if(pauseDialog.open&&!document.hidden)void loadRuntimeControls({background:true})},2500);
  const loadRuntimeControls=async({background=false}={})=>{
    const bar=$('runtime-controls');if(!bar)return;
    bar.hidden=mobileViewOnly||!platformUIReady(onboarding)||wizardIsActive()||setupTourIndex>=0;
    if(mobileViewOnly||runtimeControlBusy||(background&&runtimeControlPending))return;
    runtimeControlPending++;const version=++runtimeControlRead;
    try{const state=await request('/runtime-controls',undefined,{background});if(version!==runtimeControlRead||runtimeControlBusy)return;runtimeControlState=state;renderMasterPause(state);renderEpisodicMigration(state.episodicMigration);
      if(!disasterJob||state.disasterPending===true||['waiting','running'].includes(disasterJob?.status)||(disasterJob?.status==='completed'&&!$('restore-reservation-banner').hidden))void disasterStatus().catch(()=>{});
      const semanticWarning=$('required-semantic-warning');if(semanticWarning){semanticWarning.hidden=!state.semanticIssue;const message=$('required-semantic-warning-text');if(message)message.textContent=state.semanticIssue==='embedding-model-starting'?'本地语义模型正在启动，业务暂时暂停；启动成功后恢复原总开关偏好。':'必需本地语义模型不可用，大肥鱼总开关已暂停。请前往 AI 模型页核验模型及运行时，修复后手动开启。';}
      const master=$('runtime-master'),life=$('runtime-life'),replies=$('runtime-replies'),vision=$('runtime-vision');master.textContent='🐳 大肥鱼总开关 · '+(state.masterEnabled?'开启':'关闭');master.setAttribute('aria-checked',String(state.masterEnabled));master.setAttribute('aria-pressed',String(state.masterEnabled));master.disabled=state.disasterPending===true||(!state.masterEnabled&&state.masterAvailable!==true);master.dataset.readinessDisabled=String(master.disabled);master.title=state.disasterPending?'已有恢复预约，取消或结算后方可开启':state.semanticIssue?'必需本地语义模型不可用，请先修复':'与插件设置中的大肥鱼总开关相同；关闭不修改原生活方案或互动授权';life.textContent='自主生活 · '+(!state.masterEnabled?'暂停（总开关关闭）':state.lifeMode==='shadow'?'观察':state.lifeEnabled?(state.lifeRunning?'开启':'开启（未就绪）'):'暂停');replies.textContent='互动回复 · '+(!state.masterEnabled?'暂停（总开关关闭）':state.repliesEnabled?(state.repliesAvailable?'开启':'开启（未就绪）'):'暂停');
      life.setAttribute('aria-pressed',String(state.lifeEnabled));replies.setAttribute('aria-pressed',String(state.repliesEnabled));
      life.disabled=!state.lifeEnabled&&state.lifeMode!=='shadow'&&(!state.ready||!state.masterEnabled);replies.disabled=!state.repliesEnabled&&(!state.ready||!state.masterEnabled);
      vision.textContent='视频感知 · '+(state.visionEnabled?(state.visionAvailable?'开启':'开启（未就绪）'):'关闭');vision.setAttribute('aria-pressed',String(state.visionEnabled===true));vision.disabled=typeof state.visionEnabled!=='boolean';vision.title=(state.visionAvailable?'':'当前运行条件未就绪；仍可保存视频感知开关，实际观察需总开关、模型及平台就绪。')+'关闭后停止新的视频取帧及画面识别；字幕、语音转写、已有记忆和社交图片识别不受影响。已提交的模型请求可能仍需收尾。';
      for(const button of [master,life,replies,vision])button.dataset.readinessDisabled=String(button.disabled);
      life.title=state.lifeRunning?'自主生活已启用；仍受活动窗口和预算限制':'停止或启用自主调度，不改变原生活节奏';replies.title='暂停评论及私信回复（包括主人）；已授权计数和通知继续接收，待核对义务保留，恢复后按原权限与预算处理，不保证一定回复';
    }catch{if(version!==runtimeControlRead)return;runtimeControlState=null;renderMasterPause(null);renderEpisodicMigration(null,true);for(const id of ['runtime-master','runtime-life','runtime-replies','runtime-vision']){$(id).disabled=true;$(id).dataset.readinessDisabled='true';$(id).setAttribute('aria-pressed','false');}$('runtime-master').textContent='🐳 大肥鱼总开关 · 未知';$('runtime-master').dataset.readinessDisabled='true';$('runtime-master').setAttribute('aria-checked','false');$('runtime-master').setAttribute('aria-pressed','false');$('runtime-life').textContent='自主生活 · 未知';$('runtime-replies').textContent='互动回复 · 未知';$('runtime-vision').textContent='视频感知 · 未知';}
    finally{runtimeControlPending--;}
  };
  for(const [id,control] of [['runtime-master','master'],['runtime-life','life'],['runtime-replies','replies'],['runtime-vision','vision']])$(id).addEventListener('click',()=>run(async()=>{
    if(runtimeControlBusy||!runtimeControlState||wizardIsActive()||setupTourIndex>=0||mobileViewOnly)return;
    const state=runtimeControlState,enabled=control==='master'?!state.masterEnabled:control==='life'?!state.lifeEnabled&&state.lifeMode!=='shadow':control==='vision'?!state.visionEnabled:!state.repliesEnabled;
    if(settingDrafts.size&&!(control==='vision'&&!enabled))throw Error('请先保存或取消当前未保存设置');
    runtimeControlBusy=true;runtimeControlRead++;$('runtime-master').disabled=true;$('runtime-life').disabled=true;$('runtime-replies').disabled=true;$('runtime-vision').disabled=true;
    try{const saved=await request('/runtime-controls',{control,enabled,revision:state.revision});if(saved.localVerified!==true)throw Error('未取得运行控制保存回执');if(control==='master'&&saved.masterEnabled!==enabled)throw Error('总开关状态回读不一致');if(control==='master'&&!enabled){runtimeControlState=saved;openMasterPause();}if(control==='vision'){if(saved.visionEnabled!==enabled)throw Error('视频感知状态回读不一致');for(const id of ['models-vision-enabled','bili-video-vision-enabled']){const field=$(id);if(field){field.checked=enabled;settingDraftTracker.committed(field);}}syncVisionModeUI();summarizeSaveDrafts();}message(control==='vision'?(enabled?'视频感知已开启；仍受模型及权限门禁限制':'视频感知已关闭；已发出的请求可能仍需收尾，未完成结果不会作为新观看证据'):'已保存运行控制；已提交平台的在途请求不能撤回');if(active==='life-agent')await loadUnifiedLifeSettings();else if(active==='firststart')await loadFirstStart();}
    finally{runtimeControlBusy=false;closeHealthBubble();await loadRuntimeControls();await loadSystemHealth()}
  }));
  let activeHealthBubble=null;
  const closeHealthBubble=()=>{if(!activeHealthBubble)return;const {chip,bubble}=activeHealthBubble;chip.setAttribute('aria-expanded','false');bubble.hidden=true;activeHealthBubble=null;};
  const addHealthChip=(channels,item,status,detail)=>{
    const wrap=node('div','','health-channel-wrap'),chip=node('button','','health-channel-chip'),bubble=node('div','','health-channel-bubble');
    const heading=node('div','','health-bubble-heading'),body=node('div','','health-bubble-body');
    heading.append(node('strong',item.label||'运行状态'),node('small',status,'health-bubble-status'));
    for(const line of String(detail||'').split(' · ').filter(Boolean))body.append(node('div',line,'health-bubble-row'));
    const copy=node('button','复制详情','health-bubble-copy');copy.type='button';
    copy.addEventListener('click',async()=>{try{await navigator.clipboard.writeText([item.label,status,detail].filter(Boolean).join('\n'));copy.textContent='已复制';}catch{copy.textContent='请选中文字手动复制';}});
    bubble.append(heading,body,copy);
    chip.type='button';chip.dataset.state=item.state||'unknown';chip.setAttribute('aria-expanded','false');
    bubble.id='health-detail-'+item.id;bubble.hidden=true;bubble.setAttribute('role','region');bubble.setAttribute('aria-label',(item.label||'运行状态')+'详情');
    chip.setAttribute('aria-controls',bubble.id);chip.append(node('strong',item.label||'运行状态'),node('small',status));
    const position=()=>{const r=chip.getBoundingClientRect(),w=bubble.offsetWidth,h=bubble.offsetHeight;const below=r.bottom+h<=window.innerHeight-8||r.top<h+8;bubble.style.left=Math.max(8,Math.min(r.left,window.innerWidth-w-8))+'px';bubble.style.top=Math.max(8,below?r.bottom:r.top-h)+'px';};
    chip.addEventListener('click',()=>{if(activeHealthBubble?.chip===chip){closeHealthBubble();return;}closeHealthBubble();bubble.hidden=false;chip.setAttribute('aria-expanded','true');activeHealthBubble={chip,bubble,position};position();});
    // A click-open panel remains open while selecting text, copying or scrolling.
    // Explicit outside click, Escape or clicking its own chip closes it.
    wrap.addEventListener('keydown',event=>{if(event.key==='Escape'&&activeHealthBubble?.chip===chip){event.stopPropagation();closeHealthBubble();chip.focus();}});
    wrap.append(chip,bubble);channels.append(wrap);
  };
  document.addEventListener('pointerdown',event=>{if(activeHealthBubble&&!activeHealthBubble.chip.parentElement?.contains(event.target))closeHealthBubble();});
  window.addEventListener('resize',()=>activeHealthBubble?.position());window.addEventListener('scroll',()=>activeHealthBubble?.position(),{capture:true,passive:true});
  const loadSystemHealth=async({background=false}={})=>{
    void loadRuntimeControls({background});const banner=$('life-system-health');if(!banner)return;
    if(!platformUIReady(onboarding)){banner.hidden=true;return;}
    if(background&&systemHealthPending)return;systemHealthPending++;const read=++systemHealthRead;
    try{
      const data=await request('/life-agent/system-health',undefined,{background});if(read!==systemHealthRead)return;const issues=Array.isArray(data.issues)?data.issues:[];
      banner.hidden=false;
      const channels=$('life-health-channels');const preserveHealthSelection=Boolean(activeHealthBubble);if(!preserveHealthSelection)channels.replaceChildren();
      const visionIssue=issues.find(x=>x.id==='vision');
      const receiveIssue=issues.find(x=>x.id==='receive');$('life-health-details').dataset.receive=String(Boolean(receiveIssue));$('life-health-details').textContent=receiveIssue?.code==='receive-recovery-required'?'前往恢复实时接收':receiveIssue?'查看实时接收状态':'查看详情';
      const restoreVision=$('life-health-restore-ollama'),checkVision=$('life-health-vision-models');
      restoreVision.hidden=!visionIssue?.canCheckOllama||mobileViewOnly;
      checkVision.hidden=!visionIssue;
      const clear=$('life-health-clear-model-backoff')
      const networkClear=$('life-health-clear-network-backoff')
      const model=issues.find(x=>x.id==='model'&&x.inBackoff===true&&Number(x.retryAt)>Date.now())
      clear.hidden=!model||mobileViewOnly;clear.disabled=!model||mobileViewOnly;clear.dataset.retryAt=model?String(model.retryAt):''
      clear.title='仅取消 Life 模型失败退避，不会立即调用模型，也不解除 B站风控、发送冷却或每日额度。'
      const network=issues.find(x=>x.id==='network')
      const expectedNetwork=Object.fromEntries((network?.channels||[])
        .filter(x=>x?.canClear===true&&x.category==='network'&&Number.isSafeInteger(Number(x.networkRetryAt))&&Number(x.networkRetryAt)>Date.now())
        .map(x=>[x.id,Number(x.networkRetryAt)]))
      networkClear.hidden=!Object.keys(expectedNetwork).length||mobileViewOnly
      networkClear.disabled=!Object.keys(expectedNetwork).length||mobileViewOnly
      networkClear.dataset.expected=JSON.stringify(expectedNetwork)
      networkClear.title='只清除 DNS／连接失败产生的评论、@ 或私信轮询退避；绝不清除 B站 -509 限流、读取预算或发送权限。'
      const liveChannels=Array.isArray(data.channels)?data.channels:[];
      const stateLabel={ok:'上次成功',failed:'上次失败',running:'进行中',backoff:'退避中',disabled:'未启用',unknown:'待观察'};
      for(const item of liveChannels){
        const status=item.statusLabel||(item.id==='websocket-receive'?'状态不可读':item.id==='native-vision-service'?(item.state==='ok'?'资源就绪':item.state==='disabled'?'未启用':'待检查'):item.id==='dsh-vision-service'?(item.state==='ok'?'图片验收已认可':item.state==='disabled'?'未启用':'待验收'):item.id==='ollama-service'?(item.state==='ok'?'当前可用':item.state==='disabled'?'未启用':'当前需检查'):(stateLabel[item.state]||'未知'));
        const evidence=item.id==='websocket-receive'?[item.lastAt?'最近收帧：'+formatLocalTime(item.lastAt):'暂无收帧记录',item.lastHintAt?'最近业务提示：'+formatLocalTime(item.lastHintAt):'暂无业务提示记录',item.receivedFrames!=null?'收帧 '+item.receivedFrames+' 次':'',item.officialHints!=null?'业务提示 '+item.officialHints+' 次':''].filter(Boolean).join(' · '):'';
        const detail=[item.detail,evidence,item.model?'模型：'+item.model:'',item.lastAt&&item.id!=='websocket-receive'?'最近相关记录：'+formatLocalTime(item.lastAt):'',item.streak?'连续失败：'+item.streak:'',item.retryAt?'预计恢复：'+formatLocalTime(item.retryAt):''].filter(Boolean).join(' · ');
        if(!preserveHealthSelection)addHealthChip(channels,item,status,detail);
      }
      if(!issues.length){
        banner.dataset.level='ok';
        $('life-health-title').textContent='后台运行状态 · 暂无当前告警';
        $('life-health-detail').textContent='接收、回复开关、视觉资源与历史回执分别展示；不启动推理或探测 B站。';
        $('life-health-retry').textContent='';
        return;
      }
      const first=issues.find(x=>x.id==='receive')||issues.find(x=>x.id==='network')||issues[0];
      $('life-health-title').textContent=visionIssue?(visionIssue.title||'视觉状态需检查')+' · '+issues.length+' 项需关注':'后台运行状态 · '+issues.length+' 项需关注';
      $('life-health-detail').textContent=issues.map(x=>(x.title?x.title+'：':'')+(x.detail||'原因未知')).join('；')
      const retry=Number(first.retryAt)||0;
      $('life-health-retry').textContent=retry?'最早预计重试：'+formatLocalTime(retry):'查看详情了解消息感知与保护状态';
      banner.dataset.level=issues.some(x=>x.severity==='critical')?'critical':'warning';
      // Persistent status chips above already include channel backoff and hover detail.

    }catch{
      if(read!==systemHealthRead)return;
      $('life-health-clear-model-backoff').hidden=true;
      $('life-health-clear-network-backoff').hidden=true;
      $('life-health-restore-ollama').hidden=true;$('life-health-vision-models').hidden=true;
      banner.hidden=false;banner.dataset.level='critical';
      $('life-health-title').textContent='本地运行状态暂不可读取';
      $('life-health-detail').textContent='不能确认后台是否正常，请检查系统状态或诊断日志。';$('life-health-retry').textContent='';
      if(!activeHealthBubble)$('life-health-channels').replaceChildren();
    }
    finally{systemHealthPending--;}
  };
  $('life-health-clear-model-backoff').addEventListener('click',()=>run(async()=>{
    const button=$('life-health-clear-model-backoff')
    const expectedRetryAt=Number(button.dataset.retryAt)
    if(!Number.isSafeInteger(expectedRetryAt)||expectedRetryAt<=Date.now())return loadSystemHealth()
    if(!await confirmAction({title:'解除 Life 模型失败等待',confirmLabel:'确认解除模型等待',
      description:'只清除当前 Life 规划模型的失败退避计时。不立即重试模型，不解除社交发送/B站风控冷却，不修改任何额度或发布权限。若中转站仍故障，下次调用会重新退避。'})){message('已取消，未修改模型等待状态。');return}
    button.disabled=true
    try{await request('/life-agent/model-backoff/clear',{confirm:true,expectedRetryAt});message('已解除 Life 模型失败等待；没有立即调用模型。')}
    finally{await loadSystemHealth()}
  }))
  $('life-health-clear-network-backoff').addEventListener('click',()=>run(async()=>{
    const button=$('life-health-clear-network-backoff')
    let expected={}
    try{expected=JSON.parse(button.dataset.expected||'{}')}catch{}
    if(!expected||typeof expected!=='object'||Array.isArray(expected)||!Object.keys(expected).length)return loadSystemHealth()
    if(!await confirmAction({title:'解除网络连接失败等待',confirmLabel:'确认解除连接等待',
      description:'只清除已确认的 DNS／连接失败退避，让后台在下一次调度 tick 重新尝试读取。不会清除 B站 -509/429 限流、共享读取预算、账号门禁、发送冷却或任何发送授权；若网络仍不可用，会重新进入退避。'})){message('已取消，未修改连接等待状态。');return}
    button.disabled=true
    try{
      const result=await request('/interaction-backoff/clear-network',{confirm:true,expected})
      const names={dm:'私信',replies:'评论回复',mentions:'@ 与点赞'};
      const cleared=(result?.cleared||[]).map(key=>names[key]).filter(Boolean);
      message(result?.ok?'已解除连接失败等待：'+cleared.join('、')+'；其他保护仍有效，等待正常调度。':'网络退避状态已变化，请刷新诊断。')
    }finally{await loadSystemHealth()}
  }))
  $('life-health-restore-ollama').addEventListener('click',()=>run(async()=>{
    if(mobileViewOnly)return;
    try{await checkOllama()}finally{await loadSystemHealth()}
  }));
  $('life-health-vision-models').addEventListener('click',async()=>{if(active!=='models')await switchTab('models');if(active==='models')revealTarget($('models-vision-settings'))});
  $('life-health-details').addEventListener('click',async()=>{const receive=$('life-health-details').dataset.receive==='true';if(active!=='polling')await switchTab('polling');if(receive&&active==='polling')revealTarget($('polling-native-receive-state'))});
  // Life growth dashboard consumes existing, account-scoped read-only projections.
  // A bar is an absolute evidence count relative to the largest visible count,
  // never a personality score, preference strength or probability.
  const renderLifeGrowthEvidence=(growth,audit)=>{
    const status=$('life-growth-status'),kpis=$('life-growth-kpis'),interests=$('life-growth-interests'),traits=$('life-growth-personality');
    const chain=$('life-growth-chain'),diagnosis=$('life-growth-diagnosis');
    for(const target of [kpis,interests,traits,chain])target.replaceChildren();
    if(!growth||growth.scope!=='current-account-public-evidence-only'){
      status.textContent='成长证据暂不可用；不会用零值或缓存结果伪装成功。';
      diagnosis.textContent='当前缺少可核验的成长归因。请查看诊断页或账号状态。';return;
    }
    const clamp=value=>Number.isSafeInteger(value)&&value>=0?Math.min(9999,value):0;
    const yields=growth.exploration||{};
    const metrics=[['探索片段',yields.episodes],['新视频资料',yields.verifiedVideoMetadata],['评论信息条目',yields.verifiedDiscussionItems],['作者公开作品',yields.verifiedCreatorPosts]];
    for(const [label,value] of metrics){const tile=node('div','','growth-kpi');tile.appendChild(node('strong',String(clamp(value))));tile.appendChild(node('small',label));kpis.appendChild(tile)}
    const meter=(container,label,value,max,muted=false)=>{
      const line=node('div','','growth-measure'),head=node('div','','growth-measure-head');
      head.appendChild(node('span',label));head.appendChild(node('b',String(clamp(value))));
      const track=node('div','','growth-meter'),bar=node('span','',muted?'growth-muted':'');
      bar.style.width=(max>0?(100*clamp(value)/max):0).toFixed(1)+'%';
      track.appendChild(bar);line.appendChild(head);line.appendChild(track);container.appendChild(line);
    };
    const milestones=Array.isArray(growth.independentInterestMilestones)?growth.independentInterestMilestones:[];
    const names={emerging:'萌芽',growing:'发展',stable:'稳定'};
    if(milestones.length){
      const group=node('div','','growth-milestones');
      for(const item of milestones.slice(0,8))group.appendChild(node('span',`${names[item.stage]||'阶段未知'} · ${clamp(item.evidenceCount)} 条独立证据 · ${clamp(item.evidenceDays)} 天`));
      interests.appendChild(group);
    }else interests.appendChild(node('p','目前没有达到跨日独立证据要求的兴趣阶段，不能解释为鱼鱼没有兴趣。','muted'));
    const reflection=growth.reflection;
    if(reflection){const max=Math.max(1,clamp(reflection.personalityObserved),clamp(reflection.personalityProposed),clamp(reflection.personalityAccepted));
      meter(traits,'已处理的公开观察',reflection.personalityObserved,max);
      meter(traits,'提出的人格成长建议',reflection.personalityProposed,max,true);
      meter(traits,'原成长机制已采纳',reflection.personalityAccepted,max);
      traits.appendChild(node('p',`本轮反思处理 ${clamp(reflection.processed)} 项；计数不表示一次行动造成特质改变。`,'muted'));
    }else traits.appendChild(node('p','目前没有开启且记录完整的公开人格反思批次；不展示猜测值。','muted'));
    const reportOk=audit&&audit.scope==='current-account-recent-traces';
    const steps=[
      ['① 决策前提供的背景',reportOk?`${clamp(audit.inspectedRuns)} 轮诊断中，${clamp(audit.lifeVoiceOffered)} 轮记录了 Life Voice 输入；${clamp(audit.interestCueCandidates)} 轮存在好奇线索候选；${clamp(audit.publicInterestEvidenceOffered)} 轮明确提供公开兴趣证据，${clamp(audit.publicMemoryEvidenceOffered)} 轮明确提供可回忆公开经历。`:'近期决策诊断暂不可读。'],
      ['② 真实行动与回执',reportOk?`${clamp(audit.modelDecisions)} 轮有已解析模型选择；${clamp(audit.newEvidenceReadSteps)} 次新增证据、${clamp(audit.noNoveltyReadSteps)} 次无增量读取；${clamp(audit.memoryProjectionsQueued)} 项记忆排队。`:'无法确认单次行动与回执的关联。'],
      ['③ 未来成长可用的证据',`${milestones.length} 组跨日兴趣阶段，${reflection?clamp(reflection.personalityAccepted)+' 项人格采纳记录':'人格采纳未获得有效记录'}。尚不能归因于具体一次决策。`]
    ];
    for(const [title,description] of steps){const item=node('div','','growth-chain-item');item.appendChild(node('b',title));item.appendChild(node('p',description));chain.appendChild(item)}
    status.textContent=`当前账号的只读证据 · 近七天 ${clamp(yields.episodes)} 段探索 · 决策轨迹 ${reportOk?clamp(audit.inspectedRuns)+' 轮':'不可用'}（最近至多 30 轮）`;
    diagnosis.textContent=reportOk?`审计：${clamp(audit.episodeStepLimits)} 次 Episode 步数上限，${clamp(audit.unsettledRuns)} 轮未结算。模型可能看到兴趣线索与人格背景，但日志无法证明它实际依据哪个特质做出选择；记忆排队不等于已召回，跨日兴趣证据不等于人格变化。`:
      '决策诊断不可用；探索统计和成长记录仍可独立查看，但不能形成完整双向证据链。';
  };
  const renderLifeActionRecords=data=>{
    const list=$('life-action-records-list'),status=$('life-action-records-status');list.replaceChildren();
    if(data?.ok!==true){status.textContent='当前账号的行动状态暂不可读，不能推断已发送。';return}
    const rows=Array.isArray(data.rows)?data.rows:[];
    const names={dm_reply:'私信回复',dm_follow:'私信联系人关注',dm_unfollow:'私信联系人取关',comment_reply:'评论回复',video_comment:'视频原创评论',video_like:'视频点赞',video_collect:'视频收藏',video_follow:'视频作者关注',video_unfollow:'视频作者取关'};
    const states={selected:'已自主选择',queued:'等待执行',executing:'平台执行中 / 需核验',verified:'已核验',blocked:'执行被阻断',uncertain:'结果未知，不自动重发',system_deferred:'系统延期',fish_deferred:'自主延期',declined:'自主拒绝'};
    // The backend already returns one redacted record per decision. The same
    // category often appears dozens of times, so aggregate for human scanning;
    // do not merge distinct records in the audit ledger or imply recipient IDs.
    const grouped=new Map();
    for(const entry of rows){
      const key=[entry.kind,entry.state,entry.reviewRequired===true,entry.hasVerifiedReceipt===true].join('|');
      const current=grouped.get(key);
      if(current)current.count++;else grouped.set(key,{...entry,count:1});
    }
    status.textContent=rows.length?`最近 ${rows.length} 条脱敏行动记录 · 归并为 ${grouped.size} 类状态（原账本保持逐条）`:'暂无登记的行动记录。无记录不等于鱼鱼没有兴趣。';
    for(const entry of [...grouped.values()].slice(0,20)){
      const line=node('div','','growth-measure-head');line.style.padding='6px 0';
      line.appendChild(node('span',(names[entry.kind]||'其他行动')+(entry.count>1?` · ${entry.count} 次`:'')));
      line.appendChild(node('b',(states[entry.state]||'状态未知')+(entry.reviewRequired?' · 待核验':'')));
      list.appendChild(line);
    }
  };
  const loadLifeIntegration=async(pageScope=null)=>{pageScope?.check();
    await loadSystemHealth({background:!!pageScope});
    const labels={connected:'已接线',unavailable:'无法读取'};
    const put=(id,value)=>{$(id).textContent=value};
    try{
      const r=await request('/life-agent/integration-status',undefined, {pageScope});
      const mode=r.masterEnabled===false?'总开关关闭（不会启动生活决策）':({off:'暂停',shadow:'影子观察',active:'自主探索'}[r.mode]||'未知');
      put('life-link-planner',mode+' · 今日生活决策 '+(r.decision?.runsToday||0)+' 次，社交只读关注 '+(r.decision?.socialAttentionToday||0)+' 次');
      put('life-link-memory',(labels[r.memory?.state]||'无法读取')+' · 目前可回忆 '+(r.memory?.recallable||0)+' 条 · 待补偿投影 '+(r.memory?.projectionPending||0)+' 项');
      put('life-link-todos',(labels[r.todos?.state]||'无法读取')+' · 未完成 '+(r.todos?.open||0)+'、延期 '+(r.todos?.deferred||0)+'、结果未知 '+(r.todos?.uncertain||0));
      put('life-link-interests',(labels[r.interests?.state]||'无法读取')+' · 当前合格选片方向 '+(r.interests?.eligibleTopics||0)+' 个（不等于已观看）');
      put('life-link-personality',(labels[r.personality?.state]||'无法读取')+' · '+(r.personality?.enabled?'成长证据评估已开启':'成长评估已关闭')+' · 有证据特质 '+(r.personality?.evidenceTraits||0)+' 类；待反思 '+(r.reflection?.pending||0)+' 项');
      const rs=r.resourceCoordination;
      if(rs?.ok===true){
        const waits=rs.pending||{},active=rs.active||{};
        put('life-resource-snapshot','资源协调 · 模型 '+(active.model||0)+'/'+(rs.capacity?.model||1)+
          '，读取 '+(active.biliRead||0)+'/'+(rs.capacity?.biliRead||1)+
          '，视频 '+(active.video||0)+'，视觉 '+(active.vision||0)+
          ' · 等待：社交 '+(waits.social||0)+'、续办 '+(waits.continuation||0)+
          '、探索 '+(waits.exploration||0)+'、后台 '+(waits.background||0)+
          ' · 延期 '+(rs.deferred||0)+'（仅当前插件进程）');
      }else put('life-resource-snapshot','资源协调状态不可用；不表示各系统空闲。');
      renderLifeGrowthEvidence(r.growthAttribution,r.growthAudit);
      renderLifeActionRecords(r.actionRecords);
      put('life-link-social',r.social?.decisionOwner==='life'?'两渠道已记录 Life 决策归属 · 真实平台仍待验收':
        r.social?.decisionOwner==='mixed'?'部分渠道处于 Life 维护试点 · 其他仍由旧聊天处理器负责':
        '当前由原有聊天系统回复 · 新 Life 尚未接管');
      const gaps=[['记忆协调',r.memory?.coordinator],['人生记忆',r.memory?.state],['反思',r.reflection?.state],['人格',r.personality?.state],['待办',r.todos?.state],['兴趣',r.interests?.state],['关系',r.relationships?.state]].filter(x=>x[1]!=='connected');
      put('life-integration-warning',gaps.length?'部分数据尚未就绪：'+gaps.map(x=>x[0]).join('、')+'。可以在诊断页查看详情。':'数据连接正常。生活经历、回忆和成长仍分别以各自记录为准。');
    }catch(e){pageScope?.check();
      renderLifeGrowthEvidence(null,null);
      renderLifeActionRecords(null);
      put('life-resource-snapshot','资源协调状态读取失败。');
      put('life-integration-warning','Life 接线状态读取失败：'+String(e?.message||e).slice(0,120)+'。不能据此宣称各系统运行正常。');
      for(const id of ['life-link-planner','life-link-memory','life-link-todos','life-link-interests','life-link-personality','life-link-social'])put(id,'读取失败');
    }
  };
  $('life-growth-refresh').addEventListener('click',()=>run(async()=>{await loadLifeIntegration();message('已重新核对当前账号的探索与成长只读证据；没有调用模型或平台写入。')}));
  $('life-integration-refresh').addEventListener('click',()=>run(async()=>{if(active==='life-agent')await Promise.all([refreshLiveNow(),loadLifeIntegration(),loadUnifiedLifeSettings()]);else await refreshLiveNow();message('已刷新生活状态。')}));
  if(typeof setInterval==='function')setInterval(()=>{if(!document.hidden){
    loadSystemHealth({background:true}).catch(()=>{});
    const scope=navigationScope;if(active==='polling')void refreshRateFlow(scope);if(active==='life-agent'&&scope&&!scope.loading){refreshLifeDecisionMeter({background:true},scope).catch(()=>{});loadLifeVideoGallery({background:true},scope).catch(()=>{})}
  }},30_000);
  const loaders={
    firststart:loadFirstStart,models:s=>loadModels(undefined,s),bili:loadBili,dynamic:loadDailyDynamic,
    backup:s=>Promise.all([loadBackupDirectory(s),loadLifeMemoryHealth(s),loadStorageLocation(undefined,s),renderBackupFiles(s)]),
    diagnostics:loadDiagnostics,reports:s=>Promise.allSettled([loadReport(s),refreshPluginStatus()]),
    quotas:loadQuotas,polling:loadPolling,persona:loadPersona,social:loadSocial,home:loadHome,
    'life-agent':s=>Promise.all([loadUnifiedLifeSettings(s),loadLifeIntegration(s),renderEmotion(s),reconcileVisibleLife(s),loadLifeVideoGallery(undefined,s)]),
    plans:s=>Promise.all([loadOwnerTodos(undefined,s),loadLifeOpportunities(undefined,s)]),life:loadLifeMemory,
    relationships:async s=>{await loadRelationshipSettings(s);await loadFriendRelationships(undefined,s)},
    dm:loadDmAll,comments:loadCommentsAll,growth:growthList,
    personality:async s=>{if(aiDebugActive&&aiDebugPreview){await loadPersonalityEvolution(true,aiDebugHistory.length,aiDebugPreview,s)}else if(sandboxActive){await loadPersonalityEvolution(true,sandboxStep,null,s);s.check();startSandboxTimer()}else await loadPersonalityEvolution(false,undefined,null,s)},
    'open-platform':async()=>{},meme:async s=>{await memeList(s);await loadMemeLearning(s)},stickers:loadStickers
  };
  // SSE provides low-latency hints. A visible-only four-second snapshot
  // reconciliation covers lost events, proxies blocking SSE and reconnect gaps.
  // These endpoints are read-only and never trigger B站 actions or model calls.
  let lifeStream=null,lifeStreamDebounce=null;
  const pendingLifeChanges=new Set();
  const flushLifeChanges=async()=>{
    lifeStreamDebounce=null;
    const scope=navigationScope;if(document.hidden||!scope||scope.cancelled)return;
    if(scope.loading){lifeStreamDebounce=setTimeout(()=>{void flushLifeChanges()},260);return;}
    const kinds=new Set(pendingLifeChanges);pendingLifeChanges.clear();
    if(active==='life-agent'){
      const tasks=[];
      if(kinds.has('life')||kinds.has('timeline'))tasks.push(reconcileVisibleLife(scope),loadLifeVideoGallery({background:true},scope));
      await Promise.allSettled(tasks);
    }else if(active==='life'&&(kinds.has('memory-recall')||kinds.has('life'))){
      if($('neural-recall-activity')?.open||neuralViewport.getBoundingClientRect().bottom>0&&neuralViewport.getBoundingClientRect().top<window.innerHeight)await refreshNeuralActivation(undefined,scope).catch(()=>{});
    }else if(active==='plans'&&(kinds.has('plans')||kinds.has('timeline'))){
      await Promise.allSettled([loadOwnerTodos({background:true},scope),loadLifeOpportunities({background:true},scope)]);
    }
  };
  const scheduleLifeChange=(kind)=>{
    if(!['life','plans','timeline','memory-recall'].includes(kind))return;
    pendingLifeChanges.add(kind);
    if(document.hidden)return;
    if(lifeStreamDebounce!==null)clearTimeout(lifeStreamDebounce);
    lifeStreamDebounce=setTimeout(()=>{void flushLifeChanges()},260);
  };
  let lifeReconcileBusy=false;
  const reconcileVisibleLife=async(scope=navigationScope)=>{
    if(document.hidden||!platformUIReady(onboarding)||lifeReconcileBusy||(active!=='life-agent'&&onboarding?.capabilities?.active?.persona!==true))return;
    lifeReconcileBusy=true;
    try{const tasks=[refreshLiveNow({background:true})];if(onboarding?.capabilities?.active?.persona===true)tasks.push(refreshMoodTheme());if(active==='life-agent'&&scope&&!scope.cancelled)tasks.push(loadLifeBehaviorTree({background:true},scope),loadLifeNowTimeline({background:true},scope));await Promise.allSettled(tasks);}
    finally{lifeReconcileBusy=false;}
  };
  const lifeReconcileTimer=typeof setInterval==='function'?setInterval(()=>{if(!navigationScope?.loading)void reconcileVisibleLife();void refreshPluginStatus({background:true});if(active==='backup'&&!document.hidden)void pollStorageCancellation();if(!document.hidden&&(active==='polling'||active==='firststart'))void loadBrowserLogin()},4000):null;
  const neuralActivationTimer=typeof setInterval==='function'?setInterval(()=>{if(!document.hidden&&active==='life'&&navigationScope&&!navigationScope.loading){const rect=neuralViewport.getBoundingClientRect();if((rect.bottom>0&&rect.top<window.innerHeight)||$('neural-recall-activity')?.open)void refreshNeuralActivation(undefined,navigationScope).catch(()=>{})}},30000):null;
  const mainSessionListTimer=typeof setInterval==='function'?setInterval(()=>{if(!document.hidden&&!navigationScope?.loading&&(active==='home'||wizardMounted==='session'))void refreshMainSessionDirectory(undefined,wizardMounted==='session'?null:navigationScope).catch(()=>{})},4000):null;
  if(typeof EventSource==='function'){
    try{
      lifeStream=new EventSource(API+'/life-management/stream',{withCredentials:true});
      lifeStream.addEventListener('life-change',event=>{
        try{scheduleLifeChange(JSON.parse(event.data).kind)}catch{}
      });
      lifeStream.addEventListener('ready',()=>{
        // Reconnect may have missed events, so reconcile once, not every 4s.
        scheduleLifeChange('life');scheduleLifeChange('plans');scheduleLifeChange('timeline');scheduleLifeChange('memory-recall');
      });
      lifeStream.addEventListener('error',()=>{
        const status=$('life-behavior-status');
        if(status&&active==='life-agent'&&lifeStream?.readyState!==1)
          status.dataset.connection='reconnecting';
        const indicator=$('life-timeline-update-state');if(indicator)indicator.dataset.state='reconnecting';
      });
      lifeStream.addEventListener('open',()=>{const status=$('life-behavior-status');if(status)delete status.dataset.connection;const indicator=$('life-timeline-update-state');if(indicator)indicator.dataset.state='live'});
    }catch{lifeStream=null}
  }
  if(typeof document.addEventListener==='function')document.addEventListener('visibilitychange',()=>{
    $('plugin-status').dataset.pageHidden=String(document.hidden);
    if(document.hidden){clearNeuralActivation();neuralActivationRequest++;neuralActivationBusy=false;}
    else{scheduleLifeChange('life');scheduleLifeChange('plans');scheduleLifeChange('timeline');scheduleLifeChange('memory-recall');if(active==='home')void refreshMainSessionDirectory(undefined,navigationScope).catch(()=>{});if(active==='reports')void refreshPluginStatus({background:true});if(active==='backup')void pollStorageCancellation()}
  });
  if(typeof window.addEventListener==='function')window.addEventListener('pagehide',()=>{
    clearInterval(pausePoll);
    if(setupTourIndex>=0)closeSetupTour();
    navigationScope?.cancel();lifeStream?.close();clearNeuralActivation();if(neuralActivationTimer!==null)clearInterval(neuralActivationTimer);if(mainSessionListTimer!==null&&typeof clearInterval==='function')clearInterval(mainSessionListTimer);if(lifeReconcileTimer!==null&&typeof clearInterval==='function')clearInterval(lifeReconcileTimer);if(lifeStreamDebounce!==null)clearTimeout(lifeStreamDebounce);
  },{once:true});
  // 直接刷新或复制管理页链接时仍回到当前子页面；非法 tab 安全回退到默认页。
  let initialTab=null;
  let legacySettingsTarget=null;
  try{
    const url=new URL(location.href),saved=url.searchParams.get('tab');
    if(saved==='settings'){
      // 旧书签向后兼容：原插件设置三个区块仍有稳定锚点。
      legacySettingsTarget=url.hash==='#settings-sync'?'home-sync-settings':url.hash==='#settings-todo'?'settings-todo':'life-memory-settings';
      initialTab=legacySettingsTarget==='home-sync-settings'?'home':legacySettingsTarget==='settings-todo'?'plans':'life';
    }else if(saved==='todos')initialTab='plans';
    else if(tabNames.includes(saved)){initialTab=saved;if(saved==='models'){const target=$(url.hash.slice(1));if(target?.closest('#panel-models'))legacySettingsTarget=target.id;}}
  }catch{}
  (async()=>{
    try{
      const state=await readCapabilityState();renderFirstStart(state);
      if(!mobileViewOnly){if(platformEnabled(state))void loadLlamaVision();pollEmbeddingStatus();}else $('local-model-tasks').hidden=true;
      if(!state.welcomeSeen)await request('/onboarding/welcome',{}).catch(()=>{});
      // An existing installation can continue on its chosen page while
      // the informational update notice remains visible. Only first install
      // is routed into the wizard automatically.
      const needsSetup=(state.welcomeCompleted??state.completed)!==true;
      const mustReview=state.guideRequired===true&&!mobileViewOnly;
      const explicitTab=new URL(location.href).searchParams.has('tab');
      const startupNavigation=switchTab(mustReview?'firststart':(needsSetup||wizardOptional)&&platformEnabled(state)&&!explicitTab?'firststart':initialTab&&tabAvailable(initialTab,state)?initialTab:needsSetup||!platformUIReady(state)?'firststart':tabAvailable('life-agent',state)?'life-agent':'home');
      if(legacySettingsTarget)void Promise.resolve(startupNavigation).then(()=>{const target=$(legacySettingsTarget);if(target&&target.closest('section[id^="panel-"]')?.id==='panel-'+active&&workspaceAnchorAvailable(target))revealTarget(target)},()=>{});
      if(platformEnabled(state)&&location.hash==='#fs-deps-card'&&(needsSetup||initialTab==='firststart')){
        void Promise.resolve(startupNavigation).then(()=>{
          if(active==='firststart')void revealMainDependencyCard();
        },()=>{});
      }
    }catch(e){if(!onboarding){renderFirstStart(null);switchTab('firststart')}message('页面读取未完成，请刷新重试：'+String(e?.message||e),true)}
  })();
})();
