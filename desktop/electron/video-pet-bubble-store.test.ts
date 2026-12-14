import { expect, test, vi } from 'vitest'

import { VideoPetBubbleStore } from './video-pet-bubble-store'
test('balance refresh leaves the spoken line and replay identity intact; clearing speech reveals ambient slots', () => {
  const store = new VideoPetBubbleStore()
  const speech = { id: 'speech', text: 'hello', audioRequestId: 'voice', expiresAt: 100 }
  const balance = { id: 'balance', text: 'balance', balance: { ok: false, provider: 'none' }, expiresAt: 200 }
  const environment = { id: 'env', text: 'weather', slot: 'environment' as const, expiresAt: 300 }
  store.set('pet', speech)
  store.set('pet', environment)
  store.set('pet', balance)
  expect(store.get('pet')).toBe(speech)
  expect(store.ambient('pet')).toEqual([balance, environment])
  store.delete('pet')
  expect(store.has('pet')).toBe(false)
  expect(store.ambient('pet')).toHaveLength(2)
  store.clear()
  expect(store.ambient('pet')).toEqual([])
})

test('priority speech interrupts and restores only the remaining time, without replaying sound', () => {
  vi.useFakeTimers()

  try {
    const changed = vi.fn()
    const store = new VideoPetBubbleStore(changed)

    const say = (id: string, source: 'whisper' | 'notify' | 'broadcast') =>
      store.set('p', {
        id,
        text: id,
        source,
        expiresAt: Date.now() + 1000,
        audioRequestId: 'a',
        audioUrl: 'data:audio'
      })

    say('first', 'whisper')
    vi.advanceTimersByTime(400)
    say('second', 'whisper')
    say('urgent', 'notify')
    say('script', 'broadcast')
    expect(store.get('p')?.id).toBe('script')
    vi.advanceTimersByTime(1000)
    expect(store.get('p')?.id).toBe('urgent')
    vi.advanceTimersByTime(1000)
    expect(store.get('p')).toMatchObject({ id: 'first', audioUrl: undefined, expiresAt: Date.now() + 600 })
    vi.advanceTimersByTime(600)
    expect(store.get('p')?.id).toBe('second')
    say('other', 'notify')
    store.delete('p')
    vi.advanceTimersByTime(5000)
    expect(changed).toHaveBeenCalledTimes(3)
    say('again', 'whisper')
    say('next', 'notify')
    store.retain(['different'])
    expect(store.has('p')).toBe(false)
    expect(vi.getTimerCount()).toBe(0)
  } finally {
    vi.useRealTimers()
  }
})
