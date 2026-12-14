// Copyright 2026 zlzhl1. Licensed under Apache-2.0.
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, copyFile, writeFile, rm } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

const [config, ...flags] = process.argv.slice(2)
if (!config || config.startsWith('-') || flags.some(f => !['--verify-pet', '--check'].includes(f) && !f.startsWith('--connect='))) {
  console.error('Usage: npm start -- "C:\\path\\to\\config.jsonc" [--verify-pet | --check | --connect=URL]')
  process.exit(2)
}
if (process.platform !== 'win32') throw Error('The standalone player currently targets Windows.')
await import('./build.mjs')
const require = createRequire(import.meta.url)
const { VideoPetLibrary } = require('../dist/core.cjs')
const executable = process.env.ELECTRON_OVERRIDE_DIST_PATH
  ? path.resolve(process.env.ELECTRON_OVERRIDE_DIST_PATH, 'electron.exe')
  : require('electron')
const tmp = await mkdtemp(path.join(os.tmpdir(), 'hermes-pet-'))
try {
  const library = new VideoPetLibrary(path.join(tmp, 'import'))
  const { pets } = await library.importPack('local', path.resolve(config))
  const pet = pets[0]
  if (!pet?.clips.length) throw Error('The role contains no playable WebM clips.')
  const app = path.join(tmp, 'app')
  await mkdir(path.join(app, 'webm'), {recursive:true})
  for (const clip of pet.clips) {
    if (!clip.name || /[\\/:?*"<>|\x00-\x1f]/.test(clip.name)) throw Error('Invalid clip name')
    const file = library.mediaFile(new URL(clip.url))
    if (!file) throw Error('Missing media for ' + clip.name)
    await copyFile(file, path.join(app, 'webm', clip.name + '.webm'))
  }
  const json = JSON.stringify({
    name: pet.settings.name, width: pet.settings.width,
    clips: pet.clips.map(c => c.name), cues: pet.cues
  }).replaceAll('<', '\\u003c')
  await writeFile(path.join(app, 'package.json'), JSON.stringify({name:'hermes-pet',main:'main.cjs'}))
  await writeFile(path.join(app, 'pet.json'), json)
  await writeFile(path.join(app, 'pet.html'),
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';media-src 'self' file:"><style>body{margin:0;overflow:hidden}video{width:100vw;height:100vh;cursor:grab;user-select:none;touch-action:none}video:active{cursor:grabbing}</style><video muted playsinline></video><script type="application/json" id="settings">${json}</script>`)
  for (const file of ['main.cjs','preload.cjs','health.cjs']) {
    await copyFile(path.join('desktop/scripts/video-pet-standalone',file), path.join(app,file))
  }
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(executable, [app, ...flags], {stdio:'inherit',env})
  const [code] = await once(child, 'exit')
  if (code !== 0) throw Error('Player exited with status ' + code)
  if (flags.includes('--verify-pet')) console.log('Decoded a native video frame from a role with ' + pet.clips.length + ' clips.')
} finally {
  await rm(tmp, {recursive:true,force:true,maxRetries:4,retryDelay:250})
}
