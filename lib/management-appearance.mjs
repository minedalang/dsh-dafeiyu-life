// UI preferences belong to the current DSH home. Never write business config.
import {join} from 'node:path'
import {readLocalConfig,writeLocalConfig} from './state.mjs'

const themes=['system','journal','club','grove','sakura']
function normalize(p,legacy=false){
  if(!p||typeof p!=='object'||Array.isArray(p)||Object.keys(p).some(k=>!['theme','placement','navigation','colorMode'].includes(k)))return
  const theme=legacy&&['night','amber'].includes(p.theme)?'system':p.theme
  if(!themes.includes(theme)||!['top','left'].includes(p.placement))return
  if(Object.hasOwn(p,'navigation')&&!['groups','all'].includes(p.navigation))return
  if(Object.hasOwn(p,'colorMode')&&!['light','dark'].includes(p.colorMode))return
  return {theme,placement:p.placement,...(p.navigation?{navigation:p.navigation}:{}),...(p.colorMode?{colorMode:p.colorMode}:legacy&&p.theme==='night'?{colorMode:'dark'}:{})}
}
const file=home=>join(home,'management-appearance-v1.json')

// Keep the mobile override separate from v1. Older clients reject unknown
// fields, and a delayed theme save must never replace a newer layout choice.
const layoutFile=home=>join(home,'management-layout-v1.json')
const validLayout=p=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===1&&
  Object.hasOwn(p,'narrowLayout')&&['mobile','original'].includes(p.narrowLayout)

export function renderAppearance(html,home){
  try{
    const layout=readLocalConfig(layoutFile(home))
    if(validLayout(layout))html=html.replace('<html lang="zh-CN"',`<html lang="zh-CN" data-narrow-layout="${layout.narrowLayout}"`)
  }catch{/* Layout and theme are independent, optional preferences. */}
  try{
    const p=normalize(readLocalConfig(file(home)),true)
    if(p)return html.replace('<html lang="zh-CN"',`<html lang="zh-CN" data-theme="${p.theme}" data-placement="${p.placement}" data-navigation="${p.navigation||'groups'}" data-color-mode="${p.colorMode||'light'}"`)
  }catch{/* A broken preference must never prevent opening management. */}
  return html
}

export function saveAppearance(home,p){
  if(validLayout(p)){
    try{
      const prior=readLocalConfig(layoutFile(home))
      if(Object.keys(prior).length&&!validLayout(prior))throw Error()
      writeLocalConfig(layoutFile(home),p)
      const saved=readLocalConfig(layoutFile(home))
      if(!validLayout(saved)||saved.narrowLayout!==p.narrowLayout)throw Error()
      return {ok:true,narrowLayout:saved.narrowLayout}
    }catch{return {ok:false,error:'无法核对本机移动布局。'}}
  }
  if(!normalize(p))return {ok:false,error:'请选择已有的主题、明暗模式与导航位置。'}
  try{
    const prior=readLocalConfig(file(home))
    if(Object.keys(prior).length&&!normalize(prior,true))throw Error()
    writeLocalConfig(file(home),p)
    const saved=readLocalConfig(file(home))
    if(!normalize(saved)||saved.colorMode!==p.colorMode||saved.navigation!==p.navigation||saved.theme!==p.theme||saved.placement!==p.placement)throw Error()
    return {ok:true,...normalize(saved)}
  }catch{return {ok:false,error:'无法核对本机外观设置，请检查数据目录或文件格式。'}}
}
