import type { ClientSessionState } from '@/app/types'
import type { TodoItem } from '@/lib/todos'
import type { SessionOwnerScope } from '@/store/session-request-router'

export function videoPetOwnerMatches(
  owner: SessionOwnerScope,
  connection: string,
  profile: string,
  soleBackend: boolean
) {
  if (!owner) {
    return soleBackend
  }

  if (typeof owner === 'string') {
    return connection === 'local' && owner === profile
  }

  return owner.connectionId === connection && owner.profile === profile
}

export function videoPetWorkDetails(
  state: Pick<ClientSessionState, 'busy' | 'needsInput' | 'messages'>,
  todos: readonly TodoItem[]
): string | undefined {
  if (!state.busy || state.needsInput) {
    return undefined
  }
  const tools = new Set<string>()

  for (const message of state.messages) {
    for (const part of message.parts) {
      if (
        part.type === 'tool-call' &&
        part.result === undefined &&
        part.completedAt === undefined &&
        !part.interrupted
      ) {
        tools.add(part.toolName)
      }
    }
  }

  const counted = todos.filter(todo => todo.status !== 'cancelled')
  const running = counted.filter(todo => todo.status === 'in_progress').map(todo => todo.content)

  const progress = counted.length
    ? counted.filter(todo => todo.status === 'completed').length + '/' + counted.length
    : ''

  return (
    [progress, ...running.slice(0, 3), ...[...tools].slice(0, 3)].filter(Boolean).join(' · ').slice(0, 2000) ||
    undefined
  )
}
