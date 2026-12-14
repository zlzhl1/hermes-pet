import { randomUUID } from 'node:crypto'

import { petCompatFailure } from './video-pet-compat-state'
import { normalizeVideoPetFont } from './video-pet-font'
import { normalizeVideoPetSpeech, type VideoPetUtterance } from './video-pet-speech'
import type { VideoPet } from './video-pet-types'
import { normalizeVideoPetWorkPreferences } from './video-pet-work-preferences'

export function petCompatId(pet: VideoPet, pets: VideoPet[]): string {
  return pet.legacyId && pets.filter(item => item.legacyId === pet.legacyId).length === 1 ? pet.legacyId : pet.id
}

export function petCompatConfig(pets: VideoPet[]) {
  const entries = new Map<string, VideoPet[]>()
  pets.forEach((pet, index) => {
    const entry = pet.entryId ?? (index === 0 ? 'main' : petCompatId(pet, pets))
    entries.set(entry, [...(entries.get(entry) ?? []), pet])
  })

  return Object.fromEntries(
    [...entries].map(([entry, group]) => {
      const pet = group[0]
      const speech = normalizeVideoPetSpeech(pet.settings.speech)
      const { memoryEndpoint, memoryToken, memoryOptimizeQuery, ...legacySpeech } = speech

      return [
        entry,
        {
          ...legacySpeech,
          font: normalizeVideoPetFont(pet.settings.font),
          workStatusTexts: pet.settings.workStatusTexts,
          ...normalizeVideoPetWorkPreferences(pet.settings),
          trayEnabled: pet.settings.trayEnabled !== false,
          clickSoundEnabled: pet.settings.clickSoundEnabled !== false,
          nameTooltipEnabled: pet.settings.nameTooltipEnabled !== false,
          voiceName: speech.voiceName || 'hermes/default',
          whisperPrompt: pet.entryPrompt ?? speech.whisperPrompt,
          whisperModel: { provider: speech.whisperProvider, model: speech.whisperModel },
          chatModel: { provider: speech.chatProvider, model: speech.chatModel },
          memory: {
            provider: speech.chatMemoryProvider,
            powercontext: {
              endpoint: memoryEndpoint,
              token: memoryToken,
              optimizeQuery: memoryOptimizeQuery
            }
          },
          eventsRefreshSec: {
            balance: pet.settings.balanceIntervalSec ?? 1800,
            whisper: speech.whisperIntervalSec,
            sleepTalk: speech.sleepTalkIntervalSec
          },
          menu: pet.settings.menu,
          balanceProvider: pet.settings.balanceProvider ?? '',
          environmentCity: pet.settings.environmentCity ?? '',
          physics: pet.settings.physics,
          confineToScreen: pet.settings.physics.confineToScreen,
          animations: pet.cues,
          memes: Object.fromEntries((pet.images ?? []).map(image => [image.name, image.description])),
          pets: group.map(instance => ({
            id: petCompatId(instance, pets),
            name: instance.settings.name,
            ...(JSON.stringify(instance.settings.menu) !== JSON.stringify(pet.settings.menu)
              ? { menu: instance.settings.menu }
              : {}),
            size: instance.settings.width,
            sizePercent: instance.settings.widthPercent,
            display: { app: 'web', desktop: 'desktop', both: 'both', hidden: 'none' }[instance.settings.placement],
            fixedEnabled: instance.settings.fixed,
            balanceEnabled: instance.settings.balanceEnabled !== false,
            workStatusEnabled: instance.settings.workStatusEnabled,
            whisperEnabled: normalizeVideoPetSpeech(instance.settings.speech).whisperEnabled,
            whisperPrompt:
              instance.settings.speech?.whisperPrompt === instance.entryPrompt
                ? ''
                : normalizeVideoPetSpeech(instance.settings.speech).whisperPrompt,
            position: {
              corner: instance.settings.corner,
              marginX: instance.settings.marginX,
              marginY: instance.settings.marginY
            }
          }))
        }
      ]
    })
  )
}

export function petCompatBroadcast(pet: VideoPet, body: Record<string, unknown>) {
  if (typeof body.text !== 'string' || !body.text.trim()) {
    return petCompatFailure('bad-request', 'text must not be empty.')
  }

  const duration = body.duration ?? 10_000

  if (typeof duration !== 'number' || !Number.isFinite(duration) || duration < 0) {
    return petCompatFailure('bad-request', 'duration must be a nonnegative number.')
  }

  const requestedImage = typeof body.image === 'string' ? body.image.trim() : ''
  const requestedUrl = typeof body.url === 'string' ? body.url.trim() : ''

  if (requestedImage && requestedUrl) {
    return petCompatFailure('bad-request', 'image and url are mutually exclusive.')
  }

  const image = requestedImage ? pet.images?.find(image => image.name === requestedImage) : undefined

  if (requestedImage && !image) {
    return petCompatFailure('unknown-image', 'Image not found in this pet pack.')
  }

  let imageUrl = image?.url

  if (requestedUrl) {
    try {
      const url = new URL(requestedUrl)

      if (!['http:', 'https:'].includes(url.protocol)) {
        return petCompatFailure('bad-request', 'Image URLs must use HTTP or HTTPS.')
      }

      imageUrl = url.href
    } catch {
      return petCompatFailure('bad-request', 'Invalid image URL.')
    }
  }

  const surface = body.surface === 'desktop' || body.surface === 'web' ? body.surface : undefined

  const utterance: VideoPetUtterance = {
    id: randomUUID(),
    text: body.text.trim(),
    imageUrl,
    source: 'broadcast',
    anim: body.anim !== false,
    surface,
    expiresAt: Date.now() + duration
  }

  return {
    ok: true as const,
    utterance,
    duration,
    animate: body.anim !== false,
    speak: body.speak === true && surface !== undefined,
    leaf: {
      text: utterance.text,
      image: image?.name,
      url: body.url,
      duration,
      anim: body.anim !== false,
      ...(body.speak === true && surface ? { voiceTo: surface } : {})
    }
  }
}
