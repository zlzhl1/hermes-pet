import { Link } from 'react-router'
export function VideoPetShortcutHelp({ language }: { language: 'zh' | 'en' }) {
  const zh = language === 'zh'
  return (
    <div className="space-y-1 text-sm text-muted-foreground" data-video-pet-shortcut-help="">
      <p>
        {zh
          ? '悬停快捷键：L 对话 · S 截图 · 按住 M 说话 · Z 睡醒 · D 待办 · N 笔记 · 1 应用内 / 2 桌面 / 3 两端 / 4 隐藏。输入文字时不会触发。'
          : 'Hover keys: L chat · S screenshot · hold M to talk · Z sleep/wake · D todos · N notes · 1 app / 2 desktop / 3 both / 4 hidden. Typing is excluded.'}
      </p>
      <p>
        {zh
          ? '应用组合键默认 Ctrl+Alt+L / M / S，避免与 Hermes 现有快捷键冲突。可在快捷键设置中修改、解绑、查看冲突和恢复默认。'
          : 'App shortcuts default to Ctrl+Alt+L / M / S to avoid existing Hermes bindings. Rebind, clear, inspect conflicts or reset in Keyboard Shortcuts.'}{' '}
        <Link to="/settings?tab=keybinds" className="underline">
          {zh ? '快捷键设置' : 'Keyboard Shortcuts'}
        </Link>
      </p>
    </div>
  )
}
