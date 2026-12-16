import { randomUUID } from 'node:crypto'
import { open } from 'node:fs/promises'
import path from 'node:path'

import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  type MenuItemConstructorOptions,
  nativeImage,
  net,
  Notification,
  protocol,
  screen,
  shell
} from 'electron'

import { fetchLocalMedia } from './media-range'
import { createNotificationRegistry } from './notification-registry'
import { petWindowOptions } from './pet-window'
import { petBalancePresentation, type PetBalanceResult } from './video-pet-balance'
import { VideoPetBubbleStore } from './video-pet-bubble-store'
import { VideoPetBubbleWindows } from './video-pet-bubble-windows'
import { capturePetScreen } from './video-pet-capture'
import type { PetDialogueRequest } from './video-pet-chat'
import { petChatImage } from './video-pet-chat-image'
import { VideoPetCompatibility } from './video-pet-compat'
import { petCompatBroadcast, petCompatId } from './video-pet-compat-actions'
import { petMotionCommand, petScriptAsset } from './video-pet-compat-motion'
import { petCompatFailure } from './video-pet-compat-state'
import { petCompatTodos } from './video-pet-compat-todos'
import { PetConfigError } from './video-pet-config'
import { installVideoPetConfigurationIpc } from './video-pet-configuration-ipc'
import { PetCredentials } from './video-pet-credentials'
import { type PetEnvironment, PetEnvironmentService, petEnvironmentText } from './video-pet-environment'
import { VideoPetExtensionSession } from './video-pet-extension-session'
import {VideoPetFeeding} from './video-pet-feeding'
import {
  recoverVideoPetEdgeDrag,
  type VideoPetDrag,
  videoPetDragBounds,
  videoPetFrame,
  videoPetHome,
  videoPetIntersects
} from './video-pet-geometry'
import { videoPetTrayEnabled } from './video-pet-host-preferences'
import { installVideoPetLegacyIpc } from './video-pet-legacy-ipc'
import { VideoPetLibrary } from './video-pet-library'
import { bindVideoPetLifecycle } from './video-pet-lifecycle'
import { collideVideoPets, stepVideoPetDrag, stepVideoPetRegion, type VideoPetFlight } from './video-pet-motion'
import { buildNativeVideoPetMenu, extensionMenu } from './video-pet-native-menu'
import { installVideoPetOrganizerIpc } from './video-pet-organizer-ipc'
import { installVideoPetPackIpc } from './video-pet-pack-ipc'
import { PetPageVisibility } from './video-pet-page-visibility'
import { VideoPetPanelWindows } from './video-pet-panel-windows'
import { type RoleMenu, type RoleProgram, safeRoleMenu } from './video-pet-plugin'
import { VideoPetPopup } from './video-pet-popup'
import { PetProviderAudio } from './video-pet-providers'
import { type VideoPetDragSample, videoPetSlingshot, videoPetThrowVelocity } from './video-pet-release'
import { type VideoPetMotionCommand, videoPetPositionPath, videoPetScriptVelocity } from './video-pet-script-motion'
import type { VideoPetChatIntent } from './video-pet-shortcut'
import { installVideoPetShortcutIpc } from './video-pet-shortcut-ipc'
import { selectVideoPetSleepText, type VideoPetSleepTextKind } from './video-pet-sleep-texts'
import { normalizeVideoPetSpeech } from './video-pet-speech'
import type { VideoPetUtterance } from './video-pet-speech'
import { videoPetDeadline } from './video-pet-todo-time'
import type {
  VideoPetAnimationCommand,
  VideoPetPanel,
  VideoPetPoint,
  VideoPetRect,
  VideoPetSleepProfile,
  VideoPetWorkState
} from './video-pet-types'
import { VIDEO_PET_WORK_STATES } from './video-pet-types'
import {
  type VideoPet,
  videoPetInApp,
  videoPetOnDesktop,
  type VideoPetResult,
  type VideoPetSnapshot
} from './video-pet-types'
import { petVoiceEvent, type VideoPetVoiceEvent } from './video-pet-voice'
import { planVideoPetWalk, type VideoPetWalkRequest } from './video-pet-walk'
import { bindVideoPetWindowSize } from './video-pet-window-size'
import { preferExternal, VideoPetWorkStatus } from './video-pet-work-status'

export const VIDEO_PET_SCHEME = 'hermes-pet'

interface OpenPetWindow {
  win: BrowserWindow
  pet: VideoPet
  hit: boolean
  drag?: VideoPetDrag & { caughtFlight: boolean }
  samples?: VideoPetDragSample[]
  flight?: VideoPetFlight
  dragFlight?: VideoPetFlight
  flightTimer?: ReturnType<typeof setInterval>
  walkTimer?: ReturnType<typeof setInterval>
  sling?: boolean
  timer?: ReturnType<typeof setInterval>
}

interface VideoPetWindowDeps {
  bundledRoles?: () => Array<{ key: string; version: string; config: string; primary?: boolean }>
  roleProgram?: (key: string, version: string) => RoleProgram | null
  roleMenu?: (pet: VideoPet, play: (command: string) => void) => MenuItemConstructorOptions[]
  secrets: { encrypt: (secret: string) => unknown; decrypt: (envelope: unknown) => string }
  mainWindow: () => BrowserWindow | null
  rendererUrl: () => string
  preload: string
  reportError: (message: string) => void
  refreshTray: () => void
  strings: () => {
    recall: string
    openApp: string
    chat: string
    hide: string
    actions: string
    sleep: string
    wake: string
    other: string
  }
}

class VideoPetWindows {
  private lastClickSound = 0
  private readonly library = new VideoPetLibrary(path.join(app.getPath('userData'), 'video-pets'))
  private readonly windows = new Map<string, OpenPetWindow>()
  private readonly sleeping = new Set<string>()
  private readonly utterances = new VideoPetBubbleStore(() => {
    if (this.snapshot) {this.publish(this.snapshot)}
  })
  private readonly todoNotifications = createNotificationRegistry()
  private reminderTimer: ReturnType<typeof setInterval> | undefined
  private readonly pageVisibility = new PetPageVisibility()
  private environment = new PetEnvironmentService((url, options) => net.fetch(url, options))
  private snapshot: VideoPetSnapshot | undefined
  private compatibility: VideoPetCompatibility | undefined
  private extensionSession?: VideoPetExtensionSession
  private compatibilityStarting?: Promise<{ ok: boolean; url?: string; error?: string }>
  private readonly facing = new Map<string, 'left' | 'right'>()
  private readonly scriptAnimations = new Map<string, VideoPetAnimationCommand & { owner: 'web' | 'desktop' }>()
  private readonly sleepSets = new Map<string, VideoPetSleepProfile>()
  private compatibilityWork: VideoPetWorkState | null = null
  private compatibilityTask?: string
  private stopLifecycle?: () => void
  private enabled = false
  private readonly work = new VideoPetWorkStatus()

  private readonly panelWindows: VideoPetPanelWindows
  private readonly bubbleWindows: VideoPetBubbleWindows
  private readonly credentials: PetCredentials
  constructor(private readonly deps: VideoPetWindowDeps) {
    this.panelWindows = new VideoPetPanelWindows({
      preload: deps.preload,
      url: deps.rendererUrl,
      error: deps.reportError,
      full: ({ scope, petId }) => {
        if (this.snapshot?.scope === scope) {this.openChat(petId)}
      },
      chat: async ({ scope, petId }, request) => {
        if (this.snapshot?.scope !== scope || !this.windows.has(petId)) {return { ok: false, reason: 'profile-inactive' }}
        this.compatibility ??= this.createCompatibility(scope)

        return this.compatibility.dialogue(petId, request)
      }
    })
    this.bubbleWindows = new VideoPetBubbleWindows({
      preload: deps.preload,
      url: deps.rendererUrl,
      error: deps.reportError
    })
    this.credentials = new PetCredentials(path.join(app.getPath('userData'), 'video-pet-credentials'), deps.secrets)
  }

  private wirePet(pet: VideoPet): VideoPet {
    const nativeWork = this.work.forPet(pet)

    const external = preferExternal(nativeWork, this.compatibilityWork)
    const workState = external ? this.compatibilityWork : nativeWork

    return {
      ...pet,
      workState,
      workTask: external ? this.compatibilityTask : this.work.task(pet),
      lockedUntil: this.compatibility?.locks.deadline(pet.id),
      externalAnimation: this.scriptAnimations.get(pet.id),
      sleeping: this.sleeping.has(pet.id),
      sleepProfile: this.sleepSets.get(pet.id),
      utterance: this.utterances.get(pet.id),
      ambientBubbles: this.utterances.ambient(pet.id)
    }
  }

  private wireSnapshot(current: VideoPetSnapshot): VideoPetSnapshot {
    return {
      ...current,
      webVisibleUntil: this.pageVisibility.deadline(),
      compatibilityUrl: this.compatibility?.url,
      compatibilityState: this.compatibility?.state.read(),
      pets: current.pets.map(pet => this.wirePet(pet))
    }
  }

  private showApp(): void {
    const win = this.deps.mainWindow()

    if (win?.isMinimized()) {
      win.restore()
    }

    win?.show()
    win?.focus()
  }

  private openChat(id: string, intent?: VideoPetChatIntent): void {
    const scope = this.snapshot?.scope
    const main = this.deps.mainWindow()

    if (!scope || !main || main.isDestroyed() || !this.snapshot?.pets.some(pet => pet.id === id)) {
      throw new Error('The video pet chat is unavailable.')
    }

    if (intent?.action !== 'hear-release' && this.refuseSleeping(id)) {return}

    if (intent?.action !== 'hear-release') {this.showApp()}
    main.webContents.send('hermes:video-pet:chat', scope, id, intent)
  }

  private setHit(entry: OpenPetWindow, hit: boolean): void {
    if (entry.hit === hit || entry.win.isDestroyed()) {
      return
    }

    entry.hit = hit
    entry.win.setIgnoreMouseEvents(!hit, { forward: true })
  }

