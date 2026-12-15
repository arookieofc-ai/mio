import type {
  SourceControlPrimaryActionDecisionInputs,
  SourceControlPrimaryActionKind,
  SourceControlRemoteOpKind
} from '../../../../../../shared/source-control/decisions/source-control-primary-action-decision-types'

// Exclude dropdown-only compound kinds so primary dispatch remains exhaustive over actions it can emit.
export type PrimaryActionKind = SourceControlPrimaryActionKind

// Track dropdown remote operations too: Force Push maps to primary Push, while Fetch preserves its natural primary label.
export type RemoteOpKind = SourceControlRemoteOpKind

export type PrimaryAction = {
  kind: PrimaryActionKind
  label: string
  title: string
  disabled: boolean
  isWaitingForRemoteOperation?: boolean
  // Primary Push face is Force Push; dispatch must take the lease-force path.
  requiresForceWithLease?: boolean
}

export type PrimaryActionInputs = SourceControlPrimaryActionDecisionInputs & {
  isRemoteOperationInAnotherWorktree?: boolean
}
