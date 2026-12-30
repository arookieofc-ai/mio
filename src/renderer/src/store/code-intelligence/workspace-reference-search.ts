import { create } from 'zustand'
import { translate } from '@/i18n/i18n'
import {
  showWorkspacePanel,
  workspacePanelRegistration,
  type WorkspacePanelRequest
} from '@/components/editor/workspace-panel/workspace-panel-state'
import {
  relativePathInsideRoot,
  normalizeRuntimePathForComparison,
  splitPathSegments
} from '../../../../shared/file-access/cross-platform-path'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { dedupeCodeLocations, type CodeNavActionParams } from './code-intelligence-actions'
import type { CodeLocation, CodeNavigationResult, SourcePosition } from './code-intelligence-types'
import type { EditorSourceWorkspace } from '@/lib/editor/file-operations/editor-source-location'

type Owner = Pick<
  WorkspacePanelRequest,
  'worktreeId' | 'hostId' | 'pairingRevision' | 'pairingRegistration'
>

type SearchResult =
  | { state: 'searching' }
  | {
      state: 'complete'
      items: CodeLocation[]
      incomplete: boolean
      source: CodeNavigationResult['source']
    }
  | { state: 'unavailable'; message?: string }
  | { state: 'failed'; message: string }

export type WorkspaceReferenceSearch = {
  id: number
  owner: Owner
  workspace: EditorSourceWorkspace
  origin: SourcePosition & { column: number }
  word: string
  result: SearchResult
}

export type WorkspaceReferenceSearchHandle = {
  complete: (result: CodeNavigationResult | null) => void
  fail: (message: string) => void
}

export const useWorkspaceReferenceSearches = create<{ searches: WorkspaceReferenceSearch[] }>(
  () => ({ searches: [] })
)
let nextSearch = 0

export function workspaceReferenceRelativePath(root: string, filePath: string): string | null {
  const path = relativePathInsideRoot(root, filePath)
  if (
    !path ||
    splitPathSegments(path, root).some((segment) => segment === '.' || segment === '..')
  ) {
    return null
  }
  return path
}

export function matchesReferenceOwner(left: Owner, right: Owner): boolean {
  return (
    left.worktreeId === right.worktreeId &&
    left.hostId === right.hostId &&
    left.pairingRegistration === right.pairingRegistration
  )
}

function sameWorkspace(left: EditorSourceWorkspace, right: EditorSourceWorkspace): boolean {
  return (
    left.worktreeId === right.worktreeId &&
    normalizeRuntimePathForComparison(left.root) ===
      normalizeRuntimePathForComparison(right.root) &&
    (left.target.kind === 'local'
      ? right.target.kind === 'local'
      : right.target.kind === 'environment' &&
        left.target.environmentId === right.target.environmentId)
  )
}

function setResult(search: WorkspaceReferenceSearch, result: SearchResult) {
  if (workspacePanelRegistration(search.owner.hostId) !== search.owner.pairingRegistration) {
    return
  }
  useWorkspaceReferenceSearches.setState(({ searches }) => ({
    searches: searches.map((item) => (item.id === search.id ? { ...item, result } : item))
  }))
}

export function activateWorkspaceReferenceSearch(id: number) {
  useWorkspaceReferenceSearches.setState(({ searches }) => {
    const search = searches.find((item) => item.id === id)
    return search ? { searches: [search, ...searches.filter((item) => item.id !== id)] } : {}
  })
}

export function closeWorkspaceReferenceSearch(id: number) {
  useWorkspaceReferenceSearches.setState(({ searches }) => ({
    searches: searches.filter((item) => item.id !== id)
  }))
}

export function beginWorkspaceReferenceSearch(
  params: CodeNavActionParams
): WorkspaceReferenceSearchHandle | null {
  const workspace = params.navigation?.workspace
  if (!workspace) {
    return null
  }
  const hostId =
    workspace.target.kind === 'local'
      ? 'local'
      : toRuntimeExecutionHostId(workspace.target.environmentId)
  const pairingRegistration = workspacePanelRegistration(hostId)
  if (workspace.target.kind === 'environment' && !pairingRegistration) {
    return null
  }
  const owner = {
    worktreeId: workspace.worktreeId,
    hostId,
    pairingRevision: pairingRegistration?.revision,
    pairingRegistration
  } as const
  if (!showWorkspacePanel('references', owner.worktreeId, owner.hostId)) {
    return null
  }
  const search: WorkspaceReferenceSearch = {
    id: ++nextSearch,
    owner,
    workspace,
    origin: { workspace, filePath: params.filePath, line: params.line, column: params.column },
    word: params.word,
    result: { state: 'searching' }
  }
  useWorkspaceReferenceSearches.setState(({ searches }) => {
    let sameOwner = 0
    const recent = searches.filter((item) => {
      if (item.owner.worktreeId !== owner.worktreeId || item.owner.hostId !== owner.hostId) {
        return true
      }
      return item.owner.pairingRegistration === owner.pairingRegistration && ++sameOwner < 6
    })
    return { searches: [search, ...recent].slice(0, 24) }
  })
  return {
    complete(result) {
      if (!result) {
        setResult(search, {
          state: 'unavailable',
          message: translate(
            'ideReferences.noLanguageServer',
            'Find References needs a language server for this workspace. Install or configure one, then retry.'
          )
        })
        return
      }
      const scoped = result.locations.filter(
        (location) =>
          workspaceReferenceRelativePath(workspace.root, location.filePath) &&
          (!location.workspace || sameWorkspace(location.workspace, workspace))
      )
      setResult(search, {
        state: 'complete',
        source: result.source,
        incomplete: Boolean(result.incomplete) || scoped.length !== result.locations.length,
        items: dedupeCodeLocations(scoped).map((location) => ({ ...location, workspace }))
      })
    },
    fail(message) {
      setResult(search, { state: 'failed', message })
    }
  }
}
