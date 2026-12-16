import type { PetAudioReply, PetAudioRequest } from './video-pet-audio-requests'
import type { PetScreenCapture } from './video-pet-capture'
import type { PetChatInput, PetChatReply, PetDialogueRequest, PetDialogueResult } from './video-pet-chat'
import type { PetCompatSnapshot } from './video-pet-compat-state'
import type { VideoPetConfiguration, VideoPetConfigurationRequest } from './video-pet-configuration'
import type { PetCut } from './video-pet-encode'
import type { PetEnvironment } from './video-pet-environment'
import { DEFAULT_VIDEO_PET_FONT, type VideoPetFont } from './video-pet-font'
import type { applyLegacyPetDirectory } from './video-pet-legacy-directory'
import type { applyLegacyPetHistory } from './video-pet-legacy-import'
import type { PetModelCatalog } from './video-pet-models'
import { DEFAULT_VIDEO_PET_PHYSICS, type VideoPetMotionFeedback, type VideoPetPhysics } from './video-pet-motion'
import type { VideoPetOrphanRequest, VideoPetOrphanResult } from './video-pet-orphan-history'
import type { VideoPetProvenance } from './video-pet-pack-export'
import type { PetResource } from './video-pet-resources'
import type { VideoPetMotionCommand } from './video-pet-script-motion'
import type { PetServiceReply } from './video-pet-service-requests'
import type { VideoPetChatIntent, VideoPetShortcut } from './video-pet-shortcut'
import type { VideoPetImage, VideoPetSpeechSettings, VideoPetTranscriptionResult, VideoPetUtterance } from './video-pet-speech'
import type { VideoPetVoiceEvent } from './video-pet-voice'
import type { VideoPetWalkOptions, VideoPetWalkRequest } from './video-pet-walk'
import type { PetWhisperResult } from './video-pet-whisper-requests'

export interface VideoPetPoint {
  x: number
  y: number
}

export interface VideoPetRect extends VideoPetPoint {
  width: number
  height: number
}

export const VIDEO_PET_PLACEMENTS = ['app', 'desktop', 'both', 'hidden'] as const
export type VideoPetPlacement = (typeof VIDEO_PET_PLACEMENTS)[number]
export const VIDEO_PET_CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const
export type VideoPetCorner = (typeof VIDEO_PET_CORNERS)[number]
export const VIDEO_PET_WORK_STATES = ['thinking', 'working', 'result', 'waiting', 'success', 'error'] as const
export type VideoPetWorkState = (typeof VIDEO_PET_WORK_STATES)[number]
export type VideoPetCue = 'idle' | 'click' | 'drag' | 'turn' | 'move' | 'impact' | 'sleep' | VideoPetWorkState

export interface VideoPetSettings {
  font?: VideoPetFont
  clickSoundEnabled?: boolean
  nameTooltipEnabled?: boolean
  name: string
  width: number
  widthPercent: number
  placement: VideoPetPlacement
  fixed: boolean
  workStatusEnabled: boolean
  workStatusTexts?: string[][]
  trayEnabled?: boolean
  notificationsEnabled?: boolean
  notifyWhenFocused?: boolean
  automationSilent?: boolean
  menu?: string[]
  balanceIntervalSec?: number
  balanceProvider?: string
  balanceEnabled?: boolean
  environmentCity?: string
  speech?: VideoPetSpeechSettings
  physics: VideoPetPhysics
  corner: VideoPetCorner
  marginX: number
  marginY: number
}

export interface VideoPetClip {
  id: string
  name: string
  url: string
}

export interface VideoPetAnimationCommand {
  playbackId: string
  clip: VideoPetClip
  facing?: 'left' | 'right'
  surface: 'web' | 'desktop' | 'both'
}

export type VideoPetSleepPhase = 'start' | 'loop' | 'end'
export type VideoPetSleepProfile = Record<VideoPetSleepPhase, string[]>

export interface VideoPetActionGroup {
  name: string
  clips: string[]
  weight?: number
  noMirror?: boolean
}

