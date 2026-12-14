import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import {
  SHOW_MOBILE_DETAIL_METADATA_EDITORS,
  SHOW_MOBILE_DETAIL_REVIEW_PANELS
} from '../task-list/mobile-tasks-options'
import { getGitHubReviewSummary } from '../hosted-review/mobile-tasks-hosted-review'
import { MobileGitHubReviewerEditor } from '../hosted-review/MobileGitHubReviewerEditor'
import { MobileGitHubFileReviewCard } from '../hosted-review/MobileGitHubFileReviewCard'
import { MessageBox } from '../../components/composer-input/MessageBox'
import { Text, View } from 'react-native'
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
    t
  } = model
  if (!actionItem || !detailPayload) {
    return null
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
  const { actionItem, detailPayload, requestGitHubReviewers, styles, t } = model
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
          detailPayload.provider === 'github' ? getGitHubReviewSummary(detailPayload) : undefined
        }
      />
      <View style={styles.itemSectionBody}>
        <MobileGitHubReviewerEditor
          model={model}
          source="item"
          detail={detailPayload.provider === 'github' ? detailPayload : undefined}
          onRequest={(...args) => void requestGitHubReviewers(actionItem, ...args)}
          copy={{
            noReviewers: t(
              'tasks.itemReviewSections.noReviewersRequested',
              'No reviewers requested.'
            ),
            loading: t('tasks.itemReviewSections.loadingReviewers', 'Loading reviewers...'),
            noSuggestions: t(
              'tasks.itemReviewSections.noReviewerSuggestions',
              'No reviewer suggestions found.'
            ),
            placeholder: t('tasks.itemReviewSections.reviewersPlaceholder', 'Request reviewers'),
            request: t('tasks.itemReviewSections.requestReview', 'Request review')
          }}
        />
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
        {detailPayload.files.map((file) =>
          actionItem.provider === 'github' && actionItem.source.type === 'pr' ? (
            <MobileGitHubFileReviewCard
              key={file.path}
              file={file}
              model={model}
              saving={mutatingStatus}
              canMarkViewed={Boolean(detailPayload.pullRequestId)}
              onExpand={() => void toggleGitHubFileExpansion(actionItem, file)}
              onToggleViewed={() => void toggleGitHubFileViewed(actionItem, file)}
              onSubmitComment={(line) => void addGitHubFileReviewComment(actionItem, file, line)}
              copy={{
                hide: t('tasks.itemReviewSections.hideFile', 'Hide'),
                view: t('tasks.itemReviewSections.viewFile', 'View'),
                markViewed: t('tasks.itemReviewSections.markViewed', 'Mark viewed'),
                markUnviewed: t('tasks.itemReviewSections.markUnviewed', 'Mark unviewed'),
                binary: t('tasks.itemReviewSections.binaryFile', 'Binary file.'),
                unavailable: t(
                  'tasks.itemReviewSections.fileContentsUnavailable',
                  'File contents unavailable.'
                )
              }}
            />
          ) : (
            <Text key={file.path} style={styles.detailLine}>
              {file.path}
              {typeof file.additions === 'number' || typeof file.deletions === 'number'
                ? ` · +${file.additions ?? 0} -${file.deletions ?? 0}`
                : ''}
            </Text>
          )
        )}
      </View>
    </View>
  ) : null
}
