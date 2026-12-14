import { useEffect, useEffectEvent, useRef } from 'react'

import { useI18n } from '@/i18n'
import { notifyError } from '@/store/notifications'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { requestForSessionProfile, type SessionOwnerRoute } from '@/store/session-request-router'
import { $videoPetDialogue } from '@/store/video-pet-dialogue'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { isAuxiliaryWindow } from '@/store/windows'

import type { GatewayRequester } from '../types'

interface VideoPetChatParams {
  requestGateway: GatewayRequester
  openChatSession: (storedSessionId: string, owner?: SessionOwnerRoute) => void
}

export function useVideoPetChat({ requestGateway, openChatSession }: VideoPetChatParams): void {
  const { locale } = useI18n()
  const opening = useRef(new Set<string>())

  const open = useEffectEvent(async (scope: string, petId: string) => {
    const api = window.hermesDesktop?.videoPets
    const connection = $connection.get()
    const profile = $activeGatewayProfile.get()
    const snapshot = $videoPets.get()
    const pet = snapshot?.pets.find(item => item.id === petId)
    const isCurrent = () => videoPetScope($connection.get(), $activeGatewayProfile.get()) === scope

    if (!api?.available || !pet || snapshot?.scope !== scope || !isCurrent()) {
      return
    }

    const key = JSON.stringify([scope, petId])

    if (opening.current.has(key)) {
      return
    }

    const owner = connection?.connectionId
      ? { connectionId: connection.connectionId, mode: connection.mode, profile }
      : undefined

    opening.current.add(key)

    try {
      let sessionId = pet.chatSessionId

      if (!sessionId) {
        const result = await requestForSessionProfile<{ stored_session_id: string }>(
          owner,
          requestGateway,
          'session.create',
          { profile, title: pet.settings.name, request_id: 'video-pet:' + petId }
        )

        sessionId = result.stored_session_id

        if (!sessionId) {
          throw new Error('The Hermes gateway did not return a stored session ID.')
        }

        if (!isCurrent()) {
          return
        }

        const saved = await api.setChatSession(scope, petId, sessionId)

        if (!saved.ok) {
          throw new Error(saved.error)
        }
      }

      if (isCurrent()) {
        openChatSession(sessionId, owner)
      }
    } catch (error) {
      if (isCurrent()) {
        notifyError(error, locale.startsWith('zh') ? '无法打开桌宠对话' : 'Could not open the video pet chat')
      }
    } finally {
      opening.current.delete(key)
    }
  })

  useEffect(() => {
    const release = (event: KeyboardEvent) => {
      const current = $videoPetDialogue.get()
      if (event.key.toLowerCase() === 'm' && current?.intent?.action === 'hear-press') {
        $videoPetDialogue.set({ ...current, intent: { id: crypto.randomUUID(), action: 'hear-release' } })
      }
    }
    window.addEventListener('keyup', release, true)
    return () => window.removeEventListener('keyup', release, true)
  }, [])
  useEffect(() => {
    const api = window.hermesDesktop?.videoPets

    if (api?.available && !isAuxiliaryWindow()) {
      return api.onOpenChat((scope, petId, intent) => {
        if ($videoPets.get()?.scope !== scope || !$videoPets.get()?.pets.some(pet => pet.id === petId)) return
        if (intent?.action === 'hear-release') {
          const current = $videoPetDialogue.get()
          if (current?.scope === scope && current.petId === petId) $videoPetDialogue.set({ ...current, intent })
          return
        }
        if (intent?.action === 'agent') {
          void open(scope, petId)
          return
        }
        $videoPetDialogue.set({
          scope,
          petId,
          intent,
          openAgent: () => {
            $videoPetDialogue.set(null)
            void open(scope, petId)
          }
        })
      })
    }
  }, [])
}
