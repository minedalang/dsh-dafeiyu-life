"""Browser regression for the production onboarding and management tour scripts.
Only isolated fixture responses; unknown requests fail closed. No real writes.
"""
import argparse
import asyncio
from pathlib import Path
import runpy

pocket = runpy.run_path(str(Path(__file__).with_name('check-management-pocket.py')))
base, fixture = pocket['base'], pocket['fixture']
FULL = ['life-behavior-title','life-plan-hub','skill-learning-panel','cognition-guide-head',
        'neural-memory-viewport','life-memory-health-panel','headless-model-sync-panel',
        'fs-owner-uid-section','fs-choices-stage']
LOCAL = ['local-life-plans','skill-learning-panel','cognition-guide-head',
         'neural-memory-viewport','life-memory-health-panel','headless-model-sync-panel']

async def check(browser, args, width, mobile, local=False, dark=False, height=844):
    origin=args.origin or base['ORIGIN']
    page = await browser.new_page(viewport={'width':width,'height':height},reduced_motion='reduce',service_workers='block')
    page.set_default_timeout(5000)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    async def intercept(route):
        path=route.request.url.split('?')[0].removeprefix(origin)
        if path not in base['ASSETS']:
            return await route.abort()
        if args.origin: return await route.continue_()
        mime,name=base['ASSETS'][path]
        await route.fulfill(content_type=mime,body=(base['ROOT']/'lib'/name).read_bytes())
    await page.route('**/*',intercept)
    await page.add_init_script(fixture + ('\nwindow.localOnly=true;' if local else ''))
    f=page.locator
    async def click(sel): await f(sel).first.click()
    label=f'{width}x{height}-{"pocket" if mobile else "classic"}-{"local" if local else "full"}-{"dark" if dark else "light"}'
    await page.goto(origin+'/manage?tab=firststart&inside=1')
    await f('#setup-tour-replay').wait_for()
    if width<1040:
        await f('html[data-pocket]').wait_for()
        if not mobile: await click('#pocket-toggle')
    if mobile:
        await click('[data-pocket-section=manage]')
        await click('[data-pocket-route=firststart]')
    if dark: await click('#desk-color-mode')
    await click('#setup-tour-replay')
    visited=[]
    for _ in range(10):
        await f('#setup-tour[data-phase=arrived] #setup-tour-next:enabled').wait_for()
        target=f('.setup-tour-highlight')
        assert await target.count()==1
        anchor=await target.get_attribute('id')
        if not anchor: anchor='life-behavior-title'
        visited.append(anchor)
        assert await target.is_visible(),anchor
        if not args.baseline:
            expected=LOCAL if local else FULL
            assert await f('#setup-tour-count').inner_text()==f'{len(visited)} / {len(expected)}'
            if mobile and anchor in ['neural-memory-viewport','life-memory-health-panel']:
                view='graph' if anchor=='neural-memory-viewport' else 'state'
                assert await f('#panel-life').get_attribute('data-memory-view')==view
                assert await f(f'[data-pocket-memory={view}]').get_attribute('aria-pressed')=='true'
                assert await f('[data-setup-tour-demo]').count()==1
            if mobile: assert not await f('#pocket-dock').is_visible()
            controls=await f('#setup-tour-next').bounding_box()
            assert (not mobile or width>620 or controls['height']>=44) and controls['y']+controls['height']<=height+1,(label,controls)
            assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')

        if args.screens:
            await page.screenshot(path=args.screens/(label+'-'+str(len(visited))+'.png'),animations='disabled')
        last=await f('#setup-tour-next').inner_text()=='完成导览'
        await click('#setup-tour-next')
        if last: break
    await f('#setup-tour').wait_for(state='hidden')
    assert not await f('.setup-tour-highlight,[data-setup-tour-demo]').count()
    assert await f('#management-shell').evaluate('(e)=>!e.inert')
    assert not errors,errors
    print(label,visited,flush=True)
    if not args.baseline:
        expected=LOCAL if local else FULL
        assert visited==expected,(label,visited,expected)
        assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        assert not any(p!='/management-appearance' for p in await page.evaluate('posts'))
    # Replay only through ordinary UI; Escape must clean the inert shell and sample content.
    if not args.baseline and mobile:
        await click('[data-pocket-section=manage]')
        await click('[data-pocket-route=firststart]')
        await click('#setup-tour-replay')
        await f('#setup-tour[data-phase=arrived]').wait_for()
        await page.keyboard.press('Escape')
        await f('#setup-tour').wait_for(state='hidden')
        assert await f('#management-shell').evaluate('(e)=>!e.inert')
        assert not await f('.setup-tour-highlight,[data-setup-tour-demo]').count()
        assert await f('#pocket-dock').is_visible()
    await page.close()

