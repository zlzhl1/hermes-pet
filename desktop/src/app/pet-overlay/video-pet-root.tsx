import { type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { playVideoPetClick } from '@/components/pet/video-pet-click-sound'
import { videoPetCursorStyle } from '@/components/pet/video-pet-cursor'
import { useVideoPetHoverKeys } from '@/components/pet/video-pet-hover-keys'
import { type VideoPetPlayback, VideoPetPlayer } from '@/components/pet/video-pet-player'
import { videoPetPress } from '@/components/pet/video-pet-press'
import { useVideoPetTouchMenu } from '@/components/pet/video-pet-touch-menu'

import { videoPetFrame } from '../../../electron/video-pet-geometry'
import type { VideoPet } from '../../../electron/video-pet-types'

function DesktopVideoPet() {
  const [dragging, setDragging] = useState(false)
  const [pet, setPet] = useState<VideoPet | null>(null)
  const lastPress = useRef<number | undefined>(undefined)
  const playback = useRef<VideoPetPlayback | null>(null)
  const pointer = useRef<{ id: number; x: number; y: number } | null>(null)
  const hover = useRef<{ x: number; y: number } | null>(null)
  const api = window.hermesDesktop?.videoPets

  const touchMenu = useVideoPetTouchMenu(target => {
    if (pointer.current?.id !== target.pointerId) {return}
    pointer.current = null
    setDragging(false)
    lastPress.current = undefined
    playback.current?.releaseGrab()
    api?.drag('cancel')
    playback.current?.resume()

    if (target.element.hasPointerCapture(target.pointerId)) {target.element.releasePointerCapture(target.pointerId)}
    api?.openMenu(undefined, undefined, playback.current?.menu())
  })

  useVideoPetHoverKeys(
    () => !!hover.current && !!playback.current?.hit(hover.current.x, hover.current.y),
    action => {
      void api?.shortcut(action)
    }
  )

  useEffect(() => {
    if (!api) {
      return
    }

    let mounted = true
    let receivedUpdate = false

    const stopPet = api.onWindowPet(value => {
      receivedUpdate = true
      setPet(value)
    })

    const stopPlay = api.onPlay(clipId => playback.current?.play(clipId))
    const stopPhysics = api.onPhysics(frame => playback.current?.motion(frame))
    void api.getWindowPet().then(value => {
      if (mounted && !receivedUpdate) {
        setPet(value)
      }
    })

    return () => {
      mounted = false
      stopPet()
      stopPlay()
      stopPhysics()
    }
  }, [api])

  const trackPanel = useCallback((event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest('.companion-panel')) {
      hover.current = { x: event.clientX, y: event.clientY }
      api?.setHit(true)
    }
  }, [api])

  useEffect(() => {
    if (!api || !pet) {
      return
    }

    window.addEventListener('mousemove', trackPanel, true)

    const timer = setInterval(() => {
      if (!pointer.current && hover.current) {
        api.setHit(
          !!document.elementFromPoint(hover.current.x, hover.current.y)?.closest('[data-video-pet-bubble], .companion-panel') ||
            (playback.current?.hit(hover.current.x, hover.current.y) ?? false)
        )
      }
    }, 80)

    return () => {
      window.removeEventListener('mousemove', trackPanel, true)
      clearInterval(timer)
    }
  }, [api, pet, trackPanel])

  function start(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || pointer.current || !playback.current?.hit(event.clientX, event.clientY)) {
      return
    }

    event.preventDefault()

    if (pet?.sleeping) {
      void playVideoPetClick()
      api?.wakeWindowPet()

      return
    }

    setDragging(true)
    pointer.current = { id: event.pointerId, x: event.screenX, y: event.screenY }
    event.currentTarget.setPointerCapture(event.pointerId)
    touchMenu.arm(event)
    const press = videoPetPress(lastPress.current, performance.now())
    lastPress.current = press.next
    playback.current.grab(event)
    api?.drag('start')

    if (press.sling) {api?.armSlingshot()}
  }

  function end(event: PointerEvent<HTMLDivElement>, cancelled = false): void {
    const press = pointer.current

    if (!press || press.id !== event.pointerId) {
      return
    }

    touchMenu.cancel()
    pointer.current = null
    setDragging(false)
    const scored = playback.current?.releaseGrab()
    const clicked = !scored && !cancelled && Math.hypot(event.screenX - press.x, event.screenY - press.y) <= 4

    if (clicked) {void playVideoPetClick()}
    api?.drag(cancelled ? 'cancel' : 'end')

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }

    if (!clicked || !playback.current?.cue('click')) {
      playback.current?.resume()
    }

    api?.setHit(playback.current?.hit(event.clientX, event.clientY) ?? false)
  }

  if (!pet) {
    return null
  }

  return (
    <div
      aria-label={pet.settings.name}
      className="fixed left-0 top-0 touch-none select-none overflow-hidden"
      data-video-pet-hit=""
      onContextMenu={event => {
        event.preventDefault()

        if (playback.current?.hit(event.clientX, event.clientY)) {
          api?.openMenu(undefined, undefined, playback.current?.menu())
        }
      }}
      onLostPointerCapture={event => end(event, true)}
      onMouseLeave={() => {
        hover.current = null

        if (!pointer.current) {
          api?.setHit(false)
        }
      }}
      onMouseMove={event => {
        hover.current = { x: event.clientX, y: event.clientY }

        if (!pointer.current) {
          api?.setHit(
            !!(event.target as Element).closest('[data-video-pet-bubble], .companion-panel') ||
              (playback.current?.hit(event.clientX, event.clientY) ?? false)
          )
        }
      }}
      onPointerCancel={event => end(event, true)}
      onPointerDown={start}
      onPointerMove={touchMenu.move}
      onPointerUp={end}
      style={{ ...videoPetCursorStyle(pet, dragging), ...videoPetFrame(pet.settings) }}
      title={pet.settings.nameTooltipEnabled === false ? undefined : pet.settings.name}
    >
      <VideoPetPlayer
        onFacing={api?.reportFacing}
        onPlayback={api?.reportPlayback}
        onWalk={api?.walk}
        pet={pet}
        playbackRef={playback}
        surface="desktop"
      />
    </div>
  )
}

export function mountDesktopVideoPet(): void {
  const element = document.getElementById('root')

  if (element) {
    createRoot(element).render(<DesktopVideoPet />)
  }
}
