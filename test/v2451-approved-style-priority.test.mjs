import test from 'node:test';
import assert from 'node:assert/strict';
import {continuationPrompt} from '../lib/life-continuation.mjs';
import {createInteractionBatcher} from '../lib/interaction-batch.mjs';

test('后台评论带已批准的风格记忆和强制风格规则，不会被长背景挤走',async()=>{
 let prompt=''; const batcher=createInteractionBatcher({delayMs:1,invoke:async(x)=>{prompt=x;return JSON.stringify({items:[{id:'0',action:'skip',reply:''}]})},
 getPersona:()=> '【公开评论强制风格】不套表达模板\n【已批准的评论表达习惯】\n- 不先引用再评价\n'+'角色背景 '.repeat(3000)});
 const response=await batcher.generate({kind:'comment',mode:'at',text:'来看看',canSkip:true});
 assert.equal(response,'SKIP');assert.match(prompt,/已批准的评论表达习惯/);assert.match(prompt,/不先引用再评价/);
 batcher.stop();
});
test('主动评论和后台评论均包含禁止泛化填充语的约束',async()=>{
 const original=continuationPrompt([{action:'comment_video',id:'a'.repeat(24),bvid:'BV1abcde1234'}],'同一人格',{ok:true,bvid:'BV1abcde1234',title:'已核验作品',commentStyle:'已批准规则：不用重复台词',comments:['真实读到的评论']});
 let reply=''; const batcher=createInteractionBatcher({delayMs:1,invoke:async x=>{reply=x;return JSON.stringify({items:[{id:'0',action:'skip',reply:''}]})},getPersona:()=> '已批准规则：不用重复台词'});
 try{await batcher.generate({kind:'comment',mode:'at',text:'来看看',canSkip:true});}finally{batcher.stop();}
 for(const prompt of [original,reply]){
   assert.match(prompt,/不要机械插入白饭/);assert.match(prompt,/不要用“这个笑死”等空泛的情绪填充语/);
   assert.match(prompt,/已批准的成长 style 记忆优先/);assert.match(prompt,/已批准规则：不用重复台词/);
 }
 assert.match(original,/禁止编造音画观看体验、抄热评/);
 assert.match(original,/真实读到的评论/);
 assert.match(reply,/勿编造看到的画面/);
});