async def wizard(browser,args,local,width):
    origin=args.origin or base['ORIGIN']
    page=await browser.new_page(viewport={'width':width,'height':844},reduced_motion='reduce',service_workers='block')
    page.set_default_timeout(6500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    async def intercept(route):
        path=route.request.url.split('?')[0].removeprefix(origin)
        if path not in base['ASSETS']: return await route.abort()
        if args.origin: return await route.continue_()
        mime,name=base['ASSETS'][path]
        body=(base['ROOT']/'lib'/name).read_bytes()
        if path=='/manage' and 'guidePreview=1' in route.request.url:
            body=body.replace(b'<html ',b'<html data-guide-preview="1" ',1)
        return await route.fulfill(content_type=mime,body=body)
    await page.route('**/*',intercept)
    f=page.locator
    # Explicit preview routes use the actual wizard but cannot execute writes.
    await page.goto(origin+'/manage?guidePreview=1')
    await f('#fs-wizard-page[data-stage=platform]').wait_for()
    await f('#fs-wizard-content button').nth(1 if local else 0).click()
    await f('#fs-wizard-page[data-stage=profile]').wait_for()
    await f('[data-overall-choice=natural]').click()
    stages=['platform','profile']
    expected=['session','embedding','review','finish'] if local else ['runtime','account','model','session','embedding','vision','voice','review','finish']
    for stage in expected:
        await f('#fs-wizard-page[data-stage='+stage+']').wait_for()
        stages.append(stage)
        if stage=='embedding' and await f('html').get_attribute('data-dshm-local-management')=='1':
            assert '鸿蒙' in await f('#fs-guide-next-detail').inner_text()
            assert 'GPU 优先' not in await f('#quick-embedding-section').inner_text()
        assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth'),stage
        if args.screens and stage in ('session','embedding','finish'):
            await page.screenshot(path=args.screens/(f'wizard-{width}-{"local" if local else "full"}-{stage}.png'),animations='disabled')
        if stage=='session':
            await f('#fs-wizard-back').click()
            await f('#fs-wizard-page[data-stage='+('profile' if local else 'model')+']').wait_for()
            if local: await f('[data-overall-choice=natural]').click()
            else: await f('#fs-wizard-continue').click()
            await f('#fs-wizard-page[data-stage=session]').wait_for()
        if stage!='finish':
            await f('#fs-wizard-continue').click()
    assert not errors,errors
    print('wizard preview',width,stages,flush=True)
    await page.close()

async def initial_toggle(browser,args):
    origin=args.origin or base['ORIGIN']
    page=await browser.new_page(viewport={'width':390,'height':844},reduced_motion='reduce',service_workers='block')
    page.set_default_timeout(6500)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    async def intercept(route):
        path=route.request.url.split('?')[0].removeprefix(origin)
        if path not in base['ASSETS']: return await route.abort()
        if args.origin: return await route.continue_()
        mime,name=base['ASSETS'][path]
        return await route.fulfill(content_type=mime,body=(base['ROOT']/'lib'/name).read_bytes())
    await page.route('**/*',intercept)
    await page.add_init_script(fixture+"""
const prior=window.fetch;
window.fetch=async(url,opts={})=>{
 const path=String(url).split('?')[0].split('/api/bili-duty').pop();
 if(path==='/onboarding/status')return new Response(JSON.stringify({...sample,guideRequired:true,platformChoiceAvailable:true,guidePlatformChoice:null,completed:false,welcomeCompleted:false,capabilities:{...caps,revision:1}}),{status:200,headers:{'content-type':'application/json'}});
 return prior(url,opts);
};
""")
    f=page.locator
    await page.goto(origin+'/manage?tab=firststart')
    await f('#fs-wizard-page[data-stage=platform]').wait_for()
    for _ in range(2):
        await f('#pocket-toggle').click()
        await f('#fs-wizard-page[data-stage=platform]').wait_for()
        assert await f('#fs-wizard-content button').first.is_visible()
        assert not await f('#pocket-dock').is_visible()
        assert not await f('#setup-tour').is_visible()
        assert await page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    assert not await page.evaluate('posts.length')
    assert not errors,errors
    print('initial guide: mode toggle preserves platform step, no writes',flush=True)
    await page.close()

async def main(args):
    async with base['async_playwright']() as pw:
        browser=await pw.chromium.launch(executable_path=args.browser,ignore_default_args=['--hide-scrollbars'])
        try:
            if args.scenario in ('all','tour','mobile-tour'):
                cases=[(390,True,False,False),(390,True,True,True)]
                if args.scenario!='mobile-tour':
                    cases=[(1440,False,False,False),(390,False,False,False)]+cases
                    if not args.baseline: cases += [(320,True,False,True),(820,True,False,False)]
                for width,mobile,local,dark in cases:
                    await check(browser,args,width,mobile,local,dark)
            if not args.baseline and args.scenario in ('all','wizard'):
                for width,local in [(1440,False),(390,False),(390,True)]:
                    await wizard(browser,args,local,width)
                await initial_toggle(browser,args)
        finally: await browser.close()
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('--browser',required=True)
    parser.add_argument('--screens',type=Path)
    parser.add_argument('--baseline',action='store_true')
    parser.add_argument('--scenario',choices=['all','tour','mobile-tour','wizard'],default='all')
    parser.add_argument('--origin',help='Optional isolated production /api/bili-duty route (not a live user host)')
    asyncio.run(main(parser.parse_args()))
