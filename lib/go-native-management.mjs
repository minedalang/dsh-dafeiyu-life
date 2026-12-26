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
// The legacy setup panel id remains stable for existing native navigation.
// It is a guide, not a second configuration workflow.
const managementPath='在 DSH Go 主界面打开左侧菜单，点击「新对话」左边的双向切换图标进入 DSH 网页版。进入网页后，打开左侧菜单，点击底部头像 → 设置 → 大肥鱼 → 打开管理中心。'
export function goManagementView(read){
  const {config,setup,capabilities,version,mainDependencyUpdate}=readSnapshot(read)
  const platform=capabilities?.ok===true&&!capabilities.restartRequired?capabilities.active?.platform:undefined
  return stack('大肥鱼管理',[
    text('生活、记忆与自主成长'),
    {type:'callout',tone:'info',text:'配置请在网页版管理中心完成。'+managementPath},
    buttons([{label:'三步图文指南',action:'setup',style:'primary',icon:'document'},{label:'刷新状态',action:'refresh',icon:'refresh'}]),
    ...(mainDependencyUpdate?.recommended===true?[{type:'callout',tone:'info',text:mainDependencyUpdate.installing===true?'正在更新主依赖；可在网页版管理中心查看实际安装进度。':'升级后建议更新主依赖。请进入网页版管理中心 → 快速设置 → 运行依赖，点击更新主依赖。无需重登账号或重新配置模型。'}]:[]),
    ...(setup?.welcomeCompleted===true&&capabilities?.active?.autonomous===true?[{type:'callout',tone:'info',
      text:'升级后建议复查生活节奏。一轮探索可能占用多次普通生活预约，原参数已保留。请在网页版管理中心打开「'+(platform===true?'鱼鱼正在做 → 生活节奏与整体方案':'快速设置 → 选择整体生活方案')+'」。提高上限可能增加模型费用。'}]:[]),
    text('配置与核验状态（只读）'),
    {type:'keyValue',items:[['版本',typeof version==='string'?version:'未知'],['总开关（配置）',flag(config?.masterEnabled)],['Life 模式（配置）',lifeMode(config?.lifeAgentMode)],['平台能力',capabilities?.ok===true&&capabilities.restartRequired?'待重启':flag(platform)],['B站登录',platform===false?'未启用平台':checked(setup?.biliVerified)],['文字模型',checked(setup?.headlessVerified)]]},
    text('核验记录不代表当前任务正在运行。','muted'),
    text('开源信息'),
    list([{title:'项目仓库',subtitle:'dsh-dafeiyu-life',icon:'code',action:'repository'},{title:'问题反馈',subtitle:'GitHub Issues',icon:'bug',action:'issues'},{title:'第三方声明',icon:'document',action:'notices'}])
  ])
}
export function goSetupView(read){
  const {config,setup,capabilities}=readSnapshot(read)
  const platform=capabilities?.ok===true&&!capabilities.restartRequired?capabilities.active?.platform:undefined
  return stack('管理中心使用指南',[
    {type:'callout',tone:'info',text:managementPath},
    buttons([{label:'返回管理',action:'home',icon:'panel'},{label:'刷新状态',action:'refresh',icon:'refresh'}]),
    {type:'image',src:'asset:manage-guide.jpg',aspect:0.563,alt:'三步进入管理中心：点击新对话左边的双向切换图标进入 DSH 网页版；菜单、头像、设置；选择大肥鱼并打开管理中心。'},
    text('需要安装依赖、扫码登录或修改配置，请进入网页版管理中心；本页只提供指引和已有核验记录。'),
    {type:'keyValue',items:[['视觉偏好（配置）',flag(config?.visionEnabled)],['平台基础核验',platform===false?'不适用':checked(setup?.requiredReady)],['配置引导',setup?.guideRequired===true?'待完成':setup?.guideRequired===false?'已完成':'未知']]}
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
