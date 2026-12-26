import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createLifeMemoryGateway} from '../lib/life-memory-gateway.mjs'

const html=readFileSync(new URL('../lib/management-console.html',import.meta.url),'utf8')
const script=readFileSync(new URL('../lib/management-console.js',import.meta.url),'utf8')

test('记忆页只暴露一个常用搜索框；反思、模型诊断和旧插件导入默认收起',()=>{
 const life=html.split('<section id="panel-life"')[1].split('<section id="panel-life-agent"')[0]
 assert.equal((life.match(/id="main-session-history-query"/g)||[]).length,1)
 assert.equal((life.match(/id="main-memory-query"/g)||[]).length,1)
 assert.match(life,/id="main-memory-query"[^>]*hidden/)
 assert.doesNotMatch(life,/id="neural-search-input"|class="toolbar memory-primary-actions"/)
 assert.ok(life.indexOf('id="memory-now-title"')<life.indexOf('id="life-memory-health-panel"'))
 assert.ok(life.indexOf('id="main-memory-list"')<life.indexOf('id="life-memory-health-panel"'))
 assert.ok(life.indexOf('id="life-memory-settings"')<life.indexOf('id="memory-now-title"'))
 assert.match(life,/<details id="life-memory-settings"[^>]*>/)
 assert.ok(life.indexOf('id="neural-recall-board"')<life.indexOf('id="memory-experience-section"'))
 assert.ok(life.indexOf('id="memory-experience-section"')<life.indexOf('id="life-lessons"'))
 assert.match(life,/id="main-memory-kind" hidden/)
 assert.match(life,/class="memory-reflection-details"/)
 assert.match(life,/class="memory-advanced-details"/)
 assert.match(life,/<details class="memory-legacy-details">/)
 assert.match(life,/id="memory-flow-recorded"/)
 assert.match(life,/id="memory-flow-remembered"/)
 assert.match(life,/id="memory-flow-learned"/)
 assert.match(html,/prefers-reduced-motion:reduce/)
 assert.match(script,/const searchFishMemory=async/)
 assert.match(script,/await Promise\.all\(\[renderMainSessionHistory\(\),renderLongMemory\(\)\]\)/)
 assert.doesNotMatch(life,/测试记忆召回/)
})

test('准确视频 BV 和中文标题可检索，但模糊或遗忘状态不能恢复已删除 BV',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-memory-ui-'))
 const start=Date.parse('2026-10-30T12:00:00Z')
 let now=start
 try{
  const gateway=createLifeMemoryGateway({dataDir:dir,now:()=>now,getConfig:()=>({mainSessionMemoryHalfLifeDays:15,mainSessionMemoryThreshold:.8})})
  gateway.recordEvents([{kind:'watch',bvid:'BV1gwHg6MERk',time:'2026-10-30T09:00:00Z',day:'2026-10-30',title:'怎么让你的大肥鱼有可爱的声音2'}])
  const byTitle=gateway.recall({query:'怎么让你的大肥鱼有可爱的声音2'})
  assert.equal(byTitle.length,1)
  assert.equal(byTitle[0].bvid,'BV1gwHg6MERk')
  assert.equal(gateway.recall({query:'BV1gwHg6MERk'})[0].kind,'watch')
  now+=13*86400000
  assert.deepEqual(gateway.recall({query:'BV1gwHg6MERk'}),[])
  assert.equal(gateway.status().counts.fuzzy,1)
  now+=100*86400000
  assert.deepEqual(gateway.recall({query:'BV1gwHg6MERk'}),[])
  assert.equal(gateway.status().counts.forgotten,1)
  assert.equal(gateway.status().archiveEvents,1)
 }finally{rmSync(dir,{recursive:true,force:true})}
})


test('视频标题少一个汉字仍能搜索清晰经历，但不会误命中不相关话题',()=>{
 const dir=mkdtempSync(join(tmpdir(),'fish-memory-near-'))
 const start=Date.parse('2026-10-30T12:00:00Z')
 let now=start
 try{
  const gateway=createLifeMemoryGateway({dataDir:dir,now:()=>now,getConfig:()=>({mainSessionMemoryHalfLifeDays:15,mainSessionMemoryThreshold:.8})})
  gateway.recordEvents([{kind:'watch',bvid:'BV1gwHg6MERk',time:'2026-10-30T09:00:00Z',title:'怎么让你的大肥鱼有可爱的声音2'}])
  for(const query of ['大肥鱼有可爱的声音','大肥鱼可爱的声音','大肥鱼有可爱声音']){
   assert.equal(gateway.recall({query})[0]?.bvid,'BV1gwHg6MERk',query)
  }
  assert.equal(gateway.recall({query:'大肥鱼喜欢吃蛋糕'}).length,0)
  now+=13*86400000
  assert.deepEqual(gateway.recall({query:'大肥鱼可爱的声音'}),[],'已失去精确标题的模糊记忆不能通过纠错补细节')
  now+=100*86400000
  assert.deepEqual(gateway.recall({query:'大肥鱼可爱的声音'}),[],'遗忘后不得从永久档案检索')
 }finally{rmSync(dir,{recursive:true,force:true})}
})

