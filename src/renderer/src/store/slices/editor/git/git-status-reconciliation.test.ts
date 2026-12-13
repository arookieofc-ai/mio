import { describe, expect, it } from 'vitest'
import type { GitStatusEntry } from '../../../../../../shared/git/status/git-status-types'
import { areGitStatusEntriesEqual } from './git-status-reconciliation'

describe('areGitStatusEntriesEqual', () => {
  it('treats an index-only rewrite as a status change', () => {
    // `git restore --staged --source=<ref>` keeps the row at MM; only porcelain v2's hI moves.
    const staged = (indexOid: string): GitStatusEntry[] => [
      { path: 'a.txt', status: 'modified', area: 'staged', indexOid }
    ]
    expect(areGitStatusEntriesEqual(staged('aaaa'), staged('bbbb'))).toBe(false)
    expect(areGitStatusEntriesEqual(staged('aaaa'), staged('aaaa'))).toBe(true)
  })
})
