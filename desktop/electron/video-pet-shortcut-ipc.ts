import { ipcMain } from 'electron'
import type { VideoPet, VideoPetPlacement } from './video-pet-types'
import { runVideoPetShortcut, type VideoPetChatIntent } from './video-pet-shortcut'
interface Target {
  scope: string
  pet: VideoPet
}
interface Options {
  target: (event: Electron.IpcMainInvokeEvent, scope?: string, id?: string) => Target | undefined
  chat: (id: string, intent: VideoPetChatIntent) => void
  sleep: (id: string, sleeping: boolean) => void
  panel: (panel: 'todos' | 'notes', id: string) => void
  display: (scope: string, id: string, placement: VideoPetPlacement) => void
  refuse: (id: string) => boolean
}
export function installVideoPetShortcutIpc(options: Options): void {
  ipcMain.handle('hermes:video-pet:shortcut', (event, action: unknown, scope?: string, id?: string) => {
    try {
      const target = options.target(event, scope, id)
      if (!target) throw Error('The pet or profile is no longer active.')
      const petId = target.pet.id
      runVideoPetShortcut(action, target.pet, {
        chat: intent => options.chat(petId, intent),
        sleep: sleeping => options.sleep(petId, sleeping),
        panel: panel => options.panel(panel, petId),
        display: placement => options.display(target.scope, petId, placement),
        refuse: () => options.refuse(petId)
      })
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}
