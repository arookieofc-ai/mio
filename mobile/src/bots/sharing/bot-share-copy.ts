// The desktop's share words on the phone: refusals, flag labels and the safety check's summary.
import {
  botShareErrorCopy,
  type BotShareErrorCode
} from '../../../../src/shared/bots/bot-share-errors'
import { translate, type Translate } from '../../i18n/mobile-i18n'
import { botShareErrorCode } from './bot-share-operations'

export {
  botShareCheckSummary,
  botShareFlagLabel,
  botShareFlagWhere
} from '../../../../src/shared/bots/bot-share-flag-copy'

function copyFor(code: BotShareErrorCode): string {
  return botShareErrorCopy(code, translate, true)
}

export function botShareErrorMessage(cause: unknown): string {
  const code = botShareErrorCode(cause)
  if (code) {
    return copyFor(code)
  }
  if (cause instanceof Error && cause.message === 'bot_name_taken') {
    return translate('bots.settings.nameTaken', 'Another bot already has that name.')
  }
  // Unlike the desktop, the phone has no log to read: the computer's own reason is shown.
  return cause instanceof Error && cause.message
    ? cause.message
    : translate('bots.errors.generic', 'Something went wrong. Try again.')
}

export function botShareLines(count: number, t: Translate): string {
  return count === 1
    ? t('bots.share.oneLine', '1 line')
    : t('bots.share.lines', '{{count}} lines', { count })
}

/** "Nov 9", or with `time` "Nov 9, 3:12 PM": when a link was made or last changed. */
export function botShareDate(iso: string | null, intlLocale: string, time = false): string {
  const date = iso ? new Date(iso) : null
  return date && !Number.isNaN(date.getTime())
    ? new Intl.DateTimeFormat(intlLocale, {
        month: 'short',
        day: 'numeric',
        ...(time ? { hour: 'numeric', minute: '2-digit' } : {})
      }).format(date)
    : ''
}

/** A link without its scheme, as the desktop shows it. */
export function botShareUrlText(url: string): string {
  return url.replace(/^https:\/\//, '')
}
