# Offline Chromium check for the actual management console. No real account, network or writes.
# python tools/preview-system-status.py /tmp/status-preview
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import os, sys, time, json, subprocess
root = Path(__file__).resolve().parents[1] / 'lib'
out = Path(sys.argv[1] if len(sys.argv)>1 else '/tmp/status-preview'); out.mkdir(parents=True,exist_ok=True)
now=int(time.time()*1000)
cap={k:True for k in ['platform','autonomous','persona','automaticMemory','bridge']}
base={'ok':True,'localMemoryReady':True,'requiredReady':True,'welcomeCompleted':True,'completed':True,'welcomeSeen':True,'guideRequired':False,'runtimeReady':True,'capabilities':{'ok':True,'available':True,'restartRequired':False,'active':cap,'requested':cap}}
status={'ok':True,'at':now,'pluginBuild':{'version':'2.8.7-dev.5','fingerprint':'0'*64,'observedAt':now},'life':{'running':True,'nextDecisionReason':'model-retry','nextDecisionAt':now+60000},'health':{'state':'degraded','issues':[{'title':'离线测试：模型暂不可用'}]},'bridge':{'live':True,'bound':True},'platform':{'enabled':True,'ready':True},'resources':{'cpu':17,'ram':{'used':8*2**30,'total':16*2**30}},'runtime':{'requested':'auto','effective':'auto'},'models':{'embedding':{'state':'ready','name':'Qwen3-Embedding','enabled':True,'indexReady':True}},'backup':{'enabled':False}}
rows=[{'time':now,'level':'error','category':'model','message':'离线测试：模型暂不可用','source':'fixture','detail':'合成事件，非真实运行日志。'},{'time':now-60000,'level':'info','category':'memory','message':'离线测试：语义索引就绪','source':'fixture'}]
# Exercise the real log classifier and the existing count renderer together.
receipt=json.loads(subprocess.check_output(['node','--input-type=module','-e',"import {classifyRuntimeLine} from './lib/runtime-log-view.mjs'; console.log(JSON.stringify(classifyRuntimeLine('主 Session 当前轮次经历未完整受理：experience-not-admitted；受理 2 条（已知重复 0 条），确认保存 2 条，等待补偿 0 条，未确认保存 0 条，明确未写入 1 条',{source:'fixture'})))"],cwd=root.parent,text=True))
rows.append({**receipt,'time':now-30000})
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM','/usr/bin/chromium'),args=['--no-sandbox'])
    for theme,width,height in [('light',1440,1050),('dark',1440,1050),('light',390,844),('dark',390,844)]:
        page=browser.new_page(viewport={'width':width,'height':height},color_scheme=theme,device_scale_factor=1)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.route('**/*',lambda r:r.abort())
        page.goto('about:blank');page.set_content((root/'management-console.html').read_text().replace('<script defer src="/api/bili-duty/manage.js"></script>',''))
        page.evaluate("""d=>{const store=new Map([['dsh.management.favoriteTabs.v2','["reports"]']]);Object.defineProperty(window,'localStorage',{value:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});window.__writes=[];window.__kind='data';window.EventSource=undefined;window.fetch=async(url,opts={})=>{const path=String(url).split('?')[0];let data={ok:false,error:'离线夹具未覆盖'},status=503;if(opts.method&&opts.method!=='GET'){window.__writes.push(path)}else if(path.endsWith('/onboarding/status')){data=d.base;status=200}else if(path.endsWith('/runtime-status')){data=d.status;status=200}else if(path.endsWith('/runtime-logs')&&window.__kind!=='error'){const rows=window.__kind==='empty'?[]:d.rows.filter(x=>!String(url).includes('level=error')||x.level==='error');data={ok:true,format:'runtime-log-summary/v2',rawIncluded:false,rows,matched:rows.length,errors:rows.filter(x=>x.level==='error').length,omitted:0,coverage:[]};status=200}return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}})}}""",{'base':base,'status':status,'rows':rows})
        page.add_script_tag(content=(root/'management-console.js').read_text());page.wait_for_timeout(600)
        favorite=page.locator('[data-favorite-tab="reports"]');expect(favorite).to_have_text('系统状态与日志');favorite.click()
        expect(page.locator('#panel-reports')).to_be_visible();expect(page.locator('#plugin-status h2')).to_have_text('系统状态与日志');expect(page.locator('[data-tab="reports"]')).to_have_text('系统状态与日志');expect(page.locator('[data-tab="reports"]')).to_have_attribute('aria-selected','true');expect(page.locator('#report-content')).to_contain_text('离线测试：语义索引就绪');expect(page.locator('#plugin-life-detail')).to_contain_text('等待模型退避结束')
        expect(page.locator('#report-content')).to_contain_text('明确未写入 1');expect(page.locator('#report-content')).to_contain_text('确认保存 2')
        # Selected favorite must remain legible while hovered (desktop mouse).
        favorite.hover();colors=favorite.evaluate("e=>[getComputedStyle(e).color,getComputedStyle(e).backgroundColor]")
        assert colors[0]!=colors[1],colors
        # The selected background must not be replaced by the ordinary hover surface.
        hovered=favorite.evaluate("e=>getComputedStyle(e).backgroundColor");page.mouse.move(0,0);normal=favorite.evaluate("e=>getComputedStyle(e).backgroundColor");assert hovered==normal,(hovered,normal)
        page.evaluate('window.scrollTo(0,0)');page.screenshot(path=str(out/f'status-{theme}-{width}.png'),full_page=True,animations='disabled')
        if width==390:expect(page.locator('#management-nav-current')).to_have_text('系统状态与日志')
        page.locator('#report-level').select_option('error');expect(page.locator('.runtime-log-event')).to_have_count(1)
        page.evaluate("window.__kind='empty'");page.locator('#report-load').focus();page.locator('#report-load').press('Enter');expect(page.locator('#report-content')).to_contain_text('当前日志范围内没有匹配事件')
        page.evaluate("window.__kind='error'");page.locator('#report-load').click();expect(page.locator('#report-meta')).to_contain_text('日志读取失败')
        assert not errors,errors;assert not page.evaluate('window.__writes'),page.evaluate('window.__writes')
        print(theme,width,'navigation, favorite, status, log filter, refresh, empty, error PASS',flush=True);page.close()
    browser.close()
