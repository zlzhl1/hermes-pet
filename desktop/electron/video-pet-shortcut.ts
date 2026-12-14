import type { VideoPet, VideoPetPlacement } from './video-pet-types'
export const VIDEO_PET_SHORTCUTS = [
  'chat',
  'agent',
  'capture',
  'hear-toggle',
  'hear-press',
  'hear-release',
  'sleep',
  'todos',
  'notes',
  'app',
  'desktop',
  'both',
  'hidden'
] as const
export type VideoPetShortcut = (typeof VIDEO_PET_SHORTCUTS)[number]
export interface VideoPetChatIntent {
  id: string
  action: 'chat' | 'agent' | 'capture' | 'hear-toggle' | 'hear-press' | 'hear-release'
}
interface Actions {
  chat: (intent: VideoPetChatIntent) => void
  sleep: (sleeping: boolean) => void
  panel: (panel: 'todos' | 'notes') => void
  display: (placement: VideoPetPlacement) => void
  refuse: () => boolean
}
export function runVideoPetShortcut(action: unknown, pet: VideoPet, actions: Actions): void {
  if (!VIDEO_PET_SHORTCUTS.includes(action as VideoPetShortcut)) throw Error('Unknown pet shortcut.')
  if (action === 'sleep') {
    actions.sleep(!pet.sleeping)
    return
  }
  if (action === 'app' || action === 'desktop' || action === 'both' || action === 'hidden') {
    actions.display(action)
    return
  }
  if (action !== 'hear-release' && actions.refuse()) return
  if (action === 'todos' || action === 'notes') {
    actions.panel(action)
    return
  }
  actions.chat({ id: crypto.randomUUID(), action: action as VideoPetChatIntent['action'] })
}
