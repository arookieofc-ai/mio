import type {
  OpenIdeaCompletion,
  OpenIdeaPosition
} from '../../../shared/rpc-contract/editor/openidea-params'
import type {
  OpenIdeaDocumentOperation,
  OpenIdeaDocumentResult
} from '../../../shared/rpc-contract/editor/openidea-document'
import { getAppEnvironment, hasAppEnvironment } from '../../../shared/app-lifecycle/app-environment'
import { OpenIdeaDocuments } from './openidea-documents'
import {
  languageServiceLimits,
  type LanguageServiceMode
} from '../../../shared/editor/language-service-mode'
import {
  processTreeBytes,
  readServiceUsage,
  sampleEditorProcesses,
  trackServiceStartup
} from './openidea-resources'
import { startOpenIdeaServer } from './openidea-server'
import { OpenIdeaLibrarySources } from './openidea-library-sources'
import type { OpenIdeaLibrarySourceResult } from '../../../shared/rpc-contract/editor/openidea-library-source'
import type { OpenIdeaLibraryTreeOperation } from '../../../shared/rpc-contract/editor/openidea-library-tree'

async function openProject(binary: string, root: string, dedicatedDebugger: boolean) {
  const start = performance.now()
  const server = startOpenIdeaServer(binary, dedicatedDebugger)
  const durations = trackServiceStartup(server)
  try {
    await server.initialize()
    await server.invoke('open_project', { path: root })
    return Object.assign(server, { durations, startupMs: Math.round(performance.now() - start) })
  } catch (error) {
    server.close()
    throw error
  }
}

type Project = {
  server: ReturnType<typeof openProject>
  users: number
  owner: string
  mode: LanguageServiceMode
  lastUsed: number
  pid?: number
  idle?: NodeJS.Timeout
  documents: OpenIdeaDocuments
  libraries: OpenIdeaLibrarySources
  nextRequest: number
}
const projects = new Map<string, Project>()
let registeredShutdown = false
let pressureCheck: NodeJS.Timeout | undefined

function evictIdle(key: string, project: Project) {
  if (
    projects.get(key) !== project ||
    project.users ||
    project.documents.protectedUntil > Date.now()
  ) {
    return false
  }
  clearTimeout(project.idle)
  projects.delete(key)
  void project.server.then(
    (server) => server.close(),
    () => {}
  )
  return true
}

async function enforceBudgets() {
  const index = await sampleEditorProcesses()
  if (!index) {
    return
  }
  const totals = new Map<string, number>()
  const oldest = [...projects.entries()].sort(([, a], [, b]) => a.lastUsed - b.lastUsed)
  for (const [, project] of oldest) {
    const bytes = processTreeBytes(index, project.pid) ?? 0
    totals.set(project.owner, (totals.get(project.owner) ?? 0) + bytes)
  }
  for (const [key, project] of oldest) {
    const total = totals.get(project.owner) ?? 0
    if (
      total <= languageServiceLimits[project.mode].budgetMiB * 1024 ** 2 ||
      Date.now() - project.lastUsed < 10_000
    ) {
      continue
    }
    if (evictIdle(key, project)) {
      totals.set(project.owner, total - (processTreeBytes(index, project.pid) ?? 0))
    }
  }
}

function schedulePressureCheck() {
  if (pressureCheck || !projects.size) {
    return
  }
  pressureCheck = setTimeout(() => {
    pressureCheck = undefined
    if (projects.size) {
      void enforceBudgets().finally(schedulePressureCheck)
    }
  }, 15_000)
  pressureCheck.unref()
}

export async function openIdeaProjectUsage(root: string, owner: string) {
  const keys = [
    [root, owner],
    [root, owner, 'snapshot']
  ]
  const usage = await Promise.all(
    keys.map(async (key) => {
      const server = await projects.get(JSON.stringify(key))?.server
      return server ? readServiceUsage(server, server.startupMs, server.durations) : []
    })
  )
  return usage.flat()
}

function closeProjects(): void {
  clearTimeout(pressureCheck)
  pressureCheck = undefined
  for (const project of projects.values()) {
    clearTimeout(project.idle)
    void project.server.then(
      (server) => server.close(),
      () => {}
    )
  }
  projects.clear()
  registeredShutdown = false
}

