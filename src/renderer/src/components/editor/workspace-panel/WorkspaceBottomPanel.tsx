import { Suspense, useId, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { TextTooltip } from '@/components/ui/tooltip'
import { ChevronDown, ListChecks, ListTodo, SquareTerminal, Play, SearchCode } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { getActiveExecutionHostIdForWorktree } from '@/lib/workspace/ownership/unified-tab-host-ownership'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { attachSidewaysWheel } from '@/components/tab-bar/strip/tab-strip-scroll-metrics'
import { onRuntimeEnvironmentRevisionsPublished } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import {
  hideWorkspacePanel,
  showWorkspacePanel,
  useWorkspacePanel,
  workspacePanelRegistration
} from './workspace-panel-state'

const RunWorkspace = lazyWithRetry(() =>
  import('../run/ProjectRunDialog').then((m) => ({ default: m.RunWorkspace }))
)
const WorkspaceProblems = lazyWithRetry(() =>
  import('../problems/ProjectProblemsDialog').then((m) => ({ default: m.WorkspaceProblems }))
)
const WorkspaceReferences = lazyWithRetry(() => import('../references/WorkspaceReferences'))
const WorkspaceTerminal = lazyWithRetry(() => import('./WorkspacePanelTerminal'))
const WorkspaceTodoPanel = lazyWithRetry(() => import('../todo/WorkspaceTodoPanel'))

export default function WorkspaceBottomPanel({ toolsDock }: { toolsDock?: HTMLElement | null }) {
  const t = useTranslate()
  const regionId = useId()
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const hostId = useAppStore(
    (s) => s.activeWorktreeId && getActiveExecutionHostIdForWorktree(s, s.activeWorktreeId)
  )
  const registration = useSyncExternalStore(onRuntimeEnvironmentRevisionsPublished, () =>
    workspacePanelRegistration(hostId || undefined)
  )
  const revision = registration?.revision
  const request = useWorkspacePanel((s) => s.request)
  if (!worktreeId || !hostId) {
    return null
  }
  const current =
    request?.worktreeId === worktreeId &&
    request.hostId === hostId &&
    request.pairingRegistration === registration
      ? request
      : null
  const views = [
    { id: 'terminal', label: t('workspacePanel.terminal', 'Terminal'), icon: SquareTerminal },
    { id: 'project-problems', label: t('workspacePanel.problems', 'Problems'), icon: ListChecks },
    { id: 'project-run', label: t('workspacePanel.output', 'Task output'), icon: Play },
    { id: 'references', label: t('ideReferences.panel', 'References'), icon: SearchCode },
    { id: 'todo', label: t('workspaceTodo.panel', 'TODO'), icon: ListTodo }
  ] as const
  const tools = views.map(({ id, label, icon: Icon }) => {
    const expanded = current?.view === id
    const button = (
      <Button
        key={id}
        size={toolsDock ? 'icon-sm' : 'xs'}
        variant={expanded ? 'secondary' : 'ghost-muted'}
        aria-label={label}
        aria-expanded={expanded}
        aria-controls={expanded ? regionId : undefined}
        onClick={() => {
          if (expanded) {
            hideWorkspacePanel(current)
          } else {
            showWorkspacePanel(id, worktreeId, hostId)
          }
        }}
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
  const dockedTools = toolsDock && createPortal(tools, toolsDock)
  return (
    <>
      {dockedTools}
      {(!dockedTools || current) && (
        <section
          className="flex min-h-0 shrink-0 flex-col border-t border-border bg-card"
          data-workspace-bottom-panel=""
        >
          <div className="flex h-9 min-w-0 items-center gap-1 px-2">
            {dockedTools ? (
              <span className="flex-1 truncate px-1 text-[13px] font-medium">
                {views.find((v) => v.id === current?.view)?.label}
              </span>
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
              aria-label={views.find((v) => v.id === current.view)?.label}
              key={JSON.stringify([worktreeId, hostId, revision, current.view, current.taskRun])}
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
                      <RunWorkspace host={hostId} worktreeId={worktreeId} panel={current} />
                    ) : (
                      <WorkspaceProblems
                        hostId={hostId}
                        worktreeId={worktreeId}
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
