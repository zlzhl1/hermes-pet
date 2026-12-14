import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { VideoPetLibrary } from './video-pet-library'
import { VideoPetCompatibility } from './video-pet-compat'
import { petCompatTodos } from './video-pet-compat-todos'

test('legacy HTTP todo writes persist exact deadlines, rearm reminders and preserve linked notes', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'pet-http-todos-'))
  const scope = 'isolated'
  const library = new VideoPetLibrary(root)
  const host = new VideoPetCompatibility({
    snapshot: () => ({ scope, pets: [] }),
    lockChanged: () => {},
    execute: (_action, _pet, body) =>
      petCompatTodos(library, scope, String(body.method), typeof body.id === 'string' ? body.id : undefined, body)
  })
  try {
    const url = await host.start(0)
    const call = async (route: string, method = 'GET', body?: unknown) => {
      const response = await fetch(url + route, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) })
      })
      return { status: response.status, value: await response.json() }
    }
    const due = Date.now() + 1234
    const created = await call('/todos', 'POST', { text: 'legacy task', dueAt: due })
    expect(created.value).toMatchObject({
      ok: true,
      todo: { text: 'legacy task', dueAt: due, done: false, lastRemindedAt: null }
    })
    const id = created.value.todo.id
    expect(library.takeReminder(scope, due + 1000)?.id).toBe(id)
    expect((await call('/todos/' + id, 'PATCH', { done: false })).value.todo.lastRemindedAt).toBe(due + 1000)
    expect((await call('/todos/' + id, 'PATCH', { text: 'renamed', dueAt: due + 60000 })).value.todo).toMatchObject({
      text: 'renamed',
      dueAt: due + 60000,
      lastRemindedAt: null
    })
    const bad = await call('/todos/' + id, 'PATCH', { text: 'must not commit', done: 'yes' })
    expect(bad.value).toMatchObject({ ok: false, reason: 'bad-request' })
    expect(library.listTodos(scope)[0].title).toBe('renamed')
    const done = await call('/todos/' + id, 'PATCH', { done: true })
    expect(done.value.todo.completedAt).toEqual(expect.any(Number))
    expect((await call('/todos/' + id, 'PATCH', { done: false })).value.todo).toMatchObject({
      done: false,
      completedAt: null,
      lastRemindedAt: null
    })
    expect(new VideoPetLibrary(root).listTodos(scope)[0]).toMatchObject({ id, dueAt: due + 60000 })
    expect(new VideoPetLibrary(root).listTodos('other')).toEqual([])
    const note = library.editNote(scope, { kind: 'add', todoId: id }).notes[0]
    expect((await call('/todos/' + id, 'DELETE')).value).toEqual({ ok: true, removed: true })
    expect(new VideoPetLibrary(root).organizer(scope).notes).toMatchObject([{ id: note.id, todoId: null }])
    expect((await call('/todos/' + id, 'DELETE')).value).toEqual({ ok: true, removed: false })
    expect((await call('/todos/' + id, 'PATCH', { done: true })).value.reason).toBe('todo-not-found')
    expect((await call('/todos', 'PATCH', {})).status).toBe(405)
    expect((await call('/todos', 'POST')).status).toBe(400)
    expect((await call('/todos', 'POST', { text: 'x'.repeat(17000) })).status).toBe(413)
  } finally {
    host.close()
    await rm(root, { recursive: true, force: true })
  }
})
