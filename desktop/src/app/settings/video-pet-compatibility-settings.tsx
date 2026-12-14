import { VideoPetCredentials } from './video-pet-credentials'
import { useState } from 'react'
import { VideoPetCordisSettings } from './video-pet-cordis-settings'
import { Button } from '@/components/ui/button'
import type { VideoPetBridge } from '../../../electron/video-pet-types'

interface Props {
  api: VideoPetBridge
  scope: string
  url?: string
  language: 'zh' | 'en'
}
export function VideoPetCompatibilitySettings({ api, scope, url, language }: Props) {
  const [port, setPort] = useState(7340)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const zh = language === 'zh'
  async function toggle() {
    setBusy(true)
    setError('')
    try {
      const result = await api.compatibility(scope, url ? null : port)
      if (!result.ok) setError(result.error)
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }
  return (
    <details className="rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        {zh ? '旧脚本 HTTP 接口' : 'Legacy script HTTP API'}
      </summary>
      <p className="my-2 text-sm text-muted-foreground">
        {zh
          ? '仅允许本机脚本访问当前配置档的宠物。开启状态和端口会保存，重启或切回此配置档时恢复；手动关闭后不再自动开启。'
          : 'Local scripts can access pets in this profile. Enabled state and port are restored on restart or return to this profile. Stopping disables automatic startup.'}
      </p>
      <div className="flex items-center gap-2">
        <label className="text-sm">
          {zh ? '端口' : 'Port'}{' '}
          <input
            className="w-24 rounded-md border border-border bg-background p-1.5"
            aria-label={zh ? '旧脚本端口' : 'Legacy script port'}
            disabled={!!url || busy}
            type="number"
            min={1024}
            max={65535}
            value={port}
            onChange={event => setPort(event.target.valueAsNumber)}
          />
        </label>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy || !Number.isInteger(port)}
          onClick={() => void toggle()}
        >
          {url ? (zh ? '关闭接口' : 'Stop API') : zh ? '开启接口' : 'Start API'}
        </Button>
      </div>
      {url && (
        <input
          className="mt-2 w-full rounded-md border border-border bg-background p-1.5 text-sm"
          aria-label={zh ? '旧脚本接口地址' : 'Legacy script API URL'}
          readOnly
          value={url}
          onFocus={event => event.target.select()}
        />
      )}
      {url && <VideoPetCordisSettings api={api} scope={scope} language={language} />}
      <VideoPetCredentials api={api} scope={scope} language={language} />
      {error && (
        <p role="alert" className="mt-2 text-sm text-destructive">
          {error}
        </p>
      )}
    </details>
  )
}
