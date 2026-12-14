import { setTimeout as delay } from 'node:timers/promises'
export const PET_BALANCE_QUERY_BUDGET = 83400
export class PetBalanceHttp {
  private readonly lifetime = new AbortController()
  constructor(private readonly fetcher: typeof fetch) {}
  close(): void {
    this.lifetime.abort()
  }
  async json(url: string, key: string): Promise<unknown> {
    let last: unknown
    for (let attempt = 0; attempt < 4; attempt++) {
      if (this.lifetime.signal.aborted) throw Error('Balance profile closed.')
      let response: Response
      try {
        response = await this.fetcher(url, {
          headers: { Authorization: 'Bearer ' + key, 'User-Agent': 'hermes-pet-balance' },
          signal: AbortSignal.any([this.lifetime.signal, AbortSignal.timeout(20000)])
        })
      } catch (error) {
        last = error
        if (attempt < 3) await delay(800, undefined, { signal: this.lifetime.signal })
        continue
      }
      if (!response.ok) throw Error('Balance service returned HTTP ' + response.status)
      return response.json()
    }
    throw last instanceof Error ? last : Error('Balance service is unavailable.')
  }
}
