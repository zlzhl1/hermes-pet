import type { BrowserWindowConstructorOptions, Rectangle } from 'electron'

export function petWindowOptions(
  bounds: Pick<Rectangle, 'width' | 'height'> & Partial<Pick<Rectangle, 'x' | 'y'>>,
  preload: string,
  mac: boolean,
  enableLargerThanScreen?: boolean
): BrowserWindowConstructorOptions {
  return {
    ...bounds,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    enableLargerThanScreen,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    // The Hermes window remains the app switcher anchor.
    skipTaskbar: !mac,
    hasShadow: false,
    alwaysOnTop: true,
    type: mac ? 'panel' : undefined,
    hiddenInMissionControl: mac,
    focusable: false,
    show: false,
    webPreferences: {
      preload,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      devTools: true,
      backgroundThrottling: false
    }
  }
}
