import { Suspense } from 'react'
import { createPortal } from 'react-dom'
import { TextTooltip } from '@/components/ui/tooltip'
import { ChevronDown } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { Button } from '@/components/ui/button'
import { attachSidewaysWheel } from '@/components/tab-bar/strip/tab-strip-scroll-metrics'
import { useWorkspacePanelViewModel } from './workspace-panel-view-model'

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
  const {
    views,
    current,
    currentLabel,
    toggle,
    close,
    regionId,
    panelHeight,
    containerRef,
    isResizing,
    onResizeStart,
    resizeWithKeyboard,
    resizeLabel,
    collapseLabel,
    minHeight,
    shouldRender,
    shouldRenderSection
  } = useWorkspacePanelViewModel({ inAppRail, toolsDock })
  if (!shouldRender) {
    return null
  }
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
      {shouldRenderSection && (
        <section
          ref={containerRef}
          className="relative flex min-h-0 shrink-0 flex-col border-t border-border bg-card"
          data-workspace-bottom-panel=""
          style={current ? { height: `${panelHeight}px` } : undefined}
        >
          {current && (
            <div
              role="separator"
              tabIndex={0}
              aria-orientation="horizontal"
              aria-valuemin={minHeight}
              aria-valuenow={panelHeight}
              aria-label={resizeLabel}
              data-workspace-bottom-panel-resize=""
              className={`group absolute inset-x-0 -top-1 z-10 h-2 cursor-row-resize outline-none focus-visible:bg-ring/10 ${
                isResizing ? 'bg-ring/10' : ''
              }`}
              onMouseDown={onResizeStart}
              onKeyDown={resizeWithKeyboard}
            >
              <div className="absolute inset-x-0 top-0.75 h-px bg-transparent transition-colors group-hover:bg-ring group-active:bg-ring group-focus-visible:bg-ring" />
            </div>
          )}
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
                aria-label={collapseLabel}
                onClick={close}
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
              className="flex min-h-0 flex-1 flex-col overflow-y-auto border-t border-border scrollbar-sleek"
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
