import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,writeFileSync,mkdtempSync,mkdirSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {spawnSync} from 'node:child_process'

const lifeFiles=['lib/management-appearance.mjs','lib/management-console.html','lib/management-console.js','lib/autonomous-planner.mjs','lib/life-study.mjs','lib/life-skill-learning.mjs','lib/study-in-life.mjs','lib/study-art-space.mjs','lib/study-workspace.mjs','lib/study-project.mjs','lib/study-native-host.mjs','lib/study-native-diagnostic.mjs','lib/study-native-scratch.mjs','lib/study-shell-data.mjs','lib/study-dsh-command.mjs','lib/study-shell.mjs','lib/study-shell-worker.mjs','vendor/study-runtime/shell.mjs','vendor/study-runtime/js.mjs','vendor/study-runtime/lua.mjs','vendor/study-runtime/LICENSES.txt','lib/study-native-window.mjs','lib/study-native-practice.mjs','lib/study-native-workspace.mjs','lib/study-native-transfer.mjs','lib/study-python.mjs','lib/study-python.py','lib/study-capabilities.mjs','lib/study-composition.mjs','lib/study-image-crop.mjs','lib/study-image-crop.py','lib/study-plot.mjs','lib/study-understanding.mjs','tools/study-space.mjs','lib/life-prompt-budget.mjs','lib/life-interests.mjs','lib/life-continuation.mjs','lib/skill-directory.mjs','lib/life-decision-trace.mjs','lib/study-encounters.mjs','lib/dshm-runtime.mjs','lib/dshm-embedding.mjs','lib/dshm_embedding.py','lib/embedding-runtime-manager.mjs','lib/python-runtime-health.mjs','lib/management-host-auth.mjs','lib/first-start.mjs','lib/main-session-bridge.mjs','lib/life-video-gallery.mjs','lib/life-study-vision.mjs','lib/life-study-studio.mjs','lib/meme-memory-admin.py']
const psPath=fileURLToPath(new URL('../UPDATE_LOCAL_DSH.ps1',import.meta.url))
const ps=readFileSync(psPath,'utf8'),cmd=readFileSync(new URL('../UPDATE_LOCAL_DSH.cmd',import.meta.url),'utf8')
test('local pack launcher preserves exact profile, supported CLI forms and default no-profile semantics',()=>{
 assert.match(ps,/Get-Command -Name dsh -ErrorAction SilentlyContinue/)
 assert.match(ps,/'dsh\.exe','dsh\.cmd','dsh\.bat','dsh\.ps1' -CommandType Application,ExternalScript/)
 assert.match(ps,/& \$dsh plugin --profile \$Profile add \('\.\\' \+ \$fileName\)/)
 assert.match(ps,/\$global:LASTEXITCODE = \$null/)
 assert.match(ps,/Assert-InstalledPackage/)
 for(const file of lifeFiles)assert.ok(ps.includes("'"+file+"'"))
 assert.equal(ps.split('+ $lifeFiles)').length-1,3)
 assert.match(ps,/Get-FileHash -LiteralPath \$actualFile/)
 assert.match(ps,/if \(\$PackOnly\)/)
 assert.match(ps,/Write-ManualInstall/)
 assert.match(cmd,/-NoProfile -ExecutionPolicy Bypass/)
 assert.match(cmd,/-UseShellProfile.*goto use_profile/i)
 assert.match(cmd,/:use_profile[\s\S]*?-ExecutionPolicy Bypass -File/)
 assert.doesNotMatch(ps,/pnpm-workspace\.yaml|minimumReleaseAgeExclude|plugin\s+remove|Stop-Process/)
})
const quote=s=>"'"+s.replaceAll("'","''")+"'"
test('Windows PowerShell local TGZ fixture: current-session function, explicit script, pack-only and false-success detection',{skip:process.platform!=='win32'?'requires Windows PowerShell; real host is a separate acceptance':false,timeout:120000},t=>{
 const root=mkdtempSync(join(tmpdir(),'fish-local-install-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const source=join(root,'source'),home=join(root,'dsh'),local=join(root,'local')
 mkdirSync(join(source,'lib'),{recursive:true});mkdirSync(join(source,'tools'));mkdirSync(local)
 const name='dsh-dafeiyu-life',version='2.8.8-dev.1'
 writeFileSync(join(source,'package.json'),JSON.stringify({name,version,files:['index.js','client.js','cordis.patch.yml','lib','tools']}))
 for(const file of ['index.js','client.js','cordis.patch.yml','lib/plugin-upgrade.mjs','lib/dsh-upgrade-process.mjs',...lifeFiles])writeFileSync(join(source,file),'fixture '+file)
 const fake=join(root,'fixture-dsh.ps1'),marker=join(root,'argv.txt')
 writeFileSync(fake,`$ErrorActionPreference='Stop'
if ($args.Count -ne 5 -or ($args[0..3] -join '|') -ne 'plugin|--profile|desktop|add' -or -not (Test-Path -LiteralPath $args[4])) { throw 'wrong CLI args or package' }
Set-Content -LiteralPath $env:FISH_TEST_MARKER -Value ($args -join '|')
if ($env:FISH_TEST_WRONG -eq '1') { exit 0 }
$installed=Join-Path $env:DSH_HOME 'profiles\\desktop\\node_modules\\dsh-dafeiyu-life'
New-Item -ItemType Directory -Force $installed | Out-Null
Copy-Item -Path (Join-Path $env:FISH_TEST_SOURCE '*') -Destination $installed -Recurse -Force
exit 0
`)
 const run=(pre,extra='',wrong='0')=>{
  const command=pre+'\n& '+quote(psPath)+' -SourceRoot '+quote(source)+' -Profile desktop '+extra+'\nexit $LASTEXITCODE'
  const enc=Buffer.from(command,'utf16le').toString('base64')
  return spawnSync('powershell.exe',['-NoLogo','-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand',enc],{encoding:'utf8',timeout:110000,env:{...process.env,DSH_HOME:home,LOCALAPPDATA:local,FISH_TEST_MARKER:marker,FISH_TEST_SOURCE:source,FISH_TEST_WRONG:wrong}})
 }
 const check=(result,expected)=>{assert.ifError(result.error);assert.equal(result.status,expected,result.stdout+'\n'+result.stderr)}
 let result=run('','-PackOnly');check(result,0);assert.equal(readdirSync(join(local,'DSH-Local-Packages')).length,1)
 const installed=join(home,'profiles','desktop','node_modules',name)
 const fn='function dsh { & '+quote(fake)+' @args }'
 result=run(fn);check(result,0);assert.equal(JSON.parse(readFileSync(join(installed,'package.json'),'utf8')).version,version)
 assert.match(readFileSync(marker,'utf8'),/plugin\|--profile\|desktop\|add\|\.\\dsh-dafeiyu-life-2\.8\.8-dev\.1\.tgz/)
 result=run('', '-DshCliPath '+quote(fake));check(result,0)
 writeFileSync(join(installed,'client.js'),'corrupt')
 result=run('', '-DshCliPath '+quote(fake),'1');check(result,1)
 assert.equal(readdirSync(join(local,'DSH-Local-Packages')).length,4,'failed install retains TGZ')
})
