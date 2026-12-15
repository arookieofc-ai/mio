import { useMemo, useState, useSyncExternalStore } from 'react'
import { ArrowLeft, Network } from 'lucide-react'
import { toast } from 'sonner'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { isFloatingWorkspaceId } from '../../../../shared/workspace/identity/floating-workspace-worktree'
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
import { useWorktreeRuntimeTarget } from '@/runtime/rpc/targets/use-worktree-runtime-target'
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
import type { ArchitectureSection } from './ArchitectureSections'
import type { ArchitectureWorkspace } from './architecture-snapshot'
import { useArchitectureChanges } from './use-architecture-changes'
import { useArchitectureSnapshot } from './use-architecture-snapshot'

export default function ArchitecturePage() {
  const t = useTranslate()
  const close = useAppStore((state) => state.closeArchitecturePage)
  const worktree = useActiveWorktree()
  const repo = useActiveRepo()
  const target = useWorktreeRuntimeTarget(worktree?.id)
  const pairingRevision = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    target?.kind === 'environment' ? getRuntimeEnvironmentRevision(target.environmentId) : undefined
  )
  const isFolder =
    parseWorkspaceKey(worktree?.id ?? '')?.type === 'folder' ||
    Boolean(repo && repo.id === worktree?.repoId && isFolderRepo(repo))
  const { id, path, hostId, instanceId, displayName } = worktree ?? {}
  const workspace = useMemo((): ArchitectureWorkspace | null => {
    if (
      !id ||
      !path ||
      isFloatingWorkspaceId(id) ||
      !target ||
      (target.kind === 'environment' && pairingRevision === undefined)
    ) {
      return null
    }
    const key = `mio.architecture.v1.${JSON.stringify([
      hostId,
      target,
      id,
      instanceId,
      path,
      pairingRevision
    ])}`
    return {
      worktreeId: id,
      worktreePath: path,
      name: displayName || getRuntimePathBasename(path),
      target,
      isFolder,
      key,
      pairingRevision
    }
  }, [id, path, displayName, hostId, instanceId, target, isFolder, pairingRevision])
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
  return <WorkspaceArchitecture key={workspace.key} workspace={workspace} onClose={close} />
}

function WorkspaceArchitecture({
  workspace,
  onClose
}: {
  workspace: ArchitectureWorkspace
  onClose: () => void
}) {
  const t = useTranslate()
  const [section, setSection] = useState<ArchitectureSection>(() =>
    useAppStore.getState().architectureFocus?.worktreeId === workspace.worktreeId ? 'report' : 'map'
  )
  const [moduleId, selectModule] = useState<string>()
  const changes = useArchitectureChanges(workspace, section === 'report')
  const { worktreeId, worktreePath: root, target, pairingRevision } = workspace
  const generation = useArchitectureSnapshot(workspace, changes)
  const { snapshot, history, error } = generation
  const viewKey = `${snapshot?.created}-${changes.selection.key}-${changes.selection.turn}`
  function open(source: ArchitectureSource) {
    const file = resolveRuntimePath(root, source.path)
    const context = { worktreeId, root, target }
    if (
      !relativePathInsideRoot(root, file) ||
      !isCurrentEditorSourceWorkspace(context, pairingRevision)
    ) {
      toast.error(
        t('architecture.outside', 'The file is outside this workspace or the host has changed.')
      )
      return
    }
    useAppStore.getState().setActiveView('terminal')
    openEditorSource(file, source.line, 1, context)
  }
  return (
    <main className="scrollbar-sleek @container/arch flex size-full min-h-0 min-w-0 flex-col overflow-auto bg-background text-foreground">
      <ArchitectureToolbar
        name={workspace.name}
        onClose={onClose}
        changes={changes}
        generation={generation}
        section={section}
        onSelect={(next) => {
          selectModule(undefined)
          setSection(next)
        }}
      />
      {snapshot && section === 'compare' ? (
        <SnapshotComparison
          key={snapshot.created}
          root={root}
          history={history}
          onOpen={open}
          pin={generation.pin}
          busy={Boolean(generation.busy)}
        />
      ) : snapshot && section === 'report' ? (
        <ImpactReportView
          key={viewKey}
          root={root}
          history={history}
          changes={changes}
          onOpen={open}
          onCompare={() => setSection('compare')}
          onModule={(id) => {
            selectModule(id)
            setSection('map')
          }}
          copyText={(text) => window.api.ui.writeClipboardText(text)}
        />
      ) : snapshot ? (
        <ArchitectureView
          key={viewKey}
          initialModule={moduleId}
          snapshot={snapshot}
          root={root}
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
