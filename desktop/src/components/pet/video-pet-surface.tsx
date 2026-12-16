import { useStore } from '@nanostores/react'
import { type MouseEvent, type PointerEvent, useCallback, useEffect, useRef, useState } from 'react'

import { registerVideoPetReader } from '@/lib/video-pet-client'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { $videoPetSessionWork, $videoPetWork, $videoPetWorkOwner } from '@/store/video-pet-work'
import { $videoPetWorkDetails } from '@/store/video-pet-work-scope'
import { $videoPets, videoPetScope } from '@/store/video-pets'

import { videoPetFrame, videoPetHome } from '../../../electron/video-pet-geometry'
import { videoPetPositionPath, videoPetScriptVelocity } from '../../../electron/video-pet-script-motion'
import { type VideoPet, videoPetInApp, type VideoPetPoint } from '../../../electron/video-pet-types'
import { planVideoPetWalk, type VideoPetWalkRequest } from '../../../electron/video-pet-walk'

import { VideoPetAppMotion } from './video-pet-app-motion'
import { playVideoPetClick } from './video-pet-click-sound'
import { videoPetCursorStyle } from './video-pet-cursor'
import { useVideoPetHoverKeys, VIDEO_PET_HOVER_KEYS } from './video-pet-hover-keys'
import { type VideoPetPlayback, VideoPetPlayer } from './video-pet-player'
import { useVideoPetShortcuts } from './video-pet-shortcuts'
import { VideoPetSpeechBubble } from './video-pet-speech-bubble'
import { useVideoPetTouchMenu } from './video-pet-touch-menu'

function placementKey(scope: string, id: string): string {
  return `hermes.desktop.video-pet-position.${scope}.${id}`
}

function loadPosition(scope: string, id: string): VideoPetPoint | null {
  try {
    const point = JSON.parse(window.localStorage.getItem(placementKey(scope, id)) ?? 'null')

    return Number.isFinite(point?.x) && Number.isFinite(point?.y) ? point : null
  } catch {
    return null
  }
}

