import { ipcRenderer } from 'electron'

import type { PetAudioRequest } from './video-pet-audio-requests'
import type { PetChatInput } from './video-pet-chat'
import type { VideoPetBridge, VideoPetPanelContext } from './video-pet-types'

export const videoPetBridge = {
  credentials: (scope, change) => ipcRenderer.invoke('hermes:video-pet:credentials', scope, change),
  pageVisible: (scope, visible) => ipcRenderer.send('hermes:video-pet:page-visible', scope, visible),
  onModelsRequest: callback => {
    const listener = (_event: Electron.IpcRendererEvent, scope: string, id: string) => callback(scope, id)
    ipcRenderer.on('hermes:video-pet:models-request', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:models-request', listener)
  },
  finishModels: (scope, id, result) => ipcRenderer.send('hermes:video-pet:models-result', scope, id, result),
  environment: (scope, petId, options) => ipcRenderer.invoke('hermes:video-pet:environment', scope, petId, options),
  chooseClientExtension: scope => ipcRenderer.invoke('hermes:video-pet:client-extension', scope),
  onCompatibilityState: callback => {
    const listener = (_event: Electron.IpcRendererEvent, scope: string, state: Parameters<typeof callback>[1]) =>
      callback(scope, state)

    ipcRenderer.on('hermes:video-pet:compat-state', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:compat-state', listener)
  },
  onExtensionMenuClick: callback => {
    const listener = (_event: Electron.IpcRendererEvent, scope: string, owner: string, label: string, pet: string) =>
      callback(scope, owner, label, pet)

    ipcRenderer.on('hermes:video-pet:extension-menu', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:extension-menu', listener)
  },
  reportFacing: facing => ipcRenderer.send('hermes:video-pet:facing', facing),
  extension: (scope, action, id, config) =>
    ipcRenderer.invoke('hermes:video-pet:extension', scope, action, id, config),
  providerSpeak: (scope, text, voice) => ipcRenderer.invoke('hermes:video-pet:provider-speak', scope, text, voice),
  reportPlayback: (id, status, reason, scope, petId) =>
    ipcRenderer.send('hermes:video-pet:playback', id, status, reason, scope, petId),
  compatibility: (scope, port) => ipcRenderer.invoke('hermes:video-pet:compatibility', scope, port),
  clickSound: (scope, id) => ipcRenderer.invoke('hermes:video-pet:click-sound', scope, id),
  readAloud: (scope, id) => ipcRenderer.send('hermes:video-pet:read-aloud', scope, id),
  onReadAloud: callback => {
    const listener = (_event: Electron.IpcRendererEvent, scope: string, id: string, manual?: boolean) =>
      callback(scope, id, manual)

    ipcRenderer.on('hermes:video-pet:read-aloud', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:read-aloud', listener)
  },
  dialogue: (scope, id, request) => ipcRenderer.invoke('hermes:video-pet:dialogue', scope, id, request),
  cancelDialogue: (scope, id) => ipcRenderer.send('hermes:video-pet:dialogue-cancel', scope, id),
  transcribe: (scope, petId, requestId, audio) =>
    ipcRenderer.invoke('hermes:video-pet:transcribe', scope, petId, requestId, audio),
  captureScreen: scope => ipcRenderer.invoke('hermes:video-pet:capture-screen', scope),
  dialogueImage: (scope, id) => ipcRenderer.invoke('hermes:video-pet:dialogue-image', scope, id),
  onChatRequest: callback => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      scope: string,
      id: string,
      request: PetChatInput
    ) => callback(scope, id, request)

    ipcRenderer.on('hermes:video-pet:chat-request', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:chat-request', listener)
  },
  finishChat: (scope, id, result) => ipcRenderer.send('hermes:video-pet:chat-result', scope, id, result),
  onAudioRequest: callback => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      scope: string,
      id: string,
      request: PetAudioRequest
    ) => callback(scope, id, request)

    ipcRenderer.on('hermes:video-pet:audio-request', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:audio-request', listener)
  },
  finishAudio: (scope, id, result) => ipcRenderer.send('hermes:video-pet:audio-result', scope, id, result),
  finishWhisper: (scope, id, result) => ipcRenderer.send('hermes:video-pet:whisper-result', scope, id, result),
  onWhisper: callback => {
    const listener = (
      _event: Electron.IpcRendererEvent,
      scope: string,
      id: string,
      imageId?: string,
      requestId?: string,
      surface?: 'web' | 'desktop'
    ) => callback(scope, id, imageId, requestId, surface)

    ipcRenderer.on('hermes:video-pet:whisper', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:whisper', listener)
  },
  say: (scope, id, utterance) => ipcRenderer.invoke('hermes:video-pet:say', scope, id, utterance),
  voiceEvent: (scope, id, value) => ipcRenderer.invoke('hermes:video-pet:voice-event', scope, id, value),
  available: process.platform === 'win32',
  activate: scope => ipcRenderer.invoke('hermes:video-pet:activate', scope),
  onOrganizerChanged: callback => {
    const listener = (_event: Electron.IpcRendererEvent, scope: string) => callback(scope)
    ipcRenderer.on('hermes:video-pet:organizer-changed', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:organizer-changed', listener)
  },
  startup: (scope, action) => ipcRenderer.invoke('hermes:video-pet:startup', scope, action),
  openBrowser: (scope, id) => ipcRenderer.invoke("hermes:video-pet:browser", scope, id),
  encodeClip: (scope, id, clip, cut) => ipcRenderer.invoke("hermes:video-pet:encode", scope, id, clip, cut),
  addClips: (scope, id) => ipcRenderer.invoke("hermes:video-pet:add-clips", scope, id),
  exportPack: (scope, id, provenance) => ipcRenderer.invoke("hermes:video-pet:export-pack", scope, id, provenance),
  configuration: (scope, request) => ipcRenderer.invoke('hermes:video-pet:configuration', scope, request),
  organizer: scope => ipcRenderer.invoke('hermes:video-pet:organizer', scope),
  orphanHistory: (scope, request) => ipcRenderer.invoke('hermes:video-pet:orphan-history', scope, request),
  importHistory: scope => ipcRenderer.invoke('hermes:video-pet:import-history', scope),
  importDirectory: scope => ipcRenderer.invoke('hermes:video-pet:import-directory', scope),
  importOrganizer: scope => ipcRenderer.invoke('hermes:video-pet:import-organizer', scope),
  editNote: (scope, change) => ipcRenderer.invoke('hermes:video-pet:edit-note', scope, change),
  listTodos: scope => ipcRenderer.invoke('hermes:video-pet:todos', scope),
  editTodo: (scope, change) => ipcRenderer.invoke('hermes:video-pet:edit-todo', scope, change),
  setWorkState: (scope, state, byPet, tasks, owner) => ipcRenderer.send('hermes:video-pet:work', scope, state, byPet, tasks, owner),
  notify: (scope, kind, id, body) => ipcRenderer.send('hermes:video-pet:notify', scope, kind, id, body),
  onChanged: callback => {
    const listener = (_event, snapshot) => callback(snapshot)
    ipcRenderer.on('hermes:video-pet:changed', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:changed', listener)
  },
  trigger: (scope, id, action) => ipcRenderer.invoke('hermes:video-pet:trigger', scope, id, action),
  openChat: (scope, id) => ipcRenderer.invoke('hermes:video-pet:open-chat', scope, id),
  shortcut: (action, scope, id) => ipcRenderer.invoke('hermes:video-pet:shortcut', action, scope, id),
  onOpenChat: callback => {
    const listener = (_event, scope: string, id: string, intent: Parameters<typeof callback>[2]) =>
      callback(scope, id, intent)

    ipcRenderer.on('hermes:video-pet:chat', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:chat', listener)
  },
  onOpenPanel: callback => {
    const listener = (_event, panel: Parameters<typeof callback>[0]) => callback(panel)
    ipcRenderer.on('hermes:video-pet:panel', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:panel', listener)
  },
  setChatSession: (scope, id, sessionId) =>
    ipcRenderer.invoke('hermes:video-pet:set-chat-session', scope, id, sessionId),
  importVideo: scope => ipcRenderer.invoke('hermes:video-pet:import-video', scope),
  importPack: scope => ipcRenderer.invoke('hermes:video-pet:import-pack', scope),
  update: (scope, id, patch) => ipcRenderer.invoke('hermes:video-pet:update', scope, id, patch),
  recall: (scope, id) => ipcRenderer.invoke('hermes:video-pet:recall', scope, id),
  duplicate: (scope, id, name) => ipcRenderer.invoke('hermes:video-pet:duplicate', scope, id, name),
  remove: (scope, id) => ipcRenderer.invoke('hermes:video-pet:remove', scope, id),
  panelChat: request => ipcRenderer.invoke('hermes:video-pet:panel-chat',request),
  getPanelContext: () => ipcRenderer.invoke('hermes:video-pet:panel-context'),
  onPanelContext: callback => {
    const listener = (_event: Electron.IpcRendererEvent, context: VideoPetPanelContext) => callback(context)
    ipcRenderer.on('hermes:video-pet:panel-context', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:panel-context', listener)
  },
  controlPanel: action => ipcRenderer.invoke('hermes:video-pet:panel-control', action),
  resizeBubble: size => ipcRenderer.send('hermes:video-pet:bubble-size', size),
  getWindowPet: () => ipcRenderer.invoke('hermes:video-pet:get-window'),
  onWindowPet: callback => {
    const listener = (_event, pet) => callback(pet)
    ipcRenderer.on('hermes:video-pet:window', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:window', listener)
  },
  setHit: hit => ipcRenderer.send('hermes:video-pet:hit', hit),
  drag: (phase, scope, id) => ipcRenderer.send('hermes:video-pet:drag', phase, scope, id),
  armSlingshot: () => ipcRenderer.send('hermes:video-pet:sling'),
  setSleeping: (scope, id, sleeping) => ipcRenderer.invoke('hermes:video-pet:sleep', scope, id, sleeping),
  wakeWindowPet: () => ipcRenderer.send('hermes:video-pet:wake'),
  walk: request => ipcRenderer.send('hermes:video-pet:walk', request),
  roleProgram: id => ipcRenderer.invoke('hermes:video-pet:role-program', id),
  openMenu: (scope, petId, menu) => ipcRenderer.send('hermes:video-pet:menu', scope, petId, menu),
  onAppMenuAction: callback => {
    const listener = (_event, scope: string, petId: string, clipId: string | string[] | null) => callback(scope, petId, clipId)
    ipcRenderer.on('hermes:video-pet:app-menu-action', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:app-menu-action', listener)
  },
  onMotion: callback => {
    const listener = (_event, scope, petId, command) => callback(scope, petId, command)
    ipcRenderer.on('hermes:video-pet:motion', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:motion', listener)
  },
  onPhysics: callback => {
    const listener = (_event, frame) => callback(frame)
    ipcRenderer.on('hermes:video-pet:physics-frame', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:physics-frame', listener)
  },
  onPlay: callback => {
    const listener = (_event, clipId) => callback(clipId)
    ipcRenderer.on('hermes:video-pet:play', listener)

    return () => ipcRenderer.removeListener('hermes:video-pet:play', listener)
  }
} satisfies VideoPetBridge
