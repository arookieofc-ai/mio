import { RailPageScroll } from '@/components/rail-page/RailPage'
import { LIST_TABLE_SPAN_TRACKS_CLASS } from '@/lib/list-interaction/list-table-layout'
import type { TaskPageComposerActionsModel } from '../use-task-page-composer-actions'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { Check, ExternalLink, LoaderCircle } from 'lucide-react'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { Button } from '@/components/ui/button'
import { TextTooltip } from '@/components/ui/tooltip'
import { getGitLabTodoActionLabel } from '@/components/task-page/task-page-localized-options'

export function TaskPageGitLabTodoList({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const {
    primaryRepo,
    gitlabTodos,
    gitlabTodosLoading,
    gitlabTodosError,
    gitlabTodoState,
    gitlabTodoAction,
    markingGitlabTodoIds,
    markingAllGitlabTodos,
    handleMarkGitLabTodoDone
  } = model
  const emptyMessage = !primaryRepo
    ? t('auto.components.TaskPage.03da966159', 'Select a project so we can authenticate to GitLab.')
    : gitlabTodoAction
      ? t('auto.components.TaskPage.gitlabTodosEmptyFiltered', 'No to-dos match this filter.')
      : gitlabTodoState === 'done'
        ? t('auto.components.TaskPage.gitlabTodosEmptyDone', 'No completed to-dos found.')
        : t('auto.components.TaskPage.d591aac6ae', 'No pending todos. You’re all caught up!')

  return (
    <div className="flex min-h-0 max-h-full flex-col overflow-hidden bg-background">
      <div className="flex-none grid grid-cols-[130px_minmax(0,3fr)_minmax(120px,1.2fr)_110px_68px] gap-3 border-b border-border/50 rail-page-row-gutter py-2 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
        <span>{t('auto.components.TaskPage.8396825a14', 'Action')}</span>
        <span>{t('auto.components.TaskPage.16cba35bee', 'Title')}</span>
        <span>{t('auto.components.TaskPage.00022ec0ba', 'Project')}</span>
        <span>{t('auto.components.TaskPage.f362667d55', 'Updated')}</span>
        <span />
      </div>
      <RailPageScroll className="min-h-0 flex-initial overflow-y-auto scrollbar-sleek">
        {gitlabTodosError ? (
          <div className="border-b border-border rail-page-row-gutter py-3 text-sm text-destructive">
            {gitlabTodosError}
          </div>
        ) : null}
        {gitlabTodosLoading && gitlabTodos.length === 0 ? (
          <div className="divide-y divide-border/50">
            {Array.from({
              length: 12
            }).map((_, i) => (
              <div
                key={i}
                className={`grid gap-3 rail-page-row-gutter py-2 grid-cols-[130px_minmax(0,3fr)_minmax(120px,1.2fr)_110px_68px] ${LIST_TABLE_SPAN_TRACKS_CLASS}`}
              >
                <div className="h-4 w-24 animate-pulse rounded bg-muted/70" />
                <div>
                  <div className="h-4 w-3/5 animate-pulse rounded bg-muted/70" />
                </div>
                <div className="h-3 w-24 animate-pulse rounded bg-muted/60" />
                <div className="h-3 w-20 animate-pulse rounded bg-muted/60" />
                <div />
              </div>
            ))}
          </div>
        ) : null}
        {!gitlabTodosLoading && gitlabTodos.length === 0 && !gitlabTodosError ? (
          <div className="px-4 py-12 text-center text-sm text-muted-foreground">{emptyMessage}</div>
        ) : null}
        <div className="divide-y divide-border/50">
          {gitlabTodos.map((todo) => {
            const isMarking = markingGitlabTodoIds.has(todo.id)
            const bodyPreview = todo.body && todo.body !== todo.targetTitle ? todo.body : undefined
            const targetTooltip =
              todo.targetType === 'MergeRequest'
                ? t('auto.components.TaskPage.a0544fb653', 'MR !{{value0}}', {
                    value0: todo.targetIid ?? ''
                  })
                : todo.targetType === 'Issue'
                  ? t('auto.components.TaskPage.e9b6955dcd', 'Issue #{{value0}}', {
                      value0: todo.targetIid ?? ''
                    })
                  : todo.targetType
            return (
              <div
                role="button"
                tabIndex={0}
                key={todo.id}
                onClick={(event) => openAppHttpLink(todo.targetUrl, { event })}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) {
                    return
                  }
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openAppHttpLink(todo.targetUrl)
                  }
                }}
                className={`grid cursor-pointer items-center gap-3 rail-page-row-gutter py-2 text-left grid-cols-[130px_minmax(0,3fr)_minmax(120px,1.2fr)_110px_68px] hover:bg-muted/50 ${LIST_TABLE_SPAN_TRACKS_CLASS}`}
              >
                <span className="truncate text-xs text-muted-foreground">
                  {getGitLabTodoActionLabel(todo.actionName)}
                </span>
                <TextTooltip text={targetTooltip}>
                  <div className="min-w-0">
                    <div className="truncate text-sm">{todo.targetTitle}</div>
                    {bodyPreview ? (
                      <div className="truncate text-2xs text-muted-foreground">{bodyPreview}</div>
                    ) : null}
                  </div>
                </TextTooltip>
                <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground">
                  {todo.projectPath}
                </span>
                <span className="text-xs text-muted-foreground">
                  {todo.updatedAt ? new Date(todo.updatedAt).toLocaleDateString(intlLocale) : ''}
                </span>
                <div className="flex items-center justify-end gap-1">
                  {todo.state === 'pending' ? (
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      title={t('auto.components.TaskPage.markTodoAsDone', 'Mark as done')}
                      disabled={isMarking || markingAllGitlabTodos}
                      onClick={(event) => {
                        event.stopPropagation()
                        void handleMarkGitLabTodoDone(todo.id)
                      }}
                      aria-label={t('auto.components.TaskPage.markTodoAsDone', 'Mark as done')}
                    >
                      {isMarking ? (
                        <LoaderCircle className="size-3.5 animate-spin" />
                      ) : (
                        <Check className="size-3.5" />
                      )}
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    title={t('auto.components.TaskPage.bcdc1330b2', 'Open in GitLab')}
                    onClick={(event) => {
                      event.stopPropagation()
                      openAppHttpLink(todo.targetUrl, { event })
                    }}
                    aria-label={t('auto.components.TaskPage.bcdc1330b2', 'Open in GitLab')}
                  >
                    <ExternalLink className="size-3.5" />
                  </Button>
                </div>
              </div>
            )
          })}
        </div>
      </RailPageScroll>
    </div>
  )
}
