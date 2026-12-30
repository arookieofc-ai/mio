import { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { resolveDashboardCardTerminalInput } from '@/components/dashboard/snapshot/dashboard-card-terminal-input'
import { readDashboardClientHost } from '@/components/dashboard/snapshot/dashboard-client-host'
import { resolveWindowsShellLaunchTarget } from '@/components/tab-bar/create-menu/windows-shell-launch'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { BuiltInWindowsTerminalShell } from '../../../../../shared/shell/launch/windows-terminal-shell'
import type { WorkspacePanelRequest } from './workspace-panel-state'
import { hideWorkspacePanel, isWorkspacePanelCurrent } from './workspace-panel-state'
import {
  closeWorkspacePanelTerminal,
  createWorkspacePanelTerminal,
  resolveWorkspacePanelTerminalCwd
} from './workspace-panel-terminal-command'
import {
  applyWorkspacePanelTerminalSessionTransition,
  clearWorkspacePanelTerminalSession,
  workspacePanelTerminalKey,
  type WorkspacePanelTerminalSession,
  type WorkspacePanelTerminalSessionTransition
} from './workspace-panel-terminal-session'
import {
  resolveWorkspacePanelTerminalReuse,
  type ReusableWorkspacePanelTerminal
} from './workspace-panel-terminal-reuse'
import type { WorkspacePanelShellModel } from './workspace-panel-terminal-shell'

type WorkspacePanelTerminalStore = {
  sessions: Record<string, WorkspacePanelTerminalSession>
}

const usePanelTerminals = create<WorkspacePanelTerminalStore>(() => ({
  sessions: {}
}))

function transitionSession(key: string, transition: WorkspacePanelTerminalSessionTransition): void {
  usePanelTerminals.setState(({ sessions }) => ({
    sessions: applyWorkspacePanelTerminalSessionTransition(sessions, key, transition)
  }))
}

function clearSession(key: string, ptyId: string): void {
  usePanelTerminals.setState(({ sessions }) => ({
    sessions: clearWorkspacePanelTerminalSession(sessions, key, ptyId)
  }))
}

export function useWorkspacePanelTerminalViewModel(
  request: WorkspacePanelRequest,
  shellRuntime: WorkspacePanelShellModel
) {
  const t = useTranslate()
  const key = workspacePanelTerminalKey(request)
  const [clientHost] = useState(readDashboardClientHost)
  const session = usePanelTerminals((state) => state.sessions[key])
  const ptyId = session?.status === 'created' ? session.ptyId : undefined
  const paneKey = session?.status === 'created' ? session.paneKey : ''
  const sourceTabId = session?.status === 'created' ? session.sourceTabId : undefined
  const shellOverride = session?.status === 'created' ? session.shellOverride : undefined
  const terminalInput = useAppStore(
    useShallow((state) => {
      if (!ptyId) {
        return null
      }
      return resolveDashboardCardTerminalInput(state, {
        ptyId,
        paneKey,
        worktreeId: request.worktreeId,
        cwd: resolveWorkspacePanelTerminalCwd(state, request),
        shellOverride,
        launchAgent: undefined,
        clientPlatform: clientHost.platform,
        userAgent: clientHost.userAgent,
        osRelease: clientHost.osRelease
      })
    })
  )

  const start = useCallback(
    (requestedShell?: string, forceNew = false) => {
      if (!isWorkspacePanelCurrent(request)) {
        return
      }
      if (usePanelTerminals.getState().sessions[key]?.status === 'starting') {
        return
      }
      if (!forceNew) {
        const reusable: ReusableWorkspacePanelTerminal | null = resolveWorkspacePanelTerminalReuse(
          useAppStore.getState(),
          request
        )
        if (reusable) {
          transitionSession(key, { status: 'created', ...reusable })
          return
        }
      }
      transitionSession(key, { status: 'starting' })
      const previous = usePanelTerminals.getState().sessions[key]
      const releasePrevious =
        forceNew && previous?.status === 'created'
          ? closeWorkspacePanelTerminal(request, previous).catch(() => undefined)
          : Promise.resolve()
      void releasePrevious
        .then(() => createWorkspacePanelTerminal(request, requestedShell))
        .then(
          (created) => {
            const nextSession: Extract<WorkspacePanelTerminalSession, { status: 'created' }> = {
              status: 'created',
              ...created,
              ...(requestedShell ? { shellOverride: requestedShell } : {})
            }
            if (!isWorkspacePanelCurrent(request)) {
              void closeWorkspacePanelTerminal(request, nextSession).catch(() => undefined)
              return
            }
            transitionSession(key, nextSession)
          },
          () => {
            if (isWorkspacePanelCurrent(request)) {
              transitionSession(key, { status: 'failed' })
            }
          }
        )
    },
    [key, request]
  )

  useEffect(() => {
    if (!session) {
      start()
    }
  }, [session, start])

  const createNewTerminal = useCallback(
    (requestedShell?: string) => start(requestedShell, true),
    [start]
  )
  const createNewTerminalForShell = useCallback(
    (shell: BuiltInWindowsTerminalShell) => {
      createNewTerminal(
        resolveWindowsShellLaunchTarget(
          shell,
          shellRuntime.defaultWindowsPowerShellImplementation,
          shellRuntime.windowsTerminalCapabilities.pwshAvailable
        )
      )
    },
    [
      createNewTerminal,
      shellRuntime.defaultWindowsPowerShellImplementation,
      shellRuntime.windowsTerminalCapabilities.pwshAvailable
    ]
  )
  const focusBrowser = useCallback(() => {
    useAppStore.getState().setActiveTabType('browser', request.worktreeId)
  }, [request.worktreeId])
  const onPtyGone = useCallback(() => {
    if (ptyId) {
      clearSession(key, ptyId)
    }
  }, [key, ptyId])
  const onRequestClose = useCallback(() => hideWorkspacePanel(request), [request])

  return {
    session,
    ptyId,
    paneKey,
    sourceTabId,
    terminalInput,
    shellStarting: session?.status === 'starting',
    createNewTerminal,
    createNewTerminalForShell,
    focusBrowser,
    onPtyGone,
    onRequestClose,
    newTerminalLabel: t('workspacePanel.newTerminal', 'New terminal'),
    terminalStartingLabel: t('workspacePanel.terminalStarting', 'Opening terminal…'),
    terminalFailedLabel: t(
      'workspacePanel.terminalFailed',
      'Could not open the workspace terminal.'
    ),
    panelTerminalLabel: t('workspacePanel.panelTerminal', 'Workspace terminal'),
    reusingTerminalLabel: t('workspacePanel.reusingTerminal', 'Using the current terminal')
  }
}

export type WorkspacePanelTerminalViewModel = ReturnType<typeof useWorkspacePanelTerminalViewModel>
