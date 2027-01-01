// Run only in a disposable build directory with the pinned packages installed.
import {build} from 'esbuild'
import {readFileSync} from 'node:fs'
const config={format:'esm',minify:true,bundle:true,platform:'browser',legalComments:'eof'}
const output=process.argv[2]||'.'
await build({...config,entryPoints:['node_modules/just-bash/dist/bundle/browser.js'],external:['node:zlib'],outfile:output+'/shell.mjs'})
await build({...config,entryPoints:['lua-entry.js'],define:{'process.env.FENGARICONF':'undefined',process:'undefined'},
  plugins:[{name:'guest-lua',setup(b){
    b.onLoad({filter:/fengari[/\\]src[/\\].*\.js$/},args=>{
      let contents=readFileSync(args.path,'utf8')
      // Keep library names but omit package, debug, OS, auto-open and dynamic loader references.
      if(args.path.endsWith('lualib.js'))contents=contents.split('const linit =')[0].replace(/^module.exports.luaopen_.*$/gm,'')
      contents=contents.replaceAll('new Uint8Array(', 'new GuestBytes(')
      return {contents}
    })
  }}],
  banner:{js:`let remaining=16*1024*1024;
const GuestBytes=new Proxy(Uint8Array,{construct(target,args){
 const n=args[0], length=typeof n==='number'?n:n?.byteLength??n?.length??0;
 if(!Number.isSafeInteger(length)||length<0||length>remaining)throw RangeError('Lua allocation limit');
 remaining-=length;
 return Reflect.construct(target,args);
}});`},
  outfile:output+'/lua.mjs'})
await build({...config,entryPoints:['js-entry.js'],platform:'node',outfile:output+'/js.mjs'})
