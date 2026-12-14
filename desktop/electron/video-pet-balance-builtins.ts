import type { PetBalanceProvider } from './video-pet-providers'
import { PetBalanceHttp, PET_BALANCE_QUERY_BUDGET } from './video-pet-balance-http'
import {
  balanceObject,
  parseDeepseekBalance,
  parseDeepseekAccount,
  parseOpenCodeBalance,
  parseCommandCodeBalance
} from './video-pet-balance-parsers'
export function petBuiltinBalances(http: PetBalanceHttp): PetBalanceProvider[] {
  return [
    {
      id: 'deepseek-official',
      name: 'DeepSeek 官方',
      credential: { mode: 'ref', ref: 'DEEPSEEK_API_KEY' },
      timeoutMs: PET_BALANCE_QUERY_BUDGET,
      fetch: async ({ key, provider }) =>
        parseDeepseekBalance(await http.json('https://api.deepseek.com/user/balance', key), provider)
    },
    {
      id: 'opencode-go',
      name: 'opencode Go',
      credential: { mode: 'ref', ref: 'OPENCODE_GO_API_KEY' },
      timeoutMs: PET_BALANCE_QUERY_BUDGET,
      fetch: async ({ key, provider }) =>
        parseOpenCodeBalance(await http.json('https://opencode.ai/zen/go/v1/usage', key), provider)
    },
    {
      id: 'commandcode',
      name: 'commandcode',
      credential: { mode: 'ref', ref: 'COMMANDCODE_API_KEY' },
      timeoutMs: PET_BALANCE_QUERY_BUDGET,
      fetch: async ({ key, provider }) => {
        const base = 'https://api.commandcode.ai/alpha'
        const who = balanceObject(await http.json(base + '/whoami?limits=1', key)),
          org = balanceObject(who.org)
        const query = typeof org.id === 'string' && org.id ? '?orgId=' + encodeURIComponent(org.id) : ''
        const credits = await http.json(base + '/billing/credits' + query, key)
        const subscription = await http.json(base + '/billing/subscriptions' + query, key).catch(() => undefined)
        const summary = await http.json(base + '/usage/summary' + query, key)
        return parseCommandCodeBalance(credits, subscription, summary, provider)
      }
    },
    {
      id: 'deepseek-account',
      name: 'DSH 账号',
      credential: { mode: 'none' },
      fetch: async ({ provider, resolveAccount }) => parseDeepseekAccount(await resolveAccount?.(), provider)
    }
  ]
}
