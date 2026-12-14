import { petBalancePresentation, type PetBalanceResult } from './video-pet-balance'
import type { PetBalanceNode } from './video-pet-balance-layout'
const line = (text: string): PetBalanceNode => ({ tag: 'div', text })
const page = (children: PetBalanceNode[]): PetBalanceNode => ({ tag: 'div', children })
const record = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined)
function resetText(value: unknown, now: number): string {
  if (typeof value !== 'string' && typeof value !== 'number') return ''
  const timestamp = typeof value === 'number' ? (value < 1e12 ? value * 1000 : value) : Date.parse(value)
  if (!Number.isFinite(timestamp)) return ''
  const seconds = Math.max(0, Math.ceil((timestamp - now) / 1000))
  const hours = Math.floor(seconds / 3600),
    minutes = Math.floor((seconds % 3600) / 60)
  return hours + 'h ' + minutes + 'm ' + (seconds % 60) + 's'
}
/** Presentation pages retain decimal strings; only quota bars use rounded percentages. */
export function petBalancePages(result: PetBalanceResult, now = Date.now()): PetBalanceNode[] {
  const fallback = petBalancePresentation(result)
  if (!result.ok) return [line(fallback.text)]
  const data = record(result.data)
  const pages: PetBalanceNode[] = []
  if (result.shape === 'money') {
    const wallets = data.wallets as Record<string, unknown>[]
    pages.push(page(wallets.map(wallet => line(wallet.currency + ' ' + wallet.total))))
    const details = wallets.flatMap(wallet => [
      ...(typeof wallet.toppedUp === 'string' ? [line(wallet.currency + ' 充值 / Paid: ' + wallet.toppedUp)] : []),
      ...(typeof wallet.granted === 'string' ? [line(wallet.currency + ' 赠送 / Bonus: ' + wallet.granted)] : [])
    ])
    if (details.length) pages.push(page(details))
  } else if (result.shape === 'windows') {
    const names: Record<string, string> = {
      rolling: String(data.rollingLabel ?? '5h'),
      weekly: '周 / Week',
      monthly: '月 / Month'
    }
    const keys = ['rolling', 'weekly', 'monthly'].filter(key => num(data[key]) !== undefined)
    pages.push(
      page(
        keys.map(key => ({
          tag: 'div',
          children: [
            line(names[key] + ': ' + Math.min(100, Math.max(0, data[key] as number)) + '%'),
            {
              tag: 'div',
              style: { backgroundColor: '#ddd', height: '4px', borderRadius: '3px' },
              children: [
                {
                  tag: 'div',
                  style: {
                    width: Math.min(100, Math.max(0, data[key] as number)) + '%',
                    height: '4px',
                    backgroundColor: '#6b8eeb',
                    borderRadius: '3px'
                  }
                }
              ]
            }
          ]
        }))
      )
    )
    const details = keys.flatMap(key => {
      const cap = num(data[key + 'CapUsd']),
        reset = resetText(data[key + 'ResetsAt'], now)
      return [
        ...(cap === undefined ? [] : [line(names[key] + ' 额度 / Limit: $' + cap)]),
        ...(reset ? [line(names[key] + ' 重置 / Reset: ' + reset)] : [])
      ]
    })
    if (details.length) pages.push(page(details))
  } else pages.push(line(fallback.text))
  const usage = record(data.usage)
  if (
    ['totalTokens', 'inputTokens', 'outputTokens', 'requests', 'spentUsd'].every(key => num(usage[key]) !== undefined)
  )
    pages.push(
      page([
        line('Tokens: ' + usage.totalTokens),
        line('输入 / In: ' + usage.inputTokens),
        line('输出 / Out: ' + usage.outputTokens),
        line('请求 / Requests: ' + usage.requests),
        line('消费 / Spent: $' + usage.spentUsd)
      ])
    )
  return pages
}
