import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { prepareVideoPetChatImage, type VideoPetChatAttachment } from '@/lib/video-pet-chat-image'

import type { PetChatMessage } from '../../../electron/video-pet-chat'
import type { VideoPetBridge, VideoPetPanelContext } from '../../../electron/video-pet-types'

interface Props {
  api: VideoPetBridge
  context: VideoPetPanelContext
  close: () => void
}

export function VideoPetPanelChat({ api, context, close }: Props) {
  const zh = context.language === 'zh'
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState('')
  const [history, setHistory] = useState<PetChatMessage[]>([])
  const [image, setImage] = useState<VideoPetChatAttachment>()
  const list = useRef<HTMLDivElement>(null)

  const pending = useRef(false)
  const file = useRef<HTMLInputElement>(null)
  useEffect(() => {
    let valid = true

    void api
      .panelChat({ method: 'GET' })
      .then(
        result => {
          if (!valid) {
            return
          }

          if (result.ok) {
            setHistory(result.messages ?? [])
          } else {
            setError(result.message ?? result.reason ?? '')
          }
        },
        e => {
          if (valid) {
            setError(String(e))
          }
        }
      )
      .finally(() => {
        if (valid) {
          setBusy(false)
        }
      })

    return () => {
      valid = false
    }
  }, [api, context])
  useEffect(() => {
    if (list.current) {
      list.current.scrollTop = list.current.scrollHeight
    }
  }, [history])

  async function run(action: 'POST' | 'full') {
    if (pending.current || busy) {
      return
    }
    const text = draft.trim()

    if (action === 'POST' && !text) {
      return
    }
    pending.current = true
    setBusy(true)
    setError('')

    try {
      const result = await api.panelChat({
        method: action,
        text,
        attachment: image ? { mediaType: image.mediaType, data: image.data } : undefined
      })

      if (!result.ok) {
        throw Error(result.message ?? result.reason)
      }

      if (!list.current || action === 'full') {
        return
      }
      setDraft('')
      setImage(undefined)
      const saved = await api.panelChat({ method: 'GET' })

      if (!saved.ok) {
        throw Error(saved.message ?? saved.reason)
      }

      if (list.current) {
        setHistory(saved.messages ?? [])
      }
    } catch (e) {
      if (list.current) {
        setError(String(e))
      }
    } finally {
      pending.current = false

      if (list.current) {
        setBusy(false)
      }
    }
  }

  async function attach(selected?: File) {
    if (!selected) {
      return
    }
    setBusy(true)

    try {
      const prepared = await prepareVideoPetChatImage(selected)

      if (list.current) {
        setImage(prepared)
      }
    } catch (e) {
      if (list.current) {
        setError(String(e))
      }
    } finally {
      if (list.current) {
        setBusy(false)
      }
    }
  }

  return (
    <section className="flex h-[calc(100vh-92px)] min-h-48 flex-col gap-2" data-video-pet-panel-chat="">
      <header className="flex items-center gap-2">
        <strong className="mr-auto truncate">{context.name}</strong>
        <Button disabled={busy || !!draft || !!image} onClick={() => void run('full')} size="sm" variant="ghost">
          {zh ? '完整对话' : 'Full chat'}
        </Button>
        <Button onClick={close} size="sm" variant="ghost">
          {zh ? '关闭' : 'Close'}
        </Button>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-auto" ref={list} role="log">
        {history.map((message, i) => (
          <p
            className={
              'max-w-[90%] whitespace-pre-wrap break-words rounded-xl px-3 py-2 text-sm ' +
              (message.role === 'user' ? 'self-end bg-primary text-primary-foreground' : 'self-start bg-muted')
            }
            key={message.ts + '-' + i}
          >
            {message.image ? (zh ? '[图片] ' : '[Image] ') : ''}
            {message.content}
          </p>
        ))}
      </div>
      {error && (
        <p className="text-sm text-destructive" role="alert">
          {error}
        </p>
      )}
      {image && (
        <button className="truncate text-left text-xs" onClick={() => setImage(undefined)}>
          {image.name} ×
        </button>
      )}
      <form
        className="flex items-center gap-2"
        onSubmit={e => {
          e.preventDefault()
          void run('POST')
        }}
      >
        <input
          accept="image/*"
          hidden
          onChange={e => {
            void attach(e.target.files?.[0])
            e.target.value = ''
          }}
          ref={file}
          type="file"
        />
        <Button disabled={busy} onClick={() => file.current?.click()} size="sm" type="button" variant="ghost">
          {zh ? '图片' : 'Image'}
        </Button>
        <input
          aria-label={zh ? '消息' : 'Message'}
          className="min-w-0 flex-1 rounded border bg-background px-2 py-1 text-sm"
          disabled={busy}
          onChange={e => setDraft(e.target.value)}
          placeholder={zh ? '和桌宠说点什么' : 'Message your pet'}
          value={draft}
        />
        <Button disabled={busy || !draft.trim()} size="sm" type="submit">
          {zh ? '发送' : 'Send'}
        </Button>
      </form>
    </section>
  )
}
