import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { $videoPetDialogue } from '@/store/video-pet-dialogue'
import { $videoPets, videoPetScope } from '@/store/video-pets'

import type { VideoPet, VideoPetSnapshot } from '../../../../electron/video-pet-types'
import type { GatewayRequester } from '../types'

import { useVideoPetChat } from './use-video-pet-chat'

vi.mock('@/i18n', () => ({ useI18n: () => ({ locale: 'en' }) }))
vi.mock('@/store/notifications', () => ({ notifyError: vi.fn() }))
vi.mock('@/store/windows', () => ({ isAuxiliaryWindow: () => false }))

function fixturePet(id: string, name: string): VideoPet {
  return { id, settings: { name } as VideoPet['settings'], bodyWidthRatio: 0.375, cues: {}, clips: [] }
}

describe('video pet chat', () => {
  const snapshot: VideoPetSnapshot = {
    scope: videoPetScope(null, 'default'),
    pets: [fixturePet('one', 'One'), fixturePet('two', 'Two')]
  }

  beforeEach(() => {
    $connection.set(null)
    $activeGatewayProfile.set('default')
    $videoPets.set(snapshot)
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    $videoPetDialogue.set(null)
    $videoPets.set(null)
    $activeGatewayProfile.set('default')
  })

  function mountChat(request: ReturnType<typeof vi.fn>) {
    let receive!: (scope: string, id: string) => void
    const openChatSession = vi.fn(async () => undefined)

    const setChatSession = vi.fn(async (scope: string, id: string, chatSessionId: string) => {
      const current = $videoPets.get()!
      $videoPets.set({ scope, pets: current.pets.map(pet => (pet.id === id ? { ...pet, chatSessionId } : pet)) })

      return { ok: true }
    })

    vi.stubGlobal('hermesDesktop', {
      videoPets: {
        available: true,
        onOpenChat: (listener: typeof receive) => {
          receive = listener

          return () => undefined
        },
        setChatSession
      }
    })
    renderHook(() => useVideoPetChat({ requestGateway: request as GatewayRequester, openChatSession }))

    return {
      open: (id: string) => {
        receive(snapshot.scope, id)
        expect($videoPetDialogue.get()).toMatchObject({ scope: snapshot.scope, petId: id })
        $videoPetDialogue.get()!.openAgent()
      },
      openChatSession,
      setChatSession
    }
  }

  it('creates separate durable chats and reopens each pet’s existing chat', async () => {
    const request = vi.fn().mockResolvedValueOnce({ stored_session_id: 'chat-1' }).mockResolvedValueOnce({
      stored_session_id: 'chat-2'
    })

    const { open, openChatSession, setChatSession } = mountChat(request)

    await act(async () => open('one'))
    await act(async () => open('two'))
    await act(async () => open('one'))

    expect(request).toHaveBeenCalledTimes(2)
    expect(request.mock.calls.map(call => [call[0], call[1].request_id, call[1].profile])).toEqual([
      ['session.create', 'video-pet:one', 'default'],
      ['session.create', 'video-pet:two', 'default']
    ])
    expect(setChatSession.mock.calls.map(call => call.slice(1))).toEqual([
      ['one', 'chat-1'],
      ['two', 'chat-2']
    ])
    expect(openChatSession.mock.calls).toEqual([
      ['chat-1', undefined],
      ['chat-2', undefined],
      ['chat-1', undefined]
    ])
  })

  it('coalesces repeat clicks and discards a create receipt after a profile switch', async () => {
    let finish!: (result: { stored_session_id: string }) => void

    const request = vi.fn(
      () =>
        new Promise(resolve => {
          finish = resolve
        })
    )

    const { open, openChatSession, setChatSession } = mountChat(request)

    await act(async () => {
      open('one')
      open('one')
    })
    expect(request).toHaveBeenCalledTimes(1)

    await act(async () => {
      $activeGatewayProfile.set('different-profile')
      finish({ stored_session_id: 'orphaned-receipt' })
    })

    expect(setChatSession).not.toHaveBeenCalled()
    expect(openChatSession).not.toHaveBeenCalled()
  })
})
