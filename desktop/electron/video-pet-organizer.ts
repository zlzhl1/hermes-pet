import { randomUUID } from 'node:crypto'

import type { VideoPetNote, VideoPetNoteChange, VideoPetNoteDraft, VideoPetOrganizer } from './video-pet-types'

function noteDraft(value: VideoPetNoteDraft | undefined, organizer: VideoPetOrganizer): VideoPetNoteDraft {
  if (
    !value ||
    typeof value.title !== 'string' ||
    typeof value.body !== 'string' ||
    typeof value.category !== 'string' ||
    typeof value.isPinned !== 'boolean' ||
    typeof value.isArchived !== 'boolean' ||
    (value.todoId !== null && !organizer.todos.some(todo => todo.id === value.todoId)) ||
    value.title.length > 160 ||
    value.body.length > 100_000 ||
    value.category.length > 40
  ) {
    throw new Error('Invalid video pet note.')
  }

  const { title, body, category, isPinned, isArchived, todoId } = value

  return { title: title.trim(), body, category: category.trim(), isPinned, isArchived, todoId }
}

export function updateVideoPetNote(organizer: VideoPetOrganizer, change: VideoPetNoteChange): VideoPetOrganizer {
  const { notes } = organizer

  if (change?.kind === 'add') {
    const draft = noteDraft(
      { title: '', body: '', category: '', isPinned: false, isArchived: false, todoId: change.todoId ?? null },
      organizer
    )

    const note: VideoPetNote = { ...draft, id: randomUUID(), updatedAt: Date.now() }

    return { ...organizer, notes: [note, ...notes] }
  }

  if (change?.kind === 'remove') {
    return { ...organizer, notes: notes.filter(note => note.id !== change.id) }
  }

  if (change?.kind !== 'update' || !notes.some(note => note.id === change.id)) {
    throw new Error('The video pet note is unavailable.')
  }

  const draft = noteDraft(change.draft, organizer)

  return {
    ...organizer,
    notes: notes.map(note => (note.id === change.id ? { ...note, ...draft, updatedAt: Date.now() } : note))
  }
}
