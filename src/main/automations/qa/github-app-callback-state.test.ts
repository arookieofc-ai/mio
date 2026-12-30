import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { GitHubAppCallbackStateStore } from './github-app-callback-state'

describe('GitHub App callback state', () => {
  it('survives a receiver restart and is consumed once', () => {
    const db = new DatabaseSync(':memory:')
    try {
      const issued = new GitHubAppCallbackStateStore(10_000, db)
      const state = issued.issue(1_000)
      const restarted = new GitHubAppCallbackStateStore(10_000, db)

      expect(restarted.consume(state, 2_000)).toBe(true)
      expect(restarted.consume(state, 2_000)).toBe(false)
    } finally {
      db.close()
    }
  })

  it('expires pending state', () => {
    const store = new GitHubAppCallbackStateStore(1_000)
    const state = store.issue(1_000)

    expect(store.consume(state, 2_000)).toBe(false)
  })
})
