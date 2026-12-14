import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { prepareVideoPetChatImage } from './video-pet-chat-image'
let width = 2,
  height = 2
const drawn: number[][] = []
beforeEach(() => {
  width = 2
  height = 2
  drawn.length = 0
  vi.stubGlobal(
    'Image',
    class {
      naturalWidth = width
      naturalHeight = height
      onload?: () => void
      set src(_value: string) {
        queueMicrotask(() => this.onload?.())
      }
    }
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      ({
        drawImage: (_image: unknown, _x: number, _y: number, w: number, h: number) => drawn.push([w, h])
      }) as unknown as CanvasRenderingContext2D
  )
  vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/jpeg;base64,anBlZw==')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
test('keeps small original bytes and animated image media while producing only a thumbnail preview', async () => {
  const result = await prepareVideoPetChatImage(new File(['GIF89a'], 'motion.gif', { type: 'image/gif' }))
  expect(result).toMatchObject({ mediaType: 'image/gif', data: btoa('GIF89a'), resized: false })
  expect(drawn).toEqual([[2, 2]])
})
test('reduces a high-resolution image to the original 2048-pixel budget without enlarging its preview', async () => {
  width = 4096
  height = 1024
  const result = await prepareVideoPetChatImage(new File(['png'], 'large.png', { type: 'image/png' }))
  expect(result).toMatchObject({ mediaType: 'image/jpeg', data: 'anBlZw==', resized: true })
  expect(drawn).toEqual([
    [96, 24],
    [2048, 512]
  ])
})
test('rejects unsupported files before decoding and never sends an oversized quality-floor result', async () => {
  await expect(prepareVideoPetChatImage(new File(['svg'], 'x.svg', { type: 'image/svg+xml' }))).rejects.toThrow('PNG')
  width = 4096
  vi.mocked(HTMLCanvasElement.prototype.toDataURL).mockReturnValue('data:image/jpeg;base64,' + 'A'.repeat(7000000))
  await expect(prepareVideoPetChatImage(new File(['png'], 'x.png', { type: 'image/png' }))).rejects.toThrow('5 MiB')
})