export async function acquireOpenIdeaProject(
  binary: string,
  root: string,
  owner: string,
  purpose: 'editor' | 'debugger' | 'snapshot' = 'editor'
) {
  const dedicatedDebugger = purpose === 'debugger' && process.platform === 'win32'
  const isolated = dedicatedDebugger || purpose === 'snapshot'
  const key = JSON.stringify(isolated ? [root, owner, purpose] : [root, owner])
  let project = projects.get(key)
  if (!project) {
    if (!registeredShutdown && hasAppEnvironment()) {
      getAppEnvironment().onWillQuit(closeProjects)
      registeredShutdown = true
    }
    project = {
      server: openProject(binary, root, dedicatedDebugger),
      users: 0,
      owner,
      mode: 'smart',
      lastUsed: Date.now(),
      nextRequest: 1,
      documents: new OpenIdeaDocuments(root),
      libraries: new OpenIdeaLibrarySources(root)
    }
    projects.set(key, project)
    schedulePressureCheck()
  }
  clearTimeout(project.idle)
  project.users++
  const retained = project
  const server = await retained.server.catch((error: unknown) => {
    retained.users--
    if (projects.get(key) === retained) {
      projects.delete(key)
    }
    throw error
  })
  retained.pid = server.pid
  let released = false
  const release = () => {
    if (released) {
      return
    }
    released = true
    retained.users--
    if (projects.get(key) !== retained) {
      return
    }
    if (server.closed || (dedicatedDebugger && retained.users === 0)) {
      projects.delete(key)
      server.close()
    } else if (retained.users === 0) {
      retained.lastUsed = Date.now()
      const delay = Math.max(
        languageServiceLimits[retained.mode].idleMs,
        retained.documents.protectedUntil - retained.lastUsed
      )
      retained.idle = setTimeout(() => evictIdle(key, retained), delay)
      retained.idle.unref()
    }
  }
  return { project: retained, server, release }
}

async function withProject<T>(
  binary: string,
  root: string,
  owner: string,
  run: (project: Project, server: Awaited<Project['server']>) => Promise<T>,
  purpose: 'editor' | 'snapshot' = 'editor'
): Promise<T> {
  const held = await acquireOpenIdeaProject(binary, root, owner, purpose)
  try {
    return await run(held.project, held.server)
  } finally {
    held.release()
  }
}

export function completeOpenIdeaSnapshot(
  binary: string,
  root: string,
  path: string,
  text: string,
  pos: OpenIdeaPosition,
  owner: string,
  mode: LanguageServiceMode = 'smart'
): Promise<OpenIdeaCompletion[]> {
  return withProject(
    binary,
    root,
    owner,
    (project, server) => {
      project.mode = mode
      return server.invoke<OpenIdeaCompletion[]>('lsp_snapshot_completion', {
        path,
        text,
        pos,
        request: project.nextRequest++
      })
    },
    'snapshot'
  )
}

export async function runOpenIdeaDocumentOperation(
  binary: string,
  root: string,
  path: string,
  owner: string,
  operation: OpenIdeaDocumentOperation,
  workspace: string,
  mode?: LanguageServiceMode
): Promise<OpenIdeaDocumentResult> {
  if (
    operation.kind !== 'open' &&
    operation.kind !== 'openDisk' &&
    !projects.has(JSON.stringify([root, owner]))
  ) {
    return { kind: 'expired' }
  }
  return withProject(binary, root, owner, async (project, server) => {
    if (mode) {
      project.mode = mode
    }
    const result = await project.documents.run(server, path, operation, workspace)
    if (
      operation.kind !== 'navigate' ||
      operation.action === 'references' ||
      result.kind !== 'locations'
    ) {
      return result
    }
    const items = await project.libraries.identifyLocations(server, workspace, result.items)
    return { ...result, items }
  })
}

export function browseOpenIdeaLibraries(
  binary: string,
  root: string,
  caller: string,
  workspace: string,
  operation: OpenIdeaLibraryTreeOperation
) {
  return withProject(binary, root, caller, (project, server) =>
    project.libraries.browse(server, workspace, operation)
  )
}

export async function readOpenIdeaLibrarySource(
  binary: string,
  root: string,
  caller: string,
  workspace: string,
  handle: string
): Promise<OpenIdeaLibrarySourceResult> {
  if (!projects.has(JSON.stringify([root, caller]))) {
    return { kind: 'unavailable' }
  }
  return withProject(binary, root, caller, (project, server) =>
    project.libraries.read(server, workspace, handle)
  )
}
