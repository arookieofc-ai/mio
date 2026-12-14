import type { RuntimeWorktreeRemoveResult } from '../../shared/worktree/catalog/runtime-worktree-contracts'
import type { RuntimeRpcSuccess } from '../../shared/remote-runtime/rpc/runtime-rpc-envelope'
import { printResult } from '../output/command-result-output'

type RemovalWithCheckoutKeep = RuntimeWorktreeRemoveResult & {
  replacementCheckoutAtPath?: boolean
  replacementCheckoutUnconfirmed?: boolean
}

type KeptCheckoutCertainty = 'none' | 'listed' | 'unconfirmed'

function keptCheckoutCertainty(value: RemovalWithCheckoutKeep): KeptCheckoutCertainty {
  if (value.removed || !value.replacementCheckoutAtPath) {
    return 'none'
  }
  return value.replacementCheckoutUnconfirmed ? 'unconfirmed' : 'listed'
}

/** A kept workspace exits 1 so `worktree rm && next` does not run next. */
export function printWorktreeRemovalOutcome(
  response: RuntimeRpcSuccess<RuntimeWorktreeRemoveResult>,
  json: boolean
): void {
  const kept = keptCheckoutCertainty(response.result)
  printResult(response, json, (value) => formatOutcome(value, kept))
  if (kept !== 'none') {
    process.exitCode = 1
  }
}

function formatOutcome(value: RemovalWithCheckoutKeep, kept: KeptCheckoutCertainty): string {
  if (kept === 'unconfirmed') {
    return "removed: false\nCouldn't check with Git, so Mio kept the workspace."
  }
  if (kept === 'listed') {
    return 'removed: false\nGit lists a checkout at this path, so Mio kept the workspace.'
  }
  if (value.removing) {
    return 'removed: false\nMio is still deleting the checkout in the background.'
  }
  return value.removed === true ? 'removed: true' : 'Removal is not confirmed.'
}
