import { StyleSheet } from 'react-native'
import { radii, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'
import { reviewLabel, reviewRow } from '../source-control-style-builders'

export const hubStylesSheet = themedStyleSheet((colors) => ({
  // Inset like the Tasks and Agent History switches in their NavBar accessory rows.
  segments: {
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
    backgroundColor: colors.bgPanel
  },
  chip: {
    ...reviewRow('center', spacing.sm),
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  chipPressed: {
    opacity: 0.7
  },
  chipIcon: {
    width: 18,
    alignItems: 'center'
  },
  chipNumber: reviewLabel(colors.textPrimary, typography.bodySize, '700'),
  statePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 1,
    borderRadius: radii.pill,
    borderWidth: StyleSheet.hairlineWidth
  },
  statePillText: {
    fontSize: typography.metaSize,
    fontWeight: '700'
  },
  rollup: reviewRow<'center', number>('center', 4),
  rollupText: {
    fontSize: typography.metaSize,
    fontWeight: '600'
  },
  comment: reviewRow<'center', number>('center', 4),
  commentText: reviewLabel(colors.textSecondary, typography.metaSize, '600'),
  chipSpacer: {
    flex: 1,
    minWidth: spacing.sm
  },
  chipCreateText: reviewLabel(colors.accentBlue, typography.bodySize, '600'),
  chipMutedText: {
    flex: 1,
    color: colors.textMuted,
    fontSize: typography.metaSize
  },
  changesControls: {
    paddingHorizontal: spacing.lg,
    marginTop: spacing.xs
  },
  tabBody: {
    flex: 1
  },
  tabBodyHidden: {
    display: 'none'
  },
  // A pushed screen (Checks, Comments) covers the hub until the shared pager owns the motion.
  screenLayer: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.bgBase
  }
}))