  private boundsFor(pet: VideoPet) {
    const displays = screen.getAllDisplays()
    const primary = screen.getPrimaryDisplay().workArea

    if (!pet.desktopPosition) {
      return videoPetHome(pet.settings, primary)
    }

    const position = pet.desktopPosition
    const rect = { ...position, ...videoPetFrame(pet.settings) }

    return pet.desktopOffscreen || displays.some(item => videoPetIntersects(rect, item.bounds))
      ? rect
      : videoPetHome(pet.settings, primary)
  }

  private startWindow(pet: VideoPet): OpenPetWindow {
    const bounds = this.boundsFor(pet)

    const win = new BrowserWindow(petWindowOptions(bounds, this.deps.preload, false, true))

    const entry = { win, pet, hit: false }
    this.windows.set(pet.id, entry)
    this.bubbleWindows.update(win, this.wirePet(pet))
    bindVideoPetWindowSize(win, () => entry.pet.settings)
    win.setIgnoreMouseEvents(true, { forward: true })
    win.setAlwaysOnTop(true, 'screen-saver')
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    win.webContents.on('will-navigate', event => event.preventDefault())
    win.webContents.on('render-process-gone', () => {
      this.setHit(entry, false)

      if (!win.isDestroyed()) {
        win.destroy()
      }
    })
    win.once('ready-to-show', () => win.showInactive())
    win.on('closed', () => {
      if (this.scriptAnimations.get(pet.id)?.owner === 'desktop') {this.preemptScript(pet.id)}
      this.stopDrag(entry)
      this.stopFlight(entry)
      this.stopWalk(entry, false)

      if (this.windows.get(pet.id) === entry) {
        this.windows.delete(pet.id)
        this.deps.refreshTray()
        this.facing.delete(pet.id)
        this.compatibility?.poses.remove(petCompatId(pet, this.snapshot?.pets ?? []))
      }
    })
    void win.loadURL(this.deps.rendererUrl()).catch(error => {
      this.deps.reportError(String(error))

      if (!win.isDestroyed()) {
        win.destroy()
      }
    })

    return entry
  }

  private discardWindow(entry: OpenPetWindow): void {
    this.stopDrag(entry)
    this.stopFlight(entry)
    this.stopWalk(entry, false)

    if (!entry.win.isDestroyed()) {
      entry.win.destroy()
    }
  }

  private updateBounds(entry: OpenPetWindow): void {
    if (entry.drag || entry.flightTimer || entry.walkTimer) {
      return
    }

    const bounds = this.boundsFor(entry.pet)
    const [width, height] = entry.win.getSize()

    if (width !== bounds.width || height !== bounds.height) {
      entry.win.setResizable(true)
      entry.win.setBounds(bounds)
      entry.win.setResizable(false)
    } else {
      entry.win.setPosition(bounds.x, bounds.y)
    }
  }

  private reconcile(): void {
    const pets = new Map(this.snapshot?.pets.filter(videoPetOnDesktop).map(pet => [pet.id, pet]))

    for (const [id, entry] of this.windows) {
      if (!pets.has(id)) {
        this.discardWindow(entry)
      }
    }

    for (const pet of pets.values()) {
      const entry = this.windows.get(pet.id)

      if (!entry) {
        this.startWindow(pet)

        continue
      }

      entry.pet = pet
      this.updateBounds(entry)
      entry.win.webContents.send('hermes:video-pet:window', this.wirePet(pet))
      this.bubbleWindows.update(entry.win, this.wirePet(pet))
    }
  }

  private publish(next: VideoPetSnapshot): void {
    if (this.snapshot?.scope !== next.scope) {
      return
    }

    this.snapshot = next
    this.utterances.retain(next.pets.map(pet => pet.id))
    this.compatibility?.sync()
    this.reconcile()
    this.deps.mainWindow()?.webContents.send('hermes:video-pet:changed', this.wireSnapshot(this.snapshot))
    this.deps.refreshTray()
  }

  private organizerChanged(): void {
    if (this.snapshot) {this.panelWindows.changed(this.snapshot.scope)}

    if (this.snapshot)
      {this.deps.mainWindow()?.webContents.send('hermes:video-pet:organizer-changed', this.snapshot.scope)}
  }

  private createCompatibility(scope: string): VideoPetCompatibility {
    const environment = this.environment

    return new VideoPetCompatibility({
      workFrame: () => this.work.frame(),
      balanceServices: {
        resolveKey: reference =>
          this.snapshot?.scope === scope ? this.credentials.resolve(scope, reference) : undefined
      },
      memoryFetch: (url, options) => net.fetch(url, options),
      balanceFetch: (url, options) => net.fetch(url, options),
      pageVisible: visible => {
        if (this.snapshot?.scope !== scope) {return}
        this.pageVisibility.report(visible)
        this.publish(this.snapshot)
      },
      models: signal => {
        const main = this.deps.mainWindow(),
          compatibility = this.compatibility

        if (!main || main.isDestroyed() || !compatibility || this.snapshot?.scope !== scope)
          {return Promise.reject(Error('Open Hermes to list its models.'))}

        return compatibility.catalog.request(
          id => main.webContents.send('hermes:video-pet:models-request', scope, id),
          signal
        )
      },
      environment: options =>
        environment.read(options.ip ? '' : this.snapshot?.pets[0]?.settings.environmentCity, options.fresh),
      readImage: id => this.library.chatImage(scope, id),
      readMedia: request => this.library.compatibilityMedia(scope, request),
      saveImage: value => {
        const image = petChatImage(value, bytes => nativeImage.createFromBuffer(bytes).getSize())
        this.library.saveChatImage(scope, image)

        return image
      },
      chat: {
        environment: pet => environment.read(pet.settings.environmentCity),
        read: () => this.library.chatMemory(scope),
        save: memory => this.library.saveChatMemory(scope, memory),
        generate: (request, signal) => {
          const main = this.deps.mainWindow()

          if (!main || main.isDestroyed() || !this.compatibility || this.snapshot?.scope !== scope)
            {return Promise.reject(Error('Open Hermes to use its chat service.'))}

          return this.compatibility.model.request(
            id => main.webContents.send('hermes:video-pet:chat-request', scope, id, request),
            signal
          )
        }
      },
      audio: (request, signal) => {
        const main = this.deps.mainWindow()

        if (!main || main.isDestroyed() || !this.compatibility || this.snapshot?.scope !== scope)
          {return Promise.reject(Error('Open Hermes to use its audio services.'))}

        return this.compatibility.audio.request(
          id => main.webContents.send('hermes:video-pet:audio-request', scope, id, request),
          signal
        )
      },
      stateChanged: state => this.deps.mainWindow()?.webContents.send('hermes:video-pet:compat-state', scope, state),
      readPose: id => {
        const entry = this.windows.get(id),
          facing = this.facing.get(id)

        if (!entry || entry.win.isDestroyed() || !facing) {return null}

        const bounds = entry.win.getBounds(),
          area = screen.getDisplayMatching(bounds).workArea

        return {
          x: (bounds.x + bounds.width / 2 - area.x) / area.width,
          y: (bounds.y + bounds.height / 2 - area.y) / area.height,
          facing
        }
      },
      reportError: this.deps.reportError,
      snapshot: () => (this.snapshot?.scope === scope ? this.wireSnapshot(this.snapshot) : { scope, pets: [] }),
      lockChanged: (id, deadline) => {
        const entry = this.windows.get(id)

        if (entry && deadline) {
          this.stopDrag(entry)
          this.stopFlight(entry)
          this.stopWalk(entry, false)
        }

        if (this.snapshot) {this.publish(this.snapshot)}
      },
      execute: (action, pet, body, signal) =>
        this.snapshot?.scope === scope
          ? this.compatibilityCommand(action, pet, body, signal)
          : petCompatFailure('profile-inactive', 'The pet profile changed.')
    })
  }

  private startCompatibility(scope: string, port: number): Promise<{ ok: boolean; url?: string; error?: string }> {
    if (this.compatibilityStarting) {return this.compatibilityStarting}
    const pending = this.openCompatibility(scope, port)
    this.compatibilityStarting = pending
    void pending.finally(() => {
      if (this.compatibilityStarting === pending) {this.compatibilityStarting = undefined}
    })

    return pending
  }

  private async openCompatibility(scope: string, port: number): Promise<{ ok: boolean; url?: string; error?: string }> {
    // Chat, credentials and transcription can already own a runtime with no HTTP listener.
    const created = !this.compatibility?.url
    let instance: VideoPetCompatibility | undefined

    try {
      const settings = this.library.compatibilitySettings(scope)
      this.compatibility ??= this.createCompatibility(scope)
      instance = this.compatibility
      const current = () => this.compatibility === instance && this.snapshot?.scope === scope

      const extensions =
        this.extensionSession ?? new VideoPetExtensionSession(this.library, scope, instance.cordis, current)

      this.extensionSession = extensions
      const url = await instance.start(port)

      if (!current()) {throw Error('The pet profile changed.')}

      if (created) {await extensions.restore()}

      if (!current()) {throw Error('The pet profile changed.')}
      this.library.saveCompatibilitySettings(scope, {
        ...this.library.compatibilitySettings(scope),
        enabled: true,
        port: created ? port : settings.port
      })
      this.publish(this.snapshot!)

      return { ok: true, url }
    } catch (error) {
      if (created && instance) {
        instance.close()

        if (this.compatibility === instance) {
          this.compatibility = undefined
          this.extensionSession = undefined
        }
      }

      return { ok: false, error: String(error) }
    }
  }

