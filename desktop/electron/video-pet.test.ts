import { videoPetSlingshot, videoPetThrowVelocity } from './video-pet-release'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { videoPetIdleAction } from './video-pet-animation'
import { recoverVideoPetEdgeDrag, videoPetDragBounds, videoPetFrame, videoPetIntersects } from './video-pet-geometry'
import { parseVideoPetJsonc, VideoPetLibrary } from './video-pet-library'
import { DEFAULT_VIDEO_PET_PHYSICS, stepVideoPetFlight, collideVideoPets } from './video-pet-motion'
import { buildNativeVideoPetMenu } from './video-pet-native-menu'
import { VIDEO_PET_DEFAULT_SETTINGS, type VideoPet } from './video-pet-types'
import { planVideoPetWalk } from './video-pet-walk'
import { readVideoPetWeather } from './video-pet-weather'

const temporaryDirectories: string[] = []
const screen = { x: 0, y: 0, width: 1920, height: 1080 }

afterEach(async () => {
  await Promise.all(temporaryDirectories.splice(0).map(directory => rm(directory, { recursive: true, force: true })))
})

describe('video pet geometry', () => {
  it('uses the configured desktop frame even when the viewport percentage would shrink it', () => {
    const settings = { ...VIDEO_PET_DEFAULT_SETTINGS, width: 660, widthPercent: 10 }

    expect(videoPetFrame(settings)).toEqual({ width: 660, height: 371 })
    expect(videoPetFrame(settings, { width: 800, bodyWidthRatio: 0.375 })).toEqual({ width: 213, height: 120 })
  })

  it('uses the visible character width for the percentage limit', () => {
    expect(
      videoPetFrame(
        { ...VIDEO_PET_DEFAULT_SETTINGS, width: 1600, widthPercent: 20 },
        { width: screen.width, bodyWidthRatio: 0.375 }
      )
    ).toEqual({
      width: 1024,
      height: 576
    })
  })

  it('lets a held edge drag move the whole window out, and traverses an adjacent monitor without pushing', () => {
    const origin = { x: 20, y: 40, width: 462, height: 260 }
    const drag = { origin, start: { x: 240, y: 140 }, overshoot: { x: 0, y: 0 } }
    const cursor = { x: 0, y: 140 }
    const adjacent = { x: -1280, y: 0, width: 1280, height: 1024 }
    const seam = videoPetDragBounds(drag, cursor, [screen, adjacent], 50)
    expect(seam.x).toBe(-220)
    expect(drag.overshoot.x).toBe(0)
    let result = seam

    for (let frame = 0; frame < 20; frame++) {
      result = videoPetDragBounds(drag, cursor, [screen], 50)
    }

    expect(videoPetIntersects(result, screen)).toBe(false)
  })
})

describe('video pet configuration', () => {
  it('accepts legacy JSONC comments and trailing commas while preserving slashes in text', () => {
    expect(parseVideoPetJsonc('{ "name": "a // b", /*comment*/ "pets": [{ "id": "main", }], }')).toEqual({
      name: 'a // b',
      pets: [{ id: 'main' }]
    })
  })

  it('shares saved options, isolates profiles, preserves an intentionally offscreen position, and recalls it', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hermes-video-pet-'))
    temporaryDirectories.push(directory)
    const source = path.join(directory, 'pet.webm')
    // Minimal declared media metadata. Native playback is exercised separately with real VP9 video.
    await writeFile(
      source,
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
    )
    const root = path.join(directory, 'data')
    const library = new VideoPetLibrary(root)
    const [pet] = (await library.importVideo('work', source)).pets
    library.update('work', pet.id, { width: 710, placement: 'both' })
    library.position('work', pet.id, { x: -800, y: 300 }, true)

    const restarted = new VideoPetLibrary(root)
    expect(restarted.snapshot('other').pets).toEqual([])
    const [saved] = restarted.snapshot('work').pets
    expect(saved.settings).toMatchObject({ width: 710, placement: 'both' })
    expect(saved).toMatchObject({ desktopPosition: { x: -800, y: 300 }, desktopOffscreen: true })
    expect(await readFile(restarted.mediaFile(new URL(saved.clips[0].url))!)).toEqual(await readFile(source))
    expect(restarted.mediaFile(new URL('hermes-pet://video/other.webm'))).toBeUndefined()
    expect(restarted.recall('work', pet.id).pets[0]).toMatchObject({
      settings: { width: 710, placement: 'both' },
      desktopPosition: undefined,
      desktopOffscreen: undefined
    })
  })
})