export interface VideoPet {
  id: string
  bundledRole?: { key: string; version: string; catalog?: Record<string, unknown> }
  entryId?: string
  entryPrompt?: string
  legacyId?: string
  lockedUntil?: number
  externalAnimation?: VideoPetAnimationCommand
  sleepProfile?: VideoPetSleepProfile
  bodyWidthRatio: number
  chatSessionId?: string
  settings: VideoPetSettings
  clips: VideoPetClip[]
  cues: Partial<Record<VideoPetCue, string[]>>
  desktopPosition?: VideoPetPoint
  desktopOffscreen?: boolean
  workState?: VideoPetWorkState | null
  workTask?: string
  sleepProfiles?: VideoPetSleepProfile[]
  actionGroups?: VideoPetActionGroup[]
  eventActionGroups?: VideoPetActionGroup[]
  feeding?: string[]
  balanceActions?: string[][]
  idleWeight?: number
  turnWeight?: number
  moveWeight?: number
  walkOptions?: Record<string, VideoPetWalkOptions>
  sleeping?: boolean
  resources?: PetResource[]
  images?: VideoPetImage[]
  utterance?: VideoPetUtterance
  ambientBubbles?: VideoPetUtterance[]
}

export interface VideoPetSnapshot {
  webVisibleUntil?: number
  scope: string
  pets: VideoPet[]
  compatibilityUrl?: string
  compatibilityState?: PetCompatSnapshot
}

export type VideoPetResult = { ok: true } | { ok: false; error: string }

export interface VideoPetTodo {
  id: string
  title: string
  due: string
  dueAt?: number
  done: boolean
  completedAt?: number
  createdAt?: number
  lastRemindedAt?: number
  updatedAt?: number
}

export type VideoPetTodoChange =
  | { kind: 'add'; title: string; due: string; dueAt?: number | null }
  | { kind: 'update'; id: string; title?: string; dueAt?: number | null; done?: boolean }
  | { kind: 'complete'; id: string; done: boolean }
  | { kind: 'remove'; id: string }

export interface VideoPetNoteDraft {
  title: string
  body: string
  category: string
  todoId: string | null
  isPinned: boolean
  isArchived: boolean
}

export interface VideoPetNote extends VideoPetNoteDraft {
  id: string
  updatedAt: number
}

export interface VideoPetOrganizer {
  todos: VideoPetTodo[]
  notes: VideoPetNote[]
}

export type VideoPetNoteChange =
  | { kind: 'add'; todoId?: string }
  | { kind: 'update'; id: string; draft: VideoPetNoteDraft }
  | { kind: 'remove'; id: string }

export type VideoPetPanelSize = 'small' | 'medium' | 'large'
export interface VideoPetPanelContext {
  scope: string
  petId: string
  panel: 'todos' | 'notes' | 'chat'
  name?: string
  language: 'zh' | 'en'
}
export type VideoPetPanel = 'billing' | 'pets' | 'todos' | 'notes'

