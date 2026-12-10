import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
const read=f=>readFileSync(new URL('../'+f,import.meta.url),'utf8')
test('retired receiver cannot be imported, installed, selected or called through production entrypoints',()=>{
 for(const f of ['lib/browser-login-management.mjs','lib/browser-runtime-install.mjs','lib/browser-notify-observer.mjs','lib/browser-notification-handoff.mjs','lib/browser-read-admission.mjs','tools/dev13-managed-browser-receive.mjs','tools/dev14-browser-profile-recovery.mjs'])assert.equal(existsSync(new URL('../'+f,import.meta.url)),false,f)
 const host=read('index.js'),manifest=read('package.json'),js=read('lib/management-console.js'),html=read('lib/management-console.html');assert.doesNotMatch(host,/createBrowserLoginManagement|installManagedChromium|browserCompatibilitySelected|account\/browser-login\//);assert.doesNotMatch(manifest,/dev13-managed-browser|dev13-browser-|dev14-browser-profile/);assert.doesNotMatch(js,/account\/browser-login\/|renderBrowserLogin/);assert.doesNotMatch(html,/browser-compatibility|browser-login-qr/);assert.match(host,/receiveProtection\?\.source\(scope\)\?\?nativeNotificationReceive\?\.source\(scope\)/);assert.match(host,/!receiveProtection\.protected\(\)&&nativeReceiveAllowed\(\)/)
})
