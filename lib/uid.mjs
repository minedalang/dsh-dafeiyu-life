import {hostFetch} from './host-network.mjs'
/** lib/uid.mjs —— 用昵称查 B站 UID（私信默认化之后，用户只填「@ 谁」就得能发）
 *  为什么要它：默认投递改成「私信」以后，如果只认 dmUid，那么没填 UID 的用户会**一条都收不到** ✗
 *  接口：/x/web-interface/search/type?search_type=bili_user&keyword=<昵称>（要带登录 cookie）
 *  策略：先精确匹配 uname，再退到第一个结果；结果缓存进 <家>/uid-cache.json，避免每轮都打接口
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124.0 Safari/537.36'

function loadCred(stateDir) {
  const f = join(stateDir, 'bili_credential.json')
  if (!existsSync(f)) return null
  try {
    const c = JSON.parse(readFileSync(f, 'utf8'))
    return c?.sessdata ? c : null
  } catch { return null }
}

function readCache(stateDir) {
  try { return JSON.parse(readFileSync(join(stateDir, 'uid-cache.json'), 'utf8')) || {} } catch { return {} }
}
function writeCache(stateDir, obj) {
  try { writeFileSync(join(stateDir, 'uid-cache.json'), JSON.stringify(obj, null, 2), 'utf8') } catch { /* 写不了就算了 */ }
}

/** @returns {Promise<number>} 0 = 没查到 */
export async function resolveUid(stateDir, name, log = () => {}, {readBudget} = {}) {
  const q = String(name || '').trim()
  if (!q) return 0
  const cache = readCache(stateDir)
  if (Number(cache[q]) > 0) return Number(cache[q])
  const cred = loadCred(stateDir)
  if (!cred) { log('查 UID 失败：还没扫码登录 B站'); return 0 }
  const url = 'https://api.bilibili.com/x/web-interface/search/type?search_type=bili_user&page=1&keyword='
    + encodeURIComponent(q)
  try {
    // This is also a B站 read. Do not bypass the account-wide local budget
    // just because the caller is warming a friendly nickname to UID mapping.
    const response = async () => {
      const finish=readBudget?.beginHttpObservation?.('uid-lookup',{target:url})||(()=>{})
      try{return await hostFetch(url, {
      headers: {
        'User-Agent': UA,
        Referer: 'https://search.bilibili.com/',
        Cookie: `SESSDATA=${cred.sessdata}; bili_jct=${cred.bili_jct}; buvid3=${cred.buvid3}`,
      },
      signal: AbortSignal.timeout(10000),
    }).then(async r => {const body=await r.json().catch(()=>null);finish({status:r.status,code:body?.code});return {status:r.status,code:body?.code,body}})
      }catch(error){finish();throw error}
    }
    const result = readBudget ? await readBudget.guard('uid-lookup', response) : await response()
    const j = result.body
    if (result.status !== 200 || j?.code !== 0) {
      log(`查 UID：平台未确认成功，HTTP ${result.status} code=${j?.code ?? 'unknown'}`)
      return 0
    }
    const list = j?.data?.result || []
    if (!list.length) { log(`查 UID：搜「${q}」没有结果`); return 0 }
    const exact = list.find((u) => String(u.uname) === q)
    const pick = exact || list[0]
    const mid = Number(pick.mid) || 0
    if (mid > 0) {
      cache[q] = mid
      writeCache(stateDir, cache)
      log(`查 UID：「${q}」→ ${mid}（${pick.uname}${exact ? '，精确匹配' : '，第一个结果'}）`)
    }
    return mid
  } catch (e) {
    log('查 UID 失败：' + String(e?.message ?? e))
    return 0
  }
}
