import type { VideoPetTodo } from './video-pet-types'

const minute = 60_000
const hour = 60 * minute
const day = 24 * hour
const reminderWindow = 7 * day

const reminderSteps = [
  { remaining: 3 * day, interval: day },
  { remaining: day, interval: 12 * hour },
  { remaining: 6 * hour, interval: 4 * hour },
  { remaining: hour, interval: hour },
  { remaining: 15 * minute, interval: 20 * minute }
]

export function videoPetDeadline(todo: VideoPetTodo): number {
  return todo.dueAt ?? (todo.due ? new Date(todo.due + 'T23:59:59').getTime() : Number.POSITIVE_INFINITY)
}

function reminderInterval(remaining: number): number {
  if (!Number.isFinite(remaining) || remaining > reminderWindow || remaining <= -reminderWindow) {
    return Number.POSITIVE_INFINITY
  }

  if (remaining <= 0) {
    return remaining <= -day ? 6 * hour : 30 * minute
  }

  return reminderSteps.find(step => remaining >= step.remaining)?.interval ?? 5 * minute
}

function nextReminder(todo: VideoPetTodo, due: number, now: number): number {
  if (todo.done) {
    return Number.POSITIVE_INFINITY
  }

  const interval = reminderInterval(due - now)

  if (!Number.isFinite(interval)) {
    return Number.POSITIVE_INFINITY
  }

  if (todo.lastRemindedAt !== undefined) {
    return todo.lastRemindedAt + interval
  }

  if (todo.createdAt === undefined) {
    return due - now > 0 ? due : now
  }

  const remainingAtCreation = due - todo.createdAt

  if (remainingAtCreation > reminderWindow) {
    return todo.createdAt + interval
  }

  return todo.createdAt + Math.min(reminderInterval(remainingAtCreation), Math.max(0, remainingAtCreation))
}

export function pickVideoPetReminder(todos: VideoPetTodo[], now: number): VideoPetTodo | undefined {
  const ordered = todos
    .map(todo => {
      const due = videoPetDeadline(todo)

      return { todo, due, at: nextReminder(todo, due, now) }
    })
    .filter(item => item.at <= now)

  ordered.sort((a, b) => a.at - b.at || a.due - b.due)

  return ordered[0]?.todo
}
