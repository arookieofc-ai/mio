import type { WslMoveApi } from '../../../../../shared/desktop-api/api/wsl/wsl-move-api'
import type {
  WslMoveOrchestratorRecord,
  WslMoveOrchestratorUserAction
} from '../../../../../shared/wsl-move/wsl-move-orchestrator-types'
import type { WslMoveProgressEvent } from '../../../../../shared/wsl-move/wsl-move-driver-types'
import type { WslMoveUseLocallyResult } from '../../../../../shared/wsl-move/wsl-moved-project'
import { isRecord } from '../../../../../shared/validation/is-record'
import { requestLazyChunkRecoveryReload } from '@/app-shell/startup/lazy-chunk-recovery-reload'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { isTauriNativeHost } from '../../tauri-native-host'
import { getBrowserPlatform } from '../web-storage'
import { requireTauriLocalEnvironment } from './tauri-wsl-local-env'
import { createWslStreamFanout } from './tauri-wsl-stream-fanout'
import { WSL_MOVE_SUBSCRIBE_METHOD, type WslMoveWireEvent } from './tauri-wsl-wire-types'

const MOVE_REPLY_BUDGET_MS = 600_000
const RECOVERY_REPLY_BUDGET_MS = 120_000

function parseWslMoveWireEvent(value: unknown): WslMoveWireEvent | null {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return null
  }
  if (value.type === 'progress' && isRecord(value.progress)) {
    return {
      type: 'progress',
      progress: value.progress as unknown as WslMoveProgressEvent
    }
  }
  if (value.type === 'orchestrator' && Array.isArray(value.records)) {
    return {
      type: 'orchestrator',
      records: value.records as unknown as WslMoveOrchestratorRecord[]
    }
  }
  if (value.type === 'sleptPanes' && typeof value.requestId === 'string') {
    return { type: 'sleptPanes', requestId: value.requestId }
  }
  return null
}

const wslMoveEvents = createWslStreamFanout(WSL_MOVE_SUBSCRIBE_METHOD, parseWslMoveWireEvent)

/**
 * A released move brings the project's pre-move session back on disk; the
 * only safe reload backs up unsaved editors first, as the move dialog's does.
 */
async function reloadAfterRelease(): Promise<void> {
  await requestLazyChunkRecoveryReload(window)
}

/**
 * Same platform gate as wslHosts: moves are owned by the local Windows miod.
 * Other platforms keep the safe web stub.
 */
export function createTauriWslMoveApi(): WslMoveApi | undefined {
  if (!isTauriNativeHost() || getBrowserPlatform() !== 'win32') {
    return undefined
  }
  return {
    preview: (request) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.preview', request, 30_000, RECOVERY_REPLY_BUDGET_MS)
    },
    start: (request) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.start', request, 30_000, MOVE_REPLY_BUDGET_MS)
    },
    listUnfinished: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.listUnfinished')
    },
    isRunning: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.isRunning')
    },
    cancel: (distro) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.cancel', { distro })
    },
    onProgress: (listener) =>
      wslMoveEvents.subscribe('progress', (event) => listener(event.progress)),
    listPendingRendererRewrites: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.listPendingRendererRewrites')
    },
    recordStoreRewritten: (request) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.recordStoreRewritten', request)
    },
    useProjectHereAgain: async (project) => {
      requireTauriLocalEnvironment()
      const result = await callRuntimeResult<WslMoveUseLocallyResult>(
        'wslMove.useProjectHereAgain',
        project,
        30_000,
        RECOVERY_REPLY_BUDGET_MS
      )
      if (result.released) {
        await reloadAfterRelease()
      }
      return result
    },
    listOrchestrator: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.listOrchestrator')
    },
    orchestratorUserAction: async (request: {
      distro: string
      action: WslMoveOrchestratorUserAction
      unsavedWorkspaceIds?: string[]
    }) => {
      requireTauriLocalEnvironment()
      const result = await callRuntimeResult<{
        record: WslMoveOrchestratorRecord
        release?: WslMoveUseLocallyResult
      } | null>('wslMove.orchestratorUserAction', request, 30_000, MOVE_REPLY_BUDGET_MS)
      // A restore releases the moved projects here: same reload as a release.
      if (result?.release?.released) {
        await reloadAfterRelease()
      }
      return result
    },
    orchestratorProjectOpened: (distro) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.orchestratorProjectOpened', { distro })
    },
    onOrchestratorStatus: (listener) =>
      wslMoveEvents.subscribe('orchestrator', (event) => listener(event.records)),
    onOrchestratorSleptPanesRequest: (listener) =>
      wslMoveEvents.subscribe('sleptPanes', (event) => listener(event.requestId)),
    answerOrchestratorSleptPanes: (requestId, sleptPanes) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslMove.answerOrchestratorSleptPanes', {
        requestId,
        sleptPanes
      })
    }
  }
}
