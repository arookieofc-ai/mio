import { isNonNullObject } from '../../shared/validation/is-record'
import { computerProviderUnavailableMessage } from './computer-provider-unavailable-message'
import { currentComputerProvider, shutdownComputerProviders } from './computer-provider-lifecycle'
import { RuntimeClientError } from './runtime-client-error'
import { ComputerTreeBaselines } from './computer-snapshot-tree-diff'
import type { ComputerProviderCapabilities } from '../../shared/computer/computer-use-runtime-types'
import { computerTypeTextTargetUnsupportedMessage } from '../../shared/computer/computer-use-type-text-target'

type SidecarRequest = {
  id: number
  method: string
  params?: Record<string, unknown>
}

// Handle IPC disconnect too: Windows SIGTERM does not run JavaScript signal handlers.
process.once('disconnect', shutdownComputerProviders)
process.once('SIGTERM', () => {
  shutdownComputerProviders()
  process.exit(0)
})
process.once('SIGINT', () => {
  shutdownComputerProviders()
  process.exit(130)
})
process.once('beforeExit', shutdownComputerProviders)

const treeBaselines = new ComputerTreeBaselines()

process.on('message', (message: unknown) => {
  void handleMessage(message)
})

async function handleMessage(message: unknown): Promise<void> {
  if (!isRequest(message)) {
    return
  }

  try {
    const result = await dispatch(message.method, message.params ?? {})
    process.send?.({ id: message.id, ok: true, result })
  } catch (error) {
    const mapped = errorToResponse(error)
    process.send?.({ id: message.id, ok: false, error: mapped })
  }
}

async function dispatch(method: string, params: Record<string, unknown>): Promise<unknown> {
  const provider = await currentComputerProvider()
  if (!provider) {
    throw new RuntimeClientError(
      'unsupported_capability',
      computerProviderUnavailableMessage(process.platform)
    )
  }

  switch (method) {
    case 'capabilities': {
      return withTreeDiffCapability(await provider.capabilities())
    }
    case 'listApps': {
      return await provider.listApps()
    }
    case 'launchApp': {
      return await provider.launchApp(params)
    }
    case 'listWindows': {
      return await provider.listWindows(params)
    }
    case 'getAppState': {
      return treeBaselines.apply(params, await provider.snapshot(params))
    }
    case 'click':
    case 'performSecondaryAction':
    case 'scroll':
    case 'drag':
    case 'typeText':
    case 'pressKey':
    case 'hotkey':
    case 'pasteText':
    case 'setValue': {
      if (method === 'typeText' && params.elementIndex !== undefined) {
        const unsupported = computerTypeTextTargetUnsupportedMessage(await provider.capabilities())
        if (unsupported) {
          throw new RuntimeClientError('unsupported_capability', unsupported)
        }
      }
      return treeBaselines.apply(params, await provider.action(method, params))
    }
    default:
      throw new RuntimeClientError(
        'invalid_argument',
        `unknown computer sidecar method '${method}'`
      )
  }
}

function withTreeDiffCapability(
  capabilities: ComputerProviderCapabilities
): ComputerProviderCapabilities {
  const { supports } = capabilities
  return {
    ...capabilities,
    supports: { ...supports, observation: { ...supports.observation, treeDiff: true } }
  }
}

function isRequest(message: unknown): message is SidecarRequest {
  return (
    isNonNullObject(message) &&
    typeof message.id === 'number' &&
    typeof message.method === 'string' &&
    (message.params === undefined || isNonNullObject(message.params))
  )
}

function errorToResponse(error: unknown): { code: string; message: string } {
  if (error instanceof Error && 'code' in error && typeof error.code === 'string') {
    return { code: error.code, message: error.message }
  }
  return {
    code: 'accessibility_error',
    message: error instanceof Error ? error.message : String(error)
  }
}
