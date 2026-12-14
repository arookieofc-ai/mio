import { RailPageScroll } from '@/components/rail-page/RailPage'
import { LIST_TABLE_SPAN_TRACKS_CLASS } from '@/lib/list-interaction/list-table-layout'
import type { TaskPageComposerActionsModel } from '../use-task-page-composer-actions'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { Button } from '@/components/ui/button'
import { ArrowRight, ExternalLink } from 'lucide-react'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'

const GRID_COLUMNS = 'grid-cols-[70px_minmax(0,2.4fr)_minmax(0,1.4fr)_110px_100px_50px]'

function GitLabLabelChips({ labels }: { labels: string[] }): React.JSX.Element {
  const visible = labels.filter((label) => label.trim())
  const shown = visible.slice(0, 2)
  const overflow = visible.length - shown.length
  return (
    <div className="flex min-w-0 items-center gap-1 overflow-hidden" title={visible.join(', ')}>
      {shown.map((label) => (
        <span
          key={label}
          className="min-w-0 truncate rounded-full border border-border/50 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground"
        >
          {label}
        </span>
      ))}
      {overflow > 0 ? (
        <span className="shrink-0 rounded-full border border-border/50 bg-muted/40 px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
          +{overflow}
        </span>
      ) : null}
    </div>
  )
}

export function TaskPageGitLabItemList({
  model
}: {
  model: TaskPageComposerActionsModel
}): React.JSX.Element | null {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const {
    gitlabItems,
    gitlabLoading,
    gitlabError,
    gitlabEmptyState,
    displayedGitLabItems,
    openGitLabDetailPage,
    handleUseGitLabItem
  } = model
  return (
    <div className="flex min-h-0 max-h-full flex-col overflow-hidden bg-background">
      <div
        className={cn(
          'flex-none grid gap-3 border-b border-border/50 rail-page-row-gutter py-2 text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground',
          GRID_COLUMNS
        )}
      >
        <span>{t('auto.components.TaskPage.eb10c32872', 'ID')}</span>
        <span>{t('auto.components.TaskPage.16cba35bee', 'Title')}</span>
        <span>{t('auto.components.TaskPage.23d12b6f40', 'Labels')}</span>
        <span>{t('auto.components.TaskPage.00b7ffb952', 'Type / State')}</span>
        <span>{t('auto.components.TaskPage.f362667d55', 'Updated')}</span>
        <span />
      </div>
      <RailPageScroll className="min-h-0 flex-initial overflow-y-auto scrollbar-sleek">
        {gitlabError ? (
          <div className="border-b border-border px-4 py-4 text-sm text-destructive">
            {gitlabError}
          </div>
        ) : null}
        {gitlabLoading && gitlabItems.length === 0 ? (
          // Fill the viewport with shimmer rows to prevent a loading height jump.
          <div className="divide-y divide-border/50">
            {Array.from({
              length: 12
            }).map((_, i) => (
              <div
                key={i}
                className={cn(
                  'grid gap-3 rail-page-row-gutter py-2',
                  GRID_COLUMNS,
                  LIST_TABLE_SPAN_TRACKS_CLASS
                )}
              >
                <div className="h-4 w-16 animate-pulse rounded bg-muted/70" />
                <div>
                  <div className="h-4 w-3/5 animate-pulse rounded bg-muted/70" />
                </div>
                <div className="flex gap-1">
                  <div className="h-4 w-12 animate-pulse rounded-full bg-muted/60" />
                  <div className="h-4 w-10 animate-pulse rounded-full bg-muted/60" />
                </div>
                <div className="h-3 w-20 animate-pulse rounded bg-muted/60" />
                <div className="h-3 w-20 animate-pulse rounded bg-muted/60" />
                <div />
              </div>
            ))}
          </div>
        ) : null}
        {!gitlabLoading && displayedGitLabItems.length === 0 && !gitlabError ? (
          <div className="px-4 py-12 text-center">
            <p className="text-base font-medium text-foreground">{gitlabEmptyState.title}</p>
            <p className="mt-2 text-sm text-muted-foreground">{gitlabEmptyState.description}</p>
          </div>
        ) : null}
        <div className="divide-y divide-border/50">
          {displayedGitLabItems.map((item) => (
            // Why: div role="button" not a <button> — it nests an open-in-browser button, and button-in-button is invalid HTML.
            <div
              role="button"
              tabIndex={0}
              key={`${item.repoId}:${item.repoHostId ?? ''}:${item.id}`}
              onClick={() => {
                useAppStore.getState().recordFeatureInteraction('gitlab-tasks')
                openGitLabDetailPage(item)
              }}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) {
                  return
                }
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  useAppStore.getState().recordFeatureInteraction('gitlab-tasks')
                  openGitLabDetailPage(item)
                }
              }}
              className={cn(
                'grid cursor-pointer gap-3 rail-page-row-gutter py-2 text-left hover:bg-muted/50',
                GRID_COLUMNS,
                LIST_TABLE_SPAN_TRACKS_CLASS
              )}
            >
              <span className="font-mono text-xs text-muted-foreground">
                {/* Why: GitLab uses !N for MRs and #N for issues — match gitlab.com so rows map to web links. */}
                {item.type === 'mr' ? '!' : '#'}
                {item.number}
              </span>
              <span className="min-w-0 truncate text-sm">{item.title}</span>
              <GitLabLabelChips labels={item.labels} />
              <span className="text-xs text-muted-foreground">
                {item.type === 'mr'
                  ? t('auto.components.TaskPage.e224d76876', 'MR')
                  : t('auto.components.TaskPage.b1eaa18ace', 'Issue')}{' '}
                · {item.state}
              </span>
              <span className="text-xs text-muted-foreground">
                {item.updatedAt ? new Date(item.updatedAt).toLocaleDateString(intlLocale) : ''}
              </span>
              <div className="flex items-center justify-end gap-1">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      data-contextual-tour-target="tasks-start-workspace"
                      onClick={(event) => {
                        event.stopPropagation()
                        handleUseGitLabItem(item)
                      }}
                      aria-label={
                        item.type === 'mr'
                          ? t(
                              'auto.components.TaskPage.startWorkspaceFromMr',
                              'Start workspace from MR {{number}}',
                              { number: item.number }
                            )
                          : t(
                              'auto.components.TaskPage.startWorkspaceFromIssue',
                              'Start workspace from issue {{number}}',
                              { number: item.number }
                            )
                      }
                    >
                      <ArrowRight className="size-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={6}>
                    {t('auto.components.TaskPage.9497f2787c', 'Start workspace')}
                  </TooltipContent>
                </Tooltip>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    openAppHttpLink(item.url, { event: e })
                  }}
                  aria-label={t('auto.components.TaskPage.bcdc1330b2', 'Open in GitLab')}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <ExternalLink className="size-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </RailPageScroll>
    </div>
  )
}
