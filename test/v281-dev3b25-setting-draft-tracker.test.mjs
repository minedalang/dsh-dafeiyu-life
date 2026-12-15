import test from 'node:test'
import assert from 'node:assert/strict'
import {createSettingDraftTracker} from './helpers/setting-draft-tracker.mjs'

test('management UI uses the baseline tracker and only captures real user input',async()=>{
 const {readFileSync}=await import('node:fs');const ui=readFileSync('lib/management-console.js','utf8')
 assert.match(ui,/document\.addEventListener\('beforeinput',captureSettingBaseline,true\)/)
 assert.match(ui,/document\.addEventListener\('pointerdown',captureSettingBaseline,true\)/)
 assert.match(ui,/settingDraftTracker\.change\(field,save,panel\)/)
 assert.match(ui,/settingDraftTracker\.saved\(button\)/)
})

test('checkbox toggled away and back to baseline is not dirty',()=>{
 const tracker=createSettingDraftTracker(),field={type:'checkbox',checked:false},save={id:'social-save'}
 tracker.capture(field);field.checked=true;tracker.change(field,save,'social');assert.equal(tracker.has(),true)
 field.checked=false;tracker.change(field,save,'social');assert.equal(tracker.has(),false)
})

test('programmatic hydration without a captured user change does not create a draft',()=>{
 const tracker=createSettingDraftTracker(),field={type:'checkbox',checked:false},save={id:'life-save'}
 field.checked=true;tracker.change(field,save,'life');assert.equal(tracker.has(),false)
})

test('saved value becomes the next baseline and independent groups remain separate',()=>{
 const tracker=createSettingDraftTracker(),a={type:'checkbox',checked:false},b={value:'old'},sa={id:'a'},sb={id:'b'}
 tracker.capture(a);a.checked=true;tracker.change(a,sa,'social')
 tracker.capture(b);b.value='new';tracker.change(b,sb,'models')
 assert.equal(tracker.drafts.size,2);tracker.saved(sa);assert.equal(tracker.drafts.size,1)
 a.checked=false;tracker.change(a,sa,'social');assert.equal(tracker.drafts.size,2)
 b.value='old';tracker.change(b,sb,'models');assert.equal(tracker.drafts.has('b'),false)
})

test('radio group returning to the original selection clears both field drafts',()=>{
 const tracker=createSettingDraftTracker(),a={type:'radio',name:'mode',checked:true},b={type:'radio',name:'mode',checked:false},save={id:'mode-save'}
 tracker.capture(a);tracker.capture(b);b.checked=true;a.checked=false;tracker.change(a,save,'life');tracker.change(b,save,'life')
 assert.equal(tracker.has(),true)
 a.checked=true;b.checked=false;tracker.change(a,save,'life');tracker.change(b,save,'life')
 assert.equal(tracker.has(),false)
})

test('production preset staging captures changed controls before mutation and retains the independent save group',async()=>{
 const {readFileSync}=await import('node:fs'),ui=readFileSync('lib/management-console.js','utf8');
 const trackerSource=ui.slice(ui.indexOf('const createSettingDraftTracker='),ui.indexOf("const API='/api/bili-duty'"));
 const stageSource=ui.slice(ui.indexOf('const stagePresetFields='),ui.indexOf('const trackSettingChange='));
 const actual=new Function(trackerSource+'return createSettingDraftTracker()')(),fields={a:{type:'checkbox',checked:false},frames:{value:'24'},saveA:{id:'saveA'},saveB:{id:'saveB'}};let updates=0;
 const stage=new Function('$','settingDraftTracker','mobileViewOnly','settingPanel','summarizeSaveDrafts',stageSource+'return stagePresetFields')(id=>fields[id],actual,false,()=>null,()=>updates++);
 stage(['a'],'saveA',()=>{fields.a.checked=true});stage(['frames'],'saveB',()=>{fields.frames.value='48'});
 assert.equal(actual.drafts.size,2);assert.equal(actual.drafts.get('saveA').fields.has(fields.a),true);assert.equal(actual.drafts.get('saveB').fields.has(fields.frames),true);
 actual.saved(fields.saveB);assert.equal(actual.drafts.size,1);stage(['a'],'saveA',()=>{fields.a.checked=false});assert.equal(actual.has(),false);assert.equal(updates,3);
})

test('production view-only controls never acquire a save owner, even when the surrounding page has one save button',async()=>{
 const {readFileSync}=await import('node:fs'),ui=readFileSync('lib/management-console.js','utf8'),html=readFileSync('lib/management-console.html','utf8');
 const source=ui.slice(ui.indexOf('const saveForField='),ui.indexOf('const captureSettingBaseline='));
 const save={id:'life-v2-save-btn'},panel={id:'panel-life',contains:()=>true};let fallback=0;
 const owner=new Function('settingPanel','isSaveControl','$','wizardMounted','scopeSaveControls',source+'return saveForField')(()=>panel,()=>true,()=>save,'',()=>{fallback++;return [save]});
 const field=id=>{const tag=html.match(new RegExp('<(?:input|select|textarea)\\b[^>]*\\bid="'+id+'"[^>]*>'))?.[0];assert.ok(tag,id);return {id,matches:selector=>selector==='[data-view-only]'&&tag.includes('data-view-only'),closest:()=>null}};
 for(const id of ['life-timeline-days','life-journal-filter','neural-node-limit','neural-view-mode','backup-content-filter','comments-limit','growth-filter','meme-search','meme-rule-page-size','sticker-folder-filter','dm-filter'])assert.equal(owner(field(id)),null,id);
 assert.equal(fallback,0,'no scope fallback or save assignment for read-only controls');
 const config=field('life-v2-limit');assert.equal(owner(config),save);assert.equal(fallback,1);
 const tracker=createSettingDraftTracker();tracker.capture(config);config.value='201';tracker.change(config,owner(config),panel);assert.equal(tracker.has(),true,'actual settings remain protected');
})