test('自主想法整合兴趣；鱼鱼此刻展示心情和待办',()=>{
 const life=html.split('<section id="panel-life"')[1].split('<section id="panel-life-agent"')[0]
 for(const id of ['life-interest-section']){
  assert.ok(!life.includes(`id="${id}"`))
  assert.equal((html.split('<section id="panel-plans"')[1].match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id)
 }
 const todos=html.split('<section id="panel-life-agent"')[1].split('<section id="panel-diagnostics"')[0];
 for(const id of ['life-todo-section','owner-todo-overview','owner-todo-filter-active','owner-todo-filter-all','owner-todo-filter-finished'])assert.equal((todos.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id)
 assert.match(html,/id="panel-relationships"/);assert.match(html,/id="life-relationship-section"/);assert.match(html,/data-tab="relationships"/);
 assert.match(todos,/class="life-subdetails todo-settings contextual-settings"/)
 assert.match(todos,/class="life-subdetails todo-create"/)
 assert.match(life,/class="life-subdetails life-sync-more"/)
 assert.match(todos,/id="life-emotion-section"/)
 assert.doesNotMatch(life,/id="life-emotion-section"/)
 assert.match(todos,/id="owner-todo-filter-active"[^>]*aria-pressed="true"/)
 assert.match(script,/activeTodoStatuses=new Set/)
 assert.match(script,/lastOwnerTodos=data/)
 assert.match(script,/renderTodoList\(data\)/)
 assert.match(script,/showTodoFilter\(filter\)/)
 assert.doesNotMatch(script,/btn\('现在执行'/);assert.match(script,/owner-todo-remind/)
})

test('compact experience rows preserve date precision, full text and video link; identity records are not duplicated',async()=>{
 const {runInNewContext}=await import('node:vm')
 function node(tag,text='',className=''){return {tag,textContent:text,className,children:[],dataset:{},appendChild(e){this.children.push(e)},append(...e){this.children.push(...e)},replaceChildren(){this.children=[]}}}
 const els={'main-memory-kind':{value:''},'main-session-history-query':{value:''},'main-session-history':node('div'),'main-session-history-status':node('p')}
 const start=script.indexOf('  let gardenEpisodes='),end=script.indexOf('  // dev49:',start)
 const render=runInNewContext(script.slice(start,end)+`\n(rows,memories)=>{gardenEpisodes=rows;gardenMemories=memories;paintMemoryGarden()}`,{$:id=>els[id],node,add:(e,...items)=>items.forEach(x=>e.appendChild(x)),info:x=>node('p',x),formatLocalTime:x=>String(x),platformSettingsUnavailable:()=>false})
 const summary='保留完整经历正文，而非仅保留摘要行的截断部分';render([{kind:'watch',stage:'clear',summary,at:Date.parse('2026-11-01'),dateOnly:true,day:'2026-11-01',bvid:'BV1Q541167Qp'}],[{id:'m1',source:'life-reflection',text:'长期认识独立显示',gardenEvidence:'identity-memory'},{id:'m2',source:'relationship-observation',gardenKind:'relationship',text:'真实互动线索',gardenEvidence:'verified-interaction-metadata'}])
 const cards=els['main-session-history'].children;assert.equal(cards.length,2);const row=cards.find(x=>x.children[0].children[1].textContent===summary);assert.equal(row.tag,'details');assert.equal(row.children[0].children[0].dataset.stage,'clear');assert.equal(row.children[1].children[0].textContent,'2026-11-01 · 具体时刻未记录');assert.equal(row.children[1].children[1].textContent,summary);assert.equal(row.children[1].children[2].href,'https://www.bilibili.com/video/BV1Q541167Qp');assert.doesNotMatch(JSON.stringify(cards),/长期认识独立显示/)
 els['main-memory-kind'].value='relationship';render([{kind:'watch',stage:'clear',summary}],[]);assert.doesNotMatch(JSON.stringify(els['main-session-history'].children),/保留完整经历正文/)
})
