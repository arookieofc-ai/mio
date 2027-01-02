import { Pressable, StyleSheet, Text, View } from 'react-native'
import { pressedStyle, spacing } from '../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../theme/themed-styles'

/** A quiet line across the transcript with a label in the middle. */
import { chatMetaType } from './messages/mobile-native-chat-message-styles'

export function MobileNativeChatDivider({
  label,
  sub,
  fontScale = 1,
  onPress
}: {
  label: string
  sub?: string
  fontScale?: number
  onPress?: () => void
}): React.JSX.Element {
  const styles = useThemedStyles(mobileNativeChatDividerStylesSheet)
  const type = chatMetaType(fontScale)
  const body = (
    <>
      <View style={styles.divider}>
        <View style={styles.rule} />
        <Text style={[styles.dividerLabel, type]}>{label}</Text>
        <View style={styles.rule} />
      </View>
      {sub ? <Text style={[styles.sub, type]}>{sub}</Text> : null}
    </>
  )
  const spoken = [label, sub].filter(Boolean).join(', ')
  return onPress ? (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={spoken}
      onPress={onPress}
      style={({ pressed }) => [styles.boundary, pressed && pressedStyle]}
    >
      {body}
    </Pressable>
  ) : (
    <View accessibilityRole="text" accessibilityLabel={spoken} style={styles.boundary}>
      {body}
    </View>
  )
}

export const mobileNativeChatDividerStylesSheet = themedStyleSheet((colors) => ({
  boundary: { paddingVertical: spacing.sm, gap: spacing.xxs },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  sub: { color: colors.textMuted, textAlign: 'center' },
  rule: {
    flex: 1,
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle
  },
  dividerLabel: {
    color: colors.textSecondary,
    fontWeight: '500',
    flexShrink: 1,
    textAlign: 'center'
  }
}))