  private compatibilityCommand(
    action: string,
    pet: VideoPet | undefined,
    body: Record<string, unknown>,
    signal?: AbortSignal
  ): unknown {
    const commands: Record<string, () => unknown> = {
      'sleep-refuse': () => {
        this.utterances.set(pet!.id, {
          id: randomUUID(),
          text: String(body.text),
          anim: false,
          source: 'notify',
          expiresAt: Date.now() + 10000
        })
        this.publish(this.snapshot!)

        return { ok: true }
      },
      'focus-session': () => {
        const main = this.deps.mainWindow()

        if (!main || main.isDestroyed()) {return petCompatFailure('generate-error', 'Hermes window is unavailable.')}
        this.showApp()

        return { ok: true }
      },
      config: () => this.library.compatibilityConfig(this.snapshot!.scope),
      'config/defaults': () => ({ main: this.library.defaultMainConfig(this.snapshot!.scope) }),
      'config/meta': () => this.library.compatibilityMeta(this.snapshot!.scope),
      'config-reset': () => {
        try {
          const next = this.library.resetMainConfig(this.snapshot!.scope)
          this.publish(next)

          for (const pet of next.pets) {if (pet.settings.placement === 'hidden') {this.preemptScript(pet.id)}}

          return this.library.compatibilityConfig(next.scope)
        } catch (error) {
          return petCompatFailure(error instanceof PetConfigError ? error.reason : 'generate-error', String(error))
        }
      },
      'config-save': () => {
        try {
          const next = this.library.saveMainConfig(this.snapshot!.scope, body)
          this.publish(next)

          for (const pet of next.pets) {if (pet.settings.placement === 'hidden') {this.preemptScript(pet.id)}}

          return this.library.compatibilityConfig(next.scope)
        } catch (error) {
          return petCompatFailure(error instanceof PetConfigError ? error.reason : 'generate-error', String(error))
        }
      },
      'pet-avatar': () => {
        try {
          const next = this.library.saveAvatar(this.snapshot!.scope, String(body.entry), body.base64)
          this.publish(next)

          return { ok: true }
        } catch (error) {
          return petCompatFailure(error instanceof PetConfigError ? error.reason : 'generate-error', String(error))
        }
      },
      'pet-config': () => {
        try {
          const next = this.library.replaceInstances(this.snapshot!.scope, body.entry, body.pets)
          this.publish(next)

          for (const pet of next.pets) {if (pet.settings.placement === 'hidden') {this.preemptScript(pet.id)}}

          return this.library.compatibilityConfig(next.scope)
        } catch (error) {
          return petCompatFailure(error instanceof PetConfigError ? error.reason : 'generate-error', String(error))
        }
      },
      'chat-read': () =>
        this.deps.mainWindow()?.webContents.send('hermes:video-pet:read-aloud', this.snapshot!.scope, pet!.id, true),
      todos: () => {
        const result = petCompatTodos(
          this.library,
          this.snapshot!.scope,
          String(body.method),
          typeof body.id === 'string' ? body.id : undefined,
          body
        )

        if (body.method !== 'GET' && result.ok) {this.organizerChanged()}

        return result
      },
      'pet-display': () => {
        const id = typeof body.id === 'string' ? body.id.trim() : ''

        if (!id) {return petCompatFailure('pet-required', 'Pet id is required.')}
        const placements = { web: 'app', desktop: 'desktop', both: 'both', none: 'hidden' } as const

        if (typeof body.display !== 'string' || !Object.hasOwn(placements, body.display))
          {return petCompatFailure('bad-request', 'display must be web / desktop / both / none.')}

        const target = this.snapshot!.pets.find(item => item.id === id || petCompatId(item, this.snapshot!.pets) === id)

        if (!target) {return petCompatFailure('unknown-pet', 'Pet not found.')}
        const placement = placements[body.display as keyof typeof placements]
        this.publish(this.library.update(this.snapshot!.scope, target.id, { placement }))

        if (placement === 'hidden') {this.preemptScript(target.id)}

        return this.library.compatibilityConfig(this.snapshot!.scope)
      },
      reload: () => {
        this.publish(this.library.reload(this.snapshot!.scope))

        return { reloading: true }
      },
      'work-status': () => {
        this.compatibilityWork = body.state as VideoPetWorkState | null
        this.compatibilityTask = typeof body.task === 'string' ? body.task : undefined

        if (this.snapshot) {this.publish(this.snapshot)}

        return { ok: true }
      },
      whisper: () => {
        const imageName = typeof body.image === 'string' ? body.image.trim() : ''
        const image = imageName ? pet!.images?.find(image => image.name === imageName) : undefined

        if (imageName && !image) {return petCompatFailure('unknown-image', 'Image not found in this pack.')}
        const main = this.deps.mainWindow()

        if (!main || main.isDestroyed())
          {return petCompatFailure('provider-missing', 'Open Hermes to generate a whisper.')}

        const scope = this.snapshot!.scope

        return this.compatibility!.whispers.request(
          requestId =>
            main.webContents.send(
              'hermes:video-pet:whisper',
              scope,
              pet!.id,
              image?.id,
              requestId,
              body.surface === 'web' || body.surface === 'desktop' ? body.surface : undefined
            ),
          signal
        )
      },
      environment: () => {
        if (pet) {this.showEnvironment(pet, body.facts as PetEnvironment)}

        return { ok: true }
      },
      balance: () => {
        const targets = pet ? [pet] : this.snapshot!.pets.filter(item => item.settings.balanceEnabled !== false)

        for (const target of targets) {
          if (this.sleeping.has(target.id) || this.compatibility?.locks.deadline(target.id)) {continue}
          const view = petBalancePresentation(body.result as PetBalanceResult)
          const names = view.tier === undefined ? [] : (target.balanceActions?.[view.tier] ?? [])
          const name = names[Math.floor(Math.random() * names.length)]
          const clip = target.clips.find(clip => clip.name === name)

          if (clip) {
            this.windows.get(target.id)?.win.webContents.send('hermes:video-pet:play', clip.id)
            this.deps
              .mainWindow()
              ?.webContents.send('hermes:video-pet:app-menu-action', this.snapshot!.scope, target.id, clip.id)
          }

          this.utterances.set(target.id, {
            id: randomUUID(),
            text: view.text,
            balance: body.result as PetBalanceResult,
            source: 'notify',
            expiresAt: Date.now() + 10000
          })
        }

        this.publish(this.snapshot!)

        return { ok: true }
      },
      broadcast: () => this.compatibilityBroadcast(pet!, body),
      anim: () => this.compatibilityAnimation(pet!, body),
      'bubble/clear': () => {
        this.utterances.delete(pet!.id)
        this.compatibility?.state.pet(petCompatId(pet!, this.snapshot!.pets), 'say', { clear: true })
        this.publish(this.snapshot!)

        return { ok: true }
      },
      sleep: () => {
        if (this.compatibility?.locks.deadline(pet!.id))
          {return petCompatFailure('locked', 'This pet is occupied and cannot sleep.')}

        if (!pet!.sleepProfiles?.length)
          {return petCompatFailure('no-sleep-animations', 'This pack has no sleep animation.')}

        const changed = !this.sleeping.has(pet!.id)
        this.setSleeping(pet!.id, true)
        const names = this.sleepSets.get(pet!.id)!

        return { ok: true, sleeping: true, changed, start: names.start[0], loop: names.loop[0], end: names.end[0] }
      },
      wake: () => {
        const changed = this.sleeping.has(pet!.id)
        this.setSleeping(pet!.id, false)

        return { ok: true, sleeping: false, changed }
      },
      reveal: () => {
        const main = this.deps.mainWindow()

        if (!main || main.isDestroyed()) {return { revealed: false, reason: 'window-unavailable' }}
        this.showApp()

        return { revealed: true }
      },
      position: () => this.compatibilityMotion('position', pet!, body),
      throw: () => this.compatibilityMotion('throw', pet!, body)
    }

    return commands[action]?.() ?? petCompatFailure('unsupported', 'This endpoint is not implemented yet.')
  }

  private compatibilityAnimation(pet: VideoPet, body: Record<string, unknown>): unknown {
    const name = typeof body.name === 'string' ? body.name.trim() : ''
    const url = typeof body.url === 'string' ? body.url.trim() : ''
    const error = petScriptAsset(pet, body)

    if (error) {return error}
    const clip = url ? { id: randomUUID(), name: url, url } : pet.clips.find(clip => clip.name === name)

    if (!clip) {return petCompatFailure('unknown-animation', 'Animation not found in this pet pack.')}
    const record = this.compatibility!.playback.create(petCompatId(pet, this.snapshot!.pets), url || name)
    const surface = body.surface === 'web' || body.surface === 'desktop' ? body.surface : 'both'
    const owner = surface === 'web' ? 'web' : this.windows.has(pet.id) ? 'desktop' : 'web'
    this.scriptAnimations.set(pet.id, {
      playbackId: record.playbackId,
      clip,
      facing: body.facing === 'left' || body.facing === 'right' ? body.facing : undefined,
      surface,
      owner
    })
    this.publish(this.snapshot!)
    this.compatibility!.state.pet(record.petId, 'anim', {
      ...(url ? { url } : { name }),
      playbackId: record.playbackId,
      ...(body.facing == null ? {} : { facing: body.facing })
    })

    return { ok: true, playbackId: record.playbackId }
  }

  private compatibilityBroadcast(pet: VideoPet, body: Record<string, unknown>): unknown {
    const value = petCompatBroadcast(pet, body)

    if (!value.ok) {return value}

    if (value.duration > 0) {this.utterances.set(pet.id, value.utterance)}
    this.publish(this.snapshot!)
    this.compatibility?.state.pet(petCompatId(pet, this.snapshot!.pets), 'say', value.leaf)

    if (value.animate) {
      const names = pet.eventActionGroups?.find(group => group.name === 'whisper')?.clips ?? []
      const clip = pet.clips.find(clip => names.includes(clip.name))

      if (clip) {
        if (body.surface !== 'web') {this.windows.get(pet.id)?.win.webContents.send('hermes:video-pet:play', clip.id)}

        if (body.surface !== 'desktop')
          {this.deps
            .mainWindow()
            ?.webContents.send('hermes:video-pet:app-menu-action', this.snapshot!.scope, pet.id, clip.id)}
      }
    }

    if (value.speak && value.duration)
      {this.deps.mainWindow()?.webContents.send('hermes:video-pet:read-aloud', this.snapshot!.scope, pet.id, false)}

    return { ok: true }
  }

