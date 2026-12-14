import { useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import type { GitStatusResult } from '../../../../../../shared/git/status/git-status-types'
import type { BrowserWorkspace } from '../../../../../../shared/browser/workspaces/browser-workspace-types'
import type { TerminalTab } from '../../../../../../shared/workspace-layout/terminal-tab-types'
import type { AgentStatusEntry } from '../../../../../../shared/agent-status/contracts/agent-status-types'
import { acceptedAgentStatuses } from '@/store/slices/agent-status/status-ownership/accepted-agent-statuses'
import { useAppStore } from '../../../../store/index'
import { getIndexedRepoMap } from '../../../../store/repos/repository-catalog-index'
import { getIndexedWorktreeMap } from '../../../../store/slices/worktrees/listing/worktree-catalog-index'
import {
  getPaneKeyTabId,
  type WorkspaceSpaceSortDirection,
  type WorkspaceSpaceSortKey
} from './workspace-space-presentation'
import type { WorkspaceGitRefreshState } from './workspace-space-manager-state-types'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

const EMPTY_TABS_BY_WORKTREE: Record<string, TerminalTab[]> = {}
const EMPTY_BROWSER_TABS_BY_WORKTREE: Record<string, BrowserWorkspace[]> = {}
const EMPTY_GIT_STATUS_BY_WORKTREE: Record<string, GitStatusResult['entries']> = {}
const EMPTY_PTY_IDS_BY_TAB_ID: Record<string, string[]> = {}
const EMPTY_RUNTIME_PANE_TITLES_BY_TAB_ID: Record<string, Record<string, string>> = {}
const EMPTY_AGENT_STATUS_RECORD: Record<string, AgentStatusEntry> = {}
const EMPTY_ACCEPTED_AGENT_STATUSES = acceptedAgentStatuses()

export function useWorkspaceSpaceManagerBindings() {
  const analysis = useAppStore((state) => state.workspaceSpaceAnalysis)
  const progress = useAppStore((state) => state.workspaceSpaceScanProgress)
  const scanError = useAppStore((state) => state.workspaceSpaceScanError)
  const isScanning = useAppStore((state) => state.workspaceSpaceScanning)
  const refreshWorkspaceSpace = useAppStore((state) => state.refreshWorkspaceSpace)
  const cancelWorkspaceSpaceScan = useAppStore((state) => state.cancelWorkspaceSpaceScan)
  const removeWorkspaceSpaceWorktrees = useAppStore((state) => state.removeWorkspaceSpaceWorktrees)
  const removeWorktree = useAppStore((state) => state.removeWorktree)
  const deleteStateByWorktreeId = useAppStore((state) => state.deleteStateByWorktreeId)
  const repos = useAppStore((state) => state.repos)
  const worktreesByRepo = useAppStore((state) => selectWorktreesByRepo(state))
  const repoMap = getIndexedRepoMap(repos)
  const worktreeMap = getIndexedWorktreeMap(worktreesByRepo)
  const sourceWorktreeIds = useMemo(
    () => new Set((analysis?.worktrees ?? []).map((row) => row.worktreeId)),
    [analysis?.worktrees]
  )
  const tabsByWorktree = useAppStore(
    useShallow((state) => {
      if (sourceWorktreeIds.size === 0) {
        return EMPTY_TABS_BY_WORKTREE
      }
      const picked: Record<string, TerminalTab[]> = {}
      for (const worktreeId of sourceWorktreeIds) {
        const tabs = state.tabsByWorktree[worktreeId]
        if (tabs !== undefined) {
          picked[worktreeId] = tabs
        }
      }
      return picked
    })
  )
  const sourceTabIds = useMemo(() => {
    const ids = new Set<string>()
    for (const tabs of Object.values(tabsByWorktree)) {
      for (const tab of tabs) {
        ids.add(tab.id)
      }
    }
    return ids
  }, [tabsByWorktree])
  const ptyIdsByTabId = useAppStore(
    useShallow((state) => {
      if (sourceTabIds.size === 0) {
        return EMPTY_PTY_IDS_BY_TAB_ID
      }
      const picked: Record<string, string[]> = {}
      for (const tabId of sourceTabIds) {
        const ptyIds = state.ptyIdsByTabId[tabId]
        if (ptyIds !== undefined) {
          picked[tabId] = ptyIds
        }
      }
      return picked
    })
  )
  const agentStatusRecord = useAppStore(
    useShallow((state) => {
      if (sourceTabIds.size === 0) {
        return EMPTY_AGENT_STATUS_RECORD
      }
      const picked: Record<string, AgentStatusEntry> = {}
      for (const [key, entry] of state.agentStatusByPaneKey.entries()) {
        const tabId = getPaneKeyTabId(entry.paneKey || key)
        if (tabId && sourceTabIds.has(tabId)) {
          picked[key] = entry
        }
      }
      return picked
    })
  )
  const agentStatusByPaneKey = useMemo(
    () =>
      agentStatusRecord === EMPTY_AGENT_STATUS_RECORD
        ? EMPTY_ACCEPTED_AGENT_STATUSES
        : acceptedAgentStatuses(Object.entries(agentStatusRecord)),
    [agentStatusRecord]
  )
  const migrationUnsupportedByPtyId = useAppStore((state) => state.migrationUnsupportedByPtyId)
  const runtimePaneTitlesByTabId = useAppStore(
    useShallow((state) => {
      if (sourceTabIds.size === 0) {
        return EMPTY_RUNTIME_PANE_TITLES_BY_TAB_ID
      }
      const picked: Record<string, Record<string, string>> = {}
      for (const tabId of sourceTabIds) {
        const titles = state.runtimePaneTitlesByTabId[tabId]
        if (titles !== undefined) {
          picked[tabId] = titles
        }
      }
      return picked
    })
  )
  const agentStatusEpoch = useAppStore((state) => state.agentStatusEpoch)
  const openFiles = useAppStore((state) => state.openFiles)
  const editorDrafts = useAppStore((state) => state.editorDrafts)
  const browserTabsByWorktree = useAppStore(
    useShallow((state) => {
      if (sourceWorktreeIds.size === 0) {
        return EMPTY_BROWSER_TABS_BY_WORKTREE
      }
      const picked: Record<string, BrowserWorkspace[]> = {}
      for (const worktreeId of sourceWorktreeIds) {
        const tabs = state.browserTabsByWorktree[worktreeId]
        if (tabs !== undefined) {
          picked[worktreeId] = tabs
        }
      }
      return picked
    })
  )
  const gitStatusByWorktree = useAppStore(
    useShallow((state) => {
      if (sourceWorktreeIds.size === 0) {
        return EMPTY_GIT_STATUS_BY_WORKTREE
      }
      const picked: Record<string, GitStatusResult['entries']> = {}
      for (const worktreeId of sourceWorktreeIds) {
        const entries = state.gitStatusByWorktree[worktreeId]
        if (entries !== undefined) {
          picked[worktreeId] = entries
        }
      }
      return picked
    })
  )
  const remoteStatusesByWorktree = useAppStore((state) => state.remoteStatusesByWorktree)
  const hostedReviewCache = useAppStore((state) => state.hostedReviewCache)
  const issueCache = useAppStore((state) => state.issueCache)
  const linearIssueCache = useAppStore((state) => state.linearIssueCache)
  const settings = useAppStore((state) => state.settings)
  const activeWorktreeId = useAppStore((state) => state.activeWorktreeId)
  const activeWorkspaceExecutionHostId = useAppStore(
    (state) => state.activeWorkspaceExecutionHostId
  )
  const setGitStatus = useAppStore((state) => state.setGitStatus)
  const updateWorktreeGitIdentity = useAppStore((state) => state.updateWorktreeGitIdentity)
  const setUpstreamStatus = useAppStore((state) => state.setUpstreamStatus)
  const fetchUpstreamStatus = useAppStore((state) => state.fetchUpstreamStatus)
  const [query, setQuery] = useState('')
  const [onlyDeletable, setOnlyDeletable] = useState(false)
  const [sortKey, setSortKey] = useState<WorkspaceSpaceSortKey>('size')
  const [sortDirection, setSortDirection] = useState<WorkspaceSpaceSortDirection>('desc')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [inspectedWorktreeId, setInspectedWorktreeId] = useState<string | null>(null)
  const [treemapZoomWorktreeId, setTreemapZoomWorktreeId] = useState<string | null>(null)
  const [gitRefreshStateByWorktreeId, setGitRefreshStateByWorktreeId] = useState<
    Record<string, WorkspaceGitRefreshState>
  >({})
  const [gitStatusByWorktreeIdentity, setGitStatusByWorktreeIdentity] = useState<
    Map<string, GitStatusResult['entries']>
  >(() => new Map())
  const gitStatusScanGenerationRef = useRef<number | null>(analysis?.scannedAt ?? null)
  const gitStatusByWorktreeIdentityRef = useRef(gitStatusByWorktreeIdentity)
  const inFlightGitStatusRefreshes = useRef<Set<string>>(new Set())

  return {
    analysis,
    progress,
    scanError,
    isScanning,
    refreshWorkspaceSpace,
    cancelWorkspaceSpaceScan,
    removeWorkspaceSpaceWorktrees,
    removeWorktree,
    deleteStateByWorktreeId,
    repoMap,
    repos,
    worktreeMap,
    worktreesByRepo,
    tabsByWorktree,
    ptyIdsByTabId,
    agentStatusByPaneKey,
    migrationUnsupportedByPtyId,
    runtimePaneTitlesByTabId,
    agentStatusEpoch,
    openFiles,
    editorDrafts,
    browserTabsByWorktree,
    gitStatusByWorktree,
    remoteStatusesByWorktree,
    hostedReviewCache,
    issueCache,
    linearIssueCache,
    settings,
    activeWorktreeId,
    activeWorkspaceExecutionHostId,
    setGitStatus,
    updateWorktreeGitIdentity,
    setUpstreamStatus,
    fetchUpstreamStatus,
    query,
    setQuery,
    onlyDeletable,
    setOnlyDeletable,
    sortKey,
    setSortKey,
    sortDirection,
    setSortDirection,
    selectedIds,
    setSelectedIds,
    inspectedWorktreeId,
    setInspectedWorktreeId,
    treemapZoomWorktreeId,
    setTreemapZoomWorktreeId,
    gitRefreshStateByWorktreeId,
    setGitRefreshStateByWorktreeId,
    gitStatusByWorktreeIdentity,
    setGitStatusByWorktreeIdentity,
    gitStatusScanGenerationRef,
    gitStatusByWorktreeIdentityRef,
    inFlightGitStatusRefreshes
  }
}
