import { randomUUID } from 'node:crypto'
import type { VideoPetOrganizer, VideoPetTodo, VideoPetTodoChange } from './video-pet-types'

function title(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || Array.from(value.trim()).length > 300)
    throw Error('Invalid video pet task text.')
  return value.trim()
}
function deadline(value: unknown): number | undefined {
  if (value == null) return undefined
  if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > 8.64e15)
    throw Error('Invalid video pet deadline.')
  return value
}
function dateLabel(value: number | undefined): string {
  if (value === undefined) return ''
  const date = new Date(value)
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')
  ].join('-')
}
function completed(todo: VideoPetTodo, done: unknown, now: number): VideoPetTodo {
  if (typeof done !== 'boolean') throw Error('Invalid task completion.')
  return {
    ...todo,
    done,
    updatedAt: now,
    completedAt: done ? (todo.completedAt ?? now) : undefined,
    lastRemindedAt: todo.done && !done ? undefined : todo.lastRemindedAt
  }
}
function added(change: Extract<VideoPetTodoChange, { kind: 'add' }>, now: number): VideoPetTodo {
  if (typeof change.due !== 'string' || (change.due && !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(change.due)))
    throw Error('Invalid video pet task date.')
  const precise = Object.hasOwn(change, 'dueAt')
  const dueAt = precise
    ? deadline(change.dueAt)
    : change.due.includes('T')
      ? deadline(new Date(change.due).getTime())
      : undefined
  return {
    id: randomUUID(),
    title: title(change.title),
    due: precise ? dateLabel(dueAt) : change.due.slice(0, 10),
    dueAt,
    done: false,
    createdAt: now,
    updatedAt: now
  }
}
function updated(
  todo: VideoPetTodo,
  change: Extract<VideoPetTodoChange, { kind: 'update' }>,
  now: number
): VideoPetTodo {
  let next: VideoPetTodo = { ...todo, updatedAt: now }
  if (Object.hasOwn(change, 'title')) next.title = title(change.title)
  if (Object.hasOwn(change, 'dueAt')) {
    next.dueAt = deadline(change.dueAt)
    next.due = dateLabel(next.dueAt)
    if (next.dueAt !== todo.dueAt) next.lastRemindedAt = undefined
  }
  if (Object.hasOwn(change, 'done')) next = completed(next, change.done, now)
  return next
}
/** Build the full next organizer before its single atomic disk write. */
export function updateVideoPetTodo(
  organizer: VideoPetOrganizer,
  change: VideoPetTodoChange,
  now = Date.now()
): VideoPetOrganizer {
  if (change?.kind === 'add') return { ...organizer, todos: [...organizer.todos, added(change, now)] }
  if (change?.kind === 'remove')
    return {
      todos: organizer.todos.filter(todo => todo.id !== change.id),
      notes: organizer.notes.map(note => (note.todoId === change.id ? { ...note, todoId: null } : note))
    }
  if (change?.kind !== 'update' && change?.kind !== 'complete') throw Error('Invalid video pet task command.')
  const todos = organizer.todos.map(todo => {
    if (todo.id !== change.id) return todo
    return change.kind === 'complete' ? completed(todo, change.done, now) : updated(todo, change, now)
  })
  return { ...organizer, todos }
}
