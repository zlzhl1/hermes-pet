import { PetConfigError, petConfigInstances } from './video-pet-config'
import { normalizeVideoPetFont } from './video-pet-font'
import { videoPetTrayPreference } from './video-pet-host-preferences'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import type { VideoPet, VideoPetSettings } from './video-pet-types'
import { normalizeVideoPetWorkPreferences } from './video-pet-work-preferences'
import { validVideoPetWorkTexts, videoPetWorkTexts } from './video-pet-work-text'

type Config = Record<string, unknown>

const booleans = [
  'notificationsEnabled',
  'notifyWhenFocused',
  'clickSoundEnabled',
  'nameTooltipEnabled',
  'automationSilent',
  'whisperImageEnabled',
  'chatImageEnabled',
  'chatAnimationEnabled',
  'confineToScreen',
  'voiceEnabled',
  'voiceWhisperEnabled',
  'voiceTodoEnabled',
  'voiceNotifyEnabled',
  'trayEnabled'
]

export const PET_GLOBAL_KEYS = [
  'physics',
  'animationWeights',
  'font',
  'confineToScreen',
  'voiceEnabled',
  'voiceName',
  'voiceVolume',
  'voiceWhisperEnabled',
  'voiceTodoEnabled',
  'voiceNotifyEnabled',
  'speechProvider',
  'balanceProvider',
  'whisperImageEnabled',
  'chatImageEnabled',
  'chatAnimationEnabled',
  'chatImageLimit',
  'chatMemoryRounds',
  'memory',
  'whisperModel',
  'chatModel',
  'eventsRefreshSec'
]

function object(value: unknown): Config {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Config) : {}
}

function numeric(value: unknown, min: number, max = Infinity): boolean {
  const n = Number(value)

  return Number.isFinite(n) && n >= min && n <= max
}

function model(value: unknown): boolean {
  const m = object(value)

  return typeof m.provider === 'string' && typeof m.model === 'string' && !m.provider.trim() === !m.model.trim()
}

function physics(value: unknown): boolean {
  const p = object(value)

  return (
    numeric(p.gravity, 0) &&
    numeric(p.restitution, 0, 1) &&
    numeric(p.groundFriction, 0) &&
    numeric(p.throwPower, Number.MIN_VALUE) &&
    typeof p.ceilingBounce === 'boolean' &&
    typeof p.petCollision === 'boolean' &&
    ['hapticEnabled', 'tiltGravity', 'shakeThrow', 'dragSpring', 'impactAnimEnabled', 'flightTilt'].every(
      key => p[key] === undefined || typeof p[key] === 'boolean'
    )
  )
}

function memory(value: unknown): boolean {
  const m = object(value),
    pc = object(m.powercontext)

  return (
    typeof m.provider === 'string' &&
    !!m.provider.trim() &&
    typeof pc.endpoint === 'string' &&
    /^https?:\/\/\S+$/i.test(pc.endpoint.trim()) &&
    typeof pc.token === 'string' &&
    typeof pc.optimizeQuery === 'boolean'
  )
}

const validators: Record<string, (value: unknown) => boolean> = {
  eventsRefreshSec: value =>
    ['balance', 'sleepTalk', 'whisper'].every(
      key => object(value)[key] === undefined || numeric(object(value)[key], Number.MIN_VALUE, 2147483)
    ) && Object.keys(object(value)).length > 0,
  revealScheme: value => typeof value === 'string' && /^[a-z][a-z0-9+.-]{0,63}$/i.test(value),
  animations: value => !!value && typeof value === 'object' && !Array.isArray(value),
  ...Object.fromEntries(
    ['sleepStartTexts', 'sleepEndTexts', 'sleepRefuseTexts'].map(key => [
      key,
      (value: unknown) => Array.isArray(value) && value.every(line => typeof line === 'string')
    ])
  ),
  whisperPrompt: value => typeof value === 'string' && value.length <= 8000,
  memes: value =>
    !!value &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.values(value).every(description => typeof description === 'string'),
  workStatusTexts: validVideoPetWorkTexts,
  ...Object.fromEntries(booleans.map(key => [key, (value: unknown) => typeof value === 'boolean'])),
  menu: value => Array.isArray(value) && value.every(item => typeof item === 'string' && !!item.trim()),
  voiceName: value => typeof value === 'string' && /^[a-z0-9][a-z0-9-]*\/[^\s/]+$/.test(value),
  speechProvider: value => typeof value === 'string' && !!value.trim(),
  balanceProvider: value => typeof value === 'string' && value === value.trim() && value.length <= 64,
  environmentCity: value => typeof value === 'string' && value.trim().length <= 32,
  voiceVolume: value => typeof value === 'number' && numeric(value, 0, 1),
  chatMemoryRounds: value => numeric(value, 0),
  chatImageLimit: value => numeric(value, 0),
  animationWeights: value => ['idle', 'turn', 'move'].every(key => numeric(object(value)[key], 0)),
  physics,
  font: value => {
    const f = object(value)

    return (
      ['candy', 'yahei', 'youyuan', 'kaiti', 'simsun', 'comic', 'system'].includes(String(f.family)) &&
      numeric(f.size, 4, 200) &&
      typeof f.followPet === 'boolean'
    )
  },
  whisperModel: model,
  chatModel: model,
  memory
}