function InAppVideoPet({ pet, scope, scene }: { pet: VideoPet; scope: string; scene: Set<VideoPetAppMotion> }) {
  const hovered = useRef(false)
  useVideoPetHoverKeys(
    () => hovered.current,
    action => {
      void window.hermesDesktop?.videoPets?.shortcut(action, scope, pet.id)
    }
  )
  const [dragging, setDragging] = useState(false)
  const [position, setPosition] = useState(() => loadPosition(scope, pet.id))
  const [viewport, setViewport] = useState(() => ({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight }))
  // dsh-pet sizes the web stage once at mount. A window resize should only move the stage back into view.
  const [mountWidth] = useState(() => window.innerWidth)
  const playback = useRef<VideoPetPlayback | null>(null)
  const walkFrame = useRef<number>(0)
  const scriptMoving = useRef(false)
  const motion = useRef<VideoPetAppMotion | null>(null)
  const walkPosition = useRef<VideoPetPoint | null>(null)
  const origin = useRef<{ pointer: number; x: number; y: number; screenX: number; screenY: number } | null>(null)
  const frame = videoPetFrame(pet.settings, { width: mountWidth, bodyWidthRatio: pet.bodyWidthRatio })
  const home = videoPetHome(pet.settings, viewport, frame)
  const bodyLeft = (1 - pet.bodyWidthRatio) / 2
  const api = window.hermesDesktop?.videoPets

  const touchMenu = useVideoPetTouchMenu(target => {
    if (origin.current?.pointer !== target.pointerId) {return}
    origin.current = null
    setDragging(false)
    playback.current?.releaseGrab()
    api?.drag('cancel', scope, pet.id)
    motion.current?.release(true)
    scriptMoving.current = false
    playback.current?.resume()

    if (target.element.hasPointerCapture(target.pointerId)) {target.element.releasePointerCapture(target.pointerId)}
    api?.openMenu(scope, pet.id, playback.current?.menu())
  })

  function openMenu(event: MouseEvent<HTMLDivElement>) {
    if (!api?.available) {
      return
    }

    event.preventDefault()
    event.stopPropagation()
    api.openMenu(scope, pet.id, playback.current?.menu())
  }

  useEffect(() => {
    const resize = () => setViewport({ x: 0, y: 0, width: window.innerWidth, height: window.innerHeight })
    window.addEventListener('resize', resize)

    return () => window.removeEventListener('resize', resize)
  }, [])

  const x = Math.max(
    -home.width * bodyLeft,
    Math.min(viewport.width - home.width * (1 - bodyLeft), position?.x ?? home.x)
  )

  const y =
    motion.current?.active && !pet.settings.physics.ceilingBounce
      ? (position?.y ?? home.y)
      : Math.max(0, Math.min(viewport.height - (home.height * 330) / 360, position?.y ?? home.y))

  const rememberPosition = useCallback(
    (point: VideoPetPoint | null) => {
      try {
        if (point) {
          window.localStorage.setItem(placementKey(scope, pet.id), JSON.stringify(point))
        } else {
          window.localStorage.removeItem(placementKey(scope, pet.id))
        }
      } catch {
        // The window retains the position if browser storage is unavailable.
      }
    },
    [pet.id, scope]
  )

  const stopWalk = useCallback(() => {
    const moved = motion.current?.stop()
    scriptMoving.current = false
    cancelAnimationFrame(walkFrame.current)
    const last = walkPosition.current
    walkPosition.current = null

    if (last) {
      rememberPosition(last)
    }

    return moved ?? last
  }, [rememberPosition])

  useEffect(
    () => () => {
      stopWalk()
    },
    [stopWalk]
  )

  useEffect(
    () =>
      api?.onAppMenuAction((activeScope, petId, clipId) => {
        if (activeScope !== scope || petId !== pet.id) {
          return
        }

        if (clipId !== null) {
          playback.current?.play(clipId)

          return
        }

        stopWalk()
        setPosition(null)
        rememberPosition(null)
      }),
    [api, pet.id, rememberPosition, scope, stopWalk]
  )

  const motionView = useRef({ x, y, frame, viewport, pet })
  motionView.current = { x, y, frame, viewport, pet }
  motion.current ??= new VideoPetAppMotion(
    {
      beforeFlight: () => {
        cancelAnimationFrame(walkFrame.current)
        scriptMoving.current = true
      },
      view: () => {
        const view = motionView.current

        return {
          point: walkPosition.current ?? { x: view.x, y: view.y },
          sleeping: view.pet.sleeping,
          frame: view.frame,
          area: view.viewport,
          ratio: view.pet.bodyWidthRatio,
          physics: view.pet.settings.physics
        }
      },
      position: point => {
        walkPosition.current = point
        setPosition(point)
      },
      feedback: value => playback.current?.motion(value),
      settled: point => {
        scriptMoving.current = false
        rememberPosition(point)
      }
    },
    scene
  )
  useEffect(() => motion.current?.mount(), [])
  useEffect(
    () =>
      registerVideoPetReader(scope, pet.id, () => {
        const observation = playback.current?.inspect()

        if (!observation) {return null}
        const current = motionView.current

        return {
          progress: observation.progress,
          pose: {
            x: (current.x + current.frame.width / 2) / current.viewport.width,
            y: (current.y + current.frame.height / 2) / current.viewport.height,
            facing: observation.facing
          }
        }
      }),
    [scope, pet.id]
  )
  useEffect(
    () =>
      api?.onMotion((activeScope, id, command) => {
        if (activeScope !== scope || id !== pet.id) {return}
        const view = motionView.current
        const from = stopWalk() ?? { x: view.x, y: view.y }
        scriptMoving.current = true

        const target =
          command.kind === 'position'
            ? {
                x: command.x * view.viewport.width - view.frame.width / 2,
                y: command.y * view.viewport.height - view.frame.height / 2
              }
            : from

        const path =
          command.kind === 'position'
            ? videoPetPositionPath(from, target, command, view.pet.settings.physics.throwPower)
            : undefined

        if (command.kind === 'throw') {
          motion.current?.throw(
            from,
            videoPetScriptVelocity(command.angle, command.power, view.pet.settings.physics.throwPower)
          )

          return
        }

        const started = performance.now()

        const advance = (now: number) => {
          const point = path!(now - started)
          walkPosition.current = { x: point.x, y: point.y }
          setPosition(walkPosition.current)

          if (point.done) {stopWalk()}
          else {walkFrame.current = requestAnimationFrame(advance)}
        }

        walkFrame.current = requestAnimationFrame(advance)
      }),
    [api, scope, pet.id, stopWalk]
  )

  useEffect(() => {
    if ((pet.lockedUntil ?? 0) > Date.now()) {stopWalk()}
  }, [pet.lockedUntil, stopWalk])

  function walk(request: VideoPetWalkRequest | null) {
    if (scriptMoving.current || motion.current?.active) {return}
    const point = stopWalk() ?? { x, y }

    if (!request || origin.current || pet.sleeping) {
      return
    }

    const plan = planVideoPetWalk(pet, { ...point, ...frame }, viewport, request)

    if (!plan) {
      return
    }

    const start = performance.now()

    const advance = (now: number) => {
      const elapsed = now - start
      const next = { x: plan.xAt(elapsed), y: point.y }

      if (next.x !== (walkPosition.current?.x ?? point.x)) {
        walkPosition.current = next
        setPosition(next)
      }

      if (elapsed < plan.durationMs) {
        walkFrame.current = requestAnimationFrame(advance)
      } else {
        stopWalk()
      }
    }

    walkFrame.current = requestAnimationFrame(advance)
  }

  function start(event: PointerEvent<HTMLDivElement>): void {
    if (event.button !== 0 || origin.current) {
      return
    }

    event.preventDefault()

    if (pet.sleeping) {
      void window.hermesDesktop?.videoPets?.setSleeping(scope, pet.id, false)

      return
    }

    const point = stopWalk() ?? { x, y }
    playback.current?.grab(event)
    api?.drag('start', scope, pet.id)
    scriptMoving.current = true
    motion.current?.begin(point, { x: event.clientX, y: event.clientY })
    setDragging(true)
    origin.current = {
      pointer: event.pointerId,
      x: event.clientX - point.x,
      y: event.clientY - point.y,
      screenX: event.screenX,
      screenY: event.screenY
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    touchMenu.arm(event)
  }

  function move(event: PointerEvent<HTMLDivElement>): void {
    const drag = origin.current

    if (!drag || drag.pointer !== event.pointerId) {
      return
    }

    touchMenu.move(event)
    motion.current?.move({ x: event.clientX, y: event.clientY })
  }

  function end(event: PointerEvent<HTMLDivElement>, cancelled = false): void {
    if (origin.current?.pointer !== event.pointerId) {
      return
    }

    touchMenu.cancel()
    const moved = Math.hypot(event.screenX - origin.current.screenX, event.screenY - origin.current.screenY) > 4
    origin.current = null
    setDragging(false)
    const scored = playback.current?.releaseGrab()
    api?.drag(cancelled ? 'cancel' : 'end', scope, pet.id)
    const clicked = !scored && !cancelled && !moved

    if (clicked) {void playVideoPetClick(scope, pet.id)}

    const flying = motion.current?.release(cancelled) ?? false

    if (event.currentTarget.hasPointerCapture(event.pointerId))
      {event.currentTarget.releasePointerCapture(event.pointerId)}

    if (flying) {return}
    scriptMoving.current = false

    if (!clicked || !playback.current?.cue('click')) {
      playback.current?.resume()
    }
  }

  return (
    <div
      aria-label={pet.settings.name}
      className="pointer-events-none fixed z-30 select-none"
      style={{ left: x, top: y, width: home.width, height: home.height }}
    >
      <VideoPetPlayer
        onPlayback={(id, status, reason) =>
          window.hermesDesktop?.videoPets?.reportPlayback(id, status, reason, scope, pet.id)
        }
        onWalk={walk}
        pet={pet}
        playbackRef={playback}
      />
      <VideoPetSpeechBubble pet={pet} stageWidth={frame.width} />
      <div
        className="pointer-events-auto absolute inset-y-[8%] touch-none"
        data-context-menu-skip=""
        data-hover-keys={VIDEO_PET_HOVER_KEYS}
        data-video-pet-hit=""
        onContextMenu={openMenu}
        onLostPointerCapture={event => end(event, true)}
        onPointerCancel={event => end(event, true)}
        onPointerDown={start}
        onPointerEnter={event => {
          event.currentTarget.dataset.hoverKeyActive = 'true'
          hovered.current = true
        }}
        onPointerLeave={event => {
          delete event.currentTarget.dataset.hoverKeyActive
          hovered.current = false
        }}
        onPointerMove={move}
        onPointerUp={end}
        style={{
          ...videoPetCursorStyle(pet, dragging),
          left: bodyLeft * home.width,
          width: pet.bodyWidthRatio * home.width
        }}
        title={pet.settings.nameTooltipEnabled === false ? undefined : pet.settings.name}
      />
    </div>
  )
}

export function VideoPetSurface() {
  const scene = useRef(new Set<VideoPetAppMotion>())
  const profile = useStore($activeGatewayProfile)
  const connection = useStore($connection)
  const snapshot = useStore($videoPets)
  const workState = useStore($videoPetWork)
  const sessionWork = useStore($videoPetSessionWork)
  const workDetails = useStore($videoPetWorkDetails)
  const workOwner = useStore($videoPetWorkOwner)
  const scope = videoPetScope(connection, profile)
  const api = window.hermesDesktop?.videoPets
  const params = new URLSearchParams(window.location.search)
  const primary = !params.has('win') && params.get('peer') !== '1'
  useVideoPetShortcuts(primary && !!api?.available)

  useEffect(() => {
    if (!api?.available || !primary) {
      return
    }

    let current = true
    let updated = false

    const stop = api.onChanged(next => {
      if (next.scope !== scope) {
        return
      }

      updated = true
      $videoPets.set(next)
    })

    void api
      .activate(scope)
      .then(next => {
        if (current && !updated) {
          $videoPets.set(next)
        }
      })
      .catch(error => console.error('Video pets:', error))

    return () => {
      current = false
      stop()
    }
  }, [api, primary, scope])

  useEffect(() => {
    if (primary && api?.available && snapshot?.scope === scope) {
      api.setWorkState(scope, workState, sessionWork, workDetails, workOwner)
    }
  }, [api, primary, scope, sessionWork, snapshot?.scope, workState, workDetails, workOwner])

  if (!primary || snapshot?.scope !== scope) {
    return null
  }

  return snapshot.pets
    .filter(videoPetInApp)
    .map(pet => <InAppVideoPet key={scope + pet.id} pet={pet} scene={scene.current} scope={scope} />)
}
