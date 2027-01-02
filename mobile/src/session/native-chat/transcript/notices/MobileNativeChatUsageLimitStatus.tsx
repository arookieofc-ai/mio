import { useContext, type ReactNode } from 'react'
import { Text, View } from 'react-native'
import { ArrowLeftRight, Check, Gauge, Play } from 'lucide-react-native'
import { readWholeAgentSessionFailureFact } from '../../../../../../src/shared/agent-session/failures/agent-session-failure'
import type { NativeChatTextBlock } from '../../../../../../src/shared/native-chat/native-chat-types'
import { feedback, spacing, typography } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { useMobileColors } from '../../../../theme/use-mobile-color-scheme'
import { intlLocaleFor } from '../../../../i18n/ui-intl-locale'
import { useMobileTranslation, useMobileUiLocale } from '../../../../i18n/use-mobile-translation'
import { INLINE_TEXT_SELECTION } from '../../../../platform/text-selection/inline-text-selection'
import { MobileNativeChatNoticePill } from './MobileNativeChatNoticePill'
import { scaledType } from '../messages/mobile-native-chat-message-styles'
import {
  nativeChatUsageLimitHasReset,
  nativeChatUsageLimitStatusText
} from './native-chat-usage-limit-copy'
import { useLimitTimes } from '../../status/use-mobile-native-chat-usage-limit'
import { MobileNativeChatNoticeContext } from './mobile-native-chat-notice-context'
import { MobileNativeChatEventRow } from '../messages/MobileNativeChatEventRow'

/** A usage stop is a pause, not an error: one quiet line, its reset and actions under it. */
export function MobileNativeChatUsageLimitRow({
  notice,
  text,
  agentName,
  fontScale,
  onLongPress,
  details
}: {
  notice: NativeChatTextBlock
  text: string
  agentName?: string | null
  fontScale: number
  onLongPress?: () => void
  details: ReactNode
}): React.JSX.Element {
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const { usageLimit } = useContext(MobileNativeChatNoticeContext)
  const failure = readWholeAgentSessionFailureFact(notice.failure)
  const limit = failure?.kind === 'usageLimitReached' ? failure.usageLimit : undefined
  const actions =
    failure?.kind === 'usageLimitReached' &&
    notice.usageLimitTurnItemId !== undefined &&
    usageLimit?.turnItemId === notice.usageLimitTurnItemId
      ? usageLimit
      : null
  const { hasReset } = useLimitTimes(actions, limit?.resetsAt)
  const headline = hasReset ? nativeChatUsageLimitHasReset(limit, agentName, t) : text
  const Icon = hasReset ? Check : Gauge
  return (
    <MobileNativeChatEventRow
      icon={<Icon size={14} color={colors.textMuted} strokeWidth={2} />}
      label={headline}
      fontScale={fontScale}
      onLongPress={onLongPress}
      wordsLines={0}
      subtitle={<MobileNativeChatUsageLimitStatus notice={notice} fontScale={fontScale} />}
      details={details}
    >
      {headline}
    </MobileNativeChatEventRow>
  )
}

/** Under a usage-limit headline: the reset and Mio's plan on one line, then the actions. */
export function MobileNativeChatUsageLimitStatus({
  notice,
  fontScale
}: {
  notice: NativeChatTextBlock
  fontScale: number
}): React.JSX.Element | null {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const locale = intlLocaleFor(useMobileUiLocale())
  const { usageLimit, openAccounts, openAntigravityAccounts } = useContext(
    MobileNativeChatNoticeContext
  )
  const failure = readWholeAgentSessionFailureFact(notice.failure)
  const resetsAt = failure?.kind === 'usageLimitReached' ? failure.usageLimit?.resetsAt : undefined
  const actions =
    failure?.kind === 'usageLimitReached' &&
    notice.usageLimitTurnItemId !== undefined &&
    usageLimit?.turnItemId === notice.usageLimitTurnItemId
      ? usageLimit
      : null
  const { resetPassed, shownAt, shownPassed, hasReset } = useLimitTimes(actions, resetsAt)
  if (failure?.kind !== 'usageLimitReached') {
    return null
  }
  // Draw the row's actions once, with the host's answer for this cut, rather than adding them late.
  if (actions && actions.canSwitchAccount === undefined) {
    return null
  }
  const status = nativeChatUsageLimitStatusText(
    {
      resetsAt: shownAt,
      resetPassed: shownPassed,
      hasReset,
      autoContinue: actions?.autoContinue ?? null
    },
    t,
    locale
  )
  const switchAccount = actions?.antigravityAccounts
    ? (openAntigravityAccounts ?? null)
    : actions?.canSwitchAccount
      ? (openAccounts ?? null)
      : null
  const continueNow = actions && resetPassed ? actions.continueNow : null
  if (!status && !switchAccount && !continueNow) {
    return null
  }
  const meta = [styles.meta, scaledType(typography.metaSize, fontScale)]
  return (
    <View style={styles.block}>
      {status ? (
        <Text selectable={INLINE_TEXT_SELECTION} style={meta}>
          {status}
          {actions?.cancel ? (
            <>
              {' · '}
              <Text
                accessibilityRole="button"
                accessibilityState={{ disabled: actions.cancelling }}
                onPress={actions.cancelling ? undefined : actions.cancel}
                style={[styles.link, actions.cancelling && styles.disabled]}
              >
                {t('chat.usageLimit.autoContinueCancel', "Don't continue")}
              </Text>
            </>
          ) : null}
        </Text>
      ) : null}
      {actions?.cancelFailed ? (
        <Text style={meta}>
          {t(
            'chat.usageLimit.autoContinueCancelFailed',
            "Couldn't cancel automatic continuation. Try again."
          )}
        </Text>
      ) : null}
      {continueNow || switchAccount ? (
        <View style={styles.pills}>
          {continueNow ? (
            <MobileNativeChatNoticePill
              label={t('common.continue', 'Continue')}
              Icon={Play}
              onPress={continueNow}
            />
          ) : null}
          {switchAccount ? (
            <MobileNativeChatNoticePill
              label={t('chat.usageLimit.switchAccount', 'Switch Account')}
              Icon={ArrowLeftRight}
              onPress={switchAccount}
            />
          ) : null}
        </View>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  block: {
    marginTop: spacing.xs,
    gap: spacing.sm
  },
  meta: {
    color: colors.textMuted
  },
  link: {
    color: colors.textSecondary,
    textDecorationLine: 'underline'
  },
  disabled: {
    opacity: feedback.disabledOpacity
  },
  pills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm
  }
}))
