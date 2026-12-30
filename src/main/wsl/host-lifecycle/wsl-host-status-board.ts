import { clearRuntimeEnvironmentContactLoss } from '../../ipc/runtime-environments/status/runtime-environment-contact-loss'
import type { WslHostDeploymentRecord } from '../../../shared/remote-runtime/host-store/wsl-host-deployment-store'
import type { WslHostServiceDependencies } from './wsl-host-connector-contract'
import { wslDistroHolderKey } from '../discovery/wsl-distro-holder-record'
import { saveWslHostConnection, toWslHostStatus } from './wsl-host-connection-record'
import type { WslMiodConnection } from '../miod/wsl-miod-connection-types'
import type { WslMiodConnectionStatus } from '../miod/wsl-miod-connection-status'
/** The WSL host statuses the UI reads, published as each changes, and who hears every change. */
import type { WslHostStatus } from '../../../shared/remote-runtime/wsl-hosts/wsl-host-types'

export class WslHostStatusBoard {
  private readonly statuses = new Map<string, WslHostStatus>()
  private readonly listeners = new Set<() => void>()

  readonly connectionChanges = new Map<string, object>()
  readonly readyGenerations = new Map<string, number>()
  readonly parked = new Set<string>()

  constructor(
    private readonly deps: WslHostServiceDependencies,
    private readonly recordForDistro: (distro: string) => Promise<WslHostDeploymentRecord | null>,
    private readonly noteState: (environmentId: string, state: WslHostStatus['state']) => void
  ) {}

  async handleConnectionChange(
    distro: string,
    connection: WslMiodConnection | null,
    status: WslMiodConnectionStatus
  ): Promise<void> {
    const key = wslDistroHolderKey(distro)
    const change = {}
    this.connectionChanges.set(key, change)
    if (status.state === 'ready') {
      this.readyGenerations.set(key, (this.readyGenerations.get(key) ?? 0) + 1)
    }
    const current = () => this.connectionChanges.get(key) === change
    const record = await this.recordForDistro(distro)
    if (!record || !current()) {
      // An Add's connect has no host yet; its dialog alone hears what the connect waits for.
      return this.deps.publishAddProgress?.(distro, status)
    }
    await saveWslHostConnection(this.deps, record, { get: () => connection })
    if (!current()) {
      return
    }
    if (status.state === 'distro-stopped') {
      this.parked.add(record.environmentId)
    } else if (status.state === 'ready' || status.state === 'idle') {
      // Idle (a restarted distro with nothing visible) runs; like an idle stop, it parks nothing.
      this.parked.delete(record.environmentId)
    }
    this.setStatus(record, status, connection)
    if (status.state === 'ready' && connection) {
      this.deps.ready(record.environmentId, record.distro)
    }
  }

  setStatus(
    record: WslHostDeploymentRecord,
    status: WslMiodConnectionStatus,
    connection: WslMiodConnection | null = null
  ): void {
    if (status.state === 'distro-stopped') {
      this.connectionChanges.delete(wslDistroHolderKey(record.distro))
    }
    if (status.state === 'ready') {
      const key = wslDistroHolderKey(record.distro)
      this.readyGenerations.set(key, (this.readyGenerations.get(key) ?? 0) + 1)
    }
    this.set(toWslHostStatus(record, status, connection))
  }

  get(environmentId: string): WslHostStatus | undefined {
    return this.statuses.get(environmentId)
  }

  list(): WslHostStatus[] {
    return [...this.statuses.values()]
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  set(status: WslHostStatus): void {
    if (status.state === 'ready' && this.get(status.environmentId)?.state !== 'ready') {
      clearRuntimeEnvironmentContactLoss(status.environmentId)
    }
    this.noteState(status.environmentId, status.state)
    this.statuses.set(status.environmentId, status)
    this.deps.publish(status)
    this.notify()
  }

  delete(environmentId: string): void {
    this.statuses.delete(environmentId)
    this.notify()
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener()
    }
  }
}
