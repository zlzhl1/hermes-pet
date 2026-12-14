import type { VideoPetSettings } from '../../../electron/video-pet-types'
import {
  normalizeVideoPetWorkPreferences,
  VIDEO_PET_WORK_PREFERENCE_KEYS
} from '../../../electron/video-pet-work-preferences'
interface Props {
  value: VideoPetSettings
  language: 'en' | 'zh'
  onChange: (patch: Partial<VideoPetSettings>) => void
}
const labels = {
  zh: ['工作任务系统通知', '前台聚焦时也提醒', '自动化任务静默'],
  en: ['Work notifications', 'Notify while focused', 'Silence scheduled runs']
}
export function VideoPetWorkPreferences({ value, language, onChange }: Props) {
  const preferences = normalizeVideoPetWorkPreferences(value),
    zh = language === 'zh'
  return (
    <details className="rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">{zh ? '工作通知' : 'Work notifications'}</summary>
      <p className="my-2 text-xs text-muted-foreground">
        {zh
          ? '保存后对当前配置档的所有宠物生效。自动化静默会关闭定时任务的工作动画、语音和系统通知。'
          : 'Applies to all pets in this profile when saved. Silent scheduled runs have no work animation, voice or system notification.'}
      </p>
      <div className="grid gap-2 text-sm">
        {VIDEO_PET_WORK_PREFERENCE_KEYS.map((key, index) => (
          <label key={key} className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={preferences[key]}
              onChange={event => onChange({ [key]: event.target.checked })}
            />
            {labels[language][index]}
          </label>
        ))}
      </div>
    </details>
  )
}
