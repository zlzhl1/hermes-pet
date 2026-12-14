import type { Context, Fiber, FiberState } from '@deepseek-ai/cordis'
const ACTIVE: FiberState = 2
const DISPOSED: FiberState = 4

/** await() also settles in PENDING; wait for a dependency to arrive before declaring failure. */
export function awaitPetExtension(context: Context, fiber: Fiber, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let finished = false
    const stop = (error?: unknown) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      remove()
      signal.removeEventListener('abort', abort)
      if (error !== undefined) reject(error)
      else resolve()
    }
    const inspect = async () => {
      try {
        await fiber.await()
        if (fiber.state === ACTIVE) stop()
        else if (fiber.state === DISPOSED) stop(Error('Extension was unloaded.'))
      } catch (error) {
        stop(error)
      }
    }
    const remove = context.on('internal/status', changed => {
      if (changed.uid === fiber.uid) void inspect()
    })
    const timer = setTimeout(
      () =>
        stop(Error('Extension activation timed out or required services are unavailable (state ' + fiber.state + ').')),
      10000
    )
    const abort = () => stop(Error('Pet extension scope is closed.'))
    signal.addEventListener('abort', abort, { once: true })
    if (signal.aborted) abort()
    else void inspect()
  })
}
