import React, { useMemo } from 'react'
import { CircleX, FolderPlus, Plus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { isRepoHidden } from '../../../../../../shared/project/catalog/hidden-projects'

export function SidebarWorktreeListEmptyState({
  hasFilters,
  onClearFilters
}: {
  hasFilters: boolean
  onClearFilters: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const discoveryCompleted = useAppStore((s) => s.startupWorktreeRefreshCompleted)
  const repos = useAppStore((s) => s.repos)
  const openModal = useAppStore((s) => s.openModal)
  const everyProjectHidden = useMemo(() => repos.length > 0 && repos.every(isRepoHidden), [repos])
  const showDirectCreateAction = discoveryCompleted && !hasFilters && !everyProjectHidden
  return (
    <div
      data-worktree-sidebar-container
      data-contextual-tour-target="workspace-list"
      className="relative min-h-0 flex-1"
    >
      <div className="worktree-sidebar-scrollbar flex h-full flex-col overflow-y-auto overflow-x-hidden pl-1 scrollbar-sleek pt-px">
        <div className="flex flex-col items-center gap-2.5 px-4 py-6 text-center text-2xs text-muted-foreground">
          {discoveryCompleted && (
            <span>
              {t('auto.components.sidebar.WorktreeList.b7acbf038b', 'No workspaces found')}
            </span>
          )}
          {everyProjectHidden && (
            <span>
              {t(
                'sidebar.hiddenProjects.allHidden',
                'Every project is hidden. Show one from Hidden projects below.'
              )}
            </span>
          )}
          {hasFilters ? (
            <Button type="button" variant="outline" size="xs" onClick={onClearFilters}>
              <CircleX />
              {t('auto.components.sidebar.WorktreeList.370c6a55dd', 'Clear Filters')}
            </Button>
          ) : showDirectCreateAction ? (
            repos.length === 0 ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => openModal('add-repo')}
              >
                <FolderPlus />
                {t('auto.components.sidebar.SidebarHeader.addProject', 'Add project')}
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="xs"
                onClick={() => openModal('new-workspace-composer', { telemetrySource: 'sidebar' })}
              >
                <Plus />
                {t('auto.components.sidebar.SidebarHeader.92154beb7e', 'New workspace')}
              </Button>
            )
          ) : null}
        </div>
      </div>
    </div>
  )
}
