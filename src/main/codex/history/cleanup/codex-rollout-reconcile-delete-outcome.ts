import {
  recordCodexReconciliationIssue,
  type RolloutDeleteTotals
} from './codex-rollout-reconcile-checks'
import type { CodexRolloutReconcileResult } from './codex-rollout-state-reconciliation'
import type { CodexRolloutDeleteOutcome } from './codex-rollout-delete-target'
import type { CodexRolloutDeleteKeptCounts } from './codex-rollout-workspace-references'

export function applyCodexRolloutReconciliationOutcome(args: {
  reconciliation: CodexRolloutReconcileResult
  result: RolloutDeleteTotals
  kept: CodexRolloutDeleteKeptCounts
}): 'continue' | CodexRolloutDeleteOutcome {
  const { reconciliation, result, kept } = args
  if (reconciliation.outcome === 'no-state-db') {
    return 'continue'
  }
  if (reconciliation.outcome === 'skipped') {
    result.codexReconciliation = recordCodexReconciliationIssue(
      result.codexReconciliation,
      'skipped',
      reconciliation.reason
    )
    kept.codexReconciliationSkipped += 1
    return 'done'
  }
  if (reconciliation.outcome === 'failed') {
    result.codexReconciliation = recordCodexReconciliationIssue(
      result.codexReconciliation,
      'failed',
      reconciliation.reason
    )
    result.failed += 1
    return 'done'
  }
  if (reconciliation.outcome === 'blocked') {
    if (typeof reconciliation.block !== 'string') {
      return reconciliation.block
    }
    if (reconciliation.block === 'spawnedChild') {
      kept.spawnedChild += 1
    } else if (reconciliation.block === 'protected') {
      kept.protectedRoot += 1
    } else if (reconciliation.block === 'changedMidCheck') {
      kept.changedMidCheck += 1
    } else {
      kept.openInCodex += 1
    }
    return 'done'
  }
  return 'continue'
}
