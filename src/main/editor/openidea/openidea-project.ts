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
import { openIdeaErrorDetails, startOpenIdeaServer } from './openidea-server'
import { OpenIdeaLibrarySources } from './openidea-library-sources'
import type { OpenIdeaLibrarySourceResult } from '../../../shared/rpc-contract/editor/openidea-library-source'
import type { OpenIdeaLibraryTreeOperation } from '../../../shared/rpc-contract/editor/openidea-library-tree'

export type OpenIdeaProjectOwner = {
  root: string
  caller: string
  worktreeId: string
  inheritTrust: boolean
}

export function openIdeaProjectKey(owner: OpenIdeaProjectOwner): string {
  return JSON.stringify([owner.root, owner.caller, owner.worktreeId, owner.inheritTrust])
}

export function sameOpenIdeaProjectOwner(
  a: OpenIdeaProjectOwner,
  b: OpenIdeaProjectOwner
): boolean {
  return openIdeaProjectKey(a) === openIdeaProjectKey(b)
}

// Same-directory sessions share draft conflict detection only within the same trust boundary.
function serverKey(owner: OpenIdeaProjectOwner, dedicatedDebugger = false): string {
  return JSON.stringify([owner.root, owner.caller, owner.inheritTrust, dedicatedDebugger])
}

async function openProject(
  binary: string,
  { root, inheritTrust }: OpenIdeaProjectOwner,
  dedicatedDebugger: boolean
) {
  const server = startOpenIdeaServer(binary, inheritTrust ? root : undefined, dedicatedDebugger)
  try {
    await server.initialize()
    await server.invoke('open_project', { path: root })
    return server
  } catch (error) {
    server.close()
    throw error
  }
}

type Project = {
  server: ReturnType<typeof openProject>
  users: number
  idle?: NodeJS.Timeout
  documents: OpenIdeaDocuments
  libraries: OpenIdeaLibrarySources
  nextRequest: number
}
const projects = new Map<string, Project>()
let registeredShutdown = false

function closeProjects(): void {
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
  purpose: 'editor' | 'debugger' = 'editor'
) {
  const dedicatedDebugger = purpose === 'debugger' && process.platform === 'win32'
  const key = serverKey(owner, dedicatedDebugger)
  let project = projects.get(key)
  if (!project) {
    if (!registeredShutdown && hasAppEnvironment()) {
      getAppEnvironment().onWillQuit(closeProjects)
      registeredShutdown = true
    }
    project = {
      server: openProject(binary, owner, dedicatedDebugger),
      users: 0,
      nextRequest: 1,
      documents: new OpenIdeaDocuments(owner.root),
      libraries: new OpenIdeaLibrarySources(owner.root)
    }
    projects.set(key, project)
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
      const delay = Math.max(120_000, retained.documents.editHistory.expiresAt - Date.now())
      retained.idle = setTimeout(() => {
        projects.delete(key)
        server.close()
      }, delay)
      retained.idle.unref()
    }
  }
  return { project: retained, server, release }
}

async function withProject<T>(
  binary: string,
  owner: OpenIdeaProjectOwner,
  run: (project: Project, server: Awaited<Project['server']>) => Promise<T>
): Promise<T> {
  const held = await acquireOpenIdeaProject(binary, owner)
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
  pos: OpenIdeaPosition
): Promise<OpenIdeaCompletion[]> {
  const snapshot = { ...owner, caller: JSON.stringify(['snapshot', owner.caller]) }
  return withProject(binary, snapshot, (project, server) =>
    server.invoke<OpenIdeaCompletion[]>('lsp_snapshot_completion', {
      path,
      text,
      pos,
      request: project.nextRequest++
    })
  )
}

export async function runOpenIdeaDocumentOperation(
  binary: string,
  owner: OpenIdeaProjectOwner,
  path: string,
  operation: OpenIdeaDocumentOperation
): Promise<OpenIdeaDocumentResult> {
  if (
    operation.kind !== 'open' &&
    operation.kind !== 'openDisk' &&
    !projects.has(serverKey(owner))
  ) {
    return { kind: 'expired' }
  }
  return withProject(binary, owner, async (project, server) => {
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
