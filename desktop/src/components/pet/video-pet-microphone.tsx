import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useMicRecorder } from '@/app/chat/composer/hooks/use-mic-recorder'
import { useI18n } from '@/i18n'
import type { VideoPetBridge } from '../../../electron/video-pet-types'

interface Props {
  intent?: import('../../../electron/video-pet-shortcut').VideoPetChatIntent
  api: VideoPetBridge
  scope: string
  petId: string
  disabled: boolean
  zh: boolean
  onText: (text: string) => void
  onError: (message: string) => void
}
interface Take {
  id: string
  held: boolean
  started: boolean
  stopping: boolean
}
function encodedRecording(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(Error('Cannot read recording.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '')
    reader.readAsDataURL(blob)
  })
}

export function VideoPetMicrophone({ intent, api, scope, petId, disabled, zh, onText, onError }: Props) {
  const { t } = useI18n()
  const recorder = useMicRecorder(t.notifications.voice)
  const handle = useRef(recorder.handle)
  handle.current = recorder.handle
  const take = useRef<Take | null>(null)
  const openingRef = useRef(false)
  const [opening, setOpening] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [phase, setPhase] = useState<'idle' | 'starting' | 'recording' | 'transcribing'>('idle')
  const cancel = () => {
    const current = take.current
    take.current = null
    clearTimeout(timer.current)
    handle.current.cancel()
    if (current) api.cancelDialogue(scope, current.id)
    setPhase('idle')
  }
  useEffect(
    () => () => {
      const current = take.current
      take.current = null
      clearTimeout(timer.current)
      handle.current.cancel()
      if (current) api.cancelDialogue(scope, current.id)
    },
    [api, scope]
  )
  const finish = async () => {
    const current = take.current
    if (!current) return
    current.held = false
    if (!current.started || current.stopping) return
    current.stopping = true
    clearTimeout(timer.current)
    try {
      const result = await handle.current.stop()
      if (take.current !== current) return
      if (!result || result.durationMs < 300)
        throw Error(zh ? '录音太短，请按住话筒说话。' : 'Recording too short. Hold the microphone while speaking.')
      if (!result.heardSpeech && !result.meterFailed)
        throw Error(zh ? '没有检测到声音，请检查麦克风。' : 'No speech detected. Check your microphone.')
      if (result.audio.size > 7 * 1024 * 1024)
        throw Error(zh ? '录音过大，请缩短后重试。' : 'Recording too large. Please try a shorter message.')
      setPhase('transcribing')
      const audio = await encodedRecording(result.audio)
      if (take.current !== current) return
      const response = await api.transcribe(scope, petId, current.id, audio)
      if (take.current !== current) return
      if (!response.ok) throw Error(response.message || response.reason || 'Transcription failed.')
      const text = response.text?.trim()
      if (!text) throw Error(zh ? '没有识别到文字，请重试。' : 'No text recognized. Please try again.')
      onText(text)
    } catch (error) {
      if (take.current === current) onError(error instanceof Error ? error.message : String(error))
    } finally {
      if (take.current === current) {
        take.current = null
        setPhase('idle')
      }
    }
  }
  const begin = async () => {
    if (disabled || take.current || openingRef.current) return
    openingRef.current = true
    setOpening(true)
    const current: Take = { id: crypto.randomUUID(), held: true, started: false, stopping: false }
    take.current = current
    onError('')
    setPhase('starting')
    try {
      await handle.current.start({
        silenceLevel: 0.025,
        onSilence: () => {},
        onError: error => {
          if (take.current === current) {
            onError(error.message)
            cancel()
          }
        }
      })
      if (take.current !== current || !current.held) {
        handle.current.cancel()
        if (take.current === current) {
          take.current = null
          setPhase('idle')
        }
        return
      }
      current.started = true
      setPhase('recording')
      timer.current = setTimeout(() => void finish(), 60000)
    } catch (error) {
      if (take.current === current) {
        take.current = null
        setPhase('idle')
        onError(error instanceof Error ? error.message : String(error))
      }
    } finally {
      openingRef.current = false
      setOpening(false)
    }
  }
  const controls = useRef({ begin, finish })
  controls.current = { begin, finish }
  const handled = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (
      !intent ||
      handled.current === intent.id ||
      !['hear-press', 'hear-toggle', 'hear-release'].includes(intent.action)
    )
      return
    handled.current = intent.id
    if (intent.action === 'hear-release') {
      void controls.current.finish()
      return
    }
    if (intent.action === 'hear-toggle' && take.current) void controls.current.finish()
    else void controls.current.begin()
  }, [intent])
  useEffect(() => {
    const up = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'm' && take.current?.held && intent?.action === 'hear-press') {
        event.preventDefault()
        void controls.current.finish()
      }
    }
    const down = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() === 'm' && take.current?.held && intent?.action === 'hear-press') {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
    const blur = () => {
      if (take.current?.held) void controls.current.finish()
    }
    window.addEventListener('keyup', up, true)
    window.addEventListener('keydown', down, true)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keyup', up, true)
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('blur', blur)
    }
  }, [intent?.action])
  return (
    <div className="flex items-center gap-1">
      <Button
        size="sm"
        variant="ghost"
        disabled={disabled || phase === 'transcribing' || (opening && phase === 'idle')}
        aria-label={zh ? '按住说话' : 'Hold to talk'}
        onPointerDown={event => {
          if (event.button !== 0) return
          event.preventDefault()
          event.currentTarget.focus()
          event.currentTarget.setPointerCapture(event.pointerId)
          void begin()
        }}
        onPointerUp={() => void finish()}
        onPointerCancel={cancel}
        onLostPointerCapture={() => void finish()}
        onBlur={() => {
          if (take.current?.held) cancel()
        }}
        onKeyDown={event => {
          if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault()
            if (!event.repeat) void begin()
          }
        }}
        onKeyUp={event => {
          if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault()
            void finish()
          }
        }}
      >
        {phase === 'starting'
          ? zh
            ? '打开麦克风…'
            : 'Opening mic…'
          : phase === 'recording'
            ? zh
              ? '松开识别'
              : 'Release to transcribe'
            : phase === 'transcribing'
              ? zh
                ? '识别中…'
                : 'Transcribing…'
              : zh
                ? '按住说话'
                : 'Hold to talk'}
      </Button>
      {phase === 'recording' && (
        <meter
          aria-label={zh ? '麦克风音量' : 'Microphone level'}
          min={0}
          max={1}
          value={recorder.level}
          className="w-12"
        />
      )}
      {phase !== 'idle' && (
        <Button size="sm" variant="ghost" onClick={cancel}>
          {zh ? '取消录音' : 'Cancel recording'}
        </Button>
      )}
    </div>
  )
}
