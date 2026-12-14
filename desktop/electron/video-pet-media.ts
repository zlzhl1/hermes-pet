import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { pipeline } from 'node:stream/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { validPetConfigId } from './video-pet-config'
import { petCompatFailure } from './video-pet-compat-state'
export class PetMediaResponse {
  constructor(
    readonly file: string,
    readonly contentType: string
  ) {}
}
interface MediaRequest {
  entry: string
  kind: 'video' | 'image' | 'resource'
  name: string
}
interface MediaRouteResult {
  status?: number
  body: unknown
}
/** Resolve names through the imported catalog, never concatenate an HTTP path onto disk. */
export function petMediaRoute(
  route: string,
  method: string,
  read: (request: MediaRequest) => PetMediaResponse | undefined,
  url?: URL
): MediaRouteResult | undefined {
  if (
    route === 'logo' ||
    route === 'character' ||
    (/^(font|sound|pic)\//.test(route) && !route.startsWith('pic/memes/'))
  ) {
    if (!['GET', 'HEAD'].includes(method))
      return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
    let name: string
    try {
      name = decodeURIComponent(route)
    } catch {
      return { status: 400, body: petCompatFailure('bad-request', 'Invalid asset name.') }
    }
    const requested = url?.searchParams.get('root')?.trim()
    if (route === 'character' && !requested)
      return { status: 400, body: petCompatFailure('bad-request', 'Asset root is required.') }
    const entry = requested || 'main'
    const leaf = name.split('/').at(-1)!
    if (
      !validPetConfigId(entry) ||
      /[\\\x00-\x1f]/.test(name) ||
      name.split('/').length > 2 ||
      leaf === '.' ||
      leaf === '..'
    )
      return { status: 400, body: petCompatFailure('bad-request', 'Invalid asset name.') }
    const media =
      read({ entry, kind: 'resource', name }) ??
      (name === 'logo' && entry !== 'main' ? read({ entry: 'main', kind: 'resource', name }) : undefined)
    return media
      ? { body: media }
      : { status: 404, body: petCompatFailure('not-found', 'Asset not found in this pet pack.') }
  }
  if (!route.startsWith('thumb/') && !route.startsWith('pic/memes/')) return undefined
  if (!['GET', 'HEAD'].includes(method))
    return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
  let parts: string[]
  try {
    parts = route.split('/').map(decodeURIComponent)
  } catch {
    return { status: 400, body: petCompatFailure('bad-request', 'Invalid asset path.') }
  }
  const video = parts[0] === 'thumb'
  const segments = parts.slice(video ? 1 : 2)
  const entry = segments.length === 1 && !video ? 'main' : segments[0]
  const filename = segments.length === 1 && !video ? segments[0] : segments[1]
  if (
    (video && segments.length !== 2) ||
    (!video && ![1, 2].includes(segments.length)) ||
    !validPetConfigId(entry ?? '') ||
    !filename ||
    /[\\/\x00-\x1f]/.test(filename)
  )
    return { status: 400, body: petCompatFailure('bad-request', 'Invalid asset path.') }
  const suffix = video ? /\.(webm|mov)$/i : /\.png$/i
  if (!suffix.test(filename)) return { status: 400, body: petCompatFailure('bad-request', 'Unsupported asset format.') }
  const result = read({ entry, kind: video ? 'video' : 'image', name: filename.replace(suffix, '') })
  return result
    ? { body: result }
    : { status: 404, body: petCompatFailure('not-found', 'Asset not found in this pet pack.') }
}
function byteRange(header: string | undefined, size: number): { start: number; end: number } | false | undefined {
  if (!header) return undefined
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match || (!match[1] && !match[2]) || !size) return false
  let start: number, end: number
  if (!match[1]) {
    const count = Number(match[2])
    if (!Number.isSafeInteger(count) || count <= 0) return false
    start = Math.max(0, size - count)
    end = size - 1
  } else {
    start = Number(match[1])
    end = match[2] ? Number(match[2]) : size - 1
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= size || end < start)
    return false
  return { start, end: Math.min(size - 1, end) }
}
export async function sendPetMedia(
  media: PetMediaResponse,
  request: IncomingMessage,
  response: ServerResponse,
  signal: AbortSignal
): Promise<void> {
  const info = await stat(media.file)
  if (!info.isFile()) throw Error('Pet media is unavailable.')
  const range = byteRange(request.headers.range, info.size)
  const headers: Record<string, string | number> = {
    'content-type': media.contentType,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'accept-ranges': 'bytes'
  }
  if (range === false) {
    response.writeHead(416, { ...headers, 'content-range': 'bytes */' + info.size })
    response.end()
    return
  }
  const start = range?.start ?? 0,
    end = range?.end ?? info.size - 1
  headers['content-length'] = Math.max(0, end - start + 1)
  if (range) headers['content-range'] = 'bytes ' + start + '-' + end + '/' + info.size
  response.writeHead(range ? 206 : 200, headers)
  if (request.method === 'HEAD' || !info.size) {
    response.end()
    return
  }
  await pipeline(createReadStream(media.file, { start, end }), response, { signal })
}
