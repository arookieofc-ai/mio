import { useSyncExternalStore } from 'react'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import { createListenerSubscription } from '../../../../../shared/events/listener-set'
import { createVoidListeners } from '../../../../../shared/events/void-listeners'
import type {
  AgendaItem,
  AgendaLocalPriority,
  LocalTodoRecord
} from '../../../../../shared/agenda/agenda-types'

const STORAGE_KEY = 'mio.agenda.localTodos.v1'

const { listeners, notify } = createVoidListeners()
const subscribe = createListenerSubscription(listeners)

let cachedTodos: LocalTodoRecord[] | null = null

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPriority(value: unknown): value is AgendaLocalPriority {
  return value === 'low' || value === 'medium' || value === 'high'
}

function readFromStorage(): LocalTodoRecord[] {
  if (typeof window === 'undefined') {
    return []
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    const valid: LocalTodoRecord[] = []
    for (const entry of parsed) {
      if (!isRecord(entry)) {
        continue
      }
      if (typeof entry.id !== 'string' || typeof entry.title !== 'string') {
        continue
      }
      const nowIso = new Date().toISOString()
      valid.push({
        id: entry.id,
        title: entry.title,
        notes: typeof entry.notes === 'string' ? entry.notes : undefined,
        dueDate: typeof entry.dueDate === 'string' ? entry.dueDate : null,
        priority: isPriority(entry.priority) ? entry.priority : 'medium',
        completed: Boolean(entry.completed),
        completedAt: typeof entry.completedAt === 'string' ? entry.completedAt : null,
        createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : nowIso,
        updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : nowIso
      })
    }
    return valid
  } catch {
    return []
  }
}

function writeToStorage(todos: LocalTodoRecord[]): void {
  cachedTodos = todos
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(todos))
    } catch {
      // Storage quota or private mode: keep in-memory state intact.
    }
  }
  notify()
}

export function getLocalTodosSnapshot(): LocalTodoRecord[] {
  if (cachedTodos === null) {
    cachedTodos = readFromStorage()
  }
  return cachedTodos
}

export function useLocalTodos(): LocalTodoRecord[] {
  return useSyncExternalStore(subscribe, getLocalTodosSnapshot, getLocalTodosSnapshot)
}

function createTodoId(): string {
  return createNonSecureContextUuid()
}

export function addLocalTodo(input: {
  title: string
  notes?: string
  dueDate?: string | null
  priority?: AgendaLocalPriority
}): LocalTodoRecord {
  const nowIso = new Date().toISOString()
  const next: LocalTodoRecord = {
    id: createTodoId(),
    title: input.title.trim(),
    notes: input.notes?.trim() || undefined,
    dueDate: input.dueDate?.trim() || null,
    priority: input.priority ?? 'medium',
    completed: false,
    completedAt: null,
    createdAt: nowIso,
    updatedAt: nowIso
  }
  writeToStorage([next, ...getLocalTodosSnapshot()])
  return next
}

export function toggleLocalTodoCompleted(id: string): LocalTodoRecord | null {
  const current = getLocalTodosSnapshot()
  let updatedRecord: LocalTodoRecord | null = null
  const nowIso = new Date().toISOString()
  const next = current.map((todo) => {
    if (todo.id !== id) {
      return todo
    }
    const completed = !todo.completed
    updatedRecord = {
      ...todo,
      completed,
      completedAt: completed ? nowIso : null,
      updatedAt: nowIso
    }
    return updatedRecord
  })
  if (updatedRecord) {
    writeToStorage(next)
  }
  return updatedRecord
}

export function updateLocalTodo(
  id: string,
  patch: Partial<Pick<LocalTodoRecord, 'title' | 'notes' | 'dueDate' | 'priority'>>
): void {
  const nowIso = new Date().toISOString()
  const next = getLocalTodosSnapshot().map((todo) =>
    todo.id === id
      ? {
          ...todo,
          ...(patch.title !== undefined ? { title: patch.title.trim() } : {}),
          ...(patch.notes !== undefined ? { notes: patch.notes.trim() || undefined } : {}),
          ...(patch.dueDate !== undefined ? { dueDate: patch.dueDate } : {}),
          ...(patch.priority !== undefined ? { priority: patch.priority } : {}),
          updatedAt: nowIso
        }
      : todo
  )
  writeToStorage(next)
}

export function deleteLocalTodo(id: string): LocalTodoRecord | null {
  const current = getLocalTodosSnapshot()
  const target = current.find((todo) => todo.id === id) ?? null
  if (!target) {
    return null
  }
  writeToStorage(current.filter((todo) => todo.id !== id))
  return target
}

export function restoreLocalTodo(record: LocalTodoRecord): void {
  const current = getLocalTodosSnapshot()
  if (current.some((todo) => todo.id === record.id)) {
    return
  }
  writeToStorage([record, ...current])
}

export function localTodosToAgendaItems(todos: readonly LocalTodoRecord[]): AgendaItem[] {
  return todos.map((todo) => ({
    id: `local:${todo.id}`,
    source: 'local',
    kind: 'local_task',
    title: todo.title,
    subtitle: todo.notes,
    dueAt: todo.dueDate ?? null,
    updatedAt: todo.updatedAt,
    completed: todo.completed,
    urgent: todo.priority === 'high' && !todo.completed,
    meta: {
      provider: 'local',
      localId: todo.id,
      notes: todo.notes,
      priority: todo.priority ?? 'medium'
    }
  }))
}
