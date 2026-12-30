import { Suspense } from 'react'
import { createPortal } from 'react-dom'
import { TextTooltip } from '@/components/ui/tooltip'
import { ChevronDown } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { attachSidewaysWheel } from '@/components/tab-bar/strip/tab-strip-scroll-metrics'
import { useWorkspacePanelControls } from './workspace-panel-controls'
import { hideWorkspacePanel } from './workspace-panel-state'

const RunWorkspace = lazyWithRetry(() =>
  import('../run/ProjectRunDialog').then((m) => ({ default: m.RunWorkspace }))
)
const WorkspaceProblems = lazyWithRetry(() =>
  import('../problems/ProjectProblemsDialog').then((m) => ({ default: m.WorkspaceProblems }))
)
const WorkspaceReferences = lazyWithRetry(() => import('../references/WorkspaceReferences'))
const WorkspaceTerminal = lazyWithRetry(() => import('./WorkspacePanelTerminal'))
const WorkspaceTodoPanel = lazyWithRetry(() => import('../todo/WorkspaceTodoPanel'))

export default function WorkspaceBottomPanel({
  toolsDock,
  inAppRail = false
}: {
  toolsDock?: HTMLElement | null
  inAppRail?: boolean
}) {
  const t = useTranslate()
  const { views, current, toggle, regionId } = useWorkspacePanelControls()
  if (!views.length || (inAppRail && !current)) {
    return null
  }
  const currentLabel = views.find((view) => view.id === current?.view)?.label
  const tools =
    !inAppRail &&
    views.map(({ id, label, icon: Icon }) => {
      const expanded = current?.view === id
      const button = (
        <Button
          key={id}
          size={toolsDock ? 'icon-sm' : 'xs'}
          variant={expanded ? 'secondary' : 'ghost-muted'}
          aria-label={label}
          aria-expanded={expanded}
          aria-controls={expanded ? regionId : undefined}
          onClick={() => toggle(id)}
        >
          <Icon />
          {!toolsDock && label}
        </Button>
      )
      return toolsDock ? (
        <TextTooltip key={id} text={label}>
          {button}
        </TextTooltip>
      ) : (
        button
      )
    })
  return (
    <>
      {toolsDock && tools && createPortal(tools, toolsDock)}
      {(!toolsDock || current) && (
        <section
          className="flex min-h-0 shrink-0 flex-col border-t border-border bg-card"
          data-workspace-bottom-panel=""
        >
          <div className="flex h-9 min-w-0 items-center gap-1 px-2">
            {inAppRail || toolsDock ? (
              <span className="flex-1 truncate px-1 text-[13px] font-medium">{currentLabel}</span>
            ) : (
              <div
                ref={attachSidewaysWheel}
                className="-mx-1 flex min-w-0 flex-1 items-center gap-1 self-stretch overflow-x-auto px-1 scrollbar-none"
              >
                {tools}
              </div>
            )}
            {current && (
              <Button
                className="shrink-0"
                size="icon-xs"
                variant="ghost-muted"
                aria-label={t('workspacePanel.collapse', 'Collapse panel')}
                onClick={() => hideWorkspacePanel(current)}
              >
                <ChevronDown className="size-3.5" />
              </Button>
            )}
          </div>
          {current && (
            <div
              id={regionId}
              role="region"
              aria-label={currentLabel}
              key={JSON.stringify([
                current.worktreeId,
                current.hostId,
                current.pairingRegistration?.revision,
                current.view,
                current.taskRun
              ])}
              className="flex h-[clamp(9rem,30dvh,23rem)] min-h-0 max-h-[45dvh] flex-col overflow-y-auto border-t border-border scrollbar-sleek"
            >
              <Suspense fallback={null}>
                {current.view === 'terminal' ? (
                  <WorkspaceTerminal request={current} />
                ) : current.view === 'references' ? (
                  <WorkspaceReferences request={current} />
                ) : current.view === 'todo' ? (
                  <WorkspaceTodoPanel request={current} />
                ) : (
                  <div className="px-3 py-2">
                    {current.view === 'project-run' ? (
                      <RunWorkspace
                        host={current.hostId}
                        worktreeId={current.worktreeId}
                        panel={current}
                      />
                    ) : (
                      <WorkspaceProblems
                        hostId={current.hostId}
                        worktreeId={current.worktreeId}
                        taskRun={current.taskRun}
                        panel={current}
                      />
                    )}
                  </div>
                )}
              </Suspense>
            </div>
          )}
        </section>
      )}
    </>
  )
}
