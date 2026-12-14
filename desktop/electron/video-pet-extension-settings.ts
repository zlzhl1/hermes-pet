import path from 'node:path'
export interface PetSavedExtension {
  id: string
  file: string
  config: Record<string, unknown>
}
export interface PetCompatibilitySettings {
  enabled: boolean
  port: number
  extensions: PetSavedExtension[]
}
function validExtension(value: PetSavedExtension): boolean {
  return (
    !!value &&
    typeof value.id === 'string' &&
    !!value.id &&
    typeof value.file === 'string' &&
    path.isAbsolute(value.file) &&
    ['.js', '.mjs', '.cjs'].includes(path.extname(value.file).toLowerCase()) &&
    !!value.config &&
    typeof value.config === 'object' &&
    !Array.isArray(value.config)
  )
}
export function petCompatibilitySettings(value: unknown): PetCompatibilitySettings {
  if (value === undefined) return { enabled: false, port: 7340, extensions: [] }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid pet API settings.')
  const settings = value as PetCompatibilitySettings
  if (
    typeof settings.enabled !== 'boolean' ||
    !Number.isInteger(settings.port) ||
    settings.port < 0 ||
    settings.port > 65535 ||
    !Array.isArray(settings.extensions)
  )
    throw Error('Invalid pet API settings.')
  const ids = new Set<string>()
  for (const extension of settings.extensions) {
    if (!validExtension(extension) || ids.has(extension.id)) throw Error('Invalid saved Cordis extension.')
    ids.add(extension.id)
  }
  return structuredClone(settings)
}
