import { createHash } from 'node:crypto'

import { petUserConfig } from './video-pet-config-global'
import { parseVideoPetJsonc, type VideoPetLibrary } from './video-pet-library'
export interface VideoPetConfiguration {
  config: Record<string, unknown>
  defaults: Record<string, unknown>
  revision: string
  paths: Record<string, unknown>
  changed?: string[]
  exported?: boolean
}
export type VideoPetConfigurationRequest =
  | { kind: 'read' }
  | { kind: 'preview' | 'apply'; text: string; revision: string }
  | { kind: 'export'; template: boolean }

export function readVideoPetConfiguration(library: VideoPetLibrary, scope: string): VideoPetConfiguration {
  const config = library.compatibilityConfig(scope).main

  if (!config) {
    throw Error('Import a main pet pack first.')
  }

  return {
    config,
    defaults: library.defaultMainConfig(scope),
    revision: createHash('sha256').update(JSON.stringify(config)).digest('hex'),
    paths: library.compatibilityMeta(scope)
  }
}

export function previewVideoPetConfiguration(
  library: VideoPetLibrary,
  scope: string,
  text: string,
  revision: string
): VideoPetConfiguration {
  const current = readVideoPetConfiguration(library, scope)

  if (current.revision !== revision) {
    throw Error('配置已在其他位置修改，请重新加载后再保存。 / Configuration changed elsewhere. Reload before saving.')
  }

  if (typeof text !== 'string' || text.length > 1_000_000) {
    throw Error('Invalid configuration size.')
  }
  const raw = parseVideoPetJsonc(text)

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw Error('Configuration must be an object.')
  }
  const config = petUserConfig(raw, raw as Record<string, unknown>)
  const removed = Object.keys(current.config).filter(
    key => current.config[key] !== undefined && !Object.hasOwn(config, key)
  )

  if (removed.length) {
    throw Error('Use section defaults instead of removing configuration fields: ' + removed.join(', '))
  }
  const changed = Object.keys(config).filter(key => JSON.stringify(config[key]) !== JSON.stringify(current.config[key]))

  return { ...current, config, changed }
}

export function applyVideoPetConfiguration(
  library: VideoPetLibrary,
  scope: string,
  text: string,
  revision: string
): VideoPetConfiguration {
  const preview = previewVideoPetConfiguration(library, scope, text, revision)
  library.saveMainConfig(scope, preview.config, true)

  return { ...readVideoPetConfiguration(library, scope), changed: preview.changed }
}
