import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { afterEach, expect, test } from 'vitest'
import { VideoPetLibrary } from './video-pet-library'
import { VideoPetCompatibility } from './video-pet-compat'
import { PetConfigError } from './video-pet-config'
const roots: string[] = []
const hosts: VideoPetCompatibility[] = []
afterEach(async () => {
  for (const host of hosts.splice(0)) host.close()
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})
async function fixture() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'hermes-pet-media-'))
  roots.push(root)
  const library = new VideoPetLibrary(path.join(root, 'data'))
  const clips: Buffer[] = []
  const image = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yfrkAAAAASUVORK5CYII=',
    'base64'
  )
  for (const name of ['main', 'cat.extra']) {
    const folder = path.join(root, name)
    await mkdir(path.join(folder, 'webm'), { recursive: true })
    await mkdir(path.join(folder, 'memes'))
    for (const dir of ['fonts', 'sound', 'pic']) await mkdir(path.join(folder, dir))
    await writeFile(path.join(folder, 'fonts', 'sample.woff2'), Buffer.from('wOF2-test-font'))
    await writeFile(path.join(folder, 'sound', 'click.wav'), Buffer.from('RIFF-test-sound'))
    await writeFile(path.join(folder, 'pic', 'notice.png'), image)
    await writeFile(path.join(folder, 'logo.png'), image)
    await writeFile(path.join(folder, 'character.png'), image)

    const clip = Buffer.concat([
      Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
      Buffer.from('V_VP9'),
      Buffer.from([0x53, 0xc0, 0x81, 1]),
      Buffer.from(name)
    ])
    clips.push(clip)
    await writeFile(path.join(folder, 'webm', '你好 idle.webm'), clip)
    await writeFile(path.join(folder, 'memes', '茶.png'), image)
    await writeFile(
      path.join(folder, 'config.jsonc'),
      JSON.stringify({ pets: [{ id: name }], animations: { idle: ['你好 idle'] }, memes: { 茶: 'tea' } })
    )
    await library.importPack('work', path.join(folder, 'config.jsonc'))
  }
  const create = (scope: string) =>
    new VideoPetCompatibility({
      snapshot: () => library.snapshot(scope),
      readMedia: request => library.compatibilityMedia(scope, request),
      execute: (action, _pet, body) => {
        try {
          if (action === 'pet-avatar') library.saveAvatar(scope, String(body.entry), body.base64)
          return { ok: true }
        } catch (error) {
          return { ok: false, reason: error instanceof PetConfigError ? error.reason : 'generate-error' }
        }
      },
      lockChanged: () => {}
    })
  const host = create('work'),
    other = create('other')
  hosts.push(host, other)
  return { url: await host.start(0), other: await other.start(0), clips, image, library, root }
}
test('old animation and meme URLs serve the owning pack bytes, HEAD and video ranges', async () => {
  const { url, clips, image } = await fixture()
  const clipUrl = url + '/thumb/cat.extra/' + encodeURIComponent('你好 idle') + '.webm'
  const full = await fetch(clipUrl)
  expect(full.headers.get('content-type')).toBe('video/webm')
  expect(Buffer.from(await full.arrayBuffer())).toEqual(clips[1])
  const range = await fetch(clipUrl, { headers: { range: 'bytes=4-8' } })
  expect(range.status).toBe(206)
  expect(range.headers.get('content-range')).toBe('bytes 4-8/' + clips[1].length)
  expect(Buffer.from(await range.arrayBuffer())).toEqual(clips[1].subarray(4, 9))
  const suffix = await fetch(clipUrl, { headers: { range: 'bytes=-3' } })
  expect(Buffer.from(await suffix.arrayBuffer())).toEqual(clips[1].subarray(-3))
  const head = await fetch(clipUrl, { method: 'HEAD' })
  expect(head.headers.get('content-length')).toBe(String(clips[1].length))
  expect(await head.text()).toBe('')
  expect((await fetch(clipUrl, { headers: { range: 'bytes=999999-' } })).status).toBe(416)
  const mov = await fetch(clipUrl.replace('.webm', '.mov'))
  expect(mov.headers.get('content-type')).toBe('video/webm')
  expect(Buffer.from(await mov.arrayBuffer())).toEqual(clips[1])
  for (const imageUrl of [
    '/pic/memes/' + encodeURIComponent('茶') + '.png',
    '/pic/memes/cat.extra/' + encodeURIComponent('茶') + '.png'
  ]) {
    const response = await fetch(url + imageUrl)
    expect(response.headers.get('content-type')).toBe('image/png')
    expect(Buffer.from(await response.arrayBuffer())).toEqual(image)
  }
})
test('asset paths cannot escape catalogs or cross profiles and unknown packs never fall back to main', async () => {
  const { url, other } = await fixture()
  const asset = '/thumb/cat.extra/' + encodeURIComponent('你好 idle') + '.webm'
  expect((await fetch(other + asset)).status).toBe(404)
  expect((await fetch(url + asset.replace('cat.extra', 'unknown'))).status).toBe(404)
  expect((await fetch(url + '/thumb/cat.extra/%2e%2e%5cprivate.webm')).status).toBe(400)
  expect((await fetch(url + '/thumb/cat.extra/%ZZ.webm')).status).toBe(400)
  expect((await fetch(url + '/thumb/cat.extra/x/y.webm')).status).toBe(400)
  expect((await fetch(url + asset, { method: 'POST' })).status).toBe(405)
  expect((await fetch(url + asset, { headers: { origin: 'https://untrusted.example' } })).status).toBe(403)
})

