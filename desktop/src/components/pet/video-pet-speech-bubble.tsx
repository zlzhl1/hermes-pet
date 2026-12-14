import { useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { claimVideoPetAudio } from '@/lib/video-pet-audio-slot'
import { $videoPets } from '@/store/video-pets'

import { normalizeVideoPetSpeech } from '../../../electron/video-pet-speech'
import { type VideoPet, videoPetOnDesktop } from '../../../electron/video-pet-types'

import { useVideoPetFont } from './use-video-pet-font'
import { useVideoPetWorkBubble } from './use-video-pet-work-bubble'
import { VideoPetBalanceView } from './video-pet-balance-view'
import { selectVideoPetBubble } from './video-pet-bubble-selection'

interface Props {
  pet: VideoPet
  desktop?: boolean
  detached?: boolean
  stageWidth?: number
}

export function VideoPetSpeechBubble({ pet, desktop = false, detached = false, stageWidth }: Props) {
  const font = useVideoPetFont(pet, stageWidth ?? pet.settings.width)
  const speech = pet.utterance
  const audio = useRef<HTMLAudioElement | null>(null)
  const [now, setNow] = useState(Date.now())
  const [playing, setPlaying] = useState(false)
  const [hovered, setHovered] = useState<string>()
  const [error, setError] = useState(false)
  const settings = normalizeVideoPetSpeech(pet.settings.speech)
  const visibleHere = !speech?.surface || speech.surface === (desktop ? 'desktop' : 'web')
  const ownsAudio = visibleHere && (speech?.surface ? true : desktop || !videoPetOnDesktop(pet))
  const options = useRef(settings)
  options.current = settings
  useEffect(() => {
    if (audio.current) {
      audio.current.volume = settings.voiceVolume
    }
  }, [settings.voiceVolume])
  useEffect(() => {
    if (!settings.voiceEnabled) {
      audio.current?.pause()
      setPlaying(false)
    }
  }, [settings.voiceEnabled])
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 500)

    return () => clearInterval(timer)
  }, [])
  // This effect owns an imperative Audio instance; it does not mirror a store into a ref.
  // eslint-disable-next-line no-restricted-syntax
  useEffect(() => {
    setError(false)

    if (!speech?.audioUrl || !ownsAudio) {
      return
    }

    const player = new Audio(speech.audioUrl)
    audio.current = player
    player.volume = options.current.voiceVolume
    let releaseSlot: (() => void) | undefined

    const release = () => {
      releaseSlot?.()
      setPlaying(false)

      if (speech.audioRequestId) {
        void window.hermesDesktop?.videoPets?.voiceEvent(
          desktop ? undefined : $videoPets.get()?.scope,
          desktop ? undefined : pet.id,
          { utteranceId: speech.id, requestId: speech.audioRequestId, phase: 'release' }
        )
      }
    }

    player.onplay = () => setPlaying(true)
    player.onended = release
    player.onpause = release

    player.onerror = () => {
      release()
      setError(true)
    }

    const stopHidden = () => {
      if (!desktop && document.hidden && speech.source !== 'notify') {
        player.pause()
        release()
      }
    }

    document.addEventListener('visibilitychange', stopHidden)

    const deadline = setTimeout(() => {
      player.pause()
      release()
    }, 60000)

    if (!desktop && document.hidden && speech.source !== 'notify') {
      release()
    } else if ((options.current.voiceEnabled || speech.manual) && speech.expiresAt > Date.now()) {
      releaseSlot = claimVideoPetAudio(player)
      void player.play().catch(() => {
        release()
        setError(true)
      })
    }

    return () => {
      clearTimeout(deadline)
      document.removeEventListener('visibilitychange', stopHidden)
      releaseSlot?.()
      player.onplay = player.onended = player.onpause = player.onerror = null
      player.pause()
      player.src = ''
      audio.current = null
      setPlaying(false)
    }
    // Updating the expiry after playback starts must not restart this same audio request.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speech?.id, speech?.audioUrl, speech?.audioRequestId, speech?.manual, speech?.source, ownsAudio, desktop, pet.id])
  const shown = selectVideoPetBubble(pet, now, desktop, hovered)
  const work = useVideoPetWorkBubble(pet, now, hovered === 'work')
  const speechVisible = !!shown
  const showWork = !!work && (work.terminal || !speechVisible)

  if (!speechVisible && !showWork) {
    return null
  }

  const baseFont = font.fontSize
  const speaking = !showWork && !shown?.balance
  const inset = Math.max(12, Math.ceil(baseFont * 0.3736 + 2))
  const availableWidth = detached ? window.screen.availWidth : window.innerWidth
  const availableHeight = detached ? window.screen.availHeight : window.innerHeight
  const contentWidth = Math.max(1, availableWidth - inset * 2 - baseFont * 1.3186)
  const contentHeight = Math.max(24, Math.min(availableHeight * 0.65, availableHeight - inset * 2 - baseFont * 0.967))

  const bubbleStyle = {
    ...font,
    position: detached ? ('relative' as const) : ('absolute' as const),
    left: detached ? undefined : '50%',
    bottom: detached ? undefined : 'calc(100% - ' + (stageWidth ?? pet.settings.width) * 0.108 + 'px)',
    transform: detached ? undefined : 'translateX(-50%)',
    width: 'max-content',
    minWidth: Math.min(baseFont * (speaking ? 2.1978 : 5.7143), contentWidth),
    maxWidth: Math.min(baseFont * (speaking ? 10.989 : 16), contentWidth),
    boxSizing: 'content-box' as const,
    padding: baseFont * 0.4835 + 'px ' + baseFont * 0.6593 + 'px',
    borderRadius: baseFont * 0.7692,
    fontSize: speaking ? baseFont * 0.7473 : baseFont
  }

  return (
    <div
      className="pointer-events-auto cursor-default z-50 bg-popover text-popover-foreground shadow-nous"
      data-context-menu-skip=""
      data-video-pet-bubble=""
      data-video-pet-work-bubble={showWork ? '' : undefined}
      onContextMenu={event => {
        event.preventDefault()
        event.stopPropagation()
      }}
      onMouseEnter={() => {
        setHovered(showWork ? 'work' : shown?.id)

        if (desktop && !detached) {
          window.hermesDesktop?.videoPets?.setHit(true)
        }
      }}
      onMouseLeave={() => {
        setHovered(undefined)

        if (desktop && !detached) {
          window.hermesDesktop?.videoPets?.setHit(false)
        }
      }}
      onPointerDown={event => event.stopPropagation()}
      role="status"
      style={bubbleStyle}
    >
      <div className="overflow-auto" style={{ maxHeight: contentHeight }}>
        {!showWork && shown?.imageUrl && (
          <img alt="" className="float-left mr-2 max-h-24 max-w-[35%] object-contain" src={shown.imageUrl} />
        )}
        {showWork ? (
          <span className="whitespace-pre-wrap break-words">{work!.text}</span>
        ) : shown?.balance ? (
          <VideoPetBalanceView key={shown.id} result={shown.balance} />
        ) : (
          <span className="whitespace-pre-wrap break-words">{shown?.text}</span>
        )}
        {!showWork && (shown?.error || (shown?.id === speech?.id && error)) && (
          <p className="text-xs opacity-70">{shown?.error || '音频播放失败 / Audio playback failed'}</p>
        )}
        {!showWork && shown?.id === speech?.id && ownsAudio && (
          <Button
            onClick={() => {
              if (playing) {
                audio.current?.pause()
                setPlaying(false)
              } else {
                window.hermesDesktop?.videoPets?.readAloud(
                  desktop ? undefined : $videoPets.get()?.scope,
                  desktop ? undefined : pet.id
                )
              }
            }}
            size="sm"
            variant="ghost"
          >
            {playing ? '停止 / Stop' : shown?.audioUrl ? '重播 / Replay' : '朗读 / Read aloud'}
          </Button>
        )}
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-1/2"
        style={{
          bottom: -baseFont * 0.3736,
          transform: 'translateX(-50%)',
          borderLeft: baseFont * 0.3736 + 'px solid transparent',
          borderRight: baseFont * 0.3736 + 'px solid transparent',
          borderTop: baseFont * 0.3736 + 'px solid var(--color-popover)'
        }}
      />
    </div>
  )
}
