import { useCallback, useEffect, useRef, useState } from 'react'

import { CompactMarkdown } from '@/components/chat/compact-markdown'
import { Button } from '@/components/ui/button'

import type {
  VideoPetBridge,
  VideoPetNote,
  VideoPetNoteChange,
  VideoPetNoteDraft,
  VideoPetOrganizer
} from '../../../electron/video-pet-types'

const input = 'w-full rounded-md border border-border bg-background p-2 text-sm'

const words = {
  en: {
    notes: 'Notes',
    back: 'Back to pet settings',
    tasks: 'To-do list',
    add: 'New note',
    search: 'Search notes',
    untitled: 'Untitled note',
    archived: 'Archived',
    active: 'Active notes',
    title: 'Note title',
    category: 'Category',
    task: 'Linked task',
    none: 'Unlinked',
    pinned: 'Pinned',
    body: 'Note body',
    preview: 'Preview',
    edit: 'Edit',
    remove: 'Delete note',
    confirm: 'Delete this note?',
    save: 'Save note',
    empty: 'No matching notes.',
    loading: 'Loading notes…'
  },
  zh: {
    notes: '笔记',
    back: '返回桌宠设置',
    tasks: '待办事项',
    add: '新建笔记',
    search: '搜索笔记',
    untitled: '未命名笔记',
    archived: '已归档',
    active: '当前笔记',
    title: '笔记标题',
    category: '分类',
    task: '关联待办',
    none: '未关联',
    pinned: '置顶',
    body: '笔记正文',
    preview: '预览',
    edit: '编辑',
    remove: '删除笔记',
    confirm: '删除这篇笔记？',
    save: '保存笔记',
    empty: '没有符合条件的笔记。',
    loading: '正在加载笔记…'
  }
}

interface NoteEditorProps {
  note: VideoPetNote
  data: VideoPetOrganizer
  copy: typeof words.en
  openTodos: (id: string) => void
  write: (change: VideoPetNoteChange) => Promise<VideoPetOrganizer>
  remove: () => void
}