describe('video pet throw', () => {
  it('uses recent drag velocity and applies the original direction of spring-back', () => {
    expect(
      videoPetThrowVelocity(
        [
          { x: 10, y: 20, time: 0 },
          { x: 60, y: 0, time: 100 }
        ],
        1
      )
    ).toEqual({ x: expect.closeTo(464.400034883446, 8), y: expect.closeTo(-185.76001395337838, 8) })
    expect(videoPetSlingshot({ x: 10, y: 20, width: 250 }, { x: 60, y: 0 }, 1)).toEqual({ x: -400, y: 160 })
  })

  it('bounces from the floor and removes tiny vertical movements as it settles', () => {
    const limits = { left: 0, right: 1200, top: 0, bottom: 700 }
    const impact = stepVideoPetFlight({ x: 20, y: 696, vx: 120, vy: 470 }, 0.016, limits, DEFAULT_VIDEO_PET_PHYSICS)
    expect(impact.next.y).toBe(700)
    expect(impact.next.vy).toBeLessThan(0)
    expect(impact.impact).toBeGreaterThan(470)
    const settled = stepVideoPetFlight({ x: 20, y: 700, vx: 0, vy: 0 }, 0.016, limits, DEFAULT_VIDEO_PET_PHYSICS)
    expect(settled.rest).toBe(true)
  })
})

describe('Windows video pet edge recovery and collision', () => {
  it('finishes an interrupted drag across the physical edge without snapping across a monitor seam', () => {
    const drag = {
      start: { x: 130, y: 150 },
      origin: { x: 10, y: 50, width: 462, height: 260 },
      overshoot: { x: -15, y: 0 }
    }

    const cursor = { x: 0, y: 150 }
    const position = recoverVideoPetEdgeDrag(drag, cursor, [screen])
    expect(position).toEqual({ x: -486, y: 50 })
    expect(
      recoverVideoPetEdgeDrag(drag, cursor, [screen, { x: -1280, y: 0, width: 1280, height: 1024 }])
    ).toBeUndefined()
  })

  it('transfers normal momentum to a neighbour and separates overlapping bodies', () => {
    const body = { x: 90, y: 0, width: 50, height: 70 },
      other = { x: 126, y: 0, width: 50, height: 70 }
    const collision = collideVideoPets(
      { x: 90, y: 0, vx: 500, vy: 0 },
      body,
      1,
      { x: 126, y: 0, vx: 0, vy: 0 },
      other,
      1
    )!
    expect(collision.next.vx + collision.other.vx).toBeCloseTo(500)
    expect(collision.other.vx).toBeGreaterThan(490)
    expect(collision.next.x + 50).toBeLessThanOrEqual(collision.other.x)
    const separating = collideVideoPets(
      { x: 90, y: 0, vx: -500, vy: 0 },
      body,
      1,
      { x: 126, y: 0, vx: 0, vy: 0 },
      other,
      1
    )!
    expect(separating.next.vx).toBe(-500)
    expect(separating.other.vx).toBe(0)
  })
})

describe('video pet walking', () => {
  it('waits for the lead-in, scales with the stage, and stays inside the current display', () => {
    const clip = { id: 'walk', name: 'Walk', url: 'walk' }

    const pet: VideoPet = {
      id: 'walker',
      bodyWidthRatio: 0.375,
      settings: VIDEO_PET_DEFAULT_SETTINGS,
      clips: [clip],
      cues: { move: [clip.name] },
      moveWeight: 5,
      idleWeight: 0
    }

    expect(videoPetIdleAction(pet, undefined, () => 0, true)).toBe(clip)
    expect(videoPetIdleAction(pet, undefined, () => 0)).toBeUndefined()

    const area = { x: 0, y: 0, width: 1920, height: 1080 }
    const origin = { x: 400, y: 80, width: 924, height: 520 }
    const left = planVideoPetWalk(pet, origin, area, { clipId: clip.id, duration: 6, direction: -1 }, () => 0)!
    expect(left.durationMs).toBe(4000)
    expect([left.xAt(0), left.xAt(2000), left.xAt(3000), left.xAt(4000)]).toEqual([400, 400, 340, 280])

    const right = planVideoPetWalk(
      pet,
      { ...origin, x: 1240 },
      area,
      { clipId: clip.id, duration: 6, direction: 1 },
      () => 1
    )!
    expect(right.xAt(4000)).toBe(1265)
    expect(planVideoPetWalk(pet, origin, area, { clipId: 'unknown', duration: 6, direction: 1 })).toBeUndefined()
  })
})

