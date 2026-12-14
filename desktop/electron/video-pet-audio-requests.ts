import { PetServiceRequests } from './video-pet-service-requests'

export type PetAudioRequest =
  { action: 'speak'; text: string; voice: string; speed?: number } | { action: 'hear'; dataUrl: string }
export type PetAudioReply = { ok: true; value: string } | { ok: false; message: string }

/** One profile owns requests and replies; disposal revokes late renderer replies. */
export class PetAudioRequests extends PetServiceRequests<string> {
  constructor() {
    super((value): value is string => typeof value === 'string' && value.length <= 24 * 1024 * 1024)
  }
}

export function petRecordingDataUrl(audio: Uint8Array): string {
  const head = Buffer.from(audio.subarray(0, 16))
  const mime =
    head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WAVE'
      ? 'audio/wav'
      : head.toString('ascii', 0, 4) === 'OggS'
        ? 'audio/ogg'
        : head.toString('ascii', 0, 4) === 'fLaC'
          ? 'audio/flac'
          : head.subarray(0, 4).equals(Buffer.from([0x1a, 0x45, 0xdf, 0xa3]))
            ? 'audio/webm'
            : head.toString('ascii', 4, 8) === 'ftyp'
              ? 'audio/mp4'
              : head.toString('ascii', 0, 3) === 'ID3' || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0)
                ? 'audio/mpeg'
                : null
  if (!mime) throw Error('Unknown recording format; use WAV, MP3, Ogg, FLAC, WebM or MP4.')
  return 'data:' + mime + ';base64,' + Buffer.from(audio).toString('base64')
}
