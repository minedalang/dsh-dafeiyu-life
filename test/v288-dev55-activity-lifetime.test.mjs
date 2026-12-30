import test from 'node:test'
import assert from 'node:assert/strict'
import {createLiveLifeActivity} from '../lib/live-life-activity.mjs'
import {createStudyActivity} from '../lib/study-session-activity.mjs'
import {projectMasterPause} from '../lib/runtime-controls.mjs'
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
const phase=(...trackers)=>projectMasterPause({masterEnabled:false,pauseConfirmed:true,observations:trackers.map(t=>({label:'activity',read:t.activeCount}))}).phase
test('expired display is not execution completion',()=>{
 let now=0;const activity=createLiveLifeActivity({now:()=>now});const stop=activity.start('video','a',{maxAgeMs:1000});now=2000
 assert.equal(activity.snapshot('a').active.length,0);assert.equal(phase(activity),'stopping');stop();stop();assert.equal(phase(activity),'observed-idle');assert.equal(activity.snapshot('a').recent.length,0)
})
test('study work survives revision change, bounded history and rejection',async()=>{
 const activity=createStudyActivity();let identity='a';const pending=deferred();const work=activity.track({name:'bili_search',current:()=>true,identity:()=>identity},()=>pending.promise)
 identity='b';for(let i=0;i<15;i++)activity.suggestion(identity,{ok:true,id:i},{})
 assert.equal(activity.snapshot('a').length,0);assert.equal(phase(activity),'stopping');pending.reject(Error('failed'));await assert.rejects(work,/failed/);assert.equal(phase(activity),'observed-idle')
})
test('unobservable study work still counts until actual settlement',async()=>{
 const activity=createStudyActivity();const pending=deferred();const work=activity.track({name:'bili_search',current:()=>false},()=>pending.promise);assert.equal(activity.activeCount(),1);pending.resolve('result');assert.equal(await work,'result');assert.equal(activity.activeCount(),0)
})
