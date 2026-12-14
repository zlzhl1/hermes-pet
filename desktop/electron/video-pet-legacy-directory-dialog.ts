import { app, dialog, nativeImage, type BrowserWindow } from 'electron'
import type { VideoPetLibrary } from './video-pet-library'
import { applyLegacyPetDirectory, scanLegacyPetDirectory } from './video-pet-legacy-directory'
export async function importLegacyPetDirectoryDialog(
  library: VideoPetLibrary,
  main: BrowserWindow,
  scope: string,
  checkScope: () => void
) {
  const zh = app.getLocale().startsWith('zh')
  const choice = await dialog.showOpenDialog(main, {
    properties: ['openDirectory'],
    title: zh ? '选择旧版 dsh-pet 数据目录' : 'Choose the old dsh-pet data directory'
  })
  if (choice.canceled || !choice.filePaths[0]) return null
  checkScope()
  const plan = await scanLegacyPetDirectory(choice.filePaths[0], library, scope)
  checkScope()
  const review = await dialog.showMessageBox(main, {
    type: 'question',
    title: zh ? '迁移旧版桌宠数据' : 'Migrate dsh-pet data',
    message: zh ? '确认迁移内容' : 'Review migration',
    detail:
      (zh ? '主配置：' : 'Main configuration: ') +
      (plan.main ? (zh ? '导入' : 'import') : zh ? '保留' : 'keep') +
      (zh ? '\n新增角色包：' : '\nNew packs: ') +
      plan.packs.filter(pack => !pack.kept).length +
      (zh ? '；已有角色包保留：' : '; existing packs kept: ') +
      plan.packs.filter(pack => pack.kept).length +
      (zh ? '\n待办/笔记文件：' : '\nOrganizer files: ') +
      plan.organizer.length +
      (zh ? '；聊天历史：' : '; chat history: ') +
      (plan.history ? (zh ? '导入' : 'import') : zh ? '无' : 'none') +
      (plan.issues.length ? '\n\n' + plan.issues.join('\n') : '') +
      (zh
        ? '\n\n原目录保持不变。提交前备份现有数据；导入失败不替换现有配置。'
        : '\n\nThe source stays unchanged. Existing data is backed up before commit. Failed imports do not replace current configuration.'),
    buttons: zh ? ['迁移', '取消'] : ['Migrate', 'Cancel'],
    defaultId: 1,
    cancelId: 1
  })
  if (review.response !== 0) return null
  return applyLegacyPetDirectory(plan, library, bytes => nativeImage.createFromBuffer(bytes).getSize(), checkScope)
}
