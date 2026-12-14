import { BrowserWindow, ipcMain, screen, type WebContents } from 'electron'

import { petWindowOptions } from './pet-window'
import { videoPetBubbleBounds } from './video-pet-bubble-geometry'
import type { PetDialogueRequest, PetDialogueResult } from './video-pet-chat'
import { videoPetIntersects } from './video-pet-geometry'
import type { VideoPetPanelContext, VideoPetPanelSize } from './video-pet-types'

interface Entry {
  owner: BrowserWindow
  window: BrowserWindow
  context: VideoPetPanelContext
  size: VideoPetPanelSize
  opened: boolean
  follow: () => void
}
interface Options {
  preload: string
  url: () => string
  error: (message: string) => void
  chat: (context: VideoPetPanelContext, request: PetDialogueRequest) => Promise<PetDialogueResult>
  full: (context: VideoPetPanelContext) => void
}

const sizes = {
  small: { width: 380, height: 360 },
  medium: { width: 520, height: 500 },
  large: { width: 720, height: 660 }
}

/** One organizer surface follows its pet; its profile authority never comes from the renderer. */
export class VideoPetPanelWindows {
  private entries = new Map<number, Entry>()
  constructor(private readonly options: Options) {}
  context(contents: WebContents) {
    return this.find(contents)?.context
  }
  windows() {
    return [...this.entries.values()].map(entry => entry.window)
  }
  changed(scope: string) {
    for (const entry of this.entries.values()) {
      if (entry.context.scope === scope) {
        entry.window.webContents.send('hermes:video-pet:organizer-changed', scope)
      }
    }
  }
  open(owner: BrowserWindow, context: VideoPetPanelContext) {
    let entry = this.entries.get(owner.id)

    if (!entry) {
      const window = new BrowserWindow({
        ...petWindowOptions(sizes.medium, this.options.preload, false),
        focusable: true
      })

      entry = { owner, window, context, size: 'medium', opened: true, follow: () => this.follow(owner.id) }
      this.entries.set(owner.id, entry)
      window.setAlwaysOnTop(true, 'screen-saver')
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', event => event.preventDefault())
      owner.on('move', entry.follow)
      owner.on('resize', entry.follow)
      owner.on('show', entry.follow)
      owner.on('hide', entry.follow)
      owner.once('closed', () => this.remove(owner.id))
      const url = new URL(this.options.url())
      url.searchParams.set('win', 'pet-panel')
      window.once('ready-to-show', () => {
        this.follow(owner.id)

        if (entry?.opened) {
          window.focus()
        }
      })
      void window.loadURL(url.toString()).catch(error => {
        this.options.error(String(error))
        this.remove(owner.id)
      })
    }

    entry.context = context
    entry.opened = true
    entry.window.webContents.send('hermes:video-pet:panel-context', context)
    this.follow(owner.id)
    entry.window.focus()
  }
  install() {
    ipcMain.handle('hermes:video-pet:panel-chat', (event, request) => {
      // The owning BrowserWindow selects the pet. Never accept a renderer supplied pet or profile.
      const entry = event.senderFrame === event.sender.mainFrame ? this.find(event.sender) : undefined

      if (!entry?.opened || entry.owner.isDestroyed()) {
        return { ok: false, reason: 'profile-inactive' }
      }

      if (request?.method === 'full') {
        this.options.full(entry.context)
        entry.opened = false
        entry.window.hide()

        return { ok: true }
      }

      if (request?.method === 'GET') {
        return this.options.chat(entry.context, { method: 'GET', rounds: 50 })
      }

      if (request?.method === 'POST' && typeof request.text === 'string') {
        return this.options.chat(entry.context, { method: 'POST', text: request.text, attachment: request.attachment })
      }

      return { ok: false, reason: 'bad-request' }
    })
    ipcMain.handle('hermes:video-pet:panel-context', event =>
      event.senderFrame === event.sender.mainFrame ? (this.context(event.sender) ?? null) : null
    )
    ipcMain.handle('hermes:video-pet:panel-control', (event, action: unknown) => {
      const entry = event.senderFrame === event.sender.mainFrame ? this.find(event.sender) : undefined

      if (!entry) {
        return false
      }

      if (action === 'close') {
        entry.opened = false
        entry.window.hide()

        return true
      }

      if (action !== 'small' && action !== 'medium' && action !== 'large') {
        return false
      }

      entry.size = action
      this.follow(entry.owner.id)

      return true
    })
  }
  private find(contents: WebContents) {
    return [...this.entries.values()].find(entry => entry.window.webContents === contents)
  }
  private follow(id: number) {
    const entry = this.entries.get(id)

    if (!entry || entry.owner.isDestroyed() || entry.window.isDestroyed()) {
      return
    }

    const box = entry.owner.getBounds()

    if (
      !entry.opened ||
      !entry.owner.isVisible() ||
      !screen.getAllDisplays().some(display => videoPetIntersects(box, display.bounds))
    ) {
      entry.window.hide()

      return
    }

    const bounds = videoPetBubbleBounds(box, sizes[entry.size], screen.getDisplayMatching(box).workArea)
    entry.window.setResizable(true)
    entry.window.setBounds(bounds)
    entry.window.setResizable(false)

    if (!entry.window.isVisible()) {
      entry.window.showInactive()
    }
  }
  remove(id: number) {
    const entry = this.entries.get(id)

    if (!entry) {
      return
    }

    this.entries.delete(id)
    entry.owner.removeListener('move', entry.follow)
    entry.owner.removeListener('resize', entry.follow)
    entry.owner.removeListener('show', entry.follow)
    entry.owner.removeListener('hide', entry.follow)

    if (!entry.window.isDestroyed()) {
      entry.window.destroy()
    }
  }
}
