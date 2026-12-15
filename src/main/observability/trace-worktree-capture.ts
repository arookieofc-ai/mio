import type { IntentLedgerEntry } from '../../shared/intent-ledger/intent-ledger'
import {
  formatGitHubIssueKey,
  formatGitLabIssueKey,
  formatJiraIssueKey,
  formatLinearIssueKey,
  formatPrKey,
  resolveTraceKeyFromContext
} from '../../shared/observability/trace-identity'
import type { Worktree } from '../../shared/worktree/types'
import { getSharedTraceLedgerClient } from './trace-ledger-worker-client'
import type { TraceLedgerClient } from './trace-ledger-worker-protocol'

function safeClient(override?: TraceLedgerClient | null): TraceLedgerClient | null {
  return override === undefined ? getSharedTraceLedgerClient() : override
}

export function captureIntentLedgerDecision(
  entry: IntentLedgerEntry,
  worktreePath?: string,
  storeOverride?: TraceLedgerClient | null
): void {
  const client = safeClient(storeOverride)
  const traceKey = entry.issueKey ?? (entry.runId ? `run:${entry.runId}` : undefined)
  if (!client || !traceKey) {
    return
  }
  void client
    .recordEvent({
      traceKey,
      prKey: entry.prKey,
      runId: entry.runId,
      sessionId: entry.sessionId,
      agent: entry.agent,
      model: entry.model,
      kind: 'decision.recorded',
      at: entry.createdAt,
      summary: `${entry.source}: ${entry.decision.slice(0, 140)}`,
      payload: {
        source: entry.source,
        decision: entry.decision,
        why: entry.why,
        paths: entry.paths,
        ...(entry.commitSha ? { commitSha: entry.commitSha } : {})
      },
      traceMeta: { worktreePath }
    })
    .catch(() => {})
}

function resolveWorktreeTraceKey(worktree: Worktree): string | undefined {
  const issueAttachment = worktree.linkedItems?.find((item) => item.type === 'issue')
  if (issueAttachment) {
    if (issueAttachment.provider === 'linear' && issueAttachment.linearIdentifier) {
      return formatLinearIssueKey(issueAttachment.linearIdentifier)
    }
    if (issueAttachment.provider === 'jira' && issueAttachment.jiraIdentifier) {
      return formatJiraIssueKey(issueAttachment.jiraIdentifier)
    }
    if (issueAttachment.provider === 'gitlab' && issueAttachment.number > 0) {
      return formatGitLabIssueKey(issueAttachment.number)
    }
    if (issueAttachment.provider === 'github' && issueAttachment.number > 0) {
      return formatGitHubIssueKey(issueAttachment.number)
    }
  }
  return resolveTraceKeyFromContext({
    githubIssue: worktree.linkedIssue ? { number: worktree.linkedIssue } : null,
    gitlabIssue: worktree.linkedGitLabIssue ? { number: worktree.linkedGitLabIssue } : null,
    linearIssue: worktree.linkedLinearIssue,
    branch: worktree.branch
  })
}

export function captureWorktreeTraceLinks(
  worktree: Worktree,
  storeOverride?: TraceLedgerClient | null
): void {
  const client = safeClient(storeOverride)
  if (!client) {
    return
  }
  const traceKey = resolveWorktreeTraceKey(worktree)
  if (!traceKey) {
    return
  }
  void client
    .upsertTrace({
      traceKey,
      title: worktree.displayName || undefined,
      worktreePath: worktree.path,
      branch: worktree.branch || undefined
    })
    .catch(() => {})
  const prAttachments = (worktree.linkedItems ?? []).filter(
    (item) =>
      (item.type === 'pr' || item.type === 'mr') &&
      (item.provider === 'github' || item.provider === 'gitlab') &&
      item.number > 0
  )
  for (const item of prAttachments) {
    const provider: 'gh' | 'gl' = item.provider === 'gitlab' ? 'gl' : 'gh'
    void client
      .linkPullRequest({
        prKey: formatPrKey(provider, item.number),
        traceKey,
        prNumber: item.number,
        provider,
        url: item.url,
        title: item.title,
        headBranch: worktree.branch || undefined,
        headSha: worktree.head || undefined
      })
      .catch(() => {})
  }
  if (worktree.linkedPR && worktree.linkedPR > 0) {
    void client
      .linkPullRequest({
        prKey: formatPrKey('gh', worktree.linkedPR),
        traceKey,
        prNumber: worktree.linkedPR,
        provider: 'gh',
        headBranch: worktree.branch || undefined,
        headSha: worktree.head || undefined
      })
      .catch(() => {})
  }
  if (worktree.linkedGitLabMR && worktree.linkedGitLabMR > 0) {
    void client
      .linkPullRequest({
        prKey: formatPrKey('gl', worktree.linkedGitLabMR),
        traceKey,
        prNumber: worktree.linkedGitLabMR,
        provider: 'gl',
        headBranch: worktree.branch || undefined,
        headSha: worktree.head || undefined
      })
      .catch(() => {})
  }
}
