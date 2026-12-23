import { translate } from '@/i18n/i18n'
import type { Bot } from '../../../../../shared/bot-types'
import { HOW_TO_ASK_ESCAPED } from '../BotHowToAsk'
import { hostSetupErrorMessage } from '../bot-host-copy'

export function botTelegramErrorMessage(code: string, hostName: string | null): string {
  const onHost = hostSetupErrorMessage(code, 'Telegram', hostName)
  if (onHost) {
    return onHost
  }
  switch (code) {
    case 'unauthorized':
      return translate(
        'bots.telegram.errors.tokenRejected',
        'Telegram refused this token. Copy a new one from @BotFather and try again.'
      )
    case 'conflict':
      return translate(
        'bots.telegram.errors.tokenInUse',
        'This bot already delivers messages somewhere else. Remove its webhook or use another bot.'
      )
    case 'connect_failed':
      return translate(
        'bots.telegram.errors.connectFailed',
        'Could not connect this bot. Try again.'
      )
    case 'not_connected':
      return translate(
        'bots.telegram.errors.notConnected',
        'This Telegram bot is no longer connected here.'
      )
    case 'telegram_link_limit':
      return translate(
        'bots.telegram.errors.linkLimit',
        'This bot already has as many Telegram bots as it can. Remove one first.'
      )
    case 'bot_not_found':
      return translate(
        'bots.telegram.errors.botNotFound',
        'This bot is no longer here. Close this and try again.'
      )
    case 'telegram_off':
      return translate('bots.errors.generic', 'Something went wrong. Try again.')
    default:
      return translate('bots.errors.generic', 'Something went wrong. Try again.')
  }
}

export function telegramHowToAsk(bot: Pick<Bot, 'name'>): string {
  return translate(
    'bots.telegram.howToAsk',
    'Mention <code>@{{name}}</code> in a group, or send it a direct message.',
    { name: bot.name, ...HOW_TO_ASK_ESCAPED }
  )
}