  private compatibilityMotion(route: 'position' | 'throw', pet: VideoPet, body: Record<string, unknown>): unknown {
    const command = petMotionCommand(route, body)

    if ('reason' in command) {return command}
    this.dispatchMotion(pet, command, body.surface)
    const id = petCompatId(pet, this.snapshot!.pets)

    if (command.kind === 'throw') {
      this.compatibility?.state.pet(id, 'throw', { angle: command.angle, power: command.power })

      return { ok: true }
    }

    const { x, y, mode, duration } = command
    this.compatibility?.state.pet(id, 'position', { x, y, mode, ...(mode === 'line' ? { duration } : {}) })

    return { ok: true, x, y }
  }

  private dispatchMotion(pet: VideoPet, command: VideoPetMotionCommand, surface: unknown): void {
    if (surface !== 'desktop' && videoPetInApp(pet))
      {this.deps.mainWindow()?.webContents.send('hermes:video-pet:motion', this.snapshot!.scope, pet.id, command)}

    const entry = surface === 'web' ? undefined : this.windows.get(pet.id)

    if (!entry) {return}
    this.stopDrag(entry)
    this.stopFlight(entry)
    this.stopWalk(entry, false)
    const frame = entry.win.getBounds()

    if (command.kind === 'throw') {
      this.launchFlight(
        entry,
        frame,
        videoPetScriptVelocity(command.angle, command.power, pet.settings.physics.throwPower)
      )

      return
    }

    const area = screen.getDisplayMatching(frame).workArea

    const target = {
      x: area.x + command.x * area.width - frame.width / 2,
      y: area.y + command.y * area.height - frame.height / 2
    }

    const step = videoPetPositionPath(frame, target, command, pet.settings.physics.throwPower)
    const start = performance.now()

    const advance = () => {
      if (entry.win.isDestroyed()) {
        this.stopFlight(entry)

        return
      }

      const point = step(performance.now() - start)
      entry.win.setPosition(Math.round(point.x), Math.round(point.y))

      if (point.done) {
        this.stopFlight(entry)
        this.storeWindowPosition(entry, false)
      }
    }

    entry.flightTimer = setInterval(advance, 16)
    advance()
  }

  private preemptScript(id: string): void {
    this.compatibility?.locks.drop(id)
    const pet = this.snapshot?.pets.find(pet => pet.id === id)

    if (pet) {this.compatibility?.playback.cancel(petCompatId(pet, this.snapshot!.pets), 'preempted')}

    if (this.scriptAnimations.delete(id) && this.snapshot) {this.publish(this.snapshot)}
  }

  private stopDrag(entry: OpenPetWindow): void {
    clearInterval(entry.timer)
    entry.timer = undefined
    entry.drag = undefined
    entry.samples = undefined
    entry.dragFlight = undefined
  }

  private stopFlight(entry: OpenPetWindow): void {
    clearInterval(entry.flightTimer)
    entry.flightTimer = undefined
    entry.flight = undefined

    if (!entry.win.isDestroyed())
      {entry.win.webContents.send('hermes:video-pet:physics-frame', { vx: 0, vy: 0, active: false })}
  }

  private stopWalk(entry: OpenPetWindow, remember: boolean): void {
    if (!entry.walkTimer) {
      return
    }

    clearInterval(entry.walkTimer)
    entry.walkTimer = undefined

    if (remember) {
      this.storeWindowPosition(entry, false)
    }
  }

  private walk(entry: OpenPetWindow, request: VideoPetWalkRequest | null): void {
    this.stopWalk(entry, true)

    if (!request || entry.drag || entry.flightTimer || entry.pet.desktopOffscreen || this.sleeping.has(entry.pet.id)) {
      return
    }

    const origin = entry.win.getBounds()
    const plan = planVideoPetWalk(entry.pet, origin, screen.getDisplayMatching(origin).workArea, request)

    if (!plan) {
      return
    }

    const start = performance.now()
    entry.walkTimer = setInterval(() => {
      const elapsed = performance.now() - start
      entry.win.setPosition(plan.xAt(elapsed), origin.y)

      if (elapsed >= plan.durationMs) {
        this.stopWalk(entry, true)
      }
    }, 16)
  }

  private storeWindowPosition(entry: OpenPetWindow, offscreen: boolean): void {
    if (!this.snapshot || entry.win.isDestroyed()) {
      return
    }

    const { x, y } = entry.win.getBounds()

    try {
      this.publish(this.library.position(this.snapshot.scope, entry.pet.id, { x, y }, offscreen))
    } catch (error) {
      this.deps.reportError(String(error))
      this.updateBounds(entry)
    }
  }

  private dragFrame(entry: OpenPetWindow, ms: number): void {
    if (!entry.drag || entry.win.isDestroyed()) {
      return
    }

    const cursor = screen.getCursorScreenPoint()
    const time = performance.now()
    entry.samples = [...(entry.samples ?? []).filter(sample => sample.time >= time - 200), { ...cursor, time }]

    const next = videoPetDragBounds(
      entry.drag,
      cursor,
      screen.getAllDisplays().map(display => display.bounds),
      ms
    )

    const [x, y] = entry.win.getPosition()
    entry.dragFlight = stepVideoPetDrag(
      entry.dragFlight ?? { x, y, vx: 0, vy: 0 },
      next,
      ms / 1000,
      entry.pet.settings.physics
    )
    const position = { x: Math.round(entry.dragFlight.x), y: Math.round(entry.dragFlight.y) }

    if (x !== position.x || y !== position.y) {entry.win.setPosition(position.x, position.y)}
  }

  private collideWithPet(entry: OpenPetWindow, origin: VideoPetRect, movement: VideoPetFlight) {
    if (!entry.pet.settings.physics.petCollision) {return null}

    for (const other of this.windows.values()) {
      if (
        other === entry ||
        other.win.isDestroyed() ||
        other.drag ||
        this.sleeping.has(other.pet.id) ||
        !other.pet.settings.physics.petCollision
      )
        {continue}

      const frame = other.win.getBounds()

      const collision = collideVideoPets(
        movement,
        origin,
        entry.pet.bodyWidthRatio,
        other.flight ?? { x: frame.x, y: frame.y, vx: 0, vy: 0 },
        frame,
        other.pet.bodyWidthRatio
      )

      if (!collision) {continue}
      other.win.setPosition(Math.round(collision.other.x), Math.round(collision.other.y))

      if (other.flightTimer) {other.flight = collision.other}
      else if (Math.hypot(collision.other.vx, collision.other.vy) > 0)
        {this.launchFlight(
          other,
          { ...frame, x: collision.other.x, y: collision.other.y },
          { x: collision.other.vx, y: collision.other.vy }
        )}
      else {this.storeWindowPosition(other, false)}

      return collision
    }

    return null
  }

  private launchFlight(entry: OpenPetWindow, origin: VideoPetRect, velocity: VideoPetPoint): void {
    if (Math.hypot(velocity.x, velocity.y) === 0) {
      this.storeWindowPosition(entry, false)

      return
    }

    this.stopFlight(entry)
    this.stopWalk(entry, false)
    const lockedId = screen.getDisplayMatching(origin).id
    entry.flight = { x: origin.x, y: origin.y, vx: velocity.x, vy: velocity.y }
    let last = performance.now()
    entry.win.webContents.send('hermes:video-pet:physics-frame', { vx: velocity.x, vy: velocity.y, active: true })
    entry.flightTimer = setInterval(() => {
      if (entry.win.isDestroyed() || !entry.flight) {
        this.stopFlight(entry)

        return
      }

      const now = performance.now(),
        displays = screen.getAllDisplays()

      const frame = {
        ...entry.win.getBounds(),
        width: entry.pet.settings.width,
        height: (entry.pet.settings.width * 9) / 16
      }

      const locked = entry.pet.settings.physics.confineToScreen
        ? displays.findIndex(display => display.id === lockedId)
        : -1

      const { next, impact, rest } = stepVideoPetRegion(
        entry.flight,
        (now - last) / 1000,
        frame,
        displays.map(display => display.workArea),
        displays.map(display => display.bounds),
        entry.pet.bodyWidthRatio,
        entry.pet.settings.physics,
        locked
      )

      const collision = this.collideWithPet(entry, frame, next)
      entry.flight = collision?.next ?? next
      last = now
      entry.win.setPosition(Math.round(entry.flight.x), Math.round(entry.flight.y))
      entry.win.webContents.send('hermes:video-pet:physics-frame', {
        vx: entry.flight.vx,
        vy: entry.flight.vy,
        active: true,
        impact: Math.max(impact, collision?.speed ?? 0)
      })

      if (rest && !collision) {
        this.stopFlight(entry)
        this.storeWindowPosition(entry, false)
      }
    }, 16)
  }

  private startDrag(entry: OpenPetWindow): void {
    const cursor = screen.getCursorScreenPoint()
    const caughtFlight = !!entry.flight
    this.stopFlight(entry)
    this.stopWalk(entry, true)
    entry.sling = false
    entry.drag = { start: cursor, origin: entry.win.getBounds(), overshoot: { x: 0, y: 0 }, caughtFlight }
    entry.samples = [{ ...cursor, time: performance.now() }]
    let last = performance.now()
    entry.timer = setInterval(() => {
      const now = performance.now()
      this.dragFrame(entry, now - last)
      last = now
    }, 16)
    this.setHit(entry, true)
  }

