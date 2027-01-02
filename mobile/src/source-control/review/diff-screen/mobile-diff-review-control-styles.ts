import { StyleSheet } from 'react-native'
import { feedback, radii, spacing, typography } from '../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../theme/themed-styles'
import { reviewLabel, reviewRow } from '../../source-control-style-builders'

export const mobileDiffReviewControlStylesSheet = themedStyleSheet((colors) => ({
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    backgroundColor: colors.bgBase,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle
  },
  footerRow: reviewRow('center', spacing.sm),
  // Sized like SheetPrimaryButton so the bar matches every other bottom action.
  navButton: {
    width: 48,
    height: 48,
    borderRadius: radii.control,
    backgroundColor: colors.bgRaised,
    alignItems: 'center',
    justifyContent: 'center'
  },
  primaryButton: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    backgroundColor: colors.textPrimary
  },
  primaryButtonText: reviewLabel<'600', number>(colors.bgBase, 15, '600'),
  destructiveText: reviewLabel(colors.statusRed, typography.bodySize, '700'),
  buttonPressed: {
    opacity: feedback.pressedOpacity
  },
  buttonDisabled: {
    opacity: feedback.disabledOpacity
  },
  drawerTitle: reviewLabel<'600', number>(colors.textPrimary, 16, '600'),
  drawerSubtitle: {
    color: colors.textMuted,
    fontSize: typography.metaSize,
    marginTop: 2
  },
  rangeField: {
    minHeight: 96,
    alignItems: 'flex-start'
  },
  drawerButtonRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md
  }
}))
