import { radii, spacing, typography, type MobilePalette } from '../theme/mobile-theme'

export function reviewRow<Align extends 'center' | 'flex-start', Gap extends number>(
  alignItems: Align,
  gap: Gap
) {
  return { flexDirection: 'row' as const, alignItems, gap }
}

export function reviewLabel<Weight extends '500' | '600' | '700', Size extends number>(
  color: string,
  fontSize: Size,
  fontWeight: Weight
) {
  return { color, fontSize, fontWeight }
}

export function reviewMonoLabel(color: string) {
  return { color, fontFamily: typography.monoFamily, fontSize: typography.metaSize }
}

export function reviewRetryStyles(colors: MobilePalette) {
  return {
    retryButton: {
      minHeight: 44,
      ...reviewRow('center', spacing.xs),
      paddingHorizontal: spacing.md,
      borderRadius: radii.control,
      backgroundColor: colors.bgRaised
    },
    retryText: reviewLabel(colors.textPrimary, typography.bodySize, '700')
  }
}
