import { type PointerEvent, useEffect, useRef } from 'react'

interface TouchTarget {
  element: HTMLDivElement
  pointerId: number
  screenX: number
  screenY: number
}

/** dsh-pet v0.4.13 touch contract: 500 ms hold, cancel after 8 px of travel. */
export function useVideoPetTouchMenu(open: (target: TouchTarget) => void) {
  const pending = useRef<TouchTarget | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const current = useRef(open)
  current.current = open

  const cancel = () => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
    }
    timer.current = null
    pending.current = null
  }

  useEffect(() => cancel, [])

  return {
    arm(event: PointerEvent<HTMLDivElement>) {
      cancel()

      if (event.pointerType !== 'touch') {
        return
      }
      pending.current = {
        element: event.currentTarget,
        pointerId: event.pointerId,
        screenX: event.screenX,
        screenY: event.screenY
      }
      timer.current = setTimeout(() => {
        const target = pending.current
        cancel()

        if (target?.element.isConnected) {
          current.current(target)
        }
      }, 500)
    },
    move(event: PointerEvent<HTMLDivElement>) {
      const target = pending.current

      if (
        target &&
        target.pointerId === event.pointerId &&
        Math.hypot(event.screenX - target.screenX, event.screenY - target.screenY) > 8
      ) {
        cancel()
      }
    },
    cancel
  }
}
