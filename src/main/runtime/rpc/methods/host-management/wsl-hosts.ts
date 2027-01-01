import type {
  WslHostCapability,
  WslHostStatus
} from '../../../../../shared/remote-runtime/wsl-hosts/wsl-host-types'
import {
  WslDesktopPathParams,
  WslHostAddParams,
  WslHostConnectParams,
  WslHostFocusParams,
  WslHostIdParams,
  WslHostVisibleWorkParams
} from '../../../../../shared/rpc-contract/host-management/wsl-desktop-params'
import { wslBridgeOffline } from '../../../../wsl/host-lifecycle/wsl-bridge-offline-policy'
import { reverifyWslMappedDrive } from '../../../../wsl/filesystem/wsl-mapped-drive-verification'
import { assertWslUncPathRunning } from '../../../../wsl/filesystem/wsl-unc-access-gate'
import {
  wslHostsServing,
  wslHostsAcceptNewWork
} from '../../../../wsl/host-lifecycle/wsl-host-gate'
import {
  getWslHostService,
  onWslHostAddProgress
} from '../../../../wsl/host-lifecycle/wsl-host-service-instance'
import { desktopWslMoves } from '../../../../wsl/moves/desktop-wsl-moves'
import { hostAdminMethod } from '../method-by-permission'
import { defineStreamingMethod, type RpcContext } from '../../core'
import { requireWslDesktop, subscribeWslDesktop } from './wsl-desktop'

function service(context: RpcContext) {
  requireWslDesktop(context)
  const hosts = getWslHostService()
  if (!hosts || !wslHostsServing()) {
    throw new Error('WSL hosts are unavailable on this desktop.')
  }
  return hosts
}

function capability(context: RpcContext): WslHostCapability {
  requireWslDesktop(context)
  const hosts = getWslHostService()
  return {
    serverFiles: hosts?.hasServerFiles() ?? false,
    acceptsNewWork: !!hosts && wslHostsAcceptNewWork(),
    autoMovesBridgeProjects: desktopWslMoves(context.runtime)?.autoMovesEnabled() ?? false,
    bridgeOffline: wslBridgeOffline()
  }
}

export const WSL_HOST_METHODS = [
  hostAdminMethod('wslHosts.checkPath', WslDesktopPathParams, async ({ path }, context) => {
    requireWslDesktop(context)
    await reverifyWslMappedDrive(path)
    await assertWslUncPathRunning(path)
    return { allowed: true }
  }),
  hostAdminMethod('wslHosts.getCapability', null, (_, context) => capability(context)),
  hostAdminMethod('wslHosts.getStatuses', null, (_, context) => service(context).getStatuses()),
  hostAdminMethod('wslHosts.listDistros', null, async (_, context) => {
    const distros = await service(context).listDistros()
    const moves = desktopWslMoves(context.runtime)
    return distros.map((distro) => ({
      ...distro,
      autoMoveAfterAdd: moves?.orchestrator.canAutoMoveAfterAdd(distro.name) ?? false
    }))
  }),
  hostAdminMethod('wslHosts.add', WslHostAddParams, async (params, context) => {
    const result = await service(context).add(params)
    if (result.ok) {
      await desktopWslMoves(context.runtime)?.hostAddedByUser(params.distro)
    }
    return result
  }),
  hostAdminMethod('wslHosts.remove', WslHostIdParams, async ({ environmentId }, context) => {
    const hosts = service(context)
    const record = await hosts.recordForEnvironment(environmentId)
    if (record) {
      await desktopWslMoves(context.runtime)?.orchestrator.releasedByUser(record.distro, 'removed')
    }
    return hosts.remove(environmentId)
  }),
  hostAdminMethod(
    'wslHosts.connect',
    WslHostConnectParams,
    ({ environmentId, intent, withdrawPendingRemoval }, context) =>
      service(context).connect(environmentId, {
        intent,
        withdrawPendingRemoval: withdrawPendingRemoval ?? true
      })
  ),
  hostAdminMethod('wslHosts.focusHost', WslHostFocusParams, ({ environmentId }, context) =>
    service(context).focusHost(environmentId)
  ),
  hostAdminMethod(
    'wslHosts.setVisibleWork',
    WslHostVisibleWorkParams,
    ({ environmentIds }, context) => service(context).setVisibleWork(environmentIds)
  ),
  defineStreamingMethod({
    name: 'wslHosts.subscribe',
    permission: 'host-admin',
    params: null,
    handler: async (_, context, emit) => {
      const hosts = service(context)
      subscribeWslDesktop(context, 'wslHosts', () => {
        let previous = new Map<string, WslHostStatus>()
        const publishStatuses = () => {
          const next = new Map<string, WslHostStatus>()
          for (const status of hosts.getStatuses()) {
            next.set(status.environmentId, status)
            if (status !== previous.get(status.environmentId)) {
              emit({ type: 'status', status })
            }
          }
          previous = next
        }
        const publishCapability = () =>
          emit({ type: 'capability', capability: capability(context) })
        publishCapability()
        publishStatuses()
        const stopStatus = hosts.onStatusesChanged(publishStatuses)
        const stopProgress = onWslHostAddProgress((progress) =>
          emit({ type: 'progress', progress })
        )
        const stopSettings = context.runtime.requireStore().onSettingsChanged?.((updates) => {
          if (updates.experimentalWslHosts !== undefined) {
            publishCapability()
          }
        })
        return () => {
          stopStatus()
          stopProgress()
          stopSettings?.()
        }
      })
    }
  })
]
