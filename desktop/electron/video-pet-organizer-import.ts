import type { VideoPetNote, VideoPetOrganizer, VideoPetTodo } from './video-pet-types'

interface OrganizerImport {
  organizer: VideoPetOrganizer
  todos: number
  notes: number
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Invalid dsh-pet organizer record.')
  }

  return value as Record<string, unknown>
}

function legacyId(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 160) {
    throw new Error('Invalid dsh-pet organizer ID.')
  }

  return 'dsh:' + value
}

function timestamp(value: unknown): number | undefined {
  if (value === null || value === undefined) {
    return undefined
  }

  if (typeof value !== 'number' || !Number.isFinite(new Date(value).getTime())) {
    throw new Error('Invalid dsh-pet organizer timestamp.')
  }

  return value
}

function readTodo(value: unknown): VideoPetTodo {
  const data = record(value)

  if (typeof data.text !== 'string' || !data.text.trim() || typeof data.done !== 'boolean') {
    throw new Error('Invalid dsh-pet task.')
  }

  const dueAt = timestamp(data.dueAt)

  return {
    id: legacyId(data.id),
    title: data.text.trim(),
    due: dueAt === undefined ? '' : new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short' }).format(dueAt),
    dueAt,
    done: data.done,
    completedAt: timestamp(data.completedAt),
    createdAt: timestamp(data.createdAt),
    lastRemindedAt: timestamp(data.lastRemindedAt)
  }
}

function readNote(value: unknown, taskIds: Set<string>): VideoPetNote {
  const data = record(value)

  if (
    typeof data.title !== 'string' ||
    typeof data.body !== 'string' ||
    (data.category != null && typeof data.category !== 'string') ||
    typeof data.isPinned !== 'boolean' ||
    typeof data.isArchived !== 'boolean'
  ) {
    throw new Error('Invalid dsh-pet note.')
  }

  const taskId = data.todoId ? legacyId(data.todoId) : null

  return {
    id: legacyId(data.id),
    title: data.title,
    body: data.body,
    category: String(data.category ?? ''),
    todoId: taskId && taskIds.has(taskId) ? taskId : null,
    isPinned: data.isPinned,
    isArchived: data.isArchived,
    updatedAt: timestamp(data.updatedAt) ?? 0
  }
}

export function mergeVideoPetOrganizer(organizer: VideoPetOrganizer, sources: unknown[]): OrganizerImport {
  const importedTodos: unknown[] = []
  const importedNotes: unknown[] = []

  for (const source of sources) {
    const data = record(source)

    if (data.version !== 1 || (!Array.isArray(data.todos) && !Array.isArray(data.notes))) {
      throw new Error('Choose a dsh-pet todos.json or notes.json file.')
    }

    if (Array.isArray(data.todos)) {
      importedTodos.push(...data.todos)
    }

    if (Array.isArray(data.notes)) {
      importedNotes.push(...data.notes)
    }
  }

  const todos = new Map(organizer.todos.map(todo => [todo.id, todo]))

  for (const value of importedTodos) {
    const todo = readTodo(value)

    if (!todos.has(todo.id)) {
      todos.set(todo.id, todo)
    }
  }

  const taskIds = new Set(todos.keys())
  const notes = new Map(organizer.notes.map(note => [note.id, note]))

  for (const value of importedNotes) {
    const note = readNote(value, taskIds)

    if (!notes.has(note.id)) {
      notes.set(note.id, note)
    }
  }

  return {
    organizer: { todos: [...todos.values()], notes: [...notes.values()] },
    todos: todos.size - organizer.todos.length,
    notes: notes.size - organizer.notes.length
  }
}
