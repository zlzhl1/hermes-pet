import { atom } from 'nanostores'

import type { VideoPetSnapshot } from '../../electron/video-pet-types'

import type { $connection } from './session'

export function videoPetScope(connection: ReturnType<typeof $connection.get>, profile: string): string {
  const key = connection?.connectionId ?? (connection?.mode === 'remote' ? connection.baseUrl : 'local')

  return JSON.stringify([key, profile])
}

export const $videoPets = atom<VideoPetSnapshot | null>(null)
