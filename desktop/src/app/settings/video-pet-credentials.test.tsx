import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import type { VideoPetBridge } from '../../../electron/video-pet-types'
import { VideoPetCredentials } from './video-pet-credentials'
afterEach(cleanup)
test('credentials bind without echoing secrets and clear on a profile change', async () => {
  const credentials = vi.fn(async (_scope: string, change?: { reference: string; secret: string }) => ({
    ok: true as const,
    references: change?.secret ? ['BOUND_KEY'] : [],
    providers: [{ id: 'demo', name: 'Demo', reference: 'BOUND_KEY' }]
  }))
  const api = { credentials } as unknown as VideoPetBridge
  const view = render(<VideoPetCredentials api={api} scope="one" language="en" />)
  await waitFor(() => expect(credentials).toHaveBeenCalledWith('one'))
  fireEvent.change(screen.getByLabelText('Credential reference'), { target: { value: 'BOUND_KEY' } })
  fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'private-test' } })
  fireEvent.click(screen.getByRole('button', { name: 'Bind credential' }))
  await waitFor(() =>
    expect(credentials).toHaveBeenCalledWith('one', { reference: 'BOUND_KEY', secret: 'private-test' })
  )
  await waitFor(() => expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe(''))
  expect(screen.getByRole('button', { name: 'Remove binding' })).toBeTruthy()
  fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'unsaved' } })
  view.rerender(<VideoPetCredentials api={api} scope="two" language="en" />)
  await waitFor(() => expect(credentials).toHaveBeenCalledWith('two'))
  expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe('')
  expect((screen.getByLabelText('Credential reference') as HTMLInputElement).value).toBe('')
})
test('a late credential save cannot paint a different profile', async () => {
  let finish: (value: { ok: true; references: string[] }) => void = () => {}
  const credentials = vi.fn((_scope: string, change?: unknown) =>
    change
      ? new Promise<{ ok: true; references: string[] }>(resolve => {
          finish = resolve
        })
      : Promise.resolve({ ok: true as const, references: [] })
  )
  const api = { credentials } as unknown as VideoPetBridge
  const view = render(<VideoPetCredentials api={api} scope="one" language="en" />)
  await waitFor(() => expect(credentials).toHaveBeenCalledOnce())
  fireEvent.change(screen.getByLabelText('Credential reference'), { target: { value: 'PRIVATE_KEY' } })
  fireEvent.change(screen.getByLabelText('API key'), { target: { value: 'secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Bind credential' }))
  view.rerender(<VideoPetCredentials api={api} scope="two" language="en" />)
  view.rerender(<VideoPetCredentials api={api} scope="one" language="en" />)
  await act(async () => finish({ ok: true, references: ['PRIVATE_KEY'] }))
  expect(screen.queryByRole('button', { name: 'Remove binding' })).toBeNull()
  expect((screen.getByLabelText('API key') as HTMLInputElement).value).toBe('')
})
