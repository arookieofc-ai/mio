import type { ReactNode } from 'react'
import { Text, View } from 'react-native'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { useThemedStyles } from '../../../../theme/themed-styles'
import { useLargeSystemText } from '../../../../theme/use-large-system-text'
import { queuedMessageStylesSheet } from './mobile-native-chat-queued-message-styles'

export function MobileQueuedCardHeader({
  count,
  paused,
  actions,
  notice
}: {
  count: number
  paused: boolean
  actions: ReactNode
  notice?: string
}): React.JSX.Element {
  const styles = useThemedStyles(queuedMessageStylesSheet)
  const largeText = useLargeSystemText()
  const t = useMobileTranslation()
  return (
    <>
      <View
        testID="queued-header"
        style={[styles.header, paused && styles.headerPaused]}
        accessibilityLiveRegion="polite"
      >
        <View style={styles.headerLabels}>
          <Text style={[styles.headerLabel, paused && styles.headerLabelPaused]}>
            {paused
              ? t('chat.queuedMessages.pausedState', 'Paused')
              : t('chat.queuedMessages.queuedState', 'Queued')}
          </Text>
          {count > 0 ? (
            <>
              <Text
                style={styles.headerLabel}
                importantForAccessibility="no"
                accessibilityElementsHidden
              >
                ·
              </Text>
              <Text style={styles.headerCount}>{count}</Text>
            </>
          ) : null}
        </View>
        {largeText ? null : actions}
      </View>
      {largeText ? (
        <View style={[styles.headerActionsLine, paused && styles.headerPaused]}>{actions}</View>
      ) : null}
      {notice ? (
        <Text style={styles.headerNotice} accessibilityLiveRegion="polite">
          {notice}
        </Text>
      ) : null}
    </>
  )
}
