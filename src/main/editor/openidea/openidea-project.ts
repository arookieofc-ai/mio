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
import { openIdeaErrorDetails, startOpenIdeaServer } from './openidea-server'
import { OpenIdeaLibrarySources } from './openidea-library-sources'
import type { OpenIdeaLibrarySourceResult } from '../../../shared/rpc-contract/editor/openidea-library-source'
import type { OpenIdeaLibraryTreeOperation } from '../../../shared/rpc-contract/editor/openidea-library-tree'
import type { OpenIdeaProjectOwner } from './openidea-project-owner'

type ProjectPurpose = 'editor' | 'debugger' | 'snapshot'

// Same-directory sessions share draft conflict detection only within the same trust boundary.
function serverKey(owner: OpenIdeaProjectOwner, purpose: ProjectPurpose = 'editor'): string {
  return JSON.stringify([owner.root, owner.caller, owner.inheritTrust, purpose])
}

async function openProject(
  binary: string,
  { root, inheritTrust }: OpenIdeaProjectOwner,
  dedicatedDebugger: boolean
) {
  const start = performance.now()
  const server = startOpenIdeaServer(binary, inheritTrust ? root : undefined, dedicatedDebugger)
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

export async function openIdeaProjectUsage(owner: OpenIdeaProjectOwner) {
  const keys = [serverKey(owner), serverKey(owner, 'snapshot')]
  const usage = await Promise.all(
    keys.map(async (key) => {
      const server = await projects.get(key)?.server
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
  owner: OpenIdeaProjectOwner,
  purpose: ProjectPurpose = 'editor'
) {
  const dedicatedDebugger = purpose === 'debugger' && process.platform === 'win32'
  const isolated = dedicatedDebugger || purpose === 'snapshot'
  const key = serverKey(owner, isolated ? purpose : 'editor')
  let project = projects.get(key)
  if (!project) {
    if (!registeredShutdown && hasAppEnvironment()) {
      getAppEnvironment().onWillQuit(closeProjects)
      registeredShutdown = true
    }
    project = {
      server: openProject(binary, owner, dedicatedDebugger),
      users: 0,
      owner: owner.caller,
      mode: 'smart',
      lastUsed: Date.now(),
      nextRequest: 1,
      documents: new OpenIdeaDocuments(owner.root),
      libraries: new OpenIdeaLibrarySources(owner.root)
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
  owner: OpenIdeaProjectOwner,
  run: (project: Project, server: Awaited<Project['server']>) => Promise<T>,
  purpose: 'editor' | 'snapshot' = 'editor'
): Promise<T> {
  const held = await acquireOpenIdeaProject(binary, owner, purpose)
  try {
    return await run(held.project, held.server)
  } catch (error) {
    const details = openIdeaErrorDetails(error)
    if (details) {
      throw new Error(details.message, { cause: error })
    }
    throw error
  } finally {
    held.release()
  }
}

export function completeOpenIdeaSnapshot(
  binary: string,
  owner: OpenIdeaProjectOwner,
  path: string,
  text: string,
  pos: OpenIdeaPosition,
  mode: LanguageServiceMode = 'smart'
): Promise<OpenIdeaCompletion[]> {
  return withProject(
    binary,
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
  owner: OpenIdeaProjectOwner,
  path: string,
  operation: OpenIdeaDocumentOperation,
  mode?: LanguageServiceMode
): Promise<OpenIdeaDocumentResult> {
  if (
    operation.kind !== 'open' &&
    operation.kind !== 'openDisk' &&
    !projects.has(serverKey(owner))
  ) {
    return { kind: 'expired' }
  }
  return withProject(binary, owner, async (project, server) => {
    if (mode) {
      project.mode = mode
    }
    const result = await project.documents.run(server, path, operation, owner.worktreeId)
    if (
      operation.kind !== 'navigate' ||
      operation.action === 'references' ||
      result.kind !== 'locations'
    ) {
      return result
    }
    const items = await project.libraries.identifyLocations(server, owner.worktreeId, result.items)
    return { ...result, items }
  })
}

export function browseOpenIdeaLibraries(
  binary: string,
  owner: OpenIdeaProjectOwner,
  operation: OpenIdeaLibraryTreeOperation
) {
  return withProject(binary, owner, (project, server) =>
    project.libraries.browse(server, owner.worktreeId, operation)
  )
}

export async function readOpenIdeaLibrarySource(
  binary: string,
  owner: OpenIdeaProjectOwner,
  handle: string
): Promise<OpenIdeaLibrarySourceResult> {
  if (!projects.has(serverKey(owner))) {
    return { kind: 'unavailable' }
  }
  return withProject(binary, owner, (project, server) =>
    project.libraries.read(server, owner.worktreeId, handle)
  )
}
