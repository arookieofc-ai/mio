import type { ProjectMovePauseRequest } from '../../../../../shared/project/move/project-move-pause'
import type { WorkspaceSleepNotice } from '../../../../../shared/workspace/lifecycle/workspace-sleep'
import type { WslMoveOrchestratorRecord } from '../../../../../shared/wsl-move/wsl-move-orchestrator-types'
import type {
  WslHostAddProgress,
  WslHostCapability,
  WslHostStatus
} from '../../../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import type { WslMoveProgressEvent } from '../../../../../shared/wsl-move/wsl-move-driver-types'

export const WSL_HOSTS_SUBSCRIBE_METHOD = 'wslHosts.subscribe'
export const WSL_MOVE_SUBSCRIBE_METHOD = 'wslMove.subscribe'

export type WslHostsWireEvent =
  | { type: 'status'; status: WslHostStatus }
  | { type: 'capability'; capability: WslHostCapability }
  | { type: 'progress'; progress: WslHostAddProgress }

export type WslMoveWireEvent =
  | { type: 'progress'; progress: WslMoveProgressEvent }
  | { type: 'orchestrator'; records: WslMoveOrchestratorRecord[] }
  | { type: 'sleptPanes'; requestId: string }
  | { type: 'pause'; request: ProjectMovePauseRequest }
  | { type: 'sleep'; notice: WorkspaceSleepNotice }
