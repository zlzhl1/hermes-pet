import {
  DEFAULT_VIDEO_PET_SLEEP_TEXTS,
  normalizeVideoPetSleepTexts,
  type VideoPetSleepTexts
} from './video-pet-sleep-texts'

export interface VideoPetSpeechSettings extends VideoPetSleepTexts {
  whisperEnabled: boolean
  whisperPrompt: string
  whisperModel: string
  whisperProvider: string
  whisperIntervalSec: number
  sleepTalkIntervalSec: number
  whisperImageEnabled: boolean
  chatMemoryRounds: number
  chatMemoryProvider: string
  memoryEndpoint: string
  memoryToken: string
  memoryOptimizeQuery: boolean
  chatModel: string
  chatProvider: string
  chatAnimationEnabled: boolean
  chatImageEnabled: boolean
  chatImageLimit: number
  voiceEnabled: boolean
  voiceWhisperEnabled: boolean
  voiceTodoEnabled: boolean
  voiceNotifyEnabled: boolean
  voiceName: string
  speechProvider: string
  voiceVolume: number
}

export const DEFAULT_VIDEO_PET_SPEECH: VideoPetSpeechSettings = {
  ...DEFAULT_VIDEO_PET_SLEEP_TEXTS,
  whisperEnabled: false,
  whisperPrompt: '用桌宠的口吻说一句简短、自然的话。不要解释你的任务。',
  whisperModel: '',
  whisperProvider: '',
  whisperIntervalSec: 300,
  sleepTalkIntervalSec: 60,
  whisperImageEnabled: true,
  chatMemoryRounds: 5,
  chatMemoryProvider: 'native',
  memoryEndpoint: 'http://127.0.0.1:8000',
  memoryToken: '',
  memoryOptimizeQuery: false,
  chatModel: '',
  chatProvider: '',
  chatAnimationEnabled: true,
  chatImageEnabled: true,
  chatImageLimit: 20,
  voiceEnabled: false,
  voiceWhisperEnabled: false,
  voiceTodoEnabled: false,
  voiceNotifyEnabled: false,
  voiceName: '',
  speechProvider: 'hermes',
  voiceVolume: 1
}

export function normalizeVideoPetSpeech(input: unknown, defaults = DEFAULT_VIDEO_PET_SPEECH): VideoPetSpeechSettings {
  const value = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
  const boolean = (key: keyof VideoPetSpeechSettings) =>
    typeof value[key] === 'boolean' ? (value[key] as boolean) : (defaults[key] as boolean)
  const text = (key: keyof VideoPetSpeechSettings, max: number) =>
    typeof value[key] === 'string' ? (value[key] as string).slice(0, max) : (defaults[key] as string)
  const number = (key: keyof VideoPetSpeechSettings, min: number, max: number) =>
    typeof value[key] === 'number' && Number.isFinite(value[key])
      ? Math.min(max, Math.max(min, value[key] as number))
      : (defaults[key] as number)

  const period = (key: 'whisperIntervalSec' | 'sleepTalkIntervalSec') => {
    const seconds = Number(value[key])
    return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 2147483) : defaults[key]
  }

  const memory = value.memory && typeof value.memory === 'object' ? (value.memory as Record<string, unknown>) : {}
  const power =
    memory.powercontext && typeof memory.powercontext === 'object'
      ? (memory.powercontext as Record<string, unknown>)
      : {}
  const memoryText = (key: 'memoryEndpoint' | 'memoryToken', nested: string, max: number) =>
    typeof power[nested] === 'string' ? power[nested].slice(0, max) : text(key, max)
  const legacyModel =
    value.whisperModel && typeof value.whisperModel === 'object'
      ? (value.whisperModel as Record<string, unknown>)
      : undefined
  return {
    ...normalizeVideoPetSleepTexts(value, defaults),
    whisperEnabled: boolean('whisperEnabled'),
    whisperPrompt: text('whisperPrompt', 8000),
    whisperModel: typeof legacyModel?.model === 'string' ? legacyModel.model.slice(0, 200) : text('whisperModel', 200),
    whisperProvider:
      typeof legacyModel?.provider === 'string' ? legacyModel.provider.slice(0, 200) : text('whisperProvider', 200),
    whisperIntervalSec: period('whisperIntervalSec'),
    sleepTalkIntervalSec: period('sleepTalkIntervalSec'),
    whisperImageEnabled: boolean('whisperImageEnabled'),
    chatMemoryRounds: Math.floor(number('chatMemoryRounds', 0, 200)),
    chatMemoryProvider:
      (typeof value.chatMemoryProvider === 'string'
        ? text('chatMemoryProvider', 100)
        : typeof memory.provider === 'string'
          ? memory.provider.slice(0, 100)
          : text('chatMemoryProvider', 100)) || 'native',
    memoryEndpoint: memoryText('memoryEndpoint', 'endpoint', 2000),
    memoryToken: memoryText('memoryToken', 'token', 4000),
    memoryOptimizeQuery:
      typeof power.optimizeQuery === 'boolean' ? power.optimizeQuery : boolean('memoryOptimizeQuery'),
    chatModel:
      typeof (value.chatModel as { model?: unknown })?.model === 'string'
        ? (value.chatModel as { model: string }).model.slice(0, 200)
        : text('chatModel', 200),
    chatProvider:
      typeof (value.chatModel as { provider?: unknown })?.provider === 'string'
        ? (value.chatModel as { provider: string }).provider.slice(0, 200)
        : text('chatProvider', 200),
    chatAnimationEnabled: boolean('chatAnimationEnabled'),
    chatImageEnabled: boolean('chatImageEnabled'),
    chatImageLimit: Math.floor(number('chatImageLimit', 0, 1000)),
    voiceEnabled: boolean('voiceEnabled'),
    voiceWhisperEnabled: boolean('voiceWhisperEnabled'),
    voiceTodoEnabled: boolean('voiceTodoEnabled'),
    voiceNotifyEnabled: boolean('voiceNotifyEnabled'),
    voiceName: text('voiceName', 200),
    speechProvider: text('speechProvider', 100),
    voiceVolume: number('voiceVolume', 0, 1)
  }
}

export interface VideoPetTranscriptionResult {
  ok: boolean
  text?: string
  reason?: string
  message?: string
}

export interface VideoPetImage {
  id: string
  name: string
  description: string
  url: string
}

export interface VideoPetUtterance {
  slot?: 'environment'
  balance?: import('./video-pet-balance').PetBalanceResult
  anim?: boolean
  id: string
  text: string
  imageUrl?: string
  audioUrl?: string
  audioRequestId?: string
  audioHolding?: boolean
  manual?: boolean
  source?: 'whisper' | 'todo' | 'notify' | 'broadcast'
  surface?: 'web' | 'desktop'
  error?: string
  expiresAt: number
}
