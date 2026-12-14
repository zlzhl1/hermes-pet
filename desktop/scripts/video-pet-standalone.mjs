import { createHash } from 'node:crypto'
import { cp, open, mkdir, readFile, writeFile, rename, lstat, mkdtemp, readdir, rm } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
async function swap(from, to) {
  for (let attempt = 0; ; attempt++) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(error.code) || attempt >= 8) throw error
      await pause(750)
    }
  }
}
const [action, parent, pack, dist] = process.argv.slice(2)
if (!parent || !['install', 'upgrade', 'uninstall'].includes(action) || (action !== 'uninstall' && !(dist && pack)))
  throw Error(
    'Usage: node scripts/video-pet-standalone.mjs install|upgrade|uninstall <parent> [exported-pack electron-dist]'
  )
const root = path.resolve(parent, 'HermesVideoPet')
const runtime = path.join(root, 'runtime')
const marker = '.hermes-video-pet-v1.json'
const executable = 'HermesPet.exe'
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
async function inventory(folder, base = folder) {
  const result = {}
  for (const item of await readdir(folder, { withFileTypes: true })) {
    const full = path.join(folder, item.name)
    if (item.isSymbolicLink()) throw Error('Unsupported link in runtime')
    if (item.isDirectory()) Object.assign(result, await inventory(full, base))
    else if (item.isFile() && full !== path.join(base, marker))
      result[path.relative(base, full)] = digest(await readFile(full))
    else if (!item.isFile()) throw Error('Unexpected file type')
  }
  return result
}
async function verifyOwned() {
  for (const dir of [root, runtime]) if ((await lstat(dir)).isSymbolicLink()) throw Error('Not a managed installation')
  // Windows keeps executable images mapped while the last renderer winds down.
  // Fail before moving any files so a busy runtime can be retried intact.
  for (const file of [executable, 'ffmpeg.dll']) {
    const handle = await open(path.join(runtime, file), 'r+').catch(error => {
      throw Error('Close the independent pet and retry after Windows releases ' + file, { cause: error })
    })
    await handle.close()
  }
  const expected = JSON.parse(await readFile(path.join(runtime, marker), 'utf8'))
  const actual = await inventory(runtime)
  if (
    expected.app !== 'HermesVideoPet' ||
    !actual[executable] ||
    Object.keys(actual).length !== Object.keys(expected.files).length ||
    Object.entries(actual).some(([key, hash]) => expected.files[key] !== hash)
  )
    throw Error('Runtime was modified. Keep a backup and install into a new parent.')
}
async function build(stage) {
  if (!(await lstat(path.join(dist, 'electron.exe'))).isFile()) throw Error('Supply a Windows Electron distribution.')
  for (const file of await readdir(dist)) {
    if (file === 'resources') continue
    await cp(path.join(dist, file), path.join(stage, file === 'electron.exe' ? executable : file), {
      recursive: true,
      errorOnExist: true,
      force: false
    })
  }
  const app = path.join(stage, 'resources', 'app')
  await mkdir(path.join(app, 'webm'), { recursive: true })
  const manifest = JSON.parse(await readFile(path.join(pack, 'provenance.json'), 'utf8'))
  async function checked(name) {
    const item = manifest.files.find(file => file.path === name)
    if (!item) throw Error('Missing export record for ' + name)
    const data = await readFile(path.join(pack, name))
    if (item.sha256 !== digest(data)) throw Error('Export hash mismatch for ' + name)
    return data
  }
  const source = (await checked('index.html')).toString('utf8')
  const json = source.match(/<script id="pack" type="application\/json">([^<]+)<\/script>/)?.[1]
  if (!json) throw Error('Invalid portable pet configuration')
  const { name, width, clips, cues } = JSON.parse(json)
  if (typeof name !== 'string' || !Number.isFinite(width) || !Array.isArray(clips) || !clips.length || !cues)
    throw Error('Invalid pet')
  for (const clip of clips) {
    if (typeof clip !== 'string' || !clip || /[\\/:?*"<>|\x00-\x1f]/.test(clip)) throw Error('Invalid animation name')
    await writeFile(path.join(app, 'webm', clip + '.webm'), await checked('webm/' + clip + '.webm'), { flag: 'wx' })
  }
  const config = JSON.stringify({ name, width, clips, cues }).replaceAll('<', '\\u003c')
  await writeFile(path.join(app, 'pet.json'), config)
  await writeFile(
    path.join(app, 'package.json'),
    JSON.stringify({ name: 'hermes-video-pet', main: 'main.cjs', version: '1.0.0' })
  )
  await writeFile(
    path.join(app, 'pet.html'),
    `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';style-src 'unsafe-inline';media-src 'self' file:"><style>body{margin:0;overflow:hidden}video{width:100vw;height:100vh;cursor:grab;user-select:none;touch-action:none}video:active{cursor:grabbing}</style><video muted playsinline></video><script type="application/json" id="settings">${config}</script>`
  )
  await writeFile(path.join(app, 'DSH-PET-LICENSE.txt'), await checked('DSH-PET-LICENSE.txt'))
  await writeFile(path.join(app, 'provenance.json'), JSON.stringify(manifest, null, 2))
  for (const script of ['main.cjs', 'preload.cjs', 'health.cjs'])
    await cp(fileURLToPath(new URL('./video-pet-standalone/' + script, import.meta.url)), path.join(app, script))
  await writeFile(path.join(stage, marker), JSON.stringify({ app: 'HermesVideoPet', files: await inventory(stage) }))
}
if (action === 'install') {
  if (existsSync(runtime)) throw Error('Already installed. Use upgrade.')
  await mkdir(root, { recursive: true })
  if ((await lstat(root)).isSymbolicLink()) throw Error('Refusing linked install root')
} else await verifyOwned()
if (action === 'uninstall') {
  const removal = await mkdtemp(path.join(root, '.uninstall-'))
  await swap(runtime, path.join(removal, 'runtime'))
  await rm(removal, { recursive: true, maxRetries: 5 })
  console.log('Removed verified runtime. Preserved user profile in', root)
} else {
  const stage = await mkdtemp(path.join(root, '.new-'))
  try {
    await build(stage)
    if (action === 'upgrade') {
      await verifyOwned()
      const backup = stage + '-backup'
      await swap(runtime, backup)
      try {
        await swap(stage, runtime)
      } catch (error) {
        await swap(backup, runtime)
        throw error
      }
      await rm(backup, { recursive: true })
    } else await rename(stage, runtime)
    console.log(path.join(runtime, executable))
  } finally {
    if (existsSync(stage)) await rm(stage, { recursive: true })
  }
}
