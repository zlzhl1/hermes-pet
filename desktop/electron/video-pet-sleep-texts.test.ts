import { expect, test, vi } from 'vitest'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import { selectVideoPetSleepText } from './video-pet-sleep-texts'
import { buildNativeVideoPetMenu } from './video-pet-native-menu'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from './video-pet-types'

test('sleep phrases preserve explicit empty pools and partial changes while sampling their configured lines', () => {
  const settings = normalizeVideoPetSpeech({
    sleepStartTexts: ['custom start', 2, ''],
    sleepEndTexts: [],
    sleepRefuseTexts: ['first', 'second']
  })
  expect(settings.sleepStartTexts).toEqual(['custom start'])
  expect(selectVideoPetSleepText(settings, 'sleepEndTexts')).toBeUndefined()
  expect(selectVideoPetSleepText(settings, 'sleepRefuseTexts', () => 0.9)).toBe('second')
  expect(normalizeVideoPetSpeech({ voiceVolume: 0.2 }, settings).sleepRefuseTexts).toEqual(['first', 'second'])
})
test('sleeping menu clicks refuse disturbances while maintenance and third-party entries still work', () => {
  const pet: VideoPet = {
    id: 'pet',
    settings: VIDEO_PET_DEFAULT_SETTINGS,
    clips: [{ id: 'clip', name: 'idle', url: 'video' }],
    cues: { idle: ['idle'] },
    bodyWidthRatio: 0.375
  }
  const refused = vi.fn(),
    chat = vi.fn(),
    home = vi.fn(),
    thirdParty = vi.fn()
  let awake = false
  const noop = () => {}
  const menu = buildNativeVideoPetMenu(pet, true, 'en', {
    refuse: refused,
    canDisturb: () => awake,
    chat,
    home,
    whisper: noop,
    openApp: noop,
    openBilling: noop,
    weather: noop,
    todo: noop,
    notes: noop,
    play: noop,
    sleep: noop,
    display: noop,
    reload: noop,
    settings: noop,
    extra: [{ label: 'Third party', click: thirdParty }]
  })
  const all = menu.flatMap(item => [item, ...(Array.isArray(item.submenu) ? item.submenu : [])])
  const click = (label: string) => {
    const item = all.find(item => item.label === label)!
    expect(item).toBeTruthy()
    expect(item.enabled).not.toBe(false)
    item.click?.(undefined!, undefined, undefined!)
  }
  const chatItem = menu.find(item => item.label === 'Chat') ?? menu.find(item => item.label?.includes('Chat'))
  expect(chatItem).toBeTruthy()
  chatItem!.click?.(undefined!, undefined, undefined!)
  expect(refused).toHaveBeenCalledOnce()
  expect(chat).not.toHaveBeenCalled()
  click('Third party')
  expect(thirdParty).toHaveBeenCalledOnce()
  const homeItem = menu.find(item => item.click && item.label?.toLowerCase().includes('position'))!
  homeItem.click?.(undefined!, undefined, undefined!)
  expect(home).toHaveBeenCalledOnce()
  awake = true
  chatItem!.click?.(undefined!, undefined, undefined!)
  expect(chat).toHaveBeenCalledOnce()
})
