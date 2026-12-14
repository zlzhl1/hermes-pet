import { ipcMain, type IpcMainInvokeEvent } from 'electron'

import type { VideoPetLibrary } from './video-pet-library'
import type { VideoPetNoteChange, VideoPetTodoChange } from './video-pet-types'
interface Options {
  library: VideoPetLibrary
  check: (event: IpcMainInvokeEvent, scope: string) => void
  changed: () => void
}

export function installVideoPetOrganizerIpc({ library, check, changed }: Options) {
  ipcMain.handle('hermes:video-pet:todos', (event, scope: string) => {
    check(event, scope)

    return library.listTodos(scope)
  })
  ipcMain.handle('hermes:video-pet:organizer', (event, scope: string) => {
    check(event, scope)

    return library.organizer(scope)
  })
  ipcMain.handle('hermes:video-pet:edit-todo', (event, scope: string, change: VideoPetTodoChange) => {
    check(event, scope)
    const result = library.editTodo(scope, change)
    changed()

    return result
  })
  ipcMain.handle('hermes:video-pet:edit-note', (event, scope: string, change: VideoPetNoteChange) => {
    check(event, scope)
    const result = library.editNote(scope, change)
    changed()

    return result
  })
}
