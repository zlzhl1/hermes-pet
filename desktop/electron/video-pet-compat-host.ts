import { petCompatFailure, type PetCompatState } from './video-pet-compat-state'
import type { PetModelCatalog } from './video-pet-models'
interface HostRoutes {
  state: PetCompatState
  models?: (signal: AbortSignal) => Promise<PetModelCatalog>
  visible: (visible: boolean) => void
  focus: (sessionId: string) => unknown | Promise<unknown>
}
export async function petHostRoute(
  route: string,
  method: string,
  body: Record<string, unknown>,
  signal: AbortSignal,
  host: HostRoutes
): Promise<{ status?: number; body: unknown } | undefined> {
  const methods: Record<string, string> = {
    models: 'GET',
    'focus-session': 'POST',
    'page-visible': 'POST',
    'focus-browser': 'POST'
  }
  if (!Object.hasOwn(methods, route)) return
  if (method !== methods[route])
    return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
  if (route === 'focus-browser')
    return { body: { focused: false, reason: process.platform === 'linux' ? 'module-missing' : 'unsupported' } }
  if (route === 'models') {
    if (!host.models) return { body: petCompatFailure('generate-error', 'Model catalog is unavailable.') }
    try {
      return { body: { ok: true, ...(await host.models(signal)) } }
    } catch (error) {
      return { body: petCompatFailure('generate-error', String(error)) }
    }
  }
  if (route === 'page-visible') {
    if (typeof body.visible !== 'boolean') return { body: petCompatFailure('bad-request', 'visible must be boolean.') }
    host.visible(body.visible)
    return { body: { ok: true, visible: body.visible } }
  }
  const sessionId = typeof body.sessionId === 'string' ? body.sessionId.trim() : ''
  if (!sessionId || sessionId === 'unknown' || sessionId.length > 128)
    return { body: petCompatFailure('bad-request', 'Supply a sessionId of 1–128 characters.') }
  const result = await host.focus(sessionId)
  if (result && typeof result === 'object' && (result as { ok?: boolean }).ok === false) return { body: result }
  if (signal.aborted) return { body: petCompatFailure('generate-error', 'Session focus cancelled.') }
  const ts = Date.now()
  host.state.section('focusSession', { sessionId, ts })
  return { body: { ok: true, sessionId, ts } }
}
