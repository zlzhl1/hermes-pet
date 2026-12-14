import { execFile } from 'node:child_process'
import { existsSync, readdirSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'

import type { VideoPetLibrary } from './video-pet-library'

export interface PetCut {
  name: string
  start: number
  end?: number
  x: number
  y: number
}

export function cutFilter(cut: PetCut) {
  const { name, start, end, x, y } = cut

  if (
    typeof name !== 'string' ||
    !/^[\p{L}\p{N}_-][\p{L}\p{N} _-]{0,59}$/u.test(name) ||
    name.trim() !== name ||
    /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(name)
  ) {
    throw Error('动作名称只能用文字、数字、空格、下划线和短横线。')
  }

  if (
    !Number.isInteger(start) ||
    start < 0 ||
    start > 18000 ||
    (end !== undefined && (!Number.isInteger(end) || end <= start || end > 18000))
  ) {
    throw Error('请检查起止帧。')
  }

  if (![x, y].every(n => Number.isInteger(n) && Math.abs(n) <= 100)) {
    throw Error('偏移应在 ±100% 以内。')
  }

  const trim = 'trim=start_frame=' + start + (end === undefined ? '' : ':end_frame=' + end)

  return [
    trim,
    'setpts=PTS-STARTPTS',
    'format=yuva420p',
    'pad=iw*3:ih*3:iw:ih:color=black@0',
    'crop=iw/3:ih/3:ow*' + (100 - x) + '/100:oh*' + (100 - y) + '/100'
  ].join(',')
}

function encoder() {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg'
  const tools = process.resourcesPath && path.join(process.resourcesPath, 'agent-payload', 'tools')

  const bundled = tools && existsSync(tools)
    ? readdirSync(tools).filter(name => name.startsWith('ffmpeg-')).map(name => path.join(tools, name, 'bin'))
    : []

  const dirs = [process.resourcesPath, ...bundled, ...(process.env.PATH ?? '').split(path.delimiter)]
  const dir = dirs.find(item => item && path.isAbsolute(item) && existsSync(path.join(item, exe)))

  if (!dir) {
    throw Error('请先把支持 libvpx-vp9 的 FFmpeg 加入 PATH，然后重启 Hermes。')
  }

  return path.join(dir, exe)
}

export async function encodePetClip(
  library: VideoPetLibrary,
  scope: string,
  id: string,
  clipId: string,
  cut: PetCut,
  check: () => void
) {
  const filter = cutFilter(cut)
  const pet = library.snapshot(scope).pets.find(p => p.id === id)
  const clip = pet?.clips.find(item => item.id === clipId)
  const input = clip && library.mediaFile(new URL(clip.url))

  if (!input) {
    throw Error('找不到这个角色的动作。')
  }

  const ffmpeg = encoder()
  const folder = await mkdtemp(path.join(tmpdir(), 'hermes-pet-cut-'))

  try {
    const target = path.join(folder, cut.name + '.webm')
    await promisify(execFile)(
      ffmpeg,
      [
        '-nostdin',
        '-v',
        'error',
        '-xerror',
        '-abort_on',
        'empty_output',
        '-protocol_whitelist',
        'file',
        '-f',
        'webm',
        '-c:v',
        'libvpx-vp9',
        '-i',
        input,
        '-map',
        '0:v:0',
        '-an',
        '-map_metadata',
        '-1',
        '-vf',
        filter,
        '-frames:v',
        '18000',
        '-c:v',
        'libvpx-vp9',
        '-auto-alt-ref',
        '0',
        '-pix_fmt',
        'yuva420p',
        '-crf',
        '23',
        '-b:v',
        '0',
        '-threads',
        '2',
        '-cpu-used',
        '4',
        target
      ],
      { windowsHide: true, timeout: 180000 }
    )
    check()
    await library.addClips(scope, id, [target])
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}
