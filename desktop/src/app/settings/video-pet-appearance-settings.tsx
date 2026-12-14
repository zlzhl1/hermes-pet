import {
  DEFAULT_VIDEO_PET_FONT,
  normalizeVideoPetFont,
  VIDEO_PET_FONT_FAMILIES
} from '../../../electron/video-pet-font'
import type { VideoPetSettings } from '../../../electron/video-pet-types'
import { Button } from '@/components/ui/button'
interface Props {
  value: VideoPetSettings
  language: 'en' | 'zh'
  onChange: (patch: Partial<VideoPetSettings>) => void
}
const names = {
  zh: ['软糖体', '微软雅黑', '幼圆', '楷体', '宋体', 'Comic Sans', '系统字体'],
  en: ['Soft Candy', 'Microsoft YaHei', 'YouYuan', 'KaiTi', 'SimSun', 'Comic Sans', 'System']
}
export function VideoPetAppearanceSettings({ value, language, onChange }: Props) {
  const zh = language === 'zh',
    font = normalizeVideoPetFont(value.font)
  return (
    <details className="rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        {zh ? '外观与点击反馈' : 'Appearance and click feedback'}
      </summary>
      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
        <label className="grid gap-1">
          {zh ? '字体' : 'Font'}
          <select
            className="rounded-md border border-border bg-background p-1.5"
            value={font.family}
            onChange={event => onChange({ font: { ...font, family: event.target.value as typeof font.family } })}
          >
            {Object.keys(VIDEO_PET_FONT_FAMILIES).map((id, index) => (
              <option key={id} value={id}>
                {names[language][index]}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          {zh ? '字号' : 'Font size'}
          <input
            className="rounded-md border border-border bg-background p-1.5"
            type="number"
            min={4}
            max={200}
            step="any"
            value={font.size}
            onChange={event => onChange({ font: { ...font, size: event.target.valueAsNumber } })}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={font.followPet}
            onChange={event => onChange({ font: { ...font, followPet: event.target.checked } })}
          />
          {zh ? '字号跟随宠物大小' : 'Scale text with pet'}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.nameTooltipEnabled !== false}
            onChange={event => onChange({ nameTooltipEnabled: event.target.checked })}
          />
          {zh ? '悬停显示名字' : 'Show name on hover'}
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={value.clickSoundEnabled !== false}
            onChange={event => onChange({ clickSoundEnabled: event.target.checked })}
          />
          {zh ? '点击音效' : 'Click sound'}
        </label>
      </div>
      <Button type="button" size="sm" variant="ghost" onClick={() => onChange({ font: { ...DEFAULT_VIDEO_PET_FONT } })}>
        {zh ? '恢复默认字体' : 'Reset font'}
      </Button>
    </details>
  )
}
