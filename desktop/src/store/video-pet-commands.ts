import { randomUuid } from '@hermes/shared'

import { persistString, storedString } from '@/lib/storage'

import type { VideoPet } from '../../electron/video-pet-types'

import { notify, notifyError } from './notifications'
import { $videoPets } from './video-pets'

type Command = 'pet' | 'chat' | 'balance'
const key = (scope: string) => 'video-pet.active.' + scope
const label = (pet: VideoPet) => pet.settings.name + ' (' + (pet.legacyId ?? pet.id) + ')'

export function selectCommandPet(pets: VideoPet[], value: string) {
  const exact = pets.find(pet => pet.id === value)

  if (exact) {
    return exact
  }

  const legacy = pets.filter(pet => pet.legacyId === value)
  const matches = legacy.length ? legacy : pets.filter(pet => pet.settings.name === value)

  if (matches.length > 1) {
    throw Error('同名桌宠，请使用 ID / Use an ID · ' + matches.map(p => p.id).join(', '))
  }

  if (!matches.length) {
    throw Error('找不到桌宠 / Pet not found · ' + value)
  }

  return matches[0]
}

export async function runVideoPetCommand(command: Command, arg: string) {
  const snapshot = $videoPets.get()
  const api = window.hermesDesktop?.videoPets
  const text = arg.trim()
  const zh = document.documentElement.lang.startsWith('zh')

  if (command === 'pet' && !text) {
    window.location.hash = '#/settings?tab=config%3Aappearance&page=pet'
  }

  if (!snapshot?.pets.length || !api?.available) {
    if (command !== 'pet' || text) {
      notify({ kind: 'error', message: zh ? '请在桌宠设置中先导入角色包。' : 'Import a pet pack first.' })
    }

    return
  }

  const { scope, pets } = snapshot

  try {
    const active = storedString(key(scope))
    const visible = pets.filter(p => p.settings.placement !== 'hidden')

    const target =
      command === 'pet' && text
        ? selectCommandPet(pets, text)
        : (pets.find(p => p.id === active) ?? visible[0] ?? pets[0])

    if (command === 'pet') {
      if (text) {
        persistString(key(scope), target.id)
      }

      notify({ kind: 'success', message: (zh ? '当前桌宠 · ' : 'Current pet · ') + label(target) })

      return
    }

    const pet =
      command === 'balance' && (target.sleeping || target.settings.placement === 'hidden')
        ? (visible.find(p => !p.sleeping) ?? target)
        : target

    const result =
      command === 'chat' && text
        ? await api.dialogue(scope, pet.id, { method: 'POST', text, requestId: randomUuid() })
        : await api.trigger(scope, pet.id, command === 'balance' ? 'balance' : 'whisper')

    if ($videoPets.get()?.scope !== scope) {
      return
    }

    if (!result.ok) {
      throw Error('error' in result ? result.error : (result.message ?? result.reason))
    }

    if ('text' in result && result.text) {
      notify({ kind: 'success', title: pet.settings.name, message: result.text })
    } else if (command === 'balance') {
      notify({ kind: 'success', message: zh ? '已请求更新桌宠余额' : 'Refreshing pet balance' })
    }
  } catch (error) {
    if ($videoPets.get()?.scope === scope) {
      notifyError(error, zh ? '桌宠命令失败' : 'Pet command failed')
    }
  }
}
