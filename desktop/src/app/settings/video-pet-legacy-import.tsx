import { useState } from 'react'
import { VideoPetDirectoryImport } from './video-pet-directory-import'
import { VideoPetOrphanHistory } from './video-pet-orphan-history'
import { Button } from '@/components/ui/button'
import type { VideoPetBridge } from '../../../electron/video-pet-types'
interface Props {
  api: VideoPetBridge
  scope: string
  language: 'zh' | 'en'
}
export function VideoPetLegacyImport({ api, scope, language }: Props) {
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<Awaited<ReturnType<VideoPetBridge['importHistory']>>>(null)
  const [error, setError] = useState('')
  const zh = language === 'zh'
  const run = async () => {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setResult(await api.importHistory(scope))
    } catch (error) {
      setError(String(error))
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <VideoPetDirectoryImport api={api} scope={scope} language={language} />
      <VideoPetOrphanHistory api={api} scope={scope} language={language} />
      <Button disabled={busy} onClick={() => void run()} size="sm" variant="outline">
        {zh ? '导入原版聊天与附件' : 'Import dsh-pet history and images'}
      </Button>
      {result && (
        <p role="status" className="text-sm text-muted-foreground">
          {zh
            ? '已导入 ' +
              result.messages +
              ' 条消息、' +
              result.images +
              ' 张图片；跳过 ' +
              result.duplicates +
              ' 条重复消息；未找到 ' +
              result.missingImages +
              ' 张图片。'
            : 'Imported ' +
              result.messages +
              ' messages and ' +
              result.images +
              ' images; skipped ' +
              result.duplicates +
              ' duplicate messages; ' +
              result.missingImages +
              ' images missing.'}
          {result.backup && <span> {zh ? '已备份原聊天记录。' : 'Previous history backed up.'}</span>}
          {result.issues.length > 0 && (
            <span>
              {' '}
              {zh ? '有待检查项：' : 'Items to review: '}
              {result.issues.join('; ')}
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
