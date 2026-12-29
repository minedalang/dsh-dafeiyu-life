import {hostFetch} from './host-network.mjs'
// npm's canonical registry remains authoritative. A domestic mirror is a
// version discovery fallback only, never authority for withdrawal or install URLs.
const SOURCES=['https://registry.npmjs.org','https://registry.npmmirror.com']
const NAME='dsh-dafeiyu-life'
export async function readNpmLatest({fetchImpl=hostFetch}={}){
  for(const [i,registry] of SOURCES.entries()){
    try{
      const response=await fetchImpl(`${registry}/${NAME}/latest`,{signal:AbortSignal.timeout(8000),redirect:'error'})
      if(!response.ok)throw Error('HTTP '+response.status)
      const row=await response.json()
      if(row.name!==undefined&&row.name!==NAME)throw Error('package mismatch')
      const latest=row.version
      if(typeof latest!=='string'||!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(latest))throw Error('invalid version')
      return {latest,registry:new URL(registry).hostname,official:i===0}
    }catch{}
  }
  throw Error('npm 官方及国内镜像版本查询失败')
}
