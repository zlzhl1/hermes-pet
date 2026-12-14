import { useEffect, useState } from 'react'

import { Button } from '@/components/ui/button'

import type { VideoPet, VideoPetBridge } from '../../../electron/video-pet-types'

interface Props {
  api: VideoPetBridge
  language: 'zh' | 'en'
  scope: string
  pets: readonly VideoPet[]
}

export function VideoPetStartup({ api, language, scope, pets }: Props) {
  const zh = language === 'zh'
  const [state, setState] = useState<Awaited<ReturnType<VideoPetBridge['startup']>>>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const key = JSON.stringify(pets.map(pet => [pet.id, pet.settings.placement, pet.settings.trayEnabled]))
  useEffect(() => {
    if (busy) {
      return
    }
    let active = true
    void api.startup(scope, 'status').then(
      value => {
        if (active) {
          setState(value)
        }
      },
      failure => {
        if (active) {
          setError(String(failure))
        }
      }
    )

    return () => {
      active = false
    }
  }, [api, scope, key, busy])

  async function apply(action: 'hide' | 'enable' | 'disable') {
    setBusy(true)
    setError('')

    try {
      setState(await api.startup(scope, action))
    } catch (failure) {
      setError(String(failure))
    } finally {
      setBusy(false)
    }
  }

  const ready = state?.tray && state.desktopPets > 0

  return (
    <details data-video-pet-startup>
      <summary className="cursor-pointer text-sm">{zh ? '仅显示桌宠与开机自启' : 'Pet-only mode and startup'}</summary>
      <div className="mt-2 space-y-2 text-sm">
        <p className="text-muted-foreground">
          {zh
            ? '主窗口隐藏后，聊天和提醒仍可用。点击系统托盘中的 Hermes 图标可恢复窗口。'
            : 'Chat and reminders stay available. Click Hermes in the system tray to restore the window.'}
        </p>
        {state && (
          <p role="status">
            {zh
              ? '桌面宠物 ' + state.desktopPets + ' 只 · 托盘' + (state.tray ? '可用' : '不可用')
              : state.desktopPets + ' desktop pets · Tray ' + (state.tray ? 'available' : 'unavailable')}
          </p>
        )}
        <label className="flex items-center gap-2">
          <input
            checked={state?.openAtLogin ?? false}
            disabled={busy || !state || (!state.openAtLogin && !ready)}
            onChange={event => void apply(event.target.checked ? 'enable' : 'disable')}
            type="checkbox"
          />
          {zh ? '登录 Windows 后只显示桌宠' : 'Start in pet-only mode at Windows login'}
        </label>
        <Button disabled={busy || !ready} onClick={() => void apply('hide')} size="sm" variant="outline">
          {zh ? '现在只显示桌宠' : 'Show pets only now'}
        </Button>
        {state && !ready && (
          <p>{zh ? '请先将宠物设为桌面显示，并启用托盘。' : 'Enable desktop display and the system tray first.'}</p>
        )}
        {error && (
          <p className="text-destructive" role="alert">
            {error}
          </p>
        )}
      </div>
    </details>
  )
}
