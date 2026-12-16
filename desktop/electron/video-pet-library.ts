import { createHash, randomUUID } from 'node:crypto'
import {
  constants,
  createReadStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { copyFile, lstat, mkdir, open, readdir, readFile, rmdir, unlink } from 'node:fs/promises'
import path from 'node:path'

import { videoPetAnimations, videoPetFeeding } from './video-pet-animations'
import type { PetChatMemory } from './video-pet-chat'
import { type PetChatImage, PetImageResponse, petImageType } from './video-pet-chat-image'
import { petCompatConfig } from './video-pet-compat-actions'
import { petConfigEntries, PetConfigError, petConfigInstances, validPetConfigId } from './video-pet-config'
import { petConfigSettings, petEffectiveConfig, petUserConfig } from './video-pet-config-global'
import { petCompatibilitySettings, type PetCompatibilitySettings } from './video-pet-extension-settings'
import { normalizeVideoPetFont } from './video-pet-font'
import { videoPetTrayPreference, videoPetTrayPreferencePatch } from './video-pet-host-preferences'
import { PetMediaResponse } from './video-pet-media'
import type { VideoPetPhysics } from './video-pet-motion'
import { updateVideoPetNote } from './video-pet-organizer'
import { mergeVideoPetOrganizer } from './video-pet-organizer-import'
import { collectPetResources, importPetResources, petAvatarBytes, type PetResourceSource } from './video-pet-resources'
import { videoPetSharedPatch } from './video-pet-setting-sharing'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import { pickVideoPetReminder } from './video-pet-todo-time'
import { updateVideoPetTodo } from './video-pet-todos'
import {
  VIDEO_PET_CORNERS,
  VIDEO_PET_DEFAULT_SETTINGS,
  VIDEO_PET_MAX_WIDTH,
  VIDEO_PET_MIN_WIDTH,
  VIDEO_PET_PLACEMENTS,
  type VideoPet,
  type VideoPetClip,
  type VideoPetNoteChange,
  type VideoPetOrganizer,
  type VideoPetPoint,
  type VideoPetSettings,
  type VideoPetSnapshot,
  type VideoPetTodo,
  type VideoPetTodoChange
} from './video-pet-types'
import { normalizeVideoPetWorkPreferences, videoPetWorkPreferencePatch } from './video-pet-work-preferences'
import { videoPetWorkTexts } from './video-pet-work-text'

interface StoredClip {
  id: string
  name: string
}

interface StoredPet extends Omit<VideoPet, 'clips'> {
  assetId: string
  clips: StoredClip[]
  legacyId?: string
  packKey?: string
  packIndex?: number
  legacyConfig?: Record<string, unknown>
  importedConfig?: Record<string, unknown>
}

interface VideoPetSource {
  resources?: Map<string, PetResourceSource>
  clips: Map<string, string>
  images?: Map<string, { file: string; description: string }>
  pets: Array<Omit<StoredPet, 'id' | 'assetId' | 'clips'>>
}

function instanceMenu(config:Record<string,unknown>,id:string){
  const override=Array.isArray(config.pets)?config.pets.map(record).find(item=>item.id===id)?.menu:undefined

  return Array.isArray(override)?{menu:override}:{}
}

const SCHEME = 'hermes-pet'
const ALPHA_TAG = Buffer.from([0x53, 0xc0, 0x81, 1])
const MAX_SCOPE_LENGTH = 512
const DSH_PLACEMENT = { web: 'app', desktop: 'desktop', both: 'both', none: 'hidden' } as const

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function numbers(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.round(Math.max(min, Math.min(max, value)))
    : fallback
}

function physicsFor(value: unknown, fallback: VideoPetPhysics): VideoPetPhysics {
  const physics = record(value)

  const decimal = (candidate: unknown, defaultValue: number, max: number) =>
    typeof candidate === 'number' && Number.isFinite(candidate) ? Math.min(max, Math.max(0, candidate)) : defaultValue

  const toggle = (candidate: unknown, defaultValue: boolean) =>
    typeof candidate === 'boolean' ? candidate : defaultValue

  return {
    gravity: decimal(physics.gravity, fallback.gravity, 8000),
    restitution: decimal(physics.restitution, fallback.restitution, 1),
    groundFriction: decimal(physics.groundFriction, fallback.groundFriction, 40),
    throwPower: decimal(physics.throwPower, fallback.throwPower, 8),
    ceilingBounce: toggle(physics.ceilingBounce, fallback.ceilingBounce),
    dragSpring: toggle(physics.dragSpring, fallback.dragSpring),
    hapticEnabled: toggle(physics.hapticEnabled, fallback.hapticEnabled ?? true),
    tiltGravity: toggle(physics.tiltGravity, fallback.tiltGravity ?? true),
    shakeThrow: toggle(physics.shakeThrow, fallback.shakeThrow ?? true),
    flightTilt: toggle(physics.flightTilt, fallback.flightTilt ?? true),
    impactAnimEnabled: toggle(physics.impactAnimEnabled, fallback.impactAnimEnabled),
    petCollision: toggle(physics.petCollision, fallback.petCollision),
    confineToScreen: toggle(physics.confineToScreen, fallback.confineToScreen)
  }
}

function settingsFor(value: unknown, defaults = VIDEO_PET_DEFAULT_SETTINGS): VideoPetSettings {
  const candidate = record(value)
  const placement = VIDEO_PET_PLACEMENTS.find(item => item === candidate.placement) ?? defaults.placement
  const corner = VIDEO_PET_CORNERS.find(item => item === candidate.corner) ?? defaults.corner

  return {
    font: normalizeVideoPetFont(candidate.font, normalizeVideoPetFont(defaults.font)),
    workStatusTexts: videoPetWorkTexts(candidate.workStatusTexts, defaults.workStatusTexts),
    ...normalizeVideoPetWorkPreferences(candidate, defaults),
    ...videoPetTrayPreference(candidate, defaults.trayEnabled !== false),
    clickSoundEnabled:
      typeof candidate.clickSoundEnabled === 'boolean'
        ? candidate.clickSoundEnabled
        : defaults.clickSoundEnabled !== false,
    nameTooltipEnabled:
      typeof candidate.nameTooltipEnabled === 'boolean'
        ? candidate.nameTooltipEnabled
        : defaults.nameTooltipEnabled !== false,
    name:
      typeof candidate.name === 'string' && candidate.name.trim() ? candidate.name.trim().slice(0, 120) : defaults.name,
    width: numbers(candidate.width, defaults.width, VIDEO_PET_MIN_WIDTH, VIDEO_PET_MAX_WIDTH),
    widthPercent:
      typeof candidate.widthPercent === 'number' &&
      Number.isFinite(candidate.widthPercent) &&
      candidate.widthPercent >= 1
        ? candidate.widthPercent
        : defaults.widthPercent,
    placement,
    fixed: typeof candidate.fixed === 'boolean' ? candidate.fixed : defaults.fixed,
    workStatusEnabled:
      typeof candidate.workStatusEnabled === 'boolean' ? candidate.workStatusEnabled : defaults.workStatusEnabled,
    menu: Array.isArray(candidate.menu)
      ? candidate.menu.filter((key): key is string => typeof key === 'string').slice(0, 64)
      : defaults.menu,
    balanceIntervalSec: numbers(candidate.balanceIntervalSec, defaults.balanceIntervalSec ?? 1800, 1, 2147483),
    balanceProvider:
      typeof candidate.balanceProvider === 'string'
        ? candidate.balanceProvider.trim().slice(0, 100)
        : defaults.balanceProvider,
    balanceEnabled:
      typeof candidate.balanceEnabled === 'boolean' ? candidate.balanceEnabled : (defaults.balanceEnabled ?? true),
    environmentCity:
      typeof candidate.environmentCity === 'string'
        ? candidate.environmentCity.trim().slice(0, 100)
        : defaults.environmentCity,
    speech:
      candidate.speech !== undefined || defaults.speech
        ? normalizeVideoPetSpeech(candidate.speech, defaults.speech)
        : undefined,
    physics: physicsFor(candidate.physics, defaults.physics ?? VIDEO_PET_DEFAULT_SETTINGS.physics),
    corner,
    marginX: numbers(candidate.marginX, defaults.marginX, 0, 3000),
    marginY: numbers(candidate.marginY, defaults.marginY, 0, 3000)
  }
}

export function isVideoPetHeader(header: Buffer): boolean {
  return header.length >= 4 && header.readUInt32BE() === 0x1a45dfa3 &&
    header.includes('V_VP9') && header.includes(ALPHA_TAG)
}

async function verifyVideo(filePath: string): Promise<void> {
  const stats = await lstat(filePath)

  if (!stats.isFile() || path.extname(filePath).toLowerCase() !== '.webm') {
    throw new Error('Select a regular WebM video.')
  }

  const fd = await open(filePath, 'r')
  let header: Buffer

  try {
    header = Buffer.alloc(64 * 1024)
    const { bytesRead } = await fd.read(header, 0, header.length, 0)
    header = header.subarray(0, bytesRead)
  } finally {
    await fd.close()
  }

  if (!isVideoPetHeader(header)) {
    throw new Error(`${path.basename(filePath)} must be a VP9 WebM with an alpha channel.`)
  }
}

export function parseVideoPetJsonc(text: string): unknown {
  const uncommented = text
    .replace(/^\uFEFF/, '')
    .replace(/"(?:[^"\\]|\\.)*"|\/\/[^\r\n]*|\/\*[\s\S]*?\*\//g, token => (token.startsWith('"') ? token : ' '))

  return JSON.parse(
    uncommented.replace(/"(?:[^"\\]|\\.)*"|,\s*(?=[}\]])/g, token => (token.startsWith('"') ? token : ''))
  )
}

