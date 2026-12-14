import { normalizeVideoPetSpeech } from './video-pet-speech'
import type { VideoPetSettings } from './video-pet-types'

interface Role {
  entryId?: string
  settings: VideoPetSettings
  legacyConfig?: Record<string, unknown>
}

function overrides(role: Role, key: string) {
  return role.entryId !== 'main' && Object.hasOwn(role.legacyConfig ?? {}, key)
}

const speechKeys: Record<string, string> = {
  whisperProvider: 'whisperModel',
  chatProvider: 'chatModel',
  whisperIntervalSec: 'eventsRefreshSec',
  sleepTalkIntervalSec: 'eventsRefreshSec',
  chatMemoryProvider: 'memory',
  memoryEndpoint: 'memory',
  memoryToken: 'memory',
  memoryOptimizeQuery: 'memory'
}

// A full speech object is sent by the form even when just the persona changes.
// Compare normalized fields so an unrelated save never flattens another role's defaults.
export function videoPetSharedPatch(target: Role, updated: VideoPetSettings, sibling: Role) {
  const same = target.entryId === sibling.entryId
  const inherited = (key: string) => same || (!overrides(target, key) && !overrides(sibling, key))
  const patch: Partial<VideoPetSettings> = {}

  for (const key of [
    'clickSoundEnabled',
    'nameTooltipEnabled',
    'environmentCity',
    'balanceIntervalSec',
    'notificationsEnabled',
    'automationSilent',
    'notifyWhenFocused',
    'trayEnabled'
  ] as const) {
    if (updated[key] !== target.settings[key]) {
      Object.assign(patch, { [key]: updated[key] })
    }
  }

  for (const key of ['font', 'physics', 'balanceProvider'] as const) {
    if (inherited(key) && JSON.stringify(updated[key]) !== JSON.stringify(target.settings[key])) {
      Object.assign(patch, { [key]: updated[key] })
    }
  }

  if (same && updated.workStatusTexts !== target.settings.workStatusTexts) {
    patch.workStatusTexts = updated.workStatusTexts
  }

  if (!updated.speech) {
    return patch
  }
  const previous = normalizeVideoPetSpeech(target.settings.speech)

  const changed = Object.entries(updated.speech).filter(([key, value]) => {
    if (key === 'whisperEnabled' || key === 'whisperPrompt') {
      return false
    }

    if (key.startsWith('sleep') && key.endsWith('Texts') ? !same : !inherited(speechKeys[key] ?? key)) {
      return false
    }

    return JSON.stringify(previous[key as keyof typeof previous]) !== JSON.stringify(value)
  })

  if (changed.length) {
    patch.speech = normalizeVideoPetSpeech(Object.fromEntries(changed), sibling.settings.speech)
  }

  return patch
}
