import test from 'node:test'
import assert from 'node:assert/strict'
import {buildCognitionBridge,cognitionPromptContext} from '../lib/life-cognition-bridge.mjs'

const frameHash='a'.repeat(64)
const rows=[
 {id:1,status:'active',at:10,reference:{label:'奶蛙',edition:'蓝色版',aliases:['小蛙'],features:'圆眼、绿色、蓝色围巾',traits:{view:'正面'}},anchor:frameHash,frames:[{hash:frameHash,portrait:{features:'圆眼'}}]},
 {id:2,status:'active',at:11,reference:{label:'奶蛙',edition:'文字线索',aliases:[],features:'绿色角色',traits:{}},frames:[]},
 {id:3,status:'paused',at:12,reference:{label:'旧角色',edition:'旧版',features:'旧',traits:{}},anchor:frameHash,frames:[{hash:frameHash}]}
]

test('cognition bridge reuses study rows and distinguishes reference sufficiency',()=>{
 const bridge=buildCognitionBridge({scope:'a'.repeat(16),rows})
 assert.equal(bridge.count,2)
 assert.equal(bridge.find('小蛙')[0].label,'奶蛙')
 assert.equal(bridge.find('学画奶蛙')[0].label,'奶蛙')
 assert.equal(bridge.capability('奶蛙')[0].referenceSufficient,true)
 assert.equal(bridge.capability('文字线索')[0].referenceSufficient,false)
 assert.match(cognitionPromptContext(bridge,{query:'奶蛙'}),/蓝色版/)
 assert.match(cognitionPromptContext(bridge,{query:'不存在'}),/没有与本题匹配/)
 const directory=cognitionPromptContext(bridge)
 assert.match(directory,/奶蛙/)
 assert.match(directory,/课题 ID/)
 assert.doesNotMatch(directory,/local-workbench|a{16}|a{64}/)
})

test('同名不同作品要保留歧义，指定版本可消歧，缺图不表示已确认',()=>{
 const bridge=buildCognitionBridge({rows:[...rows,{...rows[0],id:4,frames:[],reference:{label:'云雀',features:'金色'}}]})
 assert.deepEqual(bridge.find('奶蛙和云雀').map(r=>r.id),[1,4,2])
 assert.deepEqual(bridge.find('蓝色版奶蛙').map(r=>r.id),[1])
 assert.equal(bridge.capability('奶蛙')[0].needsDisambiguation,true)
 assert.equal(bridge.capability('蓝色版奶蛙')[0].needsDisambiguation,false)
 assert.equal(bridge.capability('云雀')[0].referenceSufficient,false)
 assert.equal(bridge.find('云雀')[0].source.verified,false)
})

test('私域目录可按描述找回第十六位以外的形象，保留异版和其他选项，不提示隐藏题',()=>{
 const filler=Array.from({length:18},(_,i)=>({id:20+i,status:'active',reference:{label:'叶片'+i,features:'细长形'}}))
 const b=buildCognitionBridge({scope:'private',rows:[...filler,...rows,{...rows[0],id:5,quiz:{answer:'不可见'},reference:{label:'隐藏题',features:'围巾'}}]})
 const query='有个系着蓝色围巾的形象，想不起来名字'
 const before=b.profiles.map(r=>r.id)
 const directory=b.directory(query)
 assert.equal(directory.length,16);assert.equal(directory[0].id,1)
 assert.match(directory[0].hint,/身份未定/)
 assert.deepEqual(b.directory('奶蛙').slice(0,2).map(r=>r.hint),['同名多版，需区分','同名多版，需区分'])
 assert.equal(b.directory('小蛙')[0].id,1)
 assert.equal(b.directory('无关问题')[0].id,20)
 assert.deepEqual(b.profiles.map(r=>r.id),before)
 const prompt=cognitionPromptContext(b,{query,directory:true})
 assert.match(prompt,/蓝色围巾/);assert.doesNotMatch(prompt,/隐藏题|不可见|旧角色|private|a{64}/)
})

test('多图的副视角描述仅在视觉授权时参与，异版描述不直接认定身份',()=>{
 const additions=rows.slice(0,2).map((r,i)=>({...r,anchor:frameHash,frames:[{hash:frameHash},
   {hash:String(i+1).repeat(64),portrait:{features:'侧面有铜色月牙形发夹'}}]}))
 const q='从侧边看能看到月牙形发夹'
 const current=buildCognitionBridge({rows:additions,visual:true})
 assert.equal(buildCognitionBridge({rows:additions}).find(q).length,0)
 assert.deepEqual(current.find(q).map(r=>r.id),[1,2])
 assert.ok(current.context(q).every(r=>r.hint.includes('同名多版')))
 assert.ok(current.capability(q).every(r=>r.needsDisambiguation))
 assert.deepEqual(current.find('蓝色版奶蛙').map(r=>r.id),[1])
})
