const fs = require('node:fs')
const path = require('node:path')
const { randomUUID } = require('node:crypto')
const { createServer } = require('node:http')
const { once } = require('node:events')
const { app, BrowserWindow } = require('electron')

function validate(pet, folder) {
  const missing = pet.clips.filter(name => !fs.existsSync(path.join(__dirname, 'webm', name + '.webm')))
  const report = {
    ok: !missing.length,
    clips: pet.clips.length,
    missing,
    electron: process.versions.electron,
    platform: process.platform
  }
  fs.writeFileSync(path.join(folder, 'check.json'), JSON.stringify(report))
  console.log(JSON.stringify(report))
  return report.ok
}
async function listen(folder, pet, requested = 0) {
  if (!Number.isInteger(requested) || requested < 0 || requested > 65535) throw Error('Invalid local port')
  const instance = randomUUID()
  const key = randomUUID()
  let port
  const file = path.join(folder, 'instance.json')
  const log = event =>
    fs.appendFileSync(
      path.join(folder, 'runtime.log'),
      JSON.stringify({ event, instance, port, time: new Date().toISOString() }) + '\n'
    )
  const server = createServer((req, res) => {
    const result = (status, data) => {
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify(data))
    }
    if (req.headers.host !== '127.0.0.1:' + port || req.headers.origin || req.headers['sec-fetch-site'])
      return result(403, { ok: false })
    if (req.method === 'GET' && (req.url === '/health' || req.url === '/'))
      return result(200, { ok: true, name: 'HermesVideoPet', port, instance, clips: pet.clips.length })
    if (req.method === 'POST' && req.url === '/quit') {
      if (req.headers.authorization !== 'Bearer ' + key) return result(403, { ok: false })
      res.once('finish', () => setImmediate(() => app.quit()))
      return result(200, { ok: true })
    }
    result(404, { ok: false })
  })
  for (let offset = 0; ; offset++) {
    try {
      server.listen(requested + offset, '127.0.0.1')
      await once(server, 'listening')
      break
    } catch (error) {
      if (error.code !== 'EADDRINUSE' || offset >= 25 || requested + offset >= 65535) throw error
    }
  }
  port = server.address().port
  fs.writeFileSync(file, JSON.stringify({ port, instance, key }), { mode: 0o600 })
  log('ready')
  app.once('will-quit', () => {
    server.closeAllConnections()
    server.close()
    fs.rmSync(file, { force: true })
    log('exit')
  })
}
async function connect(url) {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/player\/[a-f\d-]{36}\/$/.test(url))
    throw Error('Use the local browser link from Hermes.')
  const request = target => fetch(target, { redirect: 'error', signal: AbortSignal.timeout(4000) })
  const identity = await (await request(new URL('/health', url))).json()
  if (identity.name !== 'hermes-video-pet' || !identity.ok || !(await request(url + 'status')).ok)
    throw Error('Reopen the browser link in Hermes.')
  const chat = new BrowserWindow({
    width: 620,
    height: 560,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      partition: 'viewer-' + randomUUID()
    }
  })
  chat.webContents.on('will-navigate', event => event.preventDefault())
  chat.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  chat.webContents.session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false))
  await chat.loadURL(url)
  await chat.webContents.executeJavaScript("document.querySelector('details').open=true")
}
module.exports = { listen, validate, connect }
