import { VIDEO_PET_WORK_STATES, type VideoPetSettings, type VideoPetWorkState } from './video-pet-types'
export function validVideoPetWorkTexts(value: unknown): value is string[][] {
  return (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(
      group =>
        Array.isArray(group) && group.length > 0 && group.every(text => typeof text === 'string' && text.length > 0)
    )
  )
}
export function videoPetWorkTexts(value: unknown, fallback?: string[][]): string[][] | undefined {
  return validVideoPetWorkTexts(value) ? value.map(group => [...group]) : fallback
}
export function videoPetWorkText(
  settings: VideoPetSettings,
  state: VideoPetWorkState,
  task?: string
): string | undefined {
  if (task) return task
  const group = settings.workStatusTexts?.[VIDEO_PET_WORK_STATES.indexOf(state)]
  return group?.length ? group[Math.floor(Math.random() * group.length)] : undefined
}
