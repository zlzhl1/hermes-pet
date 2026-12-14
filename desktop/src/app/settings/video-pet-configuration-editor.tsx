import { useState } from 'react'

import { Button } from '@/components/ui/button'

import type { VideoPetConfiguration } from '../../../electron/video-pet-configuration'
import type { VideoPetBridge } from '../../../electron/video-pet-types'
interface Props {
  api: VideoPetBridge
  scope: string
  language: 'zh' | 'en'
}

export function VideoPetConfigurationEditor({ api, scope, language }: Props) {
  const zh = language === 'zh'
  const [data, setData] = useState<VideoPetConfiguration | null>(null)
  const [draft, setDraft] = useState('')
  const [section, setSection] = useState('font')
  const [preview, setPreview] = useState<VideoPetConfiguration | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const accept = (next: VideoPetConfiguration) => {
    setData(next)
    setDraft(JSON.stringify(next.config, null, 2))
    setPreview(null)
  }

  async function run(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    setMessage('')

    try {
      await action()
    } catch (error) {
      setError(String(error))
    } finally {
      setBusy(false)
    }
  }

  const load = () => run(async () => accept(await api.configuration(scope, { kind: 'read' })))

  const reset = (all: boolean) =>
    run(async () => {
      if (!data) {
        return
      }
      const current = await api.configuration(scope, { kind: 'preview', text: draft, revision: data.revision })
      const config = all
        ? { ...current.config, ...data.defaults }
        : { ...current.config, [section]: data.defaults[section] }
      setDraft(JSON.stringify(config, null, 2))
      setPreview(null)
      setMessage(zh ? '默认值已放入草稿，预览并保存后生效。' : 'Defaults are in the draft. Preview and save to apply.')
    })

  return (
    <details className="rounded-md border border-border p-3" data-video-pet-configuration="">
      <summary
        className="cursor-pointer text-sm font-medium"
        onClick={() => {
          if (!data && !busy) {
            void load()
          }
        }}
      >
        {zh ? '完整配置、模板与恢复默认' : 'Full configuration, template and defaults'}
      </summary>
      <div className="mt-3 grid gap-3">
        <p className="text-sm text-muted-foreground">
          {zh
            ? '这里编辑完整主配置；修改先保留为草稿。角色包的专属配置仍按原版继承规则覆盖主配置。'
            : 'Edit the complete main configuration as a draft. Role-specific overrides retain the original inheritance rules.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={busy} onClick={() => void load()} size="sm" variant="outline">
            {zh ? '重新加载' : 'Reload'}
          </Button>
          {[false, true].map(template => (
            <Button
              disabled={busy}
              key={String(template)}
              onClick={() =>
                void run(async () => {
                  const result = await api.configuration(scope, { kind: 'export', template })
                  setMessage(
                    result.exported ? (zh ? '已导出。' : 'Exported.') : zh ? '已取消导出。' : 'Export canceled.'
                  )
                })
              }
              size="sm"
              variant="outline"
            >
              {template
                ? zh
                  ? '导出原版注释模板'
                  : 'Export original commented template'
                : zh
                  ? '导出当前配置'
                  : 'Export current configuration'}
            </Button>
          ))}
        </div>
        {data && (
          <>
            <label className="grid gap-1 text-sm">
              {zh ? '配置草稿（JSON / JSONC）' : 'Configuration draft (JSON / JSONC)'}
              <textarea
                className="min-h-64 w-full rounded-md border border-border bg-background p-2 font-mono text-xs"
                disabled={busy}
                onChange={event => {
                  setDraft(event.target.value)
                  setPreview(null)
                }}
                spellCheck={false}
                value={draft}
              />
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <label className="text-sm">
                {zh ? '配置区域' : 'Section'}{' '}
                <select
                  className="rounded border border-border bg-background p-1"
                  disabled={busy}
                  onChange={event => setSection(event.target.value)}
                  value={section}
                >
                  {Object.keys(data.defaults).map(key => (
                    <option key={key}>{key}</option>
                  ))}
                </select>
              </label>
              <Button disabled={busy} onClick={() => void reset(false)} size="sm" variant="outline">
                {zh ? '恢复此区域默认值' : 'Reset this section'}
              </Button>
              <Button disabled={busy} onClick={() => void reset(true)} size="sm" variant="outline">
                {zh ? '恢复全部默认值' : 'Reset all defaults'}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                onClick={() =>
                  void run(async () => {
                    setPreview(
                      await api.configuration(scope, { kind: 'preview', text: draft, revision: data.revision })
                    )
                  })
                }
                size="sm"
                variant="outline"
              >
                {zh ? '预览修改' : 'Preview changes'}
              </Button>
              <Button
                disabled={busy || !preview}
                onClick={() =>
                  void run(async () => {
                    accept(await api.configuration(scope, { kind: 'apply', text: draft, revision: data.revision }))
                    setMessage(zh ? '配置已保存并同步。' : 'Configuration saved and synchronized.')
                  })
                }
                size="sm"
              >
                {zh ? '保存预览中的修改' : 'Save previewed changes'}
              </Button>
              <Button
                disabled={busy}
                onClick={() => {
                  accept(data)
                  setError('')
                  setMessage(zh ? '本次草稿已取消。' : 'Draft canceled.')
                }}
                size="sm"
                variant="ghost"
              >
                {zh ? '取消草稿' : 'Cancel draft'}
              </Button>
            </div>
            {preview && (
              <p className="text-sm" role="status">
                {zh ? '将修改：' : 'Will change: '}
                {preview.changed?.join(', ') || (zh ? '无变化' : 'No changes')}
              </p>
            )}
            <dl className="grid gap-1 break-all text-xs text-muted-foreground">
              {['user', 'animations', 'todos'].map(key => (
                <div key={key}>
                  <dt className="inline">{key}: </dt>
                  <dd className="inline">{String(data.paths[key] ?? '')}</dd>
                </div>
              ))}
            </dl>
          </>
        )}
        {message && (
          <p className="text-sm" role="status">
            {message}
          </p>
        )}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
    </details>
  )
}
