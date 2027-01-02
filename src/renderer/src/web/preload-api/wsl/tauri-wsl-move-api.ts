import type { WslMoveApi } from '../../../../../shared/desktop-api/api/wsl/wsl-move-api'
import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import { emitWebWorkspaceSleep } from '../workspaces/web-workspace-sleep-notices'
import type { WslMoveUseLocallyResult } from '../../../../../shared/wsl-move/wsl-moved-project'
import { isRecord } from '../../../../../shared/validation/is-record'
import { requestLazyChunkRecoveryReload } from '@/app-shell/startup/lazy-chunk-recovery-reload'
import { isTauriNativeHost } from '../../tauri-native-host'
import { getBrowserPlatform } from '../web-storage'
import { callLocalWsl } from './tauri-wsl-local-env'
import { createWslStreamFanout } from './tauri-wsl-stream-fanout'
import { WSL_MOVE_SUBSCRIBE_METHOD, type WslMoveWireEvent } from './tauri-wsl-wire-types'

const MOVE_REPLY_BUDGET_MS = 600_000
const RECOVERY_REPLY_BUDGET_MS = 120_000

function isMoveEvent(value: unknown): value is WslMoveWireEvent {
  if (!isRecord(value)) {
    return false
  }
  switch (value.type) {
    case 'progress':
      return (
        isRecord(value.progress) &&
        typeof value.progress.distro === 'string' &&
        typeof value.progress.step === 'string'
      )
    case 'orchestrator':
      return (
        Array.isArray(value.records) &&
        value.records.every(
          (record) =>
            isRecord(record) && typeof record.distro === 'string' && isRecord(record.state)
        )
      )
    case 'sleptPanes':
      return typeof value.requestId === 'string'
    case 'sleep':
      return (
        isRecord(value.notice) &&
        typeof value.notice.worktreeId === 'string' &&
        typeof value.notice.projectMovePauseId === 'string' &&
        (value.notice.phase === 'started' || value.notice.phase === 'ended')
      )
    case 'pause': {
      const request = value.request
      return (
        isRecord(request) &&
        typeof request.requestId === 'string' &&
        (request.phase === 'release' ||
          (request.phase === 'prepare' && Array.isArray(request.worktreeIds)) ||
          (request.phase === 'persist' && Array.isArray(request.successfulWorktreeIds)))
      )
    }
    default:
      return false
  }
}

const wslMoveEvents = createWslStreamFanout(WSL_MOVE_SUBSCRIBE_METHOD, (value) =>
  isMoveEvent(value) ? value : null
)

export function createTauriWslPauseApi(): Pick<
  PreloadApi['ui'],
  'onProjectMovePause' | 'respondProjectMovePause'
> {
  if (!isTauriNativeHost() || getBrowserPlatform() !== 'win32') {
    return {}
  }
  return {
    onProjectMovePause: (listener, onDisconnect) => {
      const stopSleep = wslMoveEvents.subscribe('sleep', (event) =>
        emitWebWorkspaceSleep(event.notice)
      )
      const stopPause = wslMoveEvents.subscribe(
        'pause',
        (event) => listener(event.request),
        onDisconnect
      )
      return () => {
        stopPause()
        stopSleep()
        onDisconnect?.()
      }
    },
    respondProjectMovePause: (response) => {
      void callLocalWsl('wslMove.answerPause', response).catch((error: unknown) => {
        console.warn('[wsl-move] Could not deliver the pause response', error)
      })
    }
  }
}

/**
 * A released move brings the project's pre-move session back on disk; the
 * only safe reload backs up unsaved editors first, as the move dialog's does.
 */
async function reloadAfterRelease(
  released: Extract<WslMoveUseLocallyResult, { released: true }>
): Promise<void> {
  try {
    const { releaseWslMoveWebSessionFocus } =
      await import('@/lib/workspace/persistence/wsl-move-web-session-focus-actions')
    await releaseWslMoveWebSessionFocus(released)
  } catch (error) {
    console.warn('[wsl-move] Could not return the web session focus before reload:', error)
  }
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
    preview: (request) =>
      callLocalWsl('wslMove.preview', request, 30_000, RECOVERY_REPLY_BUDGET_MS),
    start: (request) => callLocalWsl('wslMove.start', request, 30_000, MOVE_REPLY_BUDGET_MS),
    listUnfinished: () => callLocalWsl('wslMove.listUnfinished'),
    isRunning: () => callLocalWsl('wslMove.isRunning'),
    cancel: (distro) => callLocalWsl('wslMove.cancel', { distro }),
    onProgress: (listener) =>
      wslMoveEvents.subscribe('progress', (event) => listener(event.progress)),
    listPendingRendererRewrites: () => callLocalWsl('wslMove.listPendingRendererRewrites'),
    recordStoreRewritten: (request) => callLocalWsl('wslMove.recordStoreRewritten', request),
    useProjectHereAgain: async (project) => {
      const result = await callLocalWsl<WslMoveUseLocallyResult>(
        'wslMove.useProjectHereAgain',
        project,
        30_000,
        RECOVERY_REPLY_BUDGET_MS
      )
      if (result.released) {
        await reloadAfterRelease(result)
      }
      return result
    },
    listOrchestrator: () => callLocalWsl('wslMove.listOrchestrator'),
    orchestratorUserAction: async (request) => {
      const result = await callLocalWsl<Awaited<ReturnType<WslMoveApi['orchestratorUserAction']>>>(
        'wslMove.orchestratorUserAction',
        request,
        30_000,
        MOVE_REPLY_BUDGET_MS
      )
      // A restore releases the moved projects here: same reload as a release.
      if (result?.release?.released) {
        await reloadAfterRelease(result.release)
      }
      return result
    },
    orchestratorProjectOpened: (distro) =>
      callLocalWsl('wslMove.orchestratorProjectOpened', { distro }),
    onOrchestratorStatus: (listener) =>
      wslMoveEvents.subscribe('orchestrator', (event) => listener(event.records)),
    onOrchestratorSleptPanesRequest: (listener) =>
      wslMoveEvents.subscribe('sleptPanes', (event) => listener(event.requestId)),
    answerOrchestratorSleptPanes: (requestId, sleptPanes) =>
      callLocalWsl('wslMove.answerOrchestratorSleptPanes', { requestId, sleptPanes })
  }
}
