import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { portablePetHtml } from './video-pet-browser-html'
import type { VideoPetLibrary } from './video-pet-library'

declare const __VIDEO_PET_PLAYER__: string
declare const __VIDEO_PET_LICENSE__: string

export interface VideoPetProvenance {
  author: string
  source: string
  license: string
}

function publicConfiguration(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(publicConfiguration)
  }

  if (!value || typeof value !== 'object') {
    return value
  }

  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      /^(?:.*token|.*password|.*secret|api[_-]?key|authorization|credentials)$/i.test(key)
        ? ''
        : publicConfiguration(item)
    ])
  )
}

function safeSegment(value: string) {
  if (
    !value ||
    value === '.' ||
    value === '..' ||
    /[<>:"/\\|?*]/.test(value) ||
    [...value].some(character => character.charCodeAt(0) < 32) ||
    /[. ]$/.test(value) ||
    /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(value)
  ) {
    throw Error('This asset name cannot be exported on Windows: ' + value)
  }

  return value
}

/** A shareable pack contains assets and configuration, never chat history or credentials. */
export async function exportVideoPetPack(
  library: VideoPetLibrary,
  scope: string,
  id: string,
  parent: string,
  provenance: VideoPetProvenance
): Promise<string> {
  const pet = library.snapshot(scope).pets.find(item => item.id === id)

  if (!pet) {
    throw Error('Video pet not found.')
  }

  for (const key of ['author', 'source', 'license'] as const) {
    if (typeof provenance?.[key] !== 'string' || provenance[key].length > 4000) {
      throw Error('Invalid asset provenance.')
    }
  }

  const entry = pet.entryId ?? 'main'
  const config = structuredClone(library.compatibilityConfig(scope)[entry])

  if (!config) {
    throw Error('Pet configuration not found.')
  }

  const siblings = library.snapshot(scope).pets.filter(item => (item.entryId ?? 'main') === entry)
  const assets = new Map<string, string>()

  const add = (relative: string, url: string) => {
    relative.split('/').forEach(safeSegment)
    const file = library.mediaFile(new URL(url))

    if (!file) {
      throw Error('Pet asset is unavailable: ' + relative)
    }

    const key = relative.toLowerCase()
    const previous = [...assets.keys()].find(name => name.toLowerCase() === key)

    if (previous && (previous !== relative || assets.get(previous) !== file)) {
      throw Error('Conflicting pet assets: ' + relative)
    }

    assets.set(relative, file)
  }

  for (const sibling of siblings) {
    for (const clip of sibling.clips) {
      add('webm/' + safeSegment(clip.name) + '.webm', clip.url)
    }

    for (const image of sibling.images ?? []) {
      add('memes/' + safeSegment(image.name) + '.png', image.url)
    }

    for (const resource of sibling.resources ?? []) {
      const name = resource.name.startsWith('font/')
        ? 'fonts/' + resource.name.slice(5)
        : ['logo', 'character'].includes(resource.name)
          ? resource.name + resource.extension
          : resource.name

      add(name, resource.url)
    }
  }

  const staging = await mkdtemp(path.join(parent, '.hermes-pet-export-'))
  const destination = path.join(parent, 'pet-pack-' + path.basename(staging).slice('.hermes-pet-export-'.length))

  try {
    const inventory: { path: string; bytes: number; sha256: string }[] = []

    for (const [relative, source] of assets) {
      const bytes = await readFile(source)
      const target = path.join(staging, relative)
      await mkdir(path.dirname(target), { recursive: true })
      await writeFile(target, bytes, { flag: 'wx' })
      inventory.push({ path: relative, bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') })
    }

    for (const [name, content] of Object.entries({
      'index.html': portablePetHtml(pet),
      'player.js': __VIDEO_PET_PLAYER__,
      'DSH-PET-LICENSE.txt': __VIDEO_PET_LICENSE__
    })) {
      await writeFile(path.join(staging, name), content, { flag: 'wx' })
      inventory.push({
        path: name,
        bytes: Buffer.byteLength(content),
        sha256: createHash('sha256').update(content).digest('hex')
      })
    }

    const text = JSON.stringify(publicConfiguration(config), null, 2) + '\n'
    await writeFile(path.join(staging, 'config.jsonc'), text, { flag: 'wx' })
    inventory.push({
      path: 'config.jsonc',
      bytes: Buffer.byteLength(text),
      sha256: createHash('sha256').update(text).digest('hex')
    })
    await writeFile(
      path.join(staging, 'provenance.json'),
      JSON.stringify(
        {
          format: 1,
          name: pet.settings.name,
          provenance,
          declaredBy: 'user',
          licenseVerified: false,
          files: inventory
        },
        null,
        2
      ) + '\n',
      { flag: 'wx' }
    )
    await rename(staging, destination)

    return destination
  } catch (error) {
    // Only the fresh directory created above belongs to this failed export.
    await rm(staging, { recursive: true, force: true })
    throw error
  }
}
