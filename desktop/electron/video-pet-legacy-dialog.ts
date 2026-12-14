import { open } from 'node:fs/promises'
import { app, dialog, nativeImage, type BrowserWindow } from 'electron'
import type { VideoPetLibrary } from './video-pet-library'
import { applyLegacyPetHistory, scanLegacyPetHistory } from './video-pet-legacy-import'
export async function importLegacyPetHistoryDialog(
  library: VideoPetLibrary,
  main: BrowserWindow,
  scope: string,
  checkScope: () => void
) {
  const zh = app.getLocale().startsWith('zh')
  const choice = await dialog.showOpenDialog(main, {
    properties: ['openDirectory'],
    title: zh
      ? '选择包含 memory.json 和图片附件的旧数据目录'
      : 'Choose old data containing memory.json and image attachments'
  })
  if (choice.canceled || !choice.filePaths[0]) return null
  checkScope()
  const plan = await scanLegacyPetHistory(choice.filePaths[0], library.snapshot(scope).pets, library.chatMemory(scope))
  checkScope()
  const preview = await dialog.showMessageBox(main, {
    type: 'question',
    title: zh ? '导入旧聊天记录' : 'Import old pet history',
    message: zh ? '确认这次导入内容' : 'Review the import',
    detail: zh
      ? '新增消息：' +
        plan.added +
        '；重复消息：' +
        plan.duplicates +
        '；已删除宠物的历史：' +
        plan.orphanPets +
        '。\n可复制图片：' +
        plan.imageFiles.length +
        '；未找到图片：' +
        plan.missingImages +
        '；需检查项：' +
        plan.issues.length +
        '。\n原目录保持不变，当前聊天记录会先备份。'
      : 'New messages: ' +
        plan.added +
        '; duplicates: ' +
        plan.duplicates +
        '; orphan pets: ' +
        plan.orphanPets +
        '.\nImages: ' +
        plan.imageFiles.length +
        '; missing images: ' +
        plan.missingImages +
        '; issues: ' +
        plan.issues.length +
        '.\nThe source stays unchanged. Current history is backed up first.',
    buttons: zh ? ['导入', '取消'] : ['Import', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })
  if (preview.response !== 0) return null
  checkScope()
  return applyLegacyPetHistory(plan, {
    memory: () => library.chatMemory(scope),
    dimensions: bytes => nativeImage.createFromBuffer(bytes).getSize(),
    backup: () => library.backupChatMemory(scope),
    saveImage: image => library.saveChatImage(scope, image),
    saveMemory: memory => library.saveChatMemory(scope, memory)
  })
}

export async function importLegacyOrganizerDialog(
  library: VideoPetLibrary,
  main: BrowserWindow,
  scope: string,
  checkScope: () => void
) {
  const choice = await dialog.showOpenDialog(main, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'dsh-pet', extensions: ['json'] }]
  })
  if (choice.canceled || !choice.filePaths.length) return null
  checkScope()
  const sources = await Promise.all(
    choice.filePaths.map(async file => {
      const handle = await open(file, 'r')
      try {
        if ((await handle.stat()).size > 16 * 1024 * 1024) throw new Error('The dsh-pet file exceeds 16 MB.')
        return JSON.parse(await handle.readFile('utf8'))
      } finally {
        await handle.close()
      }
    })
  )
  checkScope()
  return library.importOrganizer(scope, sources)
}
