import {
  isStructuredSessionForceDeleteReason,
  isSubmoduleWorktreeRemovalRefusal,
  type WorktreeForceDeleteReason
} from '../../../../../../shared/worktree/removal/removal'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { getSubmoduleRemovalRefusalCopy } from './delete-worktree-toast'
import type { Translate } from '../../../../i18n/use-translate'

export function describeWorktreeDeleteError(
  error: string,
  t?: Translate,
  storedReason: WorktreeForceDeleteReason | null = null
): string {
  // A stored session reason came from proof; submodule text in its path must not replace it.
  if (isStructuredSessionForceDeleteReason(storedReason)) {
    return error
  }
  return isSubmoduleWorktreeRemovalRefusal(error) ? getSubmoduleRemovalRefusalCopy(t) : error
}

type StoredDeleteState = {
  isDeleting: boolean
  error: string | null
  forceDeleteReason?: WorktreeForceDeleteReason | null
}

/** The stored reason describes only the store's own error, never the host-listed one shown over it. */
function storedReasonForShownError(
  row: Pick<Worktree, 'removalError'> | null | undefined,
  state: StoredDeleteState | undefined
): WorktreeForceDeleteReason | null {
  const showingHostListedError = Boolean(row?.removalError && !state?.isDeleting)
  return showingHostListedError ? null : (state?.forceDeleteReason ?? null)
}

/** Prefer the host-listed delete error so stale renderer state cannot hide it in any view. */
export function getWorktreeDeleteErrorToShow(
  row: Pick<Worktree, 'removalError'> | null | undefined,
  state: StoredDeleteState | undefined,
  t?: Translate
): string | null {
  const error = row?.removalError && !state?.isDeleting ? row.removalError : (state?.error ?? null)
  return error === null
    ? null
    : describeWorktreeDeleteError(error, t, storedReasonForShownError(row, state))
}
