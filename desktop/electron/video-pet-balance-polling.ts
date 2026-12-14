import type { VideoPet, VideoPetSnapshot } from './video-pet-types'
import type { PetModelCatalog } from './video-pet-models'
import type { PetBalanceResult } from './video-pet-balance'
interface Host {
  snapshot: () => VideoPetSnapshot
  models?: (signal: AbortSignal) => Promise<PetModelCatalog>
  query: (provider: string, signal: AbortSignal) => Promise<PetBalanceResult>
  publish: (result: PetBalanceResult, pet: VideoPet | undefined, manual: boolean, announce: boolean) => Promise<void>
  report?: (message: string) => void
}
const eligible = (pets: VideoPet[]) => pets.some(pet => !pet.sleeping && pet.settings.balanceEnabled !== false)
const main = (pets: VideoPet[]) => pets.find(pet => pet.entryId === 'main') ?? pets[0]
/** One profile owns one balance stream. A newer manual request or configuration invalidates older work. */
export class PetBalancePolling {
  private timer?: ReturnType<typeof setTimeout>
  private request?: AbortController
  private fingerprint = ''
  private closed = false
  private failure = ''
  constructor(private readonly host: Host) {}
  private interval(): number {
    const seconds = main(this.host.snapshot().pets)?.settings.balanceIntervalSec ?? 1800
    return Math.min(2147483000, Math.max(1000, Number.isFinite(seconds) ? seconds * 1000 : 1800000))
  }
  sync(): void {
    if (this.closed) return
    const pets = this.host.snapshot().pets
    const settings = main(pets)?.settings
    const next = JSON.stringify([settings?.balanceProvider ?? '', this.interval(), eligible(pets)])
    if (next === this.fingerprint) return
    this.fingerprint = next
    this.request?.abort()
    this.request = undefined
    this.failure = ''
    this.arm(0)
  }
  private arm(delay: number): void {
    clearTimeout(this.timer)
    if (this.closed) return
    this.timer = setTimeout(() => {
      void this.refresh(undefined, undefined, false).catch(error => this.host.report?.(String(error)))
    }, delay)
    this.timer.unref?.()
  }
  async refresh(pet?: VideoPet, signal?: AbortSignal, manual = true): Promise<{ ok: boolean; reason?: string }> {
    if (this.closed || signal?.aborted) return { ok: false, reason: 'profile-inactive' }
    clearTimeout(this.timer)
    if (!manual && !eligible(this.host.snapshot().pets)) {
      this.arm(this.interval())
      return { ok: true }
    }
    this.request?.abort()
    const controller = new AbortController()
    this.request = controller
    const combined = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal
    const current = () => !this.closed && !combined.aborted && this.request === controller
    let provider = (pet ?? main(this.host.snapshot().pets))?.settings.balanceProvider?.trim() ?? ''
    try {
      if (!provider && this.host.models) {
        const catalog = await this.host.models(combined)
        provider = catalog.provider === 'deepseek' ? 'deepseek-official' : (catalog.provider ?? '')
      }
      if (!current()) return { ok: false, reason: 'cancelled' }
      const result = await this.host.query(provider, combined)
      if (!current()) return { ok: false, reason: 'cancelled' }
      if (pet && !this.host.snapshot().pets.some(active => active.id === pet.id))
        return { ok: false, reason: 'unknown-pet' }
      await this.publish(result, pet, manual)
      return { ok: true }
    } catch (error) {
      if (!current()) return { ok: false, reason: 'cancelled' }
      await this.publish({ ok: false, provider, reason: 'fetch-error', message: String(error) }, pet, manual)
      return { ok: true }
    } finally {
      if (this.request === controller) {
        this.request = undefined
        this.arm(this.interval())
      }
    }
  }
  private async publish(result: PetBalanceResult, pet: VideoPet | undefined, manual: boolean): Promise<void> {
    const failure = result.ok ? '' : JSON.stringify([result.provider, result.reason])
    const announce = result.ok || manual || failure !== this.failure
    this.failure = failure
    await this.host.publish(result, pet, manual, announce)
  }
  close(): void {
    this.closed = true
    clearTimeout(this.timer)
    this.request?.abort()
  }
}
