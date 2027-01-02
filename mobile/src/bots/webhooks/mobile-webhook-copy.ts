// The desktop's words for a hook (webhook-copy.ts, webhook-call-copy.ts, webhook-filter-text.tsx), under the phone's keys.
import type {
  WebhookFilters,
  WebhookWhere
} from '../../../../src/shared/connector-webhook-contract'
import { WEBHOOK_ERROR_CODES } from '../../../../src/shared/rpc-contract/webhooks-params'
import type { Translate } from '../../i18n/mobile-i18n'
import { commentRelativeTime } from '../../source-control/review/pull-request/comments/pr-comment-relative-time'
import type { PhoneWebhook } from './mobile-webhook-operations'
import { webhookHostLine, webhookResultsTo } from '../../../../src/shared/bots/webhook-copy'

export {
  webhookCallLine,
  webhookChecks,
  webhookHostLine,
  webhookResultsTo
} from '../../../../src/shared/bots/webhook-copy'

export type WebhookErrorCode = (typeof WEBHOOK_ERROR_CODES)[number] | 'failed'

/** A refused webhooks.* reply in the host's codes, or null when no reply came back. A host without
 *  the methods needs an update. */
export function webhookReplyErrorCode(code: string | null): WebhookErrorCode {
  if (code === 'method_not_found') {
    return 'host_needs_update'
  }
  return WEBHOOK_ERROR_CODES.find((known) => known === code) ?? 'failed'
}

/** "5m ago", in the words the chat card uses for its last call. */
export function webhookAgo(at: number, now: number, t: Translate): string {
  return commentRelativeTime(new Date(at).toISOString(), now, t)
}

export function webhookStarts(hook: PhoneWebhook, t: Translate): string {
  return t('bots.webhooks.startsAutomation', '“{{automation}}” · {{results}}', {
    automation: hook.automationName,
    results: webhookResultsTo(hook.resultsTo, t)
  })
}

function whereWords(where: WebhookWhere, t: Translate, intlLocale: string): string {
  const values = new Intl.ListFormat(intlLocale, { type: 'disjunction' }).format(where.values ?? [])
  switch (where.op) {
    case '=':
    case 'in':
      return t('bots.webhooks.where.is', 'is {{values}}', { values })
    case '!=':
      return t('bots.webhooks.where.isNot', 'isn’t {{values}}', { values })
    case 'contains':
      return t('bots.webhooks.where.contains', 'contains {{values}}', { values })
    case 'exists':
      return t('bots.webhooks.where.exists', 'is present')
    case '!exists':
      return t('bots.webhooks.where.missing', 'is missing')
  }
}

/** "level is error or fatal, and project is web", or "Every call". */
export function webhookOnlyWhen(filters: WebhookFilters, t: Translate, intlLocale: string): string {
  const clauses = (filters.where ?? []).map(
    (where) => `${where.path} ${whereWords(where, t, intlLocale)}`
  )
  if (filters.textContains) {
    clauses.push(
      t('bots.webhooks.where.text', 'the body contains “{{text}}”', { text: filters.textContains })
    )
  }
  if (filters.subject) {
    clauses.push(
      t('bots.webhooks.where.subject', 'it’s about {{subject}}', { subject: filters.subject })
    )
  }
  return clauses.length > 0
    ? clauses.join(t('bots.webhooks.where.and', ', and '))
    : t('bots.webhooks.everyCall', 'Every call')
}

/** The bot's computer is too old for its hooks; the page shows the update notice for it. */
export function webhookHostNeedsUpdate(host: PhoneWebhook['host'] | WebhookErrorCode): boolean {
  return host === 'host_needs_update'
}

export function webhookErrorMessage(
  code: WebhookErrorCode,
  botName: string,
  t: Translate,
  /** The shared update line (useHostUpdateToast) naming the bot's computer, or the server it runs on. */
  hostUpdateLine: string
): string {
  switch (code) {
    case 'webhook_not_found':
      return t('bots.webhooks.errors.notFound', 'This webhook was deleted.')
    case 'webhooks_unavailable':
      return t('bots.webhooks.errors.unavailable', 'Webhooks aren’t available right now.')
    case 'host_offline':
      return webhookHostLine(code, botName, t) ?? ''
    case 'host_needs_update':
      return hostUpdateLine
    case 'failed':
      return t('bots.errors.generic', 'Something went wrong. Try again.')
  }
}
