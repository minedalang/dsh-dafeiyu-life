"""Offline mixed research/skill navigation. No external requests or real account data."""
import argparse
import asyncio
import runpy
from pathlib import Path
from playwright.async_api import async_playwright

p = Path(__file__).resolve().parents[1]
d = runpy.run_path(str(p/'tools/check-management-appearance.py'))
js=d['FIXTURE'].replace("id:'demo',text:", "id:'demo',ref:'aaaaaaaaaaaaaaaa',text:").replace("return json({ok:true,accountReady:true,", """return json({ok:true,accountReady:true,researchProjects:research,
""").replace("retainedThoughts:empty?[]:[row]","retainedThoughts:empty?[]:[row,{...row,id:'demo2',ref:'bbbbbbbbbbbbbbbb',text:'想知道鲸鱼怎样辨认迁徙路线。'},{...row,id:'demo3',ref:'cccccccccccccccc',text:'想试试不同角度的奶蛙速写。'}],unclassifiedCount:1").replace("projects:window.mode==='empty'?[]:[project]","projects:[...research.slice().reverse().filter(r=>r.id!==window.removed),project,{...project,id:15,title:'旧的画法练习',learningTrack:undefined}]").replace("if(b.op==='shareMethod')", """if(b.op==='studyHistory'&&b.id===14){
     const first={id:14,number:1,at:now-90000000,event:'learn',activity:{number:1,attempt:true,first:true,attempts:1,outcome:'recorded'},
       step:{at:now-90000000,note:'先记录第一版轮廓',next:'调整眼睛',citation:{type:'subtitle',bvid:'BV1abc234567',title:'轮廓练习原资料',excerpt:'第二分P的原始节选',cid:'52',part:2,timeAnchorMs:[1250,2500]}}};
     const rows=b.before===2?[{...first,id:window.wrongTopic?40:14}]:[
       {id:14,number:3,at:now,event:'learn',activity:{number:3,attempt:true,attempts:2,outcome:'recorded'},step:{at:now,note:'换成椭圆轮廓',revisionOf:1,next:'尝试侧面'}},
       {id:14,number:2,at:now-50000,event:'resume',activity:{number:2,attempt:false,attempts:1,outcome:'none'}},first];
     return json({ok:true,localLifePlansRevision:'offline',revision:10,rows})
   }
   if(b.op==='studyHistory')return json({ok:true,localLifePlansRevision:'offline',revision:10,rows:[{...research.find(r=>r.id===b.id),event:'suggest',number:1,activity:{number:1,first:true,attempt:false,attempts:0,checks:0,outcome:'none'}}]});
   if(b.op==='shareMethod')""")+"""
const research=['鲸鱼的季节迁徙','理解逻辑门如何组成计算','理解红石运算中的信息流','理解红石计算器中的数值运算','理解红石运算中的信息传递','理解编码与译码的可逆条件'].map((title,i)=>({id:40+i,title,learningTrack:'research',goal:i?'弄清信号在元件之间如何传递。':'了解不同种类的鲸鱼是否都会迁徙。',at:now+i,sourceCount:0,frameCount:i===1?1:0,candidateCount:i===1?1:0,number:1,stage:'已有兴趣',origin:'self',status:'active',sources:[],next:'查阅公开资料',attempts:0,methodChannels:[]}));
"""


