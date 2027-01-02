import { useCallback, useRef, useState, type SetStateAction } from 'react'
import { screenStateFields } from '../hooks/screen-state-fields'
import { useQueryClient } from '@tanstack/react-query'
import type { ExecutionHostId } from '../../../src/shared/execution-host/execution-host'
import type { ExecutionHostHealth } from '../../../src/shared/execution-host/execution-host-health'
import { storedHostDescriptor, type HostStoredDescriptor } from './identity/host-stored-identity'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import type { HostProfile } from '../host-catalog/host-profile'
import {
  INITIAL_MOBILE_VIEW,
  type MobileViewState
} from '../worktree/workspace-list/workspace-view-settings'

import type { ServedProjectSections } from '../../../src/shared/sidebar-list/catalog/project-section-catalog-schema'
import type { SectionRepo, Worktree } from '../worktree/workspace-list/workspace-list-types'
import {
  NO_SERVER_WORKSPACES,
  type ServerWorkspaces
} from '../worktree/execution-hosts/server-workspaces'
import type { ProjectGroup } from '../../../src/shared/project/groups/project-group-types'
import { cachedHostWorktrees } from './catalog/host-list-queries'
import { cachedHostView, useHostViewMemory } from './view-settings/host-view-memory'

export function useHostScreenState(
  hostId: string | undefined,
  storedHost: HostProfile | null = null
) {
  const queryClient = useQueryClient()
  // The rows this world last read for the host, so a reopened list paints them in its first frame.
  const [initialCache] = useState(() => cachedHostWorktrees(queryClient, hostId))
  const clientRef = useRef<RpcClient | null>(null)
  const catalog = screenStateFields({
    worktrees: useState<Worktree[]>(initialCache ?? []),
    worktreesLoaded: useState(initialCache != null),
    // Retain catalog failure codes so broken hosts do not render as empty; clear on success (STA-3123).
    catalogError: useState<string | null>(null),
    // Highlight local navigation immediately instead of waiting for the next poll.
    optimisticActiveWorktreeIdentity: useState<string | null>(null)
  })
  const [seedHost] = useState(storedHost)
  const identity = screenStateFields({
    hostName: useState(seedHost?.name ?? ''),
    // The stored name identity, loaded with the name so the header can label an offline host.
    hostStoredDescriptor: useState<HostStoredDescriptor | null>(
      seedHost ? storedHostDescriptor(seedHost) : null
    ),
    error: useState('')
  })
  // Keep action errors separate from identity errors so a failed action cannot replace the list and its recovery controls.
  const [actionError, setActionErrorState] = useState('')
  const [actionRetry, setActionRetry] = useState<(() => void) | null>(null)
  const setActionError = useCallback((value: SetStateAction<string>) => {
    setActionRetry(null)
    setActionErrorState(value)
  }, [])
  const setActionFailure = useCallback((message: string, retry?: () => void) => {
    setActionErrorState(message)
    setActionRetry(() => retry ?? null)
  }, [])
  const [lastKnownWorktrees, setLastKnownWorktrees] = useState<Worktree[]>(initialCache ?? [])
  const [search, setSearch] = useState('')
  const [view, setView] = useState<MobileViewState>(
    () => cachedHostView(queryClient, hostId) ?? INITIAL_MOBILE_VIEW
  )
  const viewRef = useRef(view)
  const rememberView = useHostViewMemory(hostId)
  const workspace = screenStateFields({
    servedProjectSections: useState<ServedProjectSections | null>(null),
    desktopRepos: useState<readonly SectionRepo[]>([]),
    repoHostIdByRepoId: useState<Map<string, ExecutionHostId>>(new Map()),
    hostLabelById: useState<Map<ExecutionHostId, string>>(new Map()),
    hostHealthById: useState<Map<ExecutionHostId, ExecutionHostHealth>>(new Map()),
    hostPlatform: useState<NodeJS.Platform | null>(null),
    serverWorkspaces: useState<ServerWorkspaces>(NO_SERVER_WORKSPACES),
    serverNotice: useState<string | null>(null),
    showWorkspaceOptions: useState(false),
    actionTarget: useState<Worktree | null>(null),
    confirmDelete: useState<Worktree | null>(null),
    confirmRemoveHost: useState(false)
  })
  const [showNewWorktree, setShowNewWorktree] = useState(false)
  const setNewWorktreeVisible = useCallback((visible: boolean) => setShowNewWorktree(visible), [])
  const groups = screenStateFields({
    sleptIds: useState<Set<string>>(new Set()),
    pinnedIds: useState<Set<string>>(new Set()),
    showPinnedInGroups: useState(false),
    hostProjectGroups: useState<readonly ProjectGroup[]>([])
  })

  return {
    clientRef,
    ...catalog,
    ...identity,
    actionError,
    actionRetry,
    setActionError,
    setActionFailure,
    setActionRetry,
    lastKnownWorktrees,
    setLastKnownWorktrees,
    search,
    setSearch,
    view,
    setView,
    viewRef,
    rememberView,
    ...workspace,
    showNewWorktree,
    setNewWorktreeVisible,
    ...groups
  }
}

export type HostScreenState = ReturnType<typeof useHostScreenState>
