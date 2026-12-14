import type { MenuItemConstructorOptions, NativeImage } from 'electron'

import { type VideoPetMenuKey, videoPetMenuKeys, videoPetMenuLabels } from './video-pet-menu'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import { VIDEO_PET_PLACEMENTS, type VideoPet, type VideoPetCue, type VideoPetPlacement } from './video-pet-types'

interface VideoPetMenuActions {
  canDisturb?: () => boolean
  refuse?: () => void
  feedScene?: () => void
  extra?: MenuItemConstructorOptions[]
  thumbnail?: (url: string) => NativeImage | undefined
  whisper: (imageId?: string) => void
  openApp: () => void
  openBilling: () => void
  weather: () => void
  todo: () => void
  notes: () => void
  chat: () => void
  play: (clipId: string | string[]) => void
  sleep: () => void
  display: (placement: VideoPetPlacement) => void
  reload: () => void
  home: () => void
  settings: () => void
}

const strings = {
  en: {
    wake: 'Wake up',
    settings: 'Video pet settings',
    notes: 'Notes',
    otherActions: 'Other actions',
    pose: ['Idle', 'Turn', 'Drag', 'Click response', 'Move'],
    events: { balance: 'Balance', whisper: 'Whisper', workStatus: 'Work status' },
    placement: { app: 'Hermes only', desktop: 'Desktop only', both: 'Both', hidden: 'Neither' }
  },
  zh: {
    wake: '起来',
    settings: '视频桌宠设置',
    notes: '笔记',
    otherActions: '其他动作',
    pose: ['待机', '转向', '拖拽', '点击回应', '移动'],
    events: { balance: '余额档位', whisper: '碎碎念', workStatus: '工作状态' },
    placement: { app: '仅 Hermes 窗口', desktop: '仅桌面', both: '两者', hidden: '都不' }
  }
}

const poseKeys: VideoPetCue[] = ['idle', 'turn', 'drag', 'click', 'move']

function animationMenu(pet: VideoPet, language: keyof typeof strings, play: VideoPetMenuActions['play']) {
  const words = strings[language]
  const poses = poseKeys.map((cue, index) => ({ name: words.pose[index], clips: pet.cues[cue] ?? [] }))
  const work = ['thinking', 'working', 'result', 'waiting', 'success', 'error'] as const
  const events = pet.eventActionGroups ?? [{ name: 'workStatus', clips: work.flatMap(cue => pet.cues[cue] ?? []) }]

  const groups = [
    ...poses,
    ...(pet.actionGroups ?? []),
    ...events.map(group => ({ ...group, name: words.events[group.name as keyof typeof words.events] ?? group.name }))
  ]

  const clips = new Map(pet.clips.map(clip => [clip.name, clip]))
  const listed = new Set(groups.flatMap(group => group.clips))
  const other = pet.clips.map(clip => clip.name).filter(name => !listed.has(name))

  groups.push({ name: words.otherActions, clips: other })

  return groups.flatMap(group => {
    const submenu = [...new Set(group.clips)].flatMap(name => {
      const clip = clips.get(name)

      return clip ? [{ label: clip.name, click: () => play(clip.id) }] : []
    })

    return submenu.length ? [{ label: group.name, submenu }] : []
  })
}

export function extensionMenu(
  items: readonly { owner: string; label: string }[],
  select: (owner: string, label: string) => void
): MenuItemConstructorOptions[] {
  const counts = new Map<string, number>()

  for (const item of items) {
    counts.set(item.label, (counts.get(item.label) ?? 0) + 1)
  }

  const menu: MenuItemConstructorOptions[] = []
  const owners = new Map<string, MenuItemConstructorOptions[]>()

  for (const { owner, label } of items) {
    const leaf = { label, click: () => select(owner, label) }

    if (counts.get(label) === 1) {
      menu.push(leaf)

      continue
    }

    let submenu = owners.get(owner)

    if (!submenu) {
      submenu = []
      owners.set(owner, submenu)
      menu.push({ label: owner, submenu })
    }

    submenu.push(leaf)
  }

  return menu
}

