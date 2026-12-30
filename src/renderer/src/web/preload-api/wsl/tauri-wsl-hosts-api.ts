import type { WslHostsPreloadApi } from '../../../../../shared/desktop-api/api/wsl/wsl-hosts-api'
import type { WslHostCapability } from '../../../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import { isRecord } from '../../../../../shared/validation/is-record'
import { callRuntimeResult } from '../../runtime/client/web-runtime-calls'
import { isTauriNativeHost } from '../../tauri-native-host'
import { getBrowserPlatform } from '../web-storage'
import { requireTauriLocalEnvironment } from './tauri-wsl-local-env'
import { createWslStreamFanout } from './tauri-wsl-stream-fanout'
import { WSL_HOSTS_SUBSCRIBE_METHOD, type WslHostsWireEvent } from './tauri-wsl-wire-types'

const ADD_REPLY_BUDGET_MS = 300_000
const CONNECT_REPLY_BUDGET_MS = 120_000

function isHostEvent(value: unknown): value is WslHostsWireEvent {
  if (!isRecord(value)) {
    return false
  }
  switch (value.type) {
    case 'status':
      return (
        isRecord(value.status) &&
        typeof value.status.environmentId === 'string' &&
        typeof value.status.distro === 'string' &&
        typeof value.status.state === 'string' &&
        (value.status.detail === null || typeof value.status.detail === 'string')
      )
    case 'capability':
      return isRecord(value.capability) && typeof value.capability.serverFiles === 'boolean'
    case 'progress':
      return (
        isRecord(value.progress) &&
        typeof value.progress.distro === 'string' &&
        (value.progress.detail === null || typeof value.progress.detail === 'string')
      )
    default:
      return false
  }
}

const wslHostsEvents = createWslStreamFanout(WSL_HOSTS_SUBSCRIBE_METHOD, (value) =>
  isHostEvent(value) ? value : null
)

/**
 * WSL hosts exist only behind the local Windows desktop's miod; other
 * platforms and the paired web fallback keep the namespace absent.
 */
export function createTauriWslHostsApi(): WslHostsPreloadApi | undefined {
  if (!isTauriNativeHost() || getBrowserPlatform() !== 'win32') {
    return undefined
  }
  return {
    getCapability: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult<WslHostCapability>('wslHosts.getCapability')
    },
    onCapabilityChanged: (callback) =>
      wslHostsEvents.subscribe('capability', (event) => callback(event.capability)),
    listDistros: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.listDistros')
    },
    add: (args) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.add', args, 30_000, ADD_REPLY_BUDGET_MS)
    },
    onAddProgress: (callback) =>
      wslHostsEvents.subscribe('progress', (event) => callback(event.progress)),
    remove: ({ environmentId }) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.remove', { environmentId })
    },
    connect: (args) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.connect', args, 30_000, CONNECT_REPLY_BUDGET_MS)
    },
    getStatuses: () => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.getStatuses')
    },
    onStatusChanged: (callback) =>
      wslHostsEvents.subscribe('status', (event) => callback(event.status)),
    setVisibleWork: ({ environmentIds }) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.setVisibleWork', { environmentIds })
    },
    focusHost: ({ environmentId }) => {
      requireTauriLocalEnvironment()
      return callRuntimeResult('wslHosts.focusHost', { environmentId })
    }
  }
}
