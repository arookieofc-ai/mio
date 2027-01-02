import {
  metadataOptions,
  renderMetadataChoices
} from '../hosted-review/mobile-task-metadata-choices'
import type { ConnectionPresentationModel } from '../screen-state/use-mobile-tasks-connection-presentation'
import { SHOW_MOBILE_DETAIL_METADATA_EDITORS } from '../task-list/mobile-tasks-options'
import { splitCommaList } from './mobile-tasks-reviewer-linear'
import { View, Text, Pressable } from 'react-native'
import { TextField } from '../../components/composer-input/TextField'
import { pressedStyle } from '../../theme/mobile-theme'
import { SectionHeader } from '../../components/list/ListGroup'

export function renderMobileTasksItemFieldEditors(model: ConnectionPresentationModel) {
  const {
    actionItem,
    detailPayload,
    itemAddAssigneesDraft,
    itemAddLabelsDraft,
    itemAssignableUsers,
    itemAssignableUsersError,
    itemAssignableUsersLoading,
    itemAvailableLabels,
    itemLabelsError,
    itemLabelsLoading,
    itemRemoveAssigneesDraft,
    itemRemoveLabelsDraft,
    itemTitleDraft,
    mutatingStatus,
    setItemAddAssigneesDraft,
    setItemAddLabelsDraft,
    setItemRemoveAssigneesDraft,
    setItemRemoveLabelsDraft,
    setItemTitleDraft,
    updateGitHubIssueMetadata,
    updateGitHubPullRequestMetadata,
    updateGitLabIssueMetadata,
    styles,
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
        (actionItem.source.type === 'issue' || actionItem.source.type === 'mr') &&
        detailPayload.provider === 'gitlab')) ? (
    <>
      <SectionHeader title={t('tasks.itemFieldEditors.title', 'Title')} />
      <View style={styles.itemSectionBody}>
        <TextField
          value={itemTitleDraft}
          onChangeText={setItemTitleDraft}
          placeholder={t('tasks.itemFieldEditors.title', 'Title')}
        />
        <Pressable
          style={({ pressed }) => [styles.inlineSaveButton, pressed && pressedStyle]}
          disabled={
            mutatingStatus ||
            itemTitleDraft.trim().length === 0 ||
            itemTitleDraft.trim() === actionItem.title
          }
          onPress={() => {
            if (actionItem.provider === 'github' && actionItem.source.type === 'pr') {
              void updateGitHubPullRequestMetadata(actionItem, {
                title: itemTitleDraft.trim()
              })
              return
            }
            if (actionItem.provider === 'github') {
              void updateGitHubIssueMetadata(actionItem, {
                title: itemTitleDraft.trim()
              })
              return
            }
            if (actionItem.provider === 'gitlab') {
              void updateGitLabIssueMetadata(actionItem, {
                title: itemTitleDraft.trim()
              })
            }
          }}
        >
          <Text style={styles.inlineSaveText}>
            {t('tasks.itemFieldEditors.saveTitle', 'Save title')}
          </Text>
        </Pressable>
      </View>

      <SectionHeader
        title={t('tasks.itemFieldEditors.labels', 'Labels')}
        trailing={String(detailPayload.labels.length || t('tasks.itemFieldEditors.none', 'None'))}
      />
      <View style={styles.itemSectionBody}>
        {actionItem.provider === 'github' ? (
          renderMetadataChoices(model, {
            scope: 'item',
            loading: itemLabelsLoading,
            error: itemLabelsError,
            loadingText: () => t('tasks.itemFieldEditors.loadingLabels', 'Loading labels...'),
            emptyText: () => t('tasks.itemFieldEditors.noLabels', 'No labels in this repository.'),
            values: () => metadataOptions(itemAvailableLabels, detailPayload.labels),
            selected: (label) => detailPayload.labels.includes(label),
            onPress: (label, selected) =>
              void updateGitHubIssueMetadata(
                actionItem,
                selected ? { removeLabels: [label] } : { addLabels: [label] }
              )
          })
        ) : (
          <>
            <TextField
              value={itemAddLabelsDraft}
              onChangeText={setItemAddLabelsDraft}
              placeholder={t('tasks.itemFieldEditors.addLabels', 'Add labels, comma separated')}
              autoCapitalize="none"
            />
            <TextField
              style={styles.stackedInput}
              value={itemRemoveLabelsDraft}
              onChangeText={setItemRemoveLabelsDraft}
              placeholder={t(
                'tasks.itemFieldEditors.removeLabels',
                'Remove labels, comma separated'
              )}
              autoCapitalize="none"
            />
            <Pressable
              style={({ pressed }) => [styles.inlineSaveButton, pressed && pressedStyle]}
              disabled={
                mutatingStatus ||
                (splitCommaList(itemAddLabelsDraft).length === 0 &&
                  splitCommaList(itemRemoveLabelsDraft).length === 0)
              }
              onPress={() =>
                void updateGitLabIssueMetadata(actionItem, {
                  addLabels: splitCommaList(itemAddLabelsDraft),
                  removeLabels: splitCommaList(itemRemoveLabelsDraft)
                })
              }
            >
              <Text style={styles.inlineSaveText}>
                {t('tasks.itemFieldEditors.updateLabels', 'Update labels')}
              </Text>
            </Pressable>
          </>
        )}
      </View>

      <SectionHeader
        title={t('tasks.itemFieldEditors.assignees', 'Assignees')}
        trailing={String(
          detailPayload.assignees.length || t('tasks.itemFieldEditors.none', 'None')
        )}
      />
      <View style={styles.itemSectionBody}>
        {actionItem.provider === 'github' ? (
          renderMetadataChoices(model, {
            scope: 'item',
            loading: itemAssignableUsersLoading,
            error: itemAssignableUsersError,
            loadingText: () => t('tasks.itemFieldEditors.loadingAssignees', 'Loading assignees...'),
            emptyText: () =>
              t(
                'tasks.itemFieldEditors.noAssignableUsers',
                'No assignable users found for this repository.'
              ),
            values: () =>
              metadataOptions(
                itemAssignableUsers.map((user) => user.login),
                detailPayload.assignees
              ),
            selected: (login) => detailPayload.assignees.includes(login),
            onPress: (login, selected) =>
              void updateGitHubIssueMetadata(
                actionItem,
                selected ? { removeAssignees: [login] } : { addAssignees: [login] }
              )
          })
        ) : actionItem.source.type === 'issue' ? (
          <>
            <TextField
              value={itemAddAssigneesDraft}
              onChangeText={setItemAddAssigneesDraft}
              placeholder={t(
                'tasks.itemFieldEditors.addUsernames',
                'Add usernames, comma separated'
              )}
              autoCapitalize="none"
            />
            <TextField
              style={styles.stackedInput}
              value={itemRemoveAssigneesDraft}
              onChangeText={setItemRemoveAssigneesDraft}
              placeholder={t(
                'tasks.itemFieldEditors.removeUsernames',
                'Remove usernames, comma separated'
              )}
              autoCapitalize="none"
            />
            <Pressable
              style={({ pressed }) => [styles.inlineSaveButton, pressed && pressedStyle]}
              disabled={
                mutatingStatus ||
                (splitCommaList(itemAddAssigneesDraft).length === 0 &&
                  splitCommaList(itemRemoveAssigneesDraft).length === 0)
              }
              onPress={() =>
                void updateGitLabIssueMetadata(actionItem, {
                  addAssignees: splitCommaList(itemAddAssigneesDraft),
                  removeAssignees: splitCommaList(itemRemoveAssigneesDraft)
                })
              }
            >
              <Text style={styles.inlineSaveText}>
                {t('tasks.itemFieldEditors.updateAssignees', 'Update assignees')}
              </Text>
            </Pressable>
          </>
        ) : null}
      </View>
    </>
  ) : null
}
