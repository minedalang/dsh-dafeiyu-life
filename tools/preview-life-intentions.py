# Offline Chromium fixture: actual production HTML and JS, read-only synthetic records.
# Run: python tools/preview-life-intentions.py /tmp/life-preview
# Requires Python Playwright and installed Chromium; no external network or model.
from playwright.sync_api import sync_playwright
from pathlib import Path
import sys,time,os
root=Path(__file__).resolve().parents[1]/'lib'; out=Path(sys.argv[1] if len(sys.argv)>1 else '/tmp/dafeiyu-life-preview'); out.mkdir(parents=True,exist_ok=True); now=int(time.time()*1000)
cap={k:True for k in ['platform','autonomous','persona','automaticMemory','bridge']}
base={'ok':True,'localMemoryReady':True,'requiredReady':True,'welcomeCompleted':True,'completed':True,'welcomeSeen':True,'guideRequired':False,'runtimeReady':True,'capabilities':{'ok':True,'available':True,'restartRequired':False,'active':cap,'requested':cap}}
intent=[{'id':'i1','source':'discussion-read','goal':'想了解海洋声音怎样被记录下来','status':'ready','episodeStatus':'active','at':now-60000,'expiresAt':now+86400000,'nextAt':0,'selectedBvid':'BV1234567890'}, {'id':'i2','source':'self-public-search','topic':'旧主题','publicSearchTopics':['旧主题','城市夜晚的影像'],'goal':'自主了解公开主题','status':'ready','episodeStatus':'active','at':now-120000,'expiresAt':now+86400000,'nextAt':now+3600000}, {'id':'i3','source':'home-browse','goal':'继续了解之前的作品','status':'ready','episodeStatus':'review','at':now-30000,'expiresAt':now+86400000}, {'id':'i4','source':'interest-milestone','goal':'了解旧电影的画面语言','status':'completed','episodeStatus':'completed','at':now-200000}]
thoughts=[{'id':'thought1','text':'以后想了解海洋里的声音，也许可以和主人聊聊这个问题。','createdAt':now-90000,'updatedAt':now-30000},{'id':'thought2','text':'想慢慢认识城市夜晚的光影，不急着找答案。','createdAt':now-80000,'updatedAt':now-80000}]
cue=[{'source':'discussion-read','topic':'海洋录音里的声音从哪里来？','status':'pending','eligible':True,'at':now-80000}, {'source':'friend-watch-invitation','topic':'朋友推荐的公开纪录片','status':'pending','eligible':True,'at':now-90000}]
todos=[{'id':'t1','title':'看看主人推荐的公开作品','type':'watch_video','status':'open','createdAt':now-100000,'updatedAt':now-100000}]
mode='life-intentions'; state={'kind':'data'}
with sync_playwright() as p:
 browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
 for theme,width,height in [('light',1440,1050),('dark',1440,1050),('light',390,844),('dark',390,844)]:
  page=browser.new_page(viewport={'width':width,'height':height},color_scheme=theme,device_scale_factor=1,**({'user_agent':'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/130.0.0.0 Mobile Safari/537.36'} if width==390 and theme=='dark' else {})); page.route('**/*',lambda route:route.abort()); errors=[]; posts=[]; page.on('pageerror',lambda e:errors.append(str(e)))
  def load(kind):
   page.goto('about:blank');page.set_content((root/'management-console.html').read_text().replace('<script defer src="/api/bili-duty/manage.js"></script>',''))
   data={'base':base,'intent':intent if kind=='data' else [],'current':([intent[0],intent[1],{'id':'i5','source':'home-browse','goal':'首页真实活动','status':'ready','episodeStatus':'active','at':now-300000,'expiresAt':now+86400000}]) if kind=='data' else [],'thoughts':thoughts if kind=='data' else [],'cue':cue if kind=='data' else [],'todos':todos if kind=='data' else [],'kind':kind}
   page.evaluate("""d=>{window.__writes=[];window.fetch=async(url,opts={})=>{const p=String(url).split('?')[0];let data={ok:false,error:'此接口未在离线夹具覆盖'},status=503;if(opts.method&&opts.method!=='GET'){window.__writes.push(p)}else if(p.endsWith('/onboarding/status')){data=d.base;status=200}else if(p.endsWith('/life-opportunities')&&d.kind!=='error'){data={ok:true,accountReady:d.kind!=='logout',intentions:d.intent,currentIntentions:d.current,retainedThoughts:d.thoughts,opportunities:d.cue};status=200}else if(p.endsWith('/owner-todos')){data={ok:true,items:d.todos,config:{}};status=200}else if(p.endsWith('/owner-todos/page')){data={ok:true,items:d.todos,total:d.todos.length};status=200}return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}})};window.EventSource=undefined;}""",data)
   page.add_script_tag(content=(root/'management-console.js').read_text());page.wait_for_timeout(700)
   # The normal navigation listener, not synthetic DOM visibility.
   page.locator('[data-tab="plans"]').first.evaluate('(b)=>b.click()');page.locator('#panel-plans').wait_for(state='visible',timeout=10000);page.wait_for_timeout(600)
  load(state['kind']);posts=page.evaluate('window.__writes')
  page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(out/f'{mode}-{theme}-{width}.png'),full_page=True);print(theme,width,'cards',page.locator('.life-plan-item').count(),'errors',errors,'writes',posts,flush=True)
  if mode!='baseline':
   if width==1440 and theme=='light':page.locator('#life-plan-hub').screenshot(path=str(out/f'{mode}-desktop-focus.png'))
   assert page.locator('.life-plan-item').count()==2
   page.locator('[data-life-plan-filter="current"]').click()
   assert page.locator('.life-plan-item').count()==6;assert '鱼鱼保留的想法' in page.locator('#life-plan-hub-grid').inner_text();assert '首页真实活动' in page.locator('#life-plan-hub-grid').inner_text();assert '城市夜晚的影像' in page.locator('#life-plan-hub-grid').inner_text();assert '技术待复核' not in page.locator('#life-plan-hub-grid').inner_text();assert page.locator('#life-plan-hub').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1');history=page.locator('[data-life-plan-filter="history"]');history.focus();history.press('Enter');assert history.evaluate('(e)=>document.activeElement===e');assert '技术待复核' in page.locator('#life-plan-hub-grid').inner_text();assert page.locator('.life-plan-item').count()==2;
   page.locator('[data-life-plan-filter="thought"]').click();assert page.locator('.life-plan-item').count()==2;assert '以后想了解海洋' in page.locator('#life-plan-hub-grid').inner_text();page.locator('[data-life-plan-filter="materials"]').click();assert '海洋录音' in page.locator('#life-plan-hub-grid').inner_text();page.locator('[data-life-plan-filter="intention"]').click();assert '海洋声音' in page.locator('#life-plan-hub-grid').inner_text();assert '海洋录音' not in page.locator('#life-plan-hub-grid').inner_text();page.locator('[data-life-plan-open="source"]').click();assert page.locator('#life-opportunities-section').is_visible();page.locator('[data-life-plan-tool="todo"]').click();assert page.locator('#life-todo-section').is_visible();assert width!=390 or theme!='dark' or page.locator('#owner-todo-refresh').is_disabled();assert not page.evaluate('window.__writes');assert not errors
   if width==1440 and theme=='light':
    for k in ['empty','error','logout']:
     state['kind']=k;load(k);page.locator('#life-plan-hub').screenshot(path=str(out/f'{mode}-{k}.png'));print(k,page.locator('#life-plan-hub-grid').inner_text(),flush=True)
    state['kind']='data'
  page.close()
 browser.close()
