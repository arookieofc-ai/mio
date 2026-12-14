import { StyleSheet } from 'react-native'

import { reviewLabel, reviewRow } from '../../source-control/source-control-style-builders'
import { spacing, radii, typography } from '../../theme/mobile-theme'
import { themedStyleSheet } from '../../theme/themed-styles'

const readerCanvas = (backgroundColor: string) => ({ flex: 1, minHeight: 0, backgroundColor })

export const mobileSessionReaderStylesSheet = themedStyleSheet((colors) => ({
  markdownTextInput: {
    flex: 1,
    minHeight: 0,
    color: colors.textPrimary,
    backgroundColor: colors.bgBase,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl * 3,
    fontSize: typography.bodySize,
    lineHeight: 22,
    fontFamily: typography.monoFamily
  },
  filePreviewScroll: readerCanvas(colors.editorSurface),
  filePreviewContent: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
    paddingBottom: spacing.xl
  },
  filePreviewText: {
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    lineHeight: 22,
    fontFamily: typography.monoFamily
  },
  imagePreviewContainer: readerCanvas(colors.editorSurface),
  diffNotesToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.borderSubtle,
    backgroundColor: colors.bgPanel
  },
  diffNotesTitleRow: {
    minWidth: 0,
    flex: 1,
    ...reviewRow('center', spacing.xs)
  },
  diffNotesTitle: reviewLabel(colors.textSecondary, typography.metaSize, '600'),
  diffNotesActions: reviewRow('center', spacing.xs),
  diffNotesActionButton: {
    minHeight: 30,
    ...reviewRow('center', spacing.xs),
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.control,
    paddingHorizontal: spacing.sm,
    backgroundColor: colors.bgRaised
  },
  diffNotesActionText: reviewLabel(colors.textSecondary, typography.metaSize, '600'),
  diffLineBlock: {
    marginBottom: spacing.xs
  },
  diffLine: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    borderLeftWidth: 2,
    borderLeftColor: colors.editorSurface,
    paddingRight: spacing.sm
  },
  diffLineAdded: {
    backgroundColor: colors.diffAddedBg,
    borderLeftColor: colors.gitDecorationAdded
  },
  diffLineDeleted: {
    backgroundColor: colors.diffDeletedBg,
    borderLeftColor: colors.gitDecorationDeleted
  },
  diffGutter: {
    width: 42,
    paddingRight: spacing.sm,
    textAlign: 'right',
    color: colors.textMuted,
    fontSize: typography.metaSize,
    lineHeight: 22,
    fontFamily: typography.monoFamily
  },
  diffText: {
    flex: 1,
    color: colors.textPrimary,
    fontSize: typography.bodySize,
    lineHeight: 22,
    fontFamily: typography.monoFamily
  },
  diffPrefix: {
    color: colors.textMuted
  },
  diffPrefixAdded: {
    color: colors.gitDecorationAdded
  },
  diffPrefixDeleted: {
    color: colors.gitDecorationDeleted
  }
}))
