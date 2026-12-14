import { petBalanceLayouts, petBalanceNodeText } from './video-pet-balance-layout'
export interface PetBalanceResult {
  ok: boolean
  provider: string
  shape?: 'windows' | 'money' | 'points' | 'custom'
  data?: Record<string, unknown>
  reason?: string
  message?: string
}
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
const clamp = (value: number) => Math.max(0, Math.min(100, value))
const decimal = (value: unknown) =>
  typeof value === 'string' && value.trim() && Number.isFinite(Number(value)) ? Number(value) : undefined

/** Keep upstream decimal strings intact; only the animation uses a derived percentage. */
export function petBalancePresentation(result: PetBalanceResult): { text: string; percent?: number; tier?: number } {
  if (!result.ok)
    return {
      text:
        result.message ||
        ({
          unsupported: 'This provider has no balance service.',
          'credential-missing': 'Balance credentials are not configured.',
          'fetch-error': 'Balance is temporarily unavailable.'
        }[result.reason ?? ''] ??
          'Balance is unavailable.')
    }
  const data = record(result.data)
  let text = '',
    percent: number | undefined
  if (result.shape === 'points') {
    if (decimal(data.total) === undefined || typeof data.unit !== 'string') throw Error('Invalid points balance.')
    text = data.total + ' ' + data.unit
    const full = decimal(data.full)
    if (full !== undefined && full > 0) percent = clamp(100 - (Number(data.total) / full) * 100)
  } else if (result.shape === 'money') {
    if (!Array.isArray(data.wallets) || !data.wallets.length) throw Error('Invalid money balance.')
    let remaining = 0,
      hasBasis = false
    text = data.wallets
      .map(value => {
        const wallet = record(value),
          total = decimal(wallet.total),
          full = decimal(wallet.fullBalance)
        if (total === undefined || typeof wallet.currency !== 'string') throw Error('Invalid money wallet.')
        if (full !== undefined && full > 0) {
          remaining += total / full
          hasBasis = true
        }
        return wallet.currency + ' ' + wallet.total
      })
      .join(' · ')
    if (hasBasis) percent = clamp(100 - remaining * 100)
  } else if (result.shape === 'windows') {
    if (typeof data.monthly !== 'number' || !Number.isFinite(data.monthly)) throw Error('Invalid quota balance.')
    const windows = ['rolling', 'weekly', 'monthly'].filter(key => data[key] !== undefined)
    for (const key of windows)
      if (typeof data[key] !== 'number' || !Number.isFinite(data[key])) throw Error('Invalid quota window.')
    percent = clamp(Math.max(...windows.map(key => Number(data[key]))))
    text = windows
      .map(
        key =>
          (key === 'rolling' && typeof data.rollingLabel === 'string' ? data.rollingLabel : key) +
          ': ' +
          clamp(Number(data[key])) +
          '%'
      )
      .join(' · ')
  } else if (result.shape === 'custom') {
    text = petBalanceNodeText(petBalanceLayouts(data)[0]) || '余额 / Balance'
    if (typeof data.percent === 'number' && Number.isFinite(data.percent)) percent = clamp(data.percent)
  } else throw Error('Unknown balance shape.')
  return {
    text: text.slice(0, 4000),
    percent,
    tier: percent === undefined ? undefined : percent === 100 ? 5 : Math.min(4, Math.floor(percent / 20))
  }
}

export function petBalanceResult(value: unknown, provider: string): PetBalanceResult {
  const raw = record(value)
  if (raw.ok !== true || raw.provider !== provider) throw Error('Invalid balance provider response.')
  const result = { ok: true, provider, shape: raw.shape, data: raw.data } as PetBalanceResult
  petBalancePresentation(result)
  if (result.shape === 'custom')
    result.data = { views: petBalanceLayouts(record(result.data)), percent: result.data?.percent }
  return structuredClone(result)
}
