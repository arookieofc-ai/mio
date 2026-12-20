import React, { useCallback, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useRepoLabels, useRepoAssignees } from '@/lib/work-items/github/useGitHubRepoMetadata'
import { useImmediateMutation } from '@/hooks/useImmediateMutation'
import {
  useRepoLabelsBySlug,
  useRepoAssigneesBySlug
} from '@/lib/work-items/github/useGitHubSlugMetadata'
import { githubRepoIdentityKey } from '../../../../../shared/github/repositories/repository-identity-key'
import { resolveGitHubLabelColor } from '../../../../../shared/github/work-items/label-colors'
import { getGitHubRepoRoutingTarget } from '@/lib/work-items/github/github-source-runtime-context'
import {
  getTaskPageGitHubDuplicateCandidates,
  getTaskPageGitHubDuplicateTargetErrorMessage,
  validateTaskPageGitHubDuplicateTarget,
  type TaskPageGitHubCloseAction
} from '@/components/task-page/github/issue-status/task-page-github-status-actions'
import {
  parseGitHubItemRepository as parseOwnerRepoFromItemUrl,
  resolveGitHubItemUrlRepository
} from '../../../../../shared/github/work-items/work-item-target'
import { translate } from '@/i18n/i18n'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { GitHubItemDialogEditSectionProps } from '../load-item-details/github-item-dialog-types'
import { useMountedRef } from '@/hooks/useMountedRef'
import { getGitHubRepositoryLabelsUrl } from './repository-labels-url'
import {
  closeGHEditAsDuplicate,
  runGHEditAssigneeToggle,
  runGHEditLabelToggle,
  runGHEditStateChange
} from './gh-edit-section-mutations'
import { GHEditSectionMetadata } from './gh-edit-section-metadata'
import { GHEditSectionStatusPopover } from './gh-edit-section-status-popover'
import { GHEditSectionHorizontal } from './gh-edit-section-horizontal'
import { useGitHubDuplicateIssueCandidates } from '@/components/github/github-duplicate-issue-candidates'

function sameLogins(a: string[] | undefined, b: string[]): boolean {
  const key = (list: string[]) =>
    list
      .map((value) => value.toLowerCase())
      .sort()
      .join('\0')
  return !!a && key(a) === key(b)
}

// One shared empty list, so callbacks that read the unknown-assignee case keep their identity.
const NO_ASSIGNEES: string[] = []

type GHEditSectionProps = Omit<GitHubItemDialogEditSectionProps, 'layout'> & {
  layout?: GitHubItemDialogEditSectionProps['layout'] | 'sidebar'
}

export function GHEditSection(props: GHEditSectionProps): React.JSX.Element | null {
  const { item, projectOrigin } = props
  if (item.type === 'pr') {
    return null
  }
  const repository = projectOrigin ?? parseOwnerRepoFromItemUrl(item.url)
  const itemKey = `${item.repoId}\0${repository ? githubRepoIdentityKey(repository) : item.url}\0${item.type}\0${item.id}`
  return <GHEditSectionItem key={itemKey} {...props} />
}

