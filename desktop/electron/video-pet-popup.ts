import { type BrowserWindow, Menu, type MenuItemConstructorOptions, screen } from 'electron'

// A Windows popup can outlive a hidden overlay. Release it before changing scope or quitting.
export class VideoPetPopup {
  private active?: Menu
  close() {
    const menu = this.active
    this.active = undefined
    menu?.closePopup?.()
  }
  open(items: MenuItemConstructorOptions[], window: BrowserWindow) {
    this.close()
    const menu = Menu.buildFromTemplate(items)
    this.active = menu
    const cursor = screen.getCursorScreenPoint()
    const area = screen.getDisplayNearestPoint(cursor).workArea
    // Electron anchors an explicit popup in the owner's content coordinates.
    // Passing screen DIPs directly adds the window origin again on a second display.
    const origin = window.getContentBounds()
    menu.popup({
      x: Math.round(Math.max(area.x, Math.min(cursor.x, area.x + area.width - 1)) - origin.x),
      y: Math.round(Math.max(area.y, Math.min(cursor.y, area.y + area.height - 1)) - origin.y),
      window,
      callback: () => {
        if (this.active === menu) {
          this.active = undefined
        }
      }
    })
  }
}