describe('dsh-pet import', () => {
  it('automatically selects turns according to pack weight and keeps a fixed pet still', () => {
    const turning = { id: 'turn', name: 'Turn', url: 'turn' }

    const pet: VideoPet = {
      id: 'turning-pet',
      bodyWidthRatio: 0.375,
      settings: VIDEO_PET_DEFAULT_SETTINGS,
      clips: [{ id: 'idle', name: 'Idle', url: 'idle' }, turning],
      cues: { idle: ['Idle'], turn: ['Turn'] },
      turnWeight: 5,
      idleWeight: 0
    }

    expect(videoPetIdleAction(pet, undefined, () => 0)).toEqual(turning)
    expect(videoPetIdleAction({ ...pet, turnWeight: 0 }, undefined, () => 0)).toBeUndefined()
    expect(
      videoPetIdleAction({ ...pet, settings: { ...pet.settings, fixed: true } }, undefined, () => 0)
    ).toBeUndefined()
  })

  it('uses imported idle weights without immediately repeating a random action', () => {
    const clips = ['rest', 'hop', 'wave', 'unselected'].map(name => ({ id: name, name, url: name }))

    const pet = {
      id: 'first',
      bodyWidthRatio: 0.375,
      settings: VIDEO_PET_DEFAULT_SETTINGS,
      clips,
      cues: { idle: ['rest'] },
      idleWeight: 10,
      actionGroups: [
        { name: 'Play', clips: ['hop', 'wave'], weight: 20 },
        { name: 'Excluded', clips: ['unselected'], weight: 0 }
      ]
    }

    expect(videoPetIdleAction(pet, undefined, () => 0.25)?.name).toBe('rest')
    expect(videoPetIdleAction(pet, 'hop', () => 0.5)?.name).toBe('wave')
    expect(videoPetIdleAction(pet, 'wave', () => 0.99)?.name).toBe('hop')
  })

  it('preserves customized instance settings and media when the same pack is imported again', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hermes-video-pet-pack-'))
    temporaryDirectories.push(directory)
    const webm = path.join(directory, 'webm')
    await mkdir(webm)
    await writeFile(
      path.join(webm, 'idle.webm'),
      Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from('V_VP9'), Buffer.from([0x53, 0xc0, 0x81, 1])])
    )
    const configPath = path.join(directory, 'config.jsonc')
    await writeFile(
      configPath,
      JSON.stringify({
        animations: { idle: ['idle'] },
        pets: [
          { id: 'main', name: 'First' },
          { id: 'small', name: 'Second', size: 360 }
        ]
      })
    )
    const library = new VideoPetLibrary(path.join(directory, 'profile-data'))
    const first = await library.importPack('primary', configPath)
    expect(first.pets).toHaveLength(2)
    library.update('primary', first.pets[0].id, { width: 690 })
    library.setChatSession('primary', first.pets[0].id, 'hermes-chat-1')
    const repeated = await library.importPack('primary', configPath)
    expect(repeated.pets.map(pet => pet.id)).toEqual(first.pets.map(pet => pet.id))
    expect(repeated.pets.map(pet => pet.settings.width)).toEqual([690, 360])
    expect(repeated.pets[0].clips).toEqual(first.pets[0].clips)
    const reopened = new VideoPetLibrary(path.join(directory, 'profile-data')).snapshot('primary')
    expect(reopened.pets.map(pet => pet.chatSessionId)).toEqual(['hermes-chat-1', undefined])
    const original = reopened.pets[0]
    library.position('primary', original.id, { x: -800, y: 10 }, true)
    const duplicated = library.duplicate('primary', original.id, 'First copy').pets[2]
    expect(duplicated.id).not.toBe(original.id)
    expect(duplicated.settings).toEqual({ ...original.settings, name: 'First copy' })
    expect(duplicated.clips).toEqual(original.clips)
    expect(duplicated.chatSessionId).toBeUndefined()
    expect(duplicated.desktopPosition).toBeUndefined()
    await expect(library.importPack('primary', configPath).then(next => next.pets)).resolves.toHaveLength(3)
  })
})

