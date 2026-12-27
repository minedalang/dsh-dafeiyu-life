// UI preferences belong to the current DSH home. Never write business config.
import {join} from 'node:path'
import {readLocalConfig,writeLocalConfig} from './state.mjs'

const options={theme:['journal','club','night','grove','amber','system'],placement:['top','left']}
const valid=p=>p&&typeof p==='object'&&!Array.isArray(p)&&Object.keys(p).length===2&&
  Object.entries(options).every(([key,values])=>Object.hasOwn(p,key)&&values.includes(p[key]))
const file=home=>join(home,'management-appearance-v1.json')

export function renderAppearance(html,home){
  try{
    const p=readLocalConfig(file(home))
    if(valid(p))return html.replace('<html lang="zh-CN"',`<html lang="zh-CN" data-theme="${p.theme}" data-placement="${p.placement}"`)
  }catch{/* A broken preference must never prevent opening management. */}
  return html
}

export function saveAppearance(home,p){
  if(!valid(p))return {ok:false,error:'请选择已有的主题与导航位置。'}
  try{
    const prior=readLocalConfig(file(home))
    if(Object.keys(prior).length&&!valid(prior))throw Error()
    writeLocalConfig(file(home),p)
    const saved=readLocalConfig(file(home))
    if(!valid(saved)||saved.theme!==p.theme||saved.placement!==p.placement)throw Error()
    return {ok:true,theme:saved.theme,placement:saved.placement}
  }catch{return {ok:false,error:'无法核对本机外观设置，请检查数据目录或文件格式。'}}
}
