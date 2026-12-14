export interface SavedPetClientExtension {
  id: string
  name: string
  source: string
  config: Record<string, unknown>
}
function key(scope: string): string {
  return JSON.stringify(['hermes.video-pet.client-extensions', scope])
}
function validate(value: unknown): SavedPetClientExtension[] {
  if (!Array.isArray(value)) throw Error('Invalid saved page extensions.')
  const ids = new Set<string>()
  for (const item of value) {
    if (
      !item ||
      typeof item.id !== 'string' ||
      !item.id ||
      ids.has(item.id) ||
      typeof item.name !== 'string' ||
      typeof item.source !== 'string' ||
      item.source.length > 1024 * 1024 ||
      !item.config ||
      typeof item.config !== 'object' ||
      Array.isArray(item.config)
    )
      throw Error('Invalid saved page extension.')
    ids.add(item.id)
  }
  return value
}
export function readPetClientExtensions(
  scope: string,
  storage: Pick<Storage, 'getItem'> = localStorage
): SavedPetClientExtension[] {
  const value = storage.getItem(key(scope))
  return value === null ? [] : validate(JSON.parse(value))
}
export function writePetClientExtensions(
  scope: string,
  value: SavedPetClientExtension[],
  storage: Pick<Storage, 'setItem'> = localStorage
): void {
  storage.setItem(key(scope), JSON.stringify(validate(value)))
}
