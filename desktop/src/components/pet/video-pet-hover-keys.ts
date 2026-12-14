import { useEffect, useRef } from 'react'
import type { VideoPetShortcut } from '../../../electron/video-pet-shortcut'
const keys: Record<string, VideoPetShortcut> = {
  l: 'chat',
  s: 'capture',
  z: 'sleep',
  d: 'todos',
  n: 'notes',
  m: 'hear-press',
  '1': 'app',
  '2': 'desktop',
  '3': 'both',
  '4': 'hidden'
}
export const VIDEO_PET_HOVER_KEYS = Object.keys(keys).join(' ')
export function videoPetHoverAction(
  event: Pick<
    KeyboardEvent,
    'key' | 'ctrlKey' | 'metaKey' | 'altKey' | 'shiftKey' | 'repeat' | 'isComposing' | 'target'
  >
): VideoPetShortcut | undefined {
  if (event.ctrlKey || event.metaKey || event.altKey || event.repeat || event.isComposing) return
  if (
    event.target instanceof Element &&
    event.target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
  )
    return
  return keys[event.key.toLowerCase()]
}
export function useVideoPetHoverKeys(armed: () => boolean, run: (action: VideoPetShortcut) => void) {
  const current = useRef({ armed, run })
  current.current = { armed, run }
  useEffect(() => {
    let holding = false
    const up = (event: KeyboardEvent) => {
      if (holding && event.key.toLowerCase() === 'm') {
        holding = false
        current.current.run('hear-release')
      }
    }
    const down = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !current.current.armed()) return
      const action = videoPetHoverAction(event)
      if (!action) return
      event.preventDefault()
      event.stopImmediatePropagation()
      if (action === 'hear-press') holding = true
      current.current.run(action)
    }
    window.addEventListener('keydown', down, true)
    window.addEventListener('keyup', up, true)
    return () => {
      window.removeEventListener('keydown', down, true)
      window.removeEventListener('keyup', up, true)
      if (holding) current.current.run('hear-release')
    }
  }, [])
}