function NoteEditor({ copy, data, note, openTodos, remove, write }: NoteEditorProps) {
  const [draft, setDraft] = useState<VideoPetNoteDraft>(note)
  const [preview, setPreview] = useState(false)
  const pending = useRef<VideoPetNoteDraft | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  useEffect(
    () => () => {
      clearTimeout(timer.current)

      if (pending.current) {
        void write({ kind: 'update', id: note.id, draft: pending.current }).catch(() => undefined)
      }
    },
    [note.id, write]
  )

  useEffect(() => {
    if (draft.todoId && !data.todos.some(todo => todo.id === draft.todoId)) {
      setDraft(value => ({ ...value, todoId: null }))
      if (pending.current) pending.current = { ...pending.current, todoId: null }
    }
  }, [data.todos, draft.todoId])

  function flush() {
    clearTimeout(timer.current)

    const value = pending.current

    if (value) {
      pending.current = null
      void write({ kind: 'update', id: note.id, draft: value }).catch(() => {
        if (pending.current === null) {
          pending.current = value
        }
      })
    }
  }

  function change(patch: Partial<VideoPetNoteDraft>) {
    const next = { ...draft, ...patch }
    pending.current = next
    setDraft(next)
    clearTimeout(timer.current)
    timer.current = setTimeout(flush, 600)
  }

  return (
    <section className="grid gap-3" onBlur={flush}>
      <label className="grid gap-1 text-sm">
        {copy.title}
        <input
          className={input}
          maxLength={160}
          onChange={e => change({ title: e.target.value })}
          value={draft.title}
        />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-sm">
          {copy.category}
          <input
            className={input}
            maxLength={40}
            onChange={e => change({ category: e.target.value })}
            value={draft.category}
          />
        </label>
        <label className="grid gap-1 text-sm">
          {copy.task}
          <select
            className={input}
            onChange={e => change({ todoId: e.target.value || null })}
            value={draft.todoId ?? ''}
          >
            <option value="">{copy.none}</option>
            {data.todos.map(todo => (
              <option key={todo.id} value={todo.id}>
                {todo.title}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5">
          <input checked={draft.isPinned} onChange={e => change({ isPinned: e.target.checked })} type="checkbox" />
          {copy.pinned}
        </label>
        <label className="flex items-center gap-1.5">
          <input checked={draft.isArchived} onChange={e => change({ isArchived: e.target.checked })} type="checkbox" />
          {copy.archived}
        </label>
        {draft.todoId && (
          <Button onClick={() => openTodos(draft.todoId!)} size="sm" variant="ghost">
            {copy.tasks}
          </Button>
        )}
      </div>
      {preview ? (
        <CompactMarkdown className="min-h-40 rounded-md border border-border p-3" text={draft.body} />
      ) : (
        <label className="grid gap-1 text-sm">
          {copy.body}
          <textarea
            className={input}
            maxLength={100_000}
            onChange={e => change({ body: e.target.value })}
            rows={8}
            value={draft.body}
          />
        </label>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => setPreview(current => !current)} size="sm" variant="outline">
          {preview ? copy.edit : copy.preview}
        </Button>
        <Button onClick={flush} size="sm" variant="outline">
          {copy.save}
        </Button>
        <Button
          onClick={() => {
            if (window.confirm(copy.confirm)) {
              clearTimeout(timer.current)
              pending.current = null
              remove()
            }
          }}
          size="sm"
          variant="ghost"
        >
          {copy.remove}
        </Button>
      </div>
    </section>
  )
}

interface VideoPetNotesProps {
  api: VideoPetBridge
  close: () => void
  closeLabel?: string
  filterTask: string | null
  language: keyof typeof words
  openTodos: (id: string) => void
  scope: string
}

export function VideoPetNotes({ api, close, closeLabel, filterTask, language, openTodos, scope }: VideoPetNotesProps) {
  const copy = words[language]
  const [data, setData] = useState<VideoPetOrganizer | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    let sequence = 0
    const refresh = () => {
      const request = ++sequence
      void api
        .organizer(scope)
        .then(result => {
          if (current && request === sequence) setData(result)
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

  const write = useCallback(
    async (change: VideoPetNoteChange) => {
      setError('')

      try {
        const next = await api.editNote(scope, change)
        setData(next)

        return next
      } catch (failure) {
        setError(String(failure))
        throw failure
      }
    },
    [api, scope]
  )

  const task = data?.todos.find(todo => todo.id === filterTask)
  const active = data?.notes.find(note => note.id === selected)
  const query = search.trim().toLocaleLowerCase()

  const notes =
    data?.notes
      .filter(note => {
        const matches = [note.title, note.body, note.category].some(value => value.toLocaleLowerCase().includes(query))

        return note.isArchived === archived && (!filterTask || note.todoId === filterTask) && matches
      })
      .sort((a, b) => Number(b.isPinned) - Number(a.isPinned) || b.updatedAt - a.updatedAt) ?? []

  return (
    <section className="grid gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-medium">{copy.notes}</h3>
        <Button onClick={close} size="sm" variant="outline">
          {closeLabel ?? copy.back}
        </Button>
      </div>
      {task && (
        <Button className="justify-self-start" onClick={() => openTodos(task.id)} size="sm" variant="ghost">
          {copy.tasks} · {task.title}
        </Button>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <input
          aria-label={copy.search}
          className={input + ' min-w-32 flex-1'}
          onChange={e => setSearch(e.target.value)}
          placeholder={copy.search}
          type="search"
          value={search}
        />
        <Button
          onClick={() => {
            setArchived(!archived)
            setSelected(null)
          }}
          size="sm"
          variant="outline"
        >
          {archived ? copy.active : copy.archived}
        </Button>
        <Button
          disabled={!data || Boolean(filterTask && !task)}
          onClick={() => {
            void write({ kind: 'add', todoId: task?.id })
              .then(next => {
                setArchived(false)
                setSearch('')
                setSelected(next.notes[0].id)
              })
              .catch(() => undefined)
          }}
          size="sm"
        >
          {copy.add}
        </Button>
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {data && notes.length === 0 && <p className="text-sm text-muted-foreground">{copy.empty}</p>}
      {!data && !error && <p className="text-sm text-muted-foreground">{copy.loading}</p>}
      <div className="flex flex-wrap gap-2">
        {notes.map(note => (
          <Button
            aria-pressed={note.id === selected}
            key={note.id}
            onClick={() => setSelected(note.id)}
            size="sm"
            variant={note.id === selected ? 'secondary' : 'outline'}
          >
            {note.title || copy.untitled}
            {note.category && ' · ' + note.category}
            {note.isPinned && ' · ' + copy.pinned}
          </Button>
        ))}
      </div>
      {data && active && (
        <NoteEditor
          copy={copy}
          data={data}
          key={active.id}
          note={active}
          openTodos={openTodos}
          remove={() => void write({ kind: 'remove', id: active.id }).catch(() => undefined)}
          write={write}
        />
      )}
    </section>
  )
}
