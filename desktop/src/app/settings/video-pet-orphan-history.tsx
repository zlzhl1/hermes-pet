import { useEffect, useRef, useState } from 'react'
import { useStore } from '@nanostores/react'
import { Button } from '@/components/ui/button'
import { $videoPets } from '@/store/video-pets'
import { HistoryImage } from '@/components/pet/video-pet-history'
import type { VideoPetBridge } from '../../../electron/video-pet-types'
import type {
  VideoPetOrphanSummary,
  VideoPetOrphanRequest,
  VideoPetOrphanResult
} from '../../../electron/video-pet-orphan-history'
import type { PetChatMessage } from '../../../electron/video-pet-chat'
export function VideoPetOrphanHistory({
  api,
  scope,
  language
}: {
  api: VideoPetBridge
  scope: string
  language: 'zh' | 'en'
}) {
  const zh = language === 'zh',
    snapshot = useStore($videoPets),
    pets = snapshot?.scope === scope ? snapshot.pets : []
  const [items, setItems] = useState<VideoPetOrphanSummary[]>([]),
    [selected, setSelected] = useState(''),
    [messages, setMessages] = useState<PetChatMessage[]>([]),
    [target, setTarget] = useState('')
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [confirm, setConfirm] = useState(false)
  const revision = useRef(0)
  useEffect(() => {
    revision.current++
    setItems([])
    setSelected('')
    setMessages([])
    setTarget('')
    setError('')
    setNotice('')
    setConfirm(false)
    setBusy(false)
    return () => {
      revision.current++
    }
  }, [scope, api])
  const request = async (input: VideoPetOrphanRequest, done: (value: VideoPetOrphanResult) => void) => {
    const ticket = ++revision.current
    setBusy(true)
    setError('')
    try {
      const value = await api.orphanHistory(scope, input)
      if (ticket === revision.current) done(value)
    } catch (error) {
      if (ticket === revision.current) setError(String(error))
    } finally {
      if (ticket === revision.current) setBusy(false)
    }
  }
  const refresh = () => {
    setSelected('')
    setMessages([])
    setConfirm(false)
    void request({ kind: 'list' }, value => {
      if (value.kind === 'list') setItems(value.items)
    })
  }
  const complete = (value: VideoPetOrphanResult) => {
    if (value.kind !== 'moved' && value.kind !== 'deleted') return
    setNotice(
      zh
        ? `已处理 ${value.messages} 条消息，跳过 ${value.duplicates} 条重复消息。原记录已备份。`
        : `Processed ${value.messages} messages; skipped ${value.duplicates} duplicates. Previous history backed up.`
    )
    refresh()
  }
  return (
    <details
      className="border-t py-3"
      onToggle={event => {
        if (event.currentTarget.open) refresh()
      }}
    >
      <summary className="cursor-pointer text-sm font-medium">
        {zh ? '已删除宠物的聊天记录' : 'Detached pet conversations'}
      </summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-muted-foreground">
          {zh
            ? '这里保留已移除或旧配置中未找到的宠物记录。可预览后归入现有宠物，或单独删除；操作前会备份。'
            : 'Preview conversations from removed or unmatched pets, then assign them to an existing pet or delete them. Changes are backed up first.'}
        </p>
        <Button size="sm" variant="outline" disabled={busy} onClick={refresh}>
          {zh ? '刷新记录' : 'Refresh histories'}
        </Button>
        {!busy && !items.length && (
          <p className="text-sm text-muted-foreground">{zh ? '没有未归属的记录。' : 'No detached history.'}</p>
        )}
        {items.map(item => (
          <Button
            key={item.id}
            title={item.id}
            size="sm"
            variant={selected === item.id ? 'secondary' : 'ghost'}
            disabled={busy}
            className="h-auto w-full justify-start whitespace-normal text-left"
            onClick={() => {
              setSelected(item.id)
              setMessages([])
              setConfirm(false)
              void request({ kind: 'read', id: item.id }, value => {
                if (value.kind === 'read') setMessages(value.messages)
              })
            }}
          >
            {item.preview || (zh ? '空记录' : 'Empty history')} · {item.messages} {zh ? '条' : 'messages'}
          </Button>
        ))}
        {selected && (
          <div className="space-y-3 border-t pt-3">
            <div className="max-h-72 space-y-2 overflow-auto">
              {messages.map((message, index) => (
                <article key={index} className="rounded bg-muted p-2 text-sm">
                  <p className="text-xs text-muted-foreground">
                    {message.role === 'user' ? (zh ? '我' : 'Me') : zh ? '桌宠' : 'Pet'} ·{' '}
                    {new Date(message.ts).toLocaleString()}
                  </p>
                  <p className="whitespace-pre-wrap break-words">{message.content}</p>
                  {message.image && <HistoryImage api={api} scope={scope} id={message.image.attachmentId} zh={zh} />}
                </article>
              ))}
            </div>
            <label className="flex items-center gap-2 text-sm">
              {zh ? '归入宠物' : 'Assign to pet'}
              <select
                className="min-w-0 flex-1 rounded border bg-background p-2"
                aria-label={zh ? '接收历史的宠物' : 'Pet receiving history'}
                value={target}
                disabled={busy}
                onChange={event => setTarget(event.target.value)}
              >
                <option value="">{zh ? '请选择' : 'Choose a pet'}</option>
                {pets.map(pet => (
                  <option key={pet.id} value={pet.id}>
                    {pet.settings.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                disabled={busy || !pets.some(pet => pet.id === target)}
                onClick={() => void request({ kind: 'move', id: selected, target }, complete)}
              >
                {zh ? '合并到这只宠物' : 'Merge into this pet'}
              </Button>
              <Button size="sm" variant="outline" disabled={busy} onClick={() => setConfirm(true)}>
                {zh ? '删除这份记录' : 'Delete this history'}
              </Button>
            </div>
            {confirm && (
              <div className="space-y-2">
                <p className="text-sm">
                  {zh
                    ? '确认删除当前选中的聊天记录？操作前会备份。'
                    : 'Delete the selected conversation? A backup is saved first.'}
                </p>
                <Button
                  size="sm"
                  variant="destructive"
                  disabled={busy}
                  onClick={() => void request({ kind: 'delete', id: selected }, complete)}
                >
                  {zh ? '确认删除' : 'Confirm deletion'}
                </Button>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirm(false)}>
                  {zh ? '取消' : 'Cancel'}
                </Button>
              </div>
            )}
          </div>
        )}
        {notice && (
          <p role="status" className="text-sm text-muted-foreground">
            {notice}
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        )}
      </div>
    </details>
  )
}