  private drag(entry: OpenPetWindow, phase: unknown): void {
    if (phase === 'start' && !entry.drag) {
      this.preemptScript(entry.pet.id)
      this.startDrag(entry)

      return
    }

    if ((phase !== 'end' && phase !== 'cancel') || !entry.drag || !this.snapshot) {
      return
    }

    this.dragFrame(entry, 0)

    // Moving a window out from under Chromium can drop pointer capture mid-drag.
    // Carry an intentional drag at the outer edge through to the offscreen position.
    if (phase === 'cancel') {
      const position = recoverVideoPetEdgeDrag(
        entry.drag,
        screen.getCursorScreenPoint(),
        screen.getAllDisplays().map(display => display.bounds)
      )

      if (position) {
        entry.win.setPosition(position.x, position.y)
      }
    }

    const bounds = entry.win.getBounds()
    const { origin, caughtFlight } = entry.drag
    const offscreen = screen.getAllDisplays().every(display => !videoPetIntersects(bounds, display.bounds))
    const power = entry.pet.settings.physics.throwPower

    const velocity = entry.sling
      ? videoPetSlingshot(origin, bounds, power)
      : videoPetThrowVelocity(entry.samples ?? [], power, performance.now())

    entry.sling = undefined
    this.stopDrag(entry)

    if (bounds.x === origin.x && bounds.y === origin.y) {
      if (caughtFlight) {
        this.storeWindowPosition(entry, offscreen)
      } else {
        this.updateBounds(entry)
      }
    } else if (offscreen || phase === 'cancel') {
      this.storeWindowPosition(entry, offscreen)
    } else {
      this.launchFlight(entry, bounds, velocity)
    }
  }

  private recall(id: string): void {
    if (!this.snapshot) {
      return
    }

    const entry = this.windows.get(id)

    if (entry) {
      this.stopDrag(entry)
      this.stopFlight(entry)
      this.stopWalk(entry, false)
    }

    this.publish(this.library.recall(this.snapshot.scope, id))
  }

  private runMenuAction(action: () => void): void {
    try {
      action()
    } catch (error) {
      this.deps.reportError(String(error))
    }
  }

  private openPanel(panel: VideoPetPanel | 'chat', id?: string): void {
    const entry = id ? this.windows.get(id) : undefined

    if ((panel === 'todos' || panel === 'notes' || panel === 'chat') && entry && this.snapshot) {
      this.panelWindows.open(entry.win, {
        scope: this.snapshot.scope,
        petId: entry.pet.id,
        name: entry.pet.settings.name,
        panel,
        language: app.getLocale().startsWith('zh') ? 'zh' : 'en'
      })

      return
    }

    this.showApp()
    this.deps.mainWindow()?.webContents.send('hermes:video-pet:panel', panel)
  }

  private showTodoReminder(): void {
    const scope = this.snapshot?.scope

    const entry = [...this.windows.values()].find(
      ({ pet, win }) =>
        !pet.desktopOffscreen &&
        !this.sleeping.has(pet.id) &&
        !this.compatibility?.locks.deadline(pet.id) &&
        !win.isDestroyed() &&
        win.isVisible()
    )

    if (!scope || !entry) {
      return
    }

    const now = Date.now()
    const todo = this.library.takeReminder(scope, now)

    if (!todo) {
      return
    }

    const overdue = videoPetDeadline(todo) <= now
    const zh = app.getLocale().startsWith('zh')
    const label = zh ? (overdue ? '待办已逾期' : '待办即将到期') : overdue ? 'Overdue task' : 'Task due soon'
    this.utterances.set(entry.pet.id, {
      id: randomUUID(),
      text: label + ': ' + todo.title,
      source: 'todo',
      expiresAt: now + 30_000
    })
    this.publish(this.snapshot!)
    this.deps.mainWindow()?.webContents.send('hermes:video-pet:read-aloud', scope, entry.pet.id, false)

    if (!Notification.isSupported()) {return}
    const notification = new Notification({ title: entry.pet.settings.name + ' · ' + label, body: todo.title })

    notification.once('click', () => {
      if (this.snapshot?.scope === scope) {
        this.openPanel('todos')
      }
    })
    this.todoNotifications.retain(notification)
    notification.show()
  }

  private showEnvironment(
    pet: VideoPet,
    facts: PetEnvironment,
    language = app.getLocale().startsWith('zh') ? 'zh' : 'en'
  ): void {
    if (!this.snapshot || this.sleeping.has(pet.id) || pet.settings.placement === 'hidden') {return}
    this.utterances.set(pet.id, {
      id: randomUUID(),
      text: petEnvironmentText(facts, language),
      slot: 'environment',
      expiresAt: Date.now() + 10000
    })
    this.publish(this.snapshot)
  }
  private async showWeather(pet: VideoPet, win: BrowserWindow, language: 'zh' | 'en'): Promise<void> {
    if (this.sleeping.has(pet.id) || this.compatibility?.locks.deadline(pet.id)) {return}
    const service = this.environment
    const facts = await service.read(pet.settings.environmentCity, true)
    const current = this.snapshot?.pets.find(item => item.id === pet.id)

    if (
      service !== this.environment ||
      !current ||
      win.isDestroyed() ||
      this.sleeping.has(pet.id) ||
      this.compatibility?.locks.deadline(pet.id)
    )
      {return}

    this.compatibility?.state.section('env', {
      ...facts,
      petId: petCompatId(current, this.snapshot!.pets),
      ts: Date.now()
    })
    this.showEnvironment(current, facts, language)
  }

  private readonly feeding = new VideoPetFeeding()
  private readonly contextMenu = new VideoPetPopup()

  private openMenu(pet: VideoPet, win: BrowserWindow, scope: string, desktop: boolean, menu?: unknown): void {
    const language = app.getLocale().startsWith('zh') ? 'zh' : 'en'
    const { id } = pet
    const sleeping = this.sleeping.has(id)

    const playHere = (clipId: string | string[]) => {
      this.preemptScript(id)

      if (desktop) {
        win.webContents.send('hermes:video-pet:play', clipId)
      } else {
        win.webContents.send('hermes:video-pet:app-menu-action', scope, id, clipId)
      }
    }

    const extensions =
      this.compatibility?.menus
        .items()
        .filter(item => item.target === 'both' || item.target === (desktop ? 'desktop' : 'web')) ?? []

    const compatibility = this.compatibility

    const extra = extensionMenu(extensions, (owner, label) => {
      if (
        this.snapshot?.scope !== scope ||
        this.compatibility !== compatibility ||
        !this.snapshot.pets.some(item => item.id === id)
      )
        {return}

      const petId = petCompatId(pet, this.snapshot.pets)
      compatibility?.menus.click(owner, label, petId)

      if (!desktop) {win.webContents.send('hermes:video-pet:extension-menu', scope, owner, label, petId)}
    })

    const items = buildNativeVideoPetMenu(pet, sleeping, language, {
      extra,
      thumbnail: url => {
        const file = this.library.mediaFile(new URL(url))

        if (!file) {return}
        const image = nativeImage.createFromPath(file)

        if (!image.isEmpty()) {return image.resize({ width: 20, quality: 'best' })}
      },
      canDisturb: () => !this.sleeping.has(id) || !!this.compatibility?.locks.deadline(id),
      refuse: () => {
        this.refuseSleeping(id)
      },
      whisper: imageId => this.deps.mainWindow()?.webContents.send('hermes:video-pet:whisper', scope, id, imageId),
      openApp: () => this.showApp(),
      openBilling: () => {
        if (this.compatibility?.url)
          {void this.compatibility.refreshBalance(pet).catch(error => this.deps.reportError(String(error)))}
        else {this.openPanel('billing')}
      },
      weather: () => void this.showWeather(pet, win, language).catch(error => this.deps.reportError(String(error))),
      todo: () => this.openPanel('todos', pet.id),
      notes: () => this.openPanel('notes', pet.id),
      chat: () => this.runMenuAction(() => (desktop ? this.openPanel('chat', id) : this.openChat(id))),
      play: playHere,
      feedScene:()=>{this.preemptScript(id);this.feeding.open(win,pet,desktop,language)},
      sleep: () =>
        this.runMenuAction(() => {
          this.preemptScript(id)
          this.setSleeping(id, !sleeping)
        }),
      display: placement =>
        this.runMenuAction(() => {
          if (this.snapshot) {
            this.publish(this.library.update(this.snapshot.scope, id, { placement }))
          }
        }),
      reload: () =>
        this.runMenuAction(() => {
          if (this.snapshot) {
            this.publish(this.library.reload(this.snapshot.scope))
          }
        }),
      home: () => {
        if (desktop) {
          this.runMenuAction(() => this.recall(id))
        } else {
          win.webContents.send('hermes:video-pet:app-menu-action', scope, id, null)
        }
      },
      settings: () => this.openPanel('pets')
    })

    items.unshift(...(this.deps.roleMenu?.(pet, playHere) ?? []))

    if (pet.bundledRole) {
      const native = (item: RoleMenu): MenuItemConstructorOptions => item.children
        ? { label: item.label, submenu: item.children.map(native) }
        : { label: item.label, click: () => playHere('@role/' + item.command) }

      const pluginMenu = safeRoleMenu(menu)

      if (pluginMenu.length) {items.unshift(...pluginMenu.map(native), { type: 'separator' })}
    }

    if (items.length) {
      this.contextMenu.open(items, win)
    }
  }

  private addSleepText(id: string, kind: VideoPetSleepTextKind): void {
    const pet = this.snapshot?.pets.find(item => item.id === id)

    if (!pet) {return}
    const text = selectVideoPetSleepText(normalizeVideoPetSpeech(pet.settings.speech), kind)

    if (text !== undefined)
      {this.utterances.set(id, { id: randomUUID(), text, anim: false, source: 'notify', expiresAt: Date.now() + 10000 })}
  }

  private refuseSleeping(id: string): boolean {
    if (!this.sleeping.has(id) || this.compatibility?.locks.deadline(id)) {return false}
    this.addSleepText(id, 'sleepRefuseTexts')

    if (this.snapshot) {this.publish(this.snapshot)}

    return true
  }

