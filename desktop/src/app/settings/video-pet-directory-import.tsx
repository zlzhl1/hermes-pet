import { useState } from 'react'
import { Button } from '@/components/ui/button'
import type { VideoPetBridge } from '../../../electron/video-pet-types'
export function VideoPetDirectoryImport({
  api,
  scope,
  language
}: {
  api: VideoPetBridge
  scope: string
  language: 'zh' | 'en'
}) {
  const zh = language === 'zh'
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Awaited<ReturnType<VideoPetBridge['importDirectory']>>>(null)
  const [error, setError] = useState('')
  const run = async () => {
    setBusy(true)
    setResult(null)
    setError('')
    try {
      setResult(await api.importDirectory(scope))
    } catch (error) {
      setError(String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted-foreground">
        {zh
          ? '先导入主角色包，再选择原 dsh-pet 数据目录；可一起迁移主配置、pet 子目录的角色、待办、笔记及聊天附件。'
          : 'Import the main character pack first, then choose old dsh-pet data to migrate settings, additional packs, organizer and chat attachments.'}
      </p>
      <Button disabled={busy} onClick={() => void run()} size="sm" variant="outline">
        {zh ? '迁移原版完整数据目录' : 'Migrate dsh-pet data directory'}
      </Button>
      {result && (
        <p role="status" className="text-sm text-muted-foreground">
          {zh
            ? `已新增 ${result.packs} 个角色包，保留 ${result.kept} 个已有包；待办 ${result.organizer.todos} 条、笔记 ${result.organizer.notes} 篇、聊天 ${result.history?.messages ?? 0} 条。已备份原有数据。`
            : `Imported ${result.packs} packs, kept ${result.kept}; ${result.organizer.todos} tasks, ${result.organizer.notes} notes, ${result.history?.messages ?? 0} chat messages. Previous data backed up.`}
          {result.issues.length > 0 && <span> {result.issues.join('; ')}</span>}
          {!!result.history?.missingImages && (
            <span>
              {' '}
              {zh
                ? `未找到 ${result.history.missingImages} 张历史图片。`
                : `${result.history.missingImages} history images missing.`}
            </span>
          )}
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  )
}
