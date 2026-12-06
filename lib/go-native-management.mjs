/** Presentation only. The Go bridge does not supply the HTTP owner principal.
 * Never grant management writes here or expose account identifiers, credentials,
 * personal records or arbitrary config values. Keep the original host settings
 * and authenticated web management routes as the sole editing paths.
 */
const homeId='dafeiyu-manage'
const setupId='dafeiyu-setup'
// Same public project links as the existing desktop settings About section.
const repository='https://github.com/minedalang/dsh-dafeiyu-life'
const projectActions={repository:()=>({link:repository}),notices:()=>({link:repository+'/blob/main/THIRD_PARTY_NOTICES.md'}),issues:()=>({link:repository+'/issues'})}
const text=(value,tone)=>({type:'text',text:value,...(tone?{tone}:{})})
const list=items=>({type:'list',items})
const buttons=items=>({type:'actions',items})
const stack=(title,children)=>({type:'stack',title,children})
const flag=value=>value===true?'已开启':value===false?'已关闭':'未知'
const checked=value=>value===true?'已验证':value===false?'待验证':'未知'
const lifeMode=value=>value==='active'?'自主':value==='shadow'?'观察':value==='off'?'暂停':'未知'
function readSnapshot(read){
  try{return read()||{}}catch{return {}}
}
export function goManagementView(read){
  const {config,capabilities,version}=readSnapshot(read)
  return stack('大肥鱼管理',[
    text('生活、记忆与自主成长'),
    {type:'keyValue',items:[['版本',typeof version==='string'?version:'未知'],['总开关（运行配置）',flag(config?.masterEnabled)],['Life 模式（运行配置）',lifeMode(config?.lifeAgentMode)],['视觉偏好',flag(config?.visionEnabled)],['平台能力',capabilities?.ok===true?(capabilities.restartRequired?'待重启':flag(capabilities.active?.platform)):'未知']]},
    list([{title:'快速配置与就绪情况',subtitle:'查看实际登录、模型验证与引导状态',icon:'bolt',action:'setup'},{title:'编辑常用设置',subtitle:'请在网页版大肥鱼管理中心配置；支持原生表单的旧宿主亦可使用宿主设置。',icon:'settings'},{title:'完整管理中心',subtitle:'设置 → 大肥鱼 → 在网页版打开；再从网页左侧菜单点头像 → 设置 → 大肥鱼 → 打开管理中心。',icon:'globe'}]),
    buttons([{label:'快速配置',action:'setup',style:'primary',icon:'bolt'},{label:'刷新状态',action:'refresh',icon:'refresh'}]),
    {type:'callout',tone:'info',text:'如果原生设置仅显示「在网页版打开」，打开后请继续进入网页版设置 → 大肥鱼 → 打开管理中心。'},
    {type:'image',src:'asset:manage-guide.jpg',aspect:0.563,alt:'三步进入管理中心：在网页版打开；菜单、头像、设置；选择大肥鱼并打开管理中心。'},
    text('开源信息'),
    list([{title:'项目仓库',subtitle:'dsh-dafeiyu-life',icon:'code',action:'repository'},{title:'问题反馈',subtitle:'GitHub Issues',icon:'bug',action:'issues'},{title:'第三方声明',icon:'document',action:'notices'}]),
    text('这里展示运行配置，不代表任务已经执行。完整管理操作仍使用原鉴权入口。','muted')
  ])
}
export function goSetupView(read){
  const {setup,capabilities}=readSnapshot(read)
  const platform=capabilities?.ok===true&&!capabilities.restartRequired?capabilities.active?.platform:undefined
  return stack('快速配置',[
    {type:'keyValue',items:[['平台能力',flag(platform)],['B站登录',platform===false?'未启用平台':checked(setup?.biliVerified)],['文字模型',checked(setup?.headlessVerified)],['平台基础核验',platform===false?'不适用':checked(setup?.requiredReady)],['配置引导',setup?.guideRequired===true?'待完成':setup?.guideRequired===false?'已完成':'未知']]},
    text('以上是已有核验记录，不会主动发起网络请求、安装模型或改变权限。'),
    {type:'callout',tone:'info',text:'需要安装依赖、扫码登录或验证模型时，请使用原管理中心的快速设置。手机网页写入能力仍取决于现有管理权限。'},
    buttons([{label:'刷新状态',action:'refresh',icon:'refresh',style:'primary'},{label:'返回管理',action:'home',icon:'panel'}])
  ])
}
export function registerGoNativeManagement(ctx,read){
  if(typeof ctx.inject!=='function')return
  ctx.inject(['dshGo'],child=>{
    if(typeof child.dshGo?.panel!=='function')return
    child.dshGo.panel(homeId,{view:()=>goManagementView(read),actions:{setup:()=>({open:`panel:${setupId}`}),refresh:()=>({refresh:homeId}),...projectActions}})
    child.dshGo.panel(setupId,{view:()=>goSetupView(read),actions:{home:()=>({open:`panel:${homeId}`}),refresh:()=>({refresh:setupId})}})
  })
}
