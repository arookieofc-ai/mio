import { toggleSetValue } from '../../../../src/shared/collections/toggle-set-value'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import { View, Text, Pressable, FlatList } from 'react-native'
import { spacing, type MobileColorScheme, pressedStyle } from '../../theme/mobile-theme'
import { ChevronDown, Inbox } from 'lucide-react-native'
import { TaskProviderLogo } from '../../components/icons/TaskProviderLogo'

import {
  MobileLoadErrorState,
  MobileNoMatchState,
  MobileStateView
} from '../../components/feedback/MobileStateView'
import { clearMobileTasksSearch } from '../screen/mobile-tasks-search-control'
import {
  projectGroupMeta,
  projectFieldPillLabel,
  EMPTY_PROJECT_FIELD
} from './mobile-tasks-project-fields'
import { formatUpdatedAt, projectRowStatusLabel } from '../item-detail/mobile-tasks-item-mapping'
import { getRepoBadgeColor } from '../repositories/mobile-tasks-repository-presentation'

export function renderMobileTasksGitHubProjectList(
  model: ConnectionPresentationModel,
  colorScheme: MobileColorScheme,
  bottomBarHeight: number
) {
  const {
    colors,
    styles,
    t,
    activeGitHubProject,
    findProjectRowRepo,
    githubProjectError,
    githubProjectListEntries,
    githubProjectLoading,
    githubProjectRepoSlugReady,
    githubProjectSummaryFields,
    githubProjectTable,
    hasSearch,
    insets,
    refreshGitHubProject,
    setCollapsedGitHubProjectGroups,
    setProjectRowItem,
    setShowGitHubProjectPicker,
    taskUiReady,
    visibleGitHubProjectRows
  } = model
  const count = githubProjectSummaryFields.length - 4
  return githubProjectLoading ? (
    <MobileStateView
      loading
      title={t('tasks.githubProjectList.loading', 'Loading project…')}
      bottomInset={bottomBarHeight}
    />
  ) : !activeGitHubProject ? (
    <View style={[styles.centered, { paddingBottom: bottomBarHeight }]}>
      <Text style={styles.emptyText}>
        {t('tasks.githubProjectList.chooseProject', 'Choose a GitHub project')}
      </Text>
      <Pressable
        style={({ pressed }) => [
          styles.targetButton,
          styles.centerActionButton,
          pressed && pressedStyle
        ]}
        disabled={!taskUiReady}
        onPress={() => {
          if (!taskUiReady) {
            return
          }
          setShowGitHubProjectPicker(true)
        }}
      >
        <Text style={styles.targetButtonText}>
          {t('tasks.githubProjectList.browseProjects', 'Browse projects')}
        </Text>
      </Pressable>
    </View>
  ) : githubProjectError ? (
    <MobileLoadErrorState
      error={githubProjectError}
      onRetry={() => void refreshGitHubProject()}
      bottomInset={bottomBarHeight}
    />
  ) : githubProjectTable && !githubProjectRepoSlugReady ? (
    <MobileStateView
      loading
      title={t('tasks.githubProjectList.loading', 'Loading project…')}
      bottomInset={bottomBarHeight}
    />
  ) : (!githubProjectTable || visibleGitHubProjectRows.length === 0) && hasSearch ? (
    <MobileNoMatchState
      message={t('tasks.githubProjectList.noMatches', 'No project items match.')}
      onClear={() => clearMobileTasksSearch(model)}
      bottomInset={bottomBarHeight}
    />
  ) : !githubProjectTable || visibleGitHubProjectRows.length === 0 ? (
    <MobileStateView
      icon={Inbox}
      title={t('tasks.githubProjectList.noItems', 'No project items')}
      bottomInset={bottomBarHeight}
    />
  ) : (
    <FlatList
      data={githubProjectListEntries}
      extraData={colorScheme}
      keyExtractor={(entry) => (entry.type === 'group' ? `group:${entry.group.key}` : entry.row.id)}
      ItemSeparatorComponent={() => <View style={styles.separator} />}
      contentContainerStyle={[
        styles.list,
        { paddingBottom: spacing.lg + Math.max(insets.bottom, bottomBarHeight) }
      ]}
      refreshing={githubProjectLoading}
      onRefresh={refreshGitHubProject}
      renderItem={({ item: entry }) => {
        if (entry.type === 'group') {
          return (
            <Pressable
              style={({ pressed }) => [styles.projectGroupHeader, pressed && pressedStyle]}
              onPress={() =>
                setCollapsedGitHubProjectGroups((current) => {
                  return toggleSetValue(current, entry.group.key)
                })
              }
            >
              <ChevronDown
                size={14}
                color={colors.textMuted}
                style={entry.collapsed ? styles.projectGroupChevronCollapsed : undefined}
              />
              <Text style={styles.projectGroupTitle} numberOfLines={1}>
                {entry.group.label || t('tasks.githubProjectList.items', 'Items')}
              </Text>
              <Text style={styles.projectGroupMeta}>{projectGroupMeta(entry.group)}</Text>
            </Pressable>
          )
        }
        const row = entry.row
        const repo = findProjectRowRepo(row)
        return (
          <Pressable
            style={({ pressed }) => [styles.taskRow, pressed && styles.taskRowPressed]}
            onPress={() => {
              setProjectRowItem(row)
            }}
          >
            <View style={styles.taskIcon}>
              <TaskProviderLogo provider="github" size={15} color={colors.textSecondary} />
            </View>
            <View style={styles.taskMain}>
              <View style={styles.taskTitleRow}>
                <Text style={styles.taskTitle} numberOfLines={2}>
                  {row.content.title}
                </Text>
                <Text style={styles.updatedAt}>{formatUpdatedAt(row.updatedAt)}</Text>
              </View>
              <View style={styles.metaRow}>
                <View
                  style={[
                    styles.repoDot,
                    {
                      backgroundColor: getRepoBadgeColor(repo ?? undefined)
                    }
                  ]}
                />
                <Text style={styles.subtitle} numberOfLines={1}>
                  {row.itemType === 'PULL_REQUEST'
                    ? t(
                        'tasks.githubProjectList.pullRequestSubtitle',
                        'Pull request · {{repository}}{{number}}',
                        {
                          repository: row.content.repository ?? githubProjectTable.project.title,
                          number: row.content.number ? ` #${row.content.number}` : ''
                        }
                      )
                    : row.itemType === 'ISSUE'
                      ? t(
                          'tasks.githubProjectList.issueSubtitle',
                          'Issue · {{repository}}{{number}}',
                          {
                            repository: row.content.repository ?? githubProjectTable.project.title,
                            number: row.content.number ? ` #${row.content.number}` : ''
                          }
                        )
                      : t(
                          'tasks.githubProjectList.itemSubtitle',
                          'Project item · {{repository}}{{number}}',
                          {
                            repository: row.content.repository ?? githubProjectTable.project.title,
                            number: row.content.number ? ` #${row.content.number}` : ''
                          }
                        )}
                </Text>
              </View>
              {githubProjectSummaryFields.length > 0 ? (
                <View style={styles.projectFieldPillRow}>
                  {githubProjectSummaryFields.slice(0, 4).map((field) => {
                    const label = projectFieldPillLabel(t, row, field)
                    const isEmpty = label === EMPTY_PROJECT_FIELD
                    const value = isEmpty ? t('tasks.githubProjectList.emptyField', 'Empty') : label
                    return (
                      <View key={field.id} style={styles.projectFieldPill}>
                        <Text style={styles.projectFieldPillText} numberOfLines={1}>
                          {field.name}:{' '}
                          <Text style={isEmpty ? styles.projectFieldPillEmptyText : undefined}>
                            {value}
                          </Text>
                        </Text>
                      </View>
                    )
                  })}
                  {githubProjectSummaryFields.length > 4 ? (
                    <View style={styles.projectFieldPill}>
                      <Text style={styles.projectFieldPillText}>
                        {count === 1
                          ? t('tasks.githubProjectList.moreFields_one', '+{{count}} field', {
                              count
                            })
                          : t('tasks.githubProjectList.moreFields_other', '+{{count}} fields', {
                              count
                            })}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
            <View style={styles.statusPill}>
              <Text style={styles.statusText} numberOfLines={1}>
                {projectRowStatusLabel(row)}
              </Text>
            </View>
          </Pressable>
        )
      }}
    />
  )
}
