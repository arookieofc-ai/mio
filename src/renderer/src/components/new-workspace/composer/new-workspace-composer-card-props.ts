import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../../shared/agent-launch/picker/agent-launch-picker'
import type { AgentComboboxSurfaceRows } from '@/components/agent/agent-combobox-surface-items'
import type { ComposerAgentRows } from '@/hooks/composer-state/card-projection/composer-agent-rows-target'
import type RepoCombobox from '@/components/repo/RepoCombobox'
import type { NewWorkspaceProjectOption } from '@/lib/workspace/creation/new-workspace-project-options'
import type { ProjectHostSetupOption } from '@/lib/workspace/creation/project-host-setup-options'
import type { SetupConfig } from '../../../../../shared/workspace-setup/hooks/mio-hook-setup-config'
import type { WorkspaceCreateErrorDisplay } from '@/lib/workspace/creation/workspace-create-error-format'
import type { SmartNameMode } from '../../../../../shared/new-workspace/smart-workspace-source-results'

import type { SmartWorkspaceNameSelection } from '@/components/new-workspace/name-field/smart-workspace-name-field-model'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import type { GitLabWorkItem } from '../../../../../shared/gitlab/gitlab-types'
import type { JiraIssue } from '../../../../../shared/jira/jira-types'
import type { LinearIssue } from '../../../../../shared/linear/issue-types'
import type { SetupAgentStartupPolicy } from '../../../../../shared/workspace-setup/mio-yaml-hook-types'
import type { SparsePreset } from '../../../../../shared/worktree/create-types'
import type { SshConnectionStatus } from '../../../../../shared/remote-runtime/ssh/ssh-types'
import type { TaskSourceContext } from '../../../../../shared/work-items/task-source-context'
import type { AddRepoDialogEntryRequest } from '@/components/sidebar/project-admission/dialog/add-repo-dialog-types'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

import type { EphemeralVmRecipeOption } from '../run-target/run-target-options'

export type RepoOption = React.ComponentProps<typeof RepoCombobox>['repos'][number]

export const EMPTY_PROJECT_OPTIONS: NewWorkspaceProjectOption[] = []
export const EMPTY_PROJECT_HOST_SETUP_OPTIONS: ProjectHostSetupOption[] = []
export const EMPTY_EPHEMERAL_VM_RECIPES: EphemeralVmRecipeOption[] = []

type ComposerBranchProps = {
  repoId: string
  name: string
  onNameValueChange: (value: string) => void
  smartNameSelection: SmartWorkspaceNameSelection | null
  selectedRepoIsGit: boolean
  branchesEnabled?: boolean
  canReuseSelectedBranch: boolean
  branchNameOverride: string | undefined
  onBranchNameOverrideChange: (value: string | undefined) => void
}

export type ComposerNameProps = ComposerBranchProps & {
  nameInputRef?: React.RefObject<HTMLInputElement | null>
  eligibleRepos: readonly RepoOption[]
  selectedRepo?: RepoOption | null
  onRepoChange: (value: string) => void
  onSmartGitHubItemSelect: (item: GitHubWorkItem) => void
  onSmartGitLabItemSelect: (item: GitLabWorkItem) => void
  onSmartBranchSelect: (refName: string, localBranchName: string) => void
  onSmartLinearIssueSelect: (issue: LinearIssue) => void
  onSmartJiraIssueSelect?: (issue: JiraIssue, sourceContext: TaskSourceContext) => void
  onOpenJiraSettings?: () => void
  onClearSmartNameSelection: () => void
  smartNameGitHubSourceContext?: TaskSourceContext | null
  smartNameJiraSourceContext?: TaskSourceContext | null
  selectedRepoRequiresConnection: boolean
  repoBackedSourcesDisabled?: boolean
  repoBackedSearchRepos?: readonly RepoOption[]
  allowSmartNameAddProject?: boolean
  smartNameRepoSwitchTarget?: 'project' | 'task-source'
  onSmartNameModeChange?: (mode: SmartNameMode) => void
  smartNameMode?: SmartNameMode
  forkPushWarning: string | null
  reuseSelectedBranch: boolean
  reuseEligibleBranch?: string | null
  onReuseSelectedBranchChange: (next: boolean) => void
  onOpenSelectedBranchWorkspace?: () => void
  baseBranch?: string
  onBaseBranchChange?: (value: string | undefined) => void
  startFromResetHint?: string | null
}

