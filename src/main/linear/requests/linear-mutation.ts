import { errorMessage } from '../../../shared/errors/error-message'
import { taskProviderFailure } from '../../../shared/work-items/task-provider-failure'
import {
  getClients,
  isAuthError,
  type LinearClientForWorkspace
} from '../accounts/linear-account-client'
import { clearToken } from '../accounts/linear-token-store'
import { acquire, release } from './linear-request-concurrency'

type MutationFailure = { ok: false; error: string }

export async function runLinearMutation<T extends { ok: true } | MutationFailure>(
  workspaceId: string | null | undefined,
  write: (entry: LinearClientForWorkspace) => Promise<T>
): Promise<T | MutationFailure> {
  const entry = (await getClients(workspaceId))[0]
  if (!entry) {
    return taskProviderFailure('linear.notConnected', 'Not connected to Linear')
  }

  await acquire()
  try {
    return await write(entry)
  } catch (error) {
    if (isAuthError(error)) {
      await clearToken(entry.workspace.id)
      throw error
    }
    return { ok: false, error: errorMessage(error) }
  } finally {
    release()
  }
}
