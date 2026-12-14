import { randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

import { PetAudioRequests } from './video-pet-audio-requests'
import { petBuiltinBalances } from './video-pet-balance-builtins'
import { PetBalanceHttp } from './video-pet-balance-http'
import { PetBalancePolling } from './video-pet-balance-polling'
import { portablePetHtml } from './video-pet-browser-html'
import {
  isPetChatReply,
  type PetChatInput,
  type PetChatMemory,
  type PetChatReply,
  type PetDialogueRequest,
  type PetDialogueResult,
  VideoPetChat
} from './video-pet-chat'
import { type PetChatImage, PetImageResponse } from './video-pet-chat-image'
import { petCompatId } from './video-pet-compat-actions'
import { petHostRoute } from './video-pet-compat-host'
import { petScriptAsset, petScriptInput } from './video-pet-compat-motion'
import { PetCompatPlayback, petPlaybackStatus } from './video-pet-compat-playback'
import { petCompatFailure, PetCompatLocks, PetCompatMenus, PetCompatState } from './video-pet-compat-state'
import { VideoPetCordis } from './video-pet-cordis'
import type { PetEnvironment } from './video-pet-environment'
import { PetMediaResponse, petMediaRoute, sendPetMedia } from './video-pet-media'
import { isPetModelCatalog, type PetModelCatalog } from './video-pet-models'
import { videoPetPose, type VideoPetPose, VideoPetPoses } from './video-pet-pose'
import { PetPowerContext } from './video-pet-powercontext'
import { type PetAudioService, type PetBalanceServices, PetProviderAudio } from './video-pet-providers'
import { petAvatarBytes, PetAvatarError } from './video-pet-resources'
import { PetServiceRequests } from './video-pet-service-requests'
import { petSleepGated } from './video-pet-sleep-gate'
import { selectVideoPetSleepText } from './video-pet-sleep-texts'
import type { VideoPetTranscriptionResult } from './video-pet-speech'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import { VIDEO_PET_WORK_STATES, type VideoPet, type VideoPetSnapshot } from './video-pet-types'
import { PetWhisperRequests } from './video-pet-whisper-requests'
import { notificationFrame, preferExternal, type WorkFrame } from './video-pet-work-status'

declare const __VIDEO_PET_PLAYER__: string

export interface PetCompatHost {
  workFrame?: () => WorkFrame
  balanceFetch?: typeof fetch
  balanceServices?: PetBalanceServices
  memoryFetch?: typeof fetch
  models?: (signal: AbortSignal) => Promise<PetModelCatalog>
  pageVisible?: (visible: boolean) => void
  environment?: (options: { fresh: boolean; ip: boolean }) => Promise<PetEnvironment>
  readMedia?: (request: {
    entry: string
    kind: 'video' | 'image' | 'resource'
    name: string
  }) => PetMediaResponse | undefined
  saveImage?: (value: unknown) => PetChatImage
  readImage?: (id: string) => PetImageResponse | undefined
  chat?: {
    environment?: (pet: VideoPet) => Promise<PetEnvironment>
    read: () => unknown
    save: (memory: PetChatMemory) => void
    generate: (input: PetChatInput, signal: AbortSignal) => Promise<PetChatReply>
  }
  audio?: PetAudioService
  stateChanged?: (state: ReturnType<PetCompatState['read']>) => void
  snapshot: () => VideoPetSnapshot
  readPose?: (id: string) => VideoPetPose | null
  execute: (
    action: string,
    pet: VideoPet | undefined,
    body: Record<string, unknown>,
    signal?: AbortSignal
  ) => unknown | Promise<unknown>
  reportError?: (message: string) => void
  lockChanged: (id: string, deadline: number) => void
}

/** A user-enabled loopback endpoint. It never accepts a profile selector: the
 * instance belongs to the profile that opened it and closes on profile changes. */
export class VideoPetCompatibility {
  private readonly instanceId = randomUUID()
  private readonly balancePolling: PetBalancePolling
  private readonly balanceHttp: PetBalanceHttp
  private readonly powerContext: PetPowerContext
  readonly cordis: VideoPetCordis
  readonly catalog = new PetServiceRequests<PetModelCatalog>(isPetModelCatalog, 55000)
  readonly model = new PetServiceRequests<PetChatReply>(isPetChatReply, 125000)
  readonly chat?: VideoPetChat
  readonly audio = new PetAudioRequests()
  readonly state = new PetCompatState(Date.now, () => this.host.stateChanged?.(this.state.read()))
  readonly playback = new PetCompatPlayback()
  readonly poses = new VideoPetPoses()
  readonly whispers = new PetWhisperRequests()
  readonly locks = new PetCompatLocks((pet, deadline) => {
    this.state.pet(this.publicId(pet), 'lock', deadline ? { locked: true, expiresAt: deadline } : { locked: false })
    this.host.lockChanged(pet, deadline)
  })
  readonly menus = new PetCompatMenus(() => this.state.section('menu', { items: this.menus.items() }))
  private viewer?: { prefix: string; id: string; expires: number }
  browserUrl(id: string) {
    if (!this.url || this.closed || !this.host.snapshot().pets.some(p => p.id === id)) {
      throw Error('请先开启本地桌宠 API。')
    }

    this.viewer = { prefix: '/player/' + randomUUID() + '/', id, expires: Date.now() + 3600000 }

    return new URL(this.viewer.prefix, this.url).href
  }
  private server?: Server
  private starting?: Promise<string>
  private closed = false
  private readonly dialogueRequests = new Map<string, AbortController>()
  private readonly requests = new Set<AbortController>()
  private readonly fingerprints = new Map<string, string>()
  private task: string | null = null
  private nativeWork: WorkFrame = { state: null, task: null, sessionId: null }
  private externalWork: WorkFrame | undefined
  syncWork(frame: WorkFrame): void {
    this.nativeWork = frame
    const next = this.externalWork && preferExternal(frame.state, this.externalWork.state) ? this.externalWork : frame
    const key = JSON.stringify(next)

    if (key === this.fingerprints.get('workStatus')) {
      return
    }

    this.fingerprints.set('workStatus', key)
    this.state.section('workStatus', next)
  }
  notify(kind: unknown, id: unknown, body: unknown) {
    const frame = notificationFrame(kind, id, body)

    if (frame && !this.closed) {
      this.state.section('notify', frame)
    }
  }
  url?: string
  constructor(private readonly host: PetCompatHost) {
    this.cordis = new VideoPetCordis(host.audio, {
      resolveKey: host.balanceServices?.resolveKey ?? (() => undefined),
      resolveAccount: host.balanceServices?.resolveAccount ?? (() => this.cordis.accountBalance())
    })
    this.balanceHttp = new PetBalanceHttp(host.balanceFetch ?? fetch)

    for (const provider of petBuiltinBalances(this.balanceHttp)) {
      this.cordis.providers.balance.register(provider)
    }

    this.balancePolling = new PetBalancePolling({
      snapshot: host.snapshot,
      models: host.models,
      query: (provider, signal) => this.cordis.providers.queryBalance(provider, signal),
      report: host.reportError,
      publish: async (result, pet, manual, announce) => {
        this.state.section('balance', {
          ...result,
          ...(manual ? { manual: true } : {}),
          ...(pet ? { petId: this.publicId(pet.id) } : {})
        })

        if (announce) {
          await host.execute('balance', pet, { result })
        }
      }
    })
    this.powerContext = new PetPowerContext({
      snapshot: host.snapshot,
      fetch: host.memoryFetch ?? fetch,
      generate: host.chat?.generate
    })
    this.cordis.providers.memory.register(this.powerContext.provider)

    if (host.chat) {
      this.chat = new VideoPetChat({
        ...host.chat,
        snapshot: host.snapshot,
        provider: id => this.cordis.providers.memory.values.get(id),
        report: message => host.reportError?.(message),
        publish: (pet, reply) => {
          if (reply.text) {
            void host.execute('broadcast', pet, { text: reply.text, image: reply.image, anim: !reply.action })
          }

          const choices = pet.actionGroups?.find(group => group.name === reply.action)?.clips ?? []
          const available = pet.clips.filter(clip => choices.includes(clip.name))
          const clip = available[Math.floor(Math.random() * available.length)]

          if (clip) {
            void host.execute('anim', pet, { name: clip.name })
          }

          if (reply.text && pet.settings.speech?.voiceEnabled) {
            void host.execute('chat-read', pet, {})
          }
        }
      })
    }
  }

  async transcribe(petId: string, requestId: string, audio: string): Promise<VideoPetTranscriptionResult> {
    if (this.closed) {
      return petCompatFailure('profile-inactive', 'The pet profile changed.')
    }

    const pet = this.host.snapshot().pets.find(pet => pet.id === petId)

    if (!pet) {
      return petCompatFailure('unknown-pet', 'Pet not found.')
    }

    if (
      typeof requestId !== 'string' ||
      !requestId ||
      requestId.length > 100 ||
      this.dialogueRequests.has(requestId) ||
      typeof audio !== 'string' ||
      audio.length > 10_000_000
    ) {
      return petCompatFailure('bad-request', 'Invalid recording request.')
    }

    const controller = new AbortController()
    this.requests.add(controller)
    this.dialogueRequests.set(requestId, controller)

    try {
      return await this.cordis.providers.hear(
        { audio, provider: pet.settings.speech?.speechProvider },
        controller.signal
      )
    } finally {
      this.requests.delete(controller)
      this.dialogueRequests.delete(requestId)
    }
  }

  async dialogue(petId: string, request: PetDialogueRequest): Promise<PetDialogueResult> {
    if (this.closed) {
      return petCompatFailure('profile-inactive', 'The pet profile changed.')
    }

    if (!request || !['GET', 'POST', 'DELETE'].includes(request.method) || typeof petId !== 'string') {
      return petCompatFailure('bad-request', 'Invalid chat request.')
    }

    const id = request.requestId

    if (id !== undefined && (typeof id !== 'string' || !id || id.length > 100 || this.dialogueRequests.has(id))) {
      return petCompatFailure('bad-request', 'Invalid or duplicate request id.')
    }

    if (request.ts !== undefined && !Array.isArray(request.ts)) {
      return petCompatFailure('bad-request', 'Invalid history timestamps.')
    }

    const url = new URL('http://127.0.0.1/dsh-pet-7340/chat')
    url.searchParams.set('pet', petId)
    url.searchParams.set('surface', 'any')

    if (request.rounds !== undefined) {
      url.searchParams.set('rounds', String(request.rounds))
    }

    for (const ts of request.ts ?? []) {
      url.searchParams.append('ts', String(ts))
    }

    const refusal = await this.refuseSleep('chat', request.method, url)

    if (refusal) {
      return refusal
    }

    const controller = new AbortController()
    this.requests.add(controller)

    if (id) {
      this.dialogueRequests.set(id, controller)
    }

    try {
      const result = await this.chatRoute(
        'chat',
        request.method,
        url,
        { text: request.text, attachment: request.attachment },
        controller.signal
      )

      return result.body as PetDialogueResult
    } catch (error) {
      return petCompatFailure('generate-error', String(error))
    } finally {
      this.requests.delete(controller)

      if (id) {
        this.dialogueRequests.delete(id)
      }
    }
  }
  cancelDialogue(id: string): void {
    this.dialogueRequests.get(id)?.abort()
  }

  async start(port: number): Promise<string> {
    if (this.starting) {
      return this.starting
    }

    this.starting = this.open(port)

    try {
      return await this.starting
    } finally {
      this.starting = undefined
    }
  }
  private async open(port: number): Promise<string> {
    if (this.url) {
      return this.url
    }

    if (!Number.isInteger(port) || port < 0 || port > 65535) {
      throw new Error('Invalid compatibility port.')
    }

    this.closed = false
    const server = createServer((request, response) => void this.request(request, response))
    this.server = server
    server.requestTimeout = 15_000
    server.headersTimeout = 10_000
    await new Promise<void>((resolve, reject) => {
      let candidate = port

      const listening = () => {
        server.off('error', failed)

        if (this.closed) {
          server.close()
          reject(new Error('Pet API was closed.'))
        } else {
          resolve()
        }
      }

      const failed = (error: NodeJS.ErrnoException) => {
        // Port zero asks the OS to choose. Only a collision on a fixed port
        // permits moving to the next loopback address.
        if (!this.closed && error.code === 'EADDRINUSE' && port > 0 && candidate < Math.min(65535, port + 25)) {
          server.listen(++candidate, '127.0.0.1')

          return
        }

        server.off('listening', listening)
        server.off('error', failed)
        this.server = undefined
        reject(error)
      }

      server.on('error', failed)
      server.once('listening', listening)
      server.listen(candidate, '127.0.0.1')
    })
    this.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/dsh-pet-7340`
    this.sync()

    return this.url
  }
  close(): void {
    this.balancePolling.close()
    this.powerContext.close()
    this.balanceHttp.close()
    this.closed = true
    this.viewer = undefined
    this.playback.close()
    this.poses.clear()
    this.whispers.close()
    this.audio.close()
    this.model.close()
    this.catalog.close()
    void this.cordis.close().catch(error => this.host.reportError?.(String(error)))

    for (const request of this.requests) {
      request.abort()
    }

    this.requests.clear()

    for (const pet of this.host.snapshot().pets) {
      this.locks.drop(pet.id, 'released')
    }

    this.server?.closeAllConnections()
    this.server?.close()
    this.server = undefined
    this.url = undefined
  }
  sync(): void {
    this.balancePolling.sync()

    if (this.host.workFrame) {
      this.syncWork(this.host.workFrame())
    }

    const snapshot = this.host.snapshot()
    const config = JSON.stringify(snapshot.pets.map(pet => [pet.id, pet.settings]))

    if (config !== this.fingerprints.get('config')) {
      this.fingerprints.set('config', config)
      this.state.section('config', {})
    }

    const ids = new Set(snapshot.pets.map(pet => petCompatId(pet, snapshot.pets)))

    for (const id of Object.keys(this.state.read().pets)) {
      if (!ids.has(id)) {
        this.state.remove(id)
        this.poses.remove(id)
      }
    }

    for (const pet of snapshot.pets) {
      const id = petCompatId(pet, snapshot.pets)
      const sleeping = JSON.stringify(pet.sleeping === true)

      if (this.fingerprints.get(id + ':sleep') !== sleeping) {
        this.fingerprints.set(id + ':sleep', sleeping)
        const profile = pet.sleepProfile
        this.state.pet(
          id,
          'sleep',
          pet.sleeping && profile
            ? { sleeping: true, start: profile.start[0], loop: profile.loop[0], end: profile.end[0] }
            : { sleeping: false }
        )
      }

      if (pet.utterance?.id && this.fingerprints.get(id + ':say') !== pet.utterance.id) {
        this.fingerprints.set(id + ':say', pet.utterance.id)
        this.state.pet(id, 'say', {
          text: pet.utterance.text,
          ...(pet.utterance.anim === undefined ? {} : { anim: pet.utterance.anim }),
          image: pet.images?.find(image => image.url === pet.utterance?.imageUrl)?.name,
          duration: Math.max(0, pet.utterance.expiresAt - Date.now())
        })
      }
    }
  }
  private send(response: ServerResponse, status: number, value: unknown): void {
    if (response.destroyed || response.writableEnded) {
      return
    }

    if (value instanceof PetProviderAudio || value instanceof PetImageResponse) {
      response.writeHead(status, {
        'content-type': value.contentType,
        'content-length': value.bytes.byteLength,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff'
      })
      response.end(Buffer.from(value.bytes))

      return
    }

    response.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff'
    })
    response.end(status === 204 ? undefined : JSON.stringify(value))
  }
  private async body(request: IncomingMessage, limit = 64 * 1024, required = false): Promise<Record<string, unknown>> {
    let size = 0
    const chunks: Buffer[] = []

    for await (const chunk of request) {
      size += chunk.length

      if (size > limit) {
        throw new Error('body-too-large')
      }

      chunks.push(Buffer.from(chunk))
    }

    if (!size) {
      if (required) {
        throw Error('invalid-json')
      }

      return {}
    }

    if (!request.headers['content-type']?.toLowerCase().startsWith('application/json')) {
      throw new Error('invalid-json')
    }

    const value: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))

    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new Error('invalid-json')
    }

    return value as Record<string, unknown>
  }
  private async request(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const base = this.url && new URL(this.url)
    const expected = base && base.host
    const viewer = this.viewer
    const live = !!(base && viewer && viewer.expires > Date.now() && request.url?.startsWith(viewer.prefix))
    const origin = request.headers.origin
    const site = request.headers['sec-fetch-site']

    // Block cross-site browser requests and DNS rebinding; ordinary local scripts
    // keep the original API shape without needing a browser credential.
    if (
      !expected ||
      request.headers.host !== expected ||
      (origin && (!live || origin !== base.origin)) ||
      (site && site !== 'none' && !(live && site === 'same-origin'))
    ) {
      this.send(response, 403, petCompatFailure('forbidden', 'Only local script requests are accepted.'))

      return
    }

    if (this.requests.size >= 128) {
      this.send(response, 503, petCompatFailure('busy', 'Too many pending requests.'))

      return
    }

    const controller = new AbortController()
    this.requests.add(controller)
    const abort = () => controller.abort()
    response.once('close', abort)

    try {
      const url = new URL(request.url ?? '/', this.url)

      if (live && viewer) {
        const pet = this.host.snapshot().pets.find(p => p.id === viewer.id)
        const route = url.pathname.slice(viewer.prefix.length)
        response.setHeader('Referrer-Policy', 'no-referrer')
        response.setHeader('X-Frame-Options', 'DENY')
        response.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
        response.setHeader('Cache-Control', 'no-store')

        if (!pet || !url.pathname.startsWith(viewer.prefix)) {
          return this.send(response, 404, { ok: false })
        }

        if (request.method === 'GET') {
          if (route === '' || route === 'player.js') {
            response.setHeader('Content-Type', route ? 'application/javascript' : 'text/html; charset=utf-8')
            response.end(route ? __VIDEO_PET_PLAYER__ : portablePetHtml(pet, true))

            return
          }

          if (route === 'status') {
            return this.send(response, 200, { width: pet.settings.width, name: pet.settings.name })
          }

          const clip = pet.clips.find(c => route === 'webm/' + encodeURIComponent(c.name) + '.webm')
          const media = clip && this.host.readMedia?.({ entry: pet.entryId ?? 'main', kind: 'video', name: clip.name })

          if (media) {
            return await sendPetMedia(media, request, response, controller.signal)
          }
        }

        if (
          route === 'chat' &&
          request.method === 'POST' &&
          origin === base.origin &&
          request.headers['x-pet-viewer'] === '1'
        ) {
          const { text } = await this.body(request, 10000, true)

          if (viewer !== this.viewer || typeof text !== 'string') {
            return this.send(response, 400, { ok: false })
          }

          const chatUrl = new URL('/?surface=any&pet=' + encodeURIComponent(pet.id), this.url)
          const refusal = await this.refuseSleep('chat', 'POST', chatUrl)

          if (refusal) {
            return this.send(response, 200, { ok: false })
          }

          const result = await this.chatRoute('chat', 'POST', chatUrl, { text }, controller.signal)
          const reply = result.body as { ok: boolean; text?: string }

          return this.send(response, 200, { ok: reply.ok, text: reply.text })
        }

        return this.send(response, 404, { ok: false })
      }

      if (url.pathname === '/' || url.pathname === '/health') {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
          this.send(response, 405, petCompatFailure('method-not-allowed', 'Use GET or HEAD.'))

          return
        }

        const endpoint = new URL(this.url!)
        this.send(response, 200, {
          ok: true,
          name: 'hermes-video-pet',
          instance: this.instanceId,
          port: Number(endpoint.port),
          api: endpoint.pathname
        })

        return
      }

      if (!url.pathname.startsWith('/dsh-pet-7340/')) {
        this.send(response, 404, petCompatFailure('not-found', 'Unknown endpoint.'))

        return
      }

      const route = url.pathname.slice('/dsh-pet-7340/'.length)

      const body = ['POST', 'PUT', 'PATCH'].includes(request.method ?? '')
        ? await this.body(
            request,
            route === 'voice/hear' || route === 'chat' || route === 'pet-avatar'
              ? 10 * 1024 * 1024
              : route.startsWith('todos')
                ? 16 * 1024
                : 64 * 1024,
            route.startsWith('todos') ||
              ['menu/item', 'menu/click', 'voice/speak', 'voice/hear', 'chat'].includes(route)
          )
        : {}

      if (this.closed || controller.signal.aborted) {
        return
      }

      const result = await this.route(route, request.method ?? 'GET', url, body, controller.signal)

      if (result.body instanceof PetMediaResponse) {
        await sendPetMedia(result.body, request, response, controller.signal)
      } else {
        this.send(response, result.status ?? 200, result.body)
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      const invalid = message === 'invalid-json' || error instanceof SyntaxError
      this.send(
        response,
        message === 'body-too-large' ? 413 : invalid ? 400 : 500,
        petCompatFailure(invalid ? 'bad-request' : 'generate-error', invalid ? 'Invalid JSON body.' : message)
      )
    } finally {
      response.off('close', abort)
      this.requests.delete(controller)
    }
  }
  private publicId(id: string): string {
    const pets = this.host.snapshot().pets
    const pet = pets.find(pet => pet.id === id)

    return pet ? petCompatId(pet, pets) : id
  }
  private pet(url: URL): VideoPet | undefined {
    const id = url.searchParams.get('pet')
    const pets = this.host.snapshot().pets

    return id ? pets.find(pet => pet.id === id || pet.legacyId === id) : pets[0]
  }
  async refreshBalance(pet?: VideoPet, signal?: AbortSignal): Promise<unknown> {
    return this.balancePolling.refresh(pet, signal)
  }
  private async refreshEnvironment(url: URL, pet: VideoPet | undefined, signal: AbortSignal): Promise<unknown> {
    const facts =
      (await this.host.environment?.({
        fresh: url.searchParams.get('fresh') === '1',
        ip: url.searchParams.get('ip') === '1'
      })) ?? {}

    if (this.closed || signal.aborted) {
      return petCompatFailure('generate-error', 'Environment query cancelled.')
    }

    if (!pet) {
      return { ok: true, ...facts }
    }

    const active = this.host.snapshot().pets.find(item => item.id === pet.id)

    if (
      !active ||
      active.sleeping ||
      (active.settings.placement === 'hidden' && url.searchParams.get('surface') !== 'any')
    ) {
      return petCompatFailure('pet-not-displayed', 'Pet is no longer available.')
    }

    const gate = this.locks.gate(pet.id, url.searchParams.get('lock') ?? '')

    if (!gate.ok) {
      return gate
    }

    const petId = this.publicId(pet.id)
    this.state.section('env', { ...facts, petId, ts: Date.now() })
    await this.host.execute('environment', active, { facts })

    return { ok: true, ...facts, petId }
  }
  private async refuseSleep(route: string, method: string, url: URL) {
    const id = url.searchParams.get('pet')?.trim()

    if (!id) {
      return
    }

    const pets = this.host.snapshot().pets
    const pet = pets.find(item => item.id === id || petCompatId(item, pets) === id)

    if (!pet || !petSleepGated(route, method, pet, this.locks.deadline(pet.id))) {
      return
    }

    const text = selectVideoPetSleepText(normalizeVideoPetSpeech(pet.settings.speech), 'sleepRefuseTexts')

    if (text !== undefined) {
      this.state.pet(this.publicId(pet.id), 'say', { text, anim: false })
      await this.host.execute('sleep-refuse', pet, { text })
    }

    return petCompatFailure('sleeping', 'Pet is sleeping.')
  }
  private async route(
    route: string,
    method: string,
    url: URL,
    body: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<{ status?: number; body: unknown }> {
    const refusal = await this.refuseSleep(route, method, url)

    if (refusal) {
      return { body: refusal }
    }

    const hostRoute = await petHostRoute(route, method, body, signal, {
      state: this.state,
      models: this.host.models,
      visible: visible => this.host.pageVisible?.(visible),
      focus: sessionId => this.host.execute('focus-session', undefined, { sessionId })
    })

    if (hostRoute) {
      return hostRoute
    }

    if (route === 'pet-avatar') {
      if (method !== 'POST') {
        return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
      }

      try {
        petAvatarBytes(body.base64)
      } catch (error) {
        if (error instanceof PetAvatarError) {
          return {
            status: error.reason === 'payload-too-large' ? 413 : 200,
            body: petCompatFailure(error.reason, error.message)
          }
        }

        throw error
      }

      return {
        body: await this.host.execute('pet-avatar', undefined, {
          ...body,
          entry: url.searchParams.get('root')?.trim() ?? ''
        })
      }
    }

    const media = petMediaRoute(route, method, request => this.host.readMedia?.(request), url)

    if (media) {
      return media
    }

    if (route === 'attachment') {
      if (method !== 'GET') {
        return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
      }

      const id = url.searchParams.get('id') ?? ''

      if (!/^sha256:[a-f0-9]{64}$/.test(id)) {
        return { status: 400, body: petCompatFailure('bad-request', 'Invalid image id.') }
      }

      const image = this.host.readImage?.(id)

      return image ? { body: image } : { status: 404, body: petCompatFailure('not-found', 'Image not found.') }
    }

    if (route === 'chat' || route === 'chat/memory') {
      return this.chatRoute(route, method, url, body, signal)
    }

    if (route === 'todos' || route.startsWith('todos/')) {
      return this.todosRoute(route, method, body)
    }

    const receipt = /^playback\/([^/]+)(\/report)?$/.exec(route)

    if (receipt) {
      return this.playbackRoute(receipt[1], !!receipt[2], method, url, body, signal)
    }

    const methods: Record<string, string[]> = {
      'voice/voices': ['GET'],
      'voice/speak': ['POST'],
      'voice/hear-providers': ['GET'],
      'voice/hear': ['POST'],
      'balance/providers': ['GET'],
      balance: ['POST'],
      environment: ['POST'],
      'memory/providers': ['GET'],
      state: ['GET'],
      config: ['GET', 'PUT', 'POST'],
      'config/defaults': ['GET'],
      'config/meta': ['GET'],
      'pet-display': ['POST'],
      'pet-config': ['POST'],
      reload: ['POST'],
      quit: ['GET', 'POST'],
      'menu/item': ['POST', 'DELETE'],
      'menu/events': ['GET'],
      'menu/click': ['POST'],
      'work-status': ['POST', 'DELETE'],
      lock: ['POST'],
      'lock/release': ['POST'],
      broadcast: ['POST'],
      whisper: ['POST'],
      anim: ['POST'],
      'bubble/clear': ['POST'],
      sleep: ['POST'],
      wake: ['POST'],
      reveal: ['POST'],
      position: ['POST'],
      throw: ['POST'],
      pose: ['GET'],
      'pose/report': ['POST']
    }

    if (!methods[route]) {
      return { status: 404, body: petCompatFailure('not-found', 'Unknown endpoint.') }
    }

    if (!methods[route].includes(method)) {
      return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
    }

    const providers = this.cordis.providers

    const services: Record<string, () => unknown> = {
      'voice/voices': () => ({ ok: true, ...providers.voiceCatalog() }),
      'voice/hear-providers': () => ({ ok: true, ...providers.speech.list() }),
      'balance/providers': () => ({ ok: true, ...providers.balance.list() }),
      'memory/providers': () => ({ ok: true, ...providers.api().memory.list() }),
      'voice/speak': () =>
        providers.speak(
          { ...body, voice: body.voice ?? this.host.snapshot().pets[0]?.settings.speech?.voiceName },
          signal
        ),
      'voice/hear': () => providers.hear(body, signal)
    }

    if (services[route]) {
      return { body: await services[route]() }
    }

    if (route === 'state') {
      const since = url.searchParams.get('since'),
        timeout = url.searchParams.get('timeout')

      if (since === null && timeout === null) {
        return { body: this.state.read() }
      }

      if (
        since === null ||
        timeout === null ||
        !/^\d+$/.test(since) ||
        !/^\d+$/.test(timeout) ||
        !Number.isSafeInteger(Number(since)) ||
        Number(timeout) > 10_000
      ) {
        return { body: petCompatFailure('bad-request', 'since and timeout (0–10000ms) must be provided together.') }
      }

      return { body: await this.state.wait(Number(since), Number(timeout), signal) }
    }

    if (route === 'quit') {
      return {
        body:
          method === 'GET'
            ? { canQuit: false }
            : petCompatFailure('unsupported', 'The embedded pet cannot quit Hermes.')
      }
    }

    if (route === 'config/defaults' || route === 'config/meta') {
      return { body: await this.host.execute(route, undefined, {}) }
    }

    if (route === 'pet-config') {
      return { body: await this.host.execute(route, undefined, body) }
    }

    if (route === 'pet-display' || route === 'reload') {
      return { body: await this.host.execute(route, undefined, body) }
    }

    if (route === 'config') {
      return {
        body: await this.host.execute(
          method === 'GET' ? 'config' : method === 'POST' ? 'config-reset' : 'config-save',
          undefined,
          body
        )
      }
    }

    if (route.startsWith('menu/')) {
      return { body: await this.menu(route, method, url, body, signal) }
    }

    if (route === 'work-status') {
      if (method === 'DELETE') {
        this.task = null
        await this.host.execute('work-status', undefined, { state: null })
        this.externalWork = undefined
        this.syncWork(this.nativeWork)

        return { status: 204, body: null }
      }

      if (
        !VIDEO_PET_WORK_STATES.includes(body.state as never) ||
        (body.task !== undefined && body.task !== null && typeof body.task !== 'string')
      ) {
        return { body: petCompatFailure('bad-request', 'Invalid work state or task.') }
      }

      if (typeof body.task === 'string' && Array.from(body.task).length > 2000) {
        return { body: petCompatFailure('bad-request', 'Task is too long.') }
      }

      if (body.task !== undefined) {
        this.task = typeof body.task === 'string' ? body.task.trim() || null : null
      }

      const next = { state: body.state, task: this.task }
      await this.host.execute('work-status', undefined, next)
      this.externalWork = { ...next, state: body.state as WorkFrame['state'], sessionId: null }
      this.syncWork(this.nativeWork)

      return { body: next }
    }

    if (route === 'environment' && !url.searchParams.get('pet')?.trim()) {
      return { body: await this.refreshEnvironment(url, undefined, signal) }
    }

    if (route === 'balance' && !url.searchParams.get('pet')?.trim()) {
      return { body: await this.refreshBalance(undefined, signal) }
    }

    if (route === 'reveal') {
      return { body: await this.host.execute('reveal', undefined, {}) }
    }

    const input = petScriptInput(route, body)

    if (!input.ok) {
      return { body: input }
    }

    body = input.body

    if (!url.searchParams.get('pet')?.trim()) {
      return { body: petCompatFailure('pet-required', 'pet is required.') }
    }

    const pet = this.pet(url)

    if (!pet) {
      return { body: petCompatFailure('unknown-pet', 'Pet not found.') }
    }

    if (route === 'anim') {
      const error = petScriptAsset(pet, body)

      if (error) {
        return { body: error }
      }
    }

    if (route === 'pose/report') {
      const pose = videoPetPose(body)

      if (!pose) {
        return { body: petCompatFailure('bad-request', 'Supply finite x/y and facing left/right.') }
      }

      this.poses.set(this.publicId(pet.id), pose)

      return { body: { ok: true } }
    }

    if (route === 'pose') {
      const display = { app: 'web', desktop: 'desktop', both: 'both', hidden: 'none' }[pet.settings.placement]

      if (display !== 'desktop' && display !== 'both') {
        return {
          body: { ...petCompatFailure('pet-not-displayed', 'Desktop pose requires a desktop pet.'), display }
        }
      }

      const id = this.publicId(pet.id)
      const live = this.host.readPose?.(pet.id)

      if (live) {
        this.poses.set(id, live)
      }

      const pose = this.poses.get(id)

      return {
        body: pose
          ? { ok: true, petId: id, ...pose }
          : petCompatFailure('pose-unavailable', 'No desktop pose has been reported.')
      }
    }

    const surface = url.searchParams.get('surface')

    if (
      ['lock', 'broadcast', 'bubble/clear', 'position', 'anim', 'throw', 'whisper', 'balance', 'environment'].includes(
        route
      )
    ) {
      if (!surface || !['web', 'desktop', 'both', 'any'].includes(surface)) {
        return { body: petCompatFailure('bad-request', 'surface is required: web / desktop / both / any.') }
      }

      const display = { app: 'web', desktop: 'desktop', both: 'both', hidden: 'none' }[pet.settings.placement]

      if (surface !== 'any' && display !== 'both' && display !== surface) {
        return {
          body: {
            ...petCompatFailure('pet-not-displayed', 'The pet is not displayed on the requested surface.'),
            display
          }
        }
      }
    }

    if (route === 'lock/release') {
      return { body: this.locks.release(pet.id, body) }
    }

    if (route === 'lock') {
      const result = this.locks.acquire(pet.id, body)

      if (result.ok) {
        await this.host.execute('wake', pet, {})
      }

      return { body: result.ok ? { ...result, petId: this.publicId(pet.id) } : result }
    }

    if (
      ['broadcast', 'whisper', 'bubble/clear', 'position', 'anim', 'throw', 'balance', 'environment'].includes(route)
    ) {
      const gate = this.locks.gate(pet.id, url.searchParams.get('lock') ?? '')

      if (!gate.ok) {
        return { body: gate }
      }
    }

    if (route === 'environment') {
      return { body: await this.refreshEnvironment(url, pet, signal) }
    }

    if (route === 'balance') {
      return { body: await this.refreshBalance(pet, signal) }
    }

    if (route === 'whisper') {
      return {
        body: await this.host.execute(
          route,
          pet,
          { ...body, surface, image: url.searchParams.get('image') ?? undefined },
          signal
        )
      }
    }

    return { body: await this.host.execute(route, pet, { ...body, surface }) }
  }
  private async chatRoute(route: string, method: string, url: URL, body: Record<string, unknown>, signal: AbortSignal) {
    if (!['GET', 'DELETE', ...(route === 'chat' ? ['POST'] : [])].includes(method)) {
      return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
    }

    if (!this.chat) {
      return { body: petCompatFailure('provider-missing', 'Pet chat service is unavailable.') }
    }

    if (route === 'chat/memory') {
      return { body: this.chat.orphans(method === 'DELETE') }
    }

    if (!url.searchParams.get('pet')?.trim()) {
      return { body: petCompatFailure('pet-required', 'pet is required.') }
    }

    const pet = this.pet(url)

    if (!pet) {
      return { body: petCompatFailure('unknown-pet', 'Pet not found.') }
    }

    if (method === 'POST') {
      const surface = url.searchParams.get('surface')

      if (!surface || !['web', 'desktop', 'both', 'any'].includes(surface)) {
        return { body: petCompatFailure('bad-request', 'surface is required: web / desktop / both / any.') }
      }

      const display = { app: 'web', desktop: 'desktop', both: 'both', hidden: 'none' }[pet.settings.placement]

      if (surface !== 'any' && display !== 'both' && display !== surface) {
        return {
          body: {
            ...petCompatFailure('pet-not-displayed', 'The pet is not displayed on the requested surface.'),
            display
          }
        }
      }
    }

    if (method === 'GET') {
      const raw = url.searchParams.get('rounds'),
        rounds = raw?.trim() ? Number(raw) : undefined

      if (rounds !== undefined && (!Number.isInteger(rounds) || rounds < 0 || rounds > 200)) {
        return { body: petCompatFailure('bad-request', 'rounds must be an integer from 0 to 200.') }
      }

      return { body: this.chat.history(pet, rounds) }
    }

    if (method === 'DELETE') {
      const raw = url.searchParams.getAll('ts'),
        times = raw.map(Number)

      if (raw.some(item => !item.trim()) || times.some(item => !Number.isSafeInteger(item) || item < 0)) {
        return { body: petCompatFailure('bad-request', 'ts must be a nonnegative integer.') }
      }

      return { body: this.chat.delete(pet, times.length ? times : undefined) }
    }

    if (typeof body.text !== 'string' || !body.text.trim() || body.text.trim().length > 2000) {
      return { body: petCompatFailure('bad-request', 'text must contain 1–2000 characters.') }
    }

    let image: PetChatImage | undefined

    if (body.attachment !== undefined) {
      if (!this.host.saveImage) {
        return { body: petCompatFailure('attachment-unavailable', 'Image storage is unavailable.') }
      }

      try {
        image = this.host.saveImage(body.attachment)
      } catch (error) {
        return { body: petCompatFailure('bad-request', String(error)) }
      }
    }

    return { body: await this.chat.send(pet, body.text.trim(), signal, image) }
  }

  private async todosRoute(route: string, method: string, body: Record<string, unknown>) {
    const id = route === 'todos' ? undefined : route.slice(6)

    if (!(id === undefined ? ['GET', 'POST'] : ['PATCH', 'DELETE']).includes(method)) {
      return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
    }

    try {
      return { body: await this.host.execute('todos', undefined, { ...body, method, id }) }
    } catch (error) {
      this.host.reportError?.(String(error))

      return { body: petCompatFailure('internal-error', 'Todo storage failed.') }
    }
  }

  private async playbackRoute(
    id: string,
    report: boolean,
    method: string,
    url: URL,
    body: Record<string, unknown>,
    signal: AbortSignal
  ): Promise<{ status?: number; body: unknown }> {
    if (method !== (report ? 'POST' : 'GET')) {
      return { status: 405, body: petCompatFailure('method-not-allowed', 'Method not allowed.') }
    }

    const unknown = petCompatFailure('unknown-playback', 'Unknown playback.')

    if (report) {
      const result = this.playback.report(id, body.status, body.reason)

      return {
        body:
          result === 'unknown'
            ? unknown
            : result === 'invalid'
              ? petCompatFailure('bad-request', 'Invalid playback status.')
              : { ok: true }
      }
    }

    const record = this.playback.get(id)

    if (!record) {
      return { body: unknown }
    }

    const wait = url.searchParams.get('wait'),
      timeout = url.searchParams.get('timeout')

    if (wait === null && timeout === null) {
      return { body: { ...record, matched: false } }
    }

    const statuses =
      wait
        ?.split(',')
        .map(value => value.trim())
        .filter(Boolean) ?? []

    if (
      !statuses.length ||
      !statuses.every(petPlaybackStatus) ||
      timeout === null ||
      !/^\d+$/.test(timeout) ||
      Number(timeout) > 10000
    ) {
      return { body: petCompatFailure('bad-request', 'Supply valid wait statuses and timeout (0–10000ms).') }
    }

    return {
      body: (await this.playback.wait(id, statuses.filter(petPlaybackStatus), Number(timeout), signal)) ?? unknown
    }
  }

  private async menu(route: string, method: string, url: URL, body: Record<string, unknown>, signal: AbortSignal) {
    if (route === 'menu/item') {
      return method === 'DELETE' ? this.menus.clear(url.searchParams.get('owner') ?? '') : this.menus.register(body)
    }

    if (route === 'menu/click') {
      return {
        ok: true,
        delivered:
          typeof body.owner === 'string' &&
          typeof body.label === 'string' &&
          typeof body.pet === 'string' &&
          this.menus.click(body.owner, body.label, body.pet.trim())
      }
    }

    const owner = url.searchParams.get('owner') ?? ''
    const raw = Number(url.searchParams.get('wait'))
    const wait = Number.isFinite(raw) ? Math.min(10_000, Math.max(0, raw)) : 0
    const events = await this.menus.poll(owner, wait, signal)

    return events ? { ok: true, events } : petCompatFailure('unknown-owner', 'This owner has not registered any items.')
  }
}