export interface VideoPetBridge {
  credentials: (
    scope: string,
    change?: { reference: string; secret: string }
  ) => Promise<
    VideoPetResult & { references?: string[]; providers?: { id: string; name: string; reference?: string }[] }
  >
  pageVisible: (scope: string, visible: boolean) => void
  onModelsRequest: (callback: (scope: string, id: string) => void) => () => void
  finishModels: (
    scope: string,
    id: string,
    result: PetServiceReply<PetModelCatalog>
  ) => void
  environment: (
    scope: string,
    petId?: string,
    options?: { fresh?: boolean; ip?: boolean }
  ) => Promise<PetEnvironment>
  chooseClientExtension: (scope: string) => Promise<VideoPetResult & { name?: string; source?: string }>
  onCompatibilityState: (
    callback: (scope: string, state: PetCompatSnapshot) => void
  ) => () => void
  onExtensionMenuClick: (callback: (scope: string, owner: string, label: string, petId: string) => void) => () => void
  reportFacing: (facing: 'left' | 'right') => void
  reportPlayback: (
    id: string,
    status: 'playing' | 'ended' | 'failed' | 'cancelled',
    reason?: string,
    scope?: string,
    petId?: string
  ) => void
  extension: (
    scope: string,
    action: 'list' | 'load' | 'unload',
    id?: string,
    config?: Record<string, unknown>
  ) => Promise<VideoPetResult & { extensions?: { id: string; name: string; error?: string }[] }>
  providerSpeak: (
    scope: string,
    text: string,
    voice: string
  ) => Promise<{ handled: boolean; audioUrl?: string; error?: string }>
  compatibility: (scope: string, port: number | null) => Promise<VideoPetResult & { url?: string }>
  clickSound: (scope?: string, petId?: string) => Promise<string | null>
  readAloud: (scope?: string, petId?: string) => void
  onReadAloud: (callback: (scope: string, petId: string, manual?: boolean) => void) => () => void
  onWhisper: (
    callback: (scope: string, petId: string, imageId?: string, requestId?: string, surface?: 'web' | 'desktop') => void
  ) => () => void
  dialogue: (
    scope: string,
    petId: string,
    request: PetDialogueRequest
  ) => Promise<PetDialogueResult>
  cancelDialogue: (scope: string, requestId: string) => void
  transcribe: (
    scope: string,
    petId: string,
    requestId: string,
    audio: string
  ) => Promise<VideoPetTranscriptionResult>
  captureScreen: (scope: string) => Promise<PetScreenCapture>
  dialogueImage: (scope: string, imageId: string) => Promise<string | null>
  onChatRequest: (
    callback: (scope: string, id: string, request: PetChatInput) => void
  ) => () => void
  finishChat: (
    scope: string,
    id: string,
    result: PetServiceReply<PetChatReply>
  ) => void
  onAudioRequest: (
    callback: (scope: string, id: string, request: PetAudioRequest) => void
  ) => () => void
  finishAudio: (scope: string, id: string, result: PetAudioReply) => void
  finishWhisper: (
    scope: string,
    requestId: string,
    result: PetWhisperResult
  ) => void
  say: (scope: string, petId: string, utterance: VideoPetUtterance) => Promise<VideoPetResult>
  voiceEvent: (
    scope: string | undefined,
    petId: string | undefined,
    event: VideoPetVoiceEvent
  ) => Promise<boolean>
  onOrganizerChanged: (callback: (scope: string) => void) => () => void
  configuration: (
    scope: string,
    request: VideoPetConfigurationRequest
  ) => Promise<VideoPetConfiguration>
  organizer: (scope: string) => Promise<VideoPetOrganizer>
  importHistory: (
    scope: string
  ) => Promise<ReturnType<typeof applyLegacyPetHistory> | null>
  orphanHistory: (
    scope: string,
    request: VideoPetOrphanRequest
  ) => Promise<VideoPetOrphanResult>
  importDirectory: (
    scope: string
  ) => Promise<Awaited<ReturnType<typeof applyLegacyPetDirectory>> | null>
  importOrganizer: (scope: string) => Promise<{ todos: number; notes: number } | null>
  editNote: (scope: string, change: VideoPetNoteChange) => Promise<VideoPetOrganizer>
  listTodos: (scope: string) => Promise<VideoPetTodo[]>
  editTodo: (scope: string, change: VideoPetTodoChange) => Promise<VideoPetTodo[]>
  available: boolean
  activate: (scope: string) => Promise<VideoPetSnapshot>
  onChanged: (callback: (snapshot: VideoPetSnapshot) => void) => () => void
  trigger: (scope: string, id: string, action: 'whisper' | 'balance' | 'follow') => Promise<VideoPetResult>
  openChat: (scope: string, id: string) => Promise<VideoPetResult>
  shortcut: (action: VideoPetShortcut, scope?: string, id?: string) => Promise<VideoPetResult>
  onOpenChat: (callback: (scope: string, id: string, intent?: VideoPetChatIntent) => void) => () => void
  onOpenPanel: (callback: (panel: VideoPetPanel) => void) => () => void
  setChatSession: (scope: string, id: string, sessionId: string) => Promise<VideoPetResult>
  setWorkState: (
    scope: string,
    state: VideoPetWorkState | null,
    byPet?: Record<string, VideoPetWorkState>,
    tasks?: Record<string, string>,
    owner?: string | null
  ) => void
  notify: (scope:string,kind:string,id:string,body?:string) => void
  importVideo: (scope: string) => Promise<VideoPetResult>
  importPack: (scope: string) => Promise<VideoPetResult>
  startup: (scope: string, action: 'status' | 'enable' | 'disable' | 'hide') => Promise<{openAtLogin: boolean; tray: boolean; desktopPets: number}>
  openBrowser:(scope:string,id:string)=>Promise<void>
  encodeClip: (scope:string,id:string,clip:string,cut:PetCut)=>Promise<void>
  addClips: (scope: string, id: string) => Promise<number | null>
  exportPack: (scope: string, id: string, provenance: VideoPetProvenance) => Promise<string | null>
  update: (scope: string, id: string, patch: Partial<VideoPetSettings>) => Promise<VideoPetResult>
  recall: (scope: string, id: string) => Promise<VideoPetResult>
  duplicate: (scope: string, id: string, name: string) => Promise<VideoPetResult>
  remove: (scope: string, id: string) => Promise<VideoPetResult>
  panelChat: (request: {method: 'GET' | 'POST' | 'full'; text?:string; attachment?:PetDialogueRequest['attachment']}) => Promise<PetDialogueResult>
  getPanelContext: () => Promise<VideoPetPanelContext | null>
  onPanelContext: (callback: (context: VideoPetPanelContext) => void) => () => void
  controlPanel: (action: VideoPetPanelSize | 'close') => Promise<boolean>
  resizeBubble: (size: { width: number; height: number } | null) => void
  getWindowPet: () => Promise<VideoPet | null>
  onWindowPet: (callback: (pet: VideoPet) => void) => () => void
  setHit: (hit: boolean) => void
  drag: (phase: 'start' | 'end' | 'cancel', scope?: string, petId?: string) => void
  armSlingshot: () => void
  setSleeping: (scope: string, id: string, sleeping: boolean) => Promise<VideoPetResult>
  wakeWindowPet: () => void
  walk: (request: VideoPetWalkRequest | null) => void
  roleProgram?: (id: string) => Promise<RoleProgram | null>
  openMenu: (scope?: string, petId?: string, menu?: unknown) => void
  onAppMenuAction: (callback: (scope: string, petId: string, clipId: string | string[] | null) => void) => () => void
  onMotion: (callback: (scope: string, petId: string, command: VideoPetMotionCommand) => void) => () => void
  onPhysics: (callback: (frame: VideoPetMotionFeedback) => void) => () => void
  onPlay: (callback: (clipId: string | string[]) => void) => () => void
}

export const VIDEO_PET_DEFAULT_WIDTH = 462
export const VIDEO_PET_MIN_WIDTH = 120
export const VIDEO_PET_MAX_WIDTH = 2400
export const VIDEO_PET_DEFAULT_SETTINGS: VideoPetSettings = {
  font: DEFAULT_VIDEO_PET_FONT,
  clickSoundEnabled: true,
  nameTooltipEnabled: true,
  name: 'Video pet',
  width: VIDEO_PET_DEFAULT_WIDTH,
  widthPercent: 100,
  placement: 'desktop',
  fixed: false,
  workStatusEnabled: true,
  physics: DEFAULT_VIDEO_PET_PHYSICS,
  corner: 'top-right',
  marginX: 24,
  marginY: 100
}

export function videoPetOnDesktop(pet: VideoPet): boolean {
  return pet.settings.placement === 'desktop' || pet.settings.placement === 'both'
}

export function videoPetInApp(pet: VideoPet): boolean {
  return pet.settings.placement === 'app' || pet.settings.placement === 'both'
}

import type { RoleProgram } from './video-pet-plugin'
