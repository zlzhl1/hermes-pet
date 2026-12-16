import { type Ref, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react'

import type { VideoPetObservation } from '@/lib/video-pet-client'

import { videoPetHasIdleActions, videoPetIdleAction } from '../../../electron/video-pet-animation'
import { type PetPressPoint, showVideoPetCatch } from '../../../electron/video-pet-catch'
import type { VideoPetMotionFeedback } from '../../../electron/video-pet-motion'
import type {
  VideoPet,
  VideoPetAnimationCommand,
  VideoPetClip,
  VideoPetCue,
  VideoPetSleepPhase,
  VideoPetSleepProfile,
  VideoPetWorkState
} from '../../../electron/video-pet-types'
import type { VideoPetWalkRequest } from '../../../electron/video-pet-walk'

import { videoPetRole } from './video-pet-role'
import { videoPetLocalPoint, VideoPetVisualMotion } from './video-pet-visual-motion'

export interface VideoPetPlayback {
  menu: () => unknown
  grab: (event: PetPressPoint) => void
  releaseGrab: () => boolean
  motion: (frame: VideoPetMotionFeedback) => void
  inspect: () => VideoPetObservation
  cue: (cue: VideoPetCue, loop?: boolean) => boolean
  resume: () => void
  play: (clipId: string | string[]) => boolean
  hit: (clientX: number, clientY: number) => boolean
}

interface VideoPetPlayerProps {
  pet: VideoPet
  playbackRef: Ref<VideoPetPlayback>
  surface?: 'web' | 'desktop'
  onPlayback?: (id: string, status: 'playing' | 'ended' | 'failed' | 'cancelled', reason?: string) => void
  onWalk?: (request: VideoPetWalkRequest | null) => void
  onFacing?: (facing: 'left' | 'right') => void
}

function getCueClip(pet: VideoPet, cue: VideoPetCue, previous?: string, names = pet.cues[cue] ?? []): VideoPetClip | undefined {
  const matched = pet.clips.filter(clip => names.includes(clip.name))
  const next = matched.length > 1 ? matched.filter(clip => clip.id !== previous) : matched

  return next[Math.floor(Math.random() * next.length)] ?? (cue === 'idle' ? pet.clips[0] : undefined)
}

export function VideoPetPlayer({
  pet,
  playbackRef,
  onWalk,
  surface = 'web',
  onPlayback,
  onFacing
}: VideoPetPlayerProps) {
  const first = useRef<HTMLVideoElement>(null)
  const roleKey = pet.id + '/' + (pet.bundledRole?.version ?? '')
  const binding = useRef<{ key: string; role: ReturnType<typeof videoPetRole> } | null>(null)

  if (binding.current?.key !== roleKey) {
    binding.current = { key: roleKey, role: videoPetRole(pet) }
  }

  const role = binding.current.role
  useEffect(() => role?.mount(), [role])
  const second = useRef<HTMLVideoElement>(null)
  const videos = [first, second] as const
  const flight = useRef<VideoPetMotionFeedback | null>(null)
  const grab = useRef<{ scored: boolean } | null>(null)
  const visual = useRef<VideoPetVisualMotion | null>(null)
  visual.current ??= new VideoPetVisualMotion(() => [first.current, second.current])
  useEffect(() => () => visual.current?.dispose(), [])
  const [lockClock, setLockClock] = useState(Date.now())
  const locked = (pet.lockedUntil ?? 0) > Math.max(Date.now(), lockClock)
  const previouslyLocked = useRef(false)
  const active = useRef(0)
  const facing = useRef(1)
  const activeWork = useRef<VideoPetWorkState | null>(null)
  const sleepCycle = useRef<{ profile: VideoPetSleepProfile; phase: VideoPetSleepPhase } | null>(null)
  const revision = useRef(0)
  const last = useRef<string | undefined>(undefined)
  const animationName = useRef('')
  const pending = useRef(false)
  const sequence = useRef<VideoPetClip[]>([])
  const external = useRef<string | undefined>(undefined)
  const consumed = useRef<string | undefined>(undefined)
  const reporter = useRef(onPlayback)
  reporter.current = onPlayback

  const finishExternal = useCallback((status: 'ended' | 'failed' | 'cancelled', reason?: string) => {
    const id = external.current
    external.current = undefined

    if (id) {
      reporter.current?.(id, status, reason)
    }
  }, [])

  const canvas = useRef<HTMLCanvasElement | null>(null)
  const pixelFrame = useRef<{ element: HTMLVideoElement; time: number } | null>(null)

  const switchClip = useCallback(
    async (
      clip: VideoPetClip,
      loop: boolean,
      command?: VideoPetAnimationCommand,
      following: VideoPetClip[] = []
    ): Promise<void> => {
      sequence.current = following
      finishExternal('cancelled', 'superseded')
      external.current = command?.playbackId

      if (command?.facing) {
        facing.current = command.facing === 'left' ? 1 : -1
      }

      const ticket = ++revision.current
      const front = (active.current === 0 ? first : second).current
      const index = active.current === 0 ? 1 : 0
      const back = (index === 0 ? first : second).current

      if (!front || !back) {
        finishExternal('failed', 'player-unavailable')

        return
      }

      const noMirror = pet.actionGroups?.some(group => group.noMirror && group.clips.includes(clip.name))
      const mirror = facing.current < 0 && !noMirror

      const walk = (duration: number) =>
        onWalk?.(
          pet.cues.move?.includes(clip.name)
            ? {
                clipId: clip.id,
                duration,
                direction: facing.current < 0 ? 1 : -1
              }
            : null
        )

      if (last.current === clip.id && front.readyState >= 2) {
        pending.current = false
        back.pause()
        front.loop = loop
        visual.current?.face(front, mirror)
        onFacing?.(facing.current < 0 ? 'right' : 'left')
        front.currentTime = 0

        try {
          await front.play()

          if (ticket === revision.current) {
            if (command) {
              reporter.current?.(command.playbackId, 'playing')
            }

            role?.started(clip.name)
            walk(front.duration)
          }
        } catch {
          if (ticket === revision.current) {
            finishExternal('failed', 'media-play-failed')
          }

          onWalk?.(null)
        }

        return
      }

      pending.current = true
      back.loop = loop
      visual.current?.face(back, mirror)

      if (back.src !== clip.url) {
        back.src = clip.url
      } else if (back.readyState >= 2) {
        back.currentTime = 0
      }

      try {
        await back.play()
      } catch {
        if (ticket === revision.current) {
          pending.current = false
          finishExternal('failed', 'media-play-failed')
        }

        return
      }

      if (ticket !== revision.current) {
        return
      }

      front.style.opacity = '0'
      back.style.opacity = '1'
      front.pause()
      active.current = index
      onFacing?.(facing.current < 0 ? 'right' : 'left')
      last.current = clip.id
      animationName.current = clip.name
      pending.current = false

      if (command) {
        reporter.current?.(command.playbackId, 'playing')
      }

      role?.started(clip.name)
      walk(back.duration)
    },
    [finishExternal, onWalk, onFacing, pet.actionGroups, pet.cues.move, role]
  )

  const cue = useCallback(
    (name: VideoPetCue, loop = false): boolean => {
      if (locked || sleepCycle.current || external.current || (grab.current && name !== 'drag')) {
        return false
      }

      const current = pet.clips.find(clip => clip.id === last.current)
      const front = (active.current === 0 ? first : second).current

      if (
        name === 'impact' &&
        current &&
        pet.cues.impact?.includes(current.name) &&
        front &&
        !front.ended &&
        !front.paused
      ) {
        return true
      }

      const clip = getCueClip(pet, name, last.current, role?.select(pet.cues[name] ?? []))

      if (!clip) {
        return false
      }

      void switchClip(
        clip,
        loop || (name === 'idle' && !videoPetHasIdleActions(pet, Boolean(onWalk)) && (pet.cues.idle?.length ?? 0) < 2)
      )

      return true
    },
    [locked, onWalk, pet, role, switchClip]
  )

  const resume = useCallback(() => {
    if (flight.current && cue('drag', true)) {
      return
    }

    const state = activeWork.current

    if (!state || state === 'success' || state === 'error' || !cue(state, true)) {
      cue('idle')
    }
  }, [cue])

  const applyWorkState = useCallback(
    (state: VideoPetWorkState | null) => {
      const old = activeWork.current

      if (old === state) {
        return
      }

      activeWork.current = state

      if (state) {
        cue(state, state !== 'success' && state !== 'error')
      } else if (old !== 'success' && old !== 'error') {
        resume()
      }
    },
    [cue, resume]
  )

  const setSleepPhase = useCallback(
    (phase: VideoPetSleepPhase, profile: VideoPetSleepProfile) => {
      const names = role?.select(profile[phase]) ?? profile[phase]
      const clips = pet.clips.filter(clip => names.includes(clip.name))
      const clip = clips[Math.floor(Math.random() * clips.length)]

      if (!clip) {
        return
      }

      sleepCycle.current = { profile, phase }
      void switchClip(clip, phase === 'loop')
    },
    [pet.clips, role, switchClip]
  )

  const applySleep = useCallback(
    (sleeping: boolean) => {
      if (locked) {
        sleepCycle.current = null

        return
      }

      const current = sleepCycle.current

      if (sleeping && (!current || current.phase === 'end')) {
        const profiles = pet.sleepProfiles ?? []
        const starts = role?.select(profiles.flatMap(item => item.start))
        const choices = starts ? profiles.filter(item => item.start.some(name => starts.includes(name))) : profiles
        const profile = pet.sleepProfile ?? choices[Math.floor(Math.random() * choices.length)]

        if (profile) {
          setSleepPhase('start', profile)
        }
      } else if (!sleeping && current && current.phase !== 'end') {
        setSleepPhase('end', current.profile)
      }
    },
    [locked, pet.sleepProfile, pet.sleepProfiles, role, setSleepPhase]
  )

  const resumeAfterClip = useCallback(() => {
    if (flight.current) {
      resume()

      return
    }

    if (activeWork.current && !['success', 'error'].includes(activeWork.current)) {
      resume()

      return
    }

    if (grab.current) {return}
    const next = role?.next(animationName.current, facing.current < 0 ? 'right' : 'left', pet.settings.fixed || !onWalk)
    const clip = next ? pet.clips.find(item => item.name === next) : videoPetIdleAction(pet, last.current, Math.random, Boolean(onWalk))

    if (clip) {
      void switchClip(clip, false)
    } else {
      cue('idle')
    }
  }, [cue, onWalk, pet, resume, role, switchClip])

  const cancelPlayback = useCallback(() => {
    revision.current += 1
    finishExternal('cancelled', 'player-closed')
  }, [finishExternal])

  useImperativeHandle(playbackRef, () => ({
    menu: () => role?.menu?.(),
    grab: event => {
      const width = first.current?.parentElement?.clientWidth ?? pet.settings.width
      grab.current = { scored: showVideoPetCatch(event, flight.current, width) }
      flight.current = null
      visual.current?.update({ vx: 0, vy: 0, active: false }, false)
      cue('drag', true)
    },
    releaseGrab: () => {
      const scored = grab.current?.scored ?? false
      grab.current = null

      return scored
    },
    motion: frame => {
      if (grab.current) {return}
      const changed = Boolean(flight.current) !== frame.active
      flight.current = frame.active ? frame : null
      visual.current?.update(frame, pet.settings.physics.flightTilt !== false)

      if ((frame.impact ?? 0) >= 300 && pet.settings.physics.impactAnimEnabled) {
        cue('impact')
      } else if (changed) {
        resume()
      }
    },
    inspect: () => {
      const video = videos[active.current].current

      return {
        facing: facing.current < 0 ? 'right' : 'left',
        progress: {
          playbackId: pending.current ? null : (external.current ?? null),
          anim: animationName.current,
          currentTime: video?.currentTime ?? 0,
          duration: video && Number.isFinite(video.duration) ? video.duration : 0,
          paused: video?.paused ?? true,
          buffering: !video || video.readyState < 3 || video.seeking
        }
      }
    },
    cue,
    resume,
    play: id => {
      if (role && typeof id === 'string' && id.startsWith('@role/')) {
        role.command(id.slice(6))

        return true
      }

      if (sleepCycle.current) {
        return false
      }

      const ids = Array.isArray(id) ? id : [id]

      const clips = ids.map(key => {
        const original = pet.clips.find(item => item.id === key)
        const mapped = original && role?.map?.(original.name)

        return mapped ? pet.clips.find(item => item.name === mapped) ?? original : original
      })

      if (!clips.length || !clips.every((item): item is VideoPetClip => !!item)) {
        return false
      }

      void switchClip(clips[0], false, undefined, clips.slice(1))

      return true
    },
    hit: (clientX, clientY) => {
      const video = videos[active.current].current

      if (!video || video.readyState < 2 || !video.videoWidth) {
        return false
      }

      const local = videoPetLocalPoint(video, clientX, clientY)
      const scale = Math.min(local.width / video.videoWidth, local.height / video.videoHeight)

      const width = video.videoWidth * scale,
        height = video.videoHeight * scale

      const x = (local.x - (local.width - width) / 2) / width
      const y = (local.y - (local.height - height) / 2) / height

      if (!(x >= 0 && x < 1 && y >= 0 && y < 1)) {
        return false
      }

      if (!canvas.current) {
        canvas.current = document.createElement('canvas')
        canvas.current.width = 160
        canvas.current.height = 90
      }

      const context = canvas.current.getContext('2d', { willReadFrequently: true })

      if (!context) {
        return false
      }

      try {
        if (pixelFrame.current?.element !== video || pixelFrame.current.time !== video.currentTime) {
          context.clearRect(0, 0, canvas.current.width, canvas.current.height)
          context.drawImage(video, 0, 0, canvas.current.width, canvas.current.height)
          pixelFrame.current = { element: video, time: video.currentTime }
        }

        return (
          context.getImageData(Math.floor(x * canvas.current.width), Math.floor(y * canvas.current.height), 1, 1)
            .data[3] > 24
        )
      } catch {
        // Still expose the character if the GPU cannot read back a video frame.
        return Math.abs(x - 0.5) < pet.bodyWidthRatio / 2 && y > 0.08 && y < 0.93
      }
    }
  }))

  useEffect(() => {
    if (!last.current || (pet.bundledRole && !pet.clips.some(clip => clip.id === last.current))) {
      cue('idle')
    }
  }, [cue, pet.bundledRole, pet.clips])

  useEffect(() => cancelPlayback, [cancelPlayback])

  useEffect(() => {
    const deadline = pet.lockedUntil ?? 0

    if (!deadline) {
      return
    }

    const timer = setTimeout(() => setLockClock(Date.now()), Math.max(0, deadline - Date.now()) + 1)

    return () => clearTimeout(timer)
  }, [pet.lockedUntil])

  const applyLock = useCallback(
    (next: boolean) => {
      if (previouslyLocked.current === next) {
        return
      }

      previouslyLocked.current = next

      if (!next) {
        resume()

        return
      }

      revision.current += 1
      sequence.current = []
      finishExternal('cancelled', 'locked')
      pending.current = false
      first.current?.pause()
      second.current?.pause()
      onWalk?.(null)
    },
    [resume, onWalk, finishExternal]
  )

  useEffect(() => applyLock(locked), [applyLock, locked])
  const work = !locked && pet.settings.workStatusEnabled ? (pet.workState ?? null) : null
  useEffect(() => applyWorkState(work), [applyWorkState, work])
  useEffect(() => applySleep(pet.sleeping === true), [applySleep, pet.sleeping])

  const applyCommand = useCallback(
    (command?: VideoPetAnimationCommand) => {
      if (!command) {
        if (external.current) {
          cancelPlayback()
          resume()
        }

        return
      }

      if (command.playbackId === consumed.current || (command.surface !== 'both' && command.surface !== surface)) {
        return
      }

      consumed.current = command.playbackId
      sleepCycle.current = null
      void switchClip(command.clip, false, command)
    },
    [surface, switchClip, cancelPlayback, resume]
  )

  useEffect(() => applyCommand(pet.externalAnimation), [applyCommand, pet.externalAnimation])

  return (
    <>
      {videos.map((video, index) => (
        <video
          className="pointer-events-none absolute inset-0 size-full object-contain motion-safe:transition-opacity motion-safe:duration-[180ms] motion-safe:ease-[ease] motion-reduce:transition-none"
          crossOrigin="anonymous"
          key={index}
          muted
          onEnded={() => {
            if (pending.current || index !== active.current) {
              return
            }

            const [next, ...remaining] = sequence.current

            if (next && !locked) {
              void switchClip(next, false, undefined, remaining)

              return
            }

            finishExternal('ended')
            const sleep = sleepCycle.current

            if (sleep?.phase === 'start') {
              setSleepPhase('loop', sleep.profile)

              return
            }

            sleepCycle.current = null
            const ended = pet.clips.find(clip => clip.id === last.current)

            if (ended && pet.cues.turn?.includes(ended.name)) {
              facing.current *= -1
            }

            if (!locked) {
              resumeAfterClip()
            }
          }}
          onError={() => {
            if (index === active.current && !pending.current) {
              finishExternal('failed', 'media-decode-failed')
            }
          }}
          playsInline
          preload="auto"
          ref={video}
          style={{ opacity: 0 }}
        />
      ))}
    </>
  )
}
