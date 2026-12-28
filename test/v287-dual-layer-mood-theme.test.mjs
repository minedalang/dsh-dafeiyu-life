import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'

const src=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')
const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const start=src.indexOf('  const createMoodThemePalette='),end=src.indexOf('  const moodThemeProperties=',start)
assert.ok(start>=0&&end>start)
const palette=new Function(src.slice(start,end)+'return createMoodThemePalette')()
const ambientKeys=['--fish-ambient-day-a','--fish-ambient-day-b','--fish-ambient-night-a','--fish-ambient-night-b']
const accentKeys=['--fish-action-filled','--fish-action-filled-end','--fish-action-night','--fish-accent-day','--fish-accent-night']
const names=['joyful','curious','warm','calm','tired','sad','irritated']
const ambient=p=>ambientKeys.map(key=>p[key])
const accents=p=>accentKeys.map(key=>p[key])
const rgb=hex=>hex.slice(1).match(/.{2}/g).map(c=>parseInt(c,16))
const luminance=hex=>{
 const linear=rgb(hex).map(c=>{const s=c/255;return s<=.04045?s/12.92:((s+.055)/1.055)**2.4})
 return linear[0]*.2126+linear[1]*.7152+linear[2]*.0722
}
const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
const distance=(a,b)=>Math.hypot(...rgb(a).map((v,i)=>v-rgb(b)[i]))
const gradient=(a,b)=>[0,.25,.5,.75,1].map(t=>'#'+rgb(a).map((v,i)=>Math.round(v+(rgb(b)[i]-v)*t).toString(16).padStart(2,'0')).join(''))
const chromaApprox=hex=>{const [r,g,b]=rgb(hex);return Math.max(r,g,b)-Math.min(r,g,b)}
const assertContrast=(fg,bgs,min,where)=>{for(const bg of bgs)assert.ok(contrast(fg,bg)>=min,`${where}: ${fg}/${bg} = ${contrast(fg,bg)} < ${min}`)}

test('opposed feelings and mood retain both visual axes without saturated background',()=>{
 const joyful=palette(-100,{mood:'joyful',intensity:100}),sad=palette(100,{mood:'sad',intensity:100})
 const [jr,,jb]=rgb(joyful['--fish-action-filled']),[sr,,sb]=rgb(sad['--fish-action-filled'])
 assert.ok(jr>jb+45,'joyful stays warm on a cool base')
 assert.ok(sb>sr+45,'sad stays blue on a warm base')
 for(const p of [joyful,sad]){
  assert.ok(chromaApprox(p['--fish-ambient-day-a'])<40,'light ambient stays low-chroma')
  assert.ok(chromaApprox(p['--fish-ambient-night-a'])<40,'dark ambient stays low-chroma')
 }
 const [lr,,lb]=rgb(joyful['--fish-ambient-day-a']),[wr,,wb]=rgb(sad['--fish-ambient-day-a'])
 assert.ok(lb>lr&&wr>wb,'negative cool and positive warm remain independent')
 assert.deepEqual(ambient(joyful),ambient(palette(-100,null)))
 assert.deepEqual(ambient(sad),ambient(palette(100,null)))
 assert.notDeepEqual(accents(joyful),accents(palette(-100,null)))
 assert.notDeepEqual(accents(sad),accents(palette(100,null)))
})

