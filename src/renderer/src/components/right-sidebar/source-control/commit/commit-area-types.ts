import type {
  DropdownActionKind,
  DropdownEntry
} from '../../../../../../shared/source-control/dropdown/source-control-dropdown-item-types'
import type { PrimaryAction, RemoteOpKind } from '../review/source-control-primary-action-types'
import type { SourceControlPushRecovery } from '../sync/push-recovery'
import type {
  SourceControlActionRecipe,
  SourceControlLaunchActionId
} from '../../../../../../shared/source-control/ai/recipes/source-control-ai-actions'
import type { SourceControlAiWriteTarget } from '../../../../../../shared/source-control/ai/settings/source-control-ai-recipe-save'

export type CreatePrIntentNotice = {
  message: string
  tone: 'muted' | 'destructive'
  action?: 'settings'
}

type CommitNoticeInputs = {
  worktreeId: string | null
  groupId: string | null
  connectionId?: string | null
  repoId?: string | null
  launchPlatform?: NodeJS.Platform
  commitError: string | null
  commitFailureRecoveryPrompt: string | null
  pushRecovery: SourceControlPushRecovery | null
  remoteActionError: string | null
  createPrIntentNotice?: CreatePrIntentNotice | null
  isFixingCommitFailureWithAI: boolean
  isFixingPushFailureWithAI: boolean
  sourceControlAiActionsVisible: boolean
  generateError: string | null
  fixCommitFailureRecipe?: SourceControlActionRecipe
  fixPushFailureRecipe?: SourceControlActionRecipe
  onSaveLaunchActionDefault?: (
    target: SourceControlAiWriteTarget,
    actionId: SourceControlLaunchActionId,
    recipe: SourceControlActionRecipe
  ) => void | Promise<void>
  onOpenSourceControlAiSettings?: () => void
  onFixCommitFailureWithAI: (promptOverride?: string) => Promise<boolean> | boolean
  onFixPushFailureWithAI: (promptOverride?: string) => Promise<boolean> | boolean
}

export type CommitAreaProps = CommitNoticeInputs & {
  commitMessage: string
  // Next step for whitespace-twin divergence, shown under the action.
  divergedTwinsNotice?: string | null
  isCommitting: boolean
  isCreatingPr?: boolean
  isCreatePrIntentInFlight?: boolean
  showComposer?: boolean
  aiAgentConfigured: boolean
  isGenerating: boolean
  stagedCount: number
  hasPartiallyStagedChanges: boolean
  hasUnresolvedConflicts: boolean
  isRemoteOperationActive: boolean
  inFlightRemoteOpKind: RemoteOpKind | null
  primaryAction: PrimaryAction
  dropdownItems: DropdownEntry[]
  onCommitMessageChange: (message: string) => void
  onGenerate: () => void
  onCancelGenerate: () => void
  onPrimaryAction: () => void
  onDropdownAction: (kind: DropdownActionKind) => void
}

/** Notice-strip subset of {@link CommitAreaProps}, plus the commit-failure fields CommitArea derives locally. */
export type CommitNoticesProps = CommitNoticeInputs & {
  commitFailureSummary: string | null
  commitFailureKindLabel: string | null
  hasCommitFailureDetails: boolean
}
