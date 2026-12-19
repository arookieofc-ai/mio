import { Text, View, type StyleProp, type ViewStyle } from 'react-native'
import { radii, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'

/** What needs you, counted: the row status' red pill; nothing at 0. */
export function CountBadge({ count, style }: { count: number; style?: StyleProp<ViewStyle> }) {
  const styles = useThemedStyles(stylesSheet)
  if (count <= 0) {
    return null
  }
  return (
    <View style={[styles.badge, style]}>
      <Text numberOfLines={1} style={styles.text}>
        {count > 99 ? '99+' : count}
      </Text>
    </View>
  )
}

// minHeight, not height, so large text grows the pill instead of clipping it.
const stylesSheet = themedStyleSheet((colors) => ({
  badge: {
    minHeight: 18,
    minWidth: 18,
    paddingHorizontal: spacing.xs,
    borderRadius: radii.pill,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.statusRed
  },
  text: { fontSize: typography.metaSize, color: colors.onStatusRed }
}))
