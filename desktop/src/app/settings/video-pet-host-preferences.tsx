import type { VideoPetSettings } from '../../../electron/video-pet-types'
interface Props {
  value: VideoPetSettings
  language: 'zh' | 'en'
  onChange: (patch: Partial<VideoPetSettings>) => void
}
export function VideoPetHostPreferences({ value, language, onChange }: Props) {
  const zh = language === 'zh'
  return (
    <div className="space-y-1 text-sm">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          checked={value.trayEnabled !== false}
          onChange={event => onChange({ trayEnabled: event.target.checked })}
        />
        {zh ? '宠物系统托盘入口' : 'Pet system tray entry'}
      </label>
      <p className="text-xs text-muted-foreground">
        {zh
          ? '对当前配置档的全部宠物生效。Hermes 开启最小化到托盘时仍保留应用图标。'
          : 'Applies to all pets in this profile. Hermes keeps its app icon while Minimize to tray is enabled.'}
      </p>
    </div>
  )
}
