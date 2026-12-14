import { ActivityIndicator, Text, View } from 'react-native'
import { spacing, typography } from '../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../theme/themed-styles'
import { useMobileColors } from '../../theme/use-mobile-color-scheme'
import type { SectionPendingCreation } from '../../worktree/workspace-list/workspace-list-types'
import { useMobileTranslation } from '../../i18n/use-mobile-translation'
import {
  worktreeRowFrame,
  WORKTREE_ROW_LAYOUT
} from '../../worktree/row-presentation/worktree-list-row-layout'

export function HostPendingCreationRow({ creation }: { creation: SectionPendingCreation }) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={styles.row} accessibilityRole="progressbar">
      <View style={styles.indicator}>
        <ActivityIndicator size="small" color={colors.textMuted} />
      </View>
      <View style={styles.main}>
        <Text style={styles.title} numberOfLines={1}>
          {t('hostScreen.hostPendingCreationRow.creatingWorkspace', 'Creating workspace…')}
        </Text>
        {creation.repoName ? (
          <Text style={styles.meta} numberOfLines={1}>
            {creation.repoName}
          </Text>
        ) : null}
      </View>
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  // Match the workspace row’s padding and indicator column so completion does not shift the row.
  row: worktreeRowFrame('center', spacing.sm + 2),
  indicator: {
    width: WORKTREE_ROW_LAYOUT.indicatorWidth,
    alignItems: 'center',
    marginRight: spacing.sm
  },
  main: {
    flex: 1
  },
  title: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.textSecondary
  },
  meta: {
    marginTop: 2,
    color: colors.textMuted,
    fontSize: typography.metaSize
  }
}))
