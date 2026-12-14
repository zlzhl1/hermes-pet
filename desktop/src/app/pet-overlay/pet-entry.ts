import '../../styles.css'

import { startUiPreferencesSync } from '@/lib/ui-preferences/sync'

/** Native pet windows do not mount the chat app or its background stores. */
export async function mountNativePet(kind: 'video-pet' | 'pet-bubble' | 'pet-panel') {
  const transparent = document.createElement('style')
  transparent.textContent = 'html,body,#root{background:transparent !important;}'
  document.head.appendChild(transparent)
  startUiPreferencesSync(window.hermesDesktop?.uiPreferences)

  if (kind === 'video-pet') {
    const { mountDesktopVideoPet } = await import('./video-pet-root')
    mountDesktopVideoPet()
  } else if (kind === 'pet-panel') {
    const { mountDesktopPetPanel } = await import('./video-pet-panel-root')
    mountDesktopPetPanel()
  } else {
    const { mountDesktopPetBubble } = await import('./video-pet-bubble-root')
    mountDesktopPetBubble()
  }
}
