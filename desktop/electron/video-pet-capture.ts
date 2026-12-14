import { desktopCapturer, dialog, screen, type BrowserWindow } from 'electron'
export interface PetScreenCapture {
  ok: boolean
  mediaType?: string
  data?: string
  cancelled?: boolean
  error?: string
}
interface Host {
  main: BrowserWindow
  pets: BrowserWindow[]
  active: () => boolean
}
/** A visible native screen choice precedes each capture; the image remains an unsent chat attachment. */
const capturing = new WeakSet<BrowserWindow>()
export async function capturePetScreen(host: Host): Promise<PetScreenCapture> {
  if (capturing.has(host.main)) return { ok: false, error: 'A screenshot is already in progress.' }
  capturing.add(host.main)
  try {
    return await captureScreen(host)
  } finally {
    capturing.delete(host.main)
  }
}
async function captureScreen({ main, pets, active }: Host): Promise<PetScreenCapture> {
  const displays = screen.getAllDisplays()
  const selected = await dialog.showMessageBox(main, {
    type: 'question',
    title: '截图到宠物对话 / Screenshot to pet chat',
    message: '选择屏幕 / Choose a screen',
    detail:
      'Hermes 和桌宠会暂时隐藏，截图添加到草稿。 / Hermes and pets briefly hide; the screenshot is added to your draft.',
    buttons: [
      ...displays.map(
        (display, index) =>
          (display.label || 'Screen ' + (index + 1)) + ' · ' + display.size.width + ' × ' + display.size.height
      ),
      '取消 / Cancel'
    ],
    cancelId: displays.length,
    noLink: true
  })
  if (!active() || selected.response >= displays.length) return { ok: false, cancelled: true }
  const display = displays[selected.response]
  const visible = [main, ...pets].filter(win => !win.isDestroyed() && win.isVisible())
  const focused = main.isFocused()
  for (const win of visible) win.hide()
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await new Promise(resolve => setTimeout(resolve, 250))
    if (!active()) return { ok: false, cancelled: true }
    const size = display.size,
      scale = Math.min(1, 2560 / (size.width * display.scaleFactor))
    const sources = await Promise.race([
      desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: {
          width: Math.round(size.width * display.scaleFactor * scale),
          height: Math.round(size.height * display.scaleFactor * scale)
        }
      }),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(Error('Screenshot timed out.')), 10000)
      })
    ])
    if (!active()) return { ok: false, cancelled: true }
    const source = sources.find(source => source.display_id === String(display.id))
    if (!source || source.thumbnail.isEmpty())
      return { ok: false, error: '屏幕捕获不可用 / Screen capture unavailable' }
    let bytes = source.thumbnail.toJPEG(85)
    if (bytes.byteLength > 5 * 1024 * 1024) bytes = source.thumbnail.resize({ width: 1280 }).toJPEG(75)
    if (bytes.byteLength > 5 * 1024 * 1024) return { ok: false, error: '截图超过 5 MiB / Screenshot exceeds 5 MiB' }
    return { ok: true, mediaType: 'image/jpeg', data: bytes.toString('base64') }
  } catch (error) {
    return { ok: false, error: String(error) }
  } finally {
    clearTimeout(timeout)
    for (const win of visible) if (!win.isDestroyed()) win.showInactive()
    if (focused && active() && !main.isDestroyed()) main.focus()
  }
}
