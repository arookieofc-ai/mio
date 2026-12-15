import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  extractIssueKeyFromBranch,
  extractPrFromCommitMessage,
  parseTraceQuery
} from '../../shared/observability/trace-identity'
import { extractFailedTestCases } from '../../shared/observability/trace-records'
import {
  captureIntentLedgerDecision,
  capturePipelineGitHubPrLink,
  capturePipelineRunCreated
} from './trace-capture'
import { TraceLedgerStore } from './trace-ledger-store'
import type { TraceLedgerClient } from './trace-ledger-worker-protocol'
import { listObservabilityTraceLogs, showObservabilityTrace } from './trace-query-service'

function toAsyncClient(store: TraceLedgerStore): TraceLedgerClient {
  return {
    upsertTrace: async (input) => store.upsertTrace(input),
    linkPullRequest: async (input) => store.linkPullRequest(input),
    recordEvent: async (input) => store.recordEvent(input),
    findPrLinkByNumber: async (prNumber, options) => store.findPrLinkByNumber(prNumber, options),
    cacheMergeCommitSha: async (prKey, sha) => store.cacheMergeCommitSha(prKey, sha),
    resolveLocalQuery: async (rawQuery, defaultRepoSlug) =>
      store.resolveLocalQuery(rawQuery, defaultRepoSlug),
    getTraceSnapshot: async (traceKey, resolution) => store.getTraceSnapshot(traceKey, resolution),
    listTraceEvents: async (input) => store.listTraceEvents(input),
    listRecentTraces: async (limit) => store.listRecentTraces(limit)
  }
}

describe('issue-rooted observability trace ledger', () => {
  const stores: TraceLedgerStore[] = []
  const tempDirs: string[] = []

  const openStore = () => {
    const store = new TraceLedgerStore(':memory:')
    stores.push(store)
    return store
  }

  afterEach(() => {
    while (stores.length > 0) {
      stores.pop()?.close()
    }
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()
      if (dir) {
        rmSync(dir, { recursive: true, force: true })
      }
    }
  })

  it('parses issue, PR, URL, branch, and commit-subject PR references', () => {
    expect(extractIssueKeyFromBranch('fix/123-auth-timeout', 'acme/app')).toBe('gh:acme/app#123')
    expect(extractIssueKeyFromBranch('feat/ENG-42-cache')).toBe('linear:ENG-42')
    expect(parseTraceQuery('https://github.com/Acme/App/pull/332')).toEqual({
      kind: 'pr',
      provider: 'gh',
      repoSlug: 'acme/app',
      prNumber: 332,
      prKey: 'gh:acme/app#332'
    })
    expect(extractPrFromCommitMessage('fix(auth): prevent race (#332)\n\nDetails')).toEqual({
      provider: 'gh',
      number: 332
    })
    expect(
      extractFailedTestCases('FAIL src/auth.test.ts > rejects expired token\n× handles timeout')
    ).toEqual(['src/auth.test.ts > rejects expired token', 'handles timeout'])
  })

  it('correlates sessions, decisions, tests, reviews, and PRs under one Issue trace', async () => {
    const store = openStore()
    const client = toAsyncClient(store)
    const issue = { repository: 'acme/app', number: 108 }

    capturePipelineRunCreated(
      {
        runId: 'run-1',
        sessionId: 'sess-alpha',
        objective: 'Fix auth retry storm',
        githubIssue: issue,
        agent: 'claude',
        model: 'claude-sonnet-4-6'
      },
      client
    )
    captureIntentLedgerDecision(
      {
        id: 'dec-1',
        createdAt: 1700000100000,
        source: 'hold-decision',
        paths: ['src/auth/retry.ts'],
        decision: 'Cap exponential backoff at 3 attempts',
        why: 'Avoid amplifying downstream outages during token refresh',
        runId: 'run-1',
        issueKey: 'gh:acme/app#108',
        agent: 'claude',
        model: 'claude-sonnet-4-6',
        sessionId: 'sess-alpha'
      },
      '/repo/app',
      client
    )
    capturePipelineGitHubPrLink(
      {
        runId: 'run-1',
        githubIssue: issue,
        evidence: {
          kind: 'merge',
          state: 'merged',
          number: 332,
          base: 'main',
          headSha: 'aaaa1111bbbb2222cccc3333dddd4444eeee5555',
          mergeSha: '9999888877776666555544443333222211110000',
          url: 'https://github.com/acme/app/pull/332',
          observedAt: 1700000200000
        }
      },
      client
    )

    const byIssue = await showObservabilityTrace({ query: 'gh:acme/app#108' }, client)
    expect(byIssue?.trace.traceKey).toBe('gh:acme/app#108')
    expect(byIssue?.pullRequests).toHaveLength(1)
    expect(byIssue?.pullRequests[0]?.prKey).toBe('gh:acme/app#332')
    expect(byIssue?.sessions[0]?.sessionId).toBe('sess-alpha')
    expect(byIssue?.decisions[0]?.decision).toBe('Cap exponential backoff at 3 attempts')
    expect(byIssue?.decisions[0]?.model).toBe('claude-sonnet-4-6')

    const byPr = await showObservabilityTrace({ query: 'pr:332' }, client)
    expect(byPr?.resolution.resolvedVia).toBe('pr-link')
    expect(byPr?.trace.traceKey).toBe('gh:acme/app#108')

    const byMergeSha = await showObservabilityTrace({ query: '9999888877' }, client)
    expect(byMergeSha?.resolution.resolvedVia).toBe('sha-index')
    expect(byMergeSha?.trace.traceKey).toBe('gh:acme/app#108')

    const decisionLogs = await listObservabilityTraceLogs(
      { query: 'pr:332', kind: 'decision.recorded' },
      client
    )
    expect(decisionLogs?.events).toHaveLength(1)
    expect(decisionLogs?.events[0]?.sessionId).toBe('sess-alpha')
  })

  it('resolves an unindexed squash commit SHA to its PR and Issue via single-commit git lookup', async () => {
    const store = openStore()
    const client = toAsyncClient(store)
    store.linkPullRequest({
      prKey: 'gh:acme/app#332',
      traceKey: 'gh:acme/app#108',
      prNumber: 332,
      provider: 'gh',
      repoSlug: 'acme/app',
      state: 'open'
    })

    const repoDir = mkdtempSync(path.join(os.tmpdir(), 'mio-trace-git-'))
    tempDirs.push(repoDir)
    const git = (args: string[]) =>
      execFileSync('git', args, { cwd: repoDir, encoding: 'utf8' }).trim()
    git(['init'])
    git(['config', 'user.email', 'dev@example.com'])
    git(['config', 'user.name', 'Dev'])
    writeFileSync(path.join(repoDir, 'auth.ts'), 'export const retry = 3\n')
    git(['add', 'auth.ts'])
    git(['commit', '-m', 'fix(auth): cap retry backoff (#332)'])
    const squashSha = git(['rev-parse', 'HEAD'])

    const resolved = await showObservabilityTrace(
      { query: squashSha.slice(0, 10), workdir: repoDir },
      client
    )
    expect(resolved?.resolution.resolvedVia).toBe('commit-subject-pr')
    expect(resolved?.resolution.matchedPrKey).toBe('gh:acme/app#332')
    expect(resolved?.trace.traceKey).toBe('gh:acme/app#108')

    // Subsequent lookup hits the cached local SHA index without needing workdir.
    const cached = await showObservabilityTrace({ query: squashSha.slice(0, 10) }, client)
    expect(cached?.resolution.resolvedVia).toBe('sha-index')
  })
})
