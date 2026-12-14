let current: HTMLAudioElement | undefined
/** One automatic voice per renderer; a newer notice releases the previous bubble's audio hold. */
export function claimVideoPetAudio(player: HTMLAudioElement): () => void {
  const previous = current
  current = player
  if (previous && previous !== player) previous.pause()
  return () => {
    if (current === player) current = undefined
  }
}
