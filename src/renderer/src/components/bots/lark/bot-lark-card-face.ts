import type { IntegrationCardStatusTone } from '@/components/integrations/presentation/integration-card-shell'
import { translate } from '@/i18n/i18n'
import type { BotLarkView } from '@/lib/bot-lark-state'
import type { ConnectorLarkAppStatus } from '../../../../../shared/connector-bot-lark-contract'
import type { BotLarkLink } from '../../../../../shared/bot-types'
import { botLarkErrorMessage } from './bot-lark-copy'

export type LarkCardFace = {
  description: string
  status: { label: string; tone: IntegrationCardStatusTone } | null
  next: 'retry' | 'finish' | 'check' | null
  identity: string | null
  pendingPairing: boolean
}

/** One Feishu/Lark app's row words: what it is connected as, and the one thing to do next. */
export function larkCardFace(
  view: BotLarkView,
  app: BotLarkLink,
  hostName: string | null
): LarkCardFace {
  const name = app.botName ?? app.tenantName ?? app.appId
  const identity = app.botName ?? null
  if (view.status === 'loading') {
    return {
      description: translate('bots.lark.setup.checking', 'Checking Feishu/Lark…'),
      status: {
        label: translate('settings.bots.larkStatus.connecting', 'Connecting'),
        tone: 'attention'
      },
      next: null,
      identity,
      pendingPairing: false
    }
  }
  if (view.status !== 'ready') {
    return {
      description:
        view.status === 'failed'
          ? botLarkErrorMessage(view.error, hostName)
          : translate('bots.lark.connection.none', 'Not in Feishu/Lark yet.'),
      status: {
        label: translate('settings.bots.larkStatus.unknown', 'Can’t check'),
        tone: 'neutral'
      },
      next: 'retry',
      identity,
      pendingPairing: false
    }
  }
  const live = view.lark.apps.find((candidate) => candidate.appId === app.appId)
  if (!live) {
    return {
      description: translate('bots.lark.connection.notConnectedHere', 'Not connected here.'),
      status: {
        label: translate('settings.bots.larkStatus.notConnected', 'Not connected'),
        tone: 'attention'
      },
      next: 'finish',
      identity,
      pendingPairing: false
    }
  }
  return larkLiveFace(live, name)
}

function larkLiveFace(live: ConnectorLarkAppStatus, name: string): LarkCardFace {
  const identity = live.botName ?? name
  if (live.pairingCode) {
    return {
      description: translate(
        'bots.lark.connection.waitingOwner',
        'Waiting for its owner to send the pairing code in a direct message.'
      ),
      status: {
        label: translate('settings.bots.larkStatus.waitingOwner', 'Waiting for owner'),
        tone: 'attention'
      },
      next: 'finish',
      identity,
      pendingPairing: true
    }
  }
  if (live.groupMsgStatus === 'pending_admin') {
    return {
      description: translate(
        'bots.lark.connection.waitingApproval',
        'Waiting for an admin to approve this app in the Developer Console.'
      ),
      status: {
        label: translate('settings.bots.larkStatus.waitingApproval', 'Waiting for approval'),
        tone: 'attention'
      },
      next: 'check',
      identity,
      pendingPairing: false
    }
  }
  if (live.wsState === 'failed') {
    return {
      description: translate(
        'bots.lark.connection.notConnected',
        'Feishu/Lark refused this app’s credentials. Reconnect it with a fresh App Secret.'
      ),
      status: {
        label: translate('settings.bots.larkStatus.notConnected', 'Not connected'),
        tone: 'attention'
      },
      next: 'check',
      identity,
      pendingPairing: false
    }
  }
  if (live.wsState === 'disconnected') {
    return {
      description: translate('bots.lark.connection.reconnecting', 'Not connected right now.'),
      status: {
        label: translate('settings.bots.larkStatus.notConnected', 'Not connected'),
        tone: 'attention'
      },
      next: 'check',
      identity,
      pendingPairing: false
    }
  }
  return {
    description: translate('bots.lark.connection.connectedAs', 'Connected as {{name}}', {
      name: identity
    }),
    status:
      live.tenantName || live.ownerName
        ? {
            label: translate('settings.bots.larkStatus.connected', 'Connected'),
            tone: 'connected'
          }
        : null,
    next: null,
    identity,
    pendingPairing: false
  }
}
