export interface VideoPetSleepTexts {
  sleepStartTexts: string[]
  sleepEndTexts: string[]
  sleepRefuseTexts: string[]
}
export type VideoPetSleepTextKind = keyof VideoPetSleepTexts
export const DEFAULT_VIDEO_PET_SLEEP_TEXTS: VideoPetSleepTexts = {
  sleepStartTexts: ['好困……我先睡一会儿。', '那我去睡啦，晚安。'],
  sleepEndTexts: ['唔……我醒了。', '睡饱啦，主人！'],
  sleepRefuseTexts: ['我在睡觉，别烦我……', '唔……让我再睡一会儿。', '呼……呼……（装作没听见）']
}
export function normalizeVideoPetSleepTexts(
  value: Record<string, unknown>,
  defaults = DEFAULT_VIDEO_PET_SLEEP_TEXTS
): VideoPetSleepTexts {
  const pool = (key: VideoPetSleepTextKind) =>
    Array.isArray(value[key])
      ? value[key]
          .filter((item): item is string => typeof item === 'string' && item !== '')
          .slice(0, 128)
          .map(item => item.slice(0, 2000))
      : [...defaults[key]]
  return {
    sleepStartTexts: pool('sleepStartTexts'),
    sleepEndTexts: pool('sleepEndTexts'),
    sleepRefuseTexts: pool('sleepRefuseTexts')
  }
}
export function selectVideoPetSleepText(
  settings: VideoPetSleepTexts,
  kind: VideoPetSleepTextKind,
  random = Math.random
): string | undefined {
  const pool = settings[kind]
  return pool.length ? pool[Math.floor(random() * pool.length)] : undefined
}
