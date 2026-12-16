import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const exec = promisify(execFile)
const renderer = fileURLToPath(new URL('../tools/render-video-draft.mjs', import.meta.url))
const hasMediaTools = ['ffmpeg', 'ffprobe'].every(name => spawnSync(name, ['-version']).status === 0)

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'video-draft-test-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const output = join(root, 'draft output')
  await mkdir(output)
  const plan = join(root, 'plan.json')

  return {
    root, output, plan,
    run: (...images) => exec(process.execPath, [renderer, '--plan', plan, '--output', output, '--', ...images]),
  }
}

test('无法解析或无法配图的分镜不会创建草稿目录', async t => {
  const { root, output, plan, run } = await fixture(t)
  const unused = join(root, 'unused.png')
  await writeFile(plan, 'invalid-demo-input')
  await assert.rejects(run(unused), error => {
    assert.match(error.stderr, /有效的 JSON/)
    assert.doesNotMatch(error.stderr, /invalid-demo-input/)
    return error.code === 1
  })
  await writeFile(plan, JSON.stringify({
    title: '示例', description: '', scenes: [{ seconds: 1, caption: '' }, { seconds: 2, caption: '' }],
  }))
  await assert.rejects(run(unused), { stderr: /为每个分镜指定一张 PNG/ })
  assert.deepEqual(await readdir(output), [])
})

test('按分镜生成可播放成片、封面、UTF-8 字幕和投稿资料', { skip: !hasMediaTools }, async t => {
  const { root, plan, run } = await fixture(t)
  const first = join(root, '示例 A.png')
  const second = join(root, '示例 B.png')
  for (const [image, color] of [[first, 'red'], [second, 'blue']]) {
    await exec('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i',
      `color=c=${color}:s=48x32`, '-frames:v', '1', '-threads', '1', '-update', '1', image])
  }
  await writeFile(plan, JSON.stringify({
    title: '合成素材示例', description: '两张纯色图片。',
    scenes: [{ seconds: 1, caption: '第一幕\n\n红色' }, { seconds: 2, caption: '第二幕' }],
  }))
  const { stdout } = await run(first, second)
  const directory = stdout.trim()
  assert.deepEqual((await readdir(directory)).sort(), ['cover.png', 'draft.json', 'subtitles.srt', 'video.mp4'])
  const draft = JSON.parse(await readFile(join(directory, 'draft.json'), 'utf8'))
  assert.deepEqual(draft, {
    title: '合成素材示例', description: '两张纯色图片。',
    video: 'video.mp4', cover: 'cover.png', subtitles: 'subtitles.srt',
  })
  assert.equal(await readFile(join(directory, draft.subtitles), 'utf8'),
    '1\n00:00:00,000 --> 00:00:01,000\n第一幕\n红色\n\n2\n00:00:01,000 --> 00:00:03,000\n第二幕\n')
  const inspection = await exec('ffprobe', ['-v', 'error', '-show_entries',
    'format=duration:stream=codec_name,width,height', '-of', 'json', join(directory, draft.video)])
  const { streams, format } = JSON.parse(inspection.stdout)
  assert.deepEqual(streams, [{ codec_name: 'h264', width: 1280, height: 720 }])
  assert.equal(Number(format.duration), 3)
  const pixels = async (file, seconds) => {
    const frame = await exec('ffmpeg', ['-loglevel', 'error', '-ss', String(seconds), '-i', file,
      '-vf', 'crop=2:2:640:360', '-frames:v', '1', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1'],
      { encoding: 'buffer' })
    assert.equal(frame.stdout.length, 12)
    return frame.stdout
  }
  const firstFrame = await pixels(join(directory, draft.video), 0)
  const laterFrame = await pixels(join(directory, draft.video), 2)
  assert.ok(firstFrame[0] > firstFrame[2])
  assert.ok(laterFrame[2] > laterFrame[0])
  const thumbnail = await pixels(join(directory, draft.cover), 0)
  assert.ok(thumbnail.every((channel, index) => Math.abs(channel - firstFrame[index]) <= 3))
})

test('素材解码失败时清理本次文件并保留已有草稿', { skip: !hasMediaTools }, async t => {
  const { root, output, plan, run } = await fixture(t)
  const existing = join(output, 'video-draft-existing')
  await mkdir(existing)
  const invalid = join(root, 'invalid.png')
  await writeFile(invalid, 'not a PNG')
  await writeFile(plan, JSON.stringify({
    title: '示例', description: '', scenes: [{ seconds: 1, caption: '' }],
  }))
  await assert.rejects(run(invalid), error => {
    assert.equal(error.stdout, '')
    assert.match(error.stderr, /第 1 个分镜/)
    assert.doesNotMatch(error.stderr, /invalid\.png/)
    return error.code === 1
  })
  assert.deepEqual(await readdir(output), ['video-draft-existing'])
})
