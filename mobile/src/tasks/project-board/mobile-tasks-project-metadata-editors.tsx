import {
  metadataOptions,
  renderMetadataChoices
} from '../hosted-review/mobile-task-metadata-choices'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import { SHOW_MOBILE_PROJECT_METADATA_EDITORS } from '../task-list/mobile-tasks-options'
import { projectRowType } from '../item-detail/mobile-tasks-item-mapping'
import { View, Text, Pressable } from 'react-native'
import { pressedStyle } from '../../theme/mobile-theme'
import { MessageBox } from '../../components/composer-input/MessageBox'
import { TextField } from '../../components/composer-input/TextField'
import { MobileMarkdown } from '../../components/markdown/MobileMarkdown'

export function renderMobileTasksProjectLabelsEditor(model: ConnectionPresentationModel) {
  const {
    styles,
    t,
    mutateProjectRowMetadata,
    projectAvailableLabels,
    projectLabelsError,
    projectLabelsLoading,
    projectRowDetail,
    projectRowItem
  } = model
  if (!projectRowItem) {
    return null
  }
  if (!SHOW_MOBILE_PROJECT_METADATA_EDITORS || !projectRowType(projectRowItem)) {
    return null
  }
  const labels =
    projectRowDetail?.provider === 'github'
      ? projectRowDetail.labels
      : projectRowItem.content.labels.map((entry) => entry.name)
  return (
    <View style={styles.detailSection}>
      <View style={styles.detailSectionHeader}>
        <Text style={styles.detailSectionTitle}>
          {t('tasks.projectMetadataEditors.labels', 'Labels')}
        </Text>
        <Text style={styles.detailSectionMeta}>
          {labels.length || t('tasks.projectMetadataEditors.none', 'None')}
        </Text>
      </View>
      {renderMetadataChoices(model, {
        scope: 'project',
        loading: projectLabelsLoading,
        error: projectLabelsError,
        loadingText: () => t('tasks.projectMetadataEditors.loadingLabels', 'Loading labels...'),
        emptyText: () =>
          t('tasks.projectMetadataEditors.noLabels', 'No labels in this repository.'),
        values: () => metadataOptions(projectAvailableLabels, labels),
        selected: (label) => labels.includes(label),
        onPress: (label, selected) =>
          void mutateProjectRowMetadata(
            projectRowItem,
            selected ? { removeLabels: [label] } : { addLabels: [label] }
          )
      })}
    </View>
  )
}

export function renderMobileTasksProjectAssigneesEditor(model: ConnectionPresentationModel) {
  const {
    styles,
    t,
    mutateProjectRowMetadata,
    projectAssignableUsers,
    projectAssignableUsersError,
    projectAssignableUsersLoading,
    projectRowDetail,
    projectRowItem
  } = model
  if (!projectRowItem) {
    return null
  }
  if (!SHOW_MOBILE_PROJECT_METADATA_EDITORS || !projectRowType(projectRowItem)) {
    return null
  }
  const assignees =
    projectRowDetail?.provider === 'github'
      ? projectRowDetail.assignees
      : projectRowItem.content.assignees.map((entry) => entry.login)
  return (
    <View style={styles.detailSection}>
      <View style={styles.detailSectionHeader}>
        <Text style={styles.detailSectionTitle}>
          {t('tasks.projectMetadataEditors.assignees', 'Assignees')}
        </Text>
        <Text style={styles.detailSectionMeta}>
          {assignees.length || t('tasks.projectMetadataEditors.none', 'None')}
        </Text>
      </View>
      {renderMetadataChoices(model, {
        scope: 'project',
        loading: projectAssignableUsersLoading,
        error: projectAssignableUsersError,
        loadingText: () =>
          t('tasks.projectMetadataEditors.loadingAssignees', 'Loading assignees...'),
        emptyText: () =>
          t(
            'tasks.projectMetadataEditors.noAssignableUsers',
            'No assignable users found for this repository.'
          ),
        values: () =>
          metadataOptions(
            projectAssignableUsers.map((user) => user.login),
            projectRowItem.content.assignees.map((user) => user.login),
            assignees
          ),
        selected: (login) => assignees.includes(login),
        onPress: (login, selected) =>
          void mutateProjectRowMetadata(
            projectRowItem,
            selected ? { removeAssignees: [login] } : { addAssignees: [login] }
          )
      })}
    </View>
  )
}

export function renderMobileTasksProjectIssueMetadata(model: ConnectionPresentationModel) {
  const {
    styles,
    t,
    mutateProjectRowIssueOrPr,
    projectBodyDraft,
    projectMutating,
    projectRowDetail,
    projectRowItem,
    projectTitleDraft,
    setProjectBodyDraft,
    setProjectTitleDraft
  } = model
  if (!projectRowItem) {
    return null
  }
  return SHOW_MOBILE_PROJECT_METADATA_EDITORS && projectRowType(projectRowItem) ? (
    <>
      <View style={styles.detailSection}>
        <Text style={styles.detailSectionTitle}>
          {t('tasks.projectMetadataEditors.title', 'Title')}
        </Text>
        <TextField
          value={projectTitleDraft}
          onChangeText={setProjectTitleDraft}
          placeholder={t('tasks.projectMetadataEditors.title', 'Title')}
        />
        <Pressable
          style={({ pressed }) => [styles.inlineSaveButton, pressed && pressedStyle]}
          disabled={projectMutating || projectTitleDraft.trim() === projectRowItem.content.title}
          onPress={() =>
            void mutateProjectRowIssueOrPr(projectRowItem, {
              title: projectTitleDraft.trim()
            })
          }
        >
          <Text style={styles.inlineSaveText}>
            {t('tasks.projectMetadataEditors.saveTitle', 'Save title')}
          </Text>
        </Pressable>
      </View>
      <View style={styles.detailSection}>
        <Text style={styles.detailSectionTitle}>
          {t('tasks.projectMetadataEditors.description', 'Description')}
        </Text>
        <MessageBox
          value={projectBodyDraft}
          onChangeText={setProjectBodyDraft}
          placeholder={t('tasks.projectMetadataEditors.description', 'Description')}
          canSend={
            !projectMutating &&
            projectBodyDraft !==
              (projectRowDetail?.provider === 'github'
                ? projectRowDetail.body
                : (projectRowItem.content.body ?? ''))
          }
          sendAccessibilityLabel={t(
            'tasks.projectMetadataEditors.saveDescription',
            'Save description'
          )}
          onSend={() =>
            void mutateProjectRowIssueOrPr(projectRowItem, {
              body: projectBodyDraft
            })
          }
        />
        <MobileMarkdown
          content={projectBodyDraft}
          autoLoadRemoteImages
          fallback={t('tasks.projectMetadataEditors.noDescription', 'No description.')}
        />
      </View>
    </>
  ) : (
    <>
      <View style={styles.detailSection}>
        <Text style={styles.detailSectionTitle}>
          {t('tasks.projectMetadataEditors.title', 'Title')}
        </Text>
        <Text style={styles.detailLine}>{projectRowItem.content.title}</Text>
      </View>
      <View style={styles.detailSection}>
        <Text style={styles.detailSectionTitle}>
          {t('tasks.projectMetadataEditors.description', 'Description')}
        </Text>
        <MobileMarkdown
          content={projectBodyDraft}
          autoLoadRemoteImages
          fallback={t('tasks.projectMetadataEditors.noDescription', 'No description.')}
        />
      </View>
    </>
  )
}
