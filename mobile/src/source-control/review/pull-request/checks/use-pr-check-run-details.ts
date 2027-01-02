import { useCallback, useState } from 'react'
import { useLatestLayoutRefAlways } from '../../../../hooks/use-latest-ref'
import type { PRCheckDetail } from '../../../../../../src/shared/github/checks/check-types'
import { fetchPRCheckDetails } from '../../github-operations/github-pr-rpc'
import type { GitHubPrRepoSlug } from '../../github-operations/github-pr-repo-slug'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import type { DetailEntry } from './PRCheckDetail'
import { prCheckKey } from './pr-checks-presentation'
import type { PrTabScope } from '../pr-tab-requests'

const NO_DETAILS: Record<string, DetailEntry> = {}

// Check details outlive the Checks screen, so going back and in again does not refetch them; they belong to one
// PR incarnation, so a held read for fork A can never fill upstream B or a later A again.
export function usePrCheckRunDetails({
  owner: detailsOwner,
  client,
  worktreeId,
  prRepo
}: {
  owner: PrTabScope
  client: RpcClient | null
  worktreeId: string
  prRepo: GitHubPrRepoSlug | null
}) {
  const [detailsState, setDetailsState] = useState<{
    owner: PrTabScope
    entries: Record<string, DetailEntry>
  }>({ owner: detailsOwner, entries: {} })
  const checkDetails = detailsState.owner === detailsOwner ? detailsState.entries : NO_DETAILS
  // Read through a ref so the fetch starts here, not inside a state updater React may replay.
  const checkDetailsRef = useLatestLayoutRefAlways(checkDetails)
  const ensureCheckDetail = useCallback(
    (check: PRCheckDetail, options?: { wakeWslDistro?: boolean }) => {
      const key = prCheckKey(check)
      const existing = checkDetailsRef.current[key]
      const wakeWslDistro = options?.wakeWslDistro === true
      if (
        !client ||
        existing?.status === 'loaded' ||
        (existing?.status === 'loading' && (existing.wakeWslDistro || !wakeWslDistro))
      ) {
        return
      }
      const loading: DetailEntry = { status: 'loading', wakeWslDistro }
      checkDetailsRef.current = { ...checkDetailsRef.current, [key]: loading }
      setDetailsState((prev) => ({
        owner: detailsOwner,
        entries: { ...(prev.owner === detailsOwner ? prev.entries : NO_DETAILS), [key]: loading }
      }))
      void fetchPRCheckDetails(client, worktreeId, {
        checkRunId: check.checkRunId,
        workflowRunId: check.workflowRunId,
        checkName: check.name,
        url: check.url,
        prRepo,
        wakeWslDistro
      })
        .then((outcome): DetailEntry =>
          outcome.ok
            ? { status: 'loaded', details: outcome.result }
            : { status: 'error', message: outcome.error }
        )
        .catch((err: unknown): DetailEntry => ({ status: 'error', message: String(err) }))
        .then((entry) =>
          setDetailsState((current) =>
            current.owner === detailsOwner && current.entries[key] === loading
              ? { owner: detailsOwner, entries: { ...current.entries, [key]: entry } }
              : current
          )
        )
    },
    [client, detailsOwner, prRepo, worktreeId]
  )

  return { checkDetails, ensureCheckDetail }
}
