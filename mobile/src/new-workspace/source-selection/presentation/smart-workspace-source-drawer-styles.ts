import { StyleSheet } from 'react-native'
import { radii, spacing } from '../../../theme/mobile-theme'
import { themedStyleSheet } from '../../../theme/themed-styles'
import { LIST_LEADING_INSET, LIST_ROW_PADDING } from '../../../components/list/ListGroup'

const sourceDrawerFill = () => ({ flex: 1, minHeight: 0 })
const sourceSecondaryText = (color: string) => ({ fontSize: 13, color })
const sourceFilterRow = () => ({
  flexDirection: 'row' as const,
  flexWrap: 'wrap' as const,
  gap: spacing.xs
})
const selectedSourceFilter = (backgroundColor: string, borderColor: string) => ({
  backgroundColor,
  borderColor
})
const selectedSourceFilterText = (color: string) => ({ color, fontWeight: '600' as const })
const sourceListNotice = (color: string) => ({
  fontSize: 13,
  color,
  paddingHorizontal: LIST_ROW_PADDING,
  paddingBottom: spacing.sm
})

export const smartWorkspaceSourceDrawerStylesSheet = themedStyleSheet((colors) => ({
  root: sourceDrawerFill(),
  header: {
    marginTop: -spacing.xs,
    marginBottom: spacing.xs,
    flexShrink: 0
  },
  results: sourceDrawerFill(),
  list: {
    flex: 1,
    marginBottom: spacing.sm,
    backgroundColor: colors.sheetGroup,
    borderRadius: radii.surface,
    overflow: 'hidden'
  },
  // With no rows the footer's message stands alone on the sheet, not in an empty group.
  listEmpty: {
    backgroundColor: 'transparent'
  },
  listContent: {
    flexGrow: 1
  },
  separator: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: colors.borderSubtle,
    marginLeft: LIST_LEADING_INSET
  },
  // Pin dock to fill sheet bottom so flex-greedy FlatList cannot push TextInput below frame/keyboard.
  dock: {
    flexShrink: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.borderSubtle,
    backgroundColor: colors.sheetSurface,
    paddingTop: spacing.sm,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
    zIndex: 2
  },
  tabRow: sourceFilterRow(),
  tab: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  tabSelected: selectedSourceFilter(colors.sheetGroup, colors.textSecondary),
  tabText: sourceSecondaryText(colors.textSecondary),
  tabTextSelected: selectedSourceFilterText(colors.textPrimary),
  chipRow: sourceFilterRow(),
  chip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radii.pill,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  chipSelected: selectedSourceFilter(colors.sheetGroup, colors.textSecondary),
  chipText: {
    fontSize: 12,
    color: colors.textSecondary
  },
  chipTextSelected: selectedSourceFilterText(colors.textPrimary),
  crossRepo: {
    backgroundColor: colors.sheetGroup,
    borderRadius: radii.surface,
    paddingHorizontal: LIST_ROW_PADDING,
    paddingVertical: spacing.md,
    marginBottom: spacing.sm,
    gap: spacing.sm
  },
  crossRepoText: sourceSecondaryText(colors.textSecondary),
  crossRepoActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm
  },
  crossRepoDismiss: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderSubtle
  },
  crossRepoDismissText: sourceSecondaryText(colors.textSecondary),
  crossRepoSwitch: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.control,
    backgroundColor: colors.textPrimary
  },
  crossRepoSwitchText: {
    fontSize: 13,
    fontWeight: '600',
    color: colors.bgBase
  },
  notice: sourceListNotice(colors.textSecondary),
  errorNotice: sourceListNotice(colors.statusRed),
  loading: {
    paddingVertical: spacing.lg,
    alignItems: 'center'
  },
  empty: {
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.xl,
    textAlign: 'center',
    color: colors.textSecondary,
    fontSize: 13
  }
}))
