import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'
import { VideoPetTodos } from './video-pet-todos'
import { VideoPetNotes } from './video-pet-notes'
import type { VideoPetBridge, VideoPetNoteChange, VideoPetOrganizer } from '../../../electron/video-pet-types'
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

function fixture() {
  let data: VideoPetOrganizer = {
    todos: [{ id: 'task', title: 'Original task', due: '', done: false }],
    notes: [
      {
        id: 'note',
        title: 'Draft note',
        body: 'Saved body',
        category: '',
        todoId: 'task',
        isPinned: false,
        isArchived: false,
        updatedAt: 0
      }
    ]
  }
  let receive!: (scope: string) => void
  const organizer = vi.fn(async () => data)
  const editNote = vi.fn(async (_scope: string, change: VideoPetNoteChange) => {
    if (change.kind === 'update')
      data = { ...data, notes: data.notes.map(note => (note.id === change.id ? { ...note, ...change.draft } : note)) }
    return data
  })
  const api = {
    organizer,
    editNote,
    onOrganizerChanged: (callback: typeof receive) => {
      receive = callback
      return () => {}
    }
  } as unknown as VideoPetBridge
  return {
    api,
    organizer,
    editNote,
    read: () => data,
    set: (next: VideoPetOrganizer) => {
      data = next
    },
    notify: (scope = 'isolated') => receive(scope)
  }
}

test('an open task panel refreshes external edits only for its owning profile', async () => {
  const f = fixture()
  await act(async () => {
    render(
      <VideoPetTodos
        api={f.api}
        scope="isolated"
        language="en"
        close={() => {}}
        focusTask={null}
        openNotes={() => {}}
      />
    )
  })
  expect(screen.getByText('Original task')).toBeTruthy()
  f.set({ ...f.read(), todos: [{ id: 'task', title: 'Changed by a script', due: '', done: true }] })
  await act(async () => f.notify('other'))
  expect(f.organizer).toHaveBeenCalledTimes(1)
  await act(async () => f.notify())
  expect(screen.getByText('Changed by a script')).toBeTruthy()
  expect(screen.queryByText('Original task')).toBeNull()
})

test('deleting a linked task preserves an unsaved note draft and removes its stale association', async () => {
  vi.useFakeTimers()
  const f = fixture()
  await act(async () => {
    render(
      <VideoPetNotes
        api={f.api}
        scope="isolated"
        language="en"
        close={() => {}}
        filterTask={null}
        openTodos={() => {}}
      />
    )
  })
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Draft note' })))
  await act(async () =>
    fireEvent.change(screen.getByRole('textbox', { name: 'Note body' }), { target: { value: 'Unsaved body survives' } })
  )
  f.set({ todos: [], notes: f.read().notes.map(note => ({ ...note, todoId: null })) })
  await act(async () => f.notify())
  await act(async () => vi.advanceTimersByTimeAsync(600))
  expect(f.editNote).toHaveBeenCalledWith(
    'isolated',
    expect.objectContaining({
      kind: 'update',
      draft: expect.objectContaining({ body: 'Unsaved body survives', todoId: null })
    })
  )
})