async function resolvePackVideos(configPath: string): Promise<Map<string, string>> {
  const root = path.dirname(configPath)
  const stem = path.basename(configPath).replace(/-config\.jsonc?$/i, '')

  const candidates = [
    path.join(root, stem + '-animation', 'webm'),
    path.join(root, stem + '-animation'),
    path.join(root, 'webm')
  ]

  const clips = new Map<string, string>()

  for (const directory of candidates) {
    const entries = await readdir(directory, { withFileTypes: true }).catch(error => {
      if (error.code === 'ENOENT') {
        return []
      }

      throw error
    })

    for (const entry of entries) {
      if (entry.isFile() && path.extname(entry.name).toLowerCase() === '.webm') {
        const name = path.parse(entry.name).name

        if (!clips.has(name)) {
          clips.set(name, path.join(directory, entry.name))
        }
      }
    }
  }

  return clips
}

export async function readVideoPetPack(
  configPath: string,
  configOverride?: Record<string, unknown>
): Promise<VideoPetSource> {
  const config = configOverride ?? record(parseVideoPetJsonc(await readFile(configPath, 'utf8')))
  const clips = await resolvePackVideos(configPath)
  const images = new Map<string, { file: string; description: string }>()

  for (const [name, description] of Object.entries(record(config.memes))) {
    if (typeof description !== 'string' || !description.trim() || /[\\/]/.test(name) || name === '..') {continue}

    for (const folder of ['memes', 'meme', 'images', path.join('pic', 'memes')]) {
      const file = path.join(path.dirname(configPath), folder, name + '.png')

      const stat = await lstat(file).catch(error => {
        if (error.code === 'ENOENT') {return undefined}
        throw error
      })

      if (stat?.isFile() && stat.size <= 10 * 1024 * 1024) {
        images.set(name, { file, description })

        break
      }
    }
  }

  const animation = videoPetAnimations(config, clips)
  const instances = Array.isArray(config.pets) ? config.pets : [{}]

  const pets = instances.map((entry, index) => {
    const instance = record(entry)
    const position = record(instance.position)

    const placement =
      typeof instance.display === 'string' && Object.hasOwn(DSH_PLACEMENT, instance.display)
        ? DSH_PLACEMENT[instance.display as keyof typeof DSH_PLACEMENT]
        : 'both'

    const legacyId = typeof instance.id === 'string' ? instance.id : undefined

    return {
      settings: settingsFor({
        font: config.font,
        workStatusTexts: config.workStatusTexts,
        ...normalizeVideoPetWorkPreferences(config),
        ...videoPetTrayPreference(config),
        clickSoundEnabled: config.clickSoundEnabled,
        nameTooltipEnabled: config.nameTooltipEnabled,
        name: instance.name ?? legacyId ?? `Video pet ${index + 1}`,
        width: instance.size,
        widthPercent: instance.sizePercent ?? 20,
        placement,
        fixed: instance.fixedEnabled,
        workStatusEnabled: instance.workStatusEnabled,
        menu: instance.menu ?? config.menu,
        environmentCity: config.environmentCity,
        balanceIntervalSec: record(config.eventsRefreshSec).balance,
        balanceProvider: config.balanceProvider,
        balanceEnabled: instance.balanceEnabled,
        speech: {
          ...config,
          whisperPrompt:
            typeof instance.whisperPrompt === 'string' && instance.whisperPrompt.trim()
              ? instance.whisperPrompt.trim()
              : config.whisperPrompt,
          whisperEnabled: instance.whisperEnabled,
          whisperIntervalSec: record(config.eventsRefreshSec).whisper,
          sleepTalkIntervalSec: record(config.eventsRefreshSec).sleepTalk
        },
        physics: { ...record(config.physics), confineToScreen: config.confineToScreen },
        corner: position.corner,
        marginX: position.marginX,
        marginY: position.marginY
      }),
      entryPrompt: normalizeVideoPetSpeech(config).whisperPrompt,
      legacyConfig: config,
      importedConfig: config,
      bodyWidthRatio: 0.375,
      ...animation,
      idleWeight: numbers(record(config.animationWeights).idle, 10, 0, 100),
      turnWeight: numbers(record(config.animationWeights).turn, 5, 0, 100),
      moveWeight: numbers(record(config.animationWeights).move, 5, 0, 100),
      ...(legacyId ? { legacyId } : {})
    }
  })

  if (pets.length === 0) {
    throw new Error('The pack has no pet instances.')
  }

  return { clips, pets, images, resources: await collectPetResources(configPath) }
}

