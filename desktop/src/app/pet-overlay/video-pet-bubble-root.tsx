import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'

import { VideoPetSpeechBubble } from '@/components/pet/video-pet-speech-bubble'

import { videoPetFontPixels } from '../../../electron/video-pet-font'
import type { VideoPet } from '../../../electron/video-pet-types'

function DesktopPetBubble() {
  const api = window.hermesDesktop?.videoPets,
    root = useRef<HTMLDivElement>(null)

  const [pet, setPet] = useState<VideoPet | null>(null)

  const padding = pet
    ? Math.max(12, Math.ceil(videoPetFontPixels(pet.settings.font, pet.settings.width).bubble * 0.3736 + 2))
    : 12

  useEffect(() => {
    if (!api) {
      return
    }

    let active = true,
      received = false

    const stop = api.onWindowPet(value => {
      received = true
      setPet(value)
    })

    void api.getWindowPet().then(value => {
      if (active && !received) {
        setPet(value)
      }
    })

    return () => {
      active = false
      stop()
    }
  }, [api])
  useEffect(() => {
    if (!api || !root.current) {
      return
    }

    const measure = () => {
      const bubble = root.current?.querySelector<HTMLElement>('[data-video-pet-bubble]')
      api.resizeBubble(
        bubble
          ? { width: Math.ceil(bubble.offsetWidth + padding * 2), height: Math.ceil(bubble.offsetHeight + padding * 2) }
          : null
      )
    }

    const resize = new ResizeObserver(measure),
      mutation = new MutationObserver(() => {
        const bubble = root.current?.querySelector('[data-video-pet-bubble]')

        if (bubble) {
          resize.observe(bubble)
        }

        measure()
      })

    mutation.observe(root.current, { childList: true, subtree: true })
    measure()

    return () => {
      resize.disconnect()
      mutation.disconnect()
    }
  }, [api, padding])

  return (
    <div ref={root} style={{ padding, width: 'max-content' }}>
      {pet && <VideoPetSpeechBubble desktop detached pet={pet} />}
    </div>
  )
}

export function mountDesktopPetBubble() {
  const root = document.getElementById('root')

  if (root) {
    createRoot(root).render(<DesktopPetBubble />)
  }
}
