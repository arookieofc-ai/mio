import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { WorkspaceFileIcon } from '@/components/WorkspaceFileIcon'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { TextTooltip } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { getRelativePathInsideRoot } from '@/lib/path'
import {
  findAmbiguousWorktreeIds,
  getPaletteOwnershipWorktreeIds,
  hasOpenFileExecutionHostEvidence,
  isOpenFileOwnedByWorktree,
  isUnifiedTabOwnedByWorktree
} from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { activateWorkspaceTabPaletteResult } from '@/lib/workspace/search/tabs/workspace-tab-palette-activation'
import { useAppStore } from '@/store/index'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { splitPathSegments } from '../../../../../../shared/file-access/cross-platform-path'
import { compareFileNames } from '../../../../../../shared/file-listing/file-name-sort'
import type { Worktree } from '../../../../../../shared/worktree/types'

export function FileExplorerOpenFiles({
  workspace,
  rootPath,
  hidden,
  defaultOpen = false
}: {
  workspace: Worktree
  rootPath: string
  hidden: boolean
  defaultOpen?: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const [open, setOpen] = useState(defaultOpen)
  const { activeEditorTabId, folderWorkspaces, openFiles, tabs, worktreesByRepo } = useAppStore(
    useShallow((state) => ({
      activeEditorTabId: state.getActiveTab(workspace.id)?.id,
      folderWorkspaces: selectFolderWorkspaces(state),
      openFiles: state.openFiles,
      tabs: state.unifiedTabsByWorktree[workspace.id],
      worktreesByRepo: selectWorktreesByRepo(state)
    }))
  )
  const entries = useMemo(() => {
    if (hidden || !tabs?.length) {
      return []
    }
    const ambiguous = findAmbiguousWorktreeIds(
      getPaletteOwnershipWorktreeIds({ folderWorkspaces, worktreesByRepo })
    )
    const filesById = new Map(openFiles.map((file) => [file.id, file]))
    return tabs
      .flatMap((tab) => {
        if (
          tab.contentType !== 'editor' ||
          !isUnifiedTabOwnedByWorktree(tab, workspace, ambiguous)
        ) {
          return []
        }
        const file = filesById.get(tab.entityId)
        if (
          !file ||
          file.worktreeId !== workspace.id ||
          ((hasOpenFileExecutionHostEvidence(file) || ambiguous.has(workspace.id)) &&
            !isOpenFileOwnedByWorktree(file, workspace))
        ) {
          return []
        }
        const relativePath = getRelativePathInsideRoot(file.filePath, rootPath)
        if (!relativePath) {
          return []
        }
        const segments = splitPathSegments(relativePath, rootPath)
        return [{ file, tab, relativePath, name: segments.pop(), parent: segments.join('/') }]
      })
      .sort((a, b) => compareFileNames(a.relativePath, b.relativePath))
  }, [folderWorkspaces, hidden, openFiles, rootPath, tabs, workspace, worktreesByRepo])

  if (entries.length === 0) {
    return null
  }

  return (
    <div data-ignore-file-explorer-keys="true" className="shrink-0 border-b border-border">
      <Collapsible open={open} onOpenChange={setOpen}>
        <CollapsibleTrigger variant="sidebar-section">
          <ChevronRight className="size-3 shrink-0 text-muted-foreground group-data-[state=open]:rotate-90" />
          {t('fileExplorer.openFiles', 'Open Files')}
          <span className="ml-auto text-muted-foreground tabular-nums">{entries.length}</span>
        </CollapsibleTrigger>
        <CollapsibleContent>
          <ul className="scrollbar-sleek max-h-36 overflow-y-auto pb-1">
            {entries.map(({ file, tab, relativePath, name, parent }) => (
              <li key={tab.id}>
                <TextTooltip text={relativePath}>
                  <button
                    type="button"
                    data-current={tab.id === activeEditorTabId ? 'true' : undefined}
                    aria-current={tab.id === activeEditorTabId ? 'true' : undefined}
                    className={cn(
                      'flex h-6 w-full items-center gap-1.5 rounded-sm pr-2 pl-5 text-left text-xs hover:bg-accent focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring',
                      tab.id === activeEditorTabId && 'bg-accent text-accent-foreground'
                    )}
                    onClick={() => {
                      activateWorkspaceTabPaletteResult({
                        contentType: 'editor',
                        entityId: tab.entityId,
                        groupId: tab.groupId,
                        tabId: tab.id,
                        worktreeId: workspace.id,
                        executionHostId: workspace.hostId
                      })
                    }}
                  >
                    <WorkspaceFileIcon path={relativePath} />
                    <span className="shrink-0 max-w-[60%] truncate">{name}</span>
                    {parent && <span className="truncate text-muted-foreground">{parent}</span>}
                    {file.isDirty && (
                      <span
                        role="img"
                        aria-label={t('fileExplorer.openFileUnsaved', 'Unsaved changes')}
                        className="ml-auto size-1.5 shrink-0 rounded-full bg-current"
                      />
                    )}
                  </button>
                </TextTooltip>
              </li>
            ))}
          </ul>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
