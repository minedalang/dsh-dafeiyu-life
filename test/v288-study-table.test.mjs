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
