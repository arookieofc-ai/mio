import { screenStateFields } from '../../hooks/screen-state-fields'
import { useRef, useCallback, useLayoutEffect, useState } from 'react'
import { useBottomDrawerFollowUp } from '../../components/bottom-drawer/use-bottom-drawer-follow-up'
import type { RouteAndItemStateModel } from '../screen-state/use-mobile-tasks-route-and-item-state'
import type { WorkspaceSshRecord } from '../../new-workspace/creation/workspace-ssh-gate'
import { useProjectRowCommentDraft, useTaskCommentDraft } from '../item-detail/task-draft-rows'
import type { BaseRefSearchResult } from '../../../../src/shared/repository/repo-types'
import type {
  GitHubProjectPartialFailure,
  GitHubProjectSettings,
  GitHubProjectSummary,
  GitHubProjectViewSummary
} from './github-project-reference'
import type { GitHubProjectIdentity as GitHubProjectRef } from '../../../../src/shared/github/projects/project-identity'
import type { PersistedTrustedMioHooks } from '../../../../src/shared/workspace-setup/mio-yaml-hook-types'
import type { SparsePreset } from '../../../../src/shared/worktree/create-types'
import type { WorkspaceAgentChoice } from '../../new-workspace/creation/workspace-agent-selection'
import type {
  DetailPayload,
  GitHubAssignableUser,
  GitHubDetailPayload,
  LinearState
} from '../mobile-tasks-provider-detail-types'
import {
  EMPTY_GITHUB_PROJECT_SETTINGS,
  type ProjectSortOverride
} from '../task-list/mobile-tasks-options'
import type {
  GitHubIssueType,
  GitHubProjectRow,
  GitHubProjectTable,
  RuntimeTaskSettings
} from '../mobile-tasks-view-state-types'
import type {
  MioYamlTrustPrompt,
  ProjectRepoNotInMioPrompt,
  SetupPrompt,
  TaskItem,
  WorkspaceCreateDraft,
  WorkspaceSparseDraft
} from '../mobile-tasks-project-workspace-types'

