import { renderMetadataChoices } from '../hosted-review/mobile-task-metadata-choices'
import { renderReviewerRows, renderReviewFiles } from '../hosted-review/mobile-task-review-rows'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import { isBrokenCheck } from '../../../../src/shared/source-control/checks/pr-checks-fix-prompt'
import { SHOW_MOBILE_PROJECT_REVIEW_PANELS } from '../task-list/mobile-tasks-options'
import { getGitHubReviewSummary } from '../hosted-review/mobile-tasks-hosted-review'
import { splitReviewerList } from '../item-detail/mobile-tasks-reviewer-linear'
import { projectRowType } from '../item-detail/mobile-tasks-item-mapping'
import { View, Text, Pressable } from 'react-native'
import { pressedStyle } from '../../theme/mobile-theme'
import { ExternalLink } from 'lucide-react-native'
import { TextField } from '../../components/composer-input/TextField'
import { openExternalLink } from '../../platform/external-links/external-link'

export function renderMobileTasksProjectReviewPanels(model: ConnectionPresentationModel) {
  const {
    colors,
    styles,
    t,
    addProjectGitHubFileReviewComment,
    projectAssignableUsersError,
    projectAssignableUsersLoading,
    projectMutating,
    projectReviewerCandidates,
    projectReviewersDraft,
    projectRowDetail,
    projectRowHostedRepo,
    projectRowItem,
    projectSelectedReviewerLogins,
    refreshProjectGitHubChecks,
    requestProjectGitHubReviewers,
    rerunProjectGitHubChecks,
    setProjectReviewersDraft,
    toggleProjectGitHubFileExpansion,
    toggleProjectGitHubFileViewed
  } = model
  if (!projectRowItem) {
    return null
  }
  return SHOW_MOBILE_PROJECT_REVIEW_PANELS &&
    projectRowItem.itemType === 'PULL_REQUEST' &&
    projectRowDetail?.provider === 'github' &&
    projectRowHostedRepo ? (
    <>
      <View style={styles.detailSection}>
        <View style={styles.detailSectionHeader}>
          <Text style={styles.detailSectionTitle}>
            {t('tasks.projectReviewPanels.reviewers', 'Reviewers')}
          </Text>
          <Text style={styles.detailSectionMeta}>
            {getGitHubReviewSummary(projectRowDetail, t)}
          </Text>
        </View>
        {renderReviewerRows(model, projectRowDetail, () =>
          t('tasks.projectReviewPanels.noReviewers', 'No reviewers requested.')
        )}
        {renderMetadataChoices(model, {
          scope: 'project',
          loading: projectAssignableUsersLoading,
          error: projectAssignableUsersError,
          loadingText: () =>
            t('tasks.projectReviewPanels.loadingReviewers', 'Loading reviewers...'),
          emptyText: () =>
            t('tasks.projectReviewPanels.noSuggestions', 'No reviewer suggestions found.'),
          values: () => projectReviewerCandidates.map((user) => user.login),
          selected: (login) => projectSelectedReviewerLogins.has(login.trim().toLowerCase()),
          disableSelected: true,
          onPress: (login) => void requestProjectGitHubReviewers(projectRowItem, [login])
        })}
        <TextField
          value={projectReviewersDraft}
          onChangeText={setProjectReviewersDraft}
          placeholder={t('tasks.projectReviewPanels.requestReviewers', 'Request reviewers')}
          autoCapitalize="none"
        />
        <Pressable
          style={({ pressed }) => [styles.inlineSaveButton, pressed && pressedStyle]}
          disabled={projectMutating || splitReviewerList(projectReviewersDraft).length === 0}
          onPress={() => void requestProjectGitHubReviewers(projectRowItem)}
        >
          <Text style={styles.inlineSaveText}>
            {t('tasks.projectReviewPanels.requestReview', 'Request review')}
          </Text>
        </Pressable>
      </View>

      {projectRowType(projectRowItem) === 'pr' ? (
        <View style={styles.detailSection}>
          <View style={styles.detailSectionHeader}>
            <Text style={styles.detailSectionTitle}>
              {t('tasks.projectReviewPanels.checks', 'Checks')}
            </Text>
            <View style={styles.inlineActionRow}>
              <Pressable
                style={({ pressed }) => [styles.inlineSaveButtonCompact, pressed && pressedStyle]}
                disabled={projectMutating}
                onPress={() => void refreshProjectGitHubChecks(projectRowItem)}
              >
                <Text style={styles.inlineSaveText}>{t('common.refresh', 'Refresh')}</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.inlineSaveButtonCompact, pressed && pressedStyle]}
                disabled={projectMutating || !projectRowDetail.checks.some(isBrokenCheck)}
                onPress={() => void rerunProjectGitHubChecks(projectRowItem, true)}
              >
                <Text style={styles.inlineSaveText}>
                  {t('tasks.rerunUnsuccessful', 'Retry checks')}
                </Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.inlineSaveButtonCompact, pressed && pressedStyle]}
                disabled={projectMutating || projectRowDetail.checks.length === 0}
                onPress={() => void rerunProjectGitHubChecks(projectRowItem, false)}
              >
                <Text style={styles.inlineSaveText}>
                  {t('tasks.projectReviewPanels.rerunAll', 'Rerun all')}
                </Text>
              </Pressable>
            </View>
          </View>
          {projectRowDetail.checks.length === 0 ? (
            <Text style={styles.detailMuted}>
              {t('tasks.projectReviewPanels.noChecks', 'No checks found.')}
            </Text>
          ) : (
            projectRowDetail.checks.map((check) => (
              <Pressable
                key={`${check.name}:${check.status}:${check.url ?? ''}`}
                style={({ pressed }) => [
                  styles.fileActionRow,
                  pressed && { backgroundColor: colors.translucentFill }
                ]}
                disabled={!check.url}
                onPress={() => {
                  if (check.url) {
                    void openExternalLink(check.url)
                  }
                }}
              >
                <Text style={styles.detailLine} numberOfLines={2}>
                  {check.name} · {check.conclusion ?? check.status}
                </Text>
                {check.url ? <ExternalLink size={14} color={colors.textSecondary} /> : null}
              </Pressable>
            ))
          )}
        </View>
      ) : null}

      {projectRowDetail.files.length > 0 ? (
        <View style={styles.detailSection}>
          <Text style={styles.detailSectionTitle}>
            {t('tasks.projectReviewPanels.changedFiles', 'Changed files')}
          </Text>
          {renderReviewFiles(model, projectRowDetail.files, {
            mutating: projectMutating,
            pullRequestId: projectRowDetail.pullRequestId,
            toggleExpansion: (file) => void toggleProjectGitHubFileExpansion(projectRowItem, file),
            toggleViewed: (file) => void toggleProjectGitHubFileViewed(projectRowItem, file),
            addComment: (file, line) =>
              void addProjectGitHubFileReviewComment(projectRowItem, file, line),
            hideFile: () => t('tasks.projectReviewPanels.hideFile', 'Hide'),
            viewFile: () => t('tasks.projectReviewPanels.viewFile', 'View'),
            markUnviewed: () => t('tasks.projectReviewPanels.markUnviewed', 'Mark unviewed'),
            markViewed: () => t('tasks.projectReviewPanels.markViewed', 'Mark viewed'),
            binaryFile: () => t('tasks.projectReviewPanels.binaryFile', 'Binary file.'),
            fileContentsUnavailable: () =>
              t('tasks.projectReviewPanels.fileUnavailable', 'File contents unavailable.')
          })}
        </View>
      ) : null}
    </>
  ) : null
}
