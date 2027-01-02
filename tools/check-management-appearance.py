"""Optional offline Chromium check. All requests are intercepted, unknown APIs fail closed."""
import argparse
import asyncio
from pathlib import Path
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
ASSETS = {
    '/manage': ('text/html', 'management-console.html'),
    '/manage.js': ('application/javascript', 'management-console.js'),
    '/life-character.png': ('image/png', 'assets/deepseek-girl-front.png'),
}
ORIGIN = 'https://fixture.invalid/api/bili-duty'
FIXTURE = """
window.EventSource=undefined;
window.changes=[];
window.mode='normal';
window.cultureMode='full';
const active={platform:true,autonomous:true,persona:true,automaticMemory:true,bridge:true};
const caps={ok:true,available:true,restartRequired:false,active,requested:active};
const now=Date.now();
const sample={ok:true,localMemoryReady:true,requiredReady:true,welcomeCompleted:true,completed:true,
 welcomeSeen:true,guideRequired:false,runtimeReady:true,capabilities:caps,platformReady:true,platformSkillLearningRevision:'offline'};
const control={ok:true,ready:true,localReady:true,masterEnabled:true,lifeEnabled:true,lifeReady:true,lifeRunning:true,
 lifeMode:'active',repliesEnabled:true,repliesReady:true,visionEnabled:true,visionAvailable:true,revision:1};
const step={at:now,note:'练习观察姿态',method:'先画轮廓，再调整翅膀的弧度。',review:'还可以再试',next:'换个角度'};
const task={id:701,learningTrack:'skill',title:'学习绘制纸鹤',goal:'练习折线比例和姿态',number:3,at:now,methodChannels:[],methodShareable:true,
 step,status:'active',origin:'owner',sources:[],unidentified:[1,2].map(subject=>({subject,frame:1,features:'观察对象 '+subject,doubt:'待确认',count:1}))};
window.fetch=async(url,opts={})=>{
 const path=String(url).split('?')[0].split('/api/bili-duty').pop();
 const json=(x,status=200)=>new Response(JSON.stringify(x),{status,headers:{'content-type':'application/json'}});
 const error=()=>json({ok:false,error:'离线检查，接口不可用'},503);
 if(path==='/owner-todos'||path==='/owner-todos/page')return json({ok:true,items:[]});
 if(path==='/life-opportunities'){
   const row={id:'demo',text:'雨刚停，我想听听屋檐和树叶上的水滴有什么不同。',createdAt:now-500000,updatedAt:now-250000,
     outcomes:[{at:now-150000,action:'inspect_exploration',receipts:[{type:'action-result',result:'verified-metadata',at:now-140000}]},
       {at:now-400000,action:'search_public_topic',receipts:[{type:'execution-result',result:'verified-search-results',at:now-398000}]}]};
   if(window.planMode==='error')return error();
   const empty=window.planMode==='empty';
   return json({ok:true,accountReady:true,outcomeCoverage:'partial',retainedThoughts:empty?[]:[row],intentions:[],opportunities:[],
     sharedBiliLinksHistory:empty?[]:[{kind:'video',source:'public-discovery-content',id:'abc',publicOrigin:'home-discovery',at:now-200000,status:'pending',title:'山林里的雨声'}],
     recentReadMetadata:empty?[]:[{scope:'video-metadata-only',bvid:'BV1234567890',title:'屋檐下的水滴',at:now-110000}]});
 }
 if(path==='/local-skill-learning'){
   if(window.mode==='error')return error();
   const b=opts.body?JSON.parse(opts.body):{};
   if(b.op==='shareMethod'){
     window.changes.push(b);
     task.methodChannels=b.enabled?[b.channel]:[];
   }else if(b.op==='forgetSighting'){
     window.changes.push(b);
     task.unidentified=task.unidentified.filter(x=>x.subject!==b.subject);
   }else if(b.op)return error();
   const project=window.mode==='picture'?{...task,fromSession:true,step:undefined,decision:{choice:'pending'},
     methodShareable:false,ownerPicture:{},unidentified:[]}:task;
   return json({ok:true,revision:10+window.changes.length,localLifePlansRevision:'offline',active:true,works:[],
     study:{enabled:true,workspaceReady:true,inbox:true,sessionImages:true,bili:true,archive:true,visualRecognition:true,subjects:true,projects:window.mode==='empty'?[]:[project]}});
 }
 if(opts.method&&opts.method!=='GET')return error();
 if(path==='/onboarding/status')return json(sample);
 if(path==='/config')return json({ok:true,config:{masterEnabled:true,mainSessionId:'example',autonomousPlannerEnabled:true}});
 if(path==='/runtime-controls')return json(control);
 if(path==='/live-activity')return json({ok:true,active:[{title:'正在看海',detail:'观察水面',since:now}],recent:[]});
 if(path==='/meme-memory')return json({ok:true,entries:[],matched:0,total:0,counts:{}});
 if(path==='/meme-learning'){
   if(window.cultureMode==='error')return error();
   const status={ok:true,pending:274,groupCount:248,eligibleCount:4,eligibleObservationCount:22,pendingTitleHints:[],
     lastReview:{offered:22,proposed:2,validated:1,reviewed:3,created:0}};
   if(window.cultureMode!=='legacy')Object.assign(status,{capacity:{used:300,limit:300,remaining:0},paged:true,available:574,parked:300});
   return json(status);
 }
 if(path==='/emotion-state')return json({ok:true,state:{enabled:true,layers:{status:'current',longTermMood:22,feelings:[{mood:'curious',intensity:65}]}}});
 return error();
};
"""

