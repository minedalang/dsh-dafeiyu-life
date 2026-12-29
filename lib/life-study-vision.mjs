import {withAvailableVision} from './scoped-native-vision-read.mjs'
import {studyVisionPrompt} from './life-study-studio.mjs'

// Only in-memory, ledger-verified boards and the host's own rasterized sketch.
export async function localStudyVision({mode,modelId,input,current,signal,runtime,ollama,onDispatch}){
  if(!current()||!modelId)return null
  if(input.task==='privateReference'&&mode!=='independent_native')return null
  const prompt=studyVisionPrompt(input),images=input.images.map(b=>b.toString('base64'))
  const answer=await localImageText({mode,modelId,input,current,signal,runtime,ollama,onDispatch,prompt,images})
  signal?.throwIfAborted()
  return current()&&typeof answer==='string'&&answer.length<=4096?JSON.parse(answer):null
}

export async function localImageText({mode,modelId,input={},current,signal,runtime,ollama,onDispatch,prompt,images,plainText=false}){
  if(!current()||!modelId)return null
  let answer
  if(mode==='independent_native'){
    answer=await withAvailableVision(runtime,modelId,async lease=>{
      if(lease.model!==modelId||!current())return null
      lease.signal.throwIfAborted()
      onDispatch()
      const content=[{type:'text',text:prompt},...images.map((data,i)=>({type:'image_url',
        image_url:{url:'data:image/'+(input.task==='privateReference'?input.type:input.review&&(i===1||i===2&&input.task==='critique'&&input.compare)?'png':'jpeg')+';base64,'+data}}))]
      const result=await lease.request({model:modelId,stream:false,temperature:0,max_tokens:4096,
        chat_template_kwargs:{enable_thinking:false},messages:[{role:'user',content}]},180000)
      lease.signal.throwIfAborted()
      const choice=result?.choices?.length===1?result.choices[0]:null
      return choice?.finish_reason==='stop'?choice.message?.content:null
    },{signal,isCurrent:current})
  }else if(mode==='independent_local'){
    answer=await ollama.reviewStudyImages(modelId,prompt,images,{signal,current,onDispatch,plainText})
  }
  signal?.throwIfAborted()
  return current()?answer:null
}
