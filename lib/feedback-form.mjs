// Only public release metadata and coarse host labels may reach the form URL.
// The browser opens the form on an explicit click. No API credential or POST.
import {isDshaLocalEngineRuntime,isGoLocalEngineRuntime} from './management-host-auth.mjs'

export const feedbackForm='https://vcnbh20kvei6.feishu.cn/share/base/form/shrcn1EWomrvBYyBNHubwKJDIBb'
export function feedbackLink(version, runtime={platform:process.platform,arch:process.arch,env:process.env,entry:process.argv[1],executable:process.execPath}) {
  const dsha=isDshaLocalEngineRuntime(runtime),go=isGoLocalEngineRuntime(runtime),mobile=dsha||go
  // A desktop OS alone cannot distinguish the two desktop hosts.
  const names=[runtime.entry,runtime.executable,runtime.env?.DSH_HOST_MODULES]
    .flatMap(path=>typeof path==='string'?path.toLowerCase().replaceAll('\\','/').split('/'):[])
  const next=names.some(n=>['dsh-next','dsh-next.exe','dsh next','dsh next.exe','dsh-next.app'].includes(n))
  const classic=names.some(n=>['dsh','dsh.exe','dsh-desktop','dsh.app'].includes(n))
  const os=mobile?'Android':({win32:'Windows',darwin:'macOS',linux:'Linux',android:'Android',ohos:'HarmonyOS',harmonyos:'HarmonyOS'})[runtime.platform]
  const host=mobile?(go&&dsha?'':go?'DSH-GO':'DSHA'):os==='HarmonyOS'?'DSHM':next?'DSH-NEXT':classic?'DSH':''
  const url=new URL(feedbackForm)
  const fields={'反馈来源':'插件内表单','平台':host,'操作系统':os,'插件版本':version}
  const preview=[]
  for(const [name,value] of Object.entries(fields)){
    if(typeof value!=='string'||!value)continue
    url.searchParams.set('prefill_'+name,value)
    preview.push(name+' · '+value)
  }
  return {href:url.href,preview:preview.join(' / '),host,platforms:['DSH','DSH-NEXT','DSH-GO','DSHA','DSHM']}
}
