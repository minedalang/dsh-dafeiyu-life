// Isolate downstream production tool guards, not a mock of the real host readiness gate.
import {readFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const source=readFileSync(new URL('../../index.js',import.meta.url),'utf8').replace(/\r\n/g,'\n')
export function manualGuardFixture(name,{loggedIn=true,quota=1}={}) {
 const at=source.indexOf(`name:'${name}'`)<0?source.indexOf(`name: '${name}'`):source.indexOf(`name:'${name}'`)
 assert.ok(at>=0,name)
 const start=source.lastIndexOf('  tool({',at),end=source.indexOf('\n  })',at)+5
 assert.ok(start>=0&&end>at)
 const guards=source.slice(source.indexOf('  const validBv ='),source.indexOf('  // An object identity'))
 const missing=source.match(/  const manualOwnerMissing=.*$/m)[0]
 const cfg={masterEnabled:true,autoVideoLikeDailyLimit:quota,friendDirectory:'[]'}
 const noIO=()=>{throw Error('Unexpected outbound I/O in guard fixture')}
 let spec
 new Function('cfg','refreshCfg','hasCredential','captureManualOwnerTurn','normalizeFriendDirectory','accountBinding','callOwnerManual','tool',guards+'\n'+missing+'\n'+source.slice(start,end))(
 cfg,()=>{},()=>loggedIn,()=>()=>false,x=>x,{assertReady(){throw Error('no account binding')}},noIO,s=>{spec=s})
 assert.equal(spec.name,name)
 return spec
}
