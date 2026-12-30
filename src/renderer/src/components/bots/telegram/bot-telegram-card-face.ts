import type { IntegrationCardStatusTone } from '@/components/integrations/presentation/integration-card-shell'
import { translate } from '@/i18n/i18n'
import type { BotTelegramView } from '@/lib/bot-telegram-state'
import {
  normalizeTelegramUsername,
  type ConnectorTelegramBotStatus
} from '../../../../../shared/connector-bot-telegram-contract'
import type { BotTelegramLink } from '../../../../../shared/bot-types'
import { botTelegramErrorMessage } from './bot-telegram-copy'

export type TelegramCardFace = {
  description: string
  status: { label: string; tone: IntegrationCardStatusTone } | null
  next: 'retry' | 'finish' | null
  identity: string | null
  pendingClaim: boolean
}

/** One Telegram bot's row words: what it is connected as, and the one thing to do next. */
export function telegramCardFace(
  view: BotTelegramView,
  telegramBot: BotTelegramLink,
  hostName: string | null
): TelegramCardFace {
  const handle = `@${normalizeTelegramUsername(telegramBot.botUsername)}`
  if (view.status === 'loading') {
    return {
      description: translate('bots.telegram.setup.checking', 'Checking Telegram…'),
      status: {
        label: translate('settings.bots.telegramStatus.connecting', 'Connecting'),
        tone: 'attention'
      },
      next: null,
      identity: handle,
      pendingClaim: false
    }
  }
  if (view.status !== 'ready') {
    return {
      description:
        view.status === 'failed'
          ? botTelegramErrorMessage(view.error, hostName)
          : translate('bots.telegram.connection.none', 'Not in Telegram yet.'),
      status: {
        label: translate('settings.bots.telegramStatus.unknown', 'Can’t check'),
        tone: 'neutral'
      },
      next: 'retry',
      identity: handle,
      pendingClaim: false
    }
  }
  const live = view.telegram.bots.find(
    (candidate) => candidate.telegramBotId === telegramBot.telegramBotId
  )
  if (!live) {
    return {
      description: translate('bots.telegram.connection.notConnectedHere', 'Not connected here.'),
      status: {
        label: translate('settings.bots.telegramStatus.notConnected', 'Not connected'),
        tone: 'attention'
      },
      next: 'finish',
      identity: handle,
      pendingClaim: false
    }
  }
  return telegramLiveFace(live, handle)
}

function telegramLiveFace(live: ConnectorTelegramBotStatus, handle: string): TelegramCardFace {
  const identity = `@${normalizeTelegramUsername(live.botUsername)}`
  if (!live.ownerTelegramUserId) {
    return {
      description: translate(
        'bots.telegram.connection.waitingOwner',
        'Waiting for its owner to send the pairing code in a direct message to {{handle}}.',
        { handle }
      ),
      status: {
        label: translate('settings.bots.telegramStatus.waitingOwner', 'Waiting for owner'),
        tone: 'attention'
      },
      next: 'finish',
      identity,
      pendingClaim: true
    }
  }
  if (
    live.pollState === 'conflict' ||
    live.pollState === 'auth_error' ||
    live.pollState === 'failed'
  ) {
    return {
      description: translate(
        'bots.telegram.connection.problem',
        'Telegram is not delivering to {{handle}} right now.',
        { handle }
      ),
      status: {
        label: translate('settings.bots.telegramStatus.problem', 'Problem'),
        tone: 'attention'
      },
      next: 'retry',
      identity,
      pendingClaim: false
    }
  }
  return {
    description: translate('bots.telegram.connection.connectedAs', 'Connected as {{handle}}', {
      handle: identity
    }),
    status: {
      label: translate('settings.bots.telegramStatus.connected', 'Connected'),
      tone: 'connected'
    },
    next: null,
    identity,
    pendingClaim: false
  }
}
