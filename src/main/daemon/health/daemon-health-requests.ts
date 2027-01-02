import { readCurrentProcessMacSystemResolverHealth } from '../../network/macos-system-resolver-health'
import { getMacosFullDiskAccessStatus } from '../../macos-permissions/macos-full-disk-access-status'
import { ptySpawnHealthPlatformCoverage } from './daemon-health-identity'
import { checkDaemonAsyncIo } from './daemon-async-io-probe'
import type { DaemonFileLog } from '../observability/daemon-file-log'

type HealthProbe<Type extends string> = {
  id: string
  type: Type
}

export type PingRequest = HealthProbe<'ping'>
export type SystemResolverHealthRequest = HealthProbe<'systemResolverHealth'>
export type PtySpawnHealthRequest = HealthProbe<'ptySpawnHealth'>
export type AsyncIoHealthRequest = HealthProbe<'asyncIoHealth'>
export type FullDiskAccessStatusRequest = HealthProbe<'fullDiskAccessStatus'>

export type HealthRequest =
  | PingRequest
  | SystemResolverHealthRequest
  | PtySpawnHealthRequest
  | AsyncIoHealthRequest
  | FullDiskAccessStatusRequest

export class DaemonHealthRequests {
  private asyncIoStalled = false

  constructor(
    private readonly ptySpawnHealthCheck: () => Promise<void>,
    private readonly log: Pick<DaemonFileLog, 'log'>
  ) {}

  async handle(request: HealthRequest): Promise<unknown> {
    switch (request.type) {
      case 'ping':
        return { pong: true }
      case 'systemResolverHealth':
        return { health: await readCurrentProcessMacSystemResolverHealth() }
      case 'fullDiskAccessStatus':
        return { status: await getMacosFullDiskAccessStatus() }
      case 'ptySpawnHealth':
        await this.ptySpawnHealthCheck()
        return { healthy: true, coverage: ptySpawnHealthPlatformCoverage() }
      case 'asyncIoHealth': {
        const health = await checkDaemonAsyncIo()
        const stalled = health.state === 'stalled'
        if (stalled !== this.asyncIoStalled) {
          this.asyncIoStalled = stalled
          this.log.log(stalled ? 'async-io-stalled' : 'async-io-recovered', {
            pendingMs: health.pendingMs
          })
        }
        return health
      }
    }
  }
}
