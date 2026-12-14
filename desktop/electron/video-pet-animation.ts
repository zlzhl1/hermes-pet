import type { VideoPet, VideoPetClip } from './video-pet-types'

export function videoPetHasIdleActions(pet: VideoPet, canWalk = false): boolean {
  return Boolean(
    (!pet.settings.fixed && (pet.turnWeight ?? 5) > 0 && pet.cues.turn?.length) ||
    (canWalk && !pet.settings.fixed && (pet.moveWeight ?? 5) > 0 && pet.cues.move?.length) ||
    pet.actionGroups?.some(group => (group.weight ?? 0) > 0)
  )
}

export function videoPetIdleAction(
  pet: VideoPet,
  previous?: string,
  random = Math.random,
  canWalk = false
): VideoPetClip | undefined {
  if (!videoPetHasIdleActions(pet, canWalk)) {
    return
  }

  const pools = [
    { weight: pet.idleWeight ?? 10, names: pet.cues.idle ?? [] },
    { weight: pet.settings.fixed ? 0 : (pet.turnWeight ?? 5), names: pet.cues.turn ?? [] },
    { weight: pet.settings.fixed || !canWalk ? 0 : (pet.moveWeight ?? 5), names: pet.cues.move ?? [] },
    ...(pet.actionGroups ?? []).map(group => ({ weight: group.weight ?? 0, names: group.clips }))
  ]
    .map(pool => ({
      weight: pool.weight,
      clips: pet.clips.filter(clip => pool.names.includes(clip.name))
    }))
    .filter(pool => pool.weight > 0 && pool.clips.length > 0)

  let choice = random() * pools.reduce((sum, pool) => sum + pool.weight, 0)

  for (const pool of pools) {
    choice -= pool.weight

    if (choice < 0) {
      const alternatives = pool.clips.filter(clip => clip.id !== previous)
      const clips = alternatives.length > 0 ? alternatives : pool.clips

      return clips[Math.floor(random() * clips.length)]
    }
  }
}
