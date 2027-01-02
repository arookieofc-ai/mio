import { renderMetadataChoices } from '../hosted-review/mobile-task-metadata-choices'
import { renderReviewerRows, renderReviewFiles } from '../hosted-review/mobile-task-review-rows'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import {
  SHOW_MOBILE_DETAIL_METADATA_EDITORS,
  SHOW_MOBILE_DETAIL_REVIEW_PANELS
} from '../task-list/mobile-tasks-options'
import { getGitHubReviewSummary } from '../hosted-review/mobile-tasks-hosted-review'
import { splitReviewerList } from './mobile-tasks-reviewer-linear'
import { MessageBox } from '../../components/composer-input/MessageBox'
import { TextField } from '../../components/composer-input/TextField'
import { pressedStyle } from '../../theme/mobile-theme'
import { Pressable, Text, View } from 'react-native'
import { MobileMarkdown } from '../../components/markdown/MobileMarkdown'
import { detailPayloadBody } from '../mobile-tasks-provider-detail-types'
import { SectionHeader } from '../../components/list/ListGroup'

export function renderMobileTasksItemBodyEditor(model: ConnectionPresentationModel) {
  const {
    actionItem,
    detailPayload,
    itemBodyDraft,
    mutatingStatus,
    setItemBodyDraft,
    updateGitHubIssueMetadata,
    updateGitHubPullRequestMetadata,
    updateGitLabIssueMetadata,
    styles,
    t
  } = model
  if (!actionItem || !detailPayload) {
    return null
  }
  if (detailPayload.provider === 'github' && detailPayload.bodyUnavailable) {
    return (
      <Text style={styles.detailMuted}>
        {t(
          'pullRequest.commentsSection.descriptionLoadFailed',
          'Could not load description. Tap refresh to try again.'
        )}
      </Text>
    )
  }
  return SHOW_MOBILE_DETAIL_METADATA_EDITORS &&
    ((actionItem.provider === 'github' &&
      detailPayload.provider === 'github' &&
      (actionItem.source.type === 'issue' || actionItem.source.type === 'pr')) ||
      (actionItem.provider === 'gitlab' &&
        detailPayload.provider === 'gitlab' &&
        (actionItem.source.type === 'issue' || actionItem.source.type === 'mr'))) ? (
    <>
      <MessageBox
        value={itemBodyDraft}
        onChangeText={setItemBodyDraft}
        placeholder={t('tasks.itemReviewSections.descriptionPlaceholder', 'Description')}
        canSend={!mutatingStatus && itemBodyDraft !== detailPayload.body}
        sendAccessibilityLabel={t('tasks.itemReviewSections.saveDescription', 'Save description')}
        onSend={() => {
          if (actionItem.provider === 'github' && actionItem.source.type === 'pr') {
            void updateGitHubPullRequestMetadata(actionItem, {
              body: itemBodyDraft
            })
            return
          }
          if (actionItem.provider === 'github' && actionItem.source.type === 'issue') {
            void updateGitHubIssueMetadata(actionItem, {
              body: itemBodyDraft
            })
            return
          }
          if (
            actionItem.provider === 'gitlab' &&
            (actionItem.source.type === 'issue' || actionItem.source.type === 'mr')
          ) {
            void updateGitLabIssueMetadata(actionItem, {
              body: itemBodyDraft
            })
          }
        }}
      />
      <MobileMarkdown
        content={itemBodyDraft}
        autoLoadRemoteImages
        fallback={t('tasks.itemReviewSections.noDescription', 'No description.')}
      />
    </>
  ) : (
    <MobileMarkdown
      content={detailPayloadBody(detailPayload)}
      autoLoadRemoteImages
      fallback={t('tasks.itemReviewSections.noDescription', 'No description.')}
    />
  )
}