function GHEditSectionItem({
  item,
  repoPath,
  repoId,
  sourceContext,
  projectOrigin,
  localState,
  localLabels,
  onStateChange,
  onLabelsChange,
  onMutated,
  assignees,
  acceptedRefresh = 0,
  onUse,
  onOpenOrUse,
  attachedWorkspaceLabel,
  layout = 'horizontal'
}: GHEditSectionProps): React.JSX.Element | null {
  const t = useTranslate()
  const languageRevision = useUiLanguageRevision()
  const [labelPopoverOpen, setLabelPopoverOpen] = useState(false)
  const [assigneePopoverOpen, setAssigneePopoverOpen] = useState(false)
  const [statusPopoverOpen, setStatusPopoverOpen] = useState(false)
  const [duplicatePickerOpen, setDuplicatePickerOpen] = useState(false)
  const [duplicateSearch, setDuplicateSearch] = useState('')
  const [duplicateError, setDuplicateError] = useState<string | null>(null)
  const [assigneeEdit, setAssigneeEdit] = useState<{
    value: string[]
    input: string[] | undefined
    acceptedRefresh: number
  } | null>(null)
  const mountedRef = useMountedRef()
  const patchProjectRowContent = useAppStore((s) => s.patchProjectRowContent)
  const duplicateIssueCandidates = useGitHubDuplicateIssueCandidates(item, duplicatePickerOpen)
  const ownerTarget = useAppStore(
    useShallow((s) => getGitHubRepoRoutingTarget(s, item.repoId ?? null, sourceContext))
  )
  const { isPending, run } = useImmediateMutation()
  // The origin Project row shows this edit even where no task record projects it (untracked, another host's view).
  const patchProjectRowIfNeeded = useCallback(
    (patch: Parameters<typeof patchProjectRowContent>[2]) => {
      if (!projectOrigin) {
        return
      }
      patchProjectRowContent(projectOrigin.cacheKey, projectOrigin.projectItemId, patch)
    },
    [projectOrigin, patchProjectRowContent]
  )

  const issueRepo = useMemo(() => resolveGitHubItemUrlRepository(item), [item])
  const metadataOptions = useMemo(
    () => ({ target: ownerTarget, ownerRepo: issueRepo }),
    [ownerTarget, issueRepo]
  )
  const slugOwner = projectOrigin?.owner ?? null
  const slugRepo = projectOrigin?.repo ?? null
  const repoLabelsByPath = useRepoLabels(
    projectOrigin ? null : repoPath,
    projectOrigin ? null : repoId,
    metadataOptions
  )
  const repoLabelsBySlug = useRepoLabelsBySlug(
    slugOwner,
    slugRepo,
    ownerTarget,
    projectOrigin?.host
  )
  const repoLabels = projectOrigin ? repoLabelsBySlug : repoLabelsByPath
  const repositoryLabelsUrl = useMemo(() => getGitHubRepositoryLabelsUrl(item.url), [item.url])
  const repoAssigneesByPath = useRepoAssignees(
    projectOrigin ? null : repoPath,
    projectOrigin ? null : repoId,
    metadataOptions
  )
  const repoAssigneesBySlug = useRepoAssigneesBySlug(
    slugOwner,
    slugRepo,
    assignees,
    ownerTarget,
    projectOrigin?.host
  )
  const repoAssignees = projectOrigin ? repoAssigneesBySlug : repoAssigneesByPath
  const hasAttachedWorkspace =
    attachedWorkspaceLabel !== null && attachedWorkspaceLabel !== undefined
  const filteredDuplicateCandidates = useMemo(
    () =>
      getTaskPageGitHubDuplicateCandidates(duplicateIssueCandidates, item.number, duplicateSearch),
    [duplicateIssueCandidates, duplicateSearch, item.number]
  )
  const directDuplicateTarget = useMemo(() => {
    const trimmed = duplicateSearch.trim()
    const validation = validateTaskPageGitHubDuplicateTarget(trimmed, item.number)
    if (!trimmed || !validation.ok) {
      return null
    }
    if (
      filteredDuplicateCandidates.some((candidate) => candidate.number === validation.duplicateOf)
    ) {
      return null
    }
    return validation.duplicateOf
  }, [duplicateSearch, filteredDuplicateCandidates, item.number])
  const duplicatePickerTitle = useMemo(() => {
    if (projectOrigin) {
      return `${projectOrigin.owner}/${projectOrigin.repo}`
    }
    const parsed = parseOwnerRepoFromItemUrl(item.url)
    return parsed
      ? `${parsed.owner}/${parsed.repo}`
      : t('auto.components.TaskPage.repository', 'Repository')
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- translate() reads the UI language implicitly.
  }, [item.url, projectOrigin, languageRevision, t])
  const handleOpenOrUseWorkspace = useCallback((): void => {
    if (onOpenOrUse) {
      onOpenOrUse(item)
      return
    }
    onUse(item)
  }, [item, onOpenOrUse, onUse])

  // The selection holds until a new reading changes the logins (or Refresh lands); unknown input keeps it.
  const staleEdit =
    assigneeEdit &&
    !isPending('assignees') &&
    (assigneeEdit.acceptedRefresh !== acceptedRefresh ||
      (assignees !== undefined && !sameLogins(assigneeEdit.input, assignees)))
  if (staleEdit) {
    setAssigneeEdit(null)
  }
  const localAssignees =
    !staleEdit && assigneeEdit ? assigneeEdit.value : (assignees ?? NO_ASSIGNEES)
  const setLocalAssignees = useCallback(
    (value: string[]) => {
      setAssigneeEdit((current) => ({
        value,
        input: current ? current.input : assignees,
        acceptedRefresh: current?.acceptedRefresh ?? acceptedRefresh
      }))
    },
    [assignees, acceptedRefresh]
  )

  const handleStateChange = useCallback(
    (newState: 'open' | 'closed', closeAction?: TaskPageGitHubCloseAction) => {
      runGHEditStateChange({
        item,
        newState,
        closeAction,
        localState,
        itemNumber: item.number,
        itemRepoId: item.repoId,
        repoPath,
        sourceContext,
        projectOrigin,
        issueRepo,
        run,
        onStateChange: (state) => {
          if (mountedRef.current) {
            onStateChange(state)
          }
        },
        patchProjectRowIfNeeded,
        onMutated
      })
    },
    [
      item,
      localState,
      repoPath,
      sourceContext,
      projectOrigin,
      issueRepo,
      patchProjectRowIfNeeded,
      run,
      mountedRef,
      onStateChange,
      onMutated
    ]
  )

  const closeAsDuplicate = useCallback(
    (targetIssueNumber: number | string) => {
      closeGHEditAsDuplicate({
        targetIssueNumber,
        itemNumber: item.number,
        setDuplicateError,
        handleStateChange,
        setStatusPopoverOpen,
        setDuplicatePickerOpen
      })
    },
    [handleStateChange, item.number]
  )

  const handleDuplicateSearchSubmit = useCallback(() => {
    const validation = validateTaskPageGitHubDuplicateTarget(duplicateSearch, item.number)
    if (!validation.ok) {
      setDuplicateError(getTaskPageGitHubDuplicateTargetErrorMessage(validation, translate))
      return
    }
    closeAsDuplicate(validation.duplicateOf)
  }, [closeAsDuplicate, duplicateSearch, item.number])

  const handleStatusPopoverOpenChange = useCallback((nextOpen: boolean) => {
    setStatusPopoverOpen(nextOpen)
    if (!nextOpen) {
      setDuplicatePickerOpen(false)
      setDuplicateSearch('')
      setDuplicateError(null)
    }
  }, [])

  const handleLabelToggle = useCallback(
    (label: string) => {
      runGHEditLabelToggle({
        item,
        label,
        labelColor: resolveGitHubLabelColor(label, repoLabels.labelColors, item.labelColors),
        localLabels,
        itemNumber: item.number,
        itemRepoId: item.repoId,
        repoPath,
        sourceContext,
        projectOrigin,
        issueRepo,
        run,
        onLabelsChange: (labels) => {
          if (mountedRef.current) {
            onLabelsChange(labels)
          }
        },
        patchProjectRowIfNeeded,
        onMutated
      })
    },
    [
      item,
      repoLabels.labelColors,
      localLabels,
      repoPath,
      sourceContext,
      projectOrigin,
      issueRepo,
      patchProjectRowIfNeeded,
      run,
      mountedRef,
      onLabelsChange,
      onMutated
    ]
  )

  const handleAssigneeToggle = useCallback(
    (login: string) => {
      runGHEditAssigneeToggle({
        item,
        login,
        localAssignees,
        itemNumber: item.number,
        itemRepoId: item.repoId,
        repoPath,
        sourceContext,
        projectOrigin,
        issueRepo,
        run,
        setLocalAssignees,
        patchProjectRowIfNeeded,
        onMutated
      })
    },
    [
      item,
      repoPath,
      sourceContext,
      projectOrigin,
      issueRepo,
      localAssignees,
      setLocalAssignees,
      patchProjectRowIfNeeded,
      run,
      onMutated
    ]
  )

  if (item.type === 'pr') {
    return null
  }

  const status = (
    <GHEditSectionStatusPopover
      item={item}
      variant={layout === 'horizontal' ? 'pill' : layout === 'sidebar' ? 'sidebar' : 'column'}
      localState={localState}
      isPending={isPending('state')}
      statusPopoverOpen={statusPopoverOpen}
      duplicatePickerOpen={duplicatePickerOpen}
      duplicateSearch={duplicateSearch}
      duplicateError={duplicateError}
      duplicatePickerTitle={duplicatePickerTitle}
      filteredDuplicateCandidates={filteredDuplicateCandidates}
      directDuplicateTarget={directDuplicateTarget}
      onOpenChange={handleStatusPopoverOpenChange}
      onStateChange={handleStateChange}
      onDuplicateSearchChange={(value) => {
        setDuplicateSearch(value)
        setDuplicateError(null)
      }}
      onDuplicateSearchSubmit={handleDuplicateSearchSubmit}
      onCloseAsDuplicate={closeAsDuplicate}
      onBackFromDuplicate={() => {
        setDuplicatePickerOpen(false)
        setDuplicateSearch('')
        setDuplicateError(null)
      }}
      onOpenDuplicatePicker={() => {
        setDuplicatePickerOpen(true)
        setDuplicateSearch('')
        setDuplicateError(null)
      }}
    />
  )

  const layoutProps = {
    status,
    localLabels,
    localAssignees,
    repoLabels,
    repoAssignees,
    repositoryLabelsUrl,
    attachedWorkspaceLabel,
    isAssigneesPending: isPending('assignees'),
    isLabelsPending: isPending('labels'),
    assigneePopoverOpen,
    labelPopoverOpen,
    onAssigneeOpenChange: setAssigneePopoverOpen,
    onLabelOpenChange: setLabelPopoverOpen,
    onAssigneeToggle: handleAssigneeToggle,
    onLabelToggle: handleLabelToggle
  }

  if (layout !== 'horizontal') {
    return <GHEditSectionMetadata {...layoutProps} layout={layout} labelColors={item.labelColors} />
  }

  return (
    <GHEditSectionHorizontal
      {...layoutProps}
      item={item}
      hasAttachedWorkspace={hasAttachedWorkspace}
      onOpenOrUseWorkspace={handleOpenOrUseWorkspace}
      onUse={onUse}
    />
  )
}
