// The desktop's Feishu/Lark and Telegram row words (bot-lark-card-face, bot-telegram-card-face), read-only
// on the phone: what the link is connected as and the one thing to do next, which stays on the desktop.
import type { Translate } from '../../i18n/mobile-i18n'
import type { BotLarkLink, BotTelegramLink } from '../../../../src/shared/bot-types'
import {
  BOT_LARK_OFF,
  type ConnectorLarkAppStatus
} from '../../../../src/shared/connector-bot-lark-contract'
import {
  BOT_TELEGRAM_OFF,
  normalizeTelegramUsername,
  type ConnectorTelegramBotStatus
} from '../../../../src/shared/connector-bot-telegram-contract'
import { HOST_OFFLINE } from './bot-slack-operations'
import type { PhoneLarkView, PhoneTelegramView } from './use-phone-connector-account'

export type LarkTelegramRowFace = {
  description: string
  /** A status the owner acts on, else null; `attention` when it waits on them. */
  status: { label: string; attention: boolean } | null
  /** `retry`: the read failed, not the link — never the owner's to fix on the phone. */
  next: 'retry' | 'finish' | 'check' | null
}

/** Host-level read failures both services share; anything else reads as a generic error. */
function linkErrorMessage(
  code: string,
  service: 'Feishu/Lark' | 'Telegram',
  hostName: string,
  t: Translate
): string {
  switch (code) {
    case HOST_OFFLINE:
      return t('bots.items.write.offline', '{{host}} is offline.', { host: hostName })
    case 'signed_out':
      return t(
        'bots.host.errors.signedOut',
        'Sign {{host}} in to Mio Cloud to connect {{service}}.',
        { host: hostName, service }
      )
    case 'account_changed':
      return t('bots.host.errors.accountChanged', '{{host}}’s Mio sign-in changed. Start again.', {
        host: hostName
      })
    case BOT_LARK_OFF:
    case BOT_TELEGRAM_OFF:
    default:
      return t('bots.errors.generic', 'Something went wrong. Try again.')
  }
}

function readFailedFace(
  error: string,
  service: 'Feishu/Lark' | 'Telegram',
  hostName: string,
  t: Translate
): LarkTelegramRowFace {
  if (error === 'signed_out') {
    return {
      description: t('bots.cloudSignIn.paused', 'Paused while signed out'),
      status: { label: t('bots.cloudSignIn.needsSignIn', 'Needs sign-in'), attention: false },
      next: null
    }
  }
  return {
    description: linkErrorMessage(error, service, hostName, t),
    status: { label: t('settings.bots.slackStatus.unknown', 'Can’t check'), attention: false },
    next: 'retry'
  }
}

export function larkRowFace(
  view: PhoneLarkView,
  app: BotLarkLink,
  hostName: string,
  t: Translate
): LarkTelegramRowFace {
  const name = app.botName ?? app.tenantName ?? app.appId
  if (view.status === 'loading') {
    return {
      description: t('bots.lark.setup.checking', 'Checking Feishu/Lark…'),
      status: null,
      next: null
    }
  }
  if (view.status === 'failed') {
    return readFailedFace(view.error, 'Feishu/Lark', hostName, t)
  }
  const live = view.value.apps.find((candidate) => candidate.appId === app.appId)
  if (!live) {
    return {
      description: t('bots.lark.connection.notConnectedHere', 'Not connected here.'),
      status: {
        label: t('settings.bots.larkStatus.notConnected', 'Not connected'),
        attention: true
      },
      next: 'finish'
    }
  }
  return larkLiveFace(live, name, t)
}

function larkLiveFace(
  live: ConnectorLarkAppStatus,
  name: string,
  t: Translate
): LarkTelegramRowFace {
  const identity = live.botName ?? name
  if (live.pairingCode) {
    return {
      description: t(
        'bots.lark.connection.waitingOwner',
        'Waiting for its owner to send the pairing code in a direct message.'
      ),
      status: {
        label: t('settings.bots.larkStatus.waitingOwner', 'Waiting for owner'),
        attention: true
      },
      next: 'finish'
    }
  }
  if (live.groupMsgStatus === 'pending_admin') {
    return {
      description: t(
        'bots.lark.connection.waitingApproval',
        'Waiting for an admin to approve this app in the Developer Console.'
      ),
      status: {
        label: t('settings.bots.larkStatus.waitingApproval', 'Waiting for approval'),
        attention: true
      },
      next: 'check'
    }
  }
  if (live.wsState === 'failed') {
    return {
      description: t(
        'bots.lark.connection.notConnected',
        'Feishu/Lark refused this app’s credentials. Reconnect it with a fresh App Secret.'
      ),
      status: {
        label: t('settings.bots.larkStatus.notConnected', 'Not connected'),
        attention: true
      },
      next: 'check'
    }
  }
  if (live.wsState === 'disconnected') {
    return {
      description: t('bots.lark.connection.reconnecting', 'Not connected right now.'),
      status: {
        label: t('settings.bots.larkStatus.notConnected', 'Not connected'),
        attention: true
      },
      next: 'check'
    }
  }
  return {
    description: t('bots.lark.connection.connectedAs', 'Connected as {{name}}', {
      name: identity
    }),
    status:
      live.tenantName || live.ownerName
        ? {
            label: t('settings.bots.larkStatus.connected', 'Connected'),
            attention: false
          }
        : null,
    next: null
  }
}

export function telegramRowFace(
  view: PhoneTelegramView,
  telegramBot: BotTelegramLink,
  hostName: string,
  t: Translate
): LarkTelegramRowFace {
  const handle = `@${normalizeTelegramUsername(telegramBot.botUsername)}`
  if (view.status === 'loading') {
    return {
      description: t('bots.telegram.setup.checking', 'Checking Telegram…'),
      status: null,
      next: null
    }
  }
  if (view.status === 'failed') {
    return readFailedFace(view.error, 'Telegram', hostName, t)
  }
  const live = view.value.bots.find(
    (candidate) => candidate.telegramBotId === telegramBot.telegramBotId
  )
  if (!live) {
    return {
      description: t('bots.telegram.connection.notConnectedHere', 'Not connected here.'),
      status: {
        label: t('settings.bots.telegramStatus.notConnected', 'Not connected'),
        attention: true
      },
      next: 'finish'
    }
  }
  return telegramLiveFace(live, handle, t)
}

function telegramLiveFace(
  live: ConnectorTelegramBotStatus,
  handle: string,
  t: Translate
): LarkTelegramRowFace {
  const identity = `@${normalizeTelegramUsername(live.botUsername)}`
  if (!live.ownerTelegramUserId) {
    return {
      description: t(
        'bots.telegram.connection.waitingOwner',
        'Waiting for its owner to send the pairing code in a direct message to {{handle}}.',
        { handle }
      ),
      status: {
        label: t('settings.bots.telegramStatus.waitingOwner', 'Waiting for owner'),
        attention: true
      },
      next: 'finish'
    }
  }
  if (
    live.pollState === 'conflict' ||
    live.pollState === 'auth_error' ||
    live.pollState === 'failed'
  ) {
    return {
      description: t(
        'bots.telegram.connection.problem',
        'Telegram is not delivering to {{handle}} right now.',
        { handle }
      ),
      status: {
        label: t('settings.bots.telegramStatus.problem', 'Problem'),
        attention: true
      },
      next: 'check'
    }
  }
  return {
    description: t('bots.telegram.connection.connectedAs', 'Connected as {{handle}}', {
      handle: identity
    }),
    status: {
      label: t('settings.bots.telegramStatus.connected', 'Connected'),
      attention: false
    },
    next: null
  }
}
