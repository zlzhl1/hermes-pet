export interface VideoPetChatAttachment {
  mediaType: string
  data: string
  name: string
  previewUrl?: string
  resized?: boolean
}
const maxBytes = 5 * 1024 * 1024
const maxSide = 2048
const qualities = [0.85, 0.75, 0.65, 0.55]
function size(width: number, height: number, limit: number) {
  const scale = Math.min(1, limit / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
function canvasFor(image: CanvasImageSource, width: number, height: number, limit: number) {
  const canvas = document.createElement('canvas')
  Object.assign(canvas, size(width, height, limit))
  const context = canvas.getContext('2d')
  if (!context) throw Error('Image processing unavailable')
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas
}
export async function prepareVideoPetChatImage(file: File): Promise<VideoPetChatAttachment> {
  if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type))
    throw Error('Choose a PNG, JPEG, WebP or GIF image')
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(Error('Could not read the image'))
    reader.readAsDataURL(file)
  })
  const image = await new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(Error('Could not decode the image'))
    image.src = url
  })
  const { naturalWidth: width, naturalHeight: height } = image
  if (!width || !height) throw Error('Image has no pixels')
  const previewUrl = canvasFor(image, width, height, 96).toDataURL('image/jpeg', 0.72)
  if (file.size <= maxBytes && Math.max(width, height) <= maxSide)
    return { mediaType: file.type, data: url.split(',')[1], name: file.name, previewUrl, resized: false }
  const canvas = canvasFor(image, width, height, maxSide)
  for (const quality of qualities) {
    const data = canvas.toDataURL('image/jpeg', quality).split(',')[1]
    const padding = data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0
    if (Math.floor((data.length * 3) / 4) - padding <= maxBytes)
      return { mediaType: 'image/jpeg', data, name: file.name, previewUrl, resized: true }
  }
  throw Error('Could not compress this image below 5 MiB')
}
