import { describe, expect, it } from 'vitest'
import {
  appendIntentLedgerEntry,
  extractCommitIntentEntry,
  formatIntentLedgerPromptSection,
  mergeScopedIntentLedgers,
  removeIntentLedgerEntry,
  selectRelevantIntentEntries,
  type IntentLedgerEntry
} from './intent-ledger'

describe('intent-ledger', () => {
  it('extracts commit intent only when a substantive Why body exists', () => {
    expect(extractCommitIntentEntry({ message: 'fix(ui): adjust padding' })).toBeNull()

    expect(
      extractCommitIntentEntry({
        message:
          'fix(auth): keep token rotation in refresh handler\n\nAvoids concurrent session revocation when multiple tabs refresh simultaneously.\n\nMio-Run: run-1',
        paths: ['src/auth/token.ts'],
        runId: 'run-1',
        commitSha: 'abc1234'
      })
    ).toEqual({
      source: 'workflow-commit',
      paths: ['src/auth/token.ts'],
      decision: 'fix(auth): keep token rotation in refresh handler',
      why: 'Avoids concurrent session revocation when multiple tabs refresh simultaneously.',
      runId: 'run-1',
      commitSha: 'abc1234'
    })
  })

  it('selects path- and keyword-relevant entries within the character budget', () => {
    const entries: IntentLedgerEntry[] = [
      {
        id: '1',
        createdAt: 100,
        source: 'workflow-commit',
        paths: ['src/billing/invoice.ts'],
        decision: 'Round line items before summing',
        why: 'Matches accounting export reconciliation rules.'
      },
      {
        id: '2',
        createdAt: 200,
        source: 'hold-decision',
        paths: ['src/auth/session.ts'],
        decision: 'Keep 300ms debounce on session refresh',
        why: 'Prevents burst lockouts under rapid tab switching.'
      },
      {
        id: '3',
        createdAt: 150,
        source: 'manual',
        paths: [],
        decision: 'Never bypass pre-commit checks',
        why: 'CI enforces deterministic verification on every push.'
      }
    ]

    const picked = selectRelevantIntentEntries(entries, {
      objective: 'Update session refresh timeout in auth',
      targetPaths: ['src/auth/session.ts']
    })
    expect(picked.map((entry) => entry.id)).toEqual(['2', '3'])
    expect(formatIntentLedgerPromptSection(picked)).toContain(
      '[src/auth/session.ts] Decision: Keep 300ms debounce on session refresh'
    )
  })

  it('deduplicates repeated entries and preserves newest timestamp', () => {
    const first: IntentLedgerEntry = {
      id: 'a',
      createdAt: 100,
      source: 'hold-decision',
      paths: [],
      decision: 'Keep SQLite WAL mode',
      why: 'Avoids reader lock stalls.'
    }
    const updated = appendIntentLedgerEntry([first], { ...first, id: 'b', createdAt: 200 })
    expect(updated).toHaveLength(1)
    expect(updated[0]?.id).toBe('b')
  })

  it('tags merged entries by repo vs local origin and removes entries by id', () => {
    const repoEntry: IntentLedgerEntry = {
      id: 'repo-1',
      createdAt: 100,
      source: 'manual',
      paths: ['src/auth/'],
      decision: 'Keep refresh rotation atomic',
      why: 'Prevents concurrent tab logouts.'
    }
    const localEntry: IntentLedgerEntry = {
      id: 'local-1',
      createdAt: 200,
      source: 'hold-decision',
      paths: [],
      decision: 'Prefer deterministic CLI checks over LLM review',
      why: 'Avoids nondeterministic failures.'
    }

    const merged = mergeScopedIntentLedgers([repoEntry], [localEntry])
    expect(merged.map((entry) => ({ id: entry.id, origin: entry.origin }))).toEqual([
      { id: 'local-1', origin: 'local' },
      { id: 'repo-1', origin: 'repo' }
    ])
    expect(removeIntentLedgerEntry([repoEntry, localEntry], 'local-1').map((e) => e.id)).toEqual([
      'repo-1'
    ])
  })
})
