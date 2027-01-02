import { workspaceMethod } from '../method-by-permission'
import {
  WorkspacePortKillHostParams,
  WorkspacePortKillParams,
  WorkspacePortProbePageParams,
  WorkspacePortRegisterLocalhostLabelParams,
  WorkspacePortScanHostParams,
  WorkspacePortScanParams
} from '../../../../../shared/rpc-contract/workspaces/workspace-ports-params'
import { probeWorkspacePortPage } from '../../../../ports/workspace-port-page-probe'
import { localhostWorktreeLabelProxy } from '../../../../ports/workspace-labels/localhost-worktree-label-proxy'

export const WORKSPACE_PORT_METHODS = [
  workspaceMethod('workspacePorts.scan', WorkspacePortScanParams, async (params, { runtime }) =>
    runtime.scanWorkspacePorts(params.repoId)
  ),
  workspaceMethod('workspacePorts.kill', WorkspacePortKillParams, async (params, { runtime }) =>
    runtime.killWorkspacePort({
      repoId: params.repoId,
      pid: params.pid,
      port: params.port
    })
  ),
  workspaceMethod('workspacePorts.probePage', WorkspacePortProbePageParams, async (params) =>
    probeWorkspacePortPage(params)
  ),
  workspaceMethod(
    'workspacePorts.scanHost',
    WorkspacePortScanHostParams,
    async (params, { runtime }) => runtime.scanWorkspacePortsOnHost(params.worktree)
  ),
  workspaceMethod(
    'workspacePorts.killHost',
    WorkspacePortKillHostParams,
    async (params, { runtime }) =>
      runtime.killWorkspacePortOnHost({
        worktree: params.worktree,
        executionHostId: params.executionHostId,
        pid: params.pid,
        port: params.port
      })
  ),
  workspaceMethod(
    'workspacePorts.registerLocalhostLabel',
    WorkspacePortRegisterLocalhostLabelParams,
    async (params) => localhostWorktreeLabelProxy.registerRoute(params)
  )
]