test('all feelings, moods and sampled intensities have sRGB gamut and readable day/night surfaces',()=>{
 const strengths=[0,1,...Array.from({length:19},(_,i)=>(i+1)*5),99,100]
 let checked=0
 for(let mood=-100;mood<=100;mood+=5){
  const base=palette(mood,null)
  const day=[...gradient(base[ambientKeys[0]],base[ambientKeys[1]]),'#ffffff','#f7fafb','#f1f5f8']
  const night=[...gradient(base[ambientKeys[2]],base[ambientKeys[3]]),'#192733','#14222d','#101a23']
  assertContrast('#203343',day,4.5,'day body text')
  assertContrast('#536777',day,4.5,'day muted text')
  assertContrast('#e4edf2',night,4.5,'night body text')
  assertContrast('#a9bdc9',night,4.5,'night muted text')
  for(const name of names)for(const intensity of strengths){
   const p=palette(mood,{mood:name,intensity})
   assert.deepEqual(ambient(p),ambient(base),'feeling cannot recolor ambient')
   for(const value of Object.values(p))assert.match(value,/^#[0-9a-f]{6}$/)
   const where=`${mood}/${name}/${intensity}`
   assertContrast(p['--fish-action-filled'],day,4.5,where+' day action')
   assertContrast(p['--fish-action-night'],night,4.5,where+' night action')
   assertContrast('#ffffff',gradient(p['--fish-action-filled'],p['--fish-action-filled-end']),4.5,where+' filled hero and button')
   assertContrast('#192733',[p['--fish-action-night']],4.5,where+' night selected control')
   assertContrast(p['--fish-accent-day'],day,3,where+' day focus')
   assertContrast(p['--fish-accent-night'],night,3,where+' night focus')
   checked++
  }
 }
 assert.equal(checked,41*7*23)
})

test('a feeling fades to the actual mood-related neutral accent, without jump at expiry',()=>{
 for(const mood of [-100,-50,0,50,100]){
  const base=palette(mood,null)
  for(const name of names){
   const faint=palette(mood,{mood:name,intensity:1})
   assert.deepEqual(palette(mood,{mood:name,intensity:0}),base)
   for(const key of accentKeys)assert.ok(distance(faint[key],base[key])<9,`${name}/${mood}/${key}`)
  }
 }
 assert.notDeepEqual(palette(-100,null),palette(100,null))
 assert.notDeepEqual(palette(-100,null),palette(0,null))
 assert.notDeepEqual(palette(100,null),palette(0,null))
 // No stale compatibility label or malformed free-form color can enter CSS.
 assert.deepEqual(palette(NaN,{mood:'url(https://invalid.example/)',intensity:100}),palette(0,null))
 assert.deepEqual(palette(null,{mood:'joyful',intensity:NaN}),palette(0,null))
 assert.deepEqual(palette(9000,{mood:'sad',intensity:9000}),palette(100,{mood:'sad',intensity:100}))
 assert.deepEqual(palette(-9000,{mood:'sad',intensity:-5}),palette(-100,null))
})

test('production CSS uses the neutral generator fallback, separate light/dark aliases and non-semantic controls',()=>{
 const fallback=palette(0,null)
 for(const [key,value] of Object.entries(fallback))assert.ok(html.includes(key+':'+value),'fallback '+key)
 assert.match(html,/--fish-mood-a:var\(--fish-ambient-day-a\);--fish-mood-b:var\(--fish-ambient-day-b\)/)
 assert.match(html,/--fish-mood-a:var\(--fish-ambient-night-a\);--fish-mood-b:var\(--fish-ambient-night-b\)/)
 assert.match(html,/:root\[data-fish-mood\] #management-shell #shared-life-mood\{[^}]+--fish-mood-accent/)
 assert.doesNotMatch(html,/:root\[data-fish-mood\][^{}]*(?:body|\.tabs|\.top|button|\.card)\b/)
 assert.match(html,/--fish-control-bg:var\(--fish-action-night\);--fish-control-fg:var\(--panel\)/)
 assert.match(html,/button\.primary,button\.studio-main[^{}]*\{\s*background:var\(--fill\);color:var\(--on-fill\)/)
 assert.doesNotMatch(html,/:root\[data-fish-mood\][^{}]*\{[^{}]*--(?:action|tint|page|ink):/)
 assert.doesNotMatch(html,/:root\[data-fish-mood[^\]]*\][^{}]*\{[^{}]*--(?:bad|ui-amber-bg|ui-amber-ink):/)
 assert.doesNotMatch(html,/:root\[data-fish-mood="(?:joyful|curious|warm|calm|tired|sad|irritated)"\]/)
})

test('主题与导航独立保存，系统模式复原，存储失败不影响当前页面',()=>{
 const a=src.indexOf('  function installAppearance('),b=src.indexOf('  const appearanceToggle=',a)
 const install=new Function(src.slice(a,b)+'return installAppearance')()
 const root={dataset:{}},media={mediaText:'(prefers-color-scheme: dark)'},status={}
 const sheets=[{cssRules:[{media}]}]
 let handle,saved='{"theme":"invalid","placement":"top","secret":"ignore"}'
 const storage={getItem:()=>saved,setItem:(_,value)=>{saved=value}}
 const bar={addEventListener:(_,f)=>{handle=f},querySelectorAll:()=>[],querySelector:()=>status}
 const choose=(look,value)=>handle({target:{closest:()=>({dataset:{look},value})}})
 install(root,bar,sheets,()=>storage,false)
 assert.deepEqual(root.dataset,{theme:'system',placement:'top',navigation:'groups'})
 // Removed night/amber choices must not revive old palettes.
 choose('theme','night')
 assert.equal(root.dataset.theme,'system')
 assert.equal(media.mediaText,'(prefers-color-scheme: dark)')
 choose('theme','journal')
 assert.equal(media.mediaText,'not all')
 choose('placement','left')
 assert.deepEqual(JSON.parse(saved),{theme:'journal',placement:'left',navigation:'groups'})
 choose('theme','system')
 assert.equal(media.mediaText,'(prefers-color-scheme: dark)')
 choose('theme','__proto__')
 assert.equal(root.dataset.theme,'system')
 install(root,bar,sheets,()=>{throw Error('unavailable')},false)
 choose('theme','club')
 assert.match(status.textContent,/未保存/)
 assert.equal(root.dataset.theme,'club')
 assert.equal(media.mediaText,'not all')
})