export function renderMobileTasksItemReviewPanel(model: ConnectionPresentationModel) {
  const {
    actionItem,
    detailPayload,
    itemAssignableUsersError,
    itemAssignableUsersLoading,
    itemReviewerCandidates,
    itemReviewersDraft,
    itemSelectedReviewerLogins,
    mutatingStatus,
    requestGitHubReviewers,
    setItemReviewersDraft,
    styles,
    t
  } = model
  if (!actionItem || !detailPayload) {
    return null
  }
  return SHOW_MOBILE_DETAIL_REVIEW_PANELS &&
    actionItem.provider === 'github' &&
    actionItem.source.type === 'pr' ? (
    <View>
      <SectionHeader
        title={t('tasks.itemReviewSections.reviewersTitle', 'Reviewers')}
        trailing={
          detailPayload.provider === 'github' ? getGitHubReviewSummary(detailPayload, t) : undefined
        }
      />
      <View style={styles.itemSectionBody}>
        {detailPayload.provider === 'github'
          ? renderReviewerRows(model, detailPayload, () =>
              t('tasks.itemReviewSections.noReviewersRequested', 'No reviewers requested.')
            )
          : null}
        {renderMetadataChoices(model, {
          scope: 'item',
          loading: itemAssignableUsersLoading,
          error: itemAssignableUsersError,
          loadingText: () => t('tasks.itemReviewSections.loadingReviewers', 'Loading reviewers...'),
          emptyText: () =>
            t('tasks.itemReviewSections.noReviewerSuggestions', 'No reviewer suggestions found.'),
          values: () => itemReviewerCandidates.map((user) => user.login),
          selected: (login) => itemSelectedReviewerLogins.has(login.trim().toLowerCase()),
          disableSelected: true,
          onPress: (login) => void requestGitHubReviewers(actionItem, [login])
        })}
        <TextField
          value={itemReviewersDraft}
          onChangeText={setItemReviewersDraft}
          placeholder={t('tasks.itemReviewSections.reviewersPlaceholder', 'Request reviewers')}
          autoCapitalize="none"
        />
        <Pressable
          style={({ pressed }) => [styles.inlineSaveButton, pressed && pressedStyle]}
          disabled={mutatingStatus || splitReviewerList(itemReviewersDraft).length === 0}
          onPress={() => void requestGitHubReviewers(actionItem)}
        >
          <Text style={styles.inlineSaveText}>
            {t('tasks.itemReviewSections.requestReview', 'Request review')}
          </Text>
        </Pressable>
      </View>
    </View>
  ) : null
}

export function renderMobileTasksItemFiles(model: ConnectionPresentationModel) {
  const {
    actionItem,
    addGitHubFileReviewComment,
    detailPayload,
    mutatingStatus,
    toggleGitHubFileExpansion,
    toggleGitHubFileViewed,
    styles,
    t
  } = model
  if (!actionItem || !detailPayload) {
    return null
  }
  return SHOW_MOBILE_DETAIL_REVIEW_PANELS &&
    detailPayload.provider === 'github' &&
    detailPayload.files.length > 0 ? (
    <View>
      <SectionHeader title={t('tasks.itemReviewSections.changedFilesTitle', 'Changed files')} />
      <View style={styles.itemSectionBody}>
        {actionItem.provider === 'github' && actionItem.source.type === 'pr'
          ? renderReviewFiles(model, detailPayload.files, {
              mutating: mutatingStatus,
              pullRequestId: detailPayload.pullRequestId,
              toggleExpansion: (file) => void toggleGitHubFileExpansion(actionItem, file),
              toggleViewed: (file) => void toggleGitHubFileViewed(actionItem, file),
              addComment: (file, line) => void addGitHubFileReviewComment(actionItem, file, line),
              hideFile: () => t('tasks.itemReviewSections.hideFile', 'Hide'),
              viewFile: () => t('tasks.itemReviewSections.viewFile', 'View'),
              markUnviewed: () => t('tasks.itemReviewSections.markUnviewed', 'Mark unviewed'),
              markViewed: () => t('tasks.itemReviewSections.markViewed', 'Mark viewed'),
              binaryFile: () => t('tasks.itemReviewSections.binaryFile', 'Binary file.'),
              fileContentsUnavailable: () =>
                t('tasks.itemReviewSections.fileContentsUnavailable', 'File contents unavailable.')
            })
          : detailPayload.files.map((file) => (
              <Text key={file.path} style={styles.detailLine}>
                {file.path}
                {typeof file.additions === 'number' || typeof file.deletions === 'number'
                  ? ` · +${file.additions ?? 0} -${file.deletions ?? 0}`
                  : ''}
              </Text>
            ))}
      </View>
    </View>
  ) : null
}
