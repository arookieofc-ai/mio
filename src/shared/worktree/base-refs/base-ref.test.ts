import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  exactForEachRefPattern,
  parseExactCommitRefLine,
  buildExactCommitRefForEachArgs
} from './base-ref'

// Exact-ref patterns are a codec against Git's wildmatch: a regression silently substitutes sibling refs.
describe('exactForEachRefPattern', () => {
  it('escapes glob characters in the prefix but not the final bracket class', () => {
    expect(exactForEachRefPattern('refs/heads/a*b?c[d]x')).toBe('refs/heads/a\\*b\\?c\\[d][x]')
  })

  it('escapes bracket-class metacharacters as the final byte', () => {
    expect(exactForEachRefPattern('refs/heads/a]')).toBe('refs/heads/a[\\]]')
    expect(exactForEachRefPattern('refs/heads/a-')).toBe('refs/heads/a[\\-]')
    expect(exactForEachRefPattern('refs/heads/a!')).toBe('refs/heads/a[\\!]')
    expect(exactForEachRefPattern('refs/heads/a\\')).toBe('refs/heads/a[\\\\]')
    expect(exactForEachRefPattern('refs/heads/a^')).toBe('refs/heads/a[\\^]')
  })

  it('backslash-escapes multi-byte endings because wildmatch classes are single bytes', () => {
    expect(exactForEachRefPattern('refs/heads/xé')).toBe('refs/heads/x\\é')
    expect(exactForEachRefPattern('refs/heads/x😀')).toBe('refs/heads/x\\😀')
  })
})

describe('parseExactCommitRefLine', () => {
  it('returns the oid only when the refname matches exactly', () => {
    const line = 'refs/heads/main\tcommit\tabc123\t\t'
    expect(parseExactCommitRefLine(line, 'refs/heads/main')).toBe('abc123')
    expect(parseExactCommitRefLine(line, 'refs/heads/mai')).toBeNull()
  })

  it('peels annotated tags to their commit but rejects blob refs', () => {
    expect(
      parseExactCommitRefLine('refs/tags/v1\ttag\ttagoid\tcommit\tcommitoid', 'refs/tags/v1')
    ).toBe('commitoid')
    expect(parseExactCommitRefLine('refs/heads/x\tblob\tbloboid\t\t', 'refs/heads/x')).toBeNull()
  })

  it('returns null on empty output', () => {
    expect(parseExactCommitRefLine('', 'refs/heads/main')).toBeNull()
  })
})

describe('exact for-each-ref pattern against real Git', () => {
  const tempRoots: string[] = []

  afterEach(async () => {
    await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
  })

  it('matches only the exact ref, never a same-prefix sibling', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mio-exact-ref-'))
    tempRoots.push(root)
    const env = {
      ...process.env,
      HOME: root,
      USERPROFILE: root,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: join(root, 'empty-gitconfig')
    }
    const git = (...argv: string[]): string =>
      execFileSync('git', argv, { cwd: root, env, encoding: 'utf8' }).trim()
    git('init', '--quiet')
    git('config', 'user.name', 'Exact Ref Test')
    git('config', 'user.email', 'test@example.com')
    git('commit', '--quiet', '--allow-empty', '-m', 'base')
    git('branch', 'topic')
    git('branch', 'topical')
    const args = buildExactCommitRefForEachArgs('refs/heads/topic')
    const output = git(...args)
    const oid = parseExactCommitRefLine(output, 'refs/heads/topic')
    expect(oid).toBe(git('rev-parse', 'refs/heads/topic^{commit}'))
  })
})
