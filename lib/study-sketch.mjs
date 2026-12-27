// Deterministic grayscale PNG. Only previously validated integer polylines
// reach this renderer. No script, file, font, URL or model-supplied markup.
import {crc32,deflateSync} from 'node:zlib'

function chunk(type,data){
  const header=Buffer.alloc(8),end=Buffer.alloc(4)
  header.writeUInt32BE(data.length)
  header.write(type,4,'ascii')
  end.writeUInt32BE(crc32(data,crc32(header.subarray(4))))
  return Buffer.concat([header,data,end])
}
export function sketchPng(lines){
  const size=257,stride=size+1,pixels=Buffer.alloc(size*stride,255)
  for(let y=0;y<size;y++)pixels[y*stride]=0
  for(const line of lines)for(let i=1;i<line.length;i++){
    const [a,b]=line[i-1],[c,d]=line[i]
    const steps=Math.max(Math.abs(c-a),Math.abs(d-b),1)
    for(let j=0;j<=steps;j++){
      const x=Math.round(a+(c-a)*j/steps),y=Math.round(b+(d-b)*j/steps)
      for(let u=Math.max(0,x-1);u<=Math.min(256,x+1);u++)
        for(let v=Math.max(0,y-1);v<=Math.min(256,y+1);v++)pixels[stride*v+1+u]=0
    }
  }
  const head=Buffer.alloc(13)
  head.writeUInt32BE(size,0);head.writeUInt32BE(size,4);head[8]=8
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),
    chunk('IDAT',deflateSync(pixels)),chunk('IEND',Buffer.alloc(0))])
}

// Full grayscale frames, no inter-frame dependencies or user-supplied chunks.
// Input is a validated sequence, milliseconds are exactly representable.
export function sketchSequence(cues){
  const u32=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
  const frames=cues.map(cue=>sketchPng(cue.lines)),first=frames[0]
  const out=[first.subarray(0,33),chunk('acTL',Buffer.concat([u32(frames.length),u32(1)]))]
  let seq=0
  frames.forEach((frame,i)=>{
    const control=Buffer.alloc(26)
    control.writeUInt32BE(seq++)
    frame.copy(control,4,16,24)
    control.writeUInt16BE(cues[i].ms,20);control.writeUInt16BE(1000,22)
    const pixels=frame.subarray(41,41+frame.readUInt32BE(33))
    out.push(chunk('fcTL',control),i?chunk('fdAT',Buffer.concat([u32(seq++),pixels])):chunk('IDAT',pixels))
  })
  return Buffer.concat([...out,chunk('IEND',Buffer.alloc(0))])
}
