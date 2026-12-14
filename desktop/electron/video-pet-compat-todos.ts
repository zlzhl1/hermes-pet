import { petCompatFailure } from './video-pet-compat-state'
import type { VideoPetLibrary } from './video-pet-library'
import type { VideoPetTodo, VideoPetTodoChange } from './video-pet-types'

const wire = (todo: VideoPetTodo) => ({
  id: todo.id,
  text: todo.title,
  dueAt: todo.dueAt ?? null,
  done: todo.done,
  createdAt: todo.createdAt ?? 0,
  updatedAt: todo.updatedAt ?? todo.createdAt ?? 0,
  completedAt: todo.completedAt ?? null,
  lastRemindedAt: todo.lastRemindedAt ?? null
})
const validText = (value: unknown): value is string =>
  typeof value === 'string' && !!value.trim() && Array.from(value.trim()).length <= 200
const validDue = (value: unknown): value is number | null | undefined =>
  value == null || (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= 8.64e15)

export function petCompatTodos(
  library: VideoPetLibrary,
  scope: string,
  method: string,
  id: string | undefined,
  body: Record<string, unknown>
) {
  if (method === 'GET')
    return {
      ok: true,
      todos: library
        .listTodos(scope)
        .map(wire)
        .sort(
          (a, b) =>
            Number(a.done) - Number(b.done) ||
            (a.done
              ? (b.completedAt ?? 0) - (a.completedAt ?? 0)
              : (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || a.createdAt - b.createdAt)
        )
    }
  if (method === 'POST') {
    if (!validText(body.text) || !validDue(body.dueAt))
      return petCompatFailure('bad-request', 'Supply text (1-200 characters) and a timestamp or null dueAt.')
    const items = library.editTodo(scope, { kind: 'add', title: body.text, due: '', dueAt: body.dueAt })
    return { ok: true, todo: wire(items.at(-1)!) }
  }
  if (!id || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) return petCompatFailure('bad-request', 'Invalid todo id.')
  const exists = library.listTodos(scope).some(todo => todo.id === id)
  if (method === 'DELETE') {
    if (exists) library.editTodo(scope, { kind: 'remove', id })
    return { ok: true, removed: exists }
  }
  const patch: Extract<VideoPetTodoChange, { kind: 'update' }> = { kind: 'update', id }
  if (Object.hasOwn(body, 'text')) {
    if (!validText(body.text)) return petCompatFailure('bad-request', 'Invalid text.')
    patch.title = body.text
  }
  if (Object.hasOwn(body, 'dueAt')) {
    if (!validDue(body.dueAt)) return petCompatFailure('bad-request', 'Invalid dueAt.')
    patch.dueAt = body.dueAt
  }
  if (Object.hasOwn(body, 'done')) {
    if (typeof body.done !== 'boolean') return petCompatFailure('bad-request', 'Invalid done.')
    patch.done = body.done
  }
  if (Object.keys(patch).length === 2) return petCompatFailure('bad-request', 'No fields to update.')
  if (!exists) return petCompatFailure('todo-not-found', 'Todo not found.')
  const items = library.editTodo(scope, patch)
  return { ok: true, todo: wire(items.find(todo => todo.id === id)!) }
}
