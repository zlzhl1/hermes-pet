import type { PortablePet } from './video-pet-browser-html'
import { showVideoPetCatch } from './video-pet-catch'
import { stepVideoPetDrag } from './video-pet-motion'
import {
  requestMotionPermission,
  shakeImpulse,
  subscribeShake,
  subscribeTilt,
  tiltGravity,
  type TiltSample
} from './video-pet-physics/device-tilt'
import { createHaptics } from './video-pet-physics/haptics'
import { SQ_DURATION_MS } from './video-pet-physics/physics/constants'
import { landingSquash, squashScale } from './video-pet-physics/physics/squash'
import { type GravityVector, throwBounds, throwFrame } from './video-pet-physics/physics/throw'
import { easeTiltDeg, flightTiltDeg, petTransform } from './video-pet-physics/physics/tilt'
import { type VideoPetDragSample, videoPetThrowVelocity } from './video-pet-release'
import { webFeeding } from './video-pet-web-feeding'

const pet: PortablePet = JSON.parse(document.getElementById('pack')!.textContent!)
const video = document.querySelector('video')!
const stage = document.querySelector('main')!
const actions = document.querySelector('select')!
const menu = document.querySelector('details')!
const sensors = document.querySelector<HTMLButtonElement>('#motion')!
const status = document.querySelector('output')!
const physics = pet.physics
const haptics = createHaptics({ enabled: () => physics.hapticEnabled !== false })
const pick = (items?: string[]) => items?.[Math.floor(Math.random() * items.length)]
const clip = (name?: string) => (name && pet.clips.includes(name) ? name : pet.clips[0])
document.title = pet.name

for (const name of pet.clips) {
  actions.add(new Option(name, name))
}

function play(name?: string) {
  const current = clip(name)
  const source = 'webm/' + encodeURIComponent(current) + '.webm'

  if (video.getAttribute('src') !== source) {
    video.src = source
  } else {
    video.currentTime = 0
  }

  actions.value = current
  void video.play().catch(err => {
    if (err.name !== 'AbortError') {
      status.textContent = '无法播放所选视频，请检查 WebM 文件或换用支持 VP9 的浏览器。'
    }
  })
}

function idle() {
  play(pick(pet.cues.idle))
}

video.onended = idle
actions.onchange = () => play(actions.value)
document.querySelector<HTMLButtonElement>('#play')!.onclick = () => play(actions.value)

video.oncontextmenu = event => {
  event.preventDefault()
  menu.open = true
}

idle()

let width = 0
let state = { x: 0, y: 0, vx: 0, vy: 0 }
let gravity: GravityVector | undefined
let flying = false
let tilt = 0
let impactTime = -Infinity
let squash = 0
let last = performance.now()
let frame = 0

let drag:
  | {
      id: number
      dx: number
      dy: number
      start: VideoPetDragSample
      trail: VideoPetDragSample[]
      moved: boolean
      held: boolean
      scored: boolean
      timer: number
    }
  | undefined

function draw() {
  stage.style.transform = 'translate3d(' + state.x + 'px,' + state.y + 'px,0)'
}

function center() {
  width = Math.min(pet.width, innerWidth, (innerHeight * 16) / 9)
  stage.style.width = width + 'px'
  state = { x: (innerWidth - width) / 2, y: (innerHeight - (width * 9) / 16) / 2, vx: 0, vy: 0 }
  flying = false
  tilt = 0
  impactTime = -Infinity
  video.style.transform = ''
  draw()
}

center()
const live = document.querySelector('#live')

if (live) {
  const input = live.querySelector('input')!,
    send = live.querySelector('button')!,
    reply = live.querySelector('p')!

  const timer = window.setInterval(async () => {
    try {
      const r = await fetch('status')

      if (!r.ok) {
        throw Error()
      }

      const current = await r.json()
      document.title = current.name

      if (pet.width !== current.width) {
        pet.width = current.width
        center()
      }
    } catch {
      clearInterval(timer)
      reply.textContent = '连接已结束，请从 Hermes 重新打开。'
      send.disabled = true
    }
  }, 2000)

  send.onclick = async () => {
    const text = input.value.trim()

    if (!text) {
      return
    }

    send.disabled = true
    reply.textContent = '正在回复…'

    try {
      const result = await fetch('chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Pet-Viewer': '1' },
        body: JSON.stringify({ text })
      })

      const data = await result.json()

      if (!data.ok || !data.text) {
        throw Error()
      }

      reply.textContent = data.text
      input.value = ''
    } catch {
      reply.textContent = '发送失败，请检查 Hermes 连接和模型。'
    } finally {
      send.disabled = false
    }
  }

  input.onkeydown = event => {
    if (event.key === 'Enter' && !event.isComposing) {
      send.click()
    }
  }
}

window.addEventListener('resize', center)
document.querySelector<HTMLButtonElement>('#recall')!.onclick = center

function animate() {
  if (!frame) {
    last = performance.now()
    frame = requestAnimationFrame(tick)
  }
}

