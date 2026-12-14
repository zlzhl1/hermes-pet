import type { VideoPetOrphanRequest } from '../../../electron/video-pet-orphan-history'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetOrphanHistory } from './video-pet-orphan-history'
import { $videoPets } from '@/store/video-pets'
import type { VideoPet, VideoPetBridge } from '../../../electron/video-pet-types'
vi.mock('@/components/pet/video-pet-history', () => ({ HistoryImage: () => null }))
afterEach(() => {
  cleanup()
  $videoPets.set(null)
})
test('previews detached history, chooses a destination and refreshes after a backed-up merge', async () => {
  const orphan = { id: 'old', messages: 1, lastTs: 1, preview: 'tea memory' }
  const api = {
    orphanHistory: vi.fn(async (_scope: string, request: VideoPetOrphanRequest) =>
      request.kind === 'list'
        ? { kind: 'list', items: [orphan] }
        : request.kind === 'read'
          ? { kind: 'read', messages: [{ role: 'user', content: 'tea memory full', ts: 1 }] }
          : { kind: 'moved', messages: 1, duplicates: 0, backup: 'backup.json' }
    )
  } as unknown as VideoPetBridge
  $videoPets.set({ scope: 'work', pets: [{ id: 'new', settings: { name: 'Tea' } } as VideoPet] })
  const view = render(<VideoPetOrphanHistory api={api} scope="work" language="en" />),
    details = view.container.querySelector('details')!
  fireEvent.click(details.querySelector('summary')!)
  fireEvent.click(await screen.findByRole('button', { name: /tea memory/ }))
  expect(await screen.findByText('tea memory full')).toBeTruthy()
  expect((screen.getByRole('button', { name: 'Merge into this pet' }) as HTMLButtonElement).disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Pet receiving history'), { target: { value: 'new' } })
  fireEvent.click(screen.getByRole('button', { name: 'Merge into this pet' }))
  await waitFor(() =>
    expect(api.orphanHistory).toHaveBeenCalledWith('work', { kind: 'move', id: 'old', target: 'new' })
  )
  expect(await screen.findByText(/Previous history backed up/)).toBeTruthy()
})
test('deletion requires a separate confirmation and a rejected operation keeps its preview', async () => {
  const api = {
    orphanHistory: vi.fn(async (_scope: string, request: VideoPetOrphanRequest) => {
      if (request.kind === 'list')
        return { kind: 'list', items: [{ id: 'old', messages: 1, lastTs: 1, preview: 'old memory' }] }
      if (request.kind === 'read')
        return { kind: 'read', messages: [{ role: 'user', content: 'full old memory', ts: 1 }] }
      throw Error('History changed')
    })
  } as unknown as VideoPetBridge
  const view = render(<VideoPetOrphanHistory api={api} scope="work" language="en" />),
    details = view.container.querySelector('details')!
  fireEvent.click(details.querySelector('summary')!)
  fireEvent.click(await screen.findByRole('button', { name: /old memory/ }))
  await screen.findByText('full old memory')
  fireEvent.click(screen.getByRole('button', { name: 'Delete this history' }))
  expect(api.orphanHistory).not.toHaveBeenCalledWith('work', { kind: 'delete', id: 'old' })
  fireEvent.click(screen.getByRole('button', { name: 'Confirm deletion' }))
  expect((await screen.findByRole('alert')).textContent).toContain('History changed')
  expect(screen.getByText('full old memory')).toBeTruthy()
})
