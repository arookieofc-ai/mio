import { useMemo, useSyncExternalStore } from 'react'
import { ArrowLeft, Network } from 'lucide-react'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { getFolderWorkspaceWorktree } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import { getRuntimePathBasename } from '../../../../shared/file-access/cross-platform-path'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useActiveRepo } from '@/store/repos/use-repository-catalog'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import {
  selectDetectedWorktreesByRepo,
  selectFolderWorkspaces
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useAllWorktrees } from '@/store/slices/worktrees/listing/use-worktree-catalog'
import { useFocusedChatTurnDiffs } from '@/store/native-chat/chat-turn-diffs-focus'
import { useWorktreeRuntimeTarget } from '@/runtime/rpc/targets/use-worktree-runtime-target'
import {
  getRuntimeEnvironmentRevision,
  onRuntimeEnvironmentRevisionsPublished
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { Button } from '@/components/ui/button'
import { ArchitectureView } from './ArchitectureView'
import { buildArchitectureWorkspaceKey, type ArchitectureWorkspace } from './architecture-snapshot'
import {
  nestedExcludePathsForScan,
  type ArchitectureCandidateWorktree,
  type ArchitectureSessionContext
} from './architecture-session-target'
import { useArchitectureChanges, type ArchitectureChanges } from './use-architecture-changes'
import { useArchitectureSnapshot } from './use-architecture-snapshot'

export default function ArchitecturePage() {
  const t = useTranslate()
  const close = useAppStore((state) => state.closeArchitecturePage)
  const worktree = useActiveWorktree()
  const repo = useActiveRepo()
  const target = useWorktreeRuntimeTarget(worktree?.id)
  const allWorktrees = useAllWorktrees()
  const detectedWorktreesByRepo = useAppStore(selectDetectedWorktreesByRepo)
  const folderWorkspaces = useAppStore(selectFolderWorkspaces)
  const repos = useAppStore((state) => state.repos)
  const launchDirectories = useAppStore((state) => state.structuredSessionLaunchDirectoryByTabId)
  const focus = useAppStore((state) => state.architectureFocus)
  const activeWorktreeId = worktree?.id ?? null
  const tabs = useAppStore((state) =>
    activeWorktreeId ? state.unifiedTabsByWorktree[activeWorktreeId] : undefined
  )
  const focusedChat = useFocusedChatTurnDiffs(activeWorktreeId, Boolean(activeWorktreeId))
  const pairingRevision = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    target?.kind === 'environment' ? getRuntimeEnvironmentRevision(target.environmentId) : undefined
  )
  const knownWorktrees = useMemo((): ArchitectureCandidateWorktree[] => {
    const folderRepoIds = new Set(repos.filter(isFolderRepo).map((item) => item.id))
    const seen = new Set<string>()
    const candidates: ArchitectureCandidateWorktree[] = []
    const add = (candidate: ArchitectureCandidateWorktree) => {
      if (!candidate.path) {
        return
      }
      const dedupeKey = `${candidate.hostId ?? 'local'}::${candidate.id}`
      if (seen.has(dedupeKey)) {
        return
      }
      seen.add(dedupeKey)
      candidates.push(candidate)
    }
    for (const item of allWorktrees) {
      add({
        id: item.id,
        path: item.path,
        hostId: item.hostId,
        instanceId: item.instanceId,
        displayName: item.displayName,
        isFolder: parseWorkspaceKey(item.id)?.type === 'folder' || folderRepoIds.has(item.repoId)
      })
    }
    for (const listing of Object.values(detectedWorktreesByRepo)) {
      for (const item of listing.worktrees) {
        add({
          id: item.id,
          path: item.path,
          hostId: item.hostId,
          instanceId: item.instanceId,
          displayName: item.displayName,
          isFolder: parseWorkspaceKey(item.id)?.type === 'folder' || folderRepoIds.has(item.repoId)
        })
      }
    }
    for (const folder of folderWorkspaces) {
      const folderWorktree = getFolderWorkspaceWorktree(folder)
      add({
        id: folderWorktree.id,
        path: folderWorktree.path,
        hostId: folderWorktree.hostId,
        instanceId: folderWorktree.instanceId,
        displayName: folderWorktree.displayName,
        isFolder: true
      })
    }
    return candidates
  }, [allWorktrees, detectedWorktreesByRepo, folderWorkspaces, repos])
  const isFolder =
    parseWorkspaceKey(worktree?.id ?? '')?.type === 'folder' ||
    Boolean(repo && repo.id === worktree?.repoId && isFolderRepo(repo))
  const { id, path, hostId, instanceId, displayName } = worktree ?? {}
  const floatingLaunchDir = useMemo(() => {
    if (!id || !isFloatingWorkspaceId(id) || target?.kind !== 'local') {
      return null
    }
    const tabId = focus?.worktreeId === id ? focus.tabId : focusedChat.tabId
    if (!tabId) {
      return null
    }
    const pinned = launchDirectories[tabId]
    if (!pinned?.launchDirectory) {
      return null
    }
    const tab = tabs?.find((item) => item.id === tabId)
    return !tab?.entityId || pinned.sessionId === tab.entityId ? pinned.launchDirectory : null
  }, [focus, focusedChat.tabId, id, launchDirectories, tabs, target?.kind])
  const workspace = useMemo((): ArchitectureWorkspace | null => {
    if (!id || !target || (target.kind === 'environment' && pairingRevision === undefined)) {
      return null
    }
    const isFloating = isFloatingWorkspaceId(id)
    const effectivePath = isFloating ? floatingLaunchDir : path
    if (!effectivePath) {
      return null
    }
    const key = buildArchitectureWorkspaceKey({
      hostId,
      target,
      worktreeId: id,
      instanceId,
      worktreePath: effectivePath,
      scanPath: effectivePath,
      pairingRevision
    })
    return {
      worktreeId: id,
      worktreePath: effectivePath,
      scanPath: effectivePath,
      excludePaths: nestedExcludePathsForScan(effectivePath, knownWorktrees, hostId),
      name: (isFloating ? null : displayName) || getRuntimePathBasename(effectivePath),
      target,
      isFolder: isFolder || isFloating,
      key,
      pairingRevision
    }
  }, [
    displayName,
    floatingLaunchDir,
    hostId,
    id,
    instanceId,
    isFolder,
    knownWorktrees,
    pairingRevision,
    path,
    target
  ])
  const sessionContext = useMemo(
    (): ArchitectureSessionContext => ({
      hostId,
      instanceId,
      knownWorktrees,
      focusedChatTabId: focusedChat.tabId
    }),
    [focusedChat.tabId, hostId, instanceId, knownWorktrees]
  )
  if (!workspace) {
    return (
      <div className="flex size-full flex-col items-center justify-center gap-3 text-sm">
        <Network className="size-6 text-muted-foreground" />
        <h1 className="font-semibold">{t('architecture.title', 'Project architecture')}</h1>
        <p className="px-4 text-center text-muted-foreground">
          {!worktree || isFloatingWorkspaceId(worktree.id)
            ? t('architecture.select', 'Select a project or folder workspace in the sidebar.')
            : t(
                'architecture.host',
                'Open a local project or connect a paired Mio host to analyze this workspace.'
              )}
        </p>
        <Button size="sm" variant="outline" onClick={close}>
          <ArrowLeft />
          {t('architecture.close', 'Back to workspace')}
        </Button>
      </div>
    )
  }
  return (
    <WorkspaceArchitecture
      key={workspace.key}
      workspace={workspace}
      sessionContext={sessionContext}
    />
  )
}

function WorkspaceArchitecture({
  workspace,
  sessionContext
}: {
  workspace: ArchitectureWorkspace
  sessionContext: ArchitectureSessionContext
}) {
  const changes = useArchitectureChanges(workspace, false, sessionContext)
  return (
    <ArchitectureWorkspacePanel
      key={changes.workspace.key}
      workspace={changes.workspace}
      changes={changes}
    />
  )
}

function ArchitectureWorkspacePanel({
  workspace,
  changes
}: {
  workspace: ArchitectureWorkspace
  changes: ArchitectureChanges
}) {
  const generation = useArchitectureSnapshot(workspace, changes)
  const { snapshot } = generation
  return (
    <main className="flex size-full min-h-0 min-w-0 overflow-hidden bg-background text-foreground">
      {snapshot && <ArchitectureView key={snapshot.created} snapshot={snapshot} />}
    </main>
  )
}
