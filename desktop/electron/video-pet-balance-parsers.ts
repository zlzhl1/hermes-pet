import type { PetBalanceResult } from './video-pet-balance'
export const balanceObject = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
export function balanceNumber(value: unknown): number {
  if (value === undefined || value === null || value === '' || !Number.isFinite(Number(value)))
    throw Error('Invalid balance number.')
  return Number(value)
}
export function balanceText(value: unknown): string {
  if (typeof value !== 'string' || !value) throw Error('Invalid balance text.')
  return value
}
function looseNumber(value: unknown): number | undefined {
  return value === undefined || value === null || value === '' || !Number.isFinite(Number(value))
    ? undefined
    : Number(value)
}
function pricingTier(): 'idle' | 'peak' {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Shanghai',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23'
  }).formatToParts(new Date())
  const weekday = parts.find(part => part.type === 'weekday')?.value
  const hour = Number(parts.find(part => part.type === 'hour')?.value)
  return weekday !== 'Sat' && weekday !== 'Sun' && ((hour >= 9 && hour < 12) || (hour >= 14 && hour < 18))
    ? 'peak'
    : 'idle'
}
function basis(currency: string) {
  return ({ CNY: '20', USD: '5' } as Record<string, string>)[currency]
}
export function parseDeepseekBalance(value: unknown, provider: string): PetBalanceResult {
  const items = balanceObject(value).balance_infos
  if (!Array.isArray(items) || !items.length) throw Error('Missing balance wallets.')
  const wallets = items.map(value => {
    const wallet = balanceObject(value),
      currency = balanceText(wallet.currency),
      fullBalance = basis(currency)
    return {
      currency,
      total: balanceText(wallet.total_balance),
      granted: balanceText(wallet.granted_balance),
      toppedUp: balanceText(wallet.topped_up_balance),
      ...(fullBalance ? { fullBalance } : {})
    }
  })
  return { ok: true, provider, shape: 'money', data: { wallets, tier: pricingTier() } }
}
export function parseOpenCodeBalance(value: unknown, provider: string): PetBalanceResult {
  const usage = balanceObject(balanceObject(value).usage)
  const data: Record<string, unknown> = { rollingCapUsd: 12, weeklyCapUsd: 30, monthlyCapUsd: 60, rollingLabel: '5h' }
  for (const key of ['rolling', 'weekly', 'monthly']) {
    const window = balanceObject(usage[key])
    data[key] = balanceNumber(window.percent)
    data[key + 'ResetsAt'] = balanceText(window.resetsAt)
  }
  return { ok: true, provider, shape: 'windows', data }
}
function reset(value: unknown): string | undefined {
  if (typeof value === 'string') return value || undefined
  const number = looseNumber(value)
  if (number === undefined || number <= 0) return
  const date = new Date(number < 1e12 ? number * 1000 : number)
  return Number.isNaN(date.getTime()) ? undefined : date.toISOString()
}
function windowUsage(value: unknown): { percent: number; cap: number; resetsAt?: string } | undefined {
  const window = balanceObject(value),
    used = looseNumber(window.used),
    cap = looseNumber(window.cap)
  if (used === undefined || cap === undefined || cap <= 0) return
  return { percent: Math.max(0, (used / cap) * 100), cap, resetsAt: reset(window.resetAt) }
}
export function parseCommandCodeBalance(
  creditsValue: unknown,
  subscriptionValue: unknown,
  summaryValue: unknown,
  provider: string
): PetBalanceResult {
  const root = balanceObject(creditsValue),
    credits = balanceObject(root.credits),
    summary = balanceObject(summaryValue)
  const amounts = [credits.monthlyCredits, credits.purchasedCredits, credits.freeCredits].map(looseNumber)
  if (amounts.every(value => value === undefined)) throw Error('Missing account credits.')
  const remaining = amounts.reduce<number>((sum, value) => sum + Math.max(0, value ?? 0), 0)
  const spent = Math.max(0, balanceNumber(summary.totalCost)),
    pool = spent + remaining
  const data: Record<string, unknown> = {
    monthly: pool > 0 ? (spent / pool) * 100 : 0,
    ...(pool > 0 ? { monthlyCapUsd: pool } : {})
  }
  const usage = Object.fromEntries(
    Object.entries({
      totalTokens: 'totalTokens',
      inputTokens: 'totalTokensIn',
      outputTokens: 'totalTokensOut',
      requests: 'totalCount',
      spentUsd: 'totalCost'
    }).map(([name, key]) => [name, looseNumber(summary[key])])
  )
  if (Object.values(usage).every(value => value !== undefined)) data.usage = usage
  const period = balanceObject(balanceObject(subscriptionValue).data).currentPeriodEnd
  if (typeof period === 'string' && period) data.monthlyResetsAt = period
  const limits = balanceObject(root.windowLimits ?? credits.windowLimits)
  if (limits.limited === true)
    for (const [name, key] of [
      ['rolling', 'fiveHour'],
      ['weekly', 'weekly']
    ]) {
      const window = windowUsage(limits[key])
      if (!window) continue
      data[name] = window.percent
      data[name + 'CapUsd'] = window.cap
      if (window.resetsAt) data[name + 'ResetsAt'] = window.resetsAt
      if (name === 'rolling') data.rollingLabel = '5h'
    }
  return { ok: true, provider, shape: 'windows', data }
}
function sumWallets(values: unknown, defaultCurrency: boolean): Map<string, number> {
  const totals = new Map<string, number>()
  for (const value of Array.isArray(values) ? values : []) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) continue
    const wallet = balanceObject(value),
      currency = typeof wallet.currency === 'string' && wallet.currency ? wallet.currency : defaultCurrency ? 'CNY' : ''
    if (!currency) continue
    const amount = balanceNumber(balanceText(wallet.balance))
    totals.set(currency, (totals.get(currency) ?? 0) + Math.round(Number(amount.toFixed(2)) * 100))
  }
  return totals
}
export function parseDeepseekAccount(value: unknown, provider: string): PetBalanceResult {
  const snapshot = balanceObject(value)
  if (snapshot.status !== 'ready') throw Error('Account balance is unavailable.')
  const topped = sumWallets(snapshot.value, true),
    granted = sumWallets(snapshot.bonusWallets, false)
  if (!topped.size) throw Error('Account has no top-up wallets.')
  const currencies = new Set([...topped.keys(), ...granted.keys()])
  const wallets = [...currencies].map(currency => {
    const paid = topped.get(currency) ?? 0,
      bonus = granted.get(currency) ?? 0,
      fullBalance = basis(currency)
    return {
      currency,
      total: ((paid + bonus) / 100).toFixed(2),
      granted: (bonus / 100).toFixed(2),
      toppedUp: (paid / 100).toFixed(2),
      ...(fullBalance ? { fullBalance } : {})
    }
  })
  return { ok: true, provider, shape: 'money', data: { wallets, tier: pricingTier() } }
}
