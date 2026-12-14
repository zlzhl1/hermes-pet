import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  $videoPetClientExtensions,
  $videoPetClientError,
  connectVideoPetClient,
  loadVideoPetClientExtension,
  unloadVideoPetClientExtension
} from '@/lib/video-pet-client'
import type { VideoPetBridge } from '../../../electron/video-pet-types'

interface Props {
  api: VideoPetBridge
  scope: string
  language: 'zh' | 'en'
}
export function VideoPetCordisSettings({ api, scope, language }: Props) {
  const [extensions, setExtensions] = useState<{ id: string; name: string; error?: string }[]>([])
  const browserExtensions = useStore($videoPetClientExtensions)
  const browserError = useStore($videoPetClientError)
  const [config, setConfig] = useState('{}')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const owner = useRef(scope)
  owner.current = scope
  const zh = language === 'zh'
  useEffect(() => {
    connectVideoPetClient()
    let active = true
    setExtensions([])
    setError('')
    setBusy(false)
    void api
      .extension(scope, 'list')
      .then(result => {
        if (!active) return
        if (result.ok) setExtensions(result.extensions ?? [])
        else setError(result.error)
      })
      .catch(error => {
        if (active) setError(String(error))
      })
    return () => {
      active = false
    }
  }, [api, scope])
  async function change(action: 'load' | 'unload', id?: string, browser = false) {
    setBusy(true)
    setError('')
    try {
      const configuration: unknown = action === 'load' ? JSON.parse(config) : {}
      if (!configuration || typeof configuration !== 'object' || Array.isArray(configuration))
        throw Error(zh ? '扩展配置必须是 JSON 对象。' : 'Extension configuration must be a JSON object.')
      if (browser) {
        if (action === 'unload') await unloadVideoPetClientExtension(id!)
        else {
          const selection = await api.chooseClientExtension(scope)
          if (!selection.ok) throw Error(selection.error)
          if (owner.current !== scope) return
          if (selection.source !== undefined)
            await loadVideoPetClientExtension(
              scope,
              selection.source,
              selection.name!,
              configuration as Record<string, unknown>
            )
        }
      } else {
        const result = await api.extension(scope, action, id, configuration as Record<string, unknown>)
        if (owner.current !== scope) return
        if (result.ok) setExtensions(result.extensions ?? [])
        else setError(result.error)
      }
    } catch (failure) {
      if (owner.current === scope) setError(String(failure))
    } finally {
      if (owner.current === scope) setBusy(false)
    }
  }
  return (
    <div className="mt-3 space-y-2 border-t border-border pt-3">
      <p className="text-sm font-medium">{zh ? 'Cordis 扩展' : 'Legacy Cordis extensions'}</p>
      <p className="text-sm text-muted-foreground">
        {zh
          ? '加载可信的本地 JavaScript 扩展。扩展会保存并随此配置档恢复；关闭接口或切换配置档会清理运行实例。页面扩展使用已打包的单文件模块。'
          : 'Load trusted local JavaScript extensions. Extensions are saved and restored with this profile. Stopping the API or switching profiles disposes running instances. Page extensions use bundled single-file modules.'}
      </p>
      <details>
        <summary className="cursor-pointer text-sm">
          {zh ? '扩展配置（JSON）' : 'Extension configuration (JSON)'}
        </summary>
        <textarea
          aria-label={zh ? '扩展配置' : 'Extension configuration'}
          className="mt-2 w-full rounded border border-border bg-background p-2 font-mono text-sm"
          rows={4}
          value={config}
          onChange={event => setConfig(event.target.value)}
        />
      </details>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void change('load')}>
          {zh ? '加载宿主扩展' : 'Load host extension'}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void change('load', undefined, true)}>
          {zh ? '加载页面扩展' : 'Load page extension'}
        </Button>
      </div>
      {[
        ...extensions.map(extension => ({ ...extension, browser: false })),
        ...browserExtensions.map(extension => ({ ...extension, browser: true }))
      ].map(extension => (
        <div key={extension.id} className="flex items-center justify-between gap-2 text-sm">
          <span>
            {extension.name} · {extension.browser ? (zh ? '页面' : 'Page') : zh ? '宿主' : 'Host'}
            {extension.error && (
              <span role="alert" className="block text-destructive">
                {extension.error}
              </span>
            )}
          </span>
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => void change('unload', extension.id, extension.browser)}
          >
            {zh ? '卸载' : 'Unload'}
          </Button>
        </div>
      ))}
      {(error || browserError) && (
        <p role="alert" className="text-sm text-destructive">
          {error || browserError}
        </p>
      )}
    </div>
  )
}
