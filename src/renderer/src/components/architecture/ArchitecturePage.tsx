import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Network } from 'lucide-react'
import { toast } from 'sonner'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
import { getFolderWorkspaceWorktree } from '../../../../shared/folder-workspaces/folder-workspace-worktree'
import {
  getRuntimePathBasename,
  relativePathInsideRoot,
  resolveRuntimePath
} from '../../../../shared/file-access/cross-platform-path'
import type { ArchitectureSource } from '../../../../shared/architecture/project-graph'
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
import { useWorktreeRuntimeTargetStatus } from '@/runtime/rpc/targets/use-worktree-runtime-target'
import {
  getRuntimeEnvironmentRevision,
  onRuntimeEnvironmentRevisionsPublished
} from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import {
  isCurrentEditorSourceWorkspace,
  openEditorSource
} from '@/lib/editor/file-operations/editor-source-location'
import { Button } from '@/components/ui/button'
import { ArchitectureToolbar } from './ArchitectureToolbar'
import { ArchitectureView } from './ArchitectureView'
import { SnapshotComparison } from './SnapshotComparison'
import { ImpactReportView } from './ImpactReportView'
import { KnowledgeGraphSearchView } from './KnowledgeGraphSearchView'
import type { ArchitectureSection } from './ArchitectureSections'
import {
  architectureScanRoot,
  buildArchitectureWorkspaceKey,
  type ArchitectureWorkspace
} from './architecture-snapshot'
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
  const { target, unavailableReason } = useWorktreeRuntimeTargetStatus(worktree?.id)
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
        <h1 id="architecture-page-title" className="font-semibold">
          {t('architecture.title', 'Project architecture')}
        </h1>
        <p className="px-4 text-center text-muted-foreground">
          {unavailableReason === 'direct-ssh' || unavailableReason === 'nested-ssh'
            ? t(
                'architecture.sshUnavailable',
                'Project architecture is unavailable for SSH workspaces because the current runtime transport cannot run architecture analysis there.'
              )
            : unavailableReason === 'unresolved-owner'
              ? t(
                  'architecture.ownerUnavailable',
                  'Project architecture is waiting for a verified workspace host. Refresh the workspace and try again.'
                )
              : !worktree || isFloatingWorkspaceId(worktree.id)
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
      onClose={close}
    />
  )
}

function WorkspaceArchitecture({
  workspace,
  sessionContext,
  onClose
}: {
  workspace: ArchitectureWorkspace
  sessionContext: ArchitectureSessionContext
  onClose: () => void
}) {
  const [section, setSection] = useState<ArchitectureSection>(() =>
    useAppStore.getState().architectureFocus?.worktreeId === workspace.worktreeId ? 'report' : 'map'
  )
  const [moduleId, selectModule] = useState<string>()
  const changes = useArchitectureChanges(workspace, section === 'report', sessionContext)
  return (
    <ArchitectureWorkspacePanel
      key={changes.workspace.key}
      workspace={changes.workspace}
      changes={changes}
      section={section}
      moduleId={moduleId}
      onSelectModule={selectModule}
      onSelectSection={(next) => {
        selectModule(undefined)
        setSection(next)
      }}
      onClose={onClose}
    />
  )
}

function ArchitectureWorkspacePanel({
  workspace,
  changes,
  section,
  moduleId,
  onSelectModule,
  onSelectSection,
  onClose
}: {
  workspace: ArchitectureWorkspace
  changes: ArchitectureChanges
  section: ArchitectureSection
  moduleId: string | undefined
  onSelectModule: (id: string | undefined) => void
  onSelectSection: (section: ArchitectureSection) => void
  onClose: () => void
}) {
  const t = useTranslate()
  const { worktreeId, worktreePath, target, pairingRevision } = workspace
  const scanRoot = architectureScanRoot(workspace)
  const generation = useArchitectureSnapshot(workspace, changes)
  const { snapshot, history, error } = generation
  const viewKey = `${snapshot?.created}-${changes.selection.key}-${changes.selection.turn}`
  const mainRef = useRef<HTMLElement>(null)
  const previousSection = useRef(section)
  useEffect(() => {
    if (previousSection.current !== section) {
      previousSection.current = section
      mainRef.current?.focus({ preventScroll: true })
    }
  }, [section])
  function open(source: ArchitectureSource) {
    const file = resolveRuntimePath(scanRoot, source.path)
    const context = { worktreeId, root: worktreePath, target }
    const authorized = isFloatingWorkspaceId(worktreeId)
      ? target.kind === 'local'
      : isCurrentEditorSourceWorkspace(context, pairingRevision)
    if (!relativePathInsideRoot(scanRoot, file) || !authorized) {
      toast.error(
        t('architecture.outside', 'The file is outside this workspace or the host has changed.')
      )
      return
    }
    toast.info(
      t('architecture.openingSource', 'Opening {{path}} in the workbench.', {
        path: source.path
      })
    )
    useAppStore.getState().setActiveView('terminal')
    void openEditorSource(file, source.line, 1, context)
  }
  return (
    <main
      ref={mainRef}
      tabIndex={-1}
      aria-labelledby="architecture-page-title"
      className="scrollbar-sleek @container/arch flex size-full min-h-0 min-w-0 flex-col overflow-auto bg-background text-foreground outline-none"
    >
      <ArchitectureToolbar
        name={workspace.name}
        onClose={onClose}
        changes={changes}
        generation={generation}
        section={section}
        onSelect={onSelectSection}
      />
      {section === 'knowledge' ? (
        <KnowledgeGraphSearchView workspace={workspace} changes={changes} onOpen={open} />
      ) : snapshot && section === 'compare' ? (
        <SnapshotComparison
          key={snapshot.created}
          root={scanRoot}
          history={history}
          onOpen={open}
          pin={generation.pin}
          busy={Boolean(generation.busy)}
        />
      ) : snapshot && section === 'report' ? (
        <ImpactReportView
          key={viewKey}
          root={scanRoot}
          history={history}
          changes={changes}
          onOpen={open}
          onCompare={() => onSelectSection('compare')}
          onModule={(id) => {
            onSelectModule(id)
            onSelectSection('map')
          }}
          copyText={(text) => window.api.ui.writeClipboardText(text)}
        />
      ) : snapshot ? (
        <ArchitectureView
          key={viewKey}
          initialModule={moduleId}
          snapshot={snapshot}
          root={scanRoot}
          data={changes.data}
          head={changes.head}
          overview={changes.selection.key === 'overview'}
          onOpen={open}
        />
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 text-sm text-muted-foreground">
          <Network className="size-8" />
          {error
            ? t('architecture.retry', 'Retry the scan or choose an agent above.')
            : t('architecture.preparing', 'Preparing the project map…')}
        </div>
      )}
    </main>
  )
}