async def main(args):
    errors = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=args.browser,ignore_default_args=['--hide-scrollbars'])
        page = await browser.new_page(viewport={'width':1440,'height':940},reduced_motion='reduce',service_workers='block')
        page.set_default_timeout(3500)
        page.on('pageerror',lambda error: errors.append(str(error)))

        async def intercept(route):
            path = route.request.url.split('?')[0].removeprefix(ORIGIN)
            if path not in ASSETS:
                return await route.abort()
            mime, filename = ASSETS[path]
            await route.fulfill(content_type=mime,body=(ROOT/'lib'/filename).read_bytes())

        await page.route('**/*',intercept)
        await page.add_init_script(FIXTURE)
        await page.goto(ORIGIN+'/manage?tab=skills')
        await page.locator('.studio-detail').wait_for()
        find = page.locator
        async def choose(value):
            button = find('#desk-appearance [value="'+value+'"]')
            if not await button.is_visible():
                await find('#desk-appearance-toggle').click()
            await button.press('Enter')
            assert await button.get_attribute('aria-pressed')=='true'

        assert await find('html[data-theme=system][data-placement=top]').count()
        await choose('grove')
        await choose('sakura')
        await find('#desk-nav-mode').click()
        assert await find('html[data-navigation=all]').count()
        assert await find('nav [data-tab]:not([hidden]):visible').count()>5
        await choose('top')
        await page.reload()
        await find('.studio-detail').wait_for()
        assert await find('html[data-theme=sakura][data-navigation=all][data-placement=top]').count()
        assert await page.evaluate('getComputedStyle(document.documentElement).colorScheme')=='light'
        await choose('club')
        assert await page.evaluate('getComputedStyle(document.documentElement).colorScheme')=='light'
        await choose('left')
        await choose('journal')
        async def check_sections(side):
            labels = find('nav.tabs .tab-cluster-label:visible')
            if side:
                assert await labels.count() >= 2
            assert await labels.evaluate_all('''(labels,side)=>labels.every(label=>{
                const rule=getComputedStyle(label,'::after').borderTopStyle;
                const tab=label.parentElement.querySelector('button[data-tab]:not([hidden])');
                return rule!=='dashed'&&(!side||!tab||parseFloat(getComputedStyle(tab).paddingLeft)>
                    parseFloat(getComputedStyle(label).paddingLeft));
            })''',side)
        await check_sections(True)
        async def check_scrollbars():
            # A thumb under the pointer legitimately uses the theme hover color.
            await page.mouse.move(page.viewport_size['width']//2, 8)
            metrics=await page.evaluate('''()=> {
                const root=document.documentElement,nav=document.querySelector('nav.tabs');
                const action=getComputedStyle(root).getPropertyValue('--action').trim();
                if(!action)return false;
                if(CSS.supports('selector(::-webkit-scrollbar)')){
                    const thumb=getComputedStyle(root,'::-webkit-scrollbar-thumb');
                    const navThumb=getComputedStyle(nav,'::-webkit-scrollbar-thumb');
                    const bar=getComputedStyle(root,'::-webkit-scrollbar');
                    const navVisible=nav.getClientRects().length>0&&getComputedStyle(nav).visibility==='visible';
                    const probe=document.createElement('span');
                    document.body.append(probe);
                    const allowed=['--scroll-thumb','--scroll-hover'].map(name=>{
                        probe.style.color=getComputedStyle(root).getPropertyValue(name).trim();
                        return getComputedStyle(probe).color;
                    });
                    probe.remove();
                    return {ok:allowed.includes(thumb.backgroundColor)&&(!navVisible||allowed.includes(navThumb.backgroundColor))&&
                        thumb.backgroundColor!=='rgba(0, 0, 0, 0)'&&
                        thumb.borderTopLeftRadius==='999px'&&bar.width==='10px'&&bar.height==='10px',
                        root:thumb.backgroundColor,nav:navThumb.backgroundColor,allowed,navVisible,bar:[bar.width,bar.height],radius:thumb.borderTopLeftRadius};
                }
                return {ok:getComputedStyle(root).scrollbarColor!=='auto'&&(!nav.getClientRects().length||getComputedStyle(root).scrollbarColor===getComputedStyle(nav).scrollbarColor)};
            }''')
            assert metrics and metrics.get('ok'),metrics
        base={}
        for scheme in ['light','dark']:
            await page.emulate_media(color_scheme='dark' if scheme=='light' else 'light')
            if await page.evaluate('document.documentElement.dataset.colorMode')!=scheme:
                await find('#desk-color-mode').click()
            for theme in ['system','journal','club','grove','sakura']:
                await choose(theme)
                assert await page.evaluate('getComputedStyle(document.documentElement).colorScheme')==scheme
                before=await page.evaluate('getComputedStyle(document.body).backgroundColor')
                await page.emulate_media(color_scheme=scheme)
                assert await page.evaluate('getComputedStyle(document.body).backgroundColor')==before
                await page.emulate_media(color_scheme='dark' if scheme=='light' else 'light')
                padding=await find('#management-shell').evaluate('e=>getComputedStyle(e).paddingInlineStart')
                assert padding=='24px',(theme,padding)
                await check_scrollbars()
                color=await page.evaluate("""()=>{const e=document.createElement('span');e.style.color='var(--scroll-thumb)';
                  document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c}""")
                base[scheme,theme]=color
            assert len({base[scheme,theme] for theme in ['journal','club','grove','sakura']})==4
        assert all(base['light',t]!=base['dark',t] for t in ['system','journal','club','grove','sakura'])
        await find('#desk-color-mode').click()
        await page.emulate_media(color_scheme='light',forced_colors='active')
        assert await page.evaluate("getComputedStyle(document.documentElement).scrollbarColor")== 'auto'
        assert await page.evaluate("!getComputedStyle(document.documentElement).getPropertyValue('--scroll-thumb').trim()")
        await page.emulate_media(color_scheme='light',forced_colors='none')
        await choose('journal')
        # Native scrolling must remain interactive rather than only drawing a thumb.
        await find('nav.tabs').evaluate('e=>e.scrollTop=0')
        await find('nav.tabs').hover()
        await page.mouse.wheel(0,420)
        await page.wait_for_function("document.querySelector('nav.tabs').scrollTop>0")
        await page.evaluate('scrollTo(0,0)')
        await find('nav.tabs').evaluate('e=>e.scrollTop=0')
        await page.mouse.move(1000,700)
        await page.mouse.wheel(0,480)
        await page.wait_for_function('window.scrollY>0')
        await page.evaluate('scrollTo(0,0)')
        await find('.studio-release button').last.click()
        await page.keyboard.press('Escape')
        assert await page.evaluate('changes.length')==0
        await find('.studio-release button').last.click()
        await page.get_by_role('button',name='允许此版用于私信').click()
        await page.get_by_role('button',name='停止私信借用').click()
        assert await page.evaluate('changes.map(b=>[b.channel,b.enabled])')==[['dm',True],['dm',False]]
        await find('.studio-tabs [data-section=records]').click()
        await page.get_by_role('button',name='仅移除这个主体').first.click()
        await page.get_by_role('button',name='移除此主体',exact=True).click()
        await page.wait_for_function('changes.length===3')
        assert await page.evaluate('changes.at(-1).subject')==1
        for mode in ['empty','error','picture','normal']:
            await page.evaluate('(m)=>window.mode=m',mode)
            await find('#skill-learning-refresh').click()
            if mode=='empty':
                await page.get_by_text('还没有学习课题',exact=True).first.wait_for()
            elif mode=='error':
                await find('#skill-learning-status').filter(has_text='离线检查').wait_for()
            elif mode=='picture':
                await find('.studio-tabs [data-section=progress]').click()
                await page.get_by_text('本机参考图 1 张，已有观察记录 0 张 · 暂无练习记录',exact=True).wait_for()
                await page.get_by_role('button',name='查看学习资料',exact=True).click()
                await find('.studio-content[data-page=sources]').wait_for()
                assert await page.evaluate('changes.length')==3
            else:
                await find('.studio-detail').wait_for()

        await find('nav.tabs [data-tab=meme]').click()
        await find('#cognition-culture-tab').click()
        await find('#meme-transition-note > summary').click()
        await find('#culture-progress').filter(has_text='主池 300 条 · 暂存 300 条').wait_for()
        await find('#culture-progress').filter(has_text='可供整理 22 条观察').wait_for()
        assert '线索池待反思：574 条' in await find('#meme-reflection-status').text_content()
        assert '结算 3 条、新建 0 项' in await find('#meme-reflection-status').text_content()
        await page.evaluate("window.cultureMode='legacy'")
        # The refresh button is in a collapsed disclosure.
        await find('#meme-learning-refresh').evaluate("e=>e.closest('details').open=true")
        await find('#meme-learning-refresh').click()
        await page.wait_for_function("""()=>{const t=document.querySelector('#culture-progress').textContent;
          return t.includes('有效观察 274 条')&&!t.includes('主池 300 条')}""")
        await page.evaluate("window.cultureMode='error'")
        await find('#meme-learning-refresh').click()
        await find('#culture-progress').filter(has_text='整理进度暂不可读取').wait_for()
        assert '300' not in await find('#culture-progress').text_content()
        await page.evaluate("window.cultureMode='full'")

        await find('nav.tabs [data-tab=plans]').click()
        await find('#life-flow-materials').filter(has_text='2 条').wait_for()
        cards=find('#life-plan-hub-grid')
        await cards.locator('summary').first.press('Enter')
        for label in ['修订前','动作记录','执行回执','核实了视频资料']:
            assert label in await cards.inner_text(),label
        await find('#plans-search').fill('取得了搜索结果')
        assert await cards.locator('details[open]').count()==1
        await find('#plans-search').fill('')
        await find('[data-life-plan-overview=materials]').click()
        for label in ['已读视频资料','发现候选']:
            assert label in await cards.inner_text(),label
        for mode,expected in [('empty','0 条'),('error','暂不可用')]:
            await page.evaluate('v=>window.planMode=v',mode)
            await find('nav.tabs [data-tab=skills]').click()
            await find('nav.tabs [data-tab=plans]').click()
            await find('#life-flow-materials').filter(has_text=expected).wait_for()
            assert '雨刚停' not in await cards.text_content()
        await page.evaluate("window.planMode='normal'")
        tabs = await find('nav.tabs [data-tab]:not([hidden])').evaluate_all('els=>els.map(b=>b.dataset.tab)')
        assert len(tabs)>0
        for width,theme,placement in [(1440,'journal','left'),(1280,'club','top'),(1040,'system','left'),(390,'system','left'),(390,'journal','top'),(1340,'grove','top'),(1200,'sakura','left'),(390,'sakura','top')]:
            await page.set_viewport_size({'width':width,'height':900})
            # This matrix checks the original drawer/top navigation. New
            # narrow sessions open the mobile layout until explicitly switched.
            if width==390 and placement=='left':
                await page.get_by_role('button',name='原版界面',exact=True).click()
            await choose(theme)
            await choose(placement)
            if width==390:
                if await find('#desk-appearance-toggle').get_attribute('aria-expanded')=='true':
                    await find('#desk-appearance-toggle').click()
                if placement=='left':
                    await find('#management-drawer-trigger').wait_for()
                    await find('#management-drawer-trigger').click()
                    assert await find('#management-drawer-close').evaluate('e=>document.activeElement===e')
                    assert await find('nav.tabs').is_visible()
                    if args.screens: await page.screenshot(path=args.screens/'mobile-left-drawer.png')
                    await page.keyboard.press('Escape')
                    assert not await find('nav.tabs').is_visible()
                    assert await find('#management-drawer-trigger').evaluate('e=>document.activeElement===e')
            for tab in tabs:
                target=find('nav.tabs [data-tab="'+tab+'"]')
                if not await target.is_visible():
                    if width<1040 and placement=='left':
                        await find('#management-drawer-trigger').click()
                    elif width==390:
                        await find('#management-nav-toggle').click()
                    else:
                        index=await target.evaluate("e=>[...document.querySelectorAll('nav.tabs .tab-cluster')].indexOf(e.closest('.tab-cluster'))")
                        await find('[data-desk-section]').nth(index).click()
                await target.click()
                await find('#panel-'+tab).wait_for(state='visible')
                if width<1040 and placement=='left':
                    assert not await find('nav.tabs').is_visible()
                await page.wait_for_timeout(75)
                await check_sections(width>=1040 and placement=='left')
                await check_scrollbars()
                sizes=await page.evaluate("""()=>[document.documentElement.scrollWidth,innerWidth,
                 document.querySelector('nav.tabs').scrollWidth,document.querySelector('nav.tabs').clientWidth]""")
                if sizes[0]>sizes[1]+1 or width>=1040 and sizes[2]>sizes[3]+1:
                    errors.append((width,theme,tab,sizes))
                if args.screens:
                    await page.evaluate('scrollTo(0,0)')
                    await page.screenshot(path=args.screens/f'{theme}-{width}-{tab}.png')
            print(width,theme,placement,len(tabs),flush=True)
        await browser.close()
        if errors:
            raise RuntimeError(errors)

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--browser',help='Optional path to a Chromium executable')
    parser.add_argument('--screens',type=Path,help='Optional screenshot directory outside the repository')
    asyncio.run(main(parser.parse_args()))
