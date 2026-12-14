const { app, BrowserWindow, Menu, Tray, screen, ipcMain } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const data = process.defaultApp
  ? path.join(app.getPath('appData'), 'HermesPet')
  : path.join(path.dirname(process.execPath), '..', 'profile')
const settings = path.join(data, 'position.json')
fs.mkdirSync(data, { recursive: true })
app.setPath('userData', data)
const pet = require('./pet.json')
const checking = process.argv.includes('--verify-pet')
const health = require('./health.cjs')
const option = name => process.argv.find(value => value.startsWith('--' + name + '='))?.slice(name.length + 3)
const viewer = option('connect')
let window, tray
const sizes = [320, 462, 650, 800, 1000]
let saved = {}
if (fs.existsSync(settings)) {
  try {
    saved = JSON.parse(fs.readFileSync(settings, 'utf8')) ?? {}
  } catch (error) {
    console.warn(error.message)
  }
}
function width() {
  return Math.round(Math.min(1600, Math.max(120, Number(saved.width) || pet.width)))
}
function position(center = false) {
  const w = width(),
    h = Math.round((w * 9) / 16),
    area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea
  const bounds = {
    x: Math.round(area.x + (area.width - w) / 2),
    y: Math.round(area.y + area.height - h),
    width: w,
    height: h
  }
  if (!center && Number.isInteger(saved.x) && Number.isInteger(saved.y))
    Object.assign(bounds, { x: saved.x, y: saved.y })
  return bounds
}
function persist() {
  if (checking) return
  const { x, y, width } = window.getBounds()
  saved = { x, y, width }
  fs.writeFileSync(settings, JSON.stringify(saved))
}
function recall() {
  window.setBounds(position(true))
  window.showInactive()
  persist()
}
function menu() {
  return Menu.buildFromTemplate([
    { label: pet.name, enabled: false },
    {
      label: '动作',
      submenu: pet.clips.map((label, index) => ({ label, click: () => window.webContents.send('action', index) }))
    },
    {
      label: '大小',
      submenu: sizes.map(size => ({
        label: size + ' px',
        click: () => {
          saved.width = size
          recall()
        }
      }))
    },
    ...(viewer
      ? [
          {
            label: '连接 Hermes',
            click: () =>
              health.connect(viewer).catch(error => require('electron').dialog.showErrorBox('Hermes', error.message))
          }
        ]
      : []),
    { label: '召回', click: recall },
    { label: '退出', click: () => app.quit() }
  ])
}
if (process.argv.includes('--check')) app.exit(health.validate(pet, data) ? 0 : 1)
else if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (window) recall()
  })
  app
    .whenReady()
    .then(async () => {
      if (!checking) await health.listen(data, pet, Number(option('port') ?? 0))
      window = new BrowserWindow({
        ...position(),
        show: false,
        frame: false,
        transparent: true,
        resizable: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        webPreferences: {
          preload: path.join(__dirname, 'preload.cjs'),
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          backgroundThrottling: false
        }
      })
      window.webContents.on('will-navigate', event => event.preventDefault())
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('context-menu', () => menu().popup({ window }))
      let drag
      ipcMain.on('drag', (event, phase) => {
        if (event.sender !== window.webContents) return
        const mouse = screen.getCursorScreenPoint()
        if (phase === 'start') {
          const [x, y] = window.getPosition()
          drag = { dx: mouse.x - x, dy: mouse.y - y }
        } else if (phase === 'move' && drag) {
          window.setPosition(mouse.x - drag.dx, mouse.y - drag.dy)
        } else if (phase === 'end') {
          drag = null
          persist()
        }
      })
      if (checking) {
        setTimeout(() => app.exit(3), 30000).unref()
        const frame = new Promise(resolve => {
          ipcMain.once('decoded', (_event, w, h) => resolve(w > 0 && h > 0))
        })
        await window.loadFile(path.join(__dirname, 'pet.html'))
        const decoded = await frame
        app.exit(decoded ? 0 : 2)
        return
      } else {
        const icon = await app.getFileIcon(process.execPath)
        tray = new Tray(icon)
        tray.setToolTip(pet.name)
        tray.setContextMenu(menu())
        tray.on('click', recall)
        window.on('moved', () => {
          if (!drag) persist()
        })
        window.once('ready-to-show', () => window.showInactive())
        screen.on('display-removed', recall)
      }
      await window.loadFile(path.join(__dirname, 'pet.html'))
    })
    .catch(error => {
      console.error(error)
      app.exit(1)
    })
}
