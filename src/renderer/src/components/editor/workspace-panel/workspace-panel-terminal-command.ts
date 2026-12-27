import { resolveWorktreeOperationRouteForHost } from '@/lib/workspace/ownership/worktree-operation-route'
import { startStoppedWslHostForUserAct } from '@/runtime/hosts/wsl/wsl-host-user-start'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { toRuntimeTerminalWorktreeSelector } from '@/runtime/rpc/targets/runtime-worktree-selector'
import { useAppStore } from '@/store'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import type { AppState } from '@/store/types'
import { parseExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import {
  parseRemoteRuntimePtyId,
  toRemoteRuntimePtyId
} from '../../../../../shared/remote-runtime/remote-runtime-pty-id'
import type { RuntimeTerminalCreate } from '../../../../../shared/terminal/runtime/runtime-terminal-create-contract'
import { parseWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import type { WorkspacePanelRequest } from './workspace-panel-state'

export type WorkspacePanelTerminalCommandResult = {
  ptyId: string
  paneKey: string
}

export type WorkspacePanelTerminalCloseTarget = {
  ptyId: string
  sourceTabId?: string
}

export function resolveWorkspacePanelTerminalCwd(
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

function resolveWorkspacePanelRuntimeEnvironmentId(
  state: AppState,
  request: Pick<WorkspacePanelRequest, 'worktreeId' | 'hostId'>
): string | null {
  const parsedHost = parseExecutionHostId(request.hostId)
  return parsedHost?.kind === 'runtime'
    ? parsedHost.environmentId
    : (resolveWorktreeOperationRouteForHost(state, request.worktreeId, request.hostId)
        ?.runtimeEnvironmentId ?? null)
}

export async function createWorkspacePanelTerminal(
  request: WorkspacePanelRequest,
  shellOverride?: string
): Promise<WorkspacePanelTerminalCommandResult> {
  const state = useAppStore.getState()
  const parsedHost = parseExecutionHostId(request.hostId)
  const environmentId = resolveWorkspacePanelRuntimeEnvironmentId(state, request)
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
        suppressSessionTab: true,
        ...(shellOverride ? { shell: shellOverride } : {})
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
  const cwd = resolveWorkspacePanelTerminalCwd(state, request)
  const spawned = await window.api.pty.spawn({
    cols: 80,
    rows: 24,
    ...(cwd ? { cwd } : {}),
    worktreeId: request.worktreeId,
    initiallyHidden: true,
    ...(shellOverride ? { shellOverride } : {}),
    ...(parsedHost?.kind === 'ssh' ? { connectionId: parsedHost.targetId } : {})
  })
  return { ptyId: spawned.id, paneKey: '' }
}

export async function closeWorkspacePanelTerminal(
  request: WorkspacePanelRequest,
  session: WorkspacePanelTerminalCloseTarget
): Promise<void> {
  if (session.sourceTabId) {
    return
  }
  const remote = parseRemoteRuntimePtyId(session.ptyId)
  if (!remote) {
    await window.api.pty.kill(session.ptyId)
    return
  }
  const environmentId =
    remote.environmentId ??
    resolveWorkspacePanelRuntimeEnvironmentId(useAppStore.getState(), request)
  if (!environmentId) {
    return
  }
  await callRuntimeRpc(
    { kind: 'environment', environmentId },
    'terminal.close',
    { terminal: remote.handle },
    { expectedEnvironmentPairingRevision: request.pairingRevision }
  )
}
