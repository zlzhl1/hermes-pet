import { Button } from '@/components/ui/button'

import {
  VIDEO_PET_MENU_ORDER,
  type VideoPetMenuKey,
  videoPetMenuKeys,
  videoPetMenuLabels
} from '../../../electron/video-pet-menu'

interface VideoPetMenuSettingsProps {
  language: 'en' | 'zh'
  menu: string[] | undefined
  onChange: (menu: VideoPetMenuKey[]) => void
}

export function VideoPetMenuSettings({ language, menu, onChange }: VideoPetMenuSettingsProps) {
  const labels = videoPetMenuLabels[language]
  const enabled = videoPetMenuKeys(menu)
  const hidden = VIDEO_PET_MENU_ORDER.filter(key => !enabled.includes(key))

  function move(index: number, delta: number) {
    const next = [...enabled]
    const [key] = next.splice(index, 1)
    next.splice(index + delta, 0, key)
    onChange(next)
  }

  return (
    <details className="grid rounded-md border border-border p-3">
      <summary className="cursor-pointer text-sm font-medium">
        {language === 'zh' ? '右键菜单' : 'Right-click menu'}
      </summary>
      <div className="mt-2 grid gap-1">
        {[...enabled, ...hidden].map((key, index) => (
          <div className="flex items-center gap-2" key={key}>
            <label className="flex flex-1 items-center gap-2 text-sm">
              <input
                checked={index < enabled.length}
                disabled={index < enabled.length && enabled.length === 1}
                onChange={event =>
                  onChange(event.target.checked ? [...enabled, key] : enabled.filter(item => item !== key))
                }
                type="checkbox"
              />
              {labels[key]}
            </label>
            {index < enabled.length && (
              <>
                <Button
                  aria-label={language === 'zh' ? '上移 ' + labels[key] : 'Move up ' + labels[key]}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  ↑
                </Button>
                <Button
                  aria-label={language === 'zh' ? '下移 ' + labels[key] : 'Move down ' + labels[key]}
                  disabled={index === enabled.length - 1}
                  onClick={() => move(index, 1)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  ↓
                </Button>
              </>
            )}
          </div>
        ))}
        <Button onClick={() => onChange([])} size="sm" type="button" variant="outline">
          {language === 'zh' ? '恢复菜单默认顺序' : 'Reset menu order'}
        </Button>
      </div>
    </details>
  )
}
