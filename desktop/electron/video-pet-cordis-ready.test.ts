import { Context } from '@deepseek-ai/cordis'
import { expect, test } from 'vitest'
import { awaitPetExtension } from './video-pet-cordis-ready'

test('activation observes Cordis traced fiber events when a required service arrives later', async () => {
  const context = new Context()
  const controller = new AbortController()
  let started = false
  const fiber = context.plugin({
    inject: ['petDelayedService'],
    apply() {
      started = true
    }
  })
  try {
    await fiber.await()
    expect(started).toBe(false)
    const ready = awaitPetExtension(context, fiber, controller.signal)
    context.provide('petDelayedService', {})
    await ready
    expect(started).toBe(true)
  } finally {
    controller.abort()
    await context.fiber.dispose()
  }
})
