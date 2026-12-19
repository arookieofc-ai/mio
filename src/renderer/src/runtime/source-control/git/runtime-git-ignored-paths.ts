import type { RuntimeGitContext } from './runtime-git-client-context'
import { resolveLocalWorktreePath } from './runtime-git-client-context'
import { GIT_CHECK_IGNORE_RPC_PATH_LIMIT } from '../../../../../shared/git/paths/git-check-ignore-stdio'
import { runtimeEnvironmentPairingChangedError } from '../../rpc/environment-revisions/runtime-environment-pairing-refresh'
import {
  getRuntimeEnvironmentRegistration,
  getRuntimeEnvironmentRevision
} from '../../rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '../../rpc/calls/runtime-rpc-call'
import { toRuntimeWorktreeSelector } from '../../rpc/targets/runtime-worktree-selector'

export async function getRuntimeGitIgnoredPaths(
  context: RuntimeGitContext,
  paths: string[],
  signal?: AbortSignal
): Promise<string[]> {
  const target = context.target
  if (paths.length === 0) {
    return []
  }
  if (target.kind === 'local' || !context.worktreeId) {
    return window.api.git.checkIgnored({
      worktreePath: resolveLocalWorktreePath(context),
      connectionId: context.connectionId,
      paths
    })
  }
  const environmentId = target.kind === 'environment' ? target.environmentId : null
  const registration =
    environmentId === null ? undefined : getRuntimeEnvironmentRegistration(environmentId)
  const pairingRevision =
    environmentId === null ? undefined : getRuntimeEnvironmentRevision(environmentId)
  const worktree = toRuntimeWorktreeSelector(context.worktreeId)
  const check = (batch: string[]) =>
    callRuntimeRpc<string[]>(
      target,
      'git.checkIgnored',
      { worktree, paths: batch },
      {
        timeoutMs: 15_000,
        admissionSignal: signal,
        ...(pairingRevision === undefined
          ? {}
          : { expectedEnvironmentPairingRevision: pairingRevision })
      }
    )
  const limit = GIT_CHECK_IGNORE_RPC_PATH_LIMIT
  if (paths.length <= limit) {
    return check(paths)
  }

  const ignored: string[] = []
  // Start with the smallest batch so superseded refreshes send fewer paths.
  const firstSize = paths.length % limit || limit
  let start = 0
  for (let end = firstSize; end <= paths.length; end += limit) {
    const batch = await check(paths.slice(start, end))
    ignored.push(...batch)
    start = end
  }
  if (
    environmentId !== null &&
    (pairingRevision === undefined ||
      getRuntimeEnvironmentRegistration(environmentId) !== registration ||
      getRuntimeEnvironmentRevision(environmentId) !== pairingRevision)
  ) {
    throw runtimeEnvironmentPairingChangedError()
  }
  return ignored
}
