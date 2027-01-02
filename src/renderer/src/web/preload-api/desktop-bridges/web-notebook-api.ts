import type { PreloadApi } from '../../../../../shared/desktop-api/api-types'
import type {
  CreateVenvResult,
  KernelFrameEvent,
  KernelStartResult,
  PythonEnvironment,
  PythonEnvironments
} from '../../../../../shared/editor/notebooks/notebook-kernel-types'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { requireActiveEnvironmentOrNull } from '../../runtime/client/web-runtime-session'
import { subscribeRuntimeEnvironment } from '../../../runtime/rpc/environment-revisions/runtime-environment-pairing-refresh'

function isKernelFrameEvent(value: unknown): value is KernelFrameEvent {
  return Boolean(
    value &&
    typeof value === 'object' &&
    'filePath' in value &&
    typeof value.filePath === 'string' &&
    'frame' in value &&
    value.frame &&
    typeof value.frame === 'object'
  )
}

export function createWebNotebookApi(): PreloadApi['notebook'] {
  const frameListeners = new Set<(event: KernelFrameEvent) => void>()
  let subscription: { unsubscribe: () => void } | null = null
  let subscribing = false

  const stopIfIdle = (): void => {
    if (frameListeners.size === 0 && subscription) {
      const current = subscription
      subscription = null
      current.unsubscribe()
    }
  }

  const ensureSubscription = (): void => {
    if (
      subscription ||
      subscribing ||
      frameListeners.size === 0 ||
      !requireActiveEnvironmentOrNull()
    ) {
      return
    }
    subscribing = true
    void subscribeRuntimeEnvironment(
      { selector: 'active', method: 'notebook.subscribeFrames', params: null, timeoutMs: 15_000 },
      {
        onResponse: (response) => {
          if (!response.ok || !response.result || typeof response.result !== 'object') {
            return
          }
          const result = response.result
          if (
            'type' in result &&
            result.type === 'frame' &&
            'event' in result &&
            isKernelFrameEvent(result.event)
          ) {
            for (const listener of frameListeners) {
              listener(result.event)
            }
          }
        },
        onClose: () => {
          subscription = null
          if (frameListeners.size > 0) {
            setTimeout(ensureSubscription, 1_000)
          }
        },
        onError: () => {
          subscription = null
        }
      }
    )
      .then((handle) => {
        if (frameListeners.size === 0) {
          handle.unsubscribe()
          return
        }
        subscription = handle
      })
      .catch(() => {})
      .finally(() => {
        subscribing = false
      })
  }

  return {
    listPythonEnvironments: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<PythonEnvironments>(
            'notebook.listPythonEnvironments',
            args,
            30_000
          ).catch(() => ({ workspace: [], path: [] }))
        : Promise.resolve({ workspace: [], path: [] }),
    describePython: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<PythonEnvironment | null>(
            'notebook.describePython',
            args,
            10_000
          ).catch(() => null)
        : Promise.resolve(null),
    startKernel: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<KernelStartResult>('notebook.startKernel', args, 30_000)
        : Promise.resolve({ status: 'failed', detail: 'Local runtime is not connected.' }),
    installIpykernel: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<{ ok: boolean; detail: string }>(
            'notebook.installIpykernel',
            args,
            180_000
          )
        : Promise.resolve({ ok: false, detail: 'Local runtime is not connected.' }),
    createVenv: (args) =>
      requireActiveEnvironmentOrNull()
        ? callRuntimeResult<CreateVenvResult>('notebook.createVenv', args, 180_000)
        : Promise.resolve({ ok: false, detail: 'Local runtime is not connected.' }),
    execute: async (args) => {
      if (!requireActiveEnvironmentOrNull()) {
        return
      }
      await callRuntimeResult('notebook.execute', args, 30_000)
    },
    interrupt: async (args) => {
      if (!requireActiveEnvironmentOrNull()) {
        return
      }
      await callRuntimeResult('notebook.interrupt', args, 10_000).catch(() => {})
    },
    shutdownKernel: async (args) => {
      if (!requireActiveEnvironmentOrNull()) {
        return
      }
      await callRuntimeResult('notebook.shutdownKernel', args, 10_000).catch(() => {})
    },
    onKernelFrame: (callback) => {
      frameListeners.add(callback)
      ensureSubscription()
      return () => {
        frameListeners.delete(callback)
        stopIfIdle()
      }
    }
  }
}
