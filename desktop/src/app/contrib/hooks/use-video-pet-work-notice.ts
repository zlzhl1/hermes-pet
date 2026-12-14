import { useEffect } from 'react'
import { claimVideoPetAudio } from '@/lib/video-pet-audio-slot'
import { resolveOwnerNow } from '@/api/client'
import { petSpeechAudio } from '@/lib/video-pet-speech-audio'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { isAuxiliaryWindow } from '@/store/windows'
import { withinNativeNotifyBaseline } from '@/store/notify-baseline'
import { activeVideoPetWorkPreferences } from '@/store/video-pet-work-preferences'
import { normalizeVideoPetSpeech } from '../../../../electron/video-pet-speech'
import { videoPetWorkText } from '../../../../electron/video-pet-work-text'
import type { VideoPetWorkState } from '../../../../electron/video-pet-types'

/** Work notices have their own audio channel; they never replace a chat/image bubble. */
export function useVideoPetWorkNotice(): void {
  useEffect(() => {
    const api = window.hermesDesktop?.videoPets
    if (!api?.available || isAuxiliaryWindow()) return
    let ownerScope: string | undefined,
      last: VideoPetWorkState | null = null,
      generation = 0
    let player: HTMLAudioElement | undefined,
      playerVoice = '',
      deadline: ReturnType<typeof setTimeout> | undefined
    const cache = new Map<string, string>()
    let releaseSlot: (() => void) | undefined
    const cancel = () => {
      generation++
      clearTimeout(deadline)
      releaseSlot?.()
      releaseSlot = undefined
      if (player) {
        player.onended = null
        player.onerror = null
        player.onpause = null
        player.pause()
        player.src = ''
        player = undefined
      }
    }
    const sync = () => {
      const snapshot = $videoPets.get(),
        scope = videoPetScope($connection.get(), $activeGatewayProfile.get())
      const owned = snapshot?.scope === scope ? snapshot : undefined
      const pet = owned?.pets.find(item => item.settings.placement !== 'hidden')
      if (ownerScope !== owned?.scope) {
        cancel()
        cache.clear()
        last = pet?.workState ?? null
        ownerScope = owned?.scope
      }
      if (!pet) {
        cancel()
        last = null
        return
      }
      const state = pet.workState ?? null,
        changed = state !== last
      last = state
      const settings = normalizeVideoPetSpeech(pet.settings.speech)
      const remind = () =>
        activeVideoPetWorkPreferences()?.notifyWhenFocused === true || document.hidden || !document.hasFocus()
      if (changed || (player && playerVoice !== settings.voiceName)) cancel()
      if (
        !settings.voiceEnabled ||
        !settings.voiceNotifyEnabled ||
        !remind() ||
        pet.sleeping ||
        (pet.lockedUntil ?? 0) > Date.now()
      ) {
        cancel()
        return
      }
      if (player) player.volume = settings.voiceVolume
      if (!changed || !state || !['waiting', 'success', 'error'].includes(state) || withinNativeNotifyBaseline()) return
      const text = videoPetWorkText(pet.settings, state)
      if (!text) return
      const token = generation,
        key = JSON.stringify([scope, settings.voiceName, text])
      const current = () => {
        const active = $videoPets.get()?.pets.find(item => item.id === pet.id)
        const speech = normalizeVideoPetSpeech(active?.settings.speech)
        return (
          generation === token &&
          $videoPets.get()?.scope === scope &&
          videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope &&
          active?.settings.placement !== 'hidden' &&
          !active?.sleeping &&
          (active?.lockedUntil ?? 0) <= Date.now() &&
          speech.voiceEnabled &&
          speech.voiceNotifyEnabled &&
          speech.voiceName === settings.voiceName &&
          remind()
        )
      }
      const owner = resolveOwnerNow({
        connectionId: $connection.get()?.connectionId,
        profile: $activeGatewayProfile.get()
      })
      void (async () => {
        const url = cache.get(key) ?? (await petSpeechAudio(api, owner, scope, text, settings.voiceName)).data_url
        if (!current()) return
        cache.set(key, url)
        if (cache.size > 4) cache.delete(cache.keys().next().value!)
        player = new Audio(url)
        playerVoice = settings.voiceName
        player.volume = normalizeVideoPetSpeech(
          $videoPets.get()?.pets.find(item => item.id === pet.id)?.settings.speech
        ).voiceVolume
        player.onended = cancel
        player.onpause = cancel
        player.onerror = cancel
        deadline = setTimeout(cancel, 60000)
        releaseSlot = claimVideoPetAudio(player)
        await player.play()
      })().catch(() => {
        if (current()) {
          cancel()
          console.warn('Pet work speech unavailable.')
        }
      })
    }
    const stops = [$videoPets.subscribe(sync), $activeGatewayProfile.listen(sync), $connection.listen(sync)]
    window.addEventListener('focus', sync)
    document.addEventListener('visibilitychange', sync)
    return () => {
      stops.forEach(stop => stop())
      window.removeEventListener('focus', sync)
      document.removeEventListener('visibilitychange', sync)
      cancel()
      cache.clear()
    }
  }, [])
}