describe('video pet native menu', () => {
  it('uses the imported order and runs submenu actions for the selected pet', () => {
    const action = vi.fn()

    const menu = buildNativeVideoPetMenu(
      {
        id: 'primary',
        bodyWidthRatio: 0.375,
        settings: { ...VIDEO_PET_DEFAULT_SETTINGS, menu: ['display', 'unknown', 'anim', 'home', 'anim'] },
        cues: { idle: ['Idle clip'] },
        clips: [
          { id: 'idle', name: 'Idle clip', url: 'test' },
          { id: 'uncategorized', name: 'Uncategorized clip', url: 'test-other' }
        ]
      },
      false,
      'en',
      {
        openApp: action,
        openBilling: action,
        weather: action,
        todo: action,
        notes: action,
        chat: action,
        play: action,
        sleep: action,
        display: action,
        reload: action,
        home: action,
        whisper: action,
        settings: action
      }
    )

    expect(menu.map(item => item.label)).toEqual(['Show in', 'Actions', 'Return to starting position'])
    const display = menu[0].submenu as MenuItemConstructorOptions[]
    const actions = menu[1].submenu as MenuItemConstructorOptions[]
    expect(actions.map(item => item.label)).toEqual(['Idle', 'Other actions'])
    const idle = actions[0].submenu as MenuItemConstructorOptions[]
    const other = actions[1].submenu as MenuItemConstructorOptions[]
    expect(display.map(item => item.checked)).toEqual([false, true, false, false])
    const click = (item: MenuItemConstructorOptions) => (item.click as () => void)()
    click(display[2])
    click(idle[0])
    click(other[0])

    expect(action.mock.calls).toEqual([['both'], ['idle'], ['uncategorized']])
  })
})

describe('video pet weather', () => {
  it('looks up the configured city and requests its current conditions', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        Response.json({ results: [{ name: 'Paris', country: 'France', latitude: 48.85, longitude: 2.35 }] })
      )
      .mockResolvedValueOnce(
        Response.json({
          current: {
            temperature_2m: 13,
            apparent_temperature: 11,
            relative_humidity_2m: 82,
            wind_speed_10m: 18
          }
        })
      )

    const weather = await readVideoPetWeather('Paris', 'en', request)

    expect(weather?.location).toBe('Paris, France')
    expect(weather?.current.wind_speed_10m).toBe(18)
    expect((request.mock.calls[0][0] as URL).searchParams.get('name')).toBe('Paris')
    expect((request.mock.calls[1][0] as URL).searchParams.get('latitude')).toBe('48.85')
  })
})

