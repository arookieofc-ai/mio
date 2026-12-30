import { translate } from '@/i18n/i18n'
import type { Bot } from '../../../../../shared/bot-types'
import { HOW_TO_ASK_ESCAPED } from '../BotHowToAsk'
import { hostSetupErrorMessage } from '../bot-host-copy'

export function botLarkErrorMessage(code: string, hostName: string | null): string {
  const onHost = hostSetupErrorMessage(code, 'Feishu/Lark', hostName)
  if (onHost) {
    return onHost
  }
  switch (code) {
    case 'lark_off':
    case 'telegram_off':
      return translate('bots.errors.generic', 'Something went wrong. Try again.')
    case 'bot_not_found':
      return translate(
        'bots.lark.errors.botNotFound',
        'This bot is no longer here. Close this and try again.'
      )
    case 'app_not_found':
      return translate('bots.lark.errors.appNotFound', 'That app is no longer connected here.')
    case 'app_already_linked':
      return translate('bots.lark.errors.appAlreadyLinked', 'Another bot already uses this app.')
    case 'app_id_mismatch':
      return translate(
        'bots.lark.errors.appIdMismatch',
        'Enter the App ID of the app you are reconnecting.'
      )
    case 'region_mismatch':
      return translate(
        'bots.lark.errors.regionMismatch',
        'Choose the region this app was created in.'
      )
    case 'invalid_credentials':
      return translate(
        'bots.lark.errors.invalidCredentials',
        'Feishu/Lark refused the App ID or App Secret. Check them and try again.'
      )
    case 'platform_policy':
      return translate(
        'bots.lark.errors.platformPolicy',
        'Feishu/Lark refused this setup. Try again.'
      )
    case 'bot_feature_disabled':
      return translate(
        'bots.lark.errors.featureDisabled',
        'This bot cannot use Feishu/Lark here yet.'
      )
    case 'network_error':
      return translate(
        'bots.lark.errors.network',
        'Could not reach Feishu/Lark. Check your connection and try again.'
      )
    case 'api_refused':
      return translate('bots.lark.errors.apiRefused', 'Feishu/Lark refused this setup. Try again.')
    default:
      return translate('bots.errors.generic', 'Something went wrong. Try again.')
  }
}

export function larkHowToAsk(bot: Pick<Bot, 'name'>): string {
  return translate(
    'bots.lark.howToAsk',
    'Mention <code>@{{name}}</code> in a group, or send it a direct message.',
    { name: bot.name, ...HOW_TO_ASK_ESCAPED }
  )
}
