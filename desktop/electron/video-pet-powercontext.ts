import { createHash } from 'node:crypto'
import type { PetChatInput, PetChatPrepared, PetChatReply } from './video-pet-chat'
import { petCompatId } from './video-pet-compat-actions'
import type { PetMemoryProvider } from './video-pet-providers'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import type { VideoPetSnapshot } from './video-pet-types'

interface Connection {
  endpoint: string
  token: string
  identity: string
  optimize: boolean
}
interface Dependencies {
  snapshot: () => VideoPetSnapshot
  fetch: typeof fetch
  generate?: (input: PetChatInput, signal: AbortSignal) => Promise<PetChatReply>
}
function string(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}
function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}
function bytes(text: string, limit: number): string {
  let used = 0,
    result = ''
  for (const char of text) {
    const size = Buffer.byteLength(char)
    if (used + size > limit) break
    result += char
    used += size
  }
  return result
}
function evidence(topics: unknown, atoms: unknown): string {
  const topicHits = record(topics).hits,
    atomHits = record(atoms).hits
  const sections: [string, string[]][] = [
    [
      '[主题记忆]',
      (Array.isArray(topicHits) ? topicHits : []).slice(0, 2).flatMap(value => {
        const hit = record(value),
          summary = string(hit.summary) || string(hit.snippet)
        return summary ? ['- ' + (string(hit.title) ? string(hit.title) + '：' : '') + summary] : []
      })
    ],
    [
      '[原子记忆]',
      (Array.isArray(atomHits) ? atomHits : []).slice(0, 3).flatMap(value => {
        const hit = record(record(value).memory),
          text = string(hit.text)
        return text ? ['- ' + (string(hit.kind) ? '[' + string(hit.kind) + '] ' : '') + text] : []
      })
    ]
  ]
  if (!sections.some(([, lines]) => lines.length)) return ''
  let result = '以下是从长期记忆里检索到的相关信息，供你参考；与用户这次说的话冲突时，以用户为准：'
  for (const [title, lines] of sections) {
    if (!lines.length) continue
    result += '\n' + title
    for (const line of lines) {
      if (Buffer.byteLength(result + '\n' + line) > 3072) return bytes(result + '\n' + line, 3072)
      result += '\n' + line
    }
  }
  return result
}
/** Each instance belongs to one Hermes profile; remote scope keys also include its stable identity. */
export class PetPowerContext {
  private readonly abort = new AbortController()
  private readonly scopes = new Map<string, Promise<string | undefined>>()
  constructor(private readonly deps: Dependencies) {}
  readonly provider: PetMemoryProvider = {
    id: 'powercontext',
    name: 'PowerContext',
    timeoutMs: 6000,
    recall: (request, signal) => this.recall(request, signal),
    capture: turn => this.capture(turn)
  }
  close(): void {
    this.abort.abort()
    this.scopes.clear()
  }
  private connection(petId: string): Connection | undefined {
    const snapshot = this.deps.snapshot()
    const pet = snapshot.pets.find(item => item.id === petId || petCompatId(item, snapshot.pets) === petId)
    if (!pet || this.abort.signal.aborted) return
    const settings = normalizeVideoPetSpeech(pet.settings.speech)
    const endpoint = settings.memoryEndpoint.trim().replace(/\/+$/, '')
    if (!endpoint) return
    if (!URL.canParse(endpoint)) return
    const url = new URL(endpoint)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return
    const profile = createHash('sha256').update(snapshot.scope).digest('hex').slice(0, 24)
    return {
      endpoint,
      token: settings.memoryToken,
      identity: 'hermes-pet:' + profile + ':' + pet.id,
      optimize: settings.memoryOptimizeQuery
    }
  }
  private async api(
    connection: Connection,
    path: string,
    body: unknown,
    timeout: number,
    signal: AbortSignal
  ): Promise<unknown> {
    const response = await this.deps.fetch(connection.endpoint + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'content-type': 'application/json',
        ...(connection.token ? { authorization: 'Bearer ' + connection.token } : {})
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.any([signal, this.abort.signal, AbortSignal.timeout(timeout)])
    })
    if (!response.ok) throw Error('PowerContext request failed (HTTP ' + response.status + ').')
    return response.json()
  }
  private scope(connection: Connection, signal: AbortSignal): Promise<string | undefined> {
    const key = createHash('sha256').update(JSON.stringify(connection)).digest('hex')
    const known = this.scopes.get(key)
    if (known) return known
    const query = async () => {
      const page = record(
        await this.api(
          connection,
          '/v1/scopes?query=' + encodeURIComponent(connection.identity) + '&query_field=title&limit=50',
          undefined,
          1000,
          signal
        )
      )
      if (!Array.isArray(page.items)) throw Error('PowerContext returned invalid scopes.')
      const exact = page.items.map(record).find(item => item.title === connection.identity)
      if (string(exact?.scope_id)) return string(exact?.scope_id)
      const created = record(
        await this.api(
          connection,
          '/v1/scopes',
          {
            title: connection.identity,
            summary: 'Hermes 桌宠独立对话记忆',
            idempotency_key: connection.identity + ':v1'
          },
          1000,
          signal
        )
      )
      return string(created.scope_id) || undefined
    }
    const pending = query().then(
      id => {
        if (!id) this.scopes.delete(key)
        return id
      },
      error => {
        this.scopes.delete(key)
        throw error
      }
    )
    this.scopes.set(key, pending)
    while (this.scopes.size > 128) this.scopes.delete(this.scopes.keys().next().value!)
    return pending
  }
  private async query(request: Record<string, unknown>, connection: Connection, signal: AbortSignal): Promise<string> {
    const original = string(request.userText)
    if (!connection.optimize || !this.deps.generate) return bytes(original, 4096)
    const prepared = request.prepared as PetChatPrepared
    try {
      const deadline = AbortSignal.any([signal, this.abort.signal, AbortSignal.timeout(800)])
      const result = await Promise.race([
        this.deps.generate(
          {
            system: '把用户最后一句话改写为独立的记忆检索查询。只输出查询，保留事实，不回答问题。',
            history: prepared.history.slice(-4),
            userText: original,
            pool: [],
            actions: []
          },
          deadline
        ),
        new Promise<never>((_, reject) =>
          deadline.addEventListener('abort', () => reject(Error('Query rewrite timed out.')), { once: true })
        )
      ])
      return bytes(result.ok && result.text.trim() ? result.text.trim() : original, 4096)
    } catch {
      return bytes(original, 4096)
    }
  }
  private async recall(request: Record<string, unknown>, signal: AbortSignal): Promise<PetChatPrepared | undefined> {
    const connection = this.connection(string(request.petId))
    if (!connection) return
    const scope = await this.scope(connection, signal)
    if (!scope) return
    const query = await this.query(request, connection, signal)
    const search = (path: string, body: unknown) =>
      this.api(connection, path, body, 5000, signal).catch(() => undefined)
    const [topics, atoms] = await Promise.all([
      search('/v1/topic-memory/search', { scope_id: scope, query, limit: 2 }),
      search('/v1/atomic-memory/search', { scope_id: scope, query, mode: 'hybrid', limit: 3 })
    ])
    if (signal.aborted || this.abort.signal.aborted) return
    const context = evidence(topics, atoms)
    if (!context) return
    const prepared = request.prepared as PetChatPrepared
    return { ...prepared, userText: context + '\n\n' + prepared.userText }
  }
  private async capture(turn: Record<string, unknown>): Promise<void> {
    const connection = this.connection(string(turn.petId))
    if (!connection) return
    const scope = await this.scope(connection, this.abort.signal)
    if (!scope) return
    await this.api(
      connection,
      '/v1/sources/content',
      {
        scope_id: scope,
        source_id: 'dsh-pet:' + turn.ts,
        content: '用户：' + string(turn.userText) + '\n宠物：' + string(turn.replyText)
      },
      1000,
      this.abort.signal
    )
  }
}
