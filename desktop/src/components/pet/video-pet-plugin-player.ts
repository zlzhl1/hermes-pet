import { createRoleVM, type RoleReply, safeRoleMenu } from '../../../electron/video-pet-plugin'
import type { VideoPet } from '../../../electron/video-pet-types'

import { createRolePanel } from './video-pet-plugin-panel'
import type { VideoPetRole } from './video-pet-role'

const legacyStorage = new Map<string, string>()

export function migratePetStorage(key: string, prefix: string) {
  legacyStorage.set(key, prefix)
}

export function pluginPlayer(pet: VideoPet): VideoPetRole {
  const role = pet.bundledRole!
  const key = 'hermes.role.v1.' + role.key + '.' + pet.id
  const urls = new Map(pet.clips.map(clip => [clip.name, clip.url]))
  const panel = createRolePanel(urls, command => dispatch('command', command))
  let vm: Awaited<ReturnType<typeof createRoleVM>> | undefined
  let pending: string[] = []
  let last = ''

  function dispatch(event: string, body?: unknown): RoleReply {
    if (!vm) {return {}}

    try {
      const reply = vm.send(event, body)

      if (typeof reply.storage === 'string' && reply.storage.length <= 131072) {
        try { localStorage.setItem(key, reply.storage) } catch { console.warn('Pet state is not writable') }
      }

      if (typeof reply.message === 'string') {panel.message(reply.message, reply.action)}

      if ('panel' in reply) {panel.draw(reply.panel as Parameters<typeof panel.draw>[0])}

      return reply
    } catch {
      vm.dispose()
      vm = undefined
      panel.dispose()
      console.warn('Pet plugin disabled for this session')

      return {}
    }
  }

  return {
    mount() {
      let live = true

      const start = async () => {
        const program = await window.hermesDesktop?.videoPets?.roleProgram?.(pet.id)

        if (!live || !program || program.key !== role.key || program.version !== role.version) {return}
        let saved = ''

        try {
          const previous = legacyStorage.get(role.key)
          saved = localStorage.getItem(key) ?? (previous ? localStorage.getItem(previous + pet.id) : '') ?? ''
        } catch {saved = ''}

        const session = await createRoleVM(program, {
          id: pet.id, clips: [...urls.keys()], cues: pet.cues, groups: pet.actionGroups ?? [],
          events: pet.eventActionGroups ?? [],
          weights: { idle: pet.idleWeight ?? 10, turn: pet.turnWeight ?? 5, move: pet.moveWeight ?? 5 }
        }, saved)

        if (!live) {session.dispose();

 return}

        vm = session
        dispatch('mount')

        if (last) {dispatch('started', last)}

        for (const command of pending) {dispatch('command', command)}
        pending = []
      }

      void start().catch(() => console.warn('Pet plugin unavailable, using standard actions'))
      const timer = setInterval(() => dispatch('tick'), 10000)

      return () => {
        live = false
        clearInterval(timer)
        vm?.dispose()
        vm = undefined
        panel.dispose()
      }
    },
    menu: () => safeRoleMenu(dispatch('menu').menu),
    command(command) {
      if (!vm) {pending = [...pending.slice(-7), command];

 return}

      dispatch('command', command)
    },
    started(name) {
      last = name
      dispatch('started', name)
    },
    map(name) {
      const clip = dispatch('map', name).clip

      return clip && urls.has(clip) ? clip : name
    },
    select(names) {
      const result = dispatch('select', names).names
      const filtered = Array.isArray(result) ? result.filter(name => names.includes(name)) : []

      return filtered.length ? filtered : names
    },
    next(ended, facing, fixed) {
      const name = dispatch('next', { ended, facing, fixed }).clip

      return name && urls.has(name) ? name : ''
    }
  }
}
