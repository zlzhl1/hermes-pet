import type { BrowserWindow } from 'electron'
import { afterEach, expect, test, vi } from 'vitest'
const runtime = vi.hoisted(() => ({
  desktopCapturer: { getSources: vi.fn() },
  dialog: { showMessageBox: vi.fn() },
  screen: {
    getAllDisplays: vi.fn(() => [{ id: 7, label: 'Display', size: { width: 1280, height: 720 }, scaleFactor: 1 }])
  }
}))
vi.mock('electron', () => runtime)
import { capturePetScreen } from './video-pet-capture'
function windowFixture() {
  return {
    isDestroyed: vi.fn(() => false),
    isVisible: vi.fn(() => true),
    isFocused: vi.fn(() => true),
    hide: vi.fn(),
    showInactive: vi.fn(),
    focus: vi.fn()
  }
}
afterEach(() => {
  vi.useRealTimers()
  vi.clearAllMocks()
})
test('screen choice captures one frame into an unsent attachment and restores hidden windows', async () => {
  vi.useFakeTimers()
  const main = windowFixture(),
    pet = windowFixture()
  runtime.dialog.showMessageBox.mockResolvedValue({ response: 0 })
  runtime.desktopCapturer.getSources.mockImplementation(async () => {
    expect(main.hide).toHaveBeenCalledTimes(1)
    expect(pet.hide).toHaveBeenCalledTimes(1)
    return [{ display_id: '7', thumbnail: { isEmpty: () => false, toJPEG: () => Buffer.from('frame') } }]
  })
  const pending = capturePetScreen({
    main: main as unknown as BrowserWindow,
    pets: [pet as unknown as BrowserWindow],
    active: () => true
  })
  expect(
    await capturePetScreen({ main: main as unknown as BrowserWindow, pets: [], active: () => true })
  ).toMatchObject({ ok: false, error: expect.stringContaining('already') })
  await vi.advanceTimersByTimeAsync(250)
  expect(await pending).toEqual({ ok: true, mediaType: 'image/jpeg', data: Buffer.from('frame').toString('base64') })
  expect(main.showInactive).toHaveBeenCalledTimes(1)
  expect(pet.showInactive).toHaveBeenCalledTimes(1)
  expect(main.focus).toHaveBeenCalledTimes(1)
})
test('cancellation and profile changes do not capture or return another profile a screenshot', async () => {
  vi.useFakeTimers()
  const main = windowFixture()
  const host = { main: main as unknown as BrowserWindow, pets: [], active: () => true }
  runtime.dialog.showMessageBox.mockResolvedValue({ response: 1 })
  expect(await capturePetScreen(host)).toEqual({ ok: false, cancelled: true })
  expect(main.hide).not.toHaveBeenCalled()
  runtime.dialog.showMessageBox.mockResolvedValue({ response: 0 })
  let active = true
  const pending = capturePetScreen({ ...host, active: () => active })
  await vi.advanceTimersByTimeAsync(0)
  active = false
  await vi.advanceTimersByTimeAsync(250)
  expect(await pending).toEqual({ ok: false, cancelled: true })
  expect(runtime.desktopCapturer.getSources).not.toHaveBeenCalled()
  expect(main.showInactive).toHaveBeenCalledTimes(1)
  expect(main.focus).not.toHaveBeenCalled()
})
test('capture failure restores windows and allows a later retry', async () => {
  vi.useFakeTimers()
  const main = windowFixture()
  runtime.dialog.showMessageBox.mockResolvedValue({ response: 0 })
  runtime.desktopCapturer.getSources.mockRejectedValue(Error('Screen permission unavailable'))
  const pending = capturePetScreen({ main: main as unknown as BrowserWindow, pets: [], active: () => true })
  await vi.advanceTimersByTimeAsync(250)
  expect(await pending).toMatchObject({ ok: false, error: expect.stringContaining('permission') })
  expect(main.showInactive).toHaveBeenCalledTimes(1)
  runtime.dialog.showMessageBox.mockResolvedValue({ response: 1 })
  expect(
    await capturePetScreen({ main: main as unknown as BrowserWindow, pets: [], active: () => true })
  ).toMatchObject({ cancelled: true })
})