function cleanField(key: string, value: unknown): unknown {
  if (key === 'whisperModel' || key === 'chatModel') {
    const m = object(value)

    return { provider: String(m.provider).trim(), model: String(m.model).trim() }
  }

  if (key === 'animationWeights') {
    return Object.fromEntries(['idle', 'turn', 'move'].map(k => [k, Number(object(value)[k])]))
  }

  if (key === 'chatMemoryRounds' || key === 'chatImageLimit') {
    return Number(value)
  }

  if (key === 'environmentCity') {
    return String(value).trim()
  }

  if (key === 'memory') {
    const m = object(value),
      p = object(m.powercontext)

    return {
      provider: String(m.provider).trim(),
      powercontext: {
        endpoint: String(p.endpoint).trim(),
        token: String(p.token).trim(),
        optimizeQuery: p.optimizeQuery
      }
    }
  }

  return value
}

/** A settings form owns only fields it submitted; hand-edited extension fields survive. */
export function petUserConfig(raw: unknown, existing: Config): Config {
  const value = object(raw)
  petConfigInstances(value.pets)
  const result: Config = { ...existing, pets: value.pets }

  for (const [key, validate] of Object.entries(validators)) {
    if (value[key] === undefined) {
      continue
    }

    if (!validate(value[key])) {
      throw new PetConfigError('bad-request', 'Invalid configuration field: ' + key)
    }

    result[key] =
      key === 'eventsRefreshSec' ? { ...object(existing[key]), ...object(value[key]) } : cleanField(key, value[key])
  }

  return result
}

/** Pack-owned fields override the main defaults; main-only preferences stay global. */
export function petEffectiveConfig(main: Config, own: Config): Config {
  return {
    ...Object.fromEntries(PET_GLOBAL_KEYS.filter(key => Object.hasOwn(main, key)).map(key => [key, main[key]])),
    ...own,
    ...Object.fromEntries(
      [
        'clickSoundEnabled',
        'nameTooltipEnabled',
        'notificationsEnabled',
        'notifyWhenFocused',
        'automationSilent',
        'trayEnabled',
        'environmentCity'
      ]
        .filter(key => Object.hasOwn(main, key))
        .map(key => [key, main[key]])
    )
  }
}

export function petConfigSettings(config: Config, pet: VideoPet): Partial<VideoPetSettings> {
  const previous = normalizeVideoPetSpeech(pet.settings.speech)
  const intervals = object(config.eventsRefreshSec)

  const speech = normalizeVideoPetSpeech(
    {
      ...config,
      whisperPrompt: previous.whisperPrompt,
      whisperEnabled: previous.whisperEnabled,
      chatMemoryProvider: object(config.memory).provider,
      whisperIntervalSec: intervals.whisper,
      sleepTalkIntervalSec: intervals.sleepTalk
    },
    previous
  )

  return {
    font: normalizeVideoPetFont(config.font, normalizeVideoPetFont(pet.settings.font)),
    workStatusTexts: videoPetWorkTexts(config.workStatusTexts, pet.settings.workStatusTexts),
    ...normalizeVideoPetWorkPreferences(config, pet.settings),
    ...videoPetTrayPreference(config, pet.settings.trayEnabled !== false),
    clickSoundEnabled:
      typeof config.clickSoundEnabled === 'boolean' ? config.clickSoundEnabled : pet.settings.clickSoundEnabled,
    nameTooltipEnabled:
      typeof config.nameTooltipEnabled === 'boolean' ? config.nameTooltipEnabled : pet.settings.nameTooltipEnabled,
    speech,
    menu: Array.isArray(config.menu) ? (config.menu as string[]) : pet.settings.menu,
    balanceIntervalSec: typeof intervals.balance === 'number' ? intervals.balance : pet.settings.balanceIntervalSec,
    balanceProvider: typeof config.balanceProvider === 'string' ? config.balanceProvider : pet.settings.balanceProvider,
    environmentCity: typeof config.environmentCity === 'string' ? config.environmentCity : pet.settings.environmentCity,
    physics: {
      ...pet.settings.physics,
      ...object(config.physics),
      ...(typeof config.confineToScreen === 'boolean' ? { confineToScreen: config.confineToScreen } : {})
    }
  }
}
