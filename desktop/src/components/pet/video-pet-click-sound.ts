let player: HTMLAudioElement | undefined
let source: string | undefined
export async function playVideoPetClick(scope?: string, petId?: string): Promise<void> {
  try {
    const url = await window.hermesDesktop?.videoPets?.clickSound?.(scope, petId)
    if (!url) return
    if (source !== url) {
      player?.pause()
      player = new Audio(url)
      source = url
    }
    player!.pause()
    player!.currentTime = 0
    player!.volume = 0.5
    await player!.play()
  } catch (error) {
    console.warn('Pet click sound could not play:', error)
  }
}