export type ComposerAdvancedProps = ComposerBranchProps & {
  advancedOpen: boolean
  setupChoiceRevealRequest: number
  onSetupChoiceRevealed: () => void
  parentWorktreeId?: string | null
  onParentWorktreeIdChange?: (value: string | null) => void
  selectedRepoExecutionHostId?: ExecutionHostId | null
  selectedRepoProjectId?: string | null
  activeFolderWorkspaceId?: string | null
  note: string
  onNoteChange: (value: string) => void
  setupControlsEnabled?: boolean
  setupConfig: SetupConfig | null
  requiresExplicitSetupChoice: boolean
  resolvedSetupDecision: 'run' | 'skip' | null
  onSetupDecisionChange: (value: 'run' | 'skip') => void
  setupAgentStartupPolicy: SetupAgentStartupPolicy
  onSetupAgentStartupPolicyChange: (value: SetupAgentStartupPolicy) => void
  setupDecision: 'run' | 'skip' | null
  shouldWaitForSetupCheck: boolean
  sparseControlsEnabled?: boolean
  sparsePresets: SparsePreset[]
  sparseSelectedPresetId: string | null
  onSparseSelectPreset: (preset: SparsePreset | null) => void
  canUseSparseCheckout: boolean
}

export type ComposerProjectProps = Pick<ComposerNameProps, 'selectedRepoRequiresConnection'> &
  Pick<ComposerAdvancedProps, 'selectedRepoExecutionHostId'> & {
    projectOptions?: NewWorkspaceProjectOption[]
    selectedProjectId?: string | null
    onProjectChange: (value: string) => void
    projectError: string | null
    showAddProjectButton?: boolean
    projectLabel?: string
    projectPlaceholder?: string
    emptyProjectMessage?: string
    selectedRepoConnectionId: string | null
    selectedRepoConnectInProgress: boolean
    onConnectSelectedRepo: () => Promise<void>
    selectedProjectHostSetupId?: string | null
    onEphemeralVmRecipeChange?: (recipeId: string | null) => void
    selectedEphemeralVmRecipeId?: string | null
    ephemeralVmRecipeError?: string | null
  }

export type ComposerFooterProps = {
  createError: WorkspaceCreateErrorDisplay | null
  showCreateMultiple?: boolean
  createMultiple?: boolean
  onCreateMultipleChange?: (next: boolean) => void
  onCreate: () => void
  createDisabled: boolean
  creating: boolean
  primaryActionLabel: string
}

export type ComposerAgentProps = Pick<ComposerAdvancedProps, 'advancedOpen'> &
  Pick<ComposerFooterProps, 'createDisabled' | 'onCreate'> & {
    quickAgent: TuiAgent | null
    agentSurfaceRows?: AgentComboboxSurfaceRows
    agentPickerDraft?: AgentPickerDraft
    agentSetupDisabled?: boolean
    onQuickAgentChange: (
      agent: TuiAgent | null,
      surface?: AgentComboboxSurfaceRows['surface'],
      draft?: AgentPickerDraft,
      entry?: AgentPickerEntry
    ) => void
    /** Where the quick agent would start; null keeps the picker's plain agent list. */
    agentRows?: ComposerAgentRows | null
    onOpenAgentSettings: (invoker: HTMLButtonElement) => void
    onToggleAdvanced: () => void
  }

export type NewWorkspaceComposerCardProps = ComposerNameProps &
  ComposerAdvancedProps &
  ComposerProjectProps &
  ComposerFooterProps &
  ComposerAgentProps & {
    contextualTourSource?: string
    containerClassName?: string
    contentClassName?: string
    selectedRepoPath?: string | null
    onNativeFileDrop?: (paths: string[], isCurrent: () => boolean) => Promise<void>
    composerRef?: React.RefObject<HTMLDivElement | null>
    onComposerNodeChange?: (node: HTMLDivElement | null) => void
    projectHostSetupOptions?: ProjectHostSetupOption[]
    onProjectHostSetupChange?: (setupId: string) => void
    ephemeralVmRecipes?: EphemeralVmRecipeOption[]
    detectedAgentIds: Set<TuiAgent> | null
    selectedRepoSshStatus: SshConnectionStatus | null
    onAddProjectOverride?: () => void
    onAddProjectEntryRequest?: (request: AddRepoDialogEntryRequest) => void
    onNestedDialogOpenChange?: (open: boolean) => void
  }
