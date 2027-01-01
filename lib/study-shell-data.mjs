// Worker-only stream adapters. Never interpret a cell as code or a file name.
function parseRows(text,sep){
  const rows=[]
  let row=[],field='',quoted=false,closed=false
  const endField=()=>{row.push(field);field='';closed=false}
  const endRow=()=>{endField();rows.push(row);row=[]}
  for(let i=text.charCodeAt(0)===0xfeff?1:0;i<text.length;i++){
    const ch=text[i]
    if(quoted){
      if(ch!=='"')field+=ch
      else if(text[i+1]==='"'){field+='"';i++}
      else{quoted=false;closed=true}
    }else if(ch===sep)endField()
    else if(ch==='\r'||ch==='\n'){
      if(ch==='\r'&&text[i+1]==='\n')i++
      endRow()
    }else if(closed)throw Error('unexpected text after quote')
    else if(ch==='"'){
      if(field)throw Error('unexpected quote')
      quoted=true
    }else field+=ch
  }
  if(quoted)throw Error('unclosed quote')
  if(closed||field||row.length)endRow()
  const keys=rows.shift()
  if(!keys?.length||keys.some(k=>!k.trim())||new Set(keys).size!==keys.length)throw Error('unique headers required')
  return rows.map(values=>{
    if(values.length!==keys.length)throw Error('row width mismatch')
    return Object.fromEntries(keys.map((key,i)=>[key,values[i]]))
  })
}
function formatRows(text,format,cap){
  const rows=JSON.parse(text)
  if(!Array.isArray(rows)||!rows.length)throw Error('expected a nonempty array')
  const record=r=>r&&typeof r==='object'&&!Array.isArray(r)
  const keys=record(rows[0])&&Object.keys(rows[0])
  if(!keys?.length||keys.some(k=>!k.trim()))throw Error('expected named columns')
  const sep=format==='tsv'?'\t':','
  let out=''
  function line(values){
    const fields=values.map(v=>{
      if(v!==null&&typeof v==='object'||typeof v==='number'&&!Number.isFinite(v))throw Error('expected scalar cells')
      const s=String(v??'')
      if(format==='md')return s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
        .replaceAll('\\','\\\\').replaceAll('|','\\|').replace(/\r\n?|\n/g,'<br>')
      return s.includes(sep)||/["\n\r]/.test(s)||!s?'"'+s.replaceAll('"','""')+'"':s
    })
    out+=(format==='md'?'| '+fields.join(' | ')+' |':fields.join(sep))+'\n'
    if(out.length>cap)throw Error('output limit')
  }
  line(keys)
  if(format==='md')line(keys.map(()=>'---'))
  for(const r of rows){
    if(!record(r)||Object.keys(r).length!==keys.length||!keys.every(k=>Object.hasOwn(r,k)))throw Error('column mismatch')
    line(keys.map(k=>r[k]))
  }
  return out
}
export function streamCommands(cap){
  return ['csv2json','tsv2json','json2csv','json2tsv','json2md'].map(name=>({name,async execute(args,{stdin}){
    try{
      if(args.length||stdin.length>cap)throw Error('use bounded stdin')
      const format=name.split('2')[1]
      let stdout=''
      if(format==='json'){
        const rows=parseRows(stdin,name==='csv2json'?',':'\t')
        stdout='['
        for(const row of rows){
          stdout+=(stdout.length>1?',':'')+JSON.stringify(row)
          if(stdout.length>cap)throw Error('output limit')
        }
        stdout+=']\n'
      }else stdout=formatRows(stdin,format,cap)
      if(stdout.length>cap)throw Error('output limit')
      return {exitCode:0,stdout,stderr:''}
    }catch(e){
      const reason=e instanceof SyntaxError?'invalid JSON':e.message
      return {exitCode:1,stdout:'',stderr:name+': '+reason+'\n'}
    }
  }}))
}
