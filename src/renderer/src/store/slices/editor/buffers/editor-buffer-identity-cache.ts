import type { OpenFile } from '../types/open-file'
import type { WorktreeOperationRouteState } from '@/lib/workspace/ownership/worktree-operation-route'
import { workspaceOwnerInputToken } from '@/lib/workspace/ownership/worktree-owner-rows-token'
import { editorBufferIdentityOf } from './editor-buffer-identity'

/** Route state plus the counter bumped when the runtime revision registry changes. */
export type EditorBufferRouteState = WorktreeOperationRouteState & {
  editorBufferIdentityRevision?: number
}

/** Every state field a file's identity can read; a change by reference re-resolves identities. */
export const EDITOR_BUFFER_ROUTE_INPUT_KEYS = [
  'repos',
  'worktreesByRepo',
  'detectedWorktreesByRepo',
  'folderWorkspaces',
  'projectGroups',
  'restoredRuntimeHostIdByWorkspaceSessionKey',
  'runtimeEnvironmentCatalogHydrated',
  'removedRuntimeEnvironmentIds',
  'runtimeEnvironments',
  'settings',
  'editorBufferIdentityRevision'
] as const satisfies readonly (keyof EditorBufferRouteState)[]

type RouteInputs = readonly unknown[]
type IdentityCache = WeakMap<OpenFile, string | null>

let epochInputs: RouteInputs = []
let identities: IdentityCache = new WeakMap()

function routeInputsOf(state: EditorBufferRouteState): RouteInputs {
  return EDITOR_BUFFER_ROUTE_INPUT_KEYS.map((key) => workspaceOwnerInputToken(state, key))
}

/** Whether two states resolve every editor route identically. */
export function editorBufferRouteInputsEqual(
  a: EditorBufferRouteState,
  b: EditorBufferRouteState
): boolean {
  return EDITOR_BUFFER_ROUTE_INPUT_KEYS.every(
    (key) =>
      a[key] === b[key] || workspaceOwnerInputToken(a, key) === workspaceOwnerInputToken(b, key)
  )
}

/** One token per distinct set of route inputs, so a keystroke resolves no routes. */
export function editorBufferRouteEpochOf(state: EditorBufferRouteState): object {
  return identityCacheFor(state)
}

function identityCacheFor(state: EditorBufferRouteState): IdentityCache {
  const inputs = routeInputsOf(state)
  if (
    inputs.length !== epochInputs.length ||
    inputs.some((input, index) => input !== epochInputs[index])
  ) {
    epochInputs = inputs
    identities = new WeakMap()
  }
  return identities
}

/** The file's identity key, cached per tab object and route inputs. */
export function editorBufferIdentityKeyOf(
  file: OpenFile,
  state: EditorBufferRouteState
): string | null {
  return cachedIdentityKey(file, state, identityCacheFor(state))
}

function cachedIdentityKey(
  file: OpenFile,
  state: EditorBufferRouteState,
  cache: IdentityCache
): string | null {
  const cached = cache.get(file)
  if (cached !== undefined) {
    return cached
  }
  const key = editorBufferIdentityOf(file, state)?.key ?? null
  cache.set(file, key)
  return key
}

/** Edit views use identity keys; nonedit views own records. Host mirrors share only with mirrors because host owns their buffer state. */
export function editorBufferIdForFile(file: OpenFile, state: EditorBufferRouteState): string {
  return bufferId(file, editorBufferIdentityKeyOf(file, state))
}

export function editorBufferIdResolver(state: EditorBufferRouteState): (file: OpenFile) => string {
  const cache = identityCacheFor(state)
  return (file) => bufferId(file, cachedIdentityKey(file, state, cache))
}

function bufferId(file: OpenFile, key: string | null): string {
  if (key === null) {
    return file.id
  }
  return file.mirroredFromRuntimeSession === true ? `mirrored:${key}` : key
}

/** Whether `write` replaces a route input of `state`. */
export function editorBufferRouteInputsChanged(
  state: EditorBufferRouteState,
  write: Partial<EditorBufferRouteState>
): boolean {
  for (let i = 0; i < EDITOR_BUFFER_ROUTE_INPUT_KEYS.length; i += 1) {
    const key = EDITOR_BUFFER_ROUTE_INPUT_KEYS[i]
    if (
      Object.hasOwn(write, key) &&
      write[key] !== state[key] &&
      workspaceOwnerInputToken(write, key) !== workspaceOwnerInputToken(state, key)
    ) {
      return true
    }
  }
  return false
}
