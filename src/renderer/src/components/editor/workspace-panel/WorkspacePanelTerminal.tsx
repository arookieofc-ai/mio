import { useCallback, useEffect, useState } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { SquareTerminal } from 'lucide-react'
import { resolveDashboardCardTerminalInput } from '@/components/dashboard/snapshot/dashboard-card-terminal-input'
import { readDashboardClientHost } from '@/components/dashboard/snapshot/dashboard-client-host'
import { AgentTerminalPreview } from '@/components/dashboard/terminal-preview/AgentTerminalPreview'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { resolveWorktreeOperationRouteForHost } from '@/lib/workspace/ownership/worktree-operation-route'
import { startStoppedWslHostForUserAct } from '@/runtime/hosts/wsl/wsl-host-user-start'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeTerminalWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useAppStore } from '@/store'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import type { AppState } from '@/store/types'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { toRemoteRuntimePtyId } from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { RuntimeTerminalCreate } from '../../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import {
  isWorkspacePanelCurrent,
  hideWorkspacePanel,
  type WorkspacePanelRequest
} from './workspace-panel-state'

type PanelTerminal =
  | { status: 'starting' | 'failed' }
  | { status: 'created'; ptyId: string; paneKey: string }

const usePanelTerminals = create<{ sessions: Record<string, PanelTerminal> }>(() => ({
  sessions: {}
}))

function setSession(key: string, session: PanelTerminal) {
  usePanelTerminals.setState(({ sessions }) => ({ sessions: { ...sessions, [key]: session } }))
}

function clearSession(key: string, ptyId: string) {
  usePanelTerminals.setState(({ sessions }) => {
    const current = sessions[key]
    if (current?.status !== 'created' || current.ptyId !== ptyId) {
      return { sessions }
    }
    const next = { ...sessions }
    delete next[key]
    return { sessions: next }
  })
}

function resolvePanelCwd(
  state: Pick<AppState, 'getKnownWorktreeById' | 'folderWorkspaces'>,
  request: Pick<WorkspacePanelRequest, 'worktreeId' | 'hostId'>
): string {
  const scope = parseWorkspaceKey(request.worktreeId)
  if (scope?.type === 'folder') {
    const folder = selectFolderWorkspaces(state).find(
      (entry) => entry.id === scope.folderWorkspaceId
    )
    return folder?.folderPath ?? ''
  }
  return state.getKnownWorktreeById(request.worktreeId, request.hostId)?.path ?? ''
}

async function createPanelTerminal(
  request: WorkspacePanelRequest
): Promise<{ ptyId: string; paneKey: string }> {
  const state = useAppStore.getState()
  const parsedHost = parseExecutionHostId(request.hostId)
  const environmentId =
    parsedHost?.kind === 'runtime'
      ? parsedHost.environmentId
      : (resolveWorktreeOperationRouteForHost(state, request.worktreeId, request.hostId)
          ?.runtimeEnvironmentId ?? null)
  if (environmentId) {
    if (!(await startStoppedWslHostForUserAct(environmentId))) {
      throw new Error('wsl_host_stopped')
    }
    const { terminal } = await callRuntimeRpc<{ terminal: RuntimeTerminalCreate }>(
      { kind: 'environment', environmentId },
      'terminal.create',
      {
        worktree: toRuntimeTerminalWorktreeSelector(request.worktreeId),
        presentation: 'background',
        activate: false,
        suppressSessionTab: true
      },
      {
        expectedEnvironmentPairingRevision: request.pairingRevision,
        wake: true
      }
    )
    return {
      ptyId: toRemoteRuntimePtyId(terminal.handle, environmentId),
      paneKey: terminal.paneKey ?? ''
    }
  }
  const cwd = resolvePanelCwd(state, request)
  const spawned = await window.api.pty.spawn({
    cols: 80,
    rows: 24,
    ...(cwd ? { cwd } : {}),
    worktreeId: request.worktreeId,
    initiallyHidden: true,
    ...(parsedHost?.kind === 'ssh' ? { connectionId: parsedHost.targetId } : {})
  })
  return { ptyId: spawned.id, paneKey: '' }
}

export default function WorkspacePanelTerminal({ request }: { request: WorkspacePanelRequest }) {
  const t = useTranslate()
  const key = JSON.stringify([request.worktreeId, request.hostId, request.pairingRevision])
  const [clientHost] = useState(readDashboardClientHost)
  const session = usePanelTerminals((s) => s.sessions[key])
  const ptyId = session?.status === 'created' ? session.ptyId : undefined
  const paneKey = session?.status === 'created' ? session.paneKey : ''
  const terminalInput = useAppStore(
    useShallow((s) => {
      if (!ptyId) {
        return null
      }
      return resolveDashboardCardTerminalInput(s, {
        ptyId,
        paneKey,
        worktreeId: request.worktreeId,
        cwd: resolvePanelCwd(s, request),
        shellOverride: undefined,
        launchAgent: undefined,
        clientPlatform: clientHost.platform,
        userAgent: clientHost.userAgent,
        osRelease: clientHost.osRelease
      })
    })
  )

  const start = useCallback(() => {
    if (!isWorkspacePanelCurrent(request)) {
      return
    }
    if (usePanelTerminals.getState().sessions[key]?.status === 'starting') {
      return
    }
    setSession(key, { status: 'starting' })
    void createPanelTerminal(request).then(
      (created) => {
        setSession(key, { status: 'created', ...created })
      },
      () => {
        setSession(key, { status: 'failed' })
      }
    )
  }, [key, request])

  useEffect(() => {
    if (!session) {
      start()
    }
  }, [session, start])

  if (ptyId) {
    return (
      <AgentTerminalPreview
        key={ptyId}
        ptyId={ptyId}
        terminalInput={terminalInput}
        answersQueries
        className="h-full min-h-0 flex-1"
        linkSource={{
          worktreeId: request.worktreeId,
          executionHostId: request.hostId,
          tabId: '',
          ptyId
        }}
        onPtyGone={() => clearSession(key, ptyId)}
        onRequestClose={() => hideWorkspacePanel(request)}
      />
    )
  }

  const starting = session?.status === 'starting'
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-2">
      {session?.status === 'failed' && (
        <p role="alert" className="text-sm text-destructive">
          {t('workspacePanel.terminalFailed', 'Could not open the workspace terminal.')}
        </p>
      )}
      <Button size="sm" variant="outline" disabled={starting} onClick={start}>
        <SquareTerminal />
        {starting
          ? t('workspacePanel.terminalStarting', 'Opening terminal…')
          : t('workspacePanel.newTerminal', 'New terminal')}
      </Button>
    </div>
  )
}
