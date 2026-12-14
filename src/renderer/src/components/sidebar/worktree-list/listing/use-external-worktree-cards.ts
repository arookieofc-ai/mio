import { useCallback, useMemo, useState } from 'react'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  getImportedWorktreesKeepHiddenError,
  keepImportedWorktreesHiddenCard,
  showImportedWorktreesCard,
  type ImportedWorktreeCardActionState
} from './imported-worktrees-card-actions'
import { buildImportedWorktreesCardCandidates } from './imported-worktrees-card-candidates'
import { getHiddenExternalWorktrees as getHiddenImportedWorktrees } from '../../../../../../shared/worktree/visibility/external-worktree-inbox'
import {
  suppressNewExternalWorktreeInbox,
  type NewExternalWorktreesInboxActionState
} from './new-external-worktrees-inbox-actions'
import { buildNewExternalWorktreesInboxCandidates } from './new-external-worktrees-inbox-candidates'
import { selectDetectedWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { getHiddenDetectedRowRevision } from '@/store/slices/worktrees/listing/detected-worktree-meta'
import {
  indexHiddenProjects,
  withoutHiddenFilterRepoIds
} from '../../../../../../shared/project/catalog/hidden-projects'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import type {
  ImportedWorktreesCardCandidate,
  NewExternalWorktreesInboxCandidate
} from '../../../../../../shared/sidebar-list/row-types'
import { reuseArrayIfEqual } from '../../workspace-card/activity/worktree-agent-row-selectors'

const getAppStoreState = (): ReturnType<typeof useAppStore.getState> => useAppStore.getState()
const EMPTY_IMPORTED_ACTION_STATE = new Map<string, ImportedWorktreeCardActionState>()
const EMPTY_INBOX_ACTION_STATE = new Map<string, NewExternalWorktreesInboxActionState>()
const EMPTY_FORCE_VISIBLE_REPO_IDS = new Set<string>()

type Notice = ImportedWorktreesCardCandidate | NewExternalWorktreesInboxCandidate
type DetectedCatalog = AppState['detectedWorktreesByRepo']

function noticeRows(notice: Notice) {
  return 'hiddenWorktrees' in notice ? notice.hiddenWorktrees : notice.inboxWorktrees
}

function sameNotices(previous: ReadonlyMap<string, Notice>, next: ReadonlyMap<string, Notice>) {
  if (previous === next || (!previous.size && !next.size)) {
    return true
  }
  if (previous.size !== next.size) {
    return false
  }
  const entries = previous.entries()
  for (const [id, notice] of next) {
    const [priorId, prior] = entries.next().value!
    const rows = noticeRows(prior)
    if (
      priorId !== id ||
      prior.repo !== notice.repo ||
      reuseArrayIfEqual(rows, noticeRows(notice)) !== rows
    ) {
      return false
    }
  }
  return true
}

function createNoticeSelector<Candidate extends Notice>() {
  type Build = (catalog: DetectedCatalog) => Map<string, Candidate>
  let previousBuild: Build | undefined
  let previousRevision: symbol | undefined
  let previous = new Map<string, Candidate>()
  return (catalog: DetectedCatalog, build: Build) => {
    const revision = getHiddenDetectedRowRevision(catalog)
    if (revision === previousRevision && build === previousBuild) {
      return previous
    }
    const next = build(catalog)
    if (!sameNotices(previous, next)) {
      previous = next
    }
    previousRevision = revision
    previousBuild = build
    return previous
  }
}

export function useSidebarExternalWorktreeCards(args: {
  repos: readonly Repo[]
  visibleReposForRows: readonly Repo[]
  detectedWorktreesByRepo: AppState['detectedWorktreesByRepo']
  filterRepoIds: readonly string[]
}) {
  const { repos, visibleReposForRows, detectedWorktreesByRepo } = args
  // A filter naming only hidden projects selects nothing listed, so notices ignore it as rows do.
  const filterRepoIds = useMemo(
    () =>
      args.filterRepoIds.length === 0
        ? args.filterRepoIds
        : withoutHiddenFilterRepoIds(
            args.filterRepoIds,
            indexHiddenProjects(repos, LOCAL_EXECUTION_HOST_ID)
          ),
    [args.filterRepoIds, repos]
  )
  const { updateRepo, fetchWorktrees } = getAppStoreState()
  const settings = useAppStore((s) => s.settings)
  const visibilityDefaultsByHost = useAppStore((s) => s.worktreeVisibilityDefaultsByHost)
  const [importedWorktreeCardActionState, setImportedWorktreeCardActionState] = useState<
    Map<string, ImportedWorktreeCardActionState>
  >(EMPTY_IMPORTED_ACTION_STATE)
  const [newExternalWorktreeInboxActionState, setNewExternalWorktreeInboxActionState] =
    useState<Map<string, NewExternalWorktreesInboxActionState>>(EMPTY_INBOX_ACTION_STATE)
  const [suppressExternalWorktreeInboxRepoId, setSuppressExternalWorktreeInboxRepoId] = useState<
    string | null
  >(null)

  const importedCandidates = useCallback(
    (catalog: DetectedCatalog) => {
      let forceVisibleRepoIds = EMPTY_FORCE_VISIBLE_REPO_IDS
      if (importedWorktreeCardActionState.size > 0) {
        let nextSet: Set<string> | undefined
        for (const [repoId, state] of importedWorktreeCardActionState) {
          if (state.forceVisible) {
            if (!nextSet) {
              nextSet = new Set()
            }
            nextSet.add(repoId)
          }
        }
        if (nextSet) {
          forceVisibleRepoIds = nextSet
        }
      }
      return buildImportedWorktreesCardCandidates({
        repos: visibleReposForRows,
        detectedWorktreesByRepo: catalog,
        filterRepoIds,
        forceVisibleRepoIds,
        settings,
        visibilityDefaultsByHost
      })
    },
    [
      filterRepoIds,
      importedWorktreeCardActionState,
      settings,
      visibilityDefaultsByHost,
      visibleReposForRows
    ]
  )
  const inboxCandidates = useCallback(
    (catalog: DetectedCatalog) =>
      buildNewExternalWorktreesInboxCandidates({
        repos: visibleReposForRows,
        detectedWorktreesByRepo: catalog,
        filterRepoIds,
        settings,
        visibilityDefaultsByHost
      }),
    [filterRepoIds, settings, visibilityDefaultsByHost, visibleReposForRows]
  )
  const [selectImported] = useState(createNoticeSelector<ImportedWorktreesCardCandidate>)
  const [selectInbox] = useState(createNoticeSelector<NewExternalWorktreesInboxCandidate>)
  const importedWorktreesByRepo = selectImported(detectedWorktreesByRepo, importedCandidates)
  const newExternalWorktreesInboxByRepo = selectInbox(detectedWorktreesByRepo, inboxCandidates)

  const setImportedWorktreeCardState = useCallback(
    (projectId: string, state: ImportedWorktreeCardActionState | null) => {
      setImportedWorktreeCardActionState((previous) => {
        const next = new Map(previous)
        if (state) {
          next.set(projectId, state)
        } else {
          next.delete(projectId)
        }
        return next
      })
    },
    []
  )

  const handleShowImportedWorktrees = useCallback(
    async (projectId: string) => {
      await showImportedWorktreesCard({
        projectId,
        forceVisible: importedWorktreeCardActionState.get(projectId)?.forceVisible === true,
        updateRepo,
        fetchWorktrees,
        setCardState: setImportedWorktreeCardState
      })
    },
    [fetchWorktrees, importedWorktreeCardActionState, setImportedWorktreeCardState, updateRepo]
  )

  const handleKeepImportedWorktreesHidden = useCallback(
    async (projectId: string) => {
      const repo = repos.find((candidate) => candidate.id === projectId)
      let detected = detectedWorktreesByRepo[projectId]
      // Why: baseline seeding needs authoritative hidden paths, so don't dismiss on a stale snapshot.
      if (detected?.authoritative !== true) {
        const refreshed = await fetchWorktrees(projectId, { requireAuthoritative: true })
        if (!refreshed) {
          setImportedWorktreeCardState(projectId, {
            pending: false,
            error: getImportedWorktreesKeepHiddenError()
          })
          return
        }
        detected = selectDetectedWorktreesByRepo(useAppStore.getState())[projectId]
      }
      if (detected?.authoritative !== true) {
        setImportedWorktreeCardState(projectId, {
          pending: false,
          error: getImportedWorktreesKeepHiddenError()
        })
        return
      }
      await keepImportedWorktreesHiddenCard({
        projectId,
        updateRepo,
        setCardState: setImportedWorktreeCardState,
        hiddenWorktreePaths: getHiddenImportedWorktrees(detected).map((worktree) => worktree.path),
        existingBaselinePaths: repo?.externalWorktreeInboxBaselinePaths
      })
    },
    [detectedWorktreesByRepo, fetchWorktrees, repos, setImportedWorktreeCardState, updateRepo]
  )

  const setNewExternalWorktreeInboxState = useCallback(
    (projectId: string, state: NewExternalWorktreesInboxActionState | null) => {
      setNewExternalWorktreeInboxActionState((previous) => {
        const next = new Map(previous)
        if (state) {
          next.set(projectId, state)
        } else {
          next.delete(projectId)
        }
        return next
      })
    },
    []
  )

  const handleOpenSuppressExternalWorktreeInbox = useCallback((projectId: string) => {
    setSuppressExternalWorktreeInboxRepoId(projectId)
  }, [])

  const handleConfirmSuppressExternalWorktreeInbox = useCallback(async () => {
    if (!suppressExternalWorktreeInboxRepoId) {
      return
    }
    const projectId = suppressExternalWorktreeInboxRepoId
    const repo = repos.find((candidate) => candidate.id === projectId)
    if (!repo) {
      setSuppressExternalWorktreeInboxRepoId(null)
      return
    }
    const inboxWorktrees = newExternalWorktreesInboxByRepo.get(projectId)?.inboxWorktrees ?? []
    const suppressed = await suppressNewExternalWorktreeInbox({
      projectId,
      repo,
      worktreePaths: inboxWorktrees.map((worktree) => worktree.path),
      updateRepo,
      setInboxState: setNewExternalWorktreeInboxState
    })
    if (suppressed) {
      setSuppressExternalWorktreeInboxRepoId(null)
    }
  }, [
    newExternalWorktreesInboxByRepo,
    repos,
    setNewExternalWorktreeInboxState,
    suppressExternalWorktreeInboxRepoId,
    updateRepo
  ])

  return {
    importedWorktreeCardActionState,
    newExternalWorktreeInboxActionState,
    importedWorktreesByRepo,
    newExternalWorktreesInboxByRepo,
    suppressExternalWorktreeInboxRepoId,
    setSuppressExternalWorktreeInboxRepoId,
    handleShowImportedWorktrees,
    handleKeepImportedWorktreesHidden,
    handleOpenSuppressExternalWorktreeInbox,
    handleConfirmSuppressExternalWorktreeInbox
  }
}
