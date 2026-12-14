import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { expect, test, vi } from 'vitest'
import { PetBalanceHttp } from './video-pet-balance-http'
import { petBuiltinBalances } from './video-pet-balance-builtins'
import { VideoPetProviders } from './video-pet-providers'
test('built-in balance adapters preserve real HTTP paths, credentials, currencies, windows and account totals', async () => {
  const requests: { url: string; authorization?: string }[] = []
  const server = createServer((request, response) => {
    const url = request.url!
    requests.push({ url, authorization: request.headers.authorization })
    const data: Record<string, unknown> = {
      '/user/balance': {
        balance_infos: [
          { currency: 'USD', total_balance: '0.00', granted_balance: '0.00', topped_up_balance: '0.00' },
          { currency: 'CNY', total_balance: '8.79', granted_balance: '1.00', topped_up_balance: '7.79' }
        ]
      },
      '/zen/go/v1/usage': {
        usage: {
          rolling: { percent: 15, resetsAt: '2026-12-12T10:00:00Z' },
          weekly: { percent: 30, resetsAt: '2026-12-14T00:00:00Z' },
          monthly: { percent: 60, resetsAt: '2027-01-01T00:00:00Z' }
        }
      },
      '/alpha/whoami?limits=1': { org: { id: 'team & one' } },
      '/alpha/billing/credits?orgId=team%20%26%20one': {
        credits: { monthlyCredits: 20, purchasedCredits: 5, freeCredits: 0 },
        windowLimits: { limited: true, fiveHour: { used: 8, cap: 10, resetAt: 1800000000 } }
      },
      '/alpha/usage/summary?orgId=team%20%26%20one': {
        totalCost: 25,
        totalTokens: 100,
        totalTokensIn: 60,
        totalTokensOut: 40,
        totalCount: 2
      }
    }
    response.writeHead(Object.hasOwn(data, url) ? 200 : 404, { 'content-type': 'application/json' })
    response.end(JSON.stringify(data[url] ?? {}))
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const local = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
  const http = new PetBalanceHttp((url, options) => {
    const remote = new URL(String(url))
    return fetch(local + remote.pathname + remote.search, options)
  })
  const providers = new VideoPetProviders(undefined, {
    resolveKey: reference => 'test-' + reference,
    resolveAccount: async () => ({
      status: 'ready',
      value: [
        { currency: 'CNY', balance: '9.990269' },
        { currency: 'CNY', balance: '2.00' }
      ],
      bonusWallets: [
        { currency: 'CNY', balance: '1.25' },
        { currency: 'USD', balance: '0.50' }
      ]
    })
  })
  for (const provider of petBuiltinBalances(http)) providers.balance.register(provider)
  try {
    expect(await providers.queryBalance('deepseek-official')).toMatchObject({
      ok: true,
      data: {
        wallets: [
          { currency: 'USD', total: '0.00' },
          { currency: 'CNY', total: '8.79', fullBalance: '20' }
        ]
      }
    })
    expect(await providers.queryBalance('opencode-go')).toMatchObject({
      ok: true,
      data: { rolling: 15, weekly: 30, monthly: 60, rollingCapUsd: 12, rollingLabel: '5h' }
    })
    expect(await providers.queryBalance('commandcode')).toMatchObject({
      ok: true,
      data: { monthly: 50, monthlyCapUsd: 50, rolling: 80, usage: { requests: 2, inputTokens: 60 } }
    })
    expect(await providers.queryBalance('deepseek-account')).toMatchObject({
      ok: true,
      data: {
        wallets: [
          { currency: 'CNY', total: '13.24', toppedUp: '11.99', granted: '1.25' },
          { currency: 'USD', total: '0.50' }
        ]
      }
    })
    expect(requests[0].authorization).toBe('Bearer test-DEEPSEEK_API_KEY')
    expect(requests[1].authorization).toBe('Bearer test-OPENCODE_GO_API_KEY')
    expect(requests.slice(2).every(request => request.authorization === 'Bearer test-COMMANDCODE_API_KEY')).toBe(true)
    expect(requests.at(-1)!.url).not.toContain('since=')
  } finally {
    providers.close()
    http.close()
    server.closeAllConnections()
    await new Promise<void>(resolve => server.close(() => resolve()))
  }
})
test('balance networking retries transport failures but rejects HTTP errors and profile closure', async () => {
  const fetcher = vi
    .fn<typeof fetch>()
    .mockRejectedValueOnce(Error('network reset'))
    .mockResolvedValueOnce(new Response('{"ok":true}'))
    .mockResolvedValueOnce(new Response('{}', { status: 401 }))
  const http = new PetBalanceHttp(fetcher)
  try {
    expect(await http.json('https://service.invalid/balance', 'test')).toEqual({ ok: true })
    expect(fetcher).toHaveBeenCalledTimes(2)
    await expect(http.json('https://service.invalid/balance', 'test')).rejects.toThrow('HTTP 401')
    expect(fetcher).toHaveBeenCalledTimes(3)
    http.close()
    await expect(http.json('https://service.invalid/balance', 'test')).rejects.toThrow('profile closed')
    expect(fetcher).toHaveBeenCalledTimes(3)
  } finally {
    http.close()
  }
})
