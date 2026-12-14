import { existsSync, readdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
/** Re-encode every profile when the shared desktop encryption preference changes. */
export function rewritePetCredentials(
  root: string,
  shouldRewrite: (secret: unknown) => boolean,
  reencode: (secret: unknown) => unknown
): boolean {
  if (!existsSync(root)) return false
  const prepared = readdirSync(root)
    .filter(name => /^[a-f0-9]{64}\.json$/.test(name))
    .flatMap(name => {
      const file = path.join(root, name)
      const store: unknown = JSON.parse(readFileSync(file, 'utf8'))
      if (!store || typeof store !== 'object' || Array.isArray(store)) throw Error('Invalid pet credential store.')
      const entries = Object.entries(store)
      if (!entries.some(([, value]) => shouldRewrite(value))) return []
      return [
        {
          file,
          text: JSON.stringify(
            Object.fromEntries(entries.map(([key, value]) => [key, shouldRewrite(value) ? reencode(value) : value]))
          )
        }
      ]
    })
  // Resolve every value before writing: a locked keychain must not partly convert pet profiles.
  for (const { file, text } of prepared) {
    const temporary = file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temporary, text, { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      renameSync(temporary, file)
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary)
    }
  }
  return prepared.length > 0
}
