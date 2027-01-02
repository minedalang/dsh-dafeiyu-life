// Offline synthetic fixtures; no model, account, external media or network.
import assert from 'node:assert/strict'
import {readFileSync,statSync} from 'node:fs'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'

const imageScript=String.raw`from PIL import Image, ImageOps
base = Image.new("RGB", (64, 48), (20, 80, 160))
base.paste((220, 40, 10), (16, 8, 48, 40))
base.save("original.png")
edited = ImageOps.invert(base.crop((16, 8, 48, 40)))
edited = edited.resize((64, 64), Image.Resampling.NEAREST)
edited.save("edited.png")
assert Image.open("original.png").size == (64, 48)
assert Image.open("edited.png").getpixel((0, 0)) == (35, 215, 245)
print("Pillow crop invert resize OK")
`
const videoScript=String.raw`import json, subprocess
subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-nostdin","-n","-loop","1","-framerate","12","-i","edited.png","-t","2","-c:v","libx264","-pix_fmt","yuv420p","-threads","1","lesson.mp4"],check=True)
data=json.loads(subprocess.check_output(["ffprobe","-v","error","-count_frames","-show_streams","-show_format","-of","json","lesson.mp4"]))
stream=data["streams"][0]
assert len(data["streams"])==1 and stream["codec_name"]=="h264"
assert (stream["width"],stream["height"],int(stream["nb_read_frames"]))==(64,64,24)
assert float(data["format"]["duration"])==2.0
with open("frames.txt","x",encoding="utf-8") as report:
    report.write(str(int(stream["nb_read_frames"])))
print("FFmpeg and ffprobe OK")
`
function checked(program,args){
  const result=spawnSync(program,args,{encoding:'utf8',timeout:15000})
  assert.equal(result.status,0,result.error?.message||result.stderr)
  return result.stdout
}
export async function checkPythonMedia({root,use,row,tool,python,hostPython=python}){
  const run=async(command,pattern,save)=>{
    assert.equal(await use(tool,{command,...(save?{save}:{})}),'native-received')
    assert.match(row().nativeWork.output,pattern)
  }
  assert.equal(await use('write',{file_path:'image.py',content:imageScript}),'native-received')
  await run(python+' image.py',/Pillow crop invert resize OK/)
  assert.equal(await use('write',{file_path:'video.py',content:videoScript}),'native-received')
  await run(python+' video.py',/FFmpeg and ffprobe OK/,'frames.txt')
  assert.equal(row().nativeWork.path,'frames.txt')
  assert.equal(await use('read',{file_path:'frames.txt'},{check:{required:['24']}}),'native-received')
  assert.equal(await use('shell',{command:"lua -e 'print(tonumber(stdin)/12)' < frames.txt",files:['frames.txt']}),'native-received')
  assert.match(row().nativeWork.output,/^2(?:[.]0+)?$/)
  console.log('native ffprobe frame report + isolated duration PASS')
  // Independently inspect the files from the real host perspective.
  const png=readFileSync(join(root,'edited.png'))
  assert.equal(png.subarray(0,8).toString('hex'),'89504e470d0a1a0a')
  assert.equal(png.readUInt32BE(16),64)
  assert.equal(png.readUInt32BE(20),64)
  const original=readFileSync(join(root,'original.png'))
  assert.equal(original.readUInt32BE(16),64)
  assert.equal(original.readUInt32BE(20),48)
  checked(hostPython,['-c','from PIL import Image; import sys; a=Image.open(sys.argv[1]); b=Image.open(sys.argv[2]); assert a.getpixel((0,0))==(20,80,160) and a.getpixel((16,8))==(220,40,10); assert set(b.getdata())=={(35,215,245)}',join(root,'original.png'),join(root,'edited.png')])
  const output=join(root,'lesson.mp4')
  assert.ok(statSync(output).size>0)
  const probe=JSON.parse(checked('ffprobe',['-v','error','-count_frames','-show_streams','-show_format','-of','json',output]))
  assert.equal(probe.streams.length,1)
  const [s]=probe.streams
  assert.deepEqual([s.codec_name,s.width,s.height,s.nb_read_frames,Number(probe.format.duration)],['h264',64,64,'24',2])
  checked('ffmpeg',['-v','error','-nostdin','-i',output,'-f','null','-'])
  console.log('Python Pillow actual PNG + Python subprocess FFmpeg H264 actual decode PASS',
    {original:'64x48',edited:'64x64',duration:2,frames:24,bytes:statSync(output).size})
}
