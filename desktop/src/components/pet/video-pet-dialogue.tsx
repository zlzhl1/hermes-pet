import { prepareVideoPetChatImage, type VideoPetChatAttachment as Attachment } from '@/lib/video-pet-chat-image'
import { VideoPetHistory } from './video-pet-history'
import { useStore } from '@nanostores/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { VideoPetMicrophone } from './video-pet-microphone'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { useI18n } from '@/i18n'
import { confirm } from '@/store/confirm'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { $videoPets, videoPetScope } from '@/store/video-pets'
import { $videoPetDialogue, type VideoPetDialogueTarget } from '@/store/video-pet-dialogue'
import type { VideoPet, VideoPetBridge } from '../../../electron/video-pet-types'
import type { PetChatMessage } from '../../../electron/video-pet-chat'

interface Props {
  api: VideoPetBridge
  target: VideoPetDialogueTarget
  pet: VideoPet
  zh: boolean
}
function Dialogue({ api, target, pet, zh }: Props) {
  const [messages, setMessages] = useState<PetChatMessage[]>([])
  const [selected, setSelected] = useState<number[]>([])
  const historyRequest = useRef(0)
  const imageRequest = useRef(0)
  const [draft, setDraft] = useState('')
  const [attachment, setAttachment] = useState<Attachment | null>(null)
  const [rounds, setRounds] = useState(200)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const active = useRef(true)
  const pending = useRef<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const load = useCallback(async () => {
    const request = ++historyRequest.current
    try {
      const result = await api.dialogue(target.scope, target.petId, { method: 'GET', rounds })
      if (!active.current || request !== historyRequest.current) return
      if (!result.ok) throw Error(result.message || result.reason)
      setMessages(result.messages ?? [])
      setSelected(current => current.filter(ts => result.messages?.some(message => message.ts === ts)))
    } catch (error) {
      if (active.current && request === historyRequest.current) setError(String(error))
    }
  }, [api, target.scope, target.petId, rounds])
  useEffect(() => {
    active.current = true
    void load()
    return () => {
      active.current = false
      if (pending.current) api.cancelDialogue(target.scope, pending.current)
    }
  }, [api, target.scope, load])
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight })
  }, [messages])
  const stop = () => {
    if (pending.current) api.cancelDialogue(target.scope, pending.current)
    pending.current = null
    setBusy(false)
  }
  const send = async () => {
    const text = draft.trim()
    if (!text || busy) return
    const requestId = crypto.randomUUID()
    pending.current = requestId
    setBusy(true)
    setError('')
    try {
      const result = await api.dialogue(target.scope, target.petId, {
        method: 'POST',
        requestId,
        text,
        ...(attachment ? { attachment: { mediaType: attachment.mediaType, data: attachment.data } } : {})
      })
      if (!active.current || pending.current !== requestId) return
      if (!result.ok) throw Error(result.message || result.reason)
      setDraft(current => (current.trim() === text ? '' : current))
      setAttachment(current => (current === attachment ? null : current))
      await load()
    } catch (error) {
      if (active.current && pending.current === requestId) setError(String(error))
    } finally {
      if (active.current && pending.current === requestId) {
        pending.current = null
        setBusy(false)
      }
    }
  }
  const remove = async (times?: number[]) => {
    if (
      times === undefined &&
      !(await confirm({ title: zh ? '清空这只宠物的聊天历史？' : 'Clear this pet’s history?', destructive: true }))
    )
      return
    try {
      const result = await api.dialogue(target.scope, target.petId, {
        method: 'DELETE',
        ...(times === undefined ? {} : { ts: times })
      })
      if (!result.ok) throw Error(result.message || result.reason)
      await load()
    } catch (error) {
      if (active.current) setError(String(error))
    }
  }
  const chooseImage = async (file?: File) => {
    if (!file) return
    const request = ++imageRequest.current
    if (!['image/png', 'image/jpeg', 'image/webp', 'image/gif'].includes(file.type)) {
      setError(zh ? '请选择 PNG、JPEG、WebP 或 GIF 图片。' : 'Use a PNG, JPEG, WebP or GIF image.')
      return
    }
    try {
      const prepared = await prepareVideoPetChatImage(file)
      if (active.current && imageRequest.current === request) {
        setAttachment(prepared)
        setError('')
      }
    } catch (error) {
      if (active.current && request === imageRequest.current) setError(String(error))
    }
  }
  const capture = async () => {
    const request = ++imageRequest.current
    try {
      const result = await api.captureScreen(target.scope)
      if (!active.current || request !== imageRequest.current || result.cancelled) return
      if (!result.ok || !result.data || !result.mediaType) throw Error(result.error || 'Screenshot failed')
      setAttachment({ data: result.data, mediaType: result.mediaType, name: zh ? '屏幕截图.jpg' : 'Screenshot.jpg' })
      setError('')
    } catch (error) {
      if (active.current && request === imageRequest.current) setError(String(error))
    }
  }
  const capturedIntent = useRef<string | undefined>(undefined)
  const captureCurrent = useRef(capture)
  captureCurrent.current = capture
  useEffect(() => {
    if (target.intent?.action !== 'capture' || capturedIntent.current === target.intent.id) return
    capturedIntent.current = target.intent.id
    void captureCurrent.current()
  }, [target.intent])
  const read = async (message: PetChatMessage) => {
    try {
      const image = pet.images?.find(item => item.name === message.meme)
      const result = await api.say(target.scope, pet.id, {
        id: crypto.randomUUID(),
        text: message.content,
        imageUrl: image?.url,
        source: 'broadcast',
        expiresAt: Date.now() + 30000
      })
      if (!result.ok) throw Error(result.error)
      api.readAloud(target.scope, pet.id)
    } catch (error) {
      if (active.current) setError(String(error))
    }
  }
  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-3"
      data-video-pet-dialogue=""
      onDragOver={event => {
        if (Array.from(event.dataTransfer.types).includes('Files')) event.preventDefault()
      }}
      onDrop={event => {
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        void chooseImage(
          Array.from(event.dataTransfer.files).find(file => file.type.startsWith('image/')) ??
            event.dataTransfer.files[0]
        )
      }}
      onPaste={event => {
        const file =
          Array.from(event.clipboardData.files).find(file => file.type.startsWith('image/')) ??
          Array.from(event.clipboardData.items ?? [])
            .find(item => item.kind === 'file' && item.type.startsWith('image/'))
            ?.getAsFile()
        if (file) {
          event.preventDefault()
          void chooseImage(file)
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-sm">
          {zh ? '显示轮数 ' : 'History rounds '}
          <select
            aria-label={zh ? '显示轮数' : 'History rounds'}
            value={rounds}
            disabled={busy}
            onChange={event => setRounds(Number(event.target.value))}
            className="rounded border border-border bg-background p-1"
          >
            {[5, 20, 50, 200].map(value => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <Button size="sm" variant="ghost" onClick={() => void load()}>
          {zh ? '刷新' : 'Refresh'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => void remove()}>
          {zh ? '清空历史' : 'Clear history'}
        </Button>
        <Button size="sm" variant="ghost" disabled={!selected.length} onClick={() => void remove(selected)}>
          {zh ? '删除所选轮次' : 'Delete selected rounds'} ({selected.length})
        </Button>
        {(pet.settings.placement === 'desktop' || pet.settings.placement === 'both') && typeof api.trigger === 'function' && (
          <Button size="sm" variant="ghost" data-video-pet-follow-chat="" disabled={busy || !!draft || !!attachment} onClick={async()=>{
            const result=await api.trigger(target.scope,pet.id,'follow')
            if(!active.current)return
            if(result.ok)$videoPetDialogue.set(null)
            else setError(result.error)
          }}>{zh?'跟随桌宠':'Follow pet'}</Button>
        )}
        <Button size="sm" variant="ghost" data-video-pet-agent-chat="" onClick={target.openAgent}>
          {zh ? '打开 Hermes 会话' : 'Open Hermes session'}
        </Button>
      </div>
      <VideoPetHistory
        api={api}
        scope={target.scope}
        pet={pet}
        messages={messages}
        selected={selected}
        onSelect={ts =>
          setSelected(current => (current.includes(ts) ? current.filter(value => value !== ts) : [...current, ts]))
        }
        onRemove={times => void remove(times)}
        onRead={message => void read(message)}
        list={list}
        zh={zh}
      />
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {attachment && (
        <div className="flex items-center gap-2 text-sm">
          <img
            alt=""
            className="size-12 object-contain"
            src={attachment.previewUrl ?? 'data:' + attachment.mediaType + ';base64,' + attachment.data}
          />
          <span className="truncate">{attachment.name}</span>
          {attachment.resized && <span>{zh ? '已压缩' : 'Compressed'}</span>}
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              imageRequest.current += 1
              setAttachment(null)
            }}
          >
            {zh ? '移除' : 'Remove'}
          </Button>
        </div>
      )}
      <textarea
        aria-label={zh ? '和宠物聊天' : 'Message your pet'}
        value={draft}
        maxLength={2000}
        rows={3}
        className="w-full resize-none rounded-md border border-border bg-background p-2 text-sm"
        onChange={event => setDraft(event.target.value)}
        onKeyDown={event => {
          if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault()
            void send()
          }
        }}
      />
      <div className="flex items-center justify-between gap-2">
        <input
          ref={fileInput}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={event => {
            void chooseImage(event.target.files?.[0])
            event.target.value = ''
          }}
        />
        <Button size="sm" variant="ghost" onClick={() => fileInput.current?.click()}>
          {zh ? '添加图片' : 'Add image'}
        </Button>
        {typeof api.captureScreen === 'function' && (
          <Button size="sm" variant="ghost" onClick={() => void capture()}>
            {zh ? '截图' : 'Screenshot'}
          </Button>
        )}
        <VideoPetMicrophone
          intent={target.intent}
          api={api}
          scope={target.scope}
          petId={target.petId}
          disabled={busy}
          zh={zh}
          onError={setError}
          onText={text => setDraft(current => (current ? current + ' ' + text : text))}
        />
        {busy ? (
          <Button size="sm" onClick={stop}>
            {zh ? '停止' : 'Stop'}
          </Button>
        ) : (
          <Button size="sm" disabled={!draft.trim()} onClick={() => void send()}>
            {zh ? '发送' : 'Send'}
          </Button>
        )}
      </div>
    </div>
  )
}
export function VideoPetDialogueHost() {
  const target = useStore($videoPetDialogue),
    snapshot = useStore($videoPets)
  const connection = useStore($connection),
    profile = useStore($activeGatewayProfile)
  const { locale } = useI18n(),
    zh = locale.startsWith('zh')
  const pet =
    target && snapshot?.scope === target.scope ? snapshot.pets.find(item => item.id === target.petId) : undefined
  const current = !!target && !!pet && videoPetScope(connection, profile) === target.scope
  useEffect(() => {
    if (target && !current) $videoPetDialogue.set(null)
  }, [target, current])
  const api = window.hermesDesktop?.videoPets
  if (!current || !target || !pet || !api?.available) return null
  return (
    <Dialog
      open
      onOpenChange={open => {
        if (!open) $videoPetDialogue.set(null)
      }}
    >
      <DialogContent className="h-[min(680px,85vh)]" bodyClassName="flex min-h-0 flex-1 flex-col gap-3 p-4">
        <DialogHeader>
          <DialogTitle>{pet.settings.name}</DialogTitle>
          <DialogDescription className="sr-only">
            {zh ? '与这只宠物独立聊天，管理它的历史与图片。' : 'Chat with this pet and manage its history and images.'}
          </DialogDescription>
        </DialogHeader>
        <Dialogue api={api} key={target.scope + ':' + target.petId} target={target} pet={pet} zh={zh} />
      </DialogContent>
    </Dialog>
  )
}
