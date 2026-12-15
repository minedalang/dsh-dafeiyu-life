#!/usr/bin/env node
// Render the repo-owned Release Markdown against its immutable tag. The
// checked-in source remains relative and usable from npm/offline worktrees.
import {readFileSync,writeFileSync,existsSync,statSync} from 'node:fs'
import {posix,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {releaseVersionPattern} from './check-release.mjs'
const root=fileURLToPath(new URL('../',import.meta.url))
const encodePath=path=>path.split('/').map(encodeURIComponent).join('/')
export function renderGitHubReleaseNotes(markdown,{noteFile,tag,repository,exists=path=>existsSync(resolve(root,path)),isDirectory=path=>statSync(resolve(root,path)).isDirectory()}={}){
 if(!tag?.startsWith('v')||!releaseVersionPattern.test(tag.slice(1)))throw Error('Invalid release tag')
 if(!/^[\w.-]+\/[\w.-]+$/.test(repository||''))throw Error('Invalid release repository')
 const base=posix.dirname(noteFile),web=`https://github.com/${repository}`,raw=`https://raw.githubusercontent.com/${repository}/${encodeURIComponent(tag)}`
 let fence=null
 // Supported repository notes use inline Markdown links/images. Preserve
 // fenced and inline code, external URLs and local anchors verbatim.
 return markdown.split(/(?<=\n)/).map(line=>{
  const marker=/^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1]
  if(marker){if(!fence)fence=marker;else if(marker[0]===fence[0]&&marker.length>=fence.length)fence=null;return line}
  if(fence)return line
  return line.replace(/(`+)[^\n]*?\1|(!?\[[^\]\n]*\]\()(<[^>\n]+>|[^\s)]+)(?=\s|\))/g,(all,code,prefix,target)=>{
   if(code)return all
   const angle=target.startsWith('<'),href=angle?target.slice(1,-1):target
   if(/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(href))return all
   const cut=href.search(/[?#]/),path=cut<0?href:href.slice(0,cut),tail=cut<0?'':href.slice(cut)
   const decoded=decodeURIComponent(path),repoPath=posix.normalize(decoded.startsWith('/')?decoded.slice(1):posix.join(base,decoded))
   if(!repoPath||repoPath==='..'||repoPath.startsWith('../')||!exists(repoPath))throw Error('Missing repository Release reference: '+repoPath)
   const image=prefix.startsWith('!'),url=image?`${raw}/${encodePath(repoPath)}`:`${web}/${isDirectory(repoPath)?'tree':'blob'}/${encodeURIComponent(tag)}/${encodePath(repoPath)}`
   return prefix+(angle?`<${url+tail}>`:url+tail)
  })
 }).join('')
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [, , noteFile,tag,repository,output]=process.argv
 if(!noteFile||!output)throw Error('Usage: render-github-release-notes.mjs <repo-note-path> <tag> <owner/repo> <output>')
 const source=readFileSync(resolve(root,noteFile),'utf8')
 writeFileSync(output,renderGitHubReleaseNotes(source,{noteFile,tag,repository}),'utf8')
}
