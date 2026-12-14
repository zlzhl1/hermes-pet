import { type BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'

import { encodePetClip, type PetCut } from './video-pet-encode'
import type { VideoPetLibrary } from './video-pet-library'
import { exportVideoPetPack, type VideoPetProvenance } from './video-pet-pack-export'

export function installVideoPetPackIpc(options: {
  library: VideoPetLibrary
  main: () => BrowserWindow | null
  changed: (scope: string) => void
  check: (event: IpcMainInvokeEvent, scope: string) => void
}) {
  const encoding = new Set<string>()
  ipcMain.handle('hermes:video-pet:encode', async (event, scope: string, id: string, clipId: string, cut: PetCut) => {
    const check = () => options.check(event, scope)
    check()

    if (encoding.has(scope)) {
      throw Error('正在编码，请稍等。')
    }

    encoding.add(scope)

    try {
      await encodePetClip(options.library, scope, id, clipId, cut, check)
      options.changed(scope)
    } finally {
      encoding.delete(scope)
    }
  })
  ipcMain.handle('hermes:video-pet:add-clips', async (event, scope: string, id: string) => {
    options.check(event, scope)
    const main = options.main()

    if (!main) {
      throw Error('Main window is unavailable.')
    }

    const selected = await dialog.showOpenDialog(main, {
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Transparent VP9 WebM', extensions: ['webm'] }]
    })

    if (selected.canceled || !selected.filePaths.length) {
      return null
    }

    options.check(event, scope)
    await options.library.addClips(scope, id, selected.filePaths)
    options.changed(scope)

    return selected.filePaths.length
  })
  ipcMain.handle(
    'hermes:video-pet:export-pack',
    async (event, scope: string, id: string, provenance: VideoPetProvenance) => {
      options.check(event, scope)
      const main = options.main()

      if (!main) {
        throw Error('Main window is unavailable.')
      }

      const selected = await dialog.showOpenDialog(main, { properties: ['openDirectory', 'createDirectory'] })

      if (selected.canceled || !selected.filePaths[0]) {
        return null
      }

      options.check(event, scope)

      return exportVideoPetPack(options.library, scope, id, selected.filePaths[0], provenance)
    }
  )
}
