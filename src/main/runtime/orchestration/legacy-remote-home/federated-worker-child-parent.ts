import type { MioRuntimeService } from '../../mio-runtime'
import type { OrchestrationEntryCaller } from '../addressing/orchestration-caller-identity'
import { OrchestrationError } from '../orchestration-error'
import { readCallerStoreInstallationId } from '../../hosts/platform-probe/host-descriptor'
import { getCanonicalUserDataPath } from '../../../persistence/loading-store/user-data-path'
import type { CrossStoreParentRef } from '../../../../shared/worktree/lineage-types'
import { supportsCrossStoreLineage } from '../../../../shared/remote-runtime/protocol/worktree-runtime-capabilities'
import { MIO_SESSION_ADDRESS_PREFIX } from '../../../../shared/agent-session/identity/mio-session-address-prefix'
import { resolveDispatchCallerWorktreeId } from '../../rpc/methods/orchestration/orchestration-caller-workspace'

const sessionIdOf = (from: string): string | undefined =>
  from.startsWith(MIO_SESSION_ADDRESS_PREFIX)
    ? from.slice(MIO_SESSION_ADDRESS_PREFIX.length)
    : undefined

/**
 * The parent a `--on <server>` worktree nests under on this machine: the coordinator's workspace
 * for `new-child`, while `new-top-level` stays unnested. A server without cross-machine parents
 * still gets the worker, as a top-level worktree with a warning.
 */
export async function resolveFederatedChildParent(args: {
  runtime: Pick<
    MioRuntimeService,
    | 'showTerminal'
    | 'getOrchestrationDispatchAuthority'
    | 'showManagedWorktree'
    | 'resolveCallerParentForAnotherStore'
    | 'getRuntimeId'
  >
  worktree: 'new-child' | 'new-top-level'
  from: string
  callerSession: OrchestrationEntryCaller | undefined
  serverCapabilities: readonly string[] | undefined
  serverName: string
}): Promise<
  | { crossStoreParent: CrossStoreParentRef; crossStoreParentInferredFrom: 'orchestration-context' }
  | { warning: string }
  | undefined
> {
  const { runtime } = args
  const topLevel = args.worktree === 'new-top-level'
  // Orchestration's caller authority picks the workspace; the shared builder verifies and names it.
  // A caller it can't place starts top-level, as new-top-level always did.
  const callerId = await resolveDispatchCallerWorktreeId(
    runtime,
    args.from,
    args.callerSession
  ).catch((error: unknown) => {
    if (topLevel) {
      return undefined
    }
    throw error
  })
  if (callerId === undefined) {
    return undefined
  }
  if (topLevel) {
    return undefined
  }
  const notNested = async (why: string) => {
    const name = await runtime
      .showManagedWorktree(`id:${callerId}`)
      .then((worktree) => worktree.displayName || worktree.id)
      .catch(() => callerId)
    return { warning: `Not nested under ${name}: ${why}, so the worktree was created top-level.` }
  }
  if (!supportsCrossStoreLineage(args.serverCapabilities)) {
    return notNested(`${args.serverName} needs an Mio update to nest across machines`)
  }
  const callerAgentSessionId = sessionIdOf(args.from)
  const resolved = await runtime.resolveCallerParentForAnotherStore(
    {
      envParentWorkspace: `id:${callerId}`,
      ...(callerAgentSessionId ? { callerAgentSessionId } : {})
    },
    await readCallerStoreInstallationId(runtime.getRuntimeId(), getCanonicalUserDataPath())
  )
  if ('reason' in resolved) {
    throw new OrchestrationError(
      'invalid_argument',
      `--worktree new-child can't nest under this workspace: ${resolved.reason} Use --worktree new-top-level.`
    )
  }
  return {
    crossStoreParent: resolved.parent,
    crossStoreParentInferredFrom: 'orchestration-context'
  }
}

/** The attach fields for a resolved parent; older servers strip the source and record a CLI parent. */
export function federatedAttachParent(
  childParent: Awaited<ReturnType<typeof resolveFederatedChildParent>>
): {
  crossStoreParent?: CrossStoreParentRef
  crossStoreParentInferredFrom?: 'orchestration-context'
} {
  return childParent && 'crossStoreParent' in childParent
    ? {
        crossStoreParent: childParent.crossStoreParent,
        crossStoreParentInferredFrom: childParent.crossStoreParentInferredFrom
      }
    : {}
}
