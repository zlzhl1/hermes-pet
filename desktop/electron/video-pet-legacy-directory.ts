import { stageLegacyPetImport } from './video-pet-legacy-transaction'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { readdir } from 'node:fs/promises'
import path from 'node:path'
import { parseVideoPetJsonc, readVideoPetPack, type VideoPetLibrary } from './video-pet-library'
import { petEffectiveConfig, petUserConfig } from './video-pet-config-global'
import { validPetConfigId } from './video-pet-config'
import { mergeVideoPetOrganizer } from './video-pet-organizer-import'
import { applyLegacyPetHistory, scanLegacyPetHistory } from './video-pet-legacy-import'

type Config = Record<string, unknown>
interface SourceFile {
  file: string
  hash: string
}
interface LegacyPack {
  entry: string
  file: string
  config: Config
  own: Config
  kept: boolean
}
export interface LegacyDirectoryPlan {
  directory: string
  scope: string
  before: string
  files: SourceFile[]
  main?: Config
  mainHash?: string
  packs: LegacyPack[]
  organizer: unknown[]
  history: boolean
  issues: string[]
}
function hash(value: string | Buffer) {
  return createHash('sha256').update(value).digest('hex')
}
function object(value: unknown): Config {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Expected a configuration object')
  return value as Config
}
function read(file: string, files: SourceFile[]): Config {
  if (statSync(file).size > 16 * 1024 * 1024) throw Error('Configuration exceeds 16 MiB')
  const bytes = readFileSync(file)
  const value = object(parseVideoPetJsonc(bytes.toString('utf8')))
  files.push({ file, hash: hash(bytes) })
  return value
}
function mergedConfig(base: Config, overlay: Config): Config {
  const defaults = Array.isArray(base.pets) ? object(base.pets[0]) : {}
  const pets = Array.isArray(overlay.pets) && overlay.pets.length ? overlay.pets : base.pets
  const merged = {
    ...base,
    ...overlay,
    pets: Array.isArray(pets)
      ? pets.map(value => {
          const own = object(value)
          return {
            ...defaults,
            ...own,
            position: { ...object(defaults.position ?? {}), ...object(own.position ?? {}) }
          }
        })
      : pets
  }
  return { ...merged, ...petUserConfig(merged, merged) }
}
function destinationHash(library: VideoPetLibrary, scope: string) {
  return hash(
    JSON.stringify([
      library.snapshot(scope),
      library.compatibilityConfig(scope),
      library.organizer(scope),
      library.chatMemory(scope),
      library.legacyImportReceipts(scope)
    ])
  )
}
/** Read only. The user chooses an old data directory; source files are never renamed or rewritten. */
export async function scanLegacyPetDirectory(
  directory: string,
  library: VideoPetLibrary,
  scope: string
): Promise<LegacyDirectoryPlan> {
  const nested = path.join(directory, 'dsh-pet')
  const root = existsSync(nested) && statSync(nested).isDirectory() ? nested : directory
  const base = library.defaultMainConfig(scope)
  const plan: LegacyDirectoryPlan = {
    directory: root,
    scope,
    before: destinationHash(library, scope),
    files: [],
    packs: [],
    organizer: [],
    history: false,
    issues: []
  }
  const mainFile = ['main-config.jsonc', 'main-config.json'].map(name => path.join(root, name)).find(existsSync)
  let main = library.compatibilityConfig(scope).main
  if (mainFile) {
    try {
      const raw = read(mainFile, plan.files)
      main = mergedConfig(base, raw)
      const mainHash = hash(JSON.stringify(main))
      if (!library.legacyImportReceipts(scope).includes(mainHash)) {
        plan.main = main
        plan.mainHash = mainHash
      }
    } catch (error) {
      plan.issues.push(path.basename(mainFile) + ': ' + String(error))
    }
  }
  const folder = path.join(root, 'pet')
  const names = existsSync(folder)
    ? (await readdir(folder, { withFileTypes: true }))
        .filter(item => item.isFile() && /-config\.jsonc?$/.test(item.name))
        .map(item => item.name)
        .sort()
    : []
  const seen = new Set<string>()
  // JSONC wins if both legacy file names exist, matching the main configuration migration.
  for (const name of names.sort(
    (a, b) => Number(b.endsWith('.jsonc')) - Number(a.endsWith('.jsonc')) || a.localeCompare(b)
  )) {
    const entry = name.replace(/-config\.jsonc?$/, '')
    if (seen.has(entry)) continue
    seen.add(entry)
    const file = path.join(folder, name)
    try {
      if (!validPetConfigId(entry) || entry === 'main') throw Error('Invalid or reserved pet entry name')
      const own = read(file, plan.files)
      const config = mergedConfig({ ...base, ...petEffectiveConfig(main, {}) }, own)
      await readVideoPetPack(file, config)
      const kept = library.snapshot(scope).pets.some(pet => pet.entryId === entry)
      plan.packs.push({ entry, file, config, own, kept })
    } catch (error) {
      plan.issues.push(name + ': ' + String(error))
    }
  }
  for (const name of ['todos.json', 'notes.json']) {
    const file = path.join(root, name)
    if (!existsSync(file)) continue
    try {
      const value = read(file, plan.files)
      mergeVideoPetOrganizer(library.organizer(scope), [...plan.organizer, value])
      plan.organizer.push(value)
    } catch (error) {
      plan.issues.push(name + ': ' + String(error))
    }
  }
  const historyFile = path.join(root, 'memory.json')
  if (existsSync(historyFile)) {
    try {
      read(historyFile, plan.files)
      plan.history = true
    } catch (error) {
      plan.issues.push('memory.json: ' + String(error))
    }
  }
  if (!mainFile && !names.length && !plan.organizer.length && !plan.history)
    throw Error('This directory has no dsh-pet configuration or data')
  return plan
}
export async function applyLegacyPetDirectory(
  plan: LegacyDirectoryPlan,
  library: VideoPetLibrary,
  dimensions: (bytes: Buffer) => { width: number; height: number },
  checkScope: () => void
) {
  checkScope()
  if (destinationHash(library, plan.scope) !== plan.before)
    throw Error('Pet data changed during preview; preview the import again')
  for (const source of plan.files)
    if (hash(readFileSync(source.file)) !== source.hash)
      throw Error('Source changed during preview: ' + path.basename(source.file))
  return stageLegacyPetImport(
    library,
    plan.scope,
    async staged => {
      const library = staged
      if (plan.main) library.saveMainConfig(plan.scope, plan.main, true)
      let imported = 0
      for (const pack of plan.packs) {
        checkScope()
        if (pack.kept) continue
        await library.importPack(plan.scope, pack.file, { config: pack.config, own: pack.own, entryId: pack.entry })
        imported++
      }
      checkScope()
      const organizer = library.importOrganizer(plan.scope, plan.organizer)
      const history = plan.history
        ? applyLegacyPetHistory(
            await scanLegacyPetHistory(
              plan.directory,
              library.snapshot(plan.scope).pets,
              library.chatMemory(plan.scope)
            ),
            {
              memory: () => library.chatMemory(plan.scope),
              dimensions,
              backup: () => '',
              saveImage: image => library.saveChatImage(plan.scope, image),
              saveMemory: memory => library.saveChatMemory(plan.scope, memory)
            }
          )
        : null
      checkScope()
      if (plan.mainHash) library.saveLegacyImportReceipt(plan.scope, plan.mainHash)
      return {
        packs: imported,
        kept: plan.packs.length - imported,
        main: !!plan.main,
        organizer,
        history,
        issues: plan.issues
      }
    },
    () => {
      checkScope()
      if (destinationHash(library, plan.scope) !== plan.before)
        throw Error('Pet data changed during import; preview it again')
      for (const source of plan.files)
        if (hash(readFileSync(source.file)) !== source.hash)
          throw Error('Source changed during import: ' + path.basename(source.file))
    }
  )
}
