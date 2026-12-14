import { PALETTE_AREA, type PaletteContribution } from '@/app/command-palette/contrib'
import { useEffect } from 'react'
import { registry } from '@/contrib/registry'
import { useI18n } from '@/i18n'
import { KEYBINDS_AREA, type KeybindContribution } from '@/lib/keybinds/actions'
import { notifyError } from '@/store/notifications'
import { $videoPetDialogue } from '@/store/video-pet-dialogue'
import { $videoPets } from '@/store/video-pets'
import { $activeGatewayProfile } from '@/store/profile'
import { $connection } from '@/store/session'
import { videoPetScope } from '@/store/video-pets'
import type { VideoPetShortcut } from '../../../electron/video-pet-shortcut'
export const VIDEO_PET_COMMANDS = [
  { id: 'pet-chat.float', action: 'chat', defaults: ['mod+alt+l'], zh: '宠物：打开对话', en: 'Pet: open chat' },
  {
    id: 'pet-chat.hear',
    action: 'hear-toggle',
    defaults: ['mod+alt+m'],
    zh: '宠物：开始 / 结束语音输入',
    en: 'Pet: start / stop voice input'
  },
  {
    id: 'pet-chat.capture',
    action: 'capture',
    defaults: ['mod+alt+s'],
    zh: '宠物：截图到对话草稿',
    en: 'Pet: screenshot to chat draft'
  },
  {
    id: 'pet-chat.sidebar',
    action: 'agent',
    defaults: [],
    zh: '宠物：打开 Hermes 会话',
    en: 'Pet: open Hermes session'
  }
] as const
export function runVideoPetCommand(action: VideoPetShortcut): void {
  const snapshot = $videoPets.get(),
    target = $videoPetDialogue.get()
  const api = window.hermesDesktop?.videoPets
  if (!api?.available || !snapshot || snapshot.scope !== videoPetScope($connection.get(), $activeGatewayProfile.get()))
    return
  const pet =
    snapshot.pets.find(item => target?.scope === snapshot.scope && item.id === target.petId) ??
    snapshot.pets.find(item => item.settings.placement !== 'hidden') ??
    snapshot.pets[0]
  if (!pet) return
  void api
    .shortcut(action, snapshot.scope, pet.id)
    .then(result => {
      if (!result.ok) notifyError(result.error, 'Pet command failed')
    })
    .catch(error => notifyError(error, 'Pet command failed'))
}
export function useVideoPetShortcuts(enabled: boolean): void {
  const { locale } = useI18n()
  useEffect(() => {
    if (!enabled) return
    return registry.registerMany(
      VIDEO_PET_COMMANDS.flatMap(command => [
        {
          id: command.id,
          area: KEYBINDS_AREA,
          data: {
            id: command.id,
            category: 'view',
            defaults: command.defaults,
            label: locale.startsWith('zh') ? command.zh : command.en,
            run: () => runVideoPetCommand(command.action)
          } satisfies KeybindContribution
        },
        {
          id: command.id,
          area: PALETTE_AREA,
          data: {
            id: command.id,
            action: command.id,
            label: locale.startsWith('zh') ? command.zh : command.en,
            keywords: ['pet', '桌宠', 'chat'],
            run: () => runVideoPetCommand(command.action)
          } satisfies PaletteContribution
        }
      ])
    )
  }, [enabled, locale])
}
