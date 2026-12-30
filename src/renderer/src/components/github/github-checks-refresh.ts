import type { Dispatch, SetStateAction } from 'react'
import { toast } from 'sonner'
import { readPRCheckRefreshOwner } from '@/lib/source-control/checks/pr-check-refresh-owner'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { getGitHubRuntimeRepoId } from '@/lib/work-items/github/github-source-runtime-context'
import type { GitHubWorkItem } from '../../../../shared/github/work-items/work-item-types'
import type { PRCheckDetail } from '../../../../shared/github/checks/check-types'
import {
  resetGitHubChecksTabForSource,
  updateGitHubChecksTabLocalChecks,
  type GitHubChecksContextOwner
} from './github-checks-tab-state'
import type { GitHubChecksRequestContext } from './github-checks-request-context'

export type GitHubChecksRefreshContext = GitHubChecksRequestContext & {
  headSha: string | undefined
  committedChecksContextOwnerRef: { current: GitHubChecksContextOwner }
  nextChecksRefreshRequestIdRef: { current: number }
  activeChecksRefreshRequestIdRef: { current: number | null }
  setRefreshingOwner: Dispatch<
    SetStateAction<{ contextOwner: GitHubChecksContextOwner; requestId: number } | null>
  >
  onOwnerUpdated?: (item: GitHubWorkItem) => void
  onChecksUpdated: (checks: PRCheckDetail[]) => void
}

export async function refreshGitHubChecks(
  ctx: GitHubChecksRefreshContext,
  expectedContextOwner: GitHubChecksContextOwner | undefined,
  copy: { missingRepository: () => string; failed: () => string }
): Promise<PRCheckDetail[] | null> {
  if (!ctx.canUseChecksRepoContext) {
    toast.error(copy.missingRepository())
    return null
  }
  const refreshContextOwner = expectedContextOwner ?? ctx.committedChecksContextOwnerRef.current
  if (ctx.committedChecksContextOwnerRef.current !== refreshContextOwner) {
    return null
  }
  const refreshRequestId = ++ctx.nextChecksRefreshRequestIdRef.current
  ctx.activeChecksRefreshRequestIdRef.current = refreshRequestId
  ctx.setRefreshingOwner({ contextOwner: refreshContextOwner, requestId: refreshRequestId })
  try {
    const observation = await readPRCheckRefreshOwner({
      repoPath: ctx.repoPath,
      repoId: ctx.repoId ?? ctx.itemRepoId ?? ctx.item.repoId,
      sourceContext: ctx.sourceContext,
      ownerRepo: ctx.prRepo,
      item: ctx.item,
      accepts: () =>
        ctx.mountedRef.current &&
        ctx.committedChecksContextOwnerRef.current === refreshContextOwner &&
        ctx.activeChecksRefreshRequestIdRef.current === refreshRequestId
    })
    if (!observation.current()) {
      return null
    }
    if (observation.owner) {
      ctx.onOwnerUpdated?.(observation.owner)
    }
    const nextChecks = await (ctx.runtimeHost
      ? callRuntimeRpc<PRCheckDetail[]>(
          { kind: 'environment', environmentId: ctx.runtimeHost.environmentId },
          'github.prChecks',
          {
            repo: getGitHubRuntimeRepoId(
              ctx.sourceContext,
              ctx.repoId ?? ctx.itemRepoId ?? ctx.item.repoId
            ),
            prNumber: ctx.itemNumber ?? ctx.item.number,
            headSha: observation.owner?.headSha ?? ctx.headSha,
            prRepo: ctx.prRepo,
            noCache: true,
            wakeWslDistro: true
          },
          { timeoutMs: 30_000, ...observation.rpcOptions }
        )
      : window.api.gh.prChecks({
          repoPath: ctx.repoPath ?? '',
          repoId: ctx.repoId ?? undefined,
          sourceContext: ctx.sourceContext,
          prNumber: ctx.itemNumber ?? ctx.item.number,
          headSha: observation.owner?.headSha ?? ctx.headSha,
          prRepo: ctx.prRepo,
          noCache: true,
          wakeWslDistro: true
        }))
    if (
      !observation.current() ||
      !ctx.mountedRef.current ||
      ctx.committedChecksContextOwnerRef.current !== refreshContextOwner ||
      ctx.activeChecksRefreshRequestIdRef.current !== refreshRequestId
    ) {
      return null
    }
    ctx.setChecksState((current) =>
      current.contextOwner === refreshContextOwner
        ? updateGitHubChecksTabLocalChecks(resetGitHubChecksTabForSource(current), nextChecks)
        : current
    )
    ctx.onChecksUpdated(nextChecks)
    return nextChecks
  } catch (err) {
    if (
      ctx.mountedRef.current &&
      ctx.committedChecksContextOwnerRef.current === refreshContextOwner &&
      ctx.activeChecksRefreshRequestIdRef.current === refreshRequestId
    ) {
      toast.error(err instanceof Error ? err.message : copy.failed())
    }
    return null
  } finally {
    if (ctx.activeChecksRefreshRequestIdRef.current === refreshRequestId) {
      ctx.activeChecksRefreshRequestIdRef.current = null
    }
    if (ctx.mountedRef.current) {
      ctx.setRefreshingOwner((current) =>
        current?.requestId === refreshRequestId ? null : current
      )
    }
  }
}
