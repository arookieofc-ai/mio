// Each host account's Feishu/Lark apps as its host reports them, read on demand and shared by
// every Lark surface for that host (createConnectorHostState).
import { BOT_LARK_OFF, type ConnectorLarkState } from '../../../shared/connector-bot-lark-contract'
import { BOT_SLACK_DESKTOP_ERRORS } from '../../../shared/connector-bot-slack-contract'
import type { ExecutionHostId } from '../../../shared/execution-host/execution-host'
import { botLarkCalls } from './bot-connector-host-calls'
import { createConnectorHostState } from './connector-host-state'

/** `off`: the host has no Lark yet, so every Lark surface reads failed. */
export type BotLarkView =
  | { status: 'loading' }
  | { status: 'off' }
  | { status: 'ready'; lark: ConnectorLarkState }
  | { status: 'failed'; error: string }

async function askLark(hostId: ExecutionHostId): Promise<BotLarkView> {
  try {
    const result = await botLarkCalls(hostId).state()
    return result.ok
      ? { status: 'ready', lark: result.value }
      : result.error === BOT_LARK_OFF
        ? { status: 'off' }
        : { status: 'failed', error: result.error }
  } catch {
    return { status: 'failed', error: BOT_SLACK_DESKTOP_ERRORS.failed }
  }
}

/** Which apps are linked, as whom, and how their connections stand: what a setup changes. */
function appShape(current: BotLarkView): string | null {
  return current.status === 'ready'
    ? JSON.stringify(
        current.lark.apps.map((app) => [
          app.appId,
          app.botId,
          app.botName,
          app.tenantName,
          app.ownerOpenId,
          app.wsState,
          app.groupMsgStatus,
          app.pairingCode
        ])
      )
    : null
}

const lark = createConnectorHostState<BotLarkView>({
  loading: { status: 'loading' },
  ask: askLark,
  shape: appShape,
  returnUrl: () => null
})

export const refreshBotLark = lark.refresh
/** Follows the host's Lark until its apps change, e.g. while an owner pairs or an admin approves. */
export const awaitLarkChange = lark.awaitChange
export const useBotLarkRead = lark.useRead
export const useBotLark = lark.useView
export const useLarkAwait = lark.useAwait
