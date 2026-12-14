import { writeFile } from 'node:fs/promises'

import { type BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron'

import { VIDEO_PET_CONFIG_TEMPLATE } from './video-pet-config-template'
import {
  applyVideoPetConfiguration,
  previewVideoPetConfiguration,
  readVideoPetConfiguration,
  type VideoPetConfigurationRequest
} from './video-pet-configuration'
import type { VideoPetLibrary } from './video-pet-library'
interface Options {
  library: VideoPetLibrary
  main: () => BrowserWindow | null
  check: (event: IpcMainInvokeEvent, scope: string) => void
  changed: (scope: string) => void
}

export function installVideoPetConfigurationIpc(options: Options) {
  ipcMain.handle(
    'hermes:video-pet:configuration',
    async (event, scope: string, request: VideoPetConfigurationRequest) => {
      options.check(event, scope)

      if (!request || typeof request !== 'object') {
        throw Error('Invalid configuration request.')
      }

      if (request.kind === 'read') {
        return readVideoPetConfiguration(options.library, scope)
      }

      if (request.kind === 'preview') {
        return previewVideoPetConfiguration(options.library, scope, request.text, request.revision)
      }

      if (request.kind === 'apply') {
        const result = applyVideoPetConfiguration(options.library, scope, request.text, request.revision)
        options.changed(scope)

        return result
      }

      if (request.kind !== 'export') {
        throw Error('Unknown configuration request.')
      }
      const current = readVideoPetConfiguration(options.library, scope),
        main = options.main()

      if (!main) {
        throw Error('Main window is unavailable.')
      }
      const result = await dialog.showSaveDialog(main, {
        defaultPath: request.template ? 'dsh-pet-default-config.jsonc' : 'main-config.jsonc',
        filters: [{ name: 'JSONC', extensions: ['jsonc'] }]
      })

      if (result.canceled || !result.filePath) {
        return { ...current, exported: false }
      }
      options.check(event, scope)
      const text = request.template
        ? VIDEO_PET_CONFIG_TEMPLATE
        : '// Hermes dsh-pet compatible configuration. Original comments: export the default template.\n' +
          JSON.stringify(current.config, null, 2) +
          '\n'
      await writeFile(result.filePath, text, 'utf8')

      return { ...current, exported: true }
    }
  )
}