describe('video pet tasks', () => {
  it('respects the due-time intervals, records offline catch-up once, and stops after a week', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hermes-video-pet-reminder-'))
    temporaryDirectories.push(directory)
    const minute = 60_000
    const dueAt = Date.parse('2026-12-21T09:30:00+08:00')
    const library = new VideoPetLibrary(directory)
    library.importOrganizer('local', [
      {
        version: 1,
        todos: [
          { id: 'due', text: 'Review', dueAt, createdAt: dueAt - 30 * minute, done: false },
          { id: 'expired', text: 'Old', dueAt: dueAt - 8 * 24 * 60 * minute, done: false },
          { id: 'done', text: 'Finished', dueAt, done: true }
        ]
      }
    ])
    expect(library.takeReminder('local', dueAt - 11 * minute)).toBeUndefined()
    expect(library.takeReminder('other', dueAt - 10 * minute)).toBeUndefined()
    expect(library.takeReminder('local', dueAt - 10 * minute)?.id).toBe('dsh:due')
    const reopened = new VideoPetLibrary(directory)
    expect(reopened.takeReminder('local', dueAt - 9 * minute)).toBeUndefined()
    expect(reopened.takeReminder('local', dueAt + 21 * minute)?.id).toBe('dsh:due')
    expect(reopened.takeReminder('local', dueAt + 22 * minute)).toBeUndefined()
    expect(reopened.takeReminder('local', dueAt + 7 * 24 * 60 * minute)).toBeUndefined()
  })

  it('imports original task and note files atomically and preserves edits on repeated import', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hermes-video-pet-import-organizer-'))
    temporaryDirectories.push(directory)
    const library = new VideoPetLibrary(directory)
    const dueAt = Date.parse('2026-12-21T09:30:00+08:00')
    const todos = { version: 1, todos: [{ id: 'task-1', text: 'Review', dueAt, done: true, completedAt: dueAt }] }

    const notes = {
      version: 1,
      notes: [
        {
          id: 'note-1',
          title: 'Results',
          body: '# Summary',
          category: null,
          todoId: 'task-1',
          isPinned: true,
          isArchived: false,
          updatedAt: dueAt
        }
      ]
    }

    expect(() => library.importOrganizer('local', [todos, { version: 2 }])).toThrow('Choose a dsh-pet')
    expect(library.organizer('local')).toEqual({ todos: [], notes: [] })
    expect(library.importOrganizer('local', [notes, todos])).toEqual({ todos: 1, notes: 1 })
    const imported = library.organizer('local')
    expect(imported.todos).toMatchObject([{ id: 'dsh:task-1', title: 'Review', dueAt, completedAt: dueAt, done: true }])
    expect(imported.notes).toMatchObject([
      { id: 'dsh:note-1', todoId: imported.todos[0].id, body: '# Summary', isPinned: true }
    ])
    library.editTodo('local', { kind: 'complete', id: imported.todos[0].id, done: false })
    expect(library.importOrganizer('local', [todos, notes])).toEqual({ todos: 0, notes: 0 })
    expect(library.organizer('local').todos[0].done).toBe(false)
    expect(library.organizer('other')).toEqual({ todos: [], notes: [] })
  })

  it('restores linked notes, rejects a task from another profile, and keeps notes when deleting a task', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hermes-video-pet-notes-'))
    temporaryDirectories.push(directory)
    const library = new VideoPetLibrary(directory)
    const [task] = library.editTodo('local', { kind: 'add', title: 'Research', due: '' })
    expect(() => library.editNote('other', { kind: 'add', todoId: task.id })).toThrow('Invalid video pet note')

    const first = library.editNote('local', { kind: 'add', todoId: task.id }).notes[0]
    const second = library.editNote('local', { kind: 'add', todoId: task.id }).notes[0]
    library.editNote('local', {
      kind: 'update',
      id: first.id,
      draft: { ...first, title: ' Findings ', body: '# Source', category: 'Project', isPinned: true }
    })
    const restarted = new VideoPetLibrary(directory)
    expect(restarted.organizer('local').notes).toMatchObject([
      { id: second.id, todoId: task.id },
      { id: first.id, todoId: task.id, title: 'Findings', body: '# Source', category: 'Project', isPinned: true }
    ])
    expect(restarted.organizer('other').notes).toEqual([])
    restarted.editTodo('local', { kind: 'remove', id: task.id })
    expect(new VideoPetLibrary(directory).organizer('local')).toMatchObject({
      todos: [],
      notes: [
        { id: second.id, todoId: null },
        { id: first.id, todoId: null, body: '# Source' }
      ]
    })
  })

  it('shares tasks within a profile, restores them after restart, and can complete or delete them', async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'hermes-video-pet-tasks-'))
    temporaryDirectories.push(directory)
    const first = new VideoPetLibrary(directory)
    const [task] = first.editTodo('local', { kind: 'add', title: 'Check pet settings', due: '2026-12-20' })
    const restarted = new VideoPetLibrary(directory)
    expect(restarted.listTodos('local')).toEqual([task])
    expect(restarted.listTodos('other')).toEqual([])
    expect(restarted.editTodo('local', { kind: 'complete', id: task.id, done: true })[0].done).toBe(true)
    expect(restarted.editTodo('local', { kind: 'remove', id: task.id })).toEqual([])
  })
})
