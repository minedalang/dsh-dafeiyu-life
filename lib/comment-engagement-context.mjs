/** A small, evidence-only view of a single public comment exchange.
 * Past replies must be confirmed public-send receipts, never AI drafts or skips.
 * Emotion is accepted for diagnostics ONLY; the actual prompt receives the
 * authoritative emotion, personality and relationship through Life Voice.
 * It does not decide whether DaFeiYu replies, and does not store a new profile.
 */
export function commentEngagementContext({uid='',dynamicId='',bvid='',threadKey='',incoming=true,replyRecords=[],emotion=null,nowMs=Date.now()}={}) {
  const now=Number.isFinite(Number(nowMs))?Number(nowMs):Date.now();
  const incomingUid=String(uid||'');
  const window=(Array.isArray(replyRecords)?replyRecords:[]).filter(r=>
    Number(r?.at)>now-120*60_000&&Number(r?.at)<=now);
  // The same verified video/root can be represented by aid:root in an
  // incoming notice and BV:root in a Life-selected public discussion.
  const root=String(threadKey).split(':').at(-1);
  const samePost=r=>dynamicId?String(r?.dynamicId||'')===String(dynamicId):Boolean(bvid&&r?.bvid===bvid&&!r?.dynamicId);
  const sameThread=r=>dynamicId?samePost(r):!r?.dynamicId&&(String(r?.threadKey||'')===String(threadKey)||
    (samePost(r)&&root&&String(r?.threadKey||'').split(':').at(-1)===root));
  const recent=window.filter(r=>incomingUid&&String(r?.uid||'')===incomingUid&&sameThread(r));
  // Account-scoped confirmed reply ledger; aggregate counts only, no other
  // recipient names, identities, private text, draft or attempted sends.
  const recentWindow=window.filter(r=>Number(r.at)>now-30*60_000);
  const accountRecent30m=recentWindow.length,accountRecent2h=window.length;
  const postRecent30m=recentWindow.filter(samePost).length;
  const postRecent2h=window.filter(samePost).length;
  const discussionRecent30m=recentWindow.filter(r=>r.scope==='top').length;
  const discussionRecent2h=window.filter(r=>r.scope==='top').length;
  const last30m=recent.filter(r=>Number(r.at)>now-30*60_000).length;
  const last2h=recent.length;
  const lastReplyAt=recent.length?Math.max(...recent.map(r=>Number(r.at))):0;
  const allowedMood=new Set(['开心','好奇','温暖','平静','疲惫','低落','烦躁','平稳']);
  const moodEnabled=emotion?.enabled===true&&allowedMood.has(String(emotion?.label||''));
  const mood=moodEnabled?String(emotion.label):'';
  const intensity=moodEnabled&&Number.isFinite(Number(emotion.intensity))?Math.max(0,Math.min(100,Math.round(Number(emotion.intensity)))):0;
  const sociality=moodEnabled&&Number.isFinite(Number(emotion.sociality))?Math.max(0,Math.min(100,Math.round(Number(emotion.sociality)))):0;
  const energy=moodEnabled&&Number.isFinite(Number(emotion.energy))?Math.max(0,Math.min(100,Math.round(Number(emotion.energy)))):0;
  const parts=[
    incoming?'【公开评论交流语境】本次来自实际入站留言。':'【公开评论交流语境】本次是主动阅读公开讨论所得，该阅读回执不证明对方在向鱼鱼发来消息。阅读不等于需要加入每个话题。',
    `本账号已确认后台公开回复：近30分钟 ${accountRecent30m} 次（主动讨论 ${discussionRecent30m} 次），近2小时 ${accountRecent2h} 次（主动讨论 ${discussionRecent2h} 次）；${dynamicId?'本动态':'本视频'}分别 ${postRecent30m} 次、${postRecent2h} 次。仅为自身已发生行为的汇总。`,
    '结合自己刚才已经参与的公开交流、当前内容和是否仍有实质想表达的内容决定；没有回复义务，次数不构成固定发送或跳过阈值。',
    '先看这条评论是不是在认真回应鱼鱼刚刚提出的问题、选择或玩笑。简短不代表无意义；如果对方正在回答鱼鱼提出的选择题，即使只有几个字，也可能值得自然接一句。',
    `同一用户在${dynamicId?'同一条动态':'同一评论串'}：近30分钟已确认回复 ${last30m} 次；近2小时 ${last2h} 次。${lastReplyAt?'最近一次确认回复已发生。':'没有近期已确认回复。'}`,
    '看同一个人是否已收到回应、话题是否有新进展，避免为了接话无止境地接话。最近回复次数仅作连续性证据，不是强制跳过的阈值。',
    '当前情绪、成长人格、关系与表达风格必须从本轮【同一角色核心】读取；本段只记录原回复账本的真实互动进度，不另造一份情绪或角色提示。当前心情影响回复意愿与表达节奏，但不等于固定回复概率。',
    '如果决定回复，要针对这条评论与原帖的真实关系自然说话；如果决定沉默，可以 SKIP。不要固定套用某句台词，也不要透露内部评分与审核流程。'
  ];
  return {text:parts.join('\n'),recent30m:last30m,recent2h:last2h,lastReplyAt,accountRecent30m,accountRecent2h,postRecent30m,postRecent2h,discussionRecent30m,discussionRecent2h,
    mood,moodIntensity:intensity,energy,sociality,moodEnabled};
}
