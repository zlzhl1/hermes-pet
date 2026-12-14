import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import path from 'node:path'

interface SecretCodec {
  encrypt: (secret: string) => unknown
  decrypt: (envelope: unknown) => string
}
/** Only reference names cross the renderer boundary; values use the existing desktop secret policy. */
export class PetCredentials {
  constructor(
    private readonly root: string,
    private readonly codec: SecretCodec
  ) {}
  private file(scope: string): string {
    if (!scope || scope.length > 2000) throw Error('Invalid pet profile scope.')
    return path.join(this.root, createHash('sha256').update(scope).digest('hex') + '.json')
  }
  private read(scope: string): Record<string, unknown> {
    const file = this.file(scope)
    if (!existsSync(file)) return Object.create(null) as Record<string, unknown>
    const data: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid pet credential store.')
    return data as Record<string, unknown>
  }
  references(scope: string): string[] {
    return Object.keys(this.read(scope)).sort()
  }
  resolve(scope: string, reference: string): string | undefined {
    const data = this.read(scope)
    return Object.hasOwn(data, reference) ? this.codec.decrypt(data[reference]) || undefined : undefined
  }
  set(scope: string, reference: string, secret: string): string[] {
    if (
      typeof reference !== 'string' ||
      !/^[A-Za-z_][A-Za-z0-9_.:-]{0,127}$/.test(reference) ||
      reference === '__proto__'
    )
      throw Error('Invalid credential reference.')
    if (typeof secret !== 'string' || secret.length > 16000) throw Error('Invalid credential value.')
    const data = this.read(scope)
    const value = secret.trim()
    if (value) data[reference] = this.codec.encrypt(value)
    else delete data[reference]
    if (Object.keys(data).length > 128) throw Error('Too many pet credentials.')
    mkdirSync(this.root, { recursive: true })
    const file = this.file(scope),
      temporary = file + '.' + randomUUID() + '.tmp'
    try {
      writeFileSync(temporary, JSON.stringify(data), { encoding: 'utf8', mode: 0o600, flag: 'wx' })
      renameSync(temporary, file)
    } finally {
      if (existsSync(temporary)) unlinkSync(temporary)
    }
    return Object.keys(data).sort()
  }
}
