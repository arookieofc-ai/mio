import { enumerateHostProcesses } from '../../memory/host-process-index'
import { collectSubtree, type ProcIndex } from '../../memory/process-index'
import type { LanguageServiceUsage } from '../../../shared/editor/language-service-mode'
import type { startOpenIdeaServer } from './openidea-server'

type Server = ReturnType<typeof startOpenIdeaServer>
type LanguageServer = { id: number; name: string; label?: string; pid?: number }
type Startup = { pending: Set<number>; ready: number; listeners: Set<() => void> }
const python = new WeakMap<Server, Startup>()
const pythonTools = new Set(['ty', 'ruff', 'pyright', 'basedpyright'])
let snapshot: { expires: number; index: Promise<ProcIndex | null> } | undefined

export function sampleEditorProcesses() {
  if (!snapshot || snapshot.expires < Date.now()) {
    snapshot = {
      expires: Date.now() + 5_000,
      index: enumerateHostProcesses({ trackCpu: false, withStartTimes: true }).catch(() => null)
    }
  }
  return snapshot.index
}

export function processTreeBytes(
  index: ProcIndex | null,
  pid: number | undefined,
  excluded?: Set<number>
) {
  if (!pid || !index?.byPid.has(pid)) {
    return null
  }
  return collectSubtree(index, pid, excluded, true).reduce(
    (total, child) => total + (index.byPid.get(child)?.memory ?? 0),
    0
  )
}

export function trackServiceStartup(server: Server) {
  const started = new Map<number, number>()
  const durations = new Map<number, number>()
  const startup: Startup = { pending: new Set(), ready: 0, listeners: new Set() }
  python.set(server, startup)
  server.onEvent<{ type: string; name: string; server: number; status: string }>(({ event }) => {
    if (event?.type !== 'languageServer') {
      return
    }
    const id = event.server
    if (event.status === 'starting') {
      started.set(id, performance.now())
      durations.delete(id)
      if (pythonTools.has(event.name)) {
        startup.pending.add(id)
      }
      return
    }
    const ready = event.status === 'ready' || event.status === 'busy'
    if (ready) {
      const start = started.get(id)
      if (start !== undefined) {
        durations.set(id, Math.round(performance.now() - start))
      }
    } else {
      durations.delete(id)
    }
    started.delete(id)
    if (startup.pending.delete(id)) {
      if (ready) {
        startup.ready++
      }
      if (!startup.pending.size) {
        for (const listener of startup.listeners) {
          listener()
        }
      }
    }
  })
  return durations
}

export function watchPythonStartup(server: Server) {
  const startup = python.get(server)
  if (!startup) {
    return
  }
  const ready = startup.ready
  return async () => {
    if (startup.pending.size) {
      await new Promise<void>((resolve) => {
        const finish = () => {
          clearTimeout(limit)
          startup.listeners.delete(finish)
          resolve()
        }
        const limit = setTimeout(finish, 3_000)
        startup.listeners.add(finish)
      })
    }
    return startup.ready !== ready
  }
}

export async function readServiceUsage(
  server: Server,
  startupMs: number,
  durations: Map<number, number>
): Promise<LanguageServiceUsage[]> {
  if (server.closed || !server.pid) {
    return []
  }
  const [index, children] = await Promise.all([
    sampleEditorProcesses(),
    server.invoke<LanguageServer[]>('lsp_servers', {}, null).catch(() => [])
  ])
  if (server.closed) {
    return []
  }
  const services: LanguageServiceUsage[] = []
  const excluded = new Set<number>()
  for (const { id, label, name, pid } of children) {
    if (!pid || excluded.has(pid)) {
      continue
    }
    excluded.add(pid)
    services.push({
      name: label || name,
      pid,
      memoryBytes: processTreeBytes(index, pid),
      startupMs: durations.get(id) ?? null
    })
  }
  services.unshift({
    name: 'OpenIDEA',
    pid: server.pid,
    startupMs,
    memoryBytes: processTreeBytes(index, server.pid, excluded)
  })
  return services
}
