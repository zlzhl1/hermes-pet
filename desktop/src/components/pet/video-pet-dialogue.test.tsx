import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetDialogueHost } from './video-pet-dialogue'
import { $videoPetDialogue } from '@/store/video-pet-dialogue'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { VIDEO_PET_DEFAULT_SETTINGS } from '../../../electron/video-pet-types'
import type { PetChatMessage, PetDialogueRequest, PetDialogueResult } from '../../../electron/video-pet-chat'
vi.mock('@/lib/video-pet-chat-image', () => ({
  prepareVideoPetChatImage: (file: File) =>
    new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () =>
        resolve({ mediaType: file.type, data: String(reader.result).split(',')[1], name: file.name })
      reader.onerror = reject
      reader.readAsDataURL(file)
    })
}))
vi.mock('@/i18n', () => ({
  useI18n: () => ({ locale: 'en', t: { common: { close: 'Close' }, notifications: { voice: {} } } })
}))
afterEach(() => {
  cleanup()
  $videoPetDialogue.set(null)
  $videoPets.set(null)
  vi.unstubAllGlobals()
})
function setup(dialogue: ReturnType<typeof vi.fn>) {
  $connection.set(null)
  $activeGatewayProfile.set('default')
  const scope = videoPetScope(null, 'default')
  $videoPets.set({
    scope,
    pets: [
      {
        id: 'one',
        bodyWidthRatio: 1,
        clips: [],
        cues: {},
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, name: 'Tea Cat' }
      }
    ]
  })
  const cancelDialogue = vi.fn()
  vi.stubGlobal('hermesDesktop', { videoPets: { available: true, dialogue, cancelDialogue, dialogueImage: vi.fn() } })
  $videoPetDialogue.set({ scope, petId: 'one', openAgent: vi.fn() })
  render(<VideoPetDialogueHost />)
  return { scope, cancelDialogue }
}
test('pet dialogue sends to its own history and removes a complete turn', async () => {
  let messages: PetChatMessage[] = []
  const dialogue = vi.fn(
    async (_scope: string, _pet: string, request: PetDialogueRequest): Promise<PetDialogueResult> => {
      if (request.method === 'POST') {
        messages = [
          { role: 'user', content: request.text!, ts: 123 },
          { role: 'assistant', content: 'Tea reply', ts: 123 }
        ]
        return { ok: true, text: 'Tea reply' }
      }
      if (request.method === 'DELETE') {
        messages = []
        return { ok: true, removed: 2 }
      }
      return { ok: true, messages }
    }
  )
  const { scope } = setup(dialogue)
  await waitFor(() => expect(dialogue).toHaveBeenCalledWith(scope, 'one', { method: 'GET', rounds: 200 }))
  fireEvent.change(screen.getByRole('textbox', { name: 'Message your pet' }), { target: { value: 'hello pet' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await screen.findByText('Tea reply')
  expect(dialogue).toHaveBeenCalledWith(
    scope,
    'one',
    expect.objectContaining({ method: 'POST', text: 'hello pet', requestId: expect.any(String) })
  )
  fireEvent.click(screen.getAllByRole('button', { name: 'Delete this round' })[0])
  await waitFor(() => expect(screen.queryByText('Tea reply')).toBeNull())
  expect(dialogue).toHaveBeenCalledWith(scope, 'one', { method: 'DELETE', ts: [123] })
})
test('switching profiles closes the dialogue and cancels its pending reply', async () => {
  let finish!: (value: PetDialogueResult) => void
  const dialogue = vi.fn((_scope: string, _pet: string, request: PetDialogueRequest) =>
    request.method === 'GET'
      ? Promise.resolve({ ok: true, messages: [] })
      : new Promise<PetDialogueResult>(resolve => {
          finish = resolve
        })
  )
  const { scope, cancelDialogue } = setup(dialogue)
  await waitFor(() => expect(dialogue).toHaveBeenCalledTimes(1))
  fireEvent.change(screen.getByRole('textbox', { name: 'Message your pet' }), { target: { value: 'pending' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() => expect(finish).toBeTypeOf('function'))
  act(() => $activeGatewayProfile.set('other'))
  expect(cancelDialogue).toHaveBeenCalledWith(scope, expect.any(String))
  await act(async () => finish({ ok: true, text: 'late reply' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect($videoPetDialogue.get()).toBeNull()
})

test('pet history renders Markdown and deletes checked complete rounds together', async () => {
  let messages: PetChatMessage[] = [
    { role: 'user', content: 'first', ts: 1000 },
    { role: 'assistant', content: '**bold reply**', ts: 1000 },
    { role: 'user', content: 'second', ts: 2000 },
    { role: 'assistant', content: 'second reply', ts: 2000 }
  ]
  const dialogue = vi.fn(async (_scope: string, _pet: string, request: PetDialogueRequest) => {
    if (request.method === 'DELETE') messages = messages.filter(message => !request.ts?.includes(message.ts))
    return { ok: true, messages }
  })
  const { scope } = setup(dialogue)
  await screen.findByText('bold reply')
  expect(screen.getByText('bold reply').classList.contains('font-semibold')).toBe(true)
  const rounds = screen.getAllByRole('checkbox', { name: /Select round/ })
  expect(rounds).toHaveLength(2)
  rounds.forEach(round => fireEvent.click(round))
  fireEvent.click(screen.getByRole('button', { name: /Delete selected rounds/ }))
  await waitFor(() => expect(dialogue).toHaveBeenCalledWith(scope, 'one', { method: 'DELETE', ts: [1000, 2000] }))
  await waitFor(() => expect(screen.queryByText('bold reply')).toBeNull())
})
test('clipboard and dropped images enter the draft and are sent only with the user message', async () => {
  const dialogue = vi.fn(async () => ({ ok: true, messages: [] }))
  const { scope } = setup(dialogue)
  const textbox = screen.getByRole('textbox', { name: 'Message your pet' })
  const image = new File([new Uint8Array([1, 2, 3])], 'pasted.png', { type: 'image/png' })
  fireEvent.paste(textbox, {
    clipboardData: { files: [], items: [{ kind: 'file', type: 'image/png', getAsFile: () => image }] }
  })
  await screen.findByText('pasted.png')
  expect(
    dialogue.mock.calls.every(
      call => (call as unknown[])[2] === undefined || ((call as unknown[])[2] as PetDialogueRequest).method !== 'POST'
    )
  ).toBe(true)
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
  const dropped = new File([new Uint8Array([4, 5, 6])], 'dropped.png', { type: 'image/png' })
  fireEvent.drop(textbox, { dataTransfer: { files: [dropped], types: ['Files'] } })
  await screen.findByText('dropped.png')
  fireEvent.change(textbox, { target: { value: 'look' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send' }))
  await waitFor(() =>
    expect(dialogue).toHaveBeenCalledWith(
      scope,
      'one',
      expect.objectContaining({
        method: 'POST',
        text: 'look',
        attachment: { mediaType: 'image/png', data: 'BAUG' }
      })
    )
  )
})
