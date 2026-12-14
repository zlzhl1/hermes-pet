import { spawn, execFileSync } from 'node:child_process'
import { once } from 'node:events'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:net'
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { setTimeout as pause } from 'node:timers/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const [pack, dist] = process.argv.slice(2)
if (process.platform !== 'win32' || !pack || !dist)
  throw Error('Run with a local exported pet directory and Windows Electron directory.')
const manager = fileURLToPath(new URL('./video-pet-standalone.mjs', import.meta.url))
const parent = mkdtempSync(path.resolve('build/standalone-check-'))
const root = path.join(parent, 'HermesVideoPet')
const profile = path.join(root, 'profile')
const executable = path.join(root, 'runtime', 'HermesPet.exe')
const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
const run = arg => spawn(executable, [arg], { env, stdio: 'ignore', windowsHide: true })
function manage(action) {
  execFileSync(process.execPath, [manager, action, parent, pack, dist], { windowsHide: true, stdio: 'inherit' })
}
async function waitFor(check, description) {
  for (let i = 0; i < 240; i++) {
    if (check()) return
    await pause(250)
  }
  throw Error(description + ' timed out in ' + root)
}
async function launch(port) {
  const descriptor = path.join(profile, 'instance.json')
  const proc = run('--port=' + port)
  proc.unref()
  await waitFor(() => existsSync(descriptor), 'startup')
  const state = JSON.parse(readFileSync(descriptor))
  const base = 'http://127.0.0.1:' + state.port
  try {
    const result = await (await fetch(base + '/health')).json()
    assert.equal(result.instance, state.instance)
    assert.equal(result.name, 'HermesVideoPet')
    assert(state.port > port && state.port <= port + 25)
    assert.equal((await fetch(base + '/quit', { method: 'POST' })).status, 403)
    await pause(3000)
    console.log('ready', result.name, result.clips, state.port - port)
  } finally {
    const quit = await fetch(base + '/quit', { method: 'POST', headers: { Authorization: 'Bearer ' + state.key } })
    assert.equal(quit.status, 200)
    await waitFor(() => !existsSync(descriptor), 'shutdown')
  }
  return state.instance
}
async function release(action) {
  for (let i = 0; ; i++) {
    try {
      const result = execFileSync(process.execPath, [manager, action, parent, pack, dist], {
        windowsHide: true,
        stdio: 'pipe'
      })
      console.log(result.toString().trim())
      return
    } catch (error) {
      if (i >= 75 || !String(error.stderr).includes('Close the independent pet')) throw error
      await pause(3000)
    }
  }
}
console.log(parent)
manage('install')
const check = run('--check')
check.unref()
const file = path.join(profile, 'check.json')
await waitFor(() => existsSync(file), 'diagnostics')
assert.equal(JSON.parse(readFileSync(file)).ok, true)
await pause(1500)
const blocker = createServer()
blocker.listen(0, '127.0.0.1')
await once(blocker, 'listening')
try {
  const port = blocker.address().port
  const first = await launch(port)
  const saved = path.join(profile, 'preserve.txt')
  writeFileSync(saved, 'user setting')
  await release('upgrade')
  const next = await launch(port)
  assert.notEqual(first, next)
  await release('uninstall')
  assert(!existsSync(executable))
  assert.equal(readFileSync(saved, 'utf8'), 'user setting')
  console.log('standalone lifecycle OK')
} finally {
  blocker.close()
}
