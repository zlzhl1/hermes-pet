import { atom } from 'nanostores'
export interface VideoPetDialogueTarget {
  scope: string
  petId: string
  intent?: import('../../electron/video-pet-shortcut').VideoPetChatIntent
  openAgent: () => void
}
export const $videoPetDialogue = atom<VideoPetDialogueTarget | null>(null)
