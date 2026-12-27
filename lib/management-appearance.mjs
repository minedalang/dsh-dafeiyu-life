// UI preferences belong to the current DSH home. Never write business config.
import {join} from 'node:path'
import {readLocalConfig,writeLocalConfig} from './state.mjs'

const themes=['system','journal','club','grove','sakura']
function normalize(p,legacy=false){
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['theme','placement','navigation'].includes(k)))return
  const theme=legacy&&['night','amber'].includes(p.theme)?'system':p.theme
  if(!themes.includes(theme)||!['top','left'].includes(p.placement))return
  if(Object.hasOwn(p,'navigation')&&!['groups','all'].includes(p.navigation))return
  return {theme,placement:p.placement,...(p.navigation?{navigation:p.navigation}:{})}
}
const file=home=>join(home,'management-appearance-v1.json')

export function renderAppearance(html,home){
  try{
    const p=normalize(readLocalConfig(file(home)),true)
    if(p)return html.replace('<html lang="zh-CN"',`<html lang="zh-CN" data-theme="${p.theme}" data-placement="${p.placement}" data-navigation="${p.navigation||'groups'}"`)
  }catch{/* A broken preference must never prevent opening management. */}
  return html
}

export function saveAppearance(home,p){
  if(!normalize(p))return {ok:false,error:'请选择已有的主题与导航位置。'}
  try{
    const prior=readLocalConfig(file(home))
    if(Object.keys(prior).length&&!normalize(prior,true))throw Error()
    writeLocalConfig(file(home),p)
    const saved=readLocalConfig(file(home))
    if(!normalize(saved)||saved.navigation!==p.navigation||saved.theme!==p.theme||saved.placement!==p.placement)throw Error()
    return {ok:true,...normalize(saved)}
  }catch{return {ok:false,error:'无法核对本机外观设置，请检查数据目录或文件格式。'}}
}
