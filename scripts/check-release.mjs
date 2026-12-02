#!/usr/bin/env node
// Ordinary tests validate manifest identity; only an intentional release checks publication material.
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('..',import.meta.url));
export const releaseVersionPattern=/^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:dev|rc)\.[1-9]\d*)?$/;
export function validatePackageIdentity(pkg,lock){
 if(pkg.name!=='dsh-dafeiyu-life'||!releaseVersionPattern.test(pkg.version))throw Error('Invalid package name or supported release version');
 if(lock.version!==pkg.version||lock.packages?.['']?.version!==pkg.version)throw Error('package.json and package-lock.json versions differ');
}
export function validateRelease(pkg,lock,tag,read){
 validatePackageIdentity(pkg,lock);
 if(tag!==`v${pkg.version}`)throw Error('Git tag must equal v<package.json version>');
 if(pkg.version.includes('-'))return;
 const v=pkg.version,base='docs/release/';
 const notes=base+`RELEASE_NOTES_v${v}.md`,checklist=base+`${v}-release-checklist.md`;
 for(const file of [notes,checklist,base+`${v}-user-upgrade-guide.md`,base+`${v}-publish-commands.md`]){
   if(!pkg.files?.includes(file)&&!pkg.files?.includes('docs/release')&&!pkg.files?.includes('docs'))throw Error('Release material not packaged: '+file);
   if(!read(file).trim())throw Error('Empty release material: '+file);
 }
 if(!/^\*\*状态：releaseReady:true。?\*\*/m.test(read(checklist)))throw Error('Stable release requires maintainer acceptance: '+checklist);
 const readme=read('README.md');
 if(!readme.includes(`最近正式版：${v}`))throw Error('README latest stable release is not '+v);
 if(/关于当前.*预览版|当前开发版本：|尚未正式发布|尚未上架 npm/.test(readme))throw Error('Stable release README still identifies a preview build');
 if(/开发预览提醒|开发预览，尚未发布|当前交付代码仍是|当前构建标记为.*dev/.test(read(notes)))throw Error('Stable release notes still identify a preview build');
 if(!read('CHANGELOG.md').split(/\r?\n/).some(s=>s.startsWith(`## [${v}]`)||s.startsWith(`## ${v} ·`)))throw Error('Stable release changelog entry missing: '+v);
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 try{const read=p=>readFileSync(resolve(root,p),'utf8');validateRelease(JSON.parse(read('package.json')),JSON.parse(read('package-lock.json')),process.argv[2],read);console.log('Release gate PASS: '+process.argv[2]);}
 catch(e){console.error('Release gate: '+e.message);process.exitCode=1;}
}
