import { hostAdminMethod, workspaceMethod } from '../method-by-permission'
import {
  checkRemoteServerUpdater,
  downloadRemoteServerUpdater,
  getRemoteServerUpdaterSnapshot,
  installRemoteServerUpdater
} from '../../../hosts/management/remote-server-updater'
import { UpdaterCheckParams } from '../../../../../shared/rpc-contract/updater/updater-params'

export const UPDATER_METHODS = [
  workspaceMethod('updater.getStatus', null, (_params, { runtime }) =>
    getRemoteServerUpdaterSnapshot(runtime.getRuntimeId())
  ),
  hostAdminMethod('updater.check', UpdaterCheckParams, (params, { runtime }) =>
    checkRemoteServerUpdater(runtime.getRuntimeId(), params)
  ),
  hostAdminMethod('updater.download', null, (_params, { runtime }) =>
    downloadRemoteServerUpdater(runtime.getRuntimeId())
  ),
  hostAdminMethod('updater.install', null, (_params, { runtime }) =>
    installRemoteServerUpdater(runtime.getRuntimeId())
  )
]
