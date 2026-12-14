import { app, type BrowserWindow, ipcMain } from 'electron'

export const PET_ONLY_ARGUMENT = '--pet-only'

interface StartupOptions {
  main: () => BrowserWindow | null
  tray: () => boolean
  desktopPets: () => number
  ready: () => boolean
  activeScope: () => string | undefined
}

export function videoPetLoginTarget(executable: string, packaged: boolean, appPath: string) {
  return { path: executable, args: packaged ? [PET_ONLY_ARGUMENT] : [appPath, PET_ONLY_ARGUMENT] }
}

export function createVideoPetStartup(options: StartupOptions) {
  let requested = process.platform === 'win32' && process.argv.includes(PET_ONLY_ARGUMENT)
  let hidden: BrowserWindow | null = null
  let fallback: ReturnType<typeof setTimeout> | undefined
  const canHide = () => options.tray() && options.desktopPets() > 0

  function clear() {
    clearTimeout(fallback)
    fallback = undefined
    hidden?.removeListener('show', clear)
    hidden?.removeListener('closed', clear)
    hidden = null
  }

  function restore() {
    const win = hidden
    clear()

    if (win && !win.isDestroyed() && !win.isVisible()) {
      win.show()
    }
  }

  function track(win: BrowserWindow) {
    clear()
    hidden = win
    win.once('show', clear)
    win.once('closed', clear)
  }

  function reconcile() {
    if (!hidden || !options.ready()) {
      return
    }

    clearTimeout(fallback)

    if (!canHide()) {
      restore()
    }
  }

  function firstShow(win: BrowserWindow) {
    if (!requested) {
      win.show()

      return
    }

    requested = false
    track(win)
    // A missing backend, failed renderer or unavailable tray must not strand a hidden app.
    fallback = setTimeout(restore, 45000)
    reconcile()
  }

  function showPetOnly() {
    const main = options.main()

    if (!main || main.isDestroyed() || !canHide()) {
      return false
    }

    track(main)
    main.hide()

    return true
  }

  function install() {
    const target = videoPetLoginTarget(process.execPath, app.isPackaged, app.getAppPath())

    const status = () => ({
      openAtLogin: app.getLoginItemSettings(target).openAtLogin,
      tray: options.tray(),
      desktopPets: options.desktopPets()
    })

    ipcMain.handle('hermes:video-pet:startup', (event, scope: string, action: string) => {
      const main = options.main()

      if (
        !main ||
        main.isDestroyed() ||
        event.sender !== main.webContents ||
        event.senderFrame !== main.webContents.mainFrame ||
        scope !== options.activeScope()
      ) {
        throw Error('Invalid pet startup request.')
      }

      if (action === 'status') {
        return status()
      }

      if (action === 'disable' || action === 'enable') {
        const enable = action === 'enable'

        if (enable && !canHide()) {
          throw Error('请先启用桌宠和托盘。 / Enable a desktop pet and tray first.')
        }

        app.setLoginItemSettings({ ...target, name: 'HermesVideoPet', openAtLogin: enable })
        const result = status()

        if (result.openAtLogin !== enable) {
          throw Error('Windows 未应用自启设置。 / Windows did not apply the startup preference.')
        }

        return result
      }

      if (action !== 'hide' || !showPetOnly()) {
        throw Error('请先启用桌宠和托盘。 / Enable a desktop pet and tray first.')
      }

      return status()
    })
  }

  return { install, firstShow, reconcile, showPetOnly, pending: () => requested }
}
