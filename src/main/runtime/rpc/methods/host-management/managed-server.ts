import {
  ManagedServerRecover,
  ManagedServerSelector,
  ManagedServerUpdate
} from '../../../../../shared/rpc-contract/host-management/managed-server-params'
import {
  getManagedServerActions,
  type ManagedServerActions
} from '../../../hosts/management/managed-server-actions-registry'
import { hostAdminMethod, workspaceMethod } from '../method-by-permission'

// Only desktop main registers actions; report absence like an older host's method_not_found.
function actions(): ManagedServerActions {
  const registered = getManagedServerActions()
  if (!registered) {
    throw new Error('managed_server_unavailable')
  }
  return registered
}

export const MANAGED_SERVER_METHODS = [
  workspaceMethod('managedServer.status', ManagedServerSelector, ({ selector }) =>
    actions().status(selector)
  ),
  hostAdminMethod(
    'managedServer.update',
    ManagedServerUpdate,
    ({ selector, force, endInProcessTerminals }) =>
      actions().update(selector, force === true, undefined, endInProcessTerminals === true)
  ),
  hostAdminMethod('managedServer.rollback', ManagedServerSelector, ({ selector }) =>
    actions().rollback(selector)
  ),
  hostAdminMethod(
    'managedServer.recover',
    ManagedServerRecover,
    ({ selector, acceptChangedState }) => actions().recover(selector, acceptChangedState === true)
  ),
  hostAdminMethod('managedServer.stop', ManagedServerSelector, ({ selector }) =>
    actions().stop(selector)
  ),
  hostAdminMethod('managedServer.cancelStop', ManagedServerSelector, ({ selector }) =>
    actions().cancelStop(selector)
  ),
  // Use a separate method: older desktops would strip a flag and decommission instead.
  hostAdminMethod('managedServer.forget', ManagedServerSelector, ({ selector }) =>
    actions().forget(selector)
  )
] as const
