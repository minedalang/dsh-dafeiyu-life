#!/usr/bin/env node
// Read-only, interactive lock handoff smoke test. No install, no kill, no data writes.
import {readFileSync,existsSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {createInterface} from 'node:readline/promises'
const [homeArg,profile]=process.argv.slice(2)
const fail=message=>{throw Error(message)}
let rl
try{
 if(!homeArg||!['desktop','web'].includes(profile))fail('用法：node check-fish-reload.mjs "实际 DSH_HOME" desktop（或 web）')
 const home=resolve(homeArg),file=join(home,'bili-duty.instance.lock')
 const manifest=()=>JSON.parse(readFileSync(join(home,'profiles',profile,'node_modules','dsh-dafeiyu-life','package.json'),'utf8'))
 const lease=()=>{
  const row=JSON.parse(readFileSync(file,'utf8'))
  if(!Number.isSafeInteger(row.pid)||row.pid<=0||!/^[a-f0-9]{32}$/.test(row.token||''))fail('无法读取有效的实例锁')
  process.kill(row.pid,0)
  return row
 }
 const pkg=manifest()
 if(pkg.name!=='dsh-dafeiyu-life'||pkg.version!=='2.8.5-dev.5')fail('请先安装本轮 Hotfix dev.5 候选包；当前磁盘版本：'+String(pkg.version))
 const before=lease()
 console.log('安装版本：'+pkg.version+'；宿主 PID：'+before.pid)
 rl=createInterface({input:process.stdin,output:process.stdout})
 await rl.question('确认大肥鱼当前正常运行；在 DSH 插件管理中禁用大肥鱼，不退出 DSH，完成后按 Enter：')
 if(existsSync(file))fail('禁用后共享锁仍存在。请确认实际卸载已经结束；不要手动删除锁。')
 console.log('禁用后锁已释放。')
 await rl.question('重新启用大肥鱼，确认管理页正常打开后按 Enter：')
 const after=lease()
 if(after.pid!==before.pid)fail('宿主 PID 变化，这是重启而不是同进程重载。')
 if(after.token===before.token)fail('锁所有者未变化。')
 if(manifest().version!==pkg.version)fail('磁盘版本发生变化，请使用跨版本 Market 验收。')
 console.log('PASS_LOCK_RELOAD：同 PID、禁用释放锁、启用取得新锁。')
 console.log('还需手工确认实际运行版本、管理页和原资料；本结果不是跨版本 Market 更新成功证明。')
}catch(e){console.error('FAIL_OR_UNVERIFIED：'+String(e?.message||e));process.exitCode=1}
finally{rl?.close()}