function imageMenu(
  pet: VideoPet,
  language: 'zh' | 'en',
  whisper: VideoPetMenuActions['whisper'],
  thumbnail: VideoPetMenuActions['thumbnail']
) {
  const settings = normalizeVideoPetSpeech(pet.settings.speech)
  const images = (pet.images ?? []).filter(image => image.name.trim() && image.description.trim())
  const limit = settings.chatImageEnabled ? settings.chatImageLimit || images.length : 0

  const groups = [
    { label: language === 'zh' ? '纳入对话的配图' : 'Images included in chat', images: images.slice(0, limit) },
    { label: language === 'zh' ? '其他' : 'Other', images: images.slice(limit) }
  ]

  return groups
    .filter(group => group.images.length)
    .map(group => ({
      label: group.label,
      submenu: group.images.map(image => ({
        label: image.name,
        icon: thumbnail?.(image.url),
        click: () => whisper(image.id)
      }))
    }))
}

export function buildNativeVideoPetMenu(
  pet: VideoPet,
  sleeping: boolean,
  language: keyof typeof strings,
  actions: VideoPetMenuActions
): MenuItemConstructorOptions[] {
  const labels = videoPetMenuLabels[language]
  const words = strings[language]

  const guard =
    <Args extends unknown[]>(run: (...args: Args) => void) =>
    (...args: Args) => {
      if (!(actions.canDisturb?.() ?? (!sleeping || (pet.lockedUntil ?? 0) > Date.now()))) {
        actions.refuse?.()
      } else {
        run(...args)
      }
    }

  const feeding = (pet.feeding ?? []).flatMap(name => {
    const clip = pet.clips.find(item => item.name === name)

    return clip ? [clip.id] : []
  })

  const feed = (riceBall: boolean) =>
    guard(() => actions.play([feeding[riceBall ? 1 : 0], feeding[2], feeding[riceBall ? 4 : 3]]))

  const animation = animationMenu(pet, language, guard(actions.play))
  const click = (key: VideoPetMenuKey, run: () => void, enabled = true) => ({ label: labels[key], click: run, enabled })

  const images = imageMenu(pet, language, guard(actions.whisper), actions.thumbnail)

  const items: Partial<Record<VideoPetMenuKey, MenuItemConstructorOptions>> = {
    'open-site': click('open-site', guard(actions.openApp)),
    'show-balance': click('show-balance', guard(actions.openBilling)),
    'show-environment': click('show-environment', guard(actions.weather)),
    todo: { ...click('todo', guard(actions.todo)), accelerator: 'D', registerAccelerator: false },
    whisper: click(
      'whisper',
      guard(() => actions.whisper())
    ),
    chat: { ...click('chat', guard(actions.chat)), accelerator: 'L', registerAccelerator: false },
    meme: images.length ? { label: labels.meme, submenu: images } : undefined,
    sleep: pet.sleepProfiles?.length
      ? {
          label: sleeping ? words.wake : labels.sleep,
          click: actions.sleep,
          accelerator: 'Z',
          registerAccelerator: false
        }
      : undefined,
    anim: animation.length ? { label: labels.anim, submenu: animation } : undefined,
    display: {
      label: labels.display,
      submenu: VIDEO_PET_PLACEMENTS.map((placement, index) => ({
        label: words.placement[placement],
        accelerator: String(index + 1),
        registerAccelerator: false,
        type: 'radio',
        checked: pet.settings.placement === placement,
        click: () => actions.display(placement)
      }))
    },
    reload: click('reload', actions.reload),
    home: click('home', actions.home),
    more: {
      label: labels.more,
      submenu: [
        ...(feeding.length === 5
          ? [
              {
                label: language === 'zh' ? '喂食' : 'Feed',
                submenu: [
                  { label: language === 'zh' ? '碗饭' : 'Rice bowl', click: feed(false) },
                  { label: language === 'zh' ? '饭团' : 'Rice ball', click: feed(true) }
                ]
              }
            ]
          : []),
        ...(feeding.length === 5 && actions.feedScene
          ? [{ label: language === 'zh' ? '吃白饭' : 'Rice chase', click: guard(actions.feedScene) }]
          : []),
        ...(actions.extra ?? []),
        { label: words.notes, click: guard(actions.notes), accelerator: 'N', registerAccelerator: false },
        { label: words.settings, click: actions.settings }
      ]
    }
  }

  return videoPetMenuKeys(pet.settings.menu).flatMap(key => items[key] ?? [])
}
