import type { MenuItemConstructorOptions } from 'electron'
import { expect, test, vi } from 'vitest'
import { buildNativeVideoPetMenu, extensionMenu } from './video-pet-native-menu'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from './video-pet-types'
import { DEFAULT_VIDEO_PET_SPEECH } from './video-pet-speech'

test('only duplicate labels are nested by owner and still dispatch the original pair', () => {
  const select = vi.fn()
  const menu = extensionMenu(
    [
      { owner: 'A', label: 'Shared' },
      { owner: 'A', label: 'Unique' },
      { owner: 'B', label: 'Shared' },
      { owner: 'C', label: 'Solo' }
    ],
    select
  )
  expect(menu.map(item => item.label)).toEqual(['A', 'Unique', 'B', 'Solo'])
  const choices = menu[2].submenu as MenuItemConstructorOptions[]
  expect(choices.map(item => item.label)).toEqual(['Shared'])
  ;(choices[0].click as () => void)()
  ;(menu[1].click as () => void)()
  expect(select.mock.calls).toEqual([
    ['B', 'Shared'],
    ['A', 'Unique']
  ])
})

test('image groups respect disabled chat, unlimited and capped pools, and the clicked image belongs to this pet', () => {
  const click = vi.fn(),
    thumbnail = vi.fn()
  const build = (enabled: boolean, limit: number, empty = false) => {
    const pet: VideoPet = {
      id: 'p',
      bodyWidthRatio: 1,
      clips: [],
      cues: {},
      settings: {
        ...VIDEO_PET_DEFAULT_SETTINGS,
        menu: ['meme'],
        speech: { ...DEFAULT_VIDEO_PET_SPEECH, chatImageEnabled: enabled, chatImageLimit: limit }
      },
      images: empty
        ? []
        : ['One', 'Two', 'Blank'].map(name => ({
            id: name + '-id',
            name,
            url: name + '-url',
            description: name === 'Blank' ? '  ' : 'ok'
          }))
    }
    const menu = buildNativeVideoPetMenu(pet, false, 'zh', {
      thumbnail,
      whisper: click,
      openApp: click,
      openBilling: click,
      weather: click,
      todo: click,
      notes: click,
      chat: click,
      play: click,
      sleep: click,
      display: click,
      reload: click,
      home: click,
      settings: click
    })
    return (menu[0]?.submenu ?? []) as MenuItemConstructorOptions[]
  }
  expect(build(true, 0, true)).toEqual([])
  expect(build(false, 1).map(group => group.label)).toEqual(['其他'])
  const unlimited = build(true, 0)
  expect(unlimited.map(group => group.label)).toEqual(['纳入对话的配图'])
  expect(unlimited[0].submenu).toHaveLength(2)
  const capped = build(true, 1)
  expect(capped.map(group => group.label)).toEqual(['纳入对话的配图', '其他'])
  const other = capped[1].submenu as MenuItemConstructorOptions[]
  ;(other[0].click as () => void)()
  expect(click).toHaveBeenCalledWith('Two-id')
  expect(thumbnail).toHaveBeenCalledWith('Two-url')
})
