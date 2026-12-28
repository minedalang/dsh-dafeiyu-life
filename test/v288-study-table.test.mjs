import test from 'node:test'
import assert from 'node:assert/strict'
import {tableFailures,tableShape,bindColumns} from '../lib/study-table.mjs'

test('table checks preserve empty cells, exact composite keys and signed safe integer arithmetic',()=>{
  assert.deepEqual(tableShape('一\t\r\n二\t'),{rows:2,columns:2})
  assert.deepEqual(tableShape('一\t\r二'),{rows:2,columns:null})
  assert.deepEqual(tableFailures('一\t\n二',{rows:2}),['shape'])
  assert.deepEqual(tableFailures('ab\tc\na\tbc',{uniqueBy:[1,2]}),[])
  assert.deepEqual(tableFailures('甲\t \n乙\t好',{uniqueBy:[1,2]}),['uniqueBy'])
  assert.deepEqual(tableFailures('a\tb',{integers:[3],uniqueBy:[3],totals:[{column:3,value:0}]}),['uniqueBy','integers','totals'])
  const limits={integers:[1],totals:[{column:1,value:2}]}
  assert.deepEqual(tableFailures('9007199254740991\n2\n-9007199254740991',limits),[])
  for(const bad of ['9007199254740992','1.5','2e0',' 2','+2','0x2',''])
    assert.deepEqual(tableFailures(bad,limits),['integers','totals'])
})

test('changing a column never changes an operation, a later step or the source method',()=>{
  const method=[{op:'select',columns:[2,1]},'transpose',{op:'count',columns:[2]}]
  const result=bindColumns(method,[{step:3,columns:[1]}])
  assert.deepEqual(result,[method[0],'transpose',{op:'count',columns:[1]}])
  assert.deepEqual(method[2].columns,[2])
  assert.throws(()=>bindColumns(method,[{step:2,columns:[1]}]))
})

test('exact group checks reject equal-total swaps, duplicate, extraneous and omitted groups',()=>{
  const values=[{key:'东',value:-2},{key:'西',value:4}]
  const groups={by:1,column:2,values}
  const rules={groups,totals:[{column:2,value:2}]}
  assert.deepEqual(tableFailures('西\t4\n东\t-2',rules),[])
  for(const s of ['东\t4\n西\t-2','东\t-2\n东\t4','东\t-2\n南\t4','东\t2','东\t-2\n西\t4\n北\t0'])
    assert.deepEqual(tableFailures(s,rules),['groups'])
  for(const data of [{by:2},{column:0},{values:[]},{values:[values[0],values[0]]},
    {values:[{key:'密码',value:2}]},{values:[{key:'甲\t乙',value:1}]},{values:[{key:'甲',value:1.2}]}])
    assert.throws(()=>tableFailures('东\t2',{groups:{...groups,...data}}))
  assert.throws(()=>tableFailures('东\t2',{groups,columns:1}))
})
