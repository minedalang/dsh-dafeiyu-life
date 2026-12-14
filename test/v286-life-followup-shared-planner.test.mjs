import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {readFileSync} from 'node:fs'
import {__test as plannerTest} from '../lib/autonomous-planner.mjs'
import {createLifeWillingness} from '../lib/life-willingness.mjs'

const ID='a'.repeat(64)

test('待办完成回访以匿名候选进入普通 Life 菜单，不把 UID、正文或主题送入 Planner',()=>{
  const secret='PRIVATE_SUBJECT_DO_NOT_EXPOSE'
  const menu=plannerTest.plannerActionMenu({todoFollowups:[{
    id:ID,social:true,channel:'dm',uid:'210228238',messageText:secret,subject:secret
  }]})
  const item=menu.find(row=>row.action==='followup_todo')
  assert.ok(item)
  assert.deepEqual(item.targets,[{id:ID,recipient:'其他原请求者',channel:'私信'}])
  assert.doesNotMatch(JSON.stringify(menu),/210228238|PRIVATE_SUBJECT_DO_NOT_EXPOSE/)
})

test('Life can select only an offered follow-up candidate and provenance stays opaque',()=>{
  const menu=plannerTest.plannerActionMenu({todoFollowups:[{id:ID,social:false,channel:'dm'}]})
  const choice={action:'followup_todo',id:ID,reason:'这件事值得自然回访'}
  assert.equal(plannerTest.validateOfferedLifeAction(choice,menu),true)
  assert.equal(plannerTest.validateOfferedLifeAction({...choice,id:'b'.repeat(64)},menu),false)
  assert.equal(plannerTest.validateOfferedLifeAction({...choice,uid:'210228238'},menu),false)
  assert.deepEqual(plannerTest.lifeActionSource(choice,{todoFollowups:[{id:ID,social:false,channel:'dm'}]}),{
    origin:'todo-completion-followup',layer:'owner',sourceId:ID
  })
})

test('统一 Planner 选择只采用现有 follow-up admission proof，不再调用第二次意愿模型',()=>{
  const dir=mkdtempSync(join(tmpdir(),'life-followup-shared-proof-'))
  try{
    let modelCalls=0
    const life=createLifeWillingness({
      dataDir:dir,
      getAccountTag:()=> '1'.repeat(16),
      getContext:()=>({}),
      invokeModel:async()=>{modelCalls++;return '{}'},
      enabled:()=>true,
      isLocalReadScope:()=>false
    })
    const adopted=life.adoptTodoFollowupDecision({candidateId:ID})
    assert.equal(adopted.ok,true)
    assert.equal(adopted.proof.kind,'followup')
    assert.equal(modelCalls,0)
    const verified=life.verify(adopted.proof,'followup')
    assert.equal(verified.ok,true)
    assert.equal(modelCalls,0)
    assert.equal(life.receipt(adopted.proof,{status:'not-sent'}).ok,true)
    const local=createLifeWillingness({dataDir:join(dir,'local'),getAccountTag:()=> '1'.repeat(16),
      getContext:()=>({}),invokeModel:async()=>{modelCalls++;return '{}'},enabled:()=>true,isLocalReadScope:()=>true})
    assert.equal(local.adoptTodoFollowupDecision({candidateId:ID}).ok,false)
    assert.equal(modelCalls,0)
  }finally{rmSync(dir,{recursive:true,force:true})}
})

test('自动 Planner 路径不调用第二次 LifeWillingness.decide，表达后只采用既有 proof',()=>{
  const index=readFileSync(new URL('../index.js',import.meta.url),'utf8')
  const start=index.indexOf('chooseReply:async')
  const end=index.indexOf('send:async',start)
  assert.ok(start>=0&&end>start)
  const block=index.slice(start,end)
  assert.match(block,/if\(plannerSelected!==true\)\s*\{[\s\S]*?lifeChoice=await lifeWillingness\?\.decide/)
  assert.match(block,/if\(parsed\.decision==='reply'&&plannerSelected===true\)/)
  assert.match(block,/adoptTodoFollowupDecision\(\{candidateId\}\)/)
})
