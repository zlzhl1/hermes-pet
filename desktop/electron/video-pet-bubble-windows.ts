import { BrowserWindow, screen, type WebContents } from 'electron'

import { petWindowOptions } from './pet-window'
import { videoPetBubbleBounds } from './video-pet-bubble-geometry'
import { videoPetFontPixels } from './video-pet-font'
import { videoPetFrame } from './video-pet-geometry'
import type { VideoPet } from './video-pet-types'
interface Follower {
  owner: BrowserWindow
  window: BrowserWindow
  pet: VideoPet
  size: { width: number; height: number } | null
  follow: () => void
}
interface Options {
  preload: string
  url: () => string
  error: (message: string) => void
}
export class VideoPetBubbleWindows {
  private entries = new Map<number, Follower>()
  constructor(private readonly options: Options) {}
  owner(contents: WebContents) {
    return [...this.entries.values()].find(entry => entry.window.webContents === contents)?.owner.id
  }
  windows() {
    return [...this.entries.values()].map(entry => entry.window)
  }
  update(owner: BrowserWindow, pet: VideoPet) {
    let entry = this.entries.get(owner.id)

    if (!entry) {
      const area = screen.getDisplayMatching(owner.getBounds()).workArea
      const font = videoPetFontPixels(pet.settings.font, pet.settings.width).bubble

      const window = new BrowserWindow(
        petWindowOptions(
          { width: Math.ceil(Math.min(area.width, font * 18 + 24)), height: Math.ceil(area.height * 0.8) },
          this.options.preload,
          false
        )
      )

      const url = new URL(this.options.url())
      url.searchParams.set('win', 'pet-bubble')
      entry = { owner, window, pet, size: null, follow: () => this.follow(owner.id) }
      this.entries.set(owner.id, entry)
      window.setAlwaysOnTop(true, 'screen-saver')
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
      window.webContents.on('will-navigate', event => event.preventDefault())
      owner.on('move', entry.follow)
      owner.on('resize', entry.follow)
      owner.on('show', entry.follow)
      owner.on('hide', entry.follow)
      owner.once('closed', () => this.remove(owner.id))
      window.once('closed', () => {
        owner.removeListener('move', entry!.follow)
        owner.removeListener('resize', entry!.follow)
        owner.removeListener('show', entry!.follow)
        owner.removeListener('hide', entry!.follow)
        this.entries.delete(owner.id)
      })
      void window.loadURL(url.toString()).catch(error => {
        this.options.error(String(error))
        this.remove(owner.id)
      })
    }

    entry.pet = pet
    entry.window.webContents.send('hermes:video-pet:window', pet)
    this.follow(owner.id)
  }
  resize(contents: WebContents, value: unknown) {
    const entry = [...this.entries.values()].find(entry => entry.window.webContents === contents)

    if (!entry) {return}

    if (value === null) {
      entry.size = null
      entry.window.hide()

      return
    }

    if (!value || typeof value !== 'object') {return}
    const { width, height } = value as { width: unknown; height: unknown }

    if (
      typeof width !== 'number' ||
      typeof height !== 'number' ||
      !Number.isFinite(width) ||
      !Number.isFinite(height) ||
      width <= 0 ||
      height <= 0
    )
      {return}

    const area = screen.getDisplayMatching(entry.owner.getBounds()).workArea
    entry.size = { width: Math.min(width, area.width), height: Math.min(height, area.height) }
    this.follow(entry.owner.id)
  }
  private follow(id: number) {
    const entry = this.entries.get(id)

    if (!entry || entry.owner.isDestroyed() || entry.window.isDestroyed() || !entry.size) {return}
    const box = { ...entry.owner.getBounds(), ...videoPetFrame(entry.pet.settings) }

    const visible = screen
      .getAllDisplays()
      .some(
        display =>
          box.x + box.width > display.bounds.x &&
          box.x < display.bounds.x + display.bounds.width &&
          box.y + box.height > display.bounds.y &&
          box.y < display.bounds.y + display.bounds.height
      )

    if (!visible || !entry.owner.isVisible()) {
      entry.window.hide()

      return
    }

    const area = screen.getDisplayMatching(box).workArea,
      bounds = videoPetBubbleBounds(box, entry.size, area)

    entry.window.setResizable(true)
    entry.window.setBounds(bounds)
    entry.window.setResizable(false)

    if (!entry.window.isVisible()) {entry.window.showInactive()}
  }
  remove(id: number) {
    const entry = this.entries.get(id)

    if (!entry) {return}
    this.entries.delete(id)
    entry.owner.removeListener('move', entry.follow)
    entry.owner.removeListener('resize', entry.follow)
    entry.owner.removeListener('show', entry.follow)
    entry.owner.removeListener('hide', entry.follow)

    if (!entry.window.isDestroyed()) {entry.window.destroy()}
  }
}
