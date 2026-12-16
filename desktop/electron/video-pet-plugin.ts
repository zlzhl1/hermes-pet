import variant from '@jitl/quickjs-singlefile-browser-release-sync'
import { newQuickJSWASMModuleFromVariant, type QuickJSContext } from 'quickjs-emscripten-core'

export interface RoleProgram {
  api: 1
  key: string
  version: string
  source: string
}

export interface RoleMenu {
  label: string
  command?: string
  children?: RoleMenu[]
}

export interface RoleReply {
  clip?: string
  names?: string[]
  message?: string
  action?: string
  menu?: RoleMenu[]
  panel?: unknown
  storage?: string
}

export function safeRoleMenu(input: unknown): RoleMenu[] {
  let budget = 160

  const clean = (items: unknown, depth: number): RoleMenu[] => {
    if (!Array.isArray(items) || depth > 3) {return []}
    const result: RoleMenu[] = []

    for (const candidate of items) {
      if (--budget < 0) {break}

      if (!candidate || typeof candidate.label !== 'string' || !candidate.label.trim()) {continue}
      const label = candidate.label.slice(0, 96).replaceAll('&', '&&')

      if (typeof candidate.command === 'string' && candidate.command.length <= 256) {
        result.push({ label, command: candidate.command })
      } else {
        const children = clean(candidate.children, depth + 1)

        if (children.length) {result.push({ label, children })}
      }
    }

    return result
  }

  return clean(input, 0)
}

let engine: ReturnType<typeof newQuickJSWASMModuleFromVariant> | undefined

export async function createRoleVM(program: RoleProgram, input: unknown, storage = '') {
  if (program.api !== 1 || !program.source || program.source.length > 3 * 1024 * 1024) {
    throw Error('Unsupported pet plugin')
  }

  engine ??= newQuickJSWASMModuleFromVariant(variant)
  const wasm = await engine
  const context: QuickJSContext = wasm.newContext()
  let deadline = 0
  context.runtime.setMemoryLimit(24 * 1024 * 1024)
  context.runtime.setMaxStackSize(512 * 1024)
  context.runtime.setInterruptHandler(() => performance.now() > deadline)

  const dispose = () => {
    if (context.alive) {context.dispose()}
  }

  function evaluate(code: string, limit: number) {
    deadline = performance.now() + limit
    const result = context.evalCode(code, 'role.js', { type: 'global' })

    if (!('value' in result)) {
      result.error.dispose()
      throw Error('Pet plugin failed or exceeded its execution budget')
    }

    try {
      if (context.typeof(result.value) !== 'string') {throw Error('Invalid plugin response')}

      return context.getString(result.value)
    } finally {
      result.value.dispose()
    }
  }

  function send(event: string, body: unknown = null): RoleReply {
    const encoded = JSON.stringify(JSON.stringify([event, body]))
    const raw = evaluate('dispatchRole(' + encoded + ')', event === 'mount' ? 400 : 120)

    if (raw.length > 512 * 1024) {throw Error('Oversized plugin response')}
    const reply = JSON.parse(raw)

    if (reply === null || typeof reply !== 'object' || Array.isArray(reply)) {throw Error('Bad plugin response')}

    return reply
  }

  try {
    const init = JSON.stringify(JSON.stringify({ input, storage }))
    evaluate(program.source + '\n;globalThis.dispatchRole = (() => {' +
      'const {input,storage} = JSON.parse(' + init + ');' +
      'const handler = globalThis.createPetPlugin(input, storage);' +
      'if(typeof handler !== "function") throw Error();' +
      'return payload => JSON.stringify(handler(...JSON.parse(payload)) ?? {});' +
      '})(); "ready"', 900)

    return { send, dispose }
  } catch (error) {
    dispose()
    throw error
  }
}
