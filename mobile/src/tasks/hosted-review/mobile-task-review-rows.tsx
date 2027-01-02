import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { pressedStyle } from '../../theme/mobile-theme'
import type { GitHubDetailFile, GitHubDetailPayload } from '../mobile-tasks-provider-detail-types'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import { GitHubPrFileDiff } from './MobileTasksPrFileDiff'
import { getGitHubReviewerRows } from './mobile-tasks-hosted-review'

export function renderReviewerRows(
  model: ConnectionPresentationModel,
  detail: GitHubDetailPayload,
  emptyText: () => string
) {
  const { styles, t } = model
  const reviewers = getGitHubReviewerRows(detail, t)
  if (!reviewers.length) {
    return <Text style={styles.detailMuted}>{emptyText()}</Text>
  }
  return reviewers.map((reviewer) => (
    <View key={reviewer.login} style={styles.reviewerRow}>
      <View style={styles.reviewerAvatar}>
        <Text style={styles.reviewerAvatarText}>{reviewer.login.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={styles.reviewerInfo}>
        <Text style={styles.reviewerName} numberOfLines={1}>
          {reviewer.login}
        </Text>
        {reviewer.name ? (
          <Text style={styles.reviewerMeta} numberOfLines={1}>
            {reviewer.name}
          </Text>
        ) : null}
      </View>
      <Text style={styles.reviewerState}>{reviewer.stateLabel}</Text>
    </View>
  ))
}

type FileReviewActions = {
  mutating: boolean
  pullRequestId: string | undefined
  toggleExpansion: (file: GitHubDetailFile) => void
  toggleViewed: (file: GitHubDetailFile) => void
  addComment: (file: GitHubDetailFile, line: number) => void
  hideFile: () => string
  viewFile: () => string
  markUnviewed: () => string
  markViewed: () => string
  binaryFile: () => string
  fileContentsUnavailable: () => string
}

export function renderReviewFiles(
  model: ConnectionPresentationModel,
  files: GitHubDetailFile[],
  actions: FileReviewActions
) {
  const {
    colors,
    styles,
    expandedPrFilePath,
    prFileCommentDrafts,
    prFileContents,
    prFileLoadingPath,
    setPrFileCommentDrafts
  } = model
  return files.map((file) => (
    <View key={file.path} style={styles.fileCard}>
      <Pressable
        style={({ pressed }) => [
          styles.fileActionRow,
          pressed && { backgroundColor: colors.translucentFill }
        ]}
        disabled={actions.mutating}
        onPress={() => void actions.toggleExpansion(file)}
      >
        <Text style={styles.detailLine}>
          {file.path}
          {typeof file.additions === 'number' || typeof file.deletions === 'number'
            ? ` · +${file.additions ?? 0} -${file.deletions ?? 0}`
            : ''}
        </Text>
        <Text style={styles.detailSectionMeta}>
          {expandedPrFilePath === file.path ? actions.hideFile() : actions.viewFile()}
        </Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [styles.inlineSaveButtonCompact, pressed && pressedStyle]}
        disabled={actions.mutating || !actions.pullRequestId}
        onPress={() => void actions.toggleViewed(file)}
      >
        <Text style={styles.inlineSaveText}>
          {file.viewerViewedState === 'VIEWED' ? actions.markUnviewed() : actions.markViewed()}
        </Text>
      </Pressable>
      {expandedPrFilePath === file.path ? (
        <View style={styles.filePreview}>
          {prFileLoadingPath === file.path ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : prFileContents[file.path]?.originalIsBinary ||
            prFileContents[file.path]?.modifiedIsBinary ? (
            <Text style={styles.detailMuted}>{actions.binaryFile()}</Text>
          ) : prFileContents[file.path] ? (
            <GitHubPrFileDiff
              filePath={file.path}
              contents={prFileContents[file.path]}
              commentDrafts={prFileCommentDrafts}
              disabled={actions.mutating}
              onCommentDraftChange={(draftKey, next) =>
                setPrFileCommentDrafts((current) => ({
                  ...current,
                  [draftKey]: next
                }))
              }
              onSubmitComment={(line) => void actions.addComment(file, line)}
            />
          ) : (
            <Text style={styles.detailMuted}>{actions.fileContentsUnavailable()}</Text>
          )}
        </View>
      ) : null}
    </View>
  ))
}
