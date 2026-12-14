import { VIDEO_PET_WORK_STATES } from './video-pet-types'
import { DEFAULT_VIDEO_PET_WALK, type VideoPetWalkOptions } from './video-pet-walk'
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}
function numbers(value: unknown, fallback: number, min: number, max: number) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.max(min, Math.min(max, value)))
    : fallback
}
function clipIds(value: unknown, clips: Map<string, string>): string[] {
  if (typeof value === 'string') {
    return clips.has(value) ? [value] : []
  }

  if (Array.isArray(value)) {
    return value.flatMap(item => clipIds(item, clips))
  }

  return Object.values(record(value)).flatMap(item => clipIds(item, clips))
}

function unpackWalkOptions(value: unknown, clips: Map<string, string>) {
  const moves = record(value)

  const options = (input: unknown, fallback: VideoPetWalkOptions) => {
    const values = record(input)

    const number = (key: keyof VideoPetWalkOptions, max: number) =>
      typeof values[key] === 'number' && Number.isFinite(values[key])
        ? Math.max(0, Math.min(values[key], max))
        : fallback[key]

    const minDist = number('minDist', 1000)

    return {
      minDist,
      maxDist: Math.max(minDist, number('maxDist', 1000)),
      margin: number('margin', 200),
      leadSec: number('leadSec', 30),
      tailSec: number('tailSec', 30)
    }
  }

  const defaults = options(moves.default, DEFAULT_VIDEO_PET_WALK)
  const entries = Array.isArray(moves.actions) ? moves.actions : []

  return Object.fromEntries(
    entries.flatMap(entry => {
      const { name, params } = record(entry)

      return typeof name === 'string' && clips.has(name) ? [[name, options(params, defaults)] as const] : []
    })
  )
}

// Positions have meaning, so a missing file must not shift later roles.
export function videoPetFeeding(config: Record<string, unknown>): string[] {
  const names = record(config.animations).baifan
  return Array.isArray(names) && names.length === 5 && names.every(name => typeof name === 'string' && name.length > 0)
    ? names
    : []
}

export function videoPetAnimations(config: Record<string, unknown>, clips: Map<string, string>) {
  const animations = record(config.animations)
  const idle = clipIds(animations.idle, clips)

  if (idle.length === 0) {
    throw new Error('No usable idle WebM was found for this pack.')
  }

  const sleepProfiles = (Array.isArray(animations.sleep) ? animations.sleep : [])
    .map(entry => {
      const sleep = record(entry)

      return { start: clipIds(sleep.start, clips), loop: clipIds(sleep.loop, clips), end: clipIds(sleep.end, clips) }
    })
    .filter(sleep => sleep.start.length && sleep.loop.length && sleep.end.length)

  const actionGroups = (Array.isArray(animations.categories) ? animations.categories : []).flatMap(entry => {
    const group = record(entry)

    if (typeof group.id !== 'string') {
      return []
    }

    const actions = clipIds(group.actions, clips)

    return actions.length
      ? [
          {
            name: group.id,
            clips: actions,
            weight: numbers(group.weight, 0, 0, 100),
            noMirror: group.noMirror === true
          }
        ]
      : []
  })

  const events = record(animations.events)

  const eventActionGroups = Object.entries(events).flatMap(([name, value]) => {
    const pool = clipIds(value, clips)

    return pool.length ? [{ name, clips: [...new Set(pool)] }] : []
  })

  const work = Array.isArray(events.workStatus) ? events.workStatus : []
  const workCues = Object.fromEntries(VIDEO_PET_WORK_STATES.map((state, index) => [state, clipIds(work[index], clips)]))

  const cues = {
    idle,
    click: clipIds(animations.clicks, clips),
    drag: clipIds(animations.drag, clips),
    turn: clipIds(animations.turn, clips),
    move: clipIds(animations.moves, clips),
    impact: clipIds(animations.impacts, clips),
    sleep: clipIds(animations.sleep, clips),
    ...workCues
  }

  const walkOptions = unpackWalkOptions(animations.moves, clips)

  return {
    cues,
    sleepProfiles,
    actionGroups,
    eventActionGroups,
    feeding: videoPetFeeding(config),
    walkOptions,
    balanceActions: Array.isArray(events.balance) ? events.balance.slice(0, 6).map(value => clipIds(value, clips)) : []
  }
}
