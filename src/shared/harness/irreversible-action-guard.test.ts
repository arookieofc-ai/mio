import { describe, expect, it } from 'vitest'
import { classifyIrreversibleCommand, classifyIrreversibleDiff } from './irreversible-action-guard'

describe('irreversible-action-guard', () => {
  it('blocks L3 irreversible shell commands while allowing safe commands', () => {
    expect(classifyIrreversibleCommand('pnpm test --maxWorkers=2')).toEqual({
      irreversible: false
    })
    expect(classifyIrreversibleCommand('git push origin feat/my-branch')).toEqual({
      irreversible: false
    })

    const forcePush = classifyIrreversibleCommand('git push --force origin main')
    expect(forcePush.irreversible).toBe(true)
    if (forcePush.irreversible) {
      expect(forcePush.level).toBe('L3')
      expect(forcePush.kind).toBe('git-force-push')
    }

    const migrateReset = classifyIrreversibleCommand('npx prisma migrate reset --force')
    expect(migrateReset.irreversible).toBe(true)
    if (migrateReset.irreversible) {
      expect(migrateReset.kind).toBe('destructive-migration')
    }

    const mergeCmd = classifyIrreversibleCommand('gh pr merge 320 --squash')
    expect(mergeCmd.irreversible).toBe(true)
    if (mergeCmd.irreversible) {
      expect(mergeCmd.kind).toBe('pr-auto-merge')
    }
  })

  it('detects added destructive SQL statements in diffs while ignoring removed or safe lines', () => {
    const safeDiff = [
      '--- a/migrations/001.sql',
      '+++ b/migrations/001.sql',
      '-DROP TABLE legacy_tmp;',
      '+CREATE INDEX idx_users_email ON users(email);'
    ].join('\n')
    expect(classifyIrreversibleDiff(safeDiff)).toEqual({ irreversible: false })

    const destructiveDiff = [
      '--- a/migrations/002.sql',
      '+++ b/migrations/002.sql',
      'L14: +ALTER TABLE invoices DROP COLUMN tax_code;'
    ].join('\n')
    const result = classifyIrreversibleDiff(destructiveDiff)
    expect(result.irreversible).toBe(true)
    if (result.irreversible) {
      expect(result.level).toBe('L3')
      expect(result.kind).toBe('destructive-migration')
      expect(result.matched).toContain('DROP COLUMN tax_code')
    }
  })
})