async function packFingerprint(source: VideoPetSource): Promise<string> {
  const fingerprint = createHash('sha256')
  // Keep earlier imports addressable when support for more pack fields is added.
  fingerprint.update(
    JSON.stringify(
      source.pets.map(pet => ({
        ...pet,
        settings: {
          ...pet.settings,
          widthPercent: Math.round(Math.min(300, pet.settings.widthPercent)),
          font: undefined,
          workStatusTexts: undefined,
          notificationsEnabled: undefined,
          trayEnabled: undefined,
          notifyWhenFocused: undefined,
          automationSilent: undefined,
          clickSoundEnabled: undefined,
          nameTooltipEnabled: undefined,
          menu: undefined,
          environmentCity: undefined,
          speech: undefined
        },
        legacyConfig: undefined,
        importedConfig: undefined,
        entryId: undefined,
        entryPrompt: undefined,
        feeding: undefined,
        eventActionGroups: undefined,
        turnWeight: undefined,
        moveWeight: undefined,
        walkOptions: undefined
      }))
    )
  )

  for (const name of [...source.clips.keys()].sort()) {
    const clip = createHash('sha256')

    for await (const bytes of createReadStream(source.clips.get(name)!)) {
      clip.update(bytes)
    }

    fingerprint.update(JSON.stringify([name, clip.digest('hex')]))
  }

  return fingerprint.digest('hex')
}

export class VideoPetLibrary {
  private readonly profiles = new Map<string, StoredPet[]>()
  private readonly media = new Map<string, string>()

  constructor(private readonly root: string) {}

  private directory(scope: string): string {
    if (typeof scope !== 'string' || !scope.trim() || scope.length > MAX_SCOPE_LENGTH) {
      throw new Error('Invalid video pet profile.')
    }

    return path.join(this.root, createHash('sha256').update(scope).digest('hex'))
  }

  private bundledImport?: Promise<VideoPetSnapshot>

  async ensureBundledPet(scope: string, resources: string): Promise<void> {
    if (scope !== JSON.stringify(['local', 'default'])) {
      return
    }

    // An empty saved list means the owner removed the pet. Never undo that on startup.
    const config = path.join(resources, 'video-pet-default', 'config.jsonc')

    if (existsSync(path.join(this.directory(scope), 'pets.json')) || !existsSync(config)) {
      return
    }

    this.bundledImport ??= this.importPack(scope, config).finally(() => {
      this.bundledImport = undefined
    })
    await this.bundledImport
  }

  private readonly roleImports = new Map<string, Promise<VideoPetSnapshot>>()

  async ensureRole(scope: string, role: { key: string; version: string; config: string; primary?: boolean; catalog?: Record<string, unknown> }, restore = false) {
    if (!/^[a-z][a-z0-9-]{0,48}$/.test(role.key)) {throw Error('Invalid role key')}
    const marker = `bundled-${role.key}.json` as const
    const target = path.join(this.directory(scope), marker)
    const running = this.roleImports.get(target)

    if (running) {return running}
    const existing = this.records(scope).find(pet => pet.bundledRole?.key === role.key)

    if (existing?.bundledRole?.version === role.version || (!existing && existsSync(target) && !restore)) {
      return this.snapshot(scope)
    }

    const importing = (async () => {
      const source = await readVideoPetPack(role.config)

      if (source.pets.length !== 1) {throw Error('Expected one instance in bundled role')}
      const pet = source.pets[0]
      pet.bundledRole = { key: role.key, version: role.version, catalog: role.catalog }
      const records = this.records(scope)

      if (role.primary && !existing && !restore && existsSync(path.join(this.directory(scope), 'pets.json'))) {
        const legacy = records.find(item => !item.bundledRole && item.entryId === 'main' &&
          item.legacyId === pet.legacyId && item.clips.length === source.clips.size &&
          item.clips.every(clip => source.clips.has(clip.name)))

        if (legacy) {
          this.save(scope, records.map(item => item.assetId === legacy.assetId
            ? { ...item, bundledRole: pet.bundledRole } : item))
        }

        this.saveJson(scope, marker, { version: role.version })

        return this.snapshot(scope)
      }

      pet.entryId = role.primary && !records.some(item => item.entryId === 'main') ? 'main' : role.key
      pet.settings = { ...pet.settings, placement: 'desktop' }
      const snapshot = await this.install(scope, source, await packFingerprint(source), existing?.assetId)

      if (!existsSync(target)) {this.saveJson(scope, marker, { version: role.version })}

      return snapshot
    })().finally(() => this.roleImports.delete(target))

    this.roleImports.set(target, importing)

    return importing
  }

  private records(scope: string): StoredPet[] {
    const existing = this.profiles.get(scope)

    if (existing) {
      return existing
    }

    const directory = this.directory(scope)
    let pets: StoredPet[]

    try {
      const saved = JSON.parse(readFileSync(path.join(directory, 'pets.json'), 'utf8')) as StoredPet[]
      const main = saved.find(pet => pet.entryId === 'main') ?? saved[0]
      pets = petConfigEntries(
        saved.map(pet => ({
          ...pet,
          settings: settingsFor({
            ...normalizeVideoPetWorkPreferences(main?.legacyConfig ?? {}),
            ...videoPetTrayPreference(main?.legacyConfig),
            workStatusTexts: pet.legacyConfig?.workStatusTexts,
            ...pet.settings
          })
        }))
      )
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error
      }

      pets = []
    }

    this.profiles.set(scope, pets)

    for (const pet of pets) {
      this.indexClips(directory, pet)
    }

