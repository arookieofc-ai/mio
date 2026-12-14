import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import { SHOW_MOBILE_PROJECT_METADATA_EDITORS } from '../task-list/mobile-tasks-options'
import { projectRowType } from '../item-detail/mobile-tasks-item-mapping'
import { View, Text, ActivityIndicator, Pressable } from 'react-native'
import { pressedStyle } from '../../theme/mobile-theme'
import { Check } from 'lucide-react-native'
import { MessageBox } from '../../components/composer-input/MessageBox'
import { TextField } from '../../components/composer-input/TextField'
import { MobileMarkdown } from '../../components/markdown/MobileMarkdown'

function renderProjectMetadataToggleEditor(
  model: ConnectionPresentationModel,
  field: 'labels' | 'assignees'
) {
  const {
    colors,
    styles,
    t,
    mutateProjectRowMetadata,
    projectMutating,
    projectRowDetail,
    projectRowItem
  } = model
  if (!projectRowItem || !SHOW_MOBILE_PROJECT_METADATA_EDITORS || !projectRowType(projectRowItem)) {
    return null
  }

  const labels = field === 'labels'
  const rowNames = labels
    ? projectRowItem.content.labels.map((label) => label.name)
    : projectRowItem.content.assignees.map((assignee) => assignee.login)
  const selectedNames = projectRowDetail?.provider === 'github' ? projectRowDetail[field] : rowNames
  const available = labels
    ? model.projectAvailableLabels
    : model.projectAssignableUsers.map((user) => user.login)
  const loading = labels ? model.projectLabelsLoading : model.projectAssignableUsersLoading
  const error = labels ? model.projectLabelsError : model.projectAssignableUsersError

  return (
    <View style={styles.detailSection}>
      <View style={styles.detailSectionHeader}>
        <Text style={styles.detailSectionTitle}>
          {labels
            ? t('tasks.projectMetadataEditors.labels', 'Labels')
            : t('tasks.projectMetadataEditors.assignees', 'Assignees')}
        </Text>
        <Text style={styles.detailSectionMeta}>
          {selectedNames.length || t('tasks.projectMetadataEditors.none', 'None')}
        </Text>
      </View>
      {loading ? (
        <View style={styles.detailLoadingInline}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
          <Text style={styles.detailMuted}>
            {labels
              ? t('tasks.projectMetadataEditors.loadingLabels', 'Loading labels...')
              : t('tasks.projectMetadataEditors.loadingAssignees', 'Loading assignees...')}
          </Text>
        </View>
      ) : error ? (
        <Text style={styles.detailError}>{error}</Text>
      ) : available.length === 0 ? (
        <Text style={styles.detailMuted}>
          {labels
            ? t('tasks.projectMetadataEditors.noLabels', 'No labels in this repository.')
            : t(
                'tasks.projectMetadataEditors.noAssignableUsers',
                'No assignable users found for this repository.'
              )}
        </Text>
      ) : (
        <View style={styles.chipRow}>
          {[...new Set([...available, ...(labels ? [] : rowNames), ...selectedNames])].map(
            (name) => {
              const selected = selectedNames.includes(name)
              return (
                <Pressable
                  key={name}
                  style={({ pressed }) => [
                    styles.detailChip,
                    selected ? styles.detailChipSelected : undefined,
                    pressed && pressedStyle
                  ]}
                  disabled={projectMutating}
                  onPress={() => {
                    const updates = labels
                      ? selected
                        ? { removeLabels: [name] }
                        : { addLabels: [name] }
                      : selected
                        ? { removeAssignees: [name] }
                        : { addAssignees: [name] }
                    void mutateProjectRowMetadata(projectRowItem, updates)
                  }}
                >
                  <View style={styles.issueTypeChipContent}>
                    {selected ? <Check size={12} color={colors.accentBlue} /> : null}
                    <Text style={styles.detailChipText}>{name}</Text>
                  </View>
                </Pressable>
              )
            }
          )}
        </View>
      )}
    </View>
  )
}

export function renderMobileTasksProjectLabelsEditor(model: ConnectionPresentationModel) {
  return renderProjectMetadataToggleEditor(model, 'labels')
}

export function renderMobileTasksProjectAssigneesEditor(model: ConnectionPresentationModel) {
  return renderProjectMetadataToggleEditor(model, 'assignees')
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
