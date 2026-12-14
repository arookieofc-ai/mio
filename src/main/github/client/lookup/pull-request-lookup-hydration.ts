import type { GitHubRepositoryIdentity as OwnerRepo } from '../../../../shared/github/repositories/repository-identity'
import type { GhExecOptions } from './../github-exec-scope'
import { ownerRepoFromPullRequestUrl } from '../github-exec-scope'
import { isNoPullRequestError } from '../gh-error-predicates'
import { ghExecFileAsync } from '../../../git/command-runner/hosted-cli/gh-exec-file'
import { noteRepositoryRateLimitSpend } from '../../api/rate-limit'
import { detectRepositoryMergeMetadata } from './../detect/repository-merge-metadata'
import { mapPRState } from '../../api/github-read-response'
import {
  PR_LOOKUP_JSON_FIELDS,
  normalizePullRequestLookupData,
  type PullRequestLookupData,
  type PullRequestLookupPolicy
} from './pull-request-lookup-data'
import {
  readSharedPRCheckObservation,
  type PRProviderReadOptions
} from './shared-pr-provider-reads'
export async function hydratePullRequestLookupData(
  ownerRepo: OwnerRepo,
  data: PullRequestLookupData,
  ghOptions: GhExecOptions,
  executionScope: string,
  reads: PRProviderReadOptions = {}
): Promise<PullRequestLookupData> {
  const normalized = normalizePullRequestLookupData(data)
  const checks =
    data.checksUnavailable === false
      ? data.statusCheckRollup
      : await readSharedPRCheckObservation(
          ownerRepo,
          data.number,
          data.headRefOid,
          ghOptions,
          executionScope,
          reads
        )
  const hasRichMergeFields =
    'reviewDecision' in data || 'mergeStateStatus' in data || 'autoMergeRequest' in data
  const mergeMetadata =
    hasRichMergeFields && mapPRState(data.state, data.isDraft) === 'open'
      ? await detectRepositoryMergeMetadata(
          ownerRepo,
          normalized.stack?.baseRefName ?? normalized.baseRefName,
          ghOptions,
          executionScope
        )
      : undefined
  return {
    ...normalized,
    statusCheckRollup: checks ?? [],
    checksUnavailable: checks === undefined,
    ...(mergeMetadata ? { mergeQueueRequired: mergeMetadata.mergeQueueRequired } : {}),
    ...(mergeMetadata ? { autoMergeAllowed: mergeMetadata.autoMergeAllowed } : {}),
    ...(mergeMetadata ? { viewerCanMerge: mergeMetadata.viewerCanMerge } : {}),
    ...(mergeMetadata?.mergeMethodSettings
      ? { mergeMethodSettings: mergeMetadata.mergeMethodSettings }
      : {})
  }
}

export async function lookupPRInGitContext(
  args: {
    ghOptions: GhExecOptions
    executionScope: string
    policy?: PullRequestLookupPolicy
    reads?: PRProviderReadOptions
  },
  selector: () => string
): Promise<{ data: PullRequestLookupData | null; dataRepo: null }> {
  try {
    noteRepositoryRateLimitSpend(null, 'graphql', 1, args.ghOptions)
    const { stdout } = await ghExecFileAsync(
      ['pr', 'view', selector(), '--json', PR_LOOKUP_JSON_FIELDS],
      args.ghOptions
    )
    const parsedData: PullRequestLookupData = JSON.parse(stdout)
    const repository = ownerRepoFromPullRequestUrl(parsedData.url)
    const data = repository
      ? await hydratePullRequestLookupData(
          repository,
          { ...parsedData, checksUnavailable: true },
          args.ghOptions,
          args.executionScope,
          args.reads
        )
      : {
          ...normalizePullRequestLookupData(parsedData),
          statusCheckRollup: [],
          checksUnavailable: true
        }
    const lookup = { data, dataRepo: null }
    return !args.policy || (await args.policy.accepts(lookup.data, null))
      ? lookup
      : { data: null, dataRepo: null }
  } catch (err) {
    if (isNoPullRequestError(err)) {
      return { data: null, dataRepo: null }
    }
    throw err
  }
}
