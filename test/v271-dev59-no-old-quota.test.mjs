import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
const code=readFileSync(new URL('../index.js',import.meta.url),'utf8')
test('daily pick quota helper is retired; current video scheduling has no daily selection cap',async()=>{
 assert.equal(existsSync(new URL('../lib/pick-quota.mjs',import.meta.url)),false)
 const {lifeVideoGate}=await import('../lib/life-pace-policy.mjs')
 const now=Date.UTC(2026,10,10,11),cfg={perDay:50,videoAgentMinIntervalMinutes:20}
 assert.equal(lifeVideoGate(cfg,{videoStartsToday:85,lastVideoAt:now-25*60_000},now).eligible,true)
 assert.equal(lifeVideoGate(cfg,{videoStartsToday:85,lastVideoAt:now-5*60_000},now).eligible,false)
 assert.match(code,/recordLifeVideoSelection:markLifeEpisodeSelected/)
})
