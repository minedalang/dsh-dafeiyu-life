"""Run with Python Playwright and a local Chromium. Uses only isolated UI fixtures."""
import argparse
import asyncio
from pathlib import Path
import runpy

base = runpy.run_path(str(Path(__file__).with_name('check-management-appearance.py')))
fixture = base['FIXTURE'].replace('const task={', 'const task={progress:{attempts:4,revisions:1,checks:2,matches:1},') + """
sample.lifePreviewRevision='session';
const readFixture=window.fetch;
window.posts=[]; window.studyReads=0;
window.fetch=async(url,opts={})=>{
 const path=String(url).split('?')[0].split('/api/bili-duty').pop();
 if(opts.method==='POST')posts.push(path);
 const json=x=>new Response(JSON.stringify(x),{status:200,headers:{'content-type':'application/json'}});
 if(path==='/management-appearance'&&opts.method==='POST')return json({ok:true,...JSON.parse(opts.body)});
 if(path==='/onboarding/status'&&location.search.includes('repair=1')){
   return json({...sample,requiredReady:false,completed:false,runtimeReady:false,biliVerified:true,
     hostModelVerified:false,modelVerificationKind:'host',hostModelProofReason:'source-mismatch',missing:['宿主模型文字验证']});
 }
 if(path==='/onboarding/status'&&window.localOnly){
   const local={...active,platform:false};
   return json({...sample,capabilities:{...caps,active:local,requested:local},platformReady:false,localLifePlansReady:true,localLifePlansRevision:'offline'});
 }
 if(path==='/life-timeline'){
   if(window.failDiary)return json({ok:false});
   if(window.waitDiary)await new Promise(resolve=>window.releaseDiary=resolve);
   return json({ok:true,revision:window.wrongDiary?'old':'session',rows:window.emptyDiary?[]:[
     {at:new Date(now-120000).toISOString(),label:'自主学习',title:'整理了海边的观察笔记'},
     {at:new Date(now-480000).toISOString(),label:'观察视频画面',title:'海鸥在浅滩觅食'},
     {dateOnly:true,day:'2026-12-28',label:'回顾经历',title:'雨后的小路'}]});
 }
 if(String(url).includes('/life-opportunities?view=recent')){
   if(opts.headers?.['x-dafeiyu-management-intent']!=='1')throw Error('missing management intent');
   if(window.waitThoughts)await new Promise(resolve=>window.releaseThoughts=resolve);
   return json({ok:true,revision:'session',rows:window.paused?null:[
    {at:now-10000,text:'潮水退了，海鸥会跟着水线往前走吗？',current:true},
    {at:now-130000,text:'想把今天听到的鸟鸣画成一段旋律。',expiresAt:now+600000},
    {at:now-350000,text:'下次再看看它们怎样收起翅膀。',expiresAt:now+600000}]});
 }
 if(path==='/live-activity')return json({ok:true,active:[{title:'正在看海',detail:'观察水面',since:now}],recent:[{seq:1,at:now-60000,text:'整理了观察笔记'},
    ...Array.from({length:7},(_,i)=>({seq:i+2,at:now-30000+i,kind:'video-observe',text:'视频画面观察阶段已结束',visualOutcome:{code:'visual-evidence-verified'}}))]});
 if(path==='/life-agent/system-health')return json({ok:true,issues:[{id:'send',code:'send-unknown',severity:'warning',title:'历史发送回执待人工核实',counts:{dm:11,comment:11},detail:'历史发送回执待人工核实，不代表当前账号受限。'}],channels:[]});
 if(path==='/main-session/history')return json({ok:true,rows:[
   {at:now-65000,kind:'experience',stage:'clear',summary:'整理了关于海边鸟类的观察笔记。'},
   {at:now-160000,kind:'watch',stage:'clear',summary:'看完一段海鸥在浅滩觅食的视频。'}]});
 if(path==='/main-session/memory'||path==='/main-session/memory/garden')return json({ok:true,count:1,rows:[
   {id:'example',source:'owner-manual',gardenEvidence:'identity-memory',at:now-800000,text:'下次经过海边时，记得带上望远镜。'}]});
 if(path==='/life-memory/status'){
  if(window.healthUnavailable)return json({ok:true,total:3000,health:{capacity:{}}});
  const health={capacity:{limit:5000,used:3000,remaining:2000,utilization:.6,remembered:2245,forgotten:755,pressure:'medium'},
    byStage:[{label:'清晰',count:1392},{label:'模糊',count:733},{label:'印象',count:120},{label:'已遗忘',count:755}],
    topOccupants:[{label:'公开评论及社交互动',count:450}],retainedByDay:[{date:'2026-12-28',count:125}]};
  return json({ok:true,total:3000,health});
 }
 if(path==='/main-session/memory/neural')return json({ok:true,nodes:[],edges:[]});
 if(path==='/local-skill-learning'){
   studyReads++;
   if(window.mode==='mixed')return json({ok:true,localLifePlansRevision:'offline',revision:1,study:{...{enabled:true},projects:[task,
     {id:15,title:'尚未尝试的新兴趣',goal:'观察新问题',origin:'self',status:'active',number:1,sources:[]},
     {...task,id:16,title:'历史练习',origin:'self',progress:undefined}]}});
   if(window.waitStudy)await new Promise(resolve=>window.releaseStudy=resolve);
   if(window.mismatch)return json({ok:true,localLifePlansRevision:'old',revision:1,study:{projects:[task]}});
 }
 return readFixture(url,opts);
};
"""

