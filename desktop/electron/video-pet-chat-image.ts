import { createHash } from 'node:crypto'
export interface PetChatImageRef {
  attachmentId: string
  mediaType: string
  bytes: number
  width: number
  height: number
}
export interface PetChatImage {
  ref: PetChatImageRef
  dataUrl: string
  bytes: Buffer
}
export class PetImageResponse {
  constructor(
    readonly bytes: Buffer,
    readonly contentType: string
  ) {}
}
export function petImageType(bytes: Buffer): string | undefined {
  if (bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return 'image/png'
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'image/jpeg'
  if (['GIF87a', 'GIF89a'].includes(bytes.toString('ascii', 0, 6))) return 'image/gif'
  if (bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
}
export function petChatImage(
  raw: unknown,
  dimensions: (bytes: Buffer) => { width: number; height: number }
): PetChatImage {
  if (!raw || typeof raw !== 'object') throw Error('attachment must contain mediaType and base64 data.')
  const { mediaType, data } = raw as Record<string, unknown>
  if (
    typeof mediaType !== 'string' ||
    !['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(mediaType) ||
    typeof data !== 'string' ||
    !data.length ||
    data.length > 7000000
  )
    throw Error('Invalid image attachment.')
  const bytes = Buffer.from(data, 'base64')
  if (
    !bytes.length ||
    bytes.length > 5 * 1024 * 1024 ||
    bytes.toString('base64') !== data ||
    petImageType(bytes) !== mediaType
  )
    throw Error('Invalid image data or media type.')
  const { width, height } = dimensions(bytes)
  if (
    !Number.isSafeInteger(width) ||
    !Number.isSafeInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 25000000
  )
    throw Error('Image cannot be decoded or exceeds 25 million pixels.')
  return {
    bytes,
    dataUrl: 'data:' + mediaType + ';base64,' + data,
    ref: {
      attachmentId: 'sha256:' + createHash('sha256').update(bytes).digest('hex'),
      mediaType,
      bytes: bytes.length,
      width,
      height
    }
  }
}
