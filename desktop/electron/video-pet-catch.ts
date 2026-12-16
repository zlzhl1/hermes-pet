import type { VideoPetFlight } from './video-pet-motion'

type Velocity = Pick<VideoPetFlight, 'vx' | 'vy'>
export type PetPressPoint = Pick<PointerEvent, 'clientX' | 'clientY' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>

export function videoPetCatch(flight: Velocity | null, width: number) {
  if (!flight || !Number.isFinite(width) || width <= 0) {return null}

  const speed = Math.hypot(flight.vx, flight.vy)

  if (!Number.isFinite(speed) || speed < 400) {return null}

  return { speed, width, points: Math.max(1, Math.round((speed / 100) * (462 / width))) }
}

function burst(layer: HTMLElement, x: number, y: number) {
  for (let index = 0; index < 14; index++) {
    const spark = document.createElement('span')
    const angle = (index * Math.PI) / 7
    const distance = index % 2 ? 34 : 52
    const color = ['#85f4ff', '#ffdf82', '#ff9dbb'][index % 3]
    Object.assign(spark.style, {
      position: 'absolute', left: x - 3 + 'px', top: y - 3 + 'px', width: '6px', height: '6px',
      borderRadius: '2px', background: color, boxShadow: '0 0 5px ' + color
    })
    layer.append(spark)
    spark.animate([
      { opacity: 1, transform: 'scale(1)' },
      { opacity: 0, transform: 'translate(' + Math.cos(angle) * distance + 'px,' + Math.sin(angle) * distance + 'px) rotate(135deg) scale(0.2)' }
    ], { duration: 470, easing: 'ease-out', fill: 'forwards' })
  }
}

export function showVideoPetCatch(event: PetPressPoint, flight: Velocity | null, width: number) {
  if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) {return false}
  const score = videoPetCatch(flight, width)

  if (!score) {return false}

  const layer = document.createElement('div')
  layer.dataset.videoPetCatch = String(score.points)
  Object.assign(layer.style, {
    position: 'fixed', inset: '0', overflow: 'hidden', pointerEvents: 'none', zIndex: '2147483647'
  })
  const badge = document.createElement('div')
  badge.setAttribute('role', 'status')
  badge.textContent = '+' + score.points
  Object.assign(badge.style, {
    position: 'absolute', padding: '5px 12px', borderRadius: '14px', background: '#15253cf2',
    color: '#ffdf82', font: 'bold 22px/1.1 system-ui', textAlign: 'center', boxShadow: '0 2px 8px #0003'
  })
  const details = document.createElement('div')
  details.textContent = Math.round(score.speed) + ' px/s · ' + Math.round(width) + ' px'
  Object.assign(details.style, { color: '#ecf7ff', font: '11px/1.6 system-ui', whiteSpace: 'nowrap' })
  badge.append(details)
  layer.append(badge)
  document.body.append(layer)
  const { clientX, clientY } = event
  const top = clientY - badge.offsetHeight - 16
  badge.style.left = Math.max(0, Math.min(innerWidth - badge.offsetWidth, clientX - badge.offsetWidth / 2)) + 'px'
  badge.style.top = Math.max(0, Math.min(innerHeight - badge.offsetHeight, top < 0 ? clientY + 12 : top)) + 'px'

  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    burst(layer, clientX, clientY)
    badge.animate([{ transform: 'translateY(8px) scale(.85)' }, { transform: 'none' }], { duration: 180 })
  }

  const controller = new AbortController()

  const close = () => {
    clearTimeout(timer)
    controller.abort()
    layer.remove()
  }

  const timer = window.setTimeout(close, 2200)
  const options = { capture: true, signal: controller.signal }
  window.addEventListener('pointerdown', close, options)
  window.addEventListener('keydown', key => {
    if (key.key === 'Escape') {close()}
  }, options)

  return true
}
