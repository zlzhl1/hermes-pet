export const VIDEO_PET_WORK_PREFERENCE_KEYS = ['notificationsEnabled', 'notifyWhenFocused', 'automationSilent'] as const
export interface VideoPetWorkPreferences {
  notificationsEnabled?: boolean
  notifyWhenFocused?: boolean
  automationSilent?: boolean
}
export function normalizeVideoPetWorkPreferences(
  value: unknown,
  fallback: VideoPetWorkPreferences = {}
): Required<VideoPetWorkPreferences> {
  const candidate = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return {
    notificationsEnabled:
      typeof candidate.notificationsEnabled === 'boolean'
        ? candidate.notificationsEnabled
        : fallback.notificationsEnabled !== false,
    notifyWhenFocused:
      typeof candidate.notifyWhenFocused === 'boolean'
        ? candidate.notifyWhenFocused
        : fallback.notifyWhenFocused === true,
    automationSilent:
      typeof candidate.automationSilent === 'boolean' ? candidate.automationSilent : fallback.automationSilent === true
  }
}
export function videoPetWorkPreferencePatch(value: Record<string, unknown>): VideoPetWorkPreferences {
  const result: VideoPetWorkPreferences = {}
  for (const key of VIDEO_PET_WORK_PREFERENCE_KEYS) {
    if (value[key] === undefined) continue
    if (typeof value[key] !== 'boolean') throw Error('Invalid pet work preference: ' + key)
    result[key] = value[key]
  }
  return result
}
