import type { LucideIcon } from 'lucide-react-native'
import { Text, View } from 'react-native'
import { spacing } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'

/** A Home tab with nothing to list: its glyph, a title and a line. */
export function MobileHomeTabEmpty(props: {
  icon: LucideIcon
  title: string
  message?: string
  /** Centres in the space it is given, for a tab with nothing else on it but a foot. */
  centred?: boolean
  variant?: 'usage-automations'
}) {
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const Icon = props.icon
  const isUsageOrAutomations = props.variant === 'usage-automations'
  return (
    <View
      style={
        isUsageOrAutomations ? styles.tabNotice : [styles.empty, props.centred && styles.centred]
      }
    >
      {isUsageOrAutomations ? (
        <Icon size={28} color={colors.textMuted} />
      ) : (
        <Icon size={30} strokeWidth={1.6} color={colors.textMuted} />
      )}
      <Text
        style={isUsageOrAutomations ? styles.tabNoticeTitle : styles.emptyTitle}
        accessibilityRole="header"
      >
        {props.title}
      </Text>
      {isUsageOrAutomations ? (
        <Text style={styles.tabNoticeBody}>{props.message}</Text>
      ) : props.message ? (
        <Text style={styles.emptyBody}>{props.message}</Text>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  empty: {
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: 28,
    marginTop: 32,
    gap: spacing.sm
  },
  tabNotice: {
    alignItems: 'center',
    paddingHorizontal: spacing.xl,
    paddingVertical: 28,
    marginTop: 32
  },
  tabNoticeTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: colors.textPrimary,
    marginTop: spacing.sm,
    marginBottom: spacing.xs
  },
  tabNoticeBody: { fontSize: 15, lineHeight: 20, color: colors.textSecondary, textAlign: 'center' },
  centred: { flex: 1, justifyContent: 'center', marginTop: 0 },
  emptyTitle: { fontSize: 16, fontWeight: '600', color: colors.textPrimary },
  emptyBody: {
    maxWidth: 280,
    fontSize: 14,
    lineHeight: 20,
    color: colors.textSecondary,
    textAlign: 'center'
  }
}))
