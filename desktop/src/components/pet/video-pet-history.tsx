import { useEffect, useState, type RefObject } from 'react'
import { CompactMarkdown } from '@/components/chat/compact-markdown'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import type { VideoPet, VideoPetBridge } from '../../../electron/video-pet-types'
import type { PetChatMessage } from '../../../electron/video-pet-chat'
import { normalizeVideoPetSpeech } from '../../../electron/video-pet-speech'
export function PetChatPicture({ src, title, zh }: { src: string; title: string; zh: boolean }) {
  const [open, setOpen] = useState(false),
    [zoom, setZoom] = useState(100)
  return (
    <>
      <button
        type="button"
        aria-label={zh ? '放大图片' : 'Enlarge image'}
        className="mt-2 flex min-h-11 min-w-11 max-w-full items-center justify-center rounded focus-visible:ring-2 focus-visible:ring-ring"
        onClick={() => {
          setZoom(100)
          setOpen(true)
        }}
      >
        <img alt={title} src={src} className="max-h-40 max-w-full rounded object-contain" />
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="h-[85vh] max-w-[90vw]" bodyClassName="flex min-h-0 flex-col gap-3 p-4">
          <DialogTitle>{zh ? '聊天图片' : 'Chat image'}</DialogTitle>
          <DialogDescription className="sr-only">
            {zh ? '缩放查看完整图片' : 'Zoom to inspect the full image'}
          </DialogDescription>
          <label>
            {zh ? '缩放' : 'Zoom'} {zoom}%
            <input
              aria-label={zh ? '图片缩放' : 'Image zoom'}
              type="range"
              min={50}
              max={300}
              step={10}
              value={zoom}
              onChange={event => setZoom(Number(event.target.value))}
            />
          </label>
          <div className="min-h-0 flex-1 overflow-auto">
            <img alt={title} src={src} style={{ width: zoom + '%', maxWidth: 'none' }} />
          </div>
        </DialogContent>
      </Dialog>
    </>
  )
}
export function HistoryImage({ api, scope, id, zh }: { api: VideoPetBridge; scope: string; id: string; zh: boolean }) {
  const [url, setUrl] = useState<string | null>(null),
    [failed, setFailed] = useState(false),
    [revision, retry] = useState(0)
  useEffect(() => {
    let active = true
    setUrl(null)
    setFailed(false)
    void api
      .dialogueImage(scope, id)
      .then(value => {
        if (active) {
          setUrl(value)
          setFailed(!value)
        }
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => {
      active = false
    }
  }, [api, scope, id, revision])
  if (failed)
    return (
      <button type="button" onClick={() => retry(value => value + 1)}>
        {zh ? '图片加载失败，重试' : 'Image unavailable. Retry'}
      </button>
    )
  return url ? <PetChatPicture src={url} title="" zh={zh} /> : null
}
interface Props {
  api: VideoPetBridge
  scope: string
  pet: VideoPet
  messages: PetChatMessage[]
  selected: number[]
  onSelect: (ts: number) => void
  onRemove: (times: number[]) => void
  onRead: (message: PetChatMessage) => void
  list: RefObject<HTMLDivElement | null>
  zh: boolean
}
export function VideoPetHistory({ api, scope, pet, messages, selected, onSelect, onRemove, onRead, list, zh }: Props) {
  const start = Math.max(0, messages.length - normalizeVideoPetSpeech(pet.settings.speech).chatMemoryRounds * 2)
  const seen = new Set<number>()
  return (
    <div ref={list} className="min-h-40 flex-1 space-y-3 overflow-y-auto" role="log" aria-live="polite">
      {!messages.length && (
        <p className="text-sm text-muted-foreground">{zh ? '和宠物说句话吧。' : 'Say hello to your pet.'}</p>
      )}
      {messages.map((message, index) => {
        const first = !seen.has(message.ts)
        seen.add(message.ts)
        return (
          <article
            key={message.ts + ':' + message.role + ':' + index}
            data-video-pet-local-context={index >= start ? 'included' : 'excluded'}
            className={'rounded-lg p-3 ' + (message.role === 'user' ? 'ml-8 bg-primary/10' : 'mr-8 bg-muted')}
          >
            <div className="mb-1 flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span>
                {first && (
                  <input
                    type="checkbox"
                    checked={selected.includes(message.ts)}
                    aria-label={(zh ? '选择这一轮 ' : 'Select round ') + new Date(message.ts).toLocaleString()}
                    onChange={() => onSelect(message.ts)}
                  />
                )}
                {message.role === 'user' ? (zh ? '我' : 'You') : pet.settings.name} ·{' '}
                <time title={new Date(message.ts).toISOString()}>{new Date(message.ts).toLocaleString()}</time>
              </span>
              <button
                aria-label={zh ? '删除这一轮' : 'Delete this round'}
                onClick={() => onRemove([message.ts])}
                className="hover:text-foreground"
              >
                ×
              </button>
            </div>
            {index === start && (
              <p className="mb-1 text-xs text-muted-foreground">
                {zh ? '从这里开始纳入本地对话上下文' : 'Local conversation context starts here'}
              </p>
            )}
            <CompactMarkdown text={message.content} />
            {message.image && <HistoryImage api={api} scope={scope} id={message.image.attachmentId} zh={zh} />}
            {message.meme && pet.images?.some(image => image.name === message.meme) && (
              <PetChatPicture
                src={pet.images.find(image => image.name === message.meme)!.url}
                title={message.meme}
                zh={zh}
              />
            )}
            {message.role === 'assistant' && message.content && (
              <Button size="sm" variant="ghost" onClick={() => onRead(message)}>
                {zh ? '朗读' : 'Read aloud'}
              </Button>
            )}
          </article>
        )
      })}
    </div>
  )
}
