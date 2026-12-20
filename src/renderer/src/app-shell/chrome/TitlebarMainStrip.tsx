import { Minimize2 } from 'lucide-react'
import type { Ref } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TOGGLE_TERMINAL_PANE_EXPAND_EVENT } from '@/constants/terminal'
import { ActivityTitlebarControls } from '../../components/activity/ActivityTitlebarControls'
import { useAppStore } from '../../store/index'
import type { AppState } from '../../store/types'
import { selectRepoByIdForActiveWorkspace } from '../../store/repos/active-workspace-repository'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '../../store/workspaces/catalog/workspace-record-fields'
import {
  selectExecutionHostDisplayLabel,
  selectWorktreeHostDisplayLabel
} from '@/runtime/hosts/display/execution-host-display-label'
import { getFolderWorkspaceHostId } from '../../../../shared/folder-workspaces/folder-workspace-host-id'
import { parseWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { selectActiveTerminalChromeState } from './active-terminal-chrome-selector'
import { hasCustomTitleBar } from './app-window-chrome'
import { WorkbenchTitlebar } from './WorkbenchTitlebar'
import type { AppChromeLayout } from './use-app-chrome-layout'

type WorkspaceContext = {
  projectLabel: string
  workspaceLabel: string
  hostLabel: string
}

function selectWorkspaceContext(state: AppState, t: Translate): WorkspaceContext | null {
  const activeWorkspaceKey =
    state.activeWorkspaceKey ??
    (state.activeWorktreeId
      ? parseWorkspaceKey(state.activeWorktreeId)
        ? state.activeWorktreeId
        : `worktree:${state.activeWorktreeId}`
      : null)
  const scope = activeWorkspaceKey ? parseWorkspaceKey(activeWorkspaceKey) : null
  if (!scope) {
    return null
  }

  if (scope.type === 'folder') {
    const folder = selectFolderWorkspaces(state).find(
      (entry) => entry.id === scope.folderWorkspaceId
    )
    const group = folder
      ? state.projectGroups.find((entry) => entry.id === folder.projectGroupId)
      : undefined
    const hostId = folder
      ? (state.activeWorkspaceExecutionHostId ??
        getFolderWorkspaceHostId(folder, state.projectGroups))
      : state.activeWorkspaceExecutionHostId
    return {
      projectLabel: group?.name ?? t('dashboard.sidebar.projects', 'Projects'),
      workspaceLabel: folder?.name ?? t('dashboard.sidebar.workspaces', 'Workspaces'),
      hostLabel: hostId
        ? selectExecutionHostDisplayLabel(state, hostId, { t })
        : t('auto.components.sidebar.hostSection.host', 'Host')
    }
  }

  const worktrees = Object.values(selectWorktreesByRepo(state)).flat()
  const worktree =
    worktrees.find(
      (entry) =>
        entry.id === scope.worktreeId &&
        state.activeWorkspaceExecutionHostId !== null &&
        entry.hostId === state.activeWorkspaceExecutionHostId
    ) ?? worktrees.find((entry) => entry.id === scope.worktreeId)
  const repo = selectRepoByIdForActiveWorkspace(state, worktree?.repoId ?? state.activeRepoId)
  return {
    projectLabel: repo?.displayName ?? t('dashboard.sidebar.projects', 'Projects'),
    workspaceLabel: worktree?.displayName ?? t('dashboard.sidebar.workspaces', 'Workspaces'),
    hostLabel:
      selectWorktreeHostDisplayLabel(state, scope.worktreeId) ??
      t('auto.components.sidebar.hostSection.host', 'Host')
  }
}

function WorkspaceContextStrip(): React.JSX.Element | null {
  const t = useTranslate()
  const context = useAppStore(useShallow((state) => selectWorkspaceContext(state, t)))
  if (!context) {
    return null
  }
  const accessibleLabel = [
    `${t('dashboard.sidebar.projects', 'Projects')} ${context.projectLabel}`,
    `${t('dashboard.sidebar.workspaces', 'Workspaces')} ${context.workspaceLabel}`,
    `${t('auto.components.sidebar.hostSection.host', 'Host')} ${context.hostLabel}`
  ].join(', ')

  return (
    <div
      role="group"
      aria-label={accessibleLabel}
      data-workspace-context=""
      className="flex min-w-0 max-w-[40%] shrink items-center gap-1.5 overflow-hidden px-2 text-xs text-muted-foreground"
    >
      <span className="truncate font-medium text-foreground" title={context.projectLabel}>
        {context.projectLabel}
      </span>
      <span aria-hidden className="shrink-0 text-muted-foreground/50">
        /
      </span>
      <span className="truncate" title={context.workspaceLabel}>
        {context.workspaceLabel}
      </span>
      <span aria-hidden className="shrink-0 text-muted-foreground/50">
        ·
      </span>
      <span className="truncate" title={context.hostLabel}>
        {context.hostLabel}
      </span>
    </div>
  )
}

export function TitlebarMainStrip({
  layout,
  launchRef
}: {
  layout: AppChromeLayout
  launchRef: Ref<HTMLDivElement>
}): React.JSX.Element {
  const t = useTranslate()
  const handleToggleExpand = (): void => {
    const { effectiveActiveTabId } = selectActiveTerminalChromeState(useAppStore.getState())
    if (!effectiveActiveTabId) {
      return
    }
    window.dispatchEvent(
      new CustomEvent(TOGGLE_TERMINAL_PANE_EXPAND_EVENT, {
        detail: { tabId: effectiveActiveTabId }
      })
    )
  }

  return (
    <>
      {layout.activeView === 'activity' ? (
        <>
          <ActivityTitlebarControls />
          <WorkspaceContextStrip />
        </>
      ) : layout.islands ? (
        <WorkbenchTitlebar workspace={layout.workspaceChromeActive} launchRef={launchRef} />
      ) : layout.creationLayoutActive ? null : (
        <>
          <WorkspaceContextStrip />
          <div
            id="titlebar-tabs"
            className={`flex flex-1 min-w-0 self-stretch${!layout.workspaceChromeActive ? ' invisible pointer-events-none' : ''}`}
          />
        </>
      )}
      {layout.showTitlebarExpandButton && (
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              className="titlebar-icon-button focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              onClick={handleToggleExpand}
              aria-label={t('auto.App.c1cf0b0e4a', 'Collapse pane')}
              disabled={!layout.activeTabCanExpand}
            >
              <Minimize2 size={14} />
            </button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {t('auto.App.c1cf0b0e4a', 'Collapse pane')}
          </TooltipContent>
        </Tooltip>
      )}
      {/* Reserve the custom window-controls overlay’s width. */}
      {hasCustomTitleBar && <div className="window-controls-titlebar-spacer" />}
    </>
  )
}
