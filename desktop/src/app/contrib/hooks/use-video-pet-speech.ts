import { petSpeechAudio } from '@/lib/video-pet-speech-audio'
import { useVideoPetWorkNotice } from './use-video-pet-work-notice'
import { connectVideoPetModels } from '@/lib/video-pet-model-service'
import { useEffect, useEffectEvent, useRef } from 'react'

import { connectVideoPetChat } from '@/lib/video-pet-chat-service'
import { connectVideoPetAudio } from '@/lib/video-pet-audio-service'
import { hermesApiAs, resolveOwnerNow } from '@/api/client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { isAuxiliaryWindow } from '@/store/windows'

import { timeContextOf } from '../../../../electron/video-pet-time-context/context'
import { petEnvironmentText } from '../../../../electron/video-pet-environment'
import { normalizeVideoPetSpeech } from '../../../../electron/video-pet-speech'
import { videoPetOnDesktop } from '../../../../electron/video-pet-types'

export function useVideoPetSpeech(): void {
  useVideoPetWorkNotice()
  const pending = useRef(new Map<string, symbol>())
  const last = useRef(new Map<string, number>())
  const sleepMode = useRef(new Map<string, boolean>())
  const audioCache = useRef(new Map<string, string>())
  const read = useEffectEvent(async (scope: string, id: string, manual = true) => {
    const api = window.hermesDesktop?.videoPets
    const pet = $videoPets.get()?.pets.find(item => item.id === id)
    const utterance = pet?.utterance
    const key = scope + ':' + id
    if (!api || !pet || !utterance || $videoPets.get()?.scope !== scope || pending.current.has(key)) return
    const token = Symbol(key)
    const current = () =>
      pending.current.get(key) === token &&
      videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope &&
      $videoPets.get()?.pets.find(item => item.id === id)?.utterance?.id === utterance.id
    const settings = normalizeVideoPetSpeech(pet.settings.speech)
    if (
      !manual &&
      (!settings.voiceEnabled ||
        (utterance.source === 'todo' && !settings.voiceTodoEnabled) ||
        (utterance.source === 'notify' && !settings.voiceNotifyEnabled))
    )
      return
    const owner = resolveOwnerNow({
      connectionId: $connection.get()?.connectionId,
      profile: $activeGatewayProfile.get()
    })
    const cacheKey = JSON.stringify([scope, settings.voiceName, utterance.text])
    pending.current.set(key, token)
    const audioRequestId = crypto.randomUUID()
    const voice = { utteranceId: utterance.id, requestId: audioRequestId }
    try {
      if (!(await api.voiceEvent(scope, id, { ...voice, phase: 'prepare', manual }))) return
      let audioUrl = audioCache.current.get(cacheKey)
      if (!audioUrl) {
        const result = await petSpeechAudio(api, owner, scope, utterance.text, settings.voiceName)
        audioUrl = result.data_url
        if (current()) audioCache.current.set(cacheKey, audioUrl)
        if (audioCache.current.size > 4) audioCache.current.delete(audioCache.current.keys().next().value!)
      }
      if (current()) {
        const active = normalizeVideoPetSpeech($videoPets.get()?.pets.find(item => item.id === id)?.settings.speech)
        if ((!manual && !active.voiceEnabled) || active.voiceName !== settings.voiceName) {
          await api.voiceEvent(scope, id, { ...voice, phase: 'release' })
          return
        }
        await api.say(scope, id, { ...utterance, audioUrl, audioRequestId, manual, error: undefined })
      }
    } catch {
      if (current()) {
        await api.say(scope, id, {
          ...utterance,
          audioRequestId,
          error: '语音合成失败，请重试。 / Speech unavailable; try again.'
        })
        await api.voiceEvent(scope, id, { ...voice, phase: 'release' })
      }
    } finally {
      if (pending.current.get(key) === token) pending.current.delete(key)
    }
  })
  const speak = useEffectEvent(
    async (
      scope: string,
      id: string,
      imageId?: string,
      automatic = false,
      request?: { id: string; surface?: 'web' | 'desktop' }
    ) => {
      const api = window.hermesDesktop?.videoPets
      const finish = (result: import('../../../../electron/video-pet-whisper-requests').PetWhisperResult) => {
        if (request) api?.finishWhisper(scope, request.id, result)
      }
      const snapshot = $videoPets.get()
      const pet = snapshot?.pets.find(item => item.id === id)
      const token = Symbol(id)
      const key = scope + ':' + id
      const current = () => {
        const active = $videoPets.get()?.pets.find(item => item.id === id)
        if (!active || active.settings.placement === 'hidden' || !!active.sleeping !== !!pet?.sleeping) return false
        if (
          automatic &&
          (!normalizeVideoPetSpeech(active.settings.speech).whisperEnabled || (active.lockedUntil ?? 0) > Date.now())
        )
          return false
        return (
          pending.current.get(key) === token && videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope
        )
      }
      if (
        !api ||
        !pet ||
        snapshot?.scope !== scope ||
        videoPetScope($connection.get(), $activeGatewayProfile.get()) !== scope ||
        pending.current.has(key)
      )
        return finish({ ok: false, reason: 'busy', message: 'Pet is unavailable or already speaking.' })
      if (pet.settings.placement === 'hidden' || (!automatic && pet.sleeping))
        return finish({
          ok: false,
          reason: pet.sleeping ? 'sleeping' : 'pet-not-displayed',
          message: 'Pet is sleeping or hidden.'
        })
      const settings = normalizeVideoPetSpeech(pet.settings.speech)
      const images = pet.images ?? []
      const image = imageId
        ? images.find(item => item.id === imageId)
        : settings.whisperImageEnabled
          ? images[Math.floor(Math.random() * images.length)]
          : undefined
      if (imageId && !image) return finish({ ok: false, reason: 'unknown-image', message: 'Image not found.' })
      const owner = resolveOwnerNow({
        connectionId: $connection.get()?.connectionId,
        profile: $activeGatewayProfile.get()
      })
      pending.current.set(key, token)
      last.current.set(key, Date.now())
      try {
        const environment = await api.environment?.(scope, id)
        if (!current()) return finish({ ok: false, reason: 'cancelled', message: 'Pet profile changed.' })
        const { text } = await hermesApiAs<{ text: string }>(owner, {
          path: '/api/pets/whisper',
          method: 'POST',
          timeoutMs: 60_000,
          body: {
            name: pet.settings.name,
            prompt:
              settings.whisperPrompt +
              '\n' +
              timeContextOf(new Date()) +
              (environment ? '\n当前环境：' + petEnvironmentText(environment) : ''),
            model: settings.whisperModel,
            provider: settings.whisperProvider,
            image_description: image?.description ?? '',
            sleeping: !!pet.sleeping
          }
        })
        if (!current()) return finish({ ok: false, reason: 'cancelled', message: 'Pet profile changed.' })
        const utterance = {
          id: crypto.randomUUID(),
          text,
          source: 'whisper' as const,
          surface: request?.surface,
          imageUrl: image?.url,
          expiresAt: Date.now() + 30_000
        }
        const published = await api.say(scope, id, utterance)
        if (!published.ok) return finish({ ok: false, reason: 'cancelled', message: published.error })
        finish({ ok: true, text, ...(image ? { image: image.name } : {}) })
        if (settings.voiceEnabled && settings.voiceWhisperEnabled && !pet.sleeping) {
          const audioRequestId = crypto.randomUUID()
          const voice = { utteranceId: utterance.id, requestId: audioRequestId }
          try {
            if (!(await api.voiceEvent(scope, id, { ...voice, phase: 'prepare' }))) return
            const result = await petSpeechAudio(api, owner, scope, text, settings.voiceName)
            const active = normalizeVideoPetSpeech($videoPets.get()?.pets.find(item => item.id === id)?.settings.speech)
            if (
              current() &&
              active.voiceEnabled &&
              active.voiceWhisperEnabled &&
              active.voiceName === settings.voiceName
            ) {
              audioCache.current.set(JSON.stringify([scope, settings.voiceName, text]), result.data_url)
              if (audioCache.current.size > 4) audioCache.current.delete(audioCache.current.keys().next().value!)
              await api.say(scope, id, { ...utterance, audioRequestId, audioUrl: result.data_url })
            } else if (current()) {
              await api.voiceEvent(scope, id, { ...voice, phase: 'release' })
            }
          } catch {
            if (current()) {
              await api.say(scope, id, {
                ...utterance,
                audioRequestId,
                error: '语音合成失败，可重新触发。 / Speech unavailable; try again.'
              })
              await api.voiceEvent(scope, id, { ...voice, phase: 'release' })
            }
          }
        }
      } catch {
        finish({ ok: false, reason: 'generate-error', message: 'Whisper generation failed.' })
        if (current() && !automatic)
          await api.say(scope, id, {
            id: crypto.randomUUID(),
            text: '暂时说不出话，请检查 Hermes 模型连接后重试。 / Check the Hermes model connection and try again.',
            expiresAt: Date.now() + 15_000
          })
      } finally {
        if (pending.current.get(key) === token) pending.current.delete(key)
      }
    }
  )

  useEffect(() => {
    if (isAuxiliaryWindow()) return
    const api = window.hermesDesktop?.videoPets
    if (!api?.available) return
    const reset = () => {
      pending.current.clear()
      last.current.clear()
      sleepMode.current.clear()
      audioCache.current.clear()
    }
    const stopProfile = $activeGatewayProfile.listen(reset)
    const stopConnection = $connection.listen(reset)
    const stopPets = $videoPets.listen(snapshot => {
      const active = new Set(snapshot?.pets.map(pet => snapshot.scope + ':' + pet.id) ?? [])
      for (const key of pending.current.keys()) if (!active.has(key)) pending.current.delete(key)
      for (const key of last.current.keys()) if (!active.has(key)) last.current.delete(key)
      for (const key of sleepMode.current.keys()) if (!active.has(key)) sleepMode.current.delete(key)
    })
    const reportVisibility = () => {
      const scope = videoPetScope($connection.get(), $activeGatewayProfile.get())
      if ($videoPets.get()?.scope === scope) api.pageVisible?.(scope, !document.hidden)
    }
    reportVisibility()
    document.addEventListener('visibilitychange', reportVisibility)
    const heartbeat = setInterval(reportVisibility, 20000)
    const stopModels = typeof api.onModelsRequest === 'function' ? connectVideoPetModels(api) : () => {}
    const stopChat = connectVideoPetChat(api)
    const stopAudio = connectVideoPetAudio(api)
    const stopRead = api.onReadAloud((scope, id, manual) => void read(scope, id, manual))
    const stop = api.onWhisper(
      (scope, id, image, requestId, surface) =>
        void speak(scope, id, image, false, requestId ? { id: requestId, surface } : undefined)
    )
    let wall = Date.now()
    let monotonic = performance.now()
    const timer = setInterval(() => {
      const now = Date.now()
      const measured = performance.now()
      if (measured - monotonic > 15000 || Math.abs(now - wall - (measured - monotonic)) > 15000) {
        last.current.clear()
        sleepMode.current.clear()
      }
      wall = now
      monotonic = measured
      const snapshot = $videoPets.get()
      if (!snapshot) return
      for (const pet of snapshot.pets) {
        const settings = normalizeVideoPetSpeech(pet.settings.speech)
        const key = snapshot.scope + ':' + pet.id
        const sleeping = pet.sleeping === true
        if (sleepMode.current.get(key) !== sleeping) {
          sleepMode.current.set(key, sleeping)
          last.current.set(key, now)
        }
        if (
          !settings.whisperEnabled ||
          (pet.lockedUntil ?? 0) > now ||
          pet.settings.placement === 'hidden' ||
          (!videoPetOnDesktop(pet) &&
            (document.hidden || (snapshot.webVisibleUntil !== undefined && snapshot.webVisibleUntil <= now)))
        ) {
          last.current.set(key, now)
          continue
        }
        if (!last.current.has(key)) last.current.set(key, now)
        const period = sleeping ? settings.sleepTalkIntervalSec : settings.whisperIntervalSec
        if (now - last.current.get(key)! >= period * 1000) void speak(snapshot.scope, pet.id, undefined, true)
      }
    }, 1000)
    return () => {
      stop()
      stopRead()
      clearInterval(heartbeat)
      document.removeEventListener('visibilitychange', reportVisibility)
      stopModels()
      stopChat()
      stopAudio()
      stopProfile()
      stopConnection()
      stopPets()
      reset()
      clearInterval(timer)
    }
  }, [])
}
