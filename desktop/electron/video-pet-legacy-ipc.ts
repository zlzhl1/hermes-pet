import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron'
import { importLegacyPetDirectoryDialog } from './video-pet-legacy-directory-dialog'
import { importLegacyOrganizerDialog, importLegacyPetHistoryDialog } from './video-pet-legacy-dialog'
import { manageVideoPetOrphanHistory, type VideoPetOrphanRequest } from './video-pet-orphan-history'
import type { VideoPetLibrary } from './video-pet-library'
interface Options {
  library: VideoPetLibrary
  mainWindow: () => BrowserWindow | null
  check: (event: IpcMainInvokeEvent, scope: string) => void
  changed: (scope: string) => void
}
export function installVideoPetLegacyIpc(options: Options): void {
  const dialogs = {
    history: importLegacyPetHistoryDialog,
    directory: importLegacyPetDirectoryDialog,
    organizer: importLegacyOrganizerDialog
  }
  for (const [kind, run] of Object.entries(dialogs))
    ipcMain.handle('hermes:video-pet:import-' + kind, async (event, scope: string) => {
      options.check(event, scope)
      const main = options.mainWindow()
      if (!main) return null
      const result = await run(options.library, main, scope, () => options.check(event, scope))
      if (result) options.changed(scope)
      return result
    })
  ipcMain.handle('hermes:video-pet:orphan-history', (event, scope: string, request: VideoPetOrphanRequest) => {
    options.check(event, scope)
    return manageVideoPetOrphanHistory(options.library, scope, request)
  })
}
