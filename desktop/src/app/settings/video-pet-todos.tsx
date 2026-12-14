import { type FormEvent, useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'

import { videoPetDeadline } from '../../../electron/video-pet-todo-time'
import type { VideoPetBridge, VideoPetOrganizer } from '../../../electron/video-pet-types'

interface VideoPetTodosProps {
  api: VideoPetBridge
  language: 'en' | 'zh'
  scope: string
  close: () => void
  closeLabel?: string
  focusTask: string | null
  openNotes: (id: string) => void
}

export function VideoPetTodos({ api, language, scope, close, closeLabel, focusTask, openNotes }: VideoPetTodosProps) {
  const zh = language === 'zh'
  const [organizer, setOrganizer] = useState<VideoPetOrganizer>({ todos: [], notes: [] })
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = 'rounded-md border border-border bg-background p-1.5 text-sm'

  useEffect(() => {
    let current = true
    let sequence = 0
    const refresh = () => {
      const request = ++sequence
      void api
        .organizer(scope)
        .then(result => {
          if (current && request === sequence) setOrganizer(result)
        })
        .catch(error => {
          if (current && request === sequence) setError(String(error))
        })
    }
    const stop = api.onOrganizerChanged(changed => {
      if (changed === scope) refresh()
    })
    refresh()
    return () => {
      current = false
      stop()
    }
  }, [api, scope])

  async function change(update: Parameters<VideoPetBridge['editTodo']>[1]) {
    setBusy(true)
    setError('')

    try {
      await api.editTodo(scope, update)
      setOrganizer(await api.organizer(scope))

      return true
    } catch (error) {
      setError(String(error))

      return false
    } finally {
      setBusy(false)
    }
  }

  function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void change({ kind: 'add', title, due }).then(saved => {
      if (saved) {
        setTitle('')
        setDue('')
      }
    })
  }

  const sorted = [...organizer.todos].sort((a, b) => {
    if (a.done !== b.done) {
      return Number(a.done) - Number(b.done)
    }

    if (a.done) {
      return (b.completedAt ?? 0) - (a.completedAt ?? 0)
    }

    const first = videoPetDeadline(a)
    const second = videoPetDeadline(b)

    return first === second ? 0 : first - second
  })

  const time = new Intl.DateTimeFormat(language === 'zh' ? 'zh-CN' : 'en', { dateStyle: 'short', timeStyle: 'short' })
  const now = Date.now()

  return (
    <section className="grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-medium">{zh ? '待办事项' : 'To-do list'}</h3>
        <Button onClick={close} size="sm" variant="outline">
          {closeLabel ?? (zh ? '返回桌宠设置' : 'Back to pet settings')}
        </Button>
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={add}>
        <label className="grid flex-1 gap-1 text-sm">
          {zh ? '待办内容' : 'Task'}
          <input
            className={input}
            maxLength={300}
            onChange={event => setTitle(event.target.value)}
            required
            value={title}
          />
        </label>
        <label className="grid gap-1 text-sm">
          {zh ? '截止日期和时间' : 'Due date and time'}
          <input className={input} onChange={event => setDue(event.target.value)} type="datetime-local" value={due} />
        </label>
        <Button disabled={busy || !title.trim()} size="sm" type="submit">
          {zh ? '添加' : 'Add'}
        </Button>
      </form>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      <ul className="grid gap-2">
        {sorted.map(item => (
          <li
            className={`flex flex-wrap items-center gap-2 rounded-md border p-2 ${item.id === focusTask ? 'border-primary' : 'border-border'}`}
            key={item.id}
          >
            <label className="flex flex-1 items-center gap-2 text-sm">
              <input
                checked={item.done}
                disabled={busy}
                onChange={event => void change({ kind: 'complete', id: item.id, done: event.target.checked })}
                type="checkbox"
              />
              <span className={item.done ? 'text-muted-foreground line-through' : undefined}>{item.title}</span>
            </label>
            {item.due && (
              <time className="text-xs text-muted-foreground" dateTime={item.due}>
                {item.dueAt === undefined ? item.due : time.format(item.dueAt)}
              </time>
            )}
            {!item.done && videoPetDeadline(item) < now && (
              <span className="text-xs text-destructive">{zh ? '已逾期' : 'Overdue'}</span>
            )}
            <Button onClick={() => openNotes(item.id)} size="sm" variant="ghost">
              {zh ? '笔记' : 'Notes'} ({organizer.notes.filter(note => note.todoId === item.id).length})
            </Button>
            <Button
              disabled={busy}
              onClick={() => {
                if (window.confirm(zh ? '删除这项待办？' : 'Delete this task?')) {
                  void change({ kind: 'remove', id: item.id })
                }
              }}
              size="sm"
              variant="ghost"
            >
              {zh ? '删除' : 'Delete'}
            </Button>
          </li>
        ))}
      </ul>
    </section>
  )
}