function tick(now: number) {
  frame = 0
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
  last = now

  if (drag?.moved) {
    const point = drag.trail.at(-1)!
    state = stepVideoPetDrag(state, { x: point.x - drag.dx, y: point.y - drag.dy }, dt, physics)
  } else if (flying && !drag) {
    const bounds = throwBounds({ W: innerWidth, H: innerHeight, size: width, sideAllow: (width * (1 - pet.ratio)) / 2 })
    const next = throwFrame(state, dt, bounds, physics, gravity)
    state = next

    if (next.hit) {
      haptics.hit(next.hit.edge, next.hit.speed)

      if (next.hit.speed >= 150 && now - impactTime > 120) {
        impactTime = now
        squash = landingSquash(next.hit.speed)

        if (physics.impactAnimEnabled && pet.cues.impact?.length) {
          play(pick(pet.cues.impact))
        }
      }
    }

    flying = !next.atRest
  }

  tilt = flying && physics.flightTilt ? flightTiltDeg(state.vx, state.vy) : easeTiltDeg(tilt, 0, dt)
  const progress = (now - impactTime) / SQ_DURATION_MS
  video.style.transform = petTransform({
    facing: 'left',
    tiltDeg: tilt,
    scaleY: progress < 1 ? squashScale(progress, squash) : undefined
  })
  draw()

  if (flying || drag?.moved || tilt !== 0 || progress < 1) {
    frame = requestAnimationFrame(tick)
  }
}

function sample(e: PointerEvent) {
  return { x: e.clientX, y: e.clientY, time: performance.now() }
}

video.onpointerdown = e => {
  if (drag || e.button !== 0) {
    return
  }

  video.setPointerCapture(e.pointerId)
  const start = sample(e)
  const scored = showVideoPetCatch(e, flying ? state : null, width)
  flying = false
  drag = {
    id: e.pointerId,
    scored,
    start,
    dx: start.x - state.x,
    dy: start.y - state.y,
    trail: [start],
    moved: false,
    held: false,
    timer: 0
  }

  if (e.pointerType === 'touch') {
    drag.timer = window.setTimeout(() => {
      if (drag) {
        drag.held = true
        menu.open = true
      }
    }, 500)
  }
}

video.onpointermove = e => {
  if (!drag || e.pointerId !== drag.id || drag.held) {
    return
  }

  const point = sample(e)

  if (!drag.moved) {
    if (Math.hypot(point.x - drag.start.x, point.y - drag.start.y) <= 8) {
      return
    }

    drag.moved = true
    clearTimeout(drag.timer)

    if (pet.cues.drag?.length) {
      play(pick(pet.cues.drag))
    }
  }

  drag.trail = drag.trail.filter(p => point.time - p.time <= 150)
  drag.trail.push(point)
  animate()
}

function release(e: PointerEvent) {
  if (!drag || e.pointerId !== drag.id) {
    return
  }

  const active = drag
  drag = undefined
  clearTimeout(active.timer)

  if (active.held) {
    return
  }

  if (!active.moved) {
    if (!active.scored && e.type === 'pointerup') {
      play(pick(pet.cues.click) ?? pick(pet.clips))
    }

    return
  }

  const v =
    e.type === 'pointerup' ? videoPetThrowVelocity(active.trail, physics.throwPower, performance.now()) : { x: 0, y: 0 }

  state = { x: e.clientX - active.dx, y: e.clientY - active.dy, vx: v.x, vy: v.y }
  flying = true
  animate()
}

video.onpointerup = release
video.onpointercancel = release
video.onlostpointercapture = release

let stopSensors: (() => void) | undefined
sensors.hidden = physics.tiltGravity === false && physics.shakeThrow === false

sensors.onclick = async () => {
  if (stopSensors) {
    stopSensors()

    return
  }

  const kinds = { tilt: physics.tiltGravity !== false, shake: physics.shakeThrow !== false }
  sensors.disabled = true
  const allowed = await requestMotionPermission(kinds)
  sensors.disabled = false

  if (!allowed) {
    status.textContent = '体感不可用，请检查传感器授权或使用 HTTPS。'

    return
  }

  let baseline: TiltSample | undefined
  const stops: (() => void)[] = []

  if (kinds.tilt) {
    stops.push(
      subscribeTilt(sample => {
        baseline ??= sample
        gravity = tiltGravity(sample, baseline, physics.gravity)

        if (!drag && (gravity.gx || gravity.gy)) {
          flying = true
          animate()
        }
      })
    )
  }

  if (kinds.shake) {
    stops.push(
      subscribeShake((x, y, z) => {
        const impulse = shakeImpulse(x, y, z, physics.throwPower)

        if (!drag && impulse) {
          Object.assign(state, impulse)
          flying = true
          animate()
        }
      })
    )
  }

  status.textContent = ''
  sensors.textContent = '关闭体感'

  stopSensors = () => {
    stops.forEach(stop => stop())
    gravity = undefined
    stopSensors = undefined
    sensors.textContent = '开启体感'
  }
}

webFeeding(pet, () => {
  stopSensors?.()
  center()
  video.pause()
  menu.open = false
})
video.addEventListener('resume-pet', idle)
window.addEventListener('pagehide', () => stopSensors?.())
