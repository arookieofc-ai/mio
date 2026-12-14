import { disabledPrimaryAction } from './source-control-primary-action-presentation'
import type {
  SourceControlPrimaryActionDecision,
  SourceControlPrimaryActionDecisionInputs
} from './source-control-primary-action-decision-types'

export function resolveSourceControlPrimaryActionDuringRemoteOp(
  inputs: SourceControlPrimaryActionDecisionInputs,
  resolveWithoutRemoteOp: (
    inputs: SourceControlPrimaryActionDecisionInputs
  ) => SourceControlPrimaryActionDecision
): SourceControlPrimaryActionDecision {
  const { inFlightRemoteOpKind, hasUnresolvedConflicts } = inputs
  const candidate = resolveWithoutRemoteOp({ ...inputs, isRemoteOperationActive: false })
  const inFlightIsPrimaryKind =
    inFlightRemoteOpKind === 'push' ||
    inFlightRemoteOpKind === 'pull' ||
    inFlightRemoteOpKind === 'sync' ||
    inFlightRemoteOpKind === 'publish'

  if (inFlightRemoteOpKind === 'force_push') {
    return {
      ...disabledPrimaryAction('push', 'force_push_in_progress', 'force_push'),
      requiresForceWithLease: true
    }
  }

  if (inFlightIsPrimaryKind && candidate.kind !== inFlightRemoteOpKind) {
    return disabledPrimaryAction(inFlightRemoteOpKind, 'action_in_progress')
  }

  const titleIntent = hasUnresolvedConflicts
    ? 'resolve_conflicts_before_commit'
    : candidate.kind === 'commit'
      ? 'remote_operation_blocks_commit'
      : 'remote_operation_in_progress'

  return {
    ...candidate,
    titleIntent,
    disabled: true
  }
}