test('fonts, sounds, images and uploaded avatars survive restart and pack updates', async () => {
  const { url, library, root, image } = await fixture()
  for (const [route, type, bytes] of [
    ['/font/sample.woff2', 'font/woff2', Buffer.from('wOF2-test-font')],
    ['/sound/click.wav', 'audio/wav', Buffer.from('RIFF-test-sound')],
    ['/pic/notice.png', 'image/png', image],
    ['/logo?root=cat.extra', 'image/png', image],
    ['/character?root=cat.extra', 'image/png', image]
  ] as const) {
    const response = await fetch(url + route)
    expect(response.headers.get('content-type')).toBe(type)
    expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true)
  }
  const uploaded = Buffer.concat([image, Buffer.from('uploaded avatar')])
  const avatar = (entry: string, base64: string) =>
    fetch(url + '/pet-avatar?root=' + entry, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ base64 })
    })
  expect(await (await avatar('cat.extra', uploaded.toString('base64'))).json()).toEqual({ ok: true })
  expect(await (await avatar('main', uploaded.toString('base64'))).json()).toMatchObject({
    ok: false,
    reason: 'bad-request'
  })
  expect(await (await avatar('cat.extra', 'invalid')).json()).toMatchObject({ ok: false, reason: 'bad-request' })
  expect((await avatar('cat.extra', Buffer.alloc(768 * 1024 + 1).toString('base64'))).status).toBe(413)
  await library.importPack('work', path.join(root, 'cat.extra', 'config.jsonc'))
  const avatarResponse = await fetch(url + '/logo?root=cat.extra')
  expect(Buffer.from(await avatarResponse.arrayBuffer())).toEqual(uploaded)
  const restarted = new VideoPetLibrary(path.join(root, 'data'))
  expect(restarted.snapshot('work')).toEqual(library.snapshot('work'))
  expect(restarted.compatibilityMedia('other', { entry: 'cat.extra', kind: 'resource', name: 'logo' })).toBeUndefined()
  expect(
    restarted.compatibilityMedia('work', { entry: 'cat.extra', kind: 'resource', name: 'logo' })?.contentType
  ).toBe('image/png')
})

test('large imported fonts stream completely and aborted clients do not break later requests', async () => {
  const { root, library, url } = await fixture()
  const bytes = Buffer.alloc(4_083_908, 42)
  await writeFile(path.join(root, 'main', 'fonts', 'large.ttf'), bytes)
  await library.importPack('work', path.join(root, 'main', 'config.jsonc'))
  const address = url + '/font/large.ttf'
  const controller = new AbortController()
  const partial = await fetch(address, { signal: controller.signal })
  await partial.body!.getReader().read()
  controller.abort()
  const response = await fetch(address)
  expect(response.status).toBe(200)
  expect(Buffer.from(await response.arrayBuffer()).equals(bytes)).toBe(true)
  expect((await fetch(url + '/state')).ok).toBe(true)
})