async def check(browser, args, readonly=False):
    options = {'user_agent':'Android Mobile'} if readonly else {}
    page = await browser.new_page(viewport={'width':390,'height':844}, reduced_motion='reduce',service_workers='block',**options)
    page.set_default_timeout(10000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    async def intercept(route):
        path=route.request.url.split('?')[0].removeprefix(base['ORIGIN'])
        if path not in base['ASSETS']:
            return await route.abort()
        mime,name=base['ASSETS'][path]
        body=(base['ROOT']/'lib'/name).read_bytes()
        # Another browser's host layout must not override this fresh client.
        if path=='/manage':
            body=body.replace(b'<html lang="zh-CN"',b'<html lang="zh-CN" data-narrow-layout="original"')
        # The production GET /manage route exposes this row only inside DSH.
        if path=='/manage' and 'inside=1' in route.request.url:
            body=body.replace(b'<div class="manage-return-bar" hidden>',b'<div class="manage-return-bar">')
        await route.fulfill(content_type=mime,body=body)
    await page.route('**/*',intercept)
    await page.add_init_script(fixture)
    find=page.locator
    async def shot(name):
        if args.screens:
            await page.screenshot(path=args.screens/(name+'.png'),animations='disabled')
    async def click(selector):
        await find(selector).first.click()
    async def group(key):
        await click('[data-pocket-section="'+key+'"]')
    async def width(w):
        await page.set_viewport_size({'width':w,'height':844})
        await page.wait_for_timeout(75)
    async def fits(context):
        sizes=await page.evaluate('''()=>[document.documentElement.scrollWidth,innerWidth]''')
        assert sizes[0]<=sizes[1],(context,sizes)
    await page.goto(base['ORIGIN']+'/manage?tab=life-agent')
    await find('#life-now-title').filter(has_text='正在看海').wait_for(state='attached')
    assert await page.evaluate('studyReads===0')
    assert await find('html[data-pocket]').count()
    assert await find('#panel-life-agent').is_visible()
    await click('#pocket-toggle')
    assert not await find('#pocket-search').is_visible()
    assert not await find('#pocket-dock').is_visible()
    await page.reload()
    await find('#life-now-title').filter(has_text='正在看海').wait_for(state='attached')
    assert not await find('html[data-pocket]').count()
    for w in [320,390]:
        await width(w)
        compact=await find('#pocket-toggle').bounding_box()
        look=await find('#desk-appearance-toggle').bounding_box()
        assert compact['x']+compact['width']<=look['x']
        assert look['y']<=compact['y']<look['y']+look['height']
        await fits('saved original')
    await width(1040)
    await width(390)
    assert not await find('html[data-pocket]').count()
    if not readonly:
        await shot('original-390')
    await click('#pocket-toggle')
    await find('.pocket-study').wait_for()
    assert await find('.pocket-stats b').all_inner_texts()==['1','4','0']
    await page.evaluate('window.mode="mixed"')
    await click('.pocket-refresh')
    await find('.pocket-stats b').filter(has_text='≥5').wait_for()
    assert await find('.pocket-stats b').all_inner_texts()==['2','≥5','0']
    await page.evaluate('window.mode="normal"')
    await click('.pocket-refresh')
    await find('.pocket-stats b').filter(has_text='4').wait_for()
    await find('#pocket-diary').filter(has_text='整理了海边的观察笔记').wait_for()
    assert await find('#pocket-diary .pocket-timeline>div').count()==3
    assert '12-28' in await find('#pocket-diary').inner_text()
    assert '本次视觉证据已核验 × 7' in await find('#life-now-recent').text_content()
    assert '本次视觉证据' not in await find('#pocket-diary').inner_text()
    assert await find('#pocket-thoughts .pocket-timeline>div').count()==3
    assert '鱼鱼的记忆' in await find('[data-pocket-route=life]').first.inner_text()
    await page.evaluate('window.failDiary=true')
    await group('today')
    await find('#pocket-diary').filter(has_text='无法读取').wait_for()
    assert '潮水退了' in await find('#pocket-thoughts').inner_text()
    await page.evaluate('window.failDiary=false;window.wrongDiary=true')
    await group('today')
    await find('#pocket-diary').filter(has_text='无法读取').wait_for()
    assert '海边' not in await find('#pocket-diary').inner_text()
    await page.evaluate('window.wrongDiary=false;window.emptyDiary=true;window.paused=true')
    await group('today')
    await find('#pocket-diary').filter(has_text='还没有记录').wait_for()
    assert '潮水退了' not in await find('#pocket-content').inner_text()
    await page.evaluate('window.emptyDiary=false;window.paused=false;window.waitThoughts=true;window.waitDiary=true')
    await group('today')
    await page.wait_for_function('!!window.releaseDiary&&!!window.releaseThoughts')
    await group('learn')
    await page.evaluate('window.waitThoughts=false;window.waitDiary=false;window.releaseDiary();window.releaseThoughts()')
    await page.wait_for_timeout(80)
    assert '潮水退了' not in await find('#pocket-content').inner_text()
    assert '海边' not in await find('#pocket-content').inner_text()
    await group('today')
    await find('#pocket-diary').filter(has_text='整理了海边的观察笔记').wait_for()
    await click('#pocket-diary button')
    await find('#life-timeline-section').wait_for()
    await click('#pocket-back')
    await find('#pocket-thoughts').filter(has_text='潮水退了').wait_for()
    await fits('home')
    await shot('readonly-390' if readonly else 'today-390')
    assert await page.evaluate('''()=>document.querySelector('#pocket-recent').getBoundingClientRect().top<
        document.querySelector('.pocket-study').getBoundingClientRect().top''')
    await find('#life-health-brief').filter(has_text='私信 11 / 评论 11').wait_for()
    assert not await find('#life-health-detail').is_visible()
    assert (await find('#life-system-health').bounding_box())['height']<=60
    await click('#life-health-summary')
    await find('#life-health-detail').wait_for()
    await click('#life-health-summary')
    await group('manage')
    await click('[data-pocket-route=life]')
    await find('#main-session-history .memory-experience-row').first.wait_for()
    assert not await find('#neural-memory-viewport').is_visible()
    assert not await find('#main-memory-list').is_visible()
    if not readonly:
        await find('#main-session-history-query').fill('海边')
        await shot('memory-recent')
    await click('#pocket-memory-filter')
    assert await find('#memory-kind-options').is_visible()
    await click('#pocket-memory-filter')
    for key,selector in [('long','#main-memory-list'),('state','#life-memory-health-panel'),
                         ('graph','#neural-memory-viewport'),('recent','#main-session-history')]:
        await click('[data-pocket-memory="'+key+'"]')
        await find(selector).wait_for()
        assert await find('[data-pocket-memory="'+key+'"]').get_attribute('aria-pressed')=='true'
        await fits('memory '+key)
        if key=='state':
            await find('#memory-health-capacity-headline').filter(has_text='3000 / 5000').wait_for()
            for w in (320,360,390,820):
                await width(w)
                sizes=await find('.memory-health-grid').first.evaluate('''e=>({cols:getComputedStyle(e).gridTemplateColumns, bars:[...e.querySelectorAll('.memory-health-bar-value')].map(v=>[v.clientWidth,v.scrollWidth,getComputedStyle(v).whiteSpace])})''')
                assert len(sizes['cols'].split())==1,sizes
                assert all(a>=b and wrap=='nowrap' for a,b,wrap in sizes['bars']),sizes
                await fits('health '+str(w))
            await width(390)
            await page.evaluate('window.healthUnavailable=true')
            await click('#memory-health-refresh')
            await find('#memory-health-capacity-subline').filter(has_text='暂不可用').wait_for()
            assert await find('#memory-health-stage-bars .memory-health-bar').count()==0
            await page.evaluate('window.healthUnavailable=false')
            await click('#memory-health-refresh')
            await find('#memory-health-capacity-headline').filter(has_text='3000 / 5000').wait_for()
        if not readonly:
            await shot('view-'+key)
    if not readonly:
        assert await find('#main-session-history-query').input_value()=='海边'
    await group('today')
    await click('.pocket-study')
    await find('.studio-detail').wait_for()
    if not readonly:
        await shot('skills-390')
    await click('#pocket-back')
    await find('.pocket-study').wait_for()
    await page.evaluate('window.mode="error"')
    await click('.pocket-refresh')
    await find('#pocket-content').filter(has_text='暂不可读').wait_for()
    await page.evaluate('window.mode="empty"')
    await page.get_by_role('button',name='重新读取',exact=True).click()
    await find('#pocket-content').filter(has_text='还没有技能课题').wait_for()
    await page.evaluate('window.mode="normal";window.mismatch=true')
    await click('.pocket-refresh')
    await find('#pocket-content').filter(has_text='暂不可读').wait_for()
    assert not await find('.pocket-study').count()
    await page.evaluate('window.mismatch=false;window.waitStudy=true')
    await group('today')
    await page.wait_for_function('!!window.releaseStudy')
    await group('learn')
    await page.evaluate('window.waitStudy=false;window.releaseStudy()')
    await page.wait_for_timeout(80)
    assert not await find('.pocket-study').count()
    if not readonly:
        await shot('learn-390')
    await group('social')
    if not readonly:
        await shot('social-390')
    await group('manage')
    if not readonly:
        await shot('manage-390')
    await click('#pocket-search')
    await find('#settings-finder-input').fill('学习课题')
    await click('.settings-finder-item')
    await find('.studio-detail').wait_for()
    await group('today')
    await click('#desk-color-mode')
    await find('html[data-color-mode=dark]').wait_for()
    await find('.pocket-study').wait_for()
    if not readonly:
        await shot('night-390')
    if readonly:
        assert await page.evaluate('posts.length===0'),await page.evaluate('posts')
        assert await find('#runtime-master').is_disabled()
    await click('#desk-color-mode')
    await click('#desk-appearance-toggle')
    for theme in ['journal','club','grove','sakura','system']:
        await click('#desk-appearance [value="'+theme+'"]')
        assert await find('html').get_attribute('data-theme')==theme
        await fits(theme)
        await click('#desk-color-mode')
        await fits(theme+' dark')
        await click('#desk-color-mode')
    await click('#pocket-toggle')
    await click('#desk-appearance [value=left]')
    await click('#desk-appearance-toggle')
    await click('#pocket-toggle')
    await click('#pocket-toggle')
    await width(320)
    compact=await find('#pocket-toggle').bounding_box()
    drawer=await find('#management-drawer-trigger').bounding_box()
    look=await find('#desk-appearance-toggle').bounding_box()
    assert drawer['x']+drawer['width']<=compact['x']<look['x']
    assert abs(look['y']-drawer['y'])<2 and compact['height']<=look['height']
    await fits('drawer and layout switch')
    await width(390)
    await click('#pocket-toggle')
    await fits('left')
    if not readonly:
        await group('manage')
        await click('[data-pocket-route=quotas]')
        field=find('#quota-comment-daily')
        await field.wait_for()
        await page.wait_for_timeout(200)
        await field.focus()
        await field.fill('73')
        await find('#settings-save-hint').wait_for()
        await group('today')
        assert await find('#panel-quotas').is_visible()
        await click('#pocket-toggle')
        assert await field.input_value()=='73'
        await click('#pocket-toggle')
        assert await field.input_value()=='73'
        await page.reload()
        await find('#life-now-title').filter(has_text='正在看海').wait_for(state='attached')
        await find('html[data-pocket]').wait_for()
    for w in ([390] if readonly else [320,390,820]):
        await width(w)
        await group('manage')
        tabs=await find('[data-pocket-route]').evaluate_all('els=>els.map(b=>b.dataset.pocketRoute)')
        assert len(set(tabs))==len(tabs)==25,tabs
        for tab in tabs:
            await click('[data-pocket-route="'+tab+'"]')
            await find('#panel-'+tab).wait_for(state='visible')
            await page.wait_for_timeout(110)
            await fits((w,tab))
            assert await find('#panel-'+tab+' .acceptance-page-header:visible').count()==1,(w,tab)
            if tab=='plans':
                assert not await find('#life-attention-changes').evaluate('el=>el.open')
                await click('#life-attention-changes summary')
                assert await find('#life-attention-filter').is_enabled()
                await find('#life-attention-filter').select_option('linked')
                await click('#life-attention-changes summary')
            if tab=='skills':
                await click('[data-filter=all]')
                for selector in ('.studio-track-filters', '.studio-tabs'):
                    assert await find(selector).first.evaluate('''e=>{
                      const items=[...e.children].filter(b=>b.offsetWidth).map(b=>b.getBoundingClientRect());
                      return items.length>0&&items.every((a,i)=>items.slice(i+1).every(b=>
                        a.bottom<=b.top||a.top>=b.bottom||a.right<=b.left||a.left>=b.right))
                    }'''),(w,selector)
            await group('manage')
        print('view-only' if readonly else 'owner',w,len(tabs),flush=True)
    await group('today')
    await click('#pocket-toggle')
    assert not await find('#pocket-dock').is_visible()
    await click('#pocket-toggle')
    await page.reload()
    await find('#pocket-toggle').wait_for()
    await find('html[data-pocket]').wait_for()
    await width(1040)
    assert not await find('#pocket-toggle').is_visible()
    await width(390)
    await find('html[data-pocket]').wait_for()
    await width(1440)
    assert not await find('html[data-pocket]').count()
    if not readonly:
        await width(360)
        await page.goto(base['ORIGIN']+'/manage?inside=1&repair=1')
        await find('#fs-warning-title').filter(has_text='文字模型待核对').wait_for()
        await click('#pocket-toggle')
        await click('#desk-appearance-toggle')
        await click('#desk-appearance [value=left]')
        await click('#desk-appearance-toggle')
        await page.evaluate("document.documentElement.style.setProperty('--management-safe-top','76px')")
        await click('#pocket-toggle')
        await find('html[data-pocket]').wait_for()
        await find('.manage-return-bar').wait_for()
        await find('#fs-warning-text').filter(has_text='旧回执不匹配').wait_for()
        header=await find('#desk-appearance-controls').bounding_box()
        warning=await find('#fs-warning').bounding_box()
        return_bar=await find('.manage-return-bar').bounding_box()
        assert return_bar['y']>=76 and header['y']>=76,(return_bar,header)
        assert header['y']+header['height']<=warning['y'],(header,warning)
        await shot('repair-360')
        await click('#fs-warning-open')
        await find('#panel-firststart').wait_for()
        await find('#fs-headless-state').filter(has_text='旧回执不匹配').wait_for()
        await fits('repair')
    await page.add_init_script('window.localOnly=true')
    await width(390)
    await page.goto(base['ORIGIN']+'/manage?tab=home')
    await find('#panel-home').wait_for(state='visible')
    await group('today')
    await find('.pocket-study').wait_for()
    assert not await find('[data-pocket-section=social]').is_visible()
    assert not await find('#shared-life-banner').is_visible()
    await group('manage')
    assert not await find('[data-pocket-route=dm],[data-pocket-route=bili],[data-pocket-route=life-agent]').count()
    assert await find('[data-pocket-route=skills]').is_visible()
    assert not errors,errors
    if readonly:
        assert await page.evaluate('posts.length===0')
    await page.close()

async def main(args):
    async with base['async_playwright']() as pw:
        browser=await pw.chromium.launch(executable_path=args.browser,ignore_default_args=['--hide-scrollbars'])
        try:
            await check(browser,args)
            await check(browser,args,True)
        finally:
            await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--browser')
    parser.add_argument('--screens',type=Path)
    asyncio.run(main(parser.parse_args()))
