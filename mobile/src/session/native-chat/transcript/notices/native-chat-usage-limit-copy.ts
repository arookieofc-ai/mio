import type { AgentSessionUsageLimit } from '../../../../../../src/shared/agent-session/failures/agent-session-usage-limit'
import type { NativeChatUsageLimitAutoContinueKind } from '../../../../../../src/shared/native-chat/transcript/continuation/native-chat-usage-limit-auto-continue'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { mobileUsageLimitClock } from '../../../../bots/mobile-usage-limit-copy'

function usageLimitResetClock(resetsAt: number, locale: string): string {
  return mobileUsageLimitClock(resetsAt, Date.now(), locale)
}

/** The card's headline; the reset time and what Mio will do sit on its status line. */
export function nativeChatUsageLimitText(
  limit: AgentSessionUsageLimit | undefined,
  agentName: string | null | undefined,
  t: Translate
): string {
  const agent = agentName || t('chat.usageLimit.theAgent', 'The agent')
  const windows = {
    session: t('chat.usageLimit.windowSession', 'session'),
    weekly: t('chat.usageLimit.windowWeekly', 'weekly'),
    weeklyModel: t('chat.usageLimit.windowWeeklyModel', 'weekly model'),
    credits: t('chat.usageLimit.windowCredits', 'extra usage')
  }
  return limit?.window
    ? t('chat.usageLimit.reachedNamed', '{{agent}} hit its {{window}} limit.', {
        agent,
        window: windows[limit.window]
      })
    : t('chat.usageLimit.reached', '{{agent}} hit its usage limit.', { agent })
}

/** The card's sentence once the limit has reset. */
export function nativeChatUsageLimitHasReset(
  limit: AgentSessionUsageLimit | undefined,
  agentName: string | null | undefined,
  t: Translate
): string {
  const agent = agentName || t('chat.usageLimit.theAgent', 'The agent')
  const say = (): string => {
    switch (limit?.window) {
      case 'session':
        return t('chat.usageLimit.sessionHasReset', "{{agent}}'s session limit has reset", {
          agent
        })
      case 'weekly':
        return t('chat.usageLimit.weeklyHasReset', "{{agent}}'s weekly limit has reset", { agent })
      case 'weeklyModel':
        return t(
          'chat.usageLimit.weeklyModelHasReset',
          "{{agent}}'s weekly model limit has reset",
          {
            agent
          }
        )
      case 'credits':
        return t('chat.usageLimit.creditsHasReset', "{{agent}}'s extra usage limit has reset", {
          agent
        })
      case undefined:
        return t('chat.usageLimit.limitHasReset', "{{agent}}'s limit has reset", { agent })
    }
  }
  // iOS can't balance lines: keep the last word from standing alone.
  return say().replace(/ (?=\S+$)/, '\u00A0')
}

/** One status line: when the limit resets, then what Mio will do about it. */
export function nativeChatUsageLimitStatusText(
  status: {
    resetsAt: number | undefined
    resetPassed: boolean
    hasReset?: boolean
    autoContinue: Exclude<NativeChatUsageLimitAutoContinueKind, 'off'> | null
  },
  t: Translate,
  locale: string
): string {
  const { resetsAt, resetPassed, hasReset = false, autoContinue } = status
  const parts = [
    resetsAt === undefined || hasReset
      ? null
      : resetPassed
        ? t('chat.usageLimit.statusResetAt', 'Reset at {{time}}', {
            time: usageLimitResetClock(resetsAt, locale)
          })
        : t('chat.usageLimit.statusResetsAt', 'Resets at {{time}}', {
            time: usageLimitResetClock(resetsAt, locale)
          }),
    autoContinue === 'scheduled'
      ? resetPassed
        ? t('chat.usageLimit.statusContinuesShortly', 'Mio continues shortly')
        : t('chat.usageLimit.statusContinuesThen', 'Mio continues then')
      : autoContinue === 'cancelled'
        ? t('chat.usageLimit.statusWontContinue', "Mio won't continue automatically")
        : null
  ]
  return parts.filter((part) => part !== null).join(' · ')
}
