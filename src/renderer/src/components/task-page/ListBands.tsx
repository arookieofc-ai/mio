import { useLayoutEffect, useRef } from 'react'
import type { TaskPageComposerActionsModel } from './use-task-page-composer-actions'
import { TaskPageSourceBar } from './SourceBar'
import { AlertCircle, Kanban, List } from 'lucide-react'
import { SegmentedControl } from '@/components/ui/segmented-control'
import { useAppStore } from '@/store'
import { RailPageHeader } from '@/components/rail-page/RailPageHeader'
import { RailPageToolbar } from '@/components/rail-page/RailPageToolbar'
import { RailPageNotice } from '@/components/rail-page/RailPage'
import { useTranslate } from '@/i18n/use-translate'
import { TextTooltip } from '@/components/ui/tooltip'

type Props = { model: TaskPageComposerActionsModel }

export function TaskPageViews({ boardOpen = false }: { boardOpen?: boolean }): React.JSX.Element {
  const t = useTranslate()
  const setBoardOpen = useAppStore((s) => s.setTaskWorkspaceBoardOpen)
  const switchRef = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(boardOpen)
  // The board mounts a new header, while Activity restores the previous list header.
  useLayoutEffect(() => {
    if (!restoreFocus.current) {
      return
    }
    const frame = requestAnimationFrame(() => {
      if (
        document.activeElement === document.body ||
        document.activeElement?.closest('[data-task-views]')
      ) {
        switchRef.current
          ?.querySelector<HTMLElement>('[aria-selected="true"]')
          ?.focus({ preventScroll: true })
      }
      restoreFocus.current = false
    })
    return () => cancelAnimationFrame(frame)
  }, [])
  const tasks = t('worktreeJumpPalette.tasksHeader', 'Tasks')
  const board = t(
    'auto.components.sidebar.WorkspaceKanbanDrawerHeader.c6a77ab0f4',
    'Workspace board'
  )
  return (
    <div ref={switchRef} data-task-views="">
      <SegmentedControl
        ariaLabel={tasks}
        size="xs"
        value={boardOpen ? 'board' : 'list'}
        onValueChange={(view) => {
          restoreFocus.current = view === 'board'
          setBoardOpen(view === 'board')
        }}
        options={[
          { value: 'list', icon: <List className="size-3.5" />, label: tasks, title: tasks },
          { value: 'board', icon: <Kanban className="size-3.5" />, label: board, title: board }
        ]}
        className="@max-[52rem]/rail-page:[&_button>span:last-child]:sr-only"
      />
    </div>
  )
}

export function TaskPageListBands({
  model,
  scope,
  actions,
  views,
  controls,
  notices
}: Props & {
  scope?: React.ReactNode
  actions?: React.ReactNode
  views?: React.ReactNode
  controls?: React.ReactNode
  notices?: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  const { closeTaskPage, taskSourceAvailabilityNotice, taskSourceContextSummary } = model
  const { taskSource, taskSourceRepoContexts, accountBackedTaskSourceHostId } = model
  const showContext =
    taskSource === 'github' || taskSource === 'gitlab'
      ? taskSourceRepoContexts.some(({ hostId }) => hostId !== 'local')
      : accountBackedTaskSourceHostId !== 'local'
  return (
    <>
      <RailPageHeader
        title={t('worktreeJumpPalette.tasksHeader', 'Tasks')}
        headingProps={{ className: 'sr-only' }}
        badge={<TaskPageViews />}
        close={{
          label: t('auto.components.TaskPage.1a06219d5c', 'Close tasks'),
          tooltip: t('auto.components.TaskPage.4826fd1ad8', 'Close · Esc'),
          onClose: closeTaskPage
        }}
        scope={
          <>
            <TaskPageSourceBar model={model} />
            {scope}
          </>
        }
        meta={showContext ? taskSourceContextSummary.label : undefined}
        metaTitle={taskSourceContextSummary.title}
        actions={
          actions ? (
            <div className="flex items-center gap-1.5" data-contextual-tour-target="tasks-actions">
              {actions}
            </div>
          ) : null
        }
      />
      {views || controls ? (
        <RailPageToolbar
          start={views}
          end={controls}
          endProps={{ 'data-contextual-tour-target': 'tasks-search-presets' }}
        />
      ) : null}
      {taskSourceAvailabilityNotice || notices ? (
        <RailPageNotice>
          {taskSourceAvailabilityNotice ? (
            <TextTooltip text={taskSourceAvailabilityNotice.title}>
              <div role="status" className="flex items-center gap-2 text-xs text-muted-foreground">
                <AlertCircle className="size-3.5 flex-none" />
                <span className="min-w-0 truncate">{taskSourceAvailabilityNotice.label}</span>
              </div>
            </TextTooltip>
          ) : null}
          {notices}
        </RailPageNotice>
      ) : null}
    </>
  )
}
