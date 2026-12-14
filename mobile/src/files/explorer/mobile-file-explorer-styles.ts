import { feedback, spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'

function explorerMetaText(color: string) {
  return { color, fontSize: typography.metaSize }
}

function explorerTextAction(color: string) {
  return { color, fontSize: 15, fontWeight: '500' as const }
}

function explorerRowLayout<Gap extends number, P extends number>(gap: Gap, paddingRight: P) {
  return {
    minHeight: 48,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap,
    paddingRight
  }
}

export const fileExplorerStylesSheet = themedStyleSheet((colors) => ({
  container: {
    flex: 1,
    backgroundColor: colors.bgBase
  },
  // Inside a sheet's tab, the tree sits on the sheet.
  onSheet: { backgroundColor: 'transparent' },
  header: {
    backgroundColor: colors.bgBase
  },
  list: { flex: 1 },
  listContent: {
    paddingVertical: spacing.sm
  },
  // ListRow's measures: 48 pt, 15 pt names, a 24 pt icon slot, 12 pt before the text.
  row: explorerRowLayout(spacing.sm, spacing.lg),
  resultRow: {
    minHeight: 60,
    paddingLeft: spacing.lg
  },
  // A translucent wash: bgRaised is the page's own colour in light mode and on sheets.
  rowPressed: {
    backgroundColor: colors.translucentFill
  },
  rowDisabled: {
    opacity: feedback.disabledOpacity
  },
  chevronSpacer: {
    width: 16
  },
  iconSlot: {
    width: 24,
    marginRight: spacing.xs,
    alignItems: 'center'
  },
  name: {
    flexDirection: 'row',
    minWidth: 0
  },
  nameStart: {
    flexShrink: 1
  },
  nameEnd: {
    flexShrink: 0
  },
  rowTextBlock: {
    flex: 1,
    minWidth: 0
  },
  rowTitle: {
    color: colors.textPrimary,
    fontSize: 15
  },
  rowFolder: {
    marginTop: 2,
    color: colors.textSecondary,
    fontSize: 13
  },
  // Desktop sets ignored names in italics as well as dimming them.
  rowTitleIgnored: {
    fontStyle: 'italic'
  },
  // Same letter badge as the Source Control rows.
  statusLetter: {
    fontFamily: typography.monoFamily,
    fontSize: typography.metaSize,
    fontWeight: '700'
  },
  inlineStatusRow: explorerRowLayout(spacing.sm, spacing.md),
  inlineStatusText: explorerMetaText(colors.textSecondary),
  inlineStatusFill: {
    flex: 1,
    minWidth: 0,
    color: colors.textSecondary,
    fontSize: typography.metaSize
  },
  showMoreText: explorerTextAction(colors.accentBlue),
  entryCount: explorerMetaText(colors.textMuted),
  inlineErrorText: {
    flex: 1,
    minWidth: 0,
    color: colors.statusRed,
    fontSize: typography.metaSize
  },
  // A text action on the error's line, 44 pt tall.
  inlineRetryButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm
  },
  inlineRetryText: explorerTextAction(colors.accentBlue)
}))
