import path from 'node:path'
import type { VideoPetLibrary } from './video-pet-library'
import type { VideoPetCordis } from './video-pet-cordis'

/** Own persisted extensions for one active profile; closing a runtime keeps its choices. */
export class VideoPetExtensionSession {
  private readonly failures = new Map<string, string>()
  constructor(
    private readonly library: VideoPetLibrary,
    private readonly scope: string,
    private readonly host: VideoPetCordis,
    private readonly current: () => boolean
  ) {}
  private assertCurrent(): void {
    if (!this.current()) throw Error('Pet profile changed.')
  }
  list(): { id: string; name: string; error?: string }[] {
    this.assertCurrent()
    const loaded = this.host.list()
    return [
      ...loaded,
      ...this.library
        .compatibilitySettings(this.scope)
        .extensions.filter(saved => !loaded.some(entry => entry.id === saved.id))
        .map(saved => ({
          id: saved.id,
          name: path.basename(saved.file),
          error: this.failures.get(saved.id) ?? 'Extension is not active.'
        }))
    ]
  }
  async restore(): Promise<void> {
    const settings = this.library.compatibilitySettings(this.scope)
    await Promise.all(
      settings.extensions.map(async extension => {
        this.assertCurrent()
        try {
          await this.host.load(extension.file, extension.config, extension.id)
        } catch (error) {
          this.assertCurrent()
          this.failures.set(extension.id, String(error))
        }
      })
    )
    this.assertCurrent()
  }
  async load(file: string, config: Record<string, unknown> = {}): Promise<void> {
    this.assertCurrent()
    const loaded = await this.host.load(file, config)
    try {
      this.assertCurrent()
      const settings = this.library.compatibilitySettings(this.scope)
      const saved = this.host.saved().find(entry => entry.id === loaded.id)!
      this.library.saveCompatibilitySettings(this.scope, { ...settings, extensions: [...settings.extensions, saved] })
    } catch (error) {
      await this.host.unload(loaded.id)
      throw error
    }
  }
  async unload(id: string): Promise<void> {
    this.assertCurrent()
    const settings = this.library.compatibilitySettings(this.scope)
    this.library.saveCompatibilitySettings(this.scope, {
      ...settings,
      extensions: settings.extensions.filter(entry => entry.id !== id)
    })
    this.failures.delete(id)
    await this.host.unload(id)
  }
}
