import { screen, type BrowserWindow } from 'electron'
import { videoPetFrame } from './video-pet-geometry'
import type { VideoPetSettings } from './video-pet-types'

// Windows rounds DIP rectangles to physical pixels. Keep that rounding out of
// the persisted setting and renderer stage, and reset it when changing displays.
export function bindVideoPetWindowSize(win: BrowserWindow, settings: () => VideoPetSettings) {
  let applying = false
  let last = ''
  const sync = () => {
    if (applying || win.isDestroyed()) return
    const bounds = win.getBounds()
    const display = screen.getDisplayMatching(bounds)
    const frame = videoPetFrame(settings())
    const key = [display.id, display.scaleFactor, frame.width, frame.height].join(':')
    const rounding = Math.ceil(2 / display.scaleFactor)
    const rounded =
      bounds.width >= frame.width &&
      bounds.width <= frame.width + rounding &&
      bounds.height >= frame.height &&
      bounds.height <= frame.height + rounding
    if (last === key && rounded) return
    last = key
    applying = true
    try {
      win.setResizable(true)
      win.setSize(frame.width, frame.height)
      win.setResizable(false)
    } finally {
      applying = false
    }
  }
  win.on('move', sync)
  win.on('resize', sync)
  sync()
}
