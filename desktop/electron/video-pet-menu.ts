export const VIDEO_PET_MENU_ORDER = [
  'open-site',
  'show-balance',
  'show-environment',
  'todo',
  'whisper',
  'chat',
  'meme',
  'sleep',
  'anim',
  'display',
  'reload',
  'home',
  'more'
] as const

export type VideoPetMenuKey = (typeof VIDEO_PET_MENU_ORDER)[number]

export const videoPetMenuLabels: Record<'en' | 'zh', Record<VideoPetMenuKey, string>> = {
  en: {
    'open-site': 'Open Hermes',
    'show-balance': 'View balance',
    'show-environment': 'Check weather',
    todo: 'To-do list',
    whisper: 'Whisper',
    chat: 'Chat',
    meme: 'Images',
    sleep: 'Sleep',
    anim: 'Actions',
    display: 'Show in',
    reload: 'Reload settings',
    home: 'Return to starting position',
    more: 'More'
  },
  zh: {
    'open-site': '打开 Hermes',
    'show-balance': '查看余额',
    'show-environment': '查询天气',
    todo: '待办事项',
    whisper: '碎碎念',
    chat: '对话',
    meme: '配图',
    sleep: '睡觉',
    anim: '动作',
    display: '显示位置',
    reload: '重载配置',
    home: '回到初始位置',
    more: '更多'
  }
}

export function videoPetMenuKeys(menu: readonly string[] | undefined): VideoPetMenuKey[] {
  const keys = menu?.length ? [...new Set(menu.map(key => key.trim()))] : VIDEO_PET_MENU_ORDER

  return keys.filter((key): key is VideoPetMenuKey => (VIDEO_PET_MENU_ORDER as readonly string[]).includes(key))
}