    return pets
  }

  private indexClips(directory: string, pet: StoredPet): void {
    for (const resource of pet.resources ?? []) {
      if (
        /^[0-9a-f-]{36}$/.test(resource.id) &&
        /^[0-9a-f-]{36}$/.test(pet.assetId) &&
        /^\.(png|jpg|jpeg|webp|gif|woff2?|ttf|otf|wav|mp3|ogg)$/.test(resource.extension)
      )
        {this.media.set(resource.id, path.join(directory, pet.assetId, resource.id + resource.extension))}
    }

    for (const image of pet.images ?? []) {
      if (/^[0-9a-f-]{36}$/.test(image.id) && /^[0-9a-f-]{36}$/.test(pet.assetId)) {
        this.media.set(image.id, path.join(directory, pet.assetId, image.id + '.png'))
      }
    }

    for (const clip of pet.clips) {
      if (!/^[0-9a-f-]{36}$/.test(clip.id) || !/^[0-9a-f-]{36}$/.test(pet.assetId)) {
        continue
      }

      this.media.set(clip.id, path.join(directory, pet.assetId, clip.id + '.webm'))
    }
  }

  private saveJson(
    scope: string,
    filename: 'pets.json' | 'organizer.json' | 'compatibility.json' | 'chat.json' | 'legacy-imports.json' | `bundled-${string}.json`,
    value: unknown
  ): void {
    const directory = this.directory(scope)
    mkdirSync(directory, { recursive: true })
    const target = path.join(directory, filename)
    const temporary = path.join(directory, randomUUID() + '.tmp')
    writeFileSync(temporary, JSON.stringify(value, null, 2), { flag: 'wx' })

    try {
      renameSync(temporary, target)
    } catch (error) {
      unlinkSync(temporary)
      throw error
    }
  }

  private save(scope: string, pets: StoredPet[]): VideoPetSnapshot {
    pets = petConfigEntries(pets)
    this.saveJson(scope, 'pets.json', pets)
    this.profiles.set(scope, pets)

    return this.snapshot(scope)
  }

  private readOrganizerFile<T>(
    scope: string,
    filename: 'organizer.json' | 'todos.json' | 'compatibility.json' | 'chat.json' | 'legacy-imports.json'
  ): T | undefined {
    try {
      return JSON.parse(readFileSync(path.join(this.directory(scope), filename), 'utf8')) as T
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        return undefined
      }

      throw error
    }
  }

  saveChatImage(scope: string, image: PetChatImage): void {
    const directory = path.join(this.directory(scope), 'chat-images')
    mkdirSync(directory, { recursive: true })
    const target = path.join(directory, image.ref.attachmentId.slice(7))

    if (!/^sha256:[a-f0-9]{64}$/.test(image.ref.attachmentId)) {throw Error('Invalid image id.')}

    try {
      writeFileSync(target, image.bytes, { flag: 'wx' })
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') {throw error}
    }
  }

  chatImage(scope: string, id: string): PetImageResponse | undefined {
    if (!/^sha256:[a-f0-9]{64}$/.test(id)) {return undefined}

    try {
      const bytes = readFileSync(path.join(this.directory(scope), 'chat-images', id.slice(7)))
      const type = petImageType(bytes)

      return type ? new PetImageResponse(bytes, type) : undefined
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {throw error}
    }
  }

  chatMemory(scope: string): unknown {
    return this.readOrganizerFile(scope, 'chat.json')
  }

  saveChatMemory(scope: string, value: PetChatMemory): void {
    this.saveJson(scope, 'chat.json', value)
  }

  backupChatMemory(scope: string): string {
    const directory = this.directory(scope)
    mkdirSync(directory, { recursive: true })
    const target = path.join(directory, 'chat-before-import-' + randomUUID() + '.json')
    writeFileSync(target, JSON.stringify(this.chatMemory(scope) ?? {}, null, 2), { flag: 'wx' })

    return target
  }

  legacyImportDirectory(scope: string): string {
    return this.directory(scope)
  }

  reloadLegacyImport(scope: string): VideoPetSnapshot {
    this.profiles.delete(scope)

    return this.snapshot(scope)
  }

  legacyImportReceipts(scope: string): string[] {
    const value = this.readOrganizerFile<unknown>(scope, 'legacy-imports.json')

    return Array.isArray(value)
      ? value.filter((item): item is string => typeof item === 'string' && /^[a-f0-9]{64}$/.test(item))
      : []
  }

  saveLegacyImportReceipt(scope: string, hash: string): void {
    if (!/^[a-f0-9]{64}$/.test(hash)) {throw Error('Invalid migration receipt')}
    this.saveJson(scope, 'legacy-imports.json', [...new Set([...this.legacyImportReceipts(scope), hash])])
  }

  compatibilitySettings(scope: string): PetCompatibilitySettings {
    return petCompatibilitySettings(this.readOrganizerFile(scope, 'compatibility.json'))
  }

  saveCompatibilitySettings(scope: string, value: PetCompatibilitySettings): void {
    this.saveJson(scope, 'compatibility.json', petCompatibilitySettings(value))
  }

  organizer(scope: string): VideoPetOrganizer {
    return (
      this.readOrganizerFile<VideoPetOrganizer>(scope, 'organizer.json') ?? {
        todos: this.readOrganizerFile<VideoPetTodo[]>(scope, 'todos.json') ?? [],
        notes: []
      }
    )
  }

  editNote(scope: string, change: VideoPetNoteChange): VideoPetOrganizer {
    const organizer = updateVideoPetNote(this.organizer(scope), change)

    this.saveJson(scope, 'organizer.json', organizer)

    return organizer
  }

  importOrganizer(scope: string, sources: unknown[]): { todos: number; notes: number } {
    const { organizer, todos, notes } = mergeVideoPetOrganizer(this.organizer(scope), sources)

    if (todos || notes) {
      this.saveJson(scope, 'organizer.json', organizer)
    }

    return { todos, notes }
  }

  takeReminder(scope: string, now: number): VideoPetTodo | undefined {
    const organizer = this.organizer(scope)
    const todo = pickVideoPetReminder(organizer.todos, now)

    if (todo) {
      todo.lastRemindedAt = now
      this.saveJson(scope, 'organizer.json', organizer)
    }

    return todo
  }

  listTodos(scope: string): VideoPetTodo[] {
    return this.organizer(scope).todos
  }

  editTodo(scope: string, change: VideoPetTodoChange): VideoPetTodo[] {
    const organizer = updateVideoPetTodo(this.organizer(scope), change)
    this.saveJson(scope, 'organizer.json', organizer)

    return organizer.todos
  }

  snapshot(scope: string): VideoPetSnapshot {
    const pets = this.records(scope).map(
      ({
        assetId: _assetId,
        packKey: _packKey,
        packIndex: _packIndex,
        legacyConfig,
        importedConfig: _importedConfig,
        clips,
        ...pet
      }) => ({
        ...pet,
        feeding: pet.feeding ?? videoPetFeeding(legacyConfig ?? {}),
        ...(pet.images && legacyConfig?.memes ? {
          images: pet.images.flatMap(image => {
            const description = record(legacyConfig.memes)[image.name]

            return typeof description === 'string' && description.trim() ? [{...image, description}] : []
          })
        } : {}),
        clips: clips.map((clip): VideoPetClip => ({ ...clip, url: `${SCHEME}://video/${clip.id}.webm` }))
      })
    )

    return { scope, pets }
  }

  reload(scope: string): VideoPetSnapshot {
    const previous = this.profiles.get(scope)
    this.profiles.delete(scope)

    try {
      return this.snapshot(scope)
    } catch (error) {
      if (previous) {
        this.profiles.set(scope, previous)
      }

      throw error
    }
  }

  saveAvatar(scope: string, entry: string, value: unknown): VideoPetSnapshot {
    if (!validPetConfigId(entry) || entry === 'main')
      {throw new PetConfigError('bad-request', 'A non-main asset root is required.')}

    const records = this.records(scope),
      owner = records.find(pet => pet.entryId === entry)

    if (!owner) {throw new PetConfigError('unknown-entry', 'Pet entry not found.')}
    const { bytes, contentType, extension } = petAvatarBytes(value)

    const id = randomUUID(),
      file = path.join(this.directory(scope), owner.assetId, id + extension)

    const resource = {
      id,
      name: 'logo',
      extension,
      contentType,
      userOverride: true,
      url: SCHEME + '://video/' + id + extension
    }

    writeFileSync(file, bytes, { flag: 'wx' })

    try {
      const result = this.save(
        scope,
        records.map(pet =>
          pet.assetId === owner.assetId
            ? { ...pet, resources: [...(pet.resources ?? []).filter(item => item.name !== 'logo'), resource] }
            : pet
        )
      )

      this.media.set(id, file)

      return result
    } catch (error) {
      unlinkSync(file)
      throw error
    }
  }

  compatibilityMedia(
    scope: string,
    request: { entry: string; kind: 'video' | 'image' | 'resource'; name: string }
  ): PetMediaResponse | undefined {
    const pet = this.records(scope).find(pet => pet.entryId === request.entry)

    if (!pet) {return undefined}

    if (request.kind === 'resource') {
      const resource = pet.resources?.find(resource => resource.name === request.name)
      const file = resource && this.media.get(resource.id)

      return file && existsSync(file) ? new PetMediaResponse(file, resource!.contentType) : undefined
    }

    const item =
      request.kind === 'video'
        ? pet.clips.find(clip => clip.name === request.name)
        : pet.images?.find(image => image.name === request.name)

    const file = item && this.media.get(item.id)

    if (!file || !existsSync(file)) {return undefined}

    return new PetMediaResponse(file, request.kind === 'video' ? 'video/webm' : 'image/png')
  }

  mediaFile(url: URL): string | undefined {
    const clip = /^\/([0-9a-f-]{36})\.(webm|png|jpg|jpeg|webp|gif|woff2?|ttf|otf|wav|mp3|ogg)$/.exec(url.pathname)

    const file = clip ? this.media.get(clip[1]) : undefined

    return url.protocol === SCHEME + ':' && url.hostname === 'video' && file && file.endsWith('.' + clip![2])
      ? file
      : undefined
  }

  async importVideo(scope: string, filePath: string): Promise<VideoPetSnapshot> {
    const name = path.parse(filePath).name

    return this.install(scope, {
      clips: new Map([[name, filePath]]),
      pets: [
        {
          settings: settingsFor({ name, placement: 'both' }),
          bodyWidthRatio: 1,
          cues: { idle: [name] },
          legacyConfig: {},
          importedConfig: {}
        }
      ]
    })
  }

  async addClips(scope: string, id: string, files: string[]): Promise<VideoPetSnapshot> {
    const source = this.records(scope).find(pet => pet.id === id)

    if (!source) {throw Error('Video pet not found.')}

    if (!Array.isArray(files) || files.length < 1 || files.length > 128) {throw Error('Select between 1 and 128 videos.')}

    const created: string[] = [],
      added: StoredClip[] = []

    const directory = this.directory(scope)

    try {
      for (const file of files) {
        const name = path.parse(file).name

        if ([...source.clips, ...added].some(clip => clip.name.toLowerCase() === name.toLowerCase()))
          {throw Error('An animation with this name already exists: ' + name)}

        await verifyVideo(file)
        const clip = { id: randomUUID(), name }
        const target = path.join(directory, source.assetId, clip.id + '.webm')
        await copyFile(file, target, constants.COPYFILE_EXCL)
        created.push(target)
        await verifyVideo(target)
        added.push(clip)
      }

      // Re-read after copying so a concurrent edit is retained, and a removed role cannot be resurrected.
      const current = this.records(scope),
        owner = current.find(pet => pet.id === id)

      if (!owner || owner.assetId !== source.assetId) {throw Error('The pet changed during import. Try again.')}

      if (added.some(clip => owner.clips.some(old => old.name.toLowerCase() === clip.name.toLowerCase())))
        {throw Error('The animations changed during import. Try again.')}

      const config = this.compatibilityConfig(scope)[owner.entryId!]
      const animations = record(config.animations)
      const categories = Array.isArray(animations.categories) ? [...animations.categories] : []

      for (const clip of added) {
        const group = categories.findIndex(value => record(value).id === clip.name)

        if (group < 0) {categories.push({ id: clip.name, actions: [clip.name], weight: 0 })}
        else
          {categories[group] = {
            ...record(categories[group]),
            actions: [
              ...(Array.isArray(record(categories[group]).actions)
                ? (record(categories[group]).actions as unknown[])
                : record(categories[group]).actions === undefined
                  ? []
                  : [record(categories[group]).actions]),
              clip.name
            ]
          }}
      }

      const nextAnimations = { ...animations, categories }

      const updated = current.map(pet => {
        if (pet.assetId !== owner.assetId) {return pet}
        const clips = [...pet.clips, ...added]
        const nextConfig = { ...pet.legacyConfig, animations: nextAnimations }

        return {
          ...pet,
          clips,
          legacyConfig: nextConfig,
          ...videoPetAnimations(nextConfig, new Map(clips.map(clip => [clip.name, clip.id])))
        }
      })

      const snapshot = this.save(scope, updated)

      for (const pet of updated) {this.indexClips(directory, pet)}

      return snapshot
    } catch (error) {
      await Promise.allSettled(created.map(file => unlink(file)))
      throw error
    }
  }

  async importPack(
    scope: string,
    configPath: string,
    options?: { config: Record<string, unknown>; own: Record<string, unknown>; entryId: string }
  ): Promise<VideoPetSnapshot> {
    if (options && (!validPetConfigId(options.entryId) || options.entryId === 'main'))
      {throw Error('Invalid imported entry')}

    const source = await readVideoPetPack(configPath, options?.config)

    if (options) {source.pets = source.pets.map(pet => ({ ...pet, entryId: options.entryId, legacyConfig: options.own }))}
    const fingerprint = await packFingerprint(source)

    const packKey = options
      ? createHash('sha256')
          .update(fingerprint + ':' + options.entryId)
          .digest('hex')
      : fingerprint

    const existing = this.records(scope).filter(pet => pet.packKey === packKey)
    const shared = existing[0]

    if (!shared) {
      return this.install(scope, source, packKey)
    }

    let importedImages = shared.images

    if (source.images) {
      importedImages = []
      const assetDirectory = path.join(this.directory(scope), shared.assetId)

      for (const [name, image] of source.images) {
        const previous = shared.images?.find(item => item.name === name)
        const bytes = await readFile(image.file)

        const oldBytes = previous
          ? await readFile(path.join(assetDirectory, previous.id + '.png')).catch(error => {
              if (error.code === 'ENOENT') {return null}
              throw error
            })
          : null

        const unchanged = previous && oldBytes?.equals(bytes)
        const id = unchanged ? previous.id : randomUUID()

        if (!unchanged) {await copyFile(image.file, path.join(assetDirectory, id + '.png'))}
        importedImages.push({ id, name, description: image.description, url: `hermes-pet://video/${id}.png` })
      }
    }

    const resources = source.resources
      ? await importPetResources(source.resources, path.join(this.directory(scope), shared.assetId), shared.resources)
      : shared.resources

    const present = new Set(existing.map(pet => pet.packIndex))

    const missing = source.pets.flatMap((pet, packIndex) =>
      present.has(packIndex)
        ? []
        : [
            {
              ...pet,
              packKey,
              packIndex,
              id: randomUUID(),
              assetId: shared.assetId,
              clips: shared.clips,
              resources,
              images: importedImages
            }
          ]
    )

    const upgraded = this.records(scope).map(pet => {
      const imported = pet.assetId === shared.assetId ? { ...pet, resources } : pet
      const refreshed = this.refreshImportedPackFields(imported, source, packKey)

      if (pet.assetId !== shared.assetId || importedImages === pet.images) {return refreshed}
      // Reimport updates the source captions but keeps intentional local changes and removals.
      const prior = record(pet.importedConfig?.memes)
      const current = record(pet.legacyConfig?.memes)
      const incoming = record(source.pets[0]?.legacyConfig?.memes)
      const memes = { ...incoming }

      for (const name of new Set([...Object.keys(prior), ...Object.keys(current)])) {
        if (prior[name] === current[name]) {continue}

        if (Object.hasOwn(current, name)) {memes[name] = current[name]}
        else {delete memes[name]}
      }

      return {
        ...refreshed,
        images: importedImages,
        legacyConfig: { ...refreshed.legacyConfig, memes },
        importedConfig: { ...refreshed.importedConfig, memes: incoming }
      }
    })

    for (const pet of upgraded) {this.indexClips(this.directory(scope), pet)}
    const changed = upgraded.some((pet, index) => pet !== this.records(scope)[index])

    return missing.length || changed
      ? this.save(scope, [...upgraded, ...this.importedDefaults(scope, missing)])
      : this.snapshot(scope)
  }

  private refreshImportedPackFields(pet: StoredPet, source: VideoPetSource, packKey: string): StoredPet {
    const original = pet.packKey === packKey ? source.pets[pet.packIndex ?? -1] : undefined

    if (
      !original ||
      (pet.balanceActions !== undefined &&
        pet.eventActionGroups !== undefined &&
        pet.turnWeight !== undefined &&
        pet.walkOptions !== undefined &&
        pet.entryPrompt !== undefined &&
        pet.legacyConfig !== undefined &&
        pet.settings.speech !== undefined)
    ) {
      return pet
    }

    return {
      ...pet,
      entryPrompt: pet.entryPrompt ?? original.entryPrompt,
      legacyConfig: pet.legacyConfig ?? original.legacyConfig,
      importedConfig: pet.importedConfig ?? original.importedConfig,
      eventActionGroups: pet.eventActionGroups ?? original.eventActionGroups,
      balanceActions: pet.balanceActions ?? original.balanceActions,
      turnWeight: pet.turnWeight ?? original.turnWeight,
      moveWeight: pet.moveWeight ?? original.moveWeight,
      walkOptions: pet.walkOptions ?? original.walkOptions,
      settings: settingsFor(
        {
          speech: pet.settings.speech ?? original.settings.speech,
          menu: pet.settings.menu ?? original.settings.menu,
          balanceIntervalSec: pet.settings.balanceIntervalSec ?? original.settings.balanceIntervalSec,
          balanceProvider: pet.settings.balanceProvider ?? original.settings.balanceProvider,
          environmentCity: pet.settings.environmentCity ?? original.settings.environmentCity
        },
        pet.settings
      )
    }
  }

  private importedDefaults(scope: string, pets: StoredPet[]): StoredPet[] {
    const main = this.compatibilityConfig(scope).main

    if (!main) {return pets}
    const mainAsset = this.records(scope).find(pet => pet.entryId === 'main')?.assetId

    return pets.map(pet => {
      const isMain = pet.assetId === mainAsset
      const effective = isMain ? main : petEffectiveConfig(main, pet.legacyConfig ?? {})

      return {
        ...pet,
        ...(isMain ? { legacyConfig: main } : {}),
        settings: settingsFor({
          ...petConfigSettings(effective, { ...pet, clips: [] } as VideoPet),
          ...(pet.entryId==='main'?instanceMenu(main,pet.legacyId??pet.id):{})
        },pet.settings),
        idleWeight: numbers(record(effective.animationWeights).idle, pet.idleWeight ?? 10, 0, 100),
        turnWeight: numbers(record(effective.animationWeights).turn, pet.turnWeight ?? 5, 0, 100),
        moveWeight: numbers(record(effective.animationWeights).move, pet.moveWeight ?? 5, 0, 100)
      }
    })
  }

  private async install(scope: string, source: VideoPetSource, packKey?: string, replacing?: string): Promise<VideoPetSnapshot> {
    const assetId = randomUUID()
    const directory = this.directory(scope)
    const assetDirectory = path.join(directory, assetId)
    await mkdir(assetDirectory, { recursive: true })
    const clips: StoredClip[] = []
    const clipFiles: string[] = []

    try {
      const resources = await importPetResources(source.resources ?? new Map(), assetDirectory)
      clipFiles.push(...resources.map(resource => path.join(assetDirectory, resource.id + resource.extension)))
      const images: NonNullable<VideoPet['images']> = []

      for (const [name, sourceImage] of source.images ?? []) {
        const id = randomUUID()
        const destination = path.join(assetDirectory, id + '.png')
        clipFiles.push(destination)
        await copyFile(sourceImage.file, destination)
        images.push({ id, name, description: sourceImage.description, url: `${SCHEME}://video/${id}.png` })
      }

      for (const [name, sourceFile] of source.clips) {
        await verifyVideo(sourceFile)
        const id = randomUUID()
        const destination = path.join(assetDirectory, id + '.webm')
        clipFiles.push(destination)
        await copyFile(sourceFile, destination)
        clips.push({ id, name })
      }

      if (packKey && !source.pets[0]?.bundledRole && this.records(scope).some(pet => pet.packKey === packKey)) {
        await Promise.all(clipFiles.map(file => unlink(file)))
        await rmdir(assetDirectory)

        return this.snapshot(scope)
      }

      const newPets = source.pets.map((pet, packIndex) => ({
        ...pet,
        id: randomUUID(),
        assetId,
        clips,
        images,
        resources,
        packKey,
        packIndex
      }))

      const records = this.records(scope)
      const role = newPets[0]?.bundledRole

      const next = replacing
        ? records.map(old => old.assetId === replacing ? {
            ...old, ...newPets[0], id: old.id, entryId: old.entryId,
            settings: old.settings.speech?.whisperPrompt === old.entryPrompt
              ? settingsFor({ speech: { ...old.settings.speech, whisperPrompt: newPets[0].entryPrompt } }, old.settings)
              : old.settings,
            chatSessionId: old.chatSessionId, desktopPosition: old.desktopPosition
          } : old)
        : [...records, ...(role ? newPets : this.importedDefaults(scope, newPets))]

      if (replacing && !next.some(item => item.assetId === assetId)) {throw Error('Role removed while updating')}
      const snapshot = this.save(scope, next)

      for (const pet of newPets) {
        this.indexClips(directory, pet)
      }

      return snapshot
    } catch (error) {
      await Promise.allSettled(clipFiles.map(file => unlink(file)))
      await rmdir(assetDirectory).catch(() => undefined)
      throw error
    }
  }

  replaceInstances(scope: string, entry: unknown, value: unknown): VideoPetSnapshot {
    if (typeof entry !== 'string' || !validPetConfigId(entry.trim()) || entry.trim() === 'main')
      {throw new PetConfigError('bad-request', 'A non-main entry is required; main uses PUT /config.')}

    return this.save(scope, this.replacedInstances(scope, entry.trim(), value))
  }

  private replacedInstances(scope: string, entry: string, value: unknown, prompt?: string): StoredPet[] {
    const pets = this.records(scope)
    const group = pets.filter(pet => pet.entryId === entry)

    if (!group.length) {throw new PetConfigError('unknown-entry', 'Pet entry not found.')}
    const instances = petConfigInstances(value)
    const outsiders = pets.filter(pet => pet.entryId !== entry)

    for (const instance of instances) {
      if (outsiders.some(pet => pet.id === instance.id || pet.legacyId === instance.id))
        {throw new PetConfigError('bad-request', 'Pet id belongs to another entry: ' + instance.id)}
    }

    const replaced = instances.map(instance => {
      const previous = group.find(pet => pet.legacyId === instance.id || pet.id === instance.id)

      const template = previous ?? {
        ...group[0],
        id: randomUUID(),
        packKey: undefined,
        packIndex: undefined,
        chatSessionId: undefined,
        desktopPosition: undefined,
        desktopOffscreen: undefined
      }

      const speech = normalizeVideoPetSpeech(template.settings.speech)

      return {
        ...template,
        legacyId: instance.id,
        entryPrompt: prompt ?? template.entryPrompt,
        settings: settingsFor(
          {
            ...instance.patch,
            speech: {
              ...speech,
              whisperEnabled: instance.whisperEnabled ?? speech.whisperEnabled,
              whisperPrompt: instance.persona || (prompt ?? template.entryPrompt ?? speech.whisperPrompt)
            }
          },
          template.settings
        )
      }
    })

    const first = pets.findIndex(pet => pet.entryId === entry)

    return pets.flatMap((pet, index) => (index === first ? replaced : pet.entryId === entry ? [] : [pet]))
  }

  compatibilityConfig(scope: string): Record<string, Record<string, unknown>> {
    const live = petCompatConfig(this.snapshot(scope).pets)
    const records = this.records(scope)

    return Object.fromEntries(
      Object.entries(live).map(([entry, value]) => {
        const raw = records.find(pet => pet.entryId === entry)?.legacyConfig ?? {}

        return [
          entry,
          {
            ...raw,
            ...value,
            animations: raw.animations ?? value.animations,
            memes: raw.memes ?? value.memes,
            memory: {
              ...record(raw.memory),
              ...value.memory,
              powercontext: { ...record(record(raw.memory).powercontext), ...value.memory.powercontext }
            }
          }
        ]
      })
    )
  }

  defaultMainConfig(scope: string): Record<string, unknown> {
    const main = this.records(scope).find(pet => pet.entryId === 'main')

    if (!main) {throw new PetConfigError('unknown-entry', 'Import a main pet pack first.')}
    const raw = main.importedConfig ?? {}
    const instances = Array.isArray(raw.pets) ? raw.pets : [{ id: main.legacyId ?? main.id, name: main.settings.name }]

    const pets = instances.map((value, index) => {
      const instance = record(value),
        position = record(instance.position)

      const base: VideoPet = {
        ...main,
        id: main.id + '-' + index,
        legacyId: String(instance.id ?? main.legacyId ?? main.id),
        clips: [],
        settings: settingsFor({})
      }

      const settings = settingsFor({
        ...petConfigSettings(raw, base),
        name: instance.name ?? instance.id ?? main.settings.name,
        width: instance.size,
        widthPercent: instance.sizePercent ?? 20,
        placement: DSH_PLACEMENT[instance.display as keyof typeof DSH_PLACEMENT] ?? 'both',
        fixed: instance.fixedEnabled,
        balanceEnabled: instance.balanceEnabled,
        workStatusEnabled: instance.workStatusEnabled,
        corner: position.corner,
        marginX: position.marginX,
        marginY: position.marginY,
        speech: {
          ...raw,
          whisperEnabled: instance.whisperEnabled,
          whisperPrompt: instance.whisperPrompt ?? raw.whisperPrompt,
          whisperIntervalSec: record(raw.eventsRefreshSec).whisper,
          sleepTalkIntervalSec: record(raw.eventsRefreshSec).sleepTalk,
          chatMemoryProvider: record(raw.memory).provider
        }
      })

      return { ...base, settings }
    })

    const normalized = petCompatConfig(pets).main

    return {
      ...raw,
      ...normalized,
      animations: raw.animations ?? normalized.animations,
      memory: {
        ...record(raw.memory),
        ...normalized.memory,
        powercontext: { ...record(record(raw.memory).powercontext), ...normalized.memory.powercontext }
      }
    }
  }

  resetMainConfig(scope: string): VideoPetSnapshot {
    return this.saveMainConfig(scope, this.defaultMainConfig(scope), true)
  }

  compatibilityMeta(scope: string): Record<string, unknown> {
    const directory = this.directory(scope)

    return {
      user: path.join(directory, 'pets.json'),
      default: path.join(directory, 'pets.json'),
      animations: directory,
      memes: directory,
      todos: path.join(directory, 'organizer.json'),
      profile: scope,
      format: 'hermes-video-pets-v1',
      storage: [{ key: 'userData', path: directory, exists: existsSync(directory) }],
      defaultsSource: 'importedConfig in pets.json'
    }
  }

  saveMainConfig(scope: string, raw: unknown, reset = false): VideoPetSnapshot {
    const existing = this.compatibilityConfig(scope).main

    if (!existing) {throw new PetConfigError('unknown-entry', 'Import a main pet pack first.')}
    const config = petUserConfig(raw, reset ? record(raw) : existing)
    const replaced = this.replacedInstances(scope, 'main', config.pets, normalizeVideoPetSpeech(config).whisperPrompt)

    const updated = replaced.map(pet => {
      const own = pet.entryId === 'main' ? config : (pet.legacyConfig ?? this.compatibilityConfig(scope)[pet.entryId!])
      const effective = pet.entryId === 'main' ? config : petEffectiveConfig(config, own)

      return {
        ...pet,
        ...(pet.entryId === 'main' ? { legacyConfig: config } : {}),
        ...(effective.animations
          ? videoPetAnimations(effective, new Map(pet.clips.map(clip => [clip.name, clip.id])))
          : {}),
        settings: settingsFor({
          ...petConfigSettings(effective, { ...pet, clips: [] } as VideoPet),
          ...(pet.entryId==='main'?instanceMenu(config,pet.legacyId??pet.id):{})
        },pet.settings),
        idleWeight: numbers(record(effective.animationWeights).idle, pet.idleWeight ?? 10, 0, 100),
        turnWeight: numbers(record(effective.animationWeights).turn, pet.turnWeight ?? 5, 0, 100),
        moveWeight: numbers(record(effective.animationWeights).move, pet.moveWeight ?? 5, 0, 100)
      }
    })

    return this.save(scope, updated)
  }

  update(scope: string, id: string, patch: unknown): VideoPetSnapshot {
    const value = record(patch),
      preferences = { ...videoPetWorkPreferencePatch(value), ...videoPetTrayPreferencePatch(value) }

    const pets = this.records(scope)
    const target = pets.find(pet => pet.id === id)

    if (!target) {throw Error('Video pet not found.')}
    const updated = settingsFor(value, target.settings)

    return this.save(
      scope,
      pets.map(pet => ({
        ...pet,
        ...(pet.entryId === 'main' ? { legacyConfig: { ...pet.legacyConfig, ...preferences } } : {}),
        settings: pet === target ? updated : settingsFor(videoPetSharedPatch(target,updated,pet),pet.settings)
      }))
    )
  }

  setChatSession(scope: string, id: string, chatSessionId: unknown): VideoPetSnapshot {
    if (typeof chatSessionId !== 'string' || !chatSessionId || chatSessionId.length > 256) {
      throw new Error('Invalid video pet chat session.')
    }

    return this.change(scope, id, pet => ({ ...pet, chatSessionId }))
  }

  position(scope: string, id: string, desktopPosition: VideoPetPoint, desktopOffscreen: boolean): VideoPetSnapshot {
    return this.change(scope, id, pet => ({ ...pet, desktopPosition, desktopOffscreen }))
  }

  recall(scope: string, id: string): VideoPetSnapshot {
    return this.change(scope, id, pet => {
      const placement =
        pet.settings.placement === 'app'
          ? 'both'
          : pet.settings.placement === 'hidden'
            ? 'desktop'
            : pet.settings.placement

      return {
        ...pet,
        settings: { ...pet.settings, placement },
        desktopPosition: undefined,
        desktopOffscreen: undefined
      }
    })
  }

  duplicate(scope: string, id: string, name: unknown): VideoPetSnapshot {
    const pets = this.records(scope)
    const source = pets.find(pet => pet.id === id)

    if (!source) {
      throw new Error('Video pet not found.')
    }

    const {
      assetId,
      clips,
      cues,
      bodyWidthRatio,
      sleepProfiles,
      actionGroups,
      eventActionGroups,
      idleWeight,
      turnWeight
    } = source

    const copy: StoredPet = {
      id: randomUUID(),
      bundledRole: source.bundledRole,
      assetId,
      settings: settingsFor({ name }, source.settings),
      clips,
      cues,
      bodyWidthRatio,
      sleepProfiles,
      actionGroups,
      eventActionGroups,
      idleWeight,
      turnWeight,
      feeding: source.feeding,
      balanceActions: source.balanceActions,
      moveWeight: source.moveWeight,
      walkOptions: source.walkOptions,
      images: source.images,
      entryId: source.entryId,
      resources: source.resources,
      legacyConfig: source.legacyConfig,
      importedConfig: source.importedConfig,
      entryPrompt: source.entryPrompt
    }

    return this.save(scope, [...pets, copy])
  }

  remove(scope: string, id: string): VideoPetSnapshot {
    return this.save(
      scope,
      this.records(scope).filter(pet => pet.id !== id)
    )
  }

  private change(scope: string, id: string, fn: (pet: StoredPet) => StoredPet): VideoPetSnapshot {
    const pets = this.records(scope)
    const index = pets.findIndex(pet => pet.id === id)

    if (index < 0) {
      throw new Error('Video pet not found.')
    }

    const next = [...pets]
    next[index] = fn(pets[index])

    return this.save(scope, next)
  }
}
