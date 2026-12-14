import { expect, test, vi } from 'vitest'

import { VideoPetCompatibility } from './video-pet-compat'
import { VIDEO_PET_DEFAULT_SETTINGS } from './video-pet-types'

// This fixture uses an isolated library boundary. Never run reset, reload, sleep or delete against the user's server.
const endpoints = {
  GET: [
    'state',
    'config',
    'config/meta',
    'config/defaults',
    'models',
    'quit',
    'voice/voices',
    'voice/hear-providers',
    'balance/providers',
    'memory/providers',
    'menu/events?owner=a&wait=0',
    'pose?pet=a.b',
    'playback/unknown',
    'chat?pet=a.b&rounds=0',
    'chat/memory',
    'todos'
  ],
  PUT: ['config'],
  PATCH: ['todos/abc'],
  DELETE: ['todos/abc', 'work-status', 'menu/item?owner=a', 'chat?pet=a.b&ts=42&ts=42', 'chat/memory'],
  POST: [
    'config',
    'pet-display',
    'pet-config',
    'pet-avatar?root=main',
    'reload',
    'quit',
    'reveal',
    'focus-browser',
    'focus-session',
    'page-visible',
    'menu/item',
    'menu/click',
    'voice/speak',
    'voice/hear',
    'work-status',
    'todos',
    'playback/unknown/report',
    ...[
      'whisper',
      'broadcast',
      'bubble/clear',
      'sleep',
      'wake',
      'pose/report',
      'throw',
      'position',
      'anim',
      'balance',
      'environment',
      'lock',
      'lock/release',
      'chat'
    ].map(key => key + '?pet=missing&surface=any')
  ]
}

test('v0.4.13 script verbs dispatch on loopback, preserving protocol errors vs domain failures', async () => {
  const execute = vi.fn(() => ({ ok: true }))

  const host = new VideoPetCompatibility({
    snapshot: () => ({
      scope: 'sandbox',
      pets: [
        {
          id: 'id',
          legacyId: 'a.b',
          bodyWidthRatio: 0.375,
          settings: { ...VIDEO_PET_DEFAULT_SETTINGS, balanceEnabled: false },
          clips: [],
          cues: {}
        }
      ]
    }),
    execute,
    lockChanged: () => {}
  })

  try {
    const root = await host.start(0)

    for (const [method, paths] of Object.entries(endpoints))
      {for (const path of paths) {
        const url = root + '/' + path

        const request = await fetch(url, {
          method,
          headers: { 'content-type': 'application/json' },
          body: method === 'GET' || method === 'DELETE' ? undefined : '{}'
        })

        expect(request.status, method + ' ' + path).toBe(method === 'DELETE' && path === 'work-status' ? 204 : 200)

        if (request.status !== 204) {
          const result = await request.json()
          expect(result, method + ' ' + path).toBeTypeOf('object')

          if (path.includes('playback/unknown')) {expect(result.reason).toBe('unknown-playback')}

          if (path === 'menu/events?owner=a&wait=0') {expect(result.reason).toBe('unknown-owner')}

          if (path === 'quit' && method === 'GET') {expect(result.canQuit).toBe(false)}
        }

        const wrong = await fetch(url, { method: 'OPTIONS' })
        expect(wrong.status, 'OPTIONS ' + path).toBe(405)
        await wrong.arrayBuffer()
      }}

    for (const path of [
      'logo',
      'character?root=main',
      'pic/a.png',
      'pic/memes/main/a.png',
      'sound/click.wav',
      'font/regular.ttf',
      'thumb/main/missing.webm'
    ]) {
      const absent = await fetch(root + '/' + path)
      expect(absent.status, path).toBe(404)
      expect((await absent.json()).message, path).not.toBe('Unknown endpoint.')
    }

    const invalid = await fetch(root + '/attachment?id=bad')
    expect(invalid.status).toBe(400)
    expect((await fetch(root + '/missing')).status).toBe(404)
  } finally {
    host.close()
  }
}, 30000)
