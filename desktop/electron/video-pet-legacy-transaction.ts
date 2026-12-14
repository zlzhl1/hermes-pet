import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, unlinkSync } from 'node:fs'
import { mkdtemp } from 'node:fs/promises'
import path from 'node:path'
import { VideoPetLibrary } from './video-pet-library'
const metadata = ['pets.json', 'organizer.json', 'chat.json', 'legacy-imports.json']
function copyMetadata(source: string, target: string) {
  mkdirSync(target, { recursive: true })
  for (const name of metadata)
    if (existsSync(path.join(source, name))) copyFileSync(path.join(source, name), path.join(target, name))
}
function removeOwned(directory: string, parent: string) {
  if (path.dirname(path.resolve(directory)) !== path.resolve(parent)) throw Error('Invalid migration cleanup directory')
  rmSync(directory, { recursive: true, force: true })
}
/** Large video copies happen in an isolated library. Commit metadata in one synchronous turn after rechecking the live profile. */
export async function stageLegacyPetImport<T>(
  library: VideoPetLibrary,
  scope: string,
  prepare: (staged: VideoPetLibrary) => Promise<T>,
  check: () => void
): Promise<T & { backup: string }> {
  const destination = library.legacyImportDirectory(scope)
  const parent = path.dirname(destination)
  mkdirSync(parent, { recursive: true })
  const root = await mkdtemp(path.join(parent, '.pet-import-'))
  const staged = new VideoPetLibrary(root)
  const source = staged.legacyImportDirectory(scope)
  try {
    copyMetadata(destination, source)
    const result = await prepare(staged)
    check()
    const backup = path.join(destination, 'before-directory-import-' + randomUUID())
    copyMetadata(destination, backup)
    const moved: string[] = []
    try {
      for (const entry of readdirSync(source, { withFileTypes: true })) {
        if (entry.isSymbolicLink()) throw Error('Migration staging contains a link')
        const from = path.join(source, entry.name),
          to = path.join(destination, entry.name)
        if (entry.isDirectory() && /^[a-f0-9-]{36}$/.test(entry.name)) {
          if (existsSync(to)) throw Error('Migration asset identity collision')
          renameSync(from, to)
          moved.push(to)
        } else if (entry.isDirectory() && entry.name === 'chat-images') {
          mkdirSync(to, { recursive: true })
          for (const name of readdirSync(from)) {
            if (!/^[a-f0-9]{64}$/.test(name)) throw Error('Invalid migrated image name')
            const target = path.join(to, name)
            if (existsSync(target)) {
              if (!readFileSync(target).equals(readFileSync(path.join(from, name))))
                throw Error('Existing image content is inconsistent')
            } else {
              renameSync(path.join(from, name), target)
              moved.push(target)
            }
          }
        }
      }
      for (const name of metadata)
        if (existsSync(path.join(source, name))) renameSync(path.join(source, name), path.join(destination, name))
      library.reloadLegacyImport(scope)
      return { ...result, backup }
    } catch (error) {
      for (const name of metadata) {
        const target = path.join(destination, name),
          saved = path.join(backup, name)
        if (existsSync(saved)) copyFileSync(saved, target)
        else if (existsSync(target)) unlinkSync(target)
      }
      for (const file of moved) {
        const relative = path.relative(destination, file)
        if (!relative || relative.startsWith('..') || path.isAbsolute(relative))
          throw Error('Invalid migration rollback path')
        rmSync(file, { recursive: true, force: true })
      }
      library.reloadLegacyImport(scope)
      throw error
    }
  } finally {
    removeOwned(root, parent)
  }
}
