import { Fragment } from 'react'
import { ChevronRight } from 'lucide-react'
import { WorkspaceFileIcon } from '@/components/WorkspaceFileIcon'
import { BreadcrumbButton } from '@/components/ui/breadcrumb-button'
import { TextTooltip } from '@/components/ui/tooltip'
import { attachSidewaysWheel } from '@/components/tab-bar/strip/tab-strip-scroll-metrics'
import { useTranslate } from '@/i18n/use-translate'
import { basename, dirname, getRelativePathInsideRoot, joinPath } from '@/lib/path'
import { useAppStore } from '@/store'
import { useRepoById } from '@/store/repos/use-repository-catalog'
import type { OpenFile } from '@/store/slices/editor/types/open-file'
import { useActiveWorktree } from '@/store/workspaces/selection/use-selected-worktree'
import { splitPathSegments } from '../../../../../../shared/file-access/cross-platform-path'

export function WorkbenchFileBreadcrumbs({
  file,
  onCopyPath
}: {
  file: OpenFile
  onCopyPath: () => void
}) {
  const t = useTranslate()
  const worktree = useActiveWorktree()
  const repo = useRepoById(worktree?.repoId ?? null)
  const reveal = useAppStore((s) => s.revealInExplorer)
  const root = worktree?.id === file.worktreeId && !file.isUntitled ? worktree.path : null
  const relative = getRelativePathInsideRoot(file.filePath, root)
  const parts = relative ? splitPathSegments(relative, root) : []
  const name = parts.pop() ?? basename(file.isUntitled ? file.relativePath : file.filePath)
  const parent = dirname(file.filePath)
  const project = repo?.displayName || worktree?.displayName || basename(root ?? '') || root
  const visible =
    parts.length > 4
      ? [0, parts.length - 3, parts.length - 2, parts.length - 1]
      : parts.map((_, index) => index)

  return (
    <nav
      key={file.filePath}
      aria-label={t('components.workspace.cleanup.browse.pathLabel', 'Path')}
      ref={attachSidewaysWheel}
      className="scrollbar-none flex min-w-0 flex-row-reverse overflow-x-auto"
    >
      <div className="flex shrink-0 items-center gap-1">
        {root && relative ? (
          <>
            <TextTooltip text={root}>
              <BreadcrumbButton onClick={() => reveal(file.worktreeId, file.filePath)}>
                <span className="flex items-center gap-1.5">
                  <WorkspaceFileIcon path={root} directory />
                  <span className="max-w-40 truncate">{project}</span>
                </span>
              </BreadcrumbButton>
            </TextTooltip>
            <ChevronRight aria-hidden className="size-3.5" />
            {visible.map((index) => {
              const path = joinPath(root, parts.slice(0, index + 1).join('/'))
              const collapsed = parts.length > 4 && index === parts.length - 3
              return (
                <Fragment key={path}>
                  <TextTooltip text={path}>
                    <BreadcrumbButton
                      aria-label={collapsed ? path : undefined}
                      className="max-w-36"
                      onClick={() => reveal(file.worktreeId, path)}
                    >
                      {collapsed ? '…' : parts[index]}
                    </BreadcrumbButton>
                  </TextTooltip>
                  <ChevronRight aria-hidden className="size-3.5" />
                </Fragment>
              )
            })}
          </>
        ) : !file.isUntitled && parent !== '.' ? (
          <>
            <WorkspaceFileIcon path={parent} directory />
            <span className="max-w-36 truncate">{basename(parent) || parent}</span>
            <ChevronRight aria-hidden className="size-3.5" />
          </>
        ) : null}
        <TextTooltip text={file.filePath}>
          <BreadcrumbButton
            aria-label={`${t('auto.components.editor.EditorPanelHeader.7c08a1f990', 'Copy Path')} ${name}`}
            onClick={onCopyPath}
          >
            <span className="flex items-center gap-1.5">
              <WorkspaceFileIcon path={name} />
              <span className="max-w-64 truncate">{name}</span>
            </span>
          </BreadcrumbButton>
        </TextTooltip>
      </div>
    </nav>
  )
}
