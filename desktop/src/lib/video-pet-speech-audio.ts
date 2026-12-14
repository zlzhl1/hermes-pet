import { hermesApiAs } from '@/api/client'
import type { VideoPetBridge } from '../../electron/video-pet-types'
export async function petSpeechAudio(
  api: VideoPetBridge,
  owner: Parameters<typeof hermesApiAs>[0],
  scope: string,
  text: string,
  voice: string
): Promise<{ data_url: string }> {
  const extension = await api.providerSpeak(scope, text, voice)
  if (extension.handled) {
    if (!extension.audioUrl) throw Error(extension.error ?? 'Extension voice synthesis failed.')
    return { data_url: extension.audioUrl }
  }
  return hermesApiAs<{ data_url: string }>(owner, {
    path: '/api/audio/speak',
    method: 'POST',
    body: { text, voice_id: voice || null },
    timeoutMs: 30000
  })
}
