import { petCompatFailure } from './video-pet-compat-state'
import type { VideoPetMotionCommand } from './video-pet-script-motion'
import type { VideoPet } from './video-pet-types'

type Input = Record<string, unknown>
const stringValue = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)
const invalid = (message: string) => petCompatFailure('bad-request', message)
const valid = (body: Input) => ({ ok: true as const, body })

// The legacy host checks syntax before pet lookup, then the selected asset,
// display and lock, in that order. A nullable facing keeps the last direction.
export function petScriptInput(route: string, body: Input) {
  switch (route) {
    case 'anim': {
      const name = stringValue(body.name)
      const url = stringValue(body.url)

      if (Boolean(name) === Boolean(url)) {
        return invalid('Supply exactly one animation name or URL.')
      }
      const facing = body.facing

      if (facing != null && facing !== 'left' && facing !== 'right') {
        return invalid('facing must be left or right.')
      }

      return valid({ ...(url ? { url } : { name }), ...(facing == null ? {} : { facing }) })
    }

    case 'position':
    case 'throw': {
      const command = petMotionCommand(route, body)

      if ('reason' in command) {
        return command
      }

      if (command.kind === 'throw') {
        return valid({ angle: command.angle, power: command.power })
      }
      const { x, y, mode, duration } = command

      return valid({ x, y, mode, ...(mode === 'line' ? { duration } : {}) })
    }

    default:
      return valid(body)
  }
}

export function petMotionCommand(
  route: 'position' | 'throw',
  body: Input
): VideoPetMotionCommand | ReturnType<typeof invalid> {
  if (route === 'throw') {
    const { angle, power } = body

    if (!finite(angle) || !finite(power) || power <= 0) {
      return invalid('angle must be finite and power must be positive.')
    }

    return { kind: route, angle, power }
  }

  const { x, y, mode, duration } = body

  if (!finite(x) || !finite(y)) {
    return invalid('x and y must be finite numbers.')
  }

  if (mode !== 'instant' && mode !== 'spring' && mode !== 'line') {
    return invalid('mode must be instant / spring / line.')
  }

  if (mode === 'line' && (!finite(duration) || duration < 0)) {
    return invalid('line duration must be a finite nonnegative number.')
  }

  return {
    kind: route,
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
    mode,
    duration: mode === 'line' && finite(duration) ? duration : 0
  }
}

export function petScriptAsset(pet: VideoPet, input: Input) {
  if (typeof input.url === 'string') {
    if (!URL.canParse(input.url) || !['http:', 'https:'].includes(new URL(input.url).protocol)) {
      return invalid('Animation URLs must use HTTP or HTTPS.')
    }

    return
  }

  if (!pet.clips.some(clip => clip.name === input.name)) {
    return petCompatFailure('unknown-animation', 'Animation not found in this pet pack.')
  }
}
