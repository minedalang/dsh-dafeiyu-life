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