  private setSleeping(id: string, value: boolean): void {
    const pet = this.snapshot?.pets.find(item => item.id === id)

    if (!pet || !this.snapshot || (value && !pet.sleepProfiles?.length) || this.sleeping.has(id) === value) {return}

    this.addSleepText(id, value ? 'sleepStartTexts' : 'sleepEndTexts')

    if (value) {
      if (!this.sleeping.has(id)) {
        const choices = pet.sleepProfiles!
        const selected = choices[Math.floor(Math.random() * choices.length)]
        const pick = (names: string[]) => [names[Math.floor(Math.random() * names.length)]]
        this.sleepSets.set(id, { start: pick(selected.start), loop: pick(selected.loop), end: pick(selected.end) })
      }

      this.sleeping.add(id)
    } else {
      this.sleeping.delete(id)
      this.sleepSets.delete(id)
    }

    const entry = this.windows.get(id)

    if (entry) {
      this.stopDrag(entry)
      this.stopFlight(entry)
      this.stopWalk(entry, true)
    }

    this.publish(this.snapshot)
  }

  activeScope(): string | undefined {
    return this.snapshot?.scope
  }

  desktopCount(): number {
    return this.windows.size
  }

  trayItems(): MenuItemConstructorOptions[] {
    const pets = this.snapshot?.pets ?? []

    if (!videoPetTrayEnabled(pets)) {return []}

    return pets.map(pet => ({
      label: `${this.deps.strings().recall}: ${pet.settings.name}`,
      click: () => this.runMenuAction(() => this.recall(pet.id))
    }))
  }

  private fromBubble(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): OpenPetWindow | undefined {
    if (event.senderFrame !== event.sender.mainFrame) {return undefined}
    const owner = this.bubbleWindows.owner(event.sender)

    return [...this.windows.values()].find(entry => entry.win.id === owner)
  }

  private fromWindow(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): OpenPetWindow | undefined {
    if (event.senderFrame !== event.sender.mainFrame) {
      return undefined
    }

    return [...this.windows.values()].find(entry => entry.win.webContents === event.sender)
  }

  private fromMain(event: Electron.IpcMainEvent | Electron.IpcMainInvokeEvent): boolean {
    return (
      this.enabled &&
      event.senderFrame === event.sender.mainFrame &&
      this.deps.mainWindow()?.webContents === event.sender
    )
  }

  async syncRole(role: { key: string; version: string; config: string }, restore = false) {
    const scope = this.activeScope()

    if (scope !== JSON.stringify(['local', 'default'])) {throw Error('Select the default local profile')}
    this.publish(await this.library.ensureRole(scope, role, restore))
  }

