import { execFile } from 'node:child_process'
import { copyFile, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { parseArgs, promisify } from 'node:util'

const exec = promisify(execFile)
const fps = 30

async function readPlan(path, imageCount) {
  const text = await readFile(path, 'utf8')
  let plan
  try {
    plan = JSON.parse(text)
  } catch {
    throw new Error('分镜文件须为有效的 JSON')
  }
  if (typeof plan?.title !== 'string' || !plan.title.trim() ||
      typeof plan.description !== 'string' || !Array.isArray(plan.scenes) ||
      plan.scenes.length !== imageCount) {
    throw new Error('请提供标题、简介和分镜，并为每个分镜指定一张 PNG')
  }
  let totalSeconds = 0
  const scenes = plan.scenes.map(scene => {
    if (!Number.isSafeInteger(scene?.seconds) || scene.seconds <= 0 ||
        typeof scene.caption !== 'string') {
      throw new Error('每个分镜须包含正整数秒数和字幕文本')
    }
    totalSeconds += scene.seconds
    if (!Number.isSafeInteger(totalSeconds * fps)) {
      throw new Error('分镜总时长超出可表示的范围')
    }
    return { seconds: scene.seconds, caption: scene.caption }
  })
  return { title: plan.title, description: plan.description, scenes }
}

function timestamp(seconds) {
  const parts = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return parts.map(part => String(part).padStart(2, '0')).join(':') + ',000'
}

function subtitles(scenes) {
  let start = 0
  const cues = []
  for (const { seconds, caption } of scenes) {
    const end = start + seconds
    const lines = caption.split(/\r\n|\r|\n/).filter(line => line.trim())
    if (lines.length) {
      cues.push(`${cues.length + 1}\n${timestamp(start)} --> ${timestamp(end)}\n${lines.join('\n')}\n`)
    }
    start = end
  }
  return cues.join('\n')
}

async function ffmpeg(cwd, stage, args) {
  try {
    await exec('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', ...args], { cwd })
  } catch (error) {
    if (error.code === 'ENOENT') throw new Error('请将 FFmpeg 加入 PATH，并确认其支持 libx264')
    throw new Error(`FFmpeg 无法完成${stage}`)
  }
}

async function renderDraft(plan, images, outputRoot) {
  const directory = await mkdtemp(join(resolve(outputRoot), 'video-draft-'))
  try {
    const staging = await mkdtemp(join(directory, 'render-'))
    const clips = []
    for (const [index, image] of images.entries()) {
      const input = 'scene.png'
      const clip = `scene-${index}.mp4`
      await copyFile(image, join(staging, input))
      await ffmpeg(staging, `第 ${index + 1} 个分镜（请检查 PNG）`, [
        '-loop', '1', '-framerate', String(fps), '-f', 'image2', '-c:v', 'png', '-i', input,
        '-vf', 'scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2,setsar=1',
        '-frames:v', String(plan.scenes[index].seconds * fps),
        '-map_metadata', '-1', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', clip,
      ])
      clips.push(`file '${clip}'`)
    }
    await writeFile(join(staging, 'clips.ffconcat'), clips.join('\n') + '\n')
    await ffmpeg(staging, '成片合并', [
      '-f', 'concat', '-safe', '1', '-i', 'clips.ffconcat',
      '-map_metadata', '-1', '-c', 'copy', '-movflags', '+faststart', '../video.mp4',
    ])
    await ffmpeg(directory, '封面提取', [
      '-i', 'video.mp4', '-frames:v', '1', '-map_metadata', '-1', '-update', '1', 'cover.png',
    ])
    await writeFile(join(directory, 'subtitles.srt'), subtitles(plan.scenes))
    await rm(staging, { recursive: true })
    // Write the completion marker after every deliverable is ready.
    const marker = join(directory, 'draft.json.tmp')
    await writeFile(marker, JSON.stringify({
      title: plan.title,
      description: plan.description,
      video: 'video.mp4',
      cover: 'cover.png',
      subtitles: 'subtitles.srt',
    }, null, 2) + '\n')
    await rename(marker, join(directory, 'draft.json'))
    return directory
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}

async function main() {
  const { values, positionals: images } = parseArgs({
    options: { plan: { type: 'string' }, output: { type: 'string' }, help: { type: 'boolean' } },
    allowPositionals: true,
  })
  if (values.help) {
    console.log('node tools/render-video-draft.mjs --plan <分镜.json> --output <已有目录> -- <第一张.png> [其他.png ...]')
    return
  }
  if (!values.plan || !values.output || !images.length) {
    throw new Error('请指定分镜文件、输出目录和至少一张本地 PNG（用 --help 查看用法）')
  }
  const plan = await readPlan(values.plan, images.length)
  console.log(await renderDraft(plan, images, values.output))
}

try {
  await main()
} catch (error) {
  // Argument and filesystem errors can contain local paths or input values.
  console.error(error.code ? `生成草稿失败（${error.code}）` : error.message)
  process.exitCode = 1
}
