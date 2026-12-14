import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { expect, test } from 'vitest'
import { VideoPetLibrary } from './video-pet-library'
import { manageVideoPetOrphanHistory } from './video-pet-orphan-history'
import { VIDEO_PET_DEFAULT_SETTINGS } from './video-pet-types'
import { vi } from 'vitest'
test('detached histories can be read and merged into a living pet with deduplication, backup and profile isolation', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pet-orphan-')),
    library = new VideoPetLibrary(root)
  try {
    vi.spyOn(library, 'snapshot').mockImplementation(scope => ({
      scope,
      pets:
        scope === 'work'
          ? [{ id: 'living', settings: VIDEO_PET_DEFAULT_SETTINGS, clips: [], bodyWidthRatio: 1, cues: { idle: [] } }]
          : []
    }))
    const one = { role: 'user' as const, content: 'old memory', ts: 1 },
      two = { role: 'assistant' as const, content: 'remembered', ts: 2 }
    library.saveChatMemory('work', { living: [one], detached: [one, two] })
    expect(manageVideoPetOrphanHistory(library, 'work', { kind: 'list' })).toMatchObject({
      items: [{ id: 'detached', messages: 2, preview: 'old memory' }]
    })
    expect(manageVideoPetOrphanHistory(library, 'work', { kind: 'read', id: 'detached' })).toEqual({
      kind: 'read',
      messages: [one, two]
    })
    const result = manageVideoPetOrphanHistory(library, 'work', { kind: 'move', id: 'detached', target: 'living' })
    expect(result).toMatchObject({ kind: 'moved', messages: 1, duplicates: 1 })
    if (result.kind !== 'moved') throw Error('Expected a move receipt')
    expect(JSON.parse(readFileSync(result.backup, 'utf8')).detached).toEqual([one, two])
    expect(library.chatMemory('work')).toEqual({ living: [one, two] })
    expect(manageVideoPetOrphanHistory(library, 'other', { kind: 'list' })).toEqual({ kind: 'list', items: [] })
    expect(() => manageVideoPetOrphanHistory(library, 'work', { kind: 'delete', id: 'living' })).toThrow(
      'Detached history'
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
test('conflicting conversation timestamps reject the move and deleting an orphan backs up its contents', () => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'pet-orphan-')),
    library = new VideoPetLibrary(root)
  try {
    vi.spyOn(library, 'snapshot').mockReturnValue({
      scope: 'work',
      pets: [{ id: 'living', settings: VIDEO_PET_DEFAULT_SETTINGS, clips: [], bodyWidthRatio: 1, cues: { idle: [] } }]
    })
    const data = {
      living: [{ role: 'user' as const, content: 'new', ts: 1 }],
      orphan: [{ role: 'user' as const, content: 'old', ts: 1 }]
    }
    library.saveChatMemory('work', data)
    expect(() =>
      manageVideoPetOrphanHistory(library, 'work', { kind: 'move', id: 'orphan', target: 'living' })
    ).toThrow('Different messages')
    expect(library.chatMemory('work')).toEqual(data)
    expect(manageVideoPetOrphanHistory(library, 'work', { kind: 'delete', id: 'orphan' })).toMatchObject({
      kind: 'deleted',
      messages: 1
    })
    expect(library.chatMemory('work')).toEqual({ living: data.living })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
