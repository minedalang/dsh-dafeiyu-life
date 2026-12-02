'use strict';
(() => {
 const $=id=>document.getElementById(id),api='/api/bili-duty/migration',labels={python:'Python 包管理缓存',model:'模型与视觉缓存',memory:'Life 记忆'};
 let current=null,busy=false,polling=false;
 const set=(id,value)=>{$(id).textContent=String(value)};
 const refresh=async()=>{
  if(polling)return;polling=true;
  try{
   const response=await fetch(api+'/status',{cache:'no-store'}),row=await response.json();
   if(!response.ok||!row.ok)throw Error('无法核对迁移状态');current=row;
   const active=row.status==='waiting'||row.status==='running',restore=row.kind==='restore',kind=restore?(row.scope==='memory'?'人生记忆回退':'灾难恢复'):(labels[row.domain]||'数据'),action=restore?'恢复':'迁移';
   $('spinner').hidden=!active;$('cancel').disabled=!active||row.cancelRequested||busy||(restore&&!row.canCancel);$('cancel').textContent=restore?(row.cancelRequested?'等待安全停止…':row.status==='waiting'?'后悔 · 取消预约':'后悔 · 停止恢复'):'取消迁移';
   $('offline-open').hidden=!restore||!row.offlineStatusPath;
   const stages=$('restore-stages');stages.hidden=!restore;stages.replaceChildren();
   if(restore){
    const states={done:'完成',active:'执行中',pending:'等待',failed:'未通过',cancelled:'已取消',skipped:'未执行',unknown:'未核验'};
    for(const stage of row.stages||[]){const li=document.createElement('li'),name=document.createElement('span'),state=document.createElement('span');li.dataset.state=stage.state;name.textContent=stage.label;state.textContent=states[stage.state]||'未核验';li.append(name,state);stages.append(li)}
    set('heading',kind+' · '+(active?(row.status==='waiting'?'等待原进程退出':'正在恢复肥鱼资料'):row.status==='completed'?'恢复已完成':row.status==='cancelled'?'预约已取消':'恢复未完成'));set('detail',active?(row.recoveryUncertain?'恢复事务状态无法核验，保留原件与冻结记录；请勿强行启动。':row.reason||'当前阶段：'+((row.stages||[]).find(x=>x.state==='active')?.label||'正在核验状态'))+'。肥鱼总开关锁定关闭，业务模块不启动。':row.recoveryUncertain?'恢复事务未能核验；保留原件及冻结记录，请勿强行启动。':(row.reason||'离线任务已结算')+'。请重新启动 DSH；运行条件满足后可手动打开总开关。');set('hint',active?('恢复完成前请勿启动 DSH！如果误启动，请立即完整退出（含托盘）。最终切换前可请求安全停止。'+(row.offlineStatusPath?'使用资源管理器打开离线进度页：'+row.offlineStatusPath:'结算后再启动 DSH。')):row.recoveryUncertain?'请停机核查恢复事务。':'请重新启动 DSH，回到正常设置页面。');const ts=Date.parse(row.createdAt||'');set('elapsed',active&&Number.isFinite(ts)?'已等待约 '+Math.max(0,Math.floor((Date.now()-ts)/1000))+' 秒 · 每 2 秒自动核对真实状态':'每 2 秒自动核对真实状态');return;}
   set('heading',active?kind+' · 正在安全迁移':row.status==='completed'?kind+' · 迁移已完成':row.status==='cancelled'?kind+' · 已安全取消':kind+' · 迁移已停止');
   set('detail',active?(row.cancelRequested?'已发送取消请求，正在等待离线迁移器完成安全收尾。':row.status==='waiting'?'正在等待旧 DSH 与相关进程结束，尚未复制数据。':'数据正在离线复制或校验；插件业务功能暂时不会启动。'):
    row.status==='completed'?'迁移已结算，路径已切换并验证。请重新启动 DSH 以启用完整插件。':
    row.status==='cancelled'?'没有切换未完成的迁移数据；原生效路径继续保留。请重新启动 DSH。':
    (row.reason||'任务已停止，原数据保留。')+' 请重新启动 DSH。');
   const ts=Date.parse(row.startedAt||row.createdAt||'');
   set('elapsed',active&&Number.isFinite(ts)?'已等待约 '+Math.max(0,Math.floor((Date.now()-ts)/1000))+' 秒 · 每 2 秒自动刷新':'维护模式不会在后台启动 Life、Python 或模型任务');
   set('hint',active?'取消只发出请求，不强制结束正在写入的操作；进入最终切换后可能无法取消。':'迁移任务已结算；重新启动 DSH 后会恢复正常管理中心。');
  }catch{current=null;set('detail','无法读取最新任务进度；以下为上次状态，业务模块继续暂停。');$('cancel').disabled=true;}finally{polling=false;}
 };
 $('refresh').addEventListener('click',refresh);
 $('offline-open').addEventListener('click',async()=>{try{const r=await fetch(api+'/open-status',{method:'POST',headers:{'content-type':'application/json','x-dafeiyu-management-intent':'1'},body:'{}'});if(!r.ok)throw Error();set('detail','已请求打开独立恢复助手，请完全退出 DSH。')}catch{set('detail','无法打开，请使用下方离线文件路径。')}});
 $('cancel').addEventListener('click',async()=>{
  if(!current||!['waiting','running'].includes(current.status)||busy||(current.kind==='restore'&&!current.canCancel))return;
  if(!confirm(current.kind==='restore'?'停止恢复？离线助手将在最终切换前安全结算，原资料保留。':'请求安全取消此次迁移？原数据保留，复制中的半成品不会作为生效数据。'))return;
  busy=true;$('cancel').disabled=true;
  try{
   const res=await fetch(api+'/cancel',{method:'POST',headers:{'content-type':'application/json','x-dafeiyu-management-intent':'1'},body:JSON.stringify({jobId:current.id,confirm:true})});
   const data=await res.json();if(!res.ok)throw Error(data.error||'取消请求失败');
   set('detail','已提交安全取消请求，等待离线助手在安全点确认；不会强制杀进程。');
  }catch(e){set('detail',String(e?.message||'取消失败；保持等待'))}
  finally{busy=false;await refresh()}
 });
 refresh();setInterval(refresh,2000);
})();