export function useMobileTasksWorkspaceAndProjectState(model: RouteAndItemStateModel) {
  // Jira/Linear issues have no repo; ask for a target instead of choosing the first.
  const [workspaceRepoPickerItem, setWorkspaceRepoPickerItem] = useState<Extract<
    TaskItem,
    { provider: 'linear' | 'jira' }
  > | null>(null)
  const workspaceDraft = screenStateFields({
    workspaceCreateDraft: useState<WorkspaceCreateDraft | null>(null),
    workspaceNameDraft: useState(''),
    workspaceLastAutoName: useState(''),
    workspaceBranchAutoName: useState(''),
    workspaceBranchNameOverride: useState<string | undefined>(undefined),
    workspaceBaseBranch: useState<BaseRefSearchResult | null>(null),
    workspaceBaseBranchQuery: useState(''),
    workspaceBaseBranchResults: useState<BaseRefSearchResult[]>([]),
    workspaceBaseBranchLoading: useState(false),
    workspaceBaseBranchError: useState(''),
    workspaceSparsePresets: useState<SparsePreset[]>([]),
    workspaceSparsePresetsLoading: useState(false),
    workspaceSparsePresetsLoaded: useState(false)
  })
  const [_workspaceSparsePresetsError, setWorkspaceSparsePresetsError] = useState('')
  const workspaceOptions = screenStateFields({
    workspaceSparseReloadKey: useState(0),
    workspaceSparsePresetId: useState<string | null>(null),
    workspaceSparseDraft: useState<WorkspaceSparseDraft | null>(null),
    workspaceSparseSaving: useState(false),
    workspaceAgent: useState<WorkspaceAgentChoice | null>(null),
    workspaceAgentOverridden: useState(false),
    workspaceDetectedAgentIds: useState<Set<string> | null>(null),
    workspaceSshState: useState<WorkspaceSshRecord | null>(null),
    workspaceSshConnecting: useState(false),
    showWorkspaceAgentPicker: useState(false),
    showWorkspaceCreateRepoPicker: useState(false),
    showWorkspaceAdvanced: useState(false),
    showWorkspaceBaseBranchPicker: useState(false),
    showWorkspaceSparsePicker: useState(false),
    linearStatusPickerItem: useState<Extract<TaskItem, { provider: 'linear' }> | null>(null),
    setupPrompt: useState<SetupPrompt | null>(null)
  })
  const [creatingKey, setCreatingKey] = useState<string | null>(null)
  const { mutatingStatus, tryBeginMutation } = useMobileTasksMutation()
  const linearDetail = screenStateFields({
    linearStates: useState<LinearState[]>([]),
    linearStatesLoading: useState(false),
    linearStatesError: useState(''),
    linearCommentDraft: useTaskCommentDraft(
      model.actionItem?.provider === 'linear' ? model.actionItem : null
    ),
    linearSubIssueTitle: useState('')
  })
  const taskSettings = screenStateFields({
    taskStateHydrated: useState(false),
    runtimeTaskSettings: useState<RuntimeTaskSettings>({}),
    trustedMioHooks: useState<PersistedTrustedMioHooks>({})
  })
  const [mioYamlTrustPrompt, setMioYamlTrustPrompt] = useState<MioYamlTrustPrompt | null>(null)
  const projectSettings = screenStateFields({
    githubProjectSettings: useState<GitHubProjectSettings>(EMPTY_GITHUB_PROJECT_SETTINGS),
    githubProjects: useState<GitHubProjectSummary[]>([]),
    githubProjectViews: useState<GitHubProjectViewSummary[]>([]),
    githubProjectTable: useState<GitHubProjectTable | null>(null),
    githubProjectLoading: useState(false),
    githubProjectError: useState(''),
    githubProjectPartialFailures: useState<GitHubProjectPartialFailure[]>([]),
    githubProjectSearch: useState(''),
    githubProjectPickerSearch: useState(''),
    githubProjectPasteInput: useState(''),
    githubProjectPasteError: useState(''),
    githubProjectPasteBusy: useState(false),
    appliedGithubProjectSearch: useState<string | undefined>(undefined),
    githubProjectSortOverride: useState<ProjectSortOverride | null>(null),
    githubProjectHiddenFieldIdsByView: useState<Record<string, string[]>>({}),
    collapsedGitHubProjectGroups: useState<Set<string>>(() => new Set()),
    showGitHubProjectPicker: useState(false),
    showGitHubProjectViewPicker: useState(false),
    // The project being picked keeps its own views, so cancelling leaves the active project's list intact.
    pendingGitHubProjectViewSelection: useState<{
      project: GitHubProjectRef
      views: GitHubProjectViewSummary[]
    } | null>(null)
  })
  const [projectRowItem, setProjectRowItem] = useState<GitHubProjectRow | null>(null)
  const [projectRowDetail, setProjectRowDetail] = useState<DetailPayload | null>(null)
  const [projectRowDetailLoading, setProjectRowDetailLoading] = useState(false)
  const [projectRowDetailError, setProjectRowDetailError] = useState('')
  const projectEdits = screenStateFields({
    projectRowDetailRefreshSeq: useState(0),
    projectTitleDraft: useState(''),
    projectBodyDraft: useState(''),
    projectCommentDraft: useProjectRowCommentDraft(projectRowItem),
    projectEditingCommentId: useState<string | null>(null),
    projectEditingCommentDraft: useState(''),
    projectReviewersDraft: useState(''),
    projectFieldDrafts: useState<Record<string, string>>({}),
    projectAvailableLabels: useState<string[]>([]),
    projectLabelsLoading: useState(false),
    projectLabelsError: useState(''),
    projectAssignableUsers: useState<GitHubAssignableUser[]>([]),
    projectAssignableUsersLoading: useState(false),
    projectAssignableUsersError: useState(''),
    projectIssueTypes: useState<GitHubIssueType[]>([]),
    projectIssueTypesLoading: useState(false),
    projectIssueTypesError: useState(''),
    projectMutating: useState(false),
    projectRepoNotInMio: useState<ProjectRepoNotInMioPrompt | null>(null)
  })
  const openProjectRowId = useRef<string | null>(null)
  const leftProjectRowError = useRef('')
  const { setError } = model
  const projectRowId = projectRowItem?.id ?? null
  useLayoutEffect(() => {
    openProjectRowId.current = projectRowId
    const left = leftProjectRowError.current
    if (projectRowId && left) {
      leftProjectRowError.current = ''
      setError((current) => (current === left ? '' : current))
    }
  }, [projectRowId, setError])
  const isProjectRowOpen = useCallback(
    (row: GitHubProjectRow) => openProjectRowId.current === row.id,
    []
  )
  const reportProjectRowError = useCallback(
    (row: GitHubProjectRow, message: string) => {
      if (isProjectRowOpen(row)) {
        setProjectRowDetailError(message)
        return
      }
      // The row was left, so the list names it; opening a row clears this again.
      const rowName = row.content.number === null ? row.content.title : `#${row.content.number}`
      leftProjectRowError.current = `${rowName}: ${message}`
      setError(leftProjectRowError.current)
    },
    [isProjectRowOpen, setError]
  )
  const patchOpenProjectRowDetail = useCallback(
    (row: GitHubProjectRow, patch: (detail: GitHubDetailPayload) => GitHubDetailPayload) => {
      if (isProjectRowOpen(row)) {
        setProjectRowDetail((current) =>
          current?.provider === 'github' ? patch(current) : current
        )
      }
    },
    [isProjectRowOpen]
  )
  const projectRowHandoff = useBottomDrawerFollowUp(() => setProjectRowItem(null))
  const repoPickerHandoff = useBottomDrawerFollowUp(() => setWorkspaceRepoPickerItem(null))

  return {
    ...model,
    projectRowHandoff,
    repoPickerHandoff,
    workspaceRepoPickerItem,
    setWorkspaceRepoPickerItem,
    ...workspaceDraft,
    _workspaceSparsePresetsError,
    setWorkspaceSparsePresetsError,
    ...workspaceOptions,
    // A created workspace's review, including its approved run, keeps its item busy until it settles.
    creatingKey: creatingKey ?? (mioYamlTrustPrompt?.created ? mioYamlTrustPrompt.item.key : null),
    setCreatingKey,
    mutatingStatus,
    tryBeginMutation,
    ...linearDetail,
    ...taskSettings,
    mioYamlTrustPrompt,
    setMioYamlTrustPrompt,
    ...projectSettings,
    projectRowItem,
    setProjectRowItem,
    isProjectRowOpen,
    reportProjectRowError,
    patchOpenProjectRowDetail,
    projectRowDetail,
    setProjectRowDetail,
    projectRowDetailLoading,
    setProjectRowDetailLoading,
    projectRowDetailError,
    setProjectRowDetailError,
    ...projectEdits
  }
}

export type WorkspaceAndProjectStateModel = ReturnType<
  typeof useMobileTasksWorkspaceAndProjectState
>

export function useMobileTasksMutation() {
  const inFlight = useRef(false)
  const [mutatingStatus, setMutatingStatus] = useState(false)
  const tryBeginMutation = useCallback(() => {
    if (inFlight.current) {
      return null
    }
    inFlight.current = true
    setMutatingStatus(true)
    let finished = false
    return () => {
      if (finished) {
        return
      }
      finished = true
      inFlight.current = false
      setMutatingStatus(false)
    }
  }, [])
  return { mutatingStatus, tryBeginMutation }
}
