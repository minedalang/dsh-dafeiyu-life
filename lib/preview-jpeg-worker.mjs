// Pure JS, isolated from the host event loop. Input images are untrusted.
import {parentPort,workerData} from 'node:worker_threads'
import jpeg from 'jpeg-js'
const decode=bytes=>jpeg.decode(Buffer.from(bytes),{maxResolutionInMP:8,maxMemoryUsageInMB:96,tolerantDecoding:false})
function copy(image,left,top,w,h,board,x,y,width,height){
  if(left<0||top<0||w<1||h<1||left+w>image.width||top+h>image.height)throw Error('invalid bounds')
  for(let j=0;j<height;j++){
    const row=(top+Math.floor(j*h/height))*image.width+left
    for(let i=0;i<width;i++){
      const a=4*(row+Math.floor(i*w/width)),b=4*((y+j)*board.width+x+i)
      for(let c=0;c<4;c++)board.data[b+c]=image.data[a+c]
    }
  }
}
const canvas=(width,height)=>({width,height,data:Buffer.alloc(width*height*4)})
function encode(board){
  const out=jpeg.encode(board,88).data
  if(out.length>600000)throw Error('oversized jpeg')
  return out
}
function crop({bytes,box,grid=[1,1],cell=1,publicMime}){
  const image=decode(bytes),[cols,rows]=grid,[a,b,c,d]=box
  if(publicMime&&Math.min(image.width,image.height)<32)throw Error('too small')
  const col=(cell-1)%cols,row=Math.floor((cell-1)/cols)
  const x=Math.floor(image.width/cols*(col+a/1000)),y=Math.floor(image.height/rows*(row+b/1000))
  const w=Math.ceil(image.width/cols*(col+c/1000))-x,h=Math.ceil(image.height/rows*(row+d/1000))-y
  const k=Math.min(1,1024/Math.max(w,h))
  const out=canvas(Math.max(1,Math.round(w*k)),Math.max(1,Math.round(h*k)))
  copy(image,x,y,w,h,out,0,0,out.width,out.height)
  return encode(out)
}
function boards({sheets,frames,w,h,cols,rows,tiles}){
  const k=Math.min(1,320/w,240/h),width=Math.round(k*w),height=Math.round(k*h)
  const list=[]
  let sheet=-1,image
  for(let i=0;i<frames.length;i+=tiles){
    const part=frames.slice(i,i+tiles),gridCols=Math.min(tiles===4?2:tiles===6?3:4,part.length)
    const gridRows=Math.ceil(part.length/gridCols)
    const out=canvas(width*gridCols,height*gridRows)
    for(const [j,frame] of part.entries()){
      if(sheet!==frame.sheet){
        sheet=frame.sheet
        image=decode(sheets[sheet])
        if(image.width!==cols*w||image.height%h||image.height>rows*h)throw Error('sheet geometry')
      }
      copy(image,frame.tile%cols*w,Math.floor(frame.tile/cols)*h,w,h,out,j%gridCols*width,
        Math.floor(j/gridCols)*height,width,height)
    }
    list.push({bytes:encode(out),times:part.map(x=>x.second),gridCols,gridRows})
  }
  return list
}
if(parentPort&&workerData?.operation==='life-jpeg'){
  try{parentPort.postMessage(workerData.bytes?crop(workerData):boards(workerData))}
  catch{parentPort.postMessage(null)}
}