async def main(args):
    async with async_playwright() as pw:
        b=await pw.chromium.launch(executable_path=args.browser)
        for w,h in [(1440,900),(390,844)]:
            page=await b.new_page(viewport={'width':w,'height':h},reduced_motion='reduce',service_workers='block')
            page.set_default_timeout(5000)
            errs=[]
            page.on('pageerror',lambda e:errs.append(str(e)))
            async def route(r):
                path=r.request.url.split('?')[0].removeprefix(d['ORIGIN'])
                if path not in d['ASSETS']:return await r.abort()
                mime,f=d['ASSETS'][path];await r.fulfill(content_type=mime,body=(p/'lib'/f).read_bytes())
            await page.route('**/*',route);await page.add_init_script(js)
            async def snap(name):
                await page.wait_for_timeout(220)
                if args.screens:
                    args.screens.mkdir(exist_ok=True, parents=True)
                    await page.screenshot(path=args.screens/f'{name}-{w}.png')
                sizes=await page.evaluate('[innerWidth,document.documentElement.scrollWidth]')
                print(w,name,sizes,errs,flush=True);assert sizes[0]==sizes[1] and not errs
            await page.goto(d['ORIGIN']+'/manage?tab=plans')
            await page.locator('#life-plan-hub-grid article').first.wait_for()
            assert await page.locator('#life-plan-hub-grid article').count()==3
            assert await page.locator('#life-flow-thoughts').inner_text()=='3 条'
            assert await page.locator('#life-flow-research').inner_text()=='6 条'
            assert await page.locator('#life-plan-hub-total').inner_text()=='自主想法 · 3 条'
            await page.locator('.plans-heading').evaluate('e=>window.scrollTo(0,scrollY+e.getBoundingClientRect().top-124)')
            assert await page.locator('[data-life-plan-overview=research] .life-plan-overview-lead').is_visible()
            await snap('thoughts-light')
            await page.evaluate("document.documentElement.dataset.colorMode='dark'")
            await snap('thoughts-dark')
            assert await page.locator('[data-life-plan-overview=thought] .life-plan-overview-count').evaluate('e=>getComputedStyle(e).color===getComputedStyle(document.querySelector("#life-flow-research")).color')
            await page.evaluate("document.documentElement.dataset.colorMode='light'")
            assert await page.locator('[data-life-plan-overview=thought] .life-plan-overview-count').evaluate('e=>getComputedStyle(e).color===getComputedStyle(document.querySelector("#life-flow-research")).color')
            await page.locator('[data-life-plan-filter=current]').click()
            assert await page.locator('#life-plan-hub-total').inner_text()=='全部活动 · 9 条'
            assert await page.locator('#life-plan-hub-grid article').count()==9
            await page.locator('[data-life-plan-filter=thought]').click()
            await page.get_by_text('建立研究课题',exact=True).first.click()
            await page.get_by_text('从长期想法建立研究课题？',exact=True).wait_for()
            await snap('idea')
            await page.keyboard.press('Escape')
            await page.locator('[data-life-plan-filter=research]').click()
            assert await page.locator('#life-plan-hub-grid article').count()==6
            assert await page.locator('#life-plan-hub-total').inner_text()=='研究课题 · 6 条'
            await page.locator('.plans-heading').evaluate('e=>window.scrollTo(0,scrollY+e.getBoundingClientRect().top-124)')
            await snap('research-overview')
            card=page.locator('#life-plan-hub-grid article').filter(has_text='鲸鱼').first
            await card.evaluate('e=>e.scrollIntoView({block:"center"})')
            await snap('plans')
            await card.get_by_text('查看研究历程',exact=True).click()
            await page.locator('.studio-detail h3').wait_for()
            print('selected',await page.locator('.studio-detail h3').inner_text(),await page.locator('.studio-content').get_attribute('data-page'))
            await page.locator('.studio-detail').evaluate('e=>e.scrollIntoView({block:"start"})')
            await page.locator('.study-activity-receipt').first.wait_for()
            assert '课题开始' in await page.locator('.study-activity-receipt').first.inner_text()
            await snap('history')
            assert '鲸鱼' in await page.locator('.studio-detail h3').inner_text()
            await page.locator('.study-history strong').first.wait_for()
            await page.locator('[data-filter=skill]').click()
            assert '奶蛙' in await page.locator('.studio-detail h3').inner_text()
            await page.locator('.studio-detail').evaluate('e=>e.scrollIntoView({block:"start"})')
            await snap('skill')
            await page.locator('.studio-tabs [data-section=history]').click()
            prior=page.locator('.study-prior')
            await prior.locator('summary').first.click()
            await prior.get_by_text('跨日复练',exact=False).wait_for()
            assert '先记录第一版轮廓' in await prior.inner_text()
            assert (await prior.locator('a').get_attribute('href')).endswith('/BV1abc234567?p=2&t=1')
            await prior.locator('details').get_by_text('本次引用 · 轮廓练习原资料',exact=True).click()
            assert 'CID 52' in await prior.inner_text()
            assert '1.250–2.500' in await prior.inner_text()
            await prior.evaluate('e=>e.scrollIntoView({block:"center"})')
            await snap('prior')
            await prior.locator('summary').first.click()
            await page.evaluate('window.wrongTopic=true')
            await prior.locator('summary').first.click()
            await prior.get_by_text('无法核对这条原始尝试',exact=False).wait_for()
            assert '先记录第一版轮廓' not in await prior.inner_text()
            await page.get_by_text('＋ 提学习建议',exact=True).click()
            assert await page.locator('dialog[open] select[aria-label="课题轨道"]').input_value()==''
            await page.locator('dialog[open] select[aria-label="课题轨道"]').select_option('research')
            await snap('editor')
            await page.keyboard.press('Escape')
            await page.goto(d['ORIGIN']+'/manage?tab=plans')
            await page.locator('#plans-unclassified').click()
            await page.locator('.studio-detail h3').wait_for()
            assert await page.locator('.studio-detail h3').inner_text()=='旧的画法练习'
            settings=page.locator('.studio-detail .studio-topic-settings')
            if not await settings.evaluate('el=>el.open'):
                await settings.locator('summary').first.click()
            assert await page.get_by_text('确认为技能轨道',exact=True).is_visible()
            await snap('unclassified')
            await page.get_by_text('确认为技能轨道',exact=True).click()
            await page.get_by_text('把这个课题升级为技能？',exact=True).wait_for()
            await page.keyboard.press('Escape')
            await page.goto(d['ORIGIN']+'/manage?tab=plans&removed=40')
            await page.locator('#life-plan-hub-grid article').first.wait_for()
            await page.evaluate("window.removed=40")
            await page.locator('[data-life-plan-filter=research]').click()
            await page.locator('#life-plan-hub-grid article').filter(has_text='鲸鱼').first.get_by_text('查看研究历程',exact=True).click()
            await page.get_by_text('原课题暂不可用', exact=True).wait_for()
            assert not await page.locator('.studio-detail h3').count()
            await snap('missing')
            await page.close()
        await b.close()
if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--browser')
    parser.add_argument('--screens', type=Path)
    asyncio.run(main(parser.parse_args()))
