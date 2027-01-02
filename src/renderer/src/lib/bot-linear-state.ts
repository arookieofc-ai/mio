// Each host account's Linear links as Mio Cloud reports them, read on demand and shared by every
// Linear surface for that host (createConnectorHostState).
import {
  BOT_LINEAR_OFF,
  type ConnectorLinearState
} from '../../../shared/connector-bot-linear-contract'
import { botLinearCalls } from './bot-connector-host-calls'
import { connectorReturnUrl } from './browser-return-watch'
import {
  createConnectorHostState,
  type ConnectorView,
  readConnectorView
} from './connector-host-state'

/** `off`: the cloud has no Linear yet, so every Linear surface reads "Coming soon". */
export type BotLinearView = ConnectorView<{ status: 'ready'; linear: ConnectorLinearState }>

/** Which workspaces are linked, as whom, and installed: what a link or an install changes. */
function linkShape(current: BotLinearView): string | null {
  return current.status === 'ready'
    ? JSON.stringify(
        current.linear.workspaces.map(({ workspaceId, userId, installed }) => [
          workspaceId,
          userId,
          installed
        ])
      )
    : null
}

const linear = createConnectorHostState<BotLinearView>({
  loading: { status: 'loading' },
  ask: (hostId) =>
    readConnectorView(
      () => botLinearCalls(hostId).state(),
      BOT_LINEAR_OFF,
      (state) => ({ status: 'ready', linear: state })
    ),
  shape: linkShape,
  returnUrl: (view) =>
    view.status === 'ready' ? connectorReturnUrl('linear', view.linear.installUrl) : null
})

export const refreshBotLinear = linear.refresh
/** Follows the host's Linear until its links or installs change, e.g. while an admin installs. */
export const awaitLinearChange = linear.awaitChange
export const useBotLinearRead = linear.useRead
export const useBotLinear = linear.useView
export const useLinearAwait = linear.useAwait