  install(): void {
    this.enabled = true
    ipcMain.handle('hermes:video-pet:role-program', (event, id: string) => {
      const pet = this.fromMain(event) ? this.snapshot?.pets.find(item => item.id === id) : this.fromWindow(event)?.pet

      if (!pet?.bundledRole || pet.id !== id) {return null}

      return this.deps.roleProgram?.(pet.bundledRole.key, pet.bundledRole.version) ?? null
    })
    protocol.handle(VIDEO_PET_SCHEME, async request => {
      if (request.method === 'OPTIONS') {
        return new Response(null, {
          headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Range' }
        })
      }

      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return new Response(null, { status: 405 })
      }

      const file = this.library.mediaFile(new URL(request.url))

      if (!file) {
        return new Response(null, { status: 404 })
      }

      const response = await fetchLocalMedia(file, request.headers, request.method)
      response.headers.set('Access-Control-Allow-Origin', '*')

      return response
    })
    this.stopLifecycle = bindVideoPetLifecycle({
      settle: displays => this.settleMotion(displays),
      restore: () => {
        this.reconcile()

        for (const entry of this.windows.values()) {
          entry.win.setAlwaysOnTop(true, 'screen-saver')
          entry.win.showInactive()
        }
      }
    })
    let activation = 0
    ipcMain.handle('hermes:video-pet:activate', async (event, scope: string) => {
      if (!this.fromMain(event)) {
        return { scope, pets: [] }
      }

      const request = ++activation

      if (process.platform === 'win32') {
        try {
          if (!this.deps.bundledRoles?.().some(role => role.primary)) {
            await this.library.ensureBundledPet(scope, process.resourcesPath)
          }
        } catch (error) {
          this.deps.reportError('Bundled desktop pet import failed: ' + String(error))
        }

        if (scope === JSON.stringify(['local', 'default'])) {
          for (const role of this.deps.bundledRoles?.() ?? []) {
            try {
              await this.library.ensureRole(scope, role)
            } catch (error) {
              this.deps.reportError('Additional desktop pet import failed: ' + String(error))
            }
          }
        }
      }

      if (request !== activation || !this.fromMain(event)) {
        return { scope, pets: [] }
      }

      const changed = scope !== this.snapshot?.scope

      if (changed) {
        this.pageVisibility.reset()
        this.contextMenu.close()
        this.feeding.close()
        this.environment.close()
        this.environment = new PetEnvironmentService((url, options) => net.fetch(url, options))
        this.compatibility?.close()
        this.extensionSession = undefined
        this.compatibilityStarting = undefined
        this.compatibility = undefined
        this.compatibilityWork = null
        this.compatibilityTask = undefined
        this.scriptAnimations.clear()
        this.work.reset()
        this.sleeping.clear()
        this.sleepSets.clear()
        this.utterances.clear()
      }

      this.snapshot = this.library.snapshot(scope)
      this.reconcile()

      if (changed) {
        try {
          const settings = this.library.compatibilitySettings(scope)

          if (settings.enabled)
            {void this.startCompatibility(scope, settings.port).then(result => {
              if (!result.ok && this.snapshot?.scope === scope)
                {this.deps.reportError(result.error ?? 'Pet API restore failed.')}
            })}
        } catch (error) {
          this.deps.reportError('Pet API settings could not be restored: ' + String(error))
        }
      }

      if (!this.reminderTimer) {
        this.reminderTimer = setInterval(() => this.runMenuAction(() => this.showTodoReminder()), 15_000)
        this.reminderTimer.unref()
      }

      this.deps.refreshTray()

      return this.wireSnapshot(this.snapshot)
    })
    installVideoPetShortcutIpc({
      target: (event, scope, id) => {
        const snapshot = this.snapshot

        if (!snapshot) {return}
        const entry = this.fromWindow(event)

        const pet =
          entry?.pet ??
          (this.fromMain(event) && scope === snapshot.scope ? snapshot.pets.find(item => item.id === id) : undefined)

        if (pet) {return { scope: snapshot.scope, pet: { ...pet, sleeping: this.sleeping.has(pet.id) } }}
      },
      chat: (id, intent) => this.openChat(id, intent),
      sleep: (id, sleeping) => {
        this.preemptScript(id)
        this.setSleeping(id, sleeping)
      },
      panel: (panel, id) => this.openPanel(panel, id),
      display: (scope, id, placement) => this.publish(this.library.update(scope, id, { placement })),
      refuse: id => this.refuseSleeping(id)
    })
    this.installServiceHandlers()
    this.installWindowHandlers()
    this.panelWindows.install()
    this.installOrganizerHandlers()
    this.installLibraryHandlers()
  }

  private installServiceHandlers(): void {
    ipcMain.handle(
      'hermes:video-pet:extension',
      async (event, scope: string, action: unknown, id?: string, config?: Record<string, unknown>) => {
        if (
          !this.fromMain(event) ||
          scope !== this.snapshot?.scope ||
          !this.compatibility?.url ||
          !this.extensionSession
        )
          {return { ok: false, error: 'Start the pet API in the active profile first.' }}

        const host = this.compatibility
        const extensions = this.extensionSession

        try {
          if (action === 'load') {
            if (config !== undefined && (!config || typeof config !== 'object' || Array.isArray(config)))
              {throw Error('Extension configuration must be an object.')}

            const selection = await dialog.showOpenDialog(this.deps.mainWindow()!, {
              properties: ['openFile'],
              filters: [{ name: 'Cordis JavaScript', extensions: ['js', 'mjs', 'cjs'] }]
            })

            if (!selection.canceled && selection.filePaths[0]) {
              if (host !== this.compatibility || this.snapshot?.scope !== scope) {throw Error('Pet profile changed.')}
              await extensions.load(selection.filePaths[0], config)
            }
          } else if (action === 'unload' && typeof id === 'string') {await extensions.unload(id)}
          else if (action !== 'list') {throw Error('Unknown extension action.')}

          if (host !== this.compatibility || this.snapshot?.scope !== scope) {throw Error('Pet profile changed.')}

          return { ok: true, extensions: extensions.list() }
        } catch (error) {
          return { ok: false, error: String(error) }
        }
      }
    )
    ipcMain.handle('hermes:video-pet:client-extension', async (event, scope: string) => {
      if (!this.fromMain(event) || scope !== this.snapshot?.scope || !this.compatibility)
        {return { ok: false, error: 'Start the pet API in the active profile first.' }}

      const host = this.compatibility

      try {
        const selection = await dialog.showOpenDialog(this.deps.mainWindow()!, {
          properties: ['openFile'],
          filters: [{ name: 'Browser Cordis module', extensions: ['js', 'mjs'] }]
        })

        if (selection.canceled || !selection.filePaths[0]) {return { ok: true }}
        const file = selection.filePaths[0]

        if (!['.js', '.mjs'].includes(path.extname(file).toLowerCase())) {throw Error('Select a JavaScript module.')}
        const handle = await open(file, 'r')

        try {
          const stat = await handle.stat()

          if (!stat.isFile() || stat.size > 1024 * 1024)
            {throw Error('Browser extension must be a single module up to 1 MiB.')}

          const source = await handle.readFile('utf8')

          if (host !== this.compatibility || scope !== this.snapshot?.scope) {throw Error('Pet profile changed.')}

          return { ok: true, name: path.basename(file), source }
        } finally {
          await handle.close()
        }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    })
    ipcMain.handle('hermes:video-pet:provider-speak', async (event, scope: string, text: unknown, voice: unknown) => {
      if (
        !this.fromMain(event) ||
        scope !== this.snapshot?.scope ||
        typeof text !== 'string' ||
        typeof voice !== 'string'
      )
        {return { handled: false }}

      const host = this.compatibility
      const provider = host?.cordis.providers.voice.values.get(voice.split('/')[0])

      if (!host || !provider) {return { handled: false }}
      const result = await host.cordis.providers.speak({ text, voice }, AbortSignal.timeout(28_000))

      if (host !== this.compatibility || scope !== this.snapshot?.scope)
        {return { handled: true, error: 'Pet profile changed.' }}

      return result instanceof PetProviderAudio
        ? {
            handled: true,
            audioUrl: 'data:' + result.contentType + ';base64,' + Buffer.from(result.bytes).toString('base64')
          }
        : { handled: true, error: (result as { message?: string }).message ?? 'Voice synthesis failed.' }
    })
    ipcMain.handle(
      'hermes:video-pet:credentials',
      (event, scope: string, change?: { reference: string; secret: string }) => {
        if (!this.fromMain(event) || scope !== this.snapshot?.scope)
          {return { ok: false, error: 'The pet profile is no longer active.' }}

        try {
          const references =
            change === undefined
              ? this.credentials.references(scope)
              : this.credentials.set(scope, change.reference, change.secret)

          this.compatibility ??= this.createCompatibility(scope)

          const providers = [...this.compatibility.cordis.providers.balance.values.values()].map(provider => ({
            id: provider.id,
            name: provider.name,
            ...(provider.credential?.mode === 'ref' ? { reference: provider.credential.ref } : {})
          }))

          return { ok: true, references, providers }
        } catch (error) {
          return { ok: false, error: String(error) }
        }
      }
    )
    ipcMain.handle('hermes:video-pet:browser',async(event,scope:string,id:string)=>{
      if(!this.fromMain(event)||this.snapshot?.scope!==scope||!this.compatibility?.url){throw Error('请先开启本地桌宠 API。')}
      await shell.openExternal(this.compatibility.browserUrl(id))
    })
    ipcMain.handle('hermes:video-pet:compatibility', async (event, scope: string, port: number | null) => {
      if (!this.fromMain(event) || scope !== this.snapshot?.scope)
        {return { ok: false, error: 'The pet profile is no longer active.' }}

      if (port !== null) {return this.startCompatibility(scope, port)}

      try {
        const settings = this.library.compatibilitySettings(scope)
        this.library.saveCompatibilitySettings(scope, { ...settings, enabled: false })
        this.compatibility?.close()
        this.compatibility = undefined
        this.extensionSession = undefined
        this.compatibilityStarting = undefined
        this.compatibilityWork = null
        this.compatibilityTask = undefined
        this.publish(this.snapshot)

        return { ok: true }
      } catch (error) {
        return { ok: false, error: String(error) }
      }
    })
    ipcMain.handle(
      'hermes:video-pet:dialogue',
      (event, scope: string, id: string, request: PetDialogueRequest) => {
        if (!this.fromMain(event) || scope !== this.snapshot?.scope)
          {return petCompatFailure('profile-inactive', 'The pet profile changed.')}

        this.compatibility ??= this.createCompatibility(scope)

        return this.compatibility.dialogue(id, request)
      }
    )
    ipcMain.handle(
      'hermes:video-pet:transcribe',
      (event, scope: string, petId: string, requestId: string, audio: string) => {
        if (!this.fromMain(event) || scope !== this.snapshot?.scope)
          {return petCompatFailure('profile-inactive', 'The pet profile changed.')}

        this.compatibility ??= this.createCompatibility(scope)

        return this.compatibility.transcribe(petId, requestId, audio)
      }
    )
    ipcMain.on('hermes:video-pet:dialogue-cancel', (event, scope: string, id: string) => {
      if (this.fromMain(event) && scope === this.snapshot?.scope) {this.compatibility?.cancelDialogue(id)}
    })
    ipcMain.handle('hermes:video-pet:dialogue-image', (event, scope: string, id: string) => {
      if (!this.fromMain(event) || scope !== this.snapshot?.scope) {return null}
      const image = this.library.chatImage(scope, id)

      return image ? 'data:' + image.contentType + ';base64,' + image.bytes.toString('base64') : null
    })
    ipcMain.on('hermes:video-pet:page-visible', (event, scope: string, visible: boolean) => {
      if (!this.fromMain(event) || this.snapshot?.scope !== scope || typeof visible !== 'boolean') {return}
      this.pageVisibility.report(visible)
      this.publish(this.snapshot)
    })
    ipcMain.on('hermes:video-pet:models-result', (event, scope: string, id: string, result: unknown) => {
      if (this.fromMain(event) && scope === this.snapshot?.scope) {this.compatibility?.catalog.finish(id, result)}
    })
    ipcMain.on('hermes:video-pet:chat-result', (event, scope: string, id: string, result: unknown) => {
      if (this.fromMain(event) && scope === this.snapshot?.scope) {this.compatibility?.model.finish(id, result)}
    })
    ipcMain.on('hermes:video-pet:audio-result', (event, scope: string, id: string, result: unknown) => {
      if (this.fromMain(event) && scope === this.snapshot?.scope) {this.compatibility?.audio.finish(id, result)}
    })
    ipcMain.on('hermes:video-pet:whisper-result', (event, scope: string, id: string, result: unknown) => {
      if (this.fromMain(event) && scope === this.snapshot?.scope) {this.compatibility?.whispers.finish(id, result)}
    })
  }

  private installWindowHandlers(): void {
    ipcMain.on('hermes:video-pet:bubble-size', (event, value: unknown) => {
      if (event.senderFrame === event.sender.mainFrame) {this.bubbleWindows.resize(event.sender, value)}
    })
    ipcMain.on('hermes:video-pet:facing', (event, facing: unknown) => {
      const entry = this.fromWindow(event)

      if (entry && (facing === 'left' || facing === 'right')) {this.facing.set(entry.pet.id, facing)}
    })
    ipcMain.on(
      'hermes:video-pet:playback',
      (event, playbackId: string, status: unknown, reason?: unknown, scope?: string, id?: string) => {
        const entry = this.fromWindow(event)
        const petId = entry?.pet.id ?? (this.fromMain(event) && scope === this.snapshot?.scope ? id : undefined)
        const command = petId ? this.scriptAnimations.get(petId) : undefined

        if (!command || command.playbackId !== playbackId || command.owner !== (entry ? 'desktop' : 'web')) {return}
        this.compatibility?.playback.report(playbackId, status, reason)

        if (['ended', 'failed', 'cancelled'].includes(String(status))) {
          this.scriptAnimations.delete(petId!)

          if (this.snapshot) {this.publish(this.snapshot)}
        }
      }
    )
    ipcMain.handle(
      'hermes:video-pet:voice-event',
      (event, scope: string | undefined, id: string | undefined, value: VideoPetVoiceEvent) => {
        const entry = this.fromWindow(event) ?? this.fromBubble(event)
        const main = this.fromMain(event) && scope === this.snapshot?.scope
        const petId = entry?.pet.id ?? (main ? id : undefined)

        if (!petId || !value || (value.phase === 'prepare' && !main)) {return false}
        const current = this.utterances.get(petId)
        const next = petVoiceEvent(current, value, Date.now())

        if (next !== current && next) {
          this.utterances.set(petId, next)
          this.publish(this.snapshot!)
        }

        return !!next && next.audioRequestId === value.requestId && next.expiresAt > Date.now()
      }
    )
    ipcMain.handle(
      'hermes:video-pet:environment',
      async (event, scope: string, id?: string, options?: { fresh?: boolean; ip?: boolean }) => {
        if (!this.fromMain(event) || scope !== this.snapshot?.scope) {return {}}
        const pet = id ? this.snapshot.pets.find(item => item.id === id) : this.snapshot.pets[0]

        if (id && !pet) {return {}}
        const service = this.environment

        const facts = await service.read(
          options?.ip === true ? '' : pet?.settings.environmentCity,
          options?.fresh === true
        )

        return service === this.environment && scope === this.snapshot?.scope ? facts : {}
      }
    )
    ipcMain.handle('hermes:video-pet:click-sound', (event, scope?: string, id?: string) => {
      const entry = this.fromWindow(event)
      const petId = entry?.pet.id ?? (this.fromMain(event) && scope === this.snapshot?.scope ? id : undefined)
      const pet = this.snapshot?.pets.find(pet => pet.id === petId)
      const sound = pet?.resources?.find(resource => resource.name === 'sound/click-duck.wav')
      const now = Date.now()

      if (!pet || pet.settings.clickSoundEnabled === false || !sound || now - this.lastClickSound < 100) {return null}
      this.lastClickSound = now

      return sound.url
    })
    ipcMain.on('hermes:video-pet:read-aloud', (event, scope?: string, id?: string) => {
      const entry = this.fromWindow(event) ?? this.fromBubble(event)
      const petId = entry?.pet.id ?? (this.fromMain(event) && scope === this.snapshot?.scope ? id : undefined)

      if (petId && this.snapshot && this.utterances.has(petId)) {
        this.deps.mainWindow()?.webContents.send('hermes:video-pet:read-aloud', this.snapshot.scope, petId)
      }
    })
    ipcMain.handle('hermes:video-pet:capture-screen', async (event, scope: string) => {
      const main = this.deps.mainWindow(),
        owner = this.environment

      if (!main || !this.fromMain(event) || scope !== this.snapshot?.scope)
        {return { ok: false, error: 'Inactive pet profile.' }}

      return capturePetScreen({
        main,
        pets: [...this.windows.values()]
          .map(entry => entry.win)
          .concat(this.bubbleWindows.windows(), this.panelWindows.windows()),
        active: () => this.environment === owner && this.snapshot?.scope === scope && !main.isDestroyed()
      })
    })
    ipcMain.handle('hermes:video-pet:get-window', event => {
      const entry = this.fromWindow(event) ?? this.fromBubble(event)

      return entry ? this.wirePet(entry.pet) : null
    })
    ipcMain.on('hermes:video-pet:notify', (event, scope, kind, id, body) => {
      if (this.fromMain(event) && this.snapshot?.scope === scope) {this.compatibility?.notify(kind, id, body)}
    })
    ipcMain.on(
      'hermes:video-pet:work',
      (event, scope: string, state: VideoPetWorkState | null, byPet: unknown, tasks: unknown, owner: unknown) => {
        if (
          !this.fromMain(event) ||
          this.snapshot?.scope !== scope ||
          (state !== null && !VIDEO_PET_WORK_STATES.includes(state))
        ) {
          return
        }

        if (this.work.update(this.snapshot.pets, state, byPet, tasks, owner)) {this.publish(this.snapshot)}
      }
    )
    ipcMain.on('hermes:video-pet:hit', (event, hit: boolean) => {
      const entry = this.fromWindow(event)

      if (entry) {
        this.setHit(entry, Boolean(entry.drag) || hit === true)
      }
    })
    ipcMain.on('hermes:video-pet:drag', (event, phase: unknown, scope?: string, id?: string) => {
      if (phase === 'start' && id && this.fromMain(event) && scope === this.snapshot?.scope) {this.preemptScript(id)}
      const entry = this.fromWindow(event)

      if (entry) {
        this.drag(entry, phase)
      }
    })
    ipcMain.on('hermes:video-pet:wake', event => {
      const entry = this.fromWindow(event)

      if (entry) {
        this.setSleeping(entry.pet.id, false)
      }
    })
    ipcMain.on('hermes:video-pet:walk', (event, request: VideoPetWalkRequest | null) => {
      const entry = this.fromWindow(event)

      if (entry) {
        this.walk(entry, request)
      }
    })
    ipcMain.on('hermes:video-pet:sling', event => {
      const entry = this.fromWindow(event)

      if (entry?.drag) {entry.sling = true}
    })
    ipcMain.on('hermes:video-pet:menu', (event, scope?: string, petId?: string, menu?: unknown) => {
      const snapshot = this.snapshot

      if (!snapshot) {
        return
      }

      const entry = this.fromWindow(event)

      if (entry) {
        this.openMenu(entry.pet, entry.win, snapshot.scope, true, menu)

        return
      }

      if (!this.fromMain(event) || scope !== snapshot.scope) {
        return
      }

      const pet = snapshot.pets.find(candidate => candidate.id === petId && videoPetInApp(candidate))
      const main = this.deps.mainWindow()

      if (pet && main) {
        this.openMenu(pet, main, scope, false, menu)
      }
    })
  }

  private settleMotion(previousDisplays: VideoPetRect[]): void {
    if (!this.snapshot) {return}

    const moving = [...this.windows.values()].filter(
      entry => !entry.win.isDestroyed() && (entry.drag || entry.flightTimer || entry.walkTimer)
    )

    const positions = moving.map(entry => ({
      entry,
      position: entry.win.getBounds(),
      offscreen:
        !!entry.pet.desktopOffscreen ||
        (!!entry.drag && previousDisplays.every(area => !videoPetIntersects(entry.win.getBounds(), area)))
    }))

    for (const entry of moving) {
      this.stopDrag(entry)
      this.stopFlight(entry)
      this.stopWalk(entry, false)
      this.setHit(entry, false)
    }

    try {
      for (const { entry, position, offscreen } of positions) {
        this.snapshot = this.library.position(this.snapshot.scope, entry.pet.id, position, offscreen)
      }
    } catch (error) {
      this.deps.reportError(String(error))
    }

    if (moving.length) {this.publish(this.snapshot)}
  }

  private installOrganizerHandlers(): void {
    const checkOrganizerScope = (event: Electron.IpcMainInvokeEvent, scope: string) => {
      if (!this.fromMain(event) || !this.snapshot || this.snapshot.scope !== scope) {
        throw new Error('The video pet profile is no longer active.')
      }
    }

    installVideoPetOrganizerIpc({
      library: this.library,
      check: (event, scope) => {
        const context =
          event.senderFrame === event.sender.mainFrame ? this.panelWindows.context(event.sender) : undefined

        if (context?.scope === scope && this.snapshot?.scope === scope) {return}
        checkOrganizerScope(event, scope)
      },
      changed: () => this.organizerChanged()
    })
    installVideoPetPackIpc({
      library: this.library,
      main: () => this.deps.mainWindow(),
      check: checkOrganizerScope,
      changed: scope => this.publish(this.library.snapshot(scope))
    })
    installVideoPetConfigurationIpc({
      library: this.library,
      main: () => this.deps.mainWindow(),
      check: checkOrganizerScope,
      changed: scope => this.publish(this.library.snapshot(scope))
    })
    installVideoPetLegacyIpc({
      library: this.library,
      mainWindow: () => this.deps.mainWindow(),
      check: checkOrganizerScope,
      changed: scope => this.publish(this.library.snapshot(scope))
    })
  }

  private installLibraryHandlers(): void {
    const handle = (name: string, action: (scope: string, ...args: any[]) => void | Promise<void>) => {
      ipcMain.handle('hermes:video-pet:' + name, async (event, scope: string, ...args): Promise<VideoPetResult> => {
        if (!this.fromMain(event) || this.snapshot?.scope !== scope) {
          return { ok: false, error: 'The video pet profile is no longer active.' }
        }

        try {
          await action(scope, ...args)

          return { ok: true }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error)
          this.deps.reportError(message)

          return { ok: false, error: message }
        }
      })
    }

    const selectFile = async (scope: string, pack: boolean) => {
      const main = this.deps.mainWindow()

      if (!main) {
        return
      }

      const choice = await dialog.showOpenDialog(main, {
        properties: ['openFile'],
        filters: [{ name: pack ? 'dsh-pet' : 'WebM', extensions: pack ? ['json', 'jsonc'] : ['webm'] }]
      })

      if (choice.canceled || choice.filePaths.length === 0) {
        return
      }

      const file = choice.filePaths[0]
      this.publish(await (pack ? this.library.importPack(scope, file) : this.library.importVideo(scope, file)))
    }

    handle('import-video', scope => selectFile(scope, false))
    handle('import-pack', scope => selectFile(scope, true))
    handle('say', (_scope, id: string, value: VideoPetUtterance) => {
      const pet = this.snapshot?.pets.find(item => item.id === id)

      if (
        !pet ||
        !value ||
        typeof value.text !== 'string' ||
        value.text.length > 16000 ||
        typeof value.id !== 'string'
      ) {
        throw new Error('Invalid pet speech.')
      }

      const current = this.utterances.get(id)

      const imageUrl =
        pet.images?.find(image => image.url === value.imageUrl)?.url ??
        (current?.id === value.id && current.imageUrl === value.imageUrl ? current.imageUrl : undefined)

      const audioUrl =
        typeof value.audioUrl === 'string' &&
        value.audioUrl.length < 12_000_000 &&
        /^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/.test(value.audioUrl)
          ? value.audioUrl
          : undefined

      if (value.audioUrl && current?.id !== value.id) {return}
      const voiceUpdate = typeof value.audioRequestId === 'string'

      if (
        voiceUpdate &&
        (current?.id !== value.id || current.audioRequestId !== value.audioRequestId || current.expiresAt <= Date.now())
      )
        {return}

      this.utterances.set(id, {
        id: value.id.slice(0, 100),
        text: value.text,
        imageUrl,
        audioUrl,
        audioRequestId: voiceUpdate ? current.audioRequestId : undefined,
        audioHolding: voiceUpdate ? current.audioHolding : undefined,
        manual: value.manual === true,
        surface: value.surface === 'web' || value.surface === 'desktop' ? value.surface : undefined,
        source: ['whisper', 'todo', 'notify', 'broadcast'].includes(value.source ?? '') ? value.source : undefined,
        error: typeof value.error === 'string' ? value.error.slice(0, 300) : undefined,
        expiresAt: voiceUpdate
          ? current.expiresAt
          : Date.now() + Math.min(120_000, Math.max(10_000, value.text.length * 160))
      })
      this.publish(this.snapshot!)
    })
    handle('update', (scope, id: string, patch: unknown) => this.publish(this.library.update(scope, id, patch)))
    handle('recall', (_scope, id: string) => this.recall(id))
    handle('trigger', (scope, id: string, action: string) => {
      const pet = this.snapshot?.pets.find(item => item.id === id)

      if (!pet || pet.settings.placement === 'hidden') {throw Error('请先显示桌宠。 / Show a pet first.')}

      if (this.refuseSleeping(id)) {throw Error('桌宠正在睡觉。 / The pet is asleep.')}

      if (action === 'follow' && this.windows.has(id)) {this.openPanel('chat', id)}
      else if (action === 'whisper') {
        this.deps.mainWindow()?.webContents.send('hermes:video-pet:whisper', scope, id)
      } else if (action === 'balance') {
        this.compatibility ??= this.createCompatibility(scope)
        void this.compatibility.refreshBalance(this.wirePet(pet)).catch(error => this.deps.reportError(String(error)))
      } else {throw Error('Unknown pet action.')}
    })
    handle('open-chat', (_scope, id: string) => this.openChat(id))
    handle('set-chat-session', (scope, id: string, sessionId: unknown) =>
      this.publish(this.library.setChatSession(scope, id, sessionId))
    )
    handle('sleep', (_scope, id: string, value: unknown) => {
      this.preemptScript(id)
      this.setSleeping(id, value === true)
    })
    handle('duplicate', (scope, id: string, name: unknown) => this.publish(this.library.duplicate(scope, id, name)))
    handle('remove', (scope, id: string) => {
      this.preemptScript(id)
      this.sleeping.delete(id)
      this.publish(this.library.remove(scope, id))
    })
  }

  close(): void {
    this.feeding.close()
    this.contextMenu.close()
    this.stopLifecycle?.()
    this.stopLifecycle = undefined
    this.pageVisibility.reset()
    this.environment.close()
    this.compatibility?.close()
    this.compatibility = undefined
    clearInterval(this.reminderTimer)
    this.reminderTimer = undefined
    this.snapshot = undefined
    this.utterances.clear()

    for (const entry of this.windows.values()) {
      this.discardWindow(entry)
    }
  }
}

export function createVideoPetWindows(deps: VideoPetWindowDeps) {
  return new VideoPetWindows(deps)
}
