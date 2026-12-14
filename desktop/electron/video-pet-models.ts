export interface PetModelCatalog {
  provider?: string
  providers: { id: string; name: string; models: { id: string; name: string }[] }[]
}
/** Keep names and model ids only; provider credentials and endpoint metadata stay in Hermes. */
export function petModelCatalog(value: unknown): PetModelCatalog {
  const rows = value && typeof value === 'object' ? (value as { providers?: unknown }).providers : undefined
  if (!Array.isArray(rows)) throw Error('Invalid model catalog.')
  const providers = rows
    .filter(row => row && typeof row.slug === 'string' && row.slug)
    .map(row => ({
      id: row.slug as string,
      name: typeof row.name === 'string' && row.name ? row.name : (row.slug as string),
      models: (Array.isArray(row.models) ? row.models : [])
        .filter((id: unknown): id is string => typeof id === 'string' && !!id)
        .map((id: string) => ({ id, name: id }))
    }))
  const provider = (value as { provider?: unknown }).provider
  return { providers, ...(validName(provider, 256) ? { provider } : {}) }
}
function validName(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= max
}
function validModel(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const item = value as { id?: unknown; name?: unknown }
  return validName(item.id, 1024) && validName(item.name, 1024)
}
function validProvider(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false
  const item = value as { id?: unknown; name?: unknown; models?: unknown }
  return (
    validName(item.id, 256) &&
    validName(item.name, 256) &&
    Array.isArray(item.models) &&
    item.models.length <= 50000 &&
    item.models.every(validModel)
  )
}
export function isPetModelCatalog(value: unknown): value is PetModelCatalog {
  if (!value || typeof value !== 'object') return false
  const providers = (value as PetModelCatalog).providers
  const provider = (value as PetModelCatalog).provider
  return (
    (provider === undefined || validName(provider, 256)) &&
    Array.isArray(providers) &&
    providers.length <= 1000 &&
    providers.every(validProvider)
  )
}
