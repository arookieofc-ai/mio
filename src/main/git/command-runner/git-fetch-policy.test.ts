import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { GitCommandTimeoutError } from '../../../shared/git/commands/git-command-timeout'
import {
  createGitOperationExecutor,
  resolveGitCommandAdmissionTier
} from './admission/git-operation-executor'
import { buildNetworkSshPolicyEnv } from './git-environment/git-ssh-policy-env'
import { GIT_HTTP_STALL_GUARD_ENV, nonInteractiveGitEnv } from './git-environment/git-process-env'
import { gitRepoKeyCacheKey, rememberCachedGitRepoKey } from '../repositories/git-repo-key-cache'
import {
  GIT_BACKGROUND_FETCH_TIMEOUT_MS,
  GIT_INTERACTIVE_FETCH_DEFAULT_TIMEOUT_MS,
  GIT_STATUS_FETCH_TIMEOUT_MS,
  isGitFetchArgs,
  resolveGitFetchTimeoutMs
} from './git-fetch-policy'
import {
  GIT_FETCH_BACKOFF_BASE_MS,
  GIT_FETCH_BACKOFF_MAX_MS,
  gitFetchBackoffError,
  gitFetchBackoffKey,
  recordGitFetchFailure,
  recordGitFetchSuccess,
  resetGitFetchBackoffForTests
} from './git-fetch-backoff'

afterEach(() => {
  resetGitFetchBackoffForTests()
})

describe('git fetch policy', () => {
  it('recognizes fetch after leading global options', () => {
    expect(isGitFetchArgs(['fetch', 'origin'])).toBe(true)
    expect(isGitFetchArgs(['-c', 'gc.auto=0', 'fetch', '--no-tags', 'origin'])).toBe(true)
    expect(isGitFetchArgs(['pull', '--rebase'])).toBe(false)
    expect(isGitFetchArgs(['status', '--porcelain=v2'])).toBe(false)
  })

  it('caps automated fetch deadlines and preserves explicit manual budgets', () => {
    expect(resolveGitFetchTimeoutMs({}, 'background')).toBe(GIT_BACKGROUND_FETCH_TIMEOUT_MS)
    expect(resolveGitFetchTimeoutMs({ timeout: 60_000 }, 'background')).toBe(
      GIT_BACKGROUND_FETCH_TIMEOUT_MS
    )
    expect(resolveGitFetchTimeoutMs({ timeout: 5_000 }, 'background')).toBe(5_000)
    expect(resolveGitFetchTimeoutMs({ timeout: 60_000 }, 'status')).toBe(
      GIT_STATUS_FETCH_TIMEOUT_MS
    )
    expect(resolveGitFetchTimeoutMs({}, 'interactive')).toBe(
      GIT_INTERACTIVE_FETCH_DEFAULT_TIMEOUT_MS
    )
    expect(resolveGitFetchTimeoutMs({ timeout: 90_000 }, 'interactive')).toBe(90_000)
  })

  it('defaults unscoped fetches to background admission without overriding explicit scopes', async () => {
    expect(resolveGitCommandAdmissionTier(['fetch', 'origin'])).toBe('background')
    expect(resolveGitCommandAdmissionTier(['status'])).toBe('status')
    expect(resolveGitCommandAdmissionTier(['fetch', 'origin'], 'interactive')).toBe('interactive')
    await createGitOperationExecutor('status').run(async () => {
      expect(resolveGitCommandAdmissionTier(['fetch', 'origin'])).toBe('status')
    })
  })
})

describe('git fetch backoff', () => {
  it('keys backoff by runtime, repository path, and remote', () => {
    const repo = { cwd: 'C:\\Repo\\Worktree' }
    expect(
      gitFetchBackoffKey(
        ['fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main'],
        repo
      )
    ).toBe(gitFetchBackoffKey(['fetch', 'origin'], repo))
    expect(gitFetchBackoffKey(['fetch', '--depth', '1', 'upstream'], repo)).toContain('::upstream')
    expect(gitFetchBackoffKey(['fetch'], repo)).toContain('::*')
    expect(gitFetchBackoffKey(['status'], repo)).toBeNull()
  })

  it('shares a backoff key across worktrees once their common repo identity is cached', () => {
    const commonKey = 'local::/cache-test-repo/.git'
    for (const worktree of ['/cache-test-wt-a', '/cache-test-wt-b']) {
      rememberCachedGitRepoKey(gitRepoKeyCacheKey(worktree), { key: commonKey })
    }
    expect(gitFetchBackoffKey(['fetch', 'origin'], { cwd: '/cache-test-wt-a' })).toBe(
      gitFetchBackoffKey(['fetch', 'origin'], { cwd: '/cache-test-wt-b' })
    )
  })

  it('escalates backoff across consecutive timeouts and clears on success', () => {
    const key = gitFetchBackoffKey(['fetch', 'origin'], { cwd: '/repo' })!
    const timeout = new GitCommandTimeoutError(GIT_BACKGROUND_FETCH_TIMEOUT_MS)
    const firstAt = 1_000
    recordGitFetchFailure(key, timeout, undefined, firstAt)
    expect(gitFetchBackoffError(key, firstAt)?.name).toBe('GitFetchBackoffError')
    expect(gitFetchBackoffError(key, firstAt + GIT_FETCH_BACKOFF_BASE_MS - 1)).not.toBeNull()
    expect(gitFetchBackoffError(key, firstAt + GIT_FETCH_BACKOFF_BASE_MS)).toBeNull()

    const secondAt = firstAt + GIT_FETCH_BACKOFF_BASE_MS
    recordGitFetchFailure(key, timeout, undefined, secondAt)
    expect(gitFetchBackoffError(key, secondAt + 2 * GIT_FETCH_BACKOFF_BASE_MS - 1)).not.toBeNull()
    expect(gitFetchBackoffError(key, secondAt + 2 * GIT_FETCH_BACKOFF_BASE_MS)).toBeNull()

    for (let attempt = 0; attempt < 10; attempt += 1) {
      recordGitFetchFailure(key, timeout, undefined, secondAt)
    }
    expect(gitFetchBackoffError(key, secondAt + GIT_FETCH_BACKOFF_MAX_MS - 1)).not.toBeNull()
    expect(gitFetchBackoffError(key, secondAt + GIT_FETCH_BACKOFF_MAX_MS)).toBeNull()

    recordGitFetchSuccess(key)
    expect(gitFetchBackoffError(key, secondAt)).toBeNull()
  })

  it('ignores cancellations and deterministic Git errors, but records stalled transfers', () => {
    const key = gitFetchBackoffKey(['fetch', 'origin'], { cwd: '/repo' })!
    const abort = new AbortController()
    abort.abort()
    recordGitFetchFailure(key, new GitCommandTimeoutError(20_000), abort.signal, 1_000)
    expect(gitFetchBackoffError(key, 1_000)).toBeNull()

    recordGitFetchFailure(
      key,
      new Error("fatal: couldn't find remote ref refs/heads/missing"),
      undefined,
      1_000
    )
    expect(gitFetchBackoffError(key, 1_000)).toBeNull()

    recordGitFetchFailure(
      key,
      new Error(
        "fatal: unable to access 'https://example.test/repo.git/': Operation too slow. Less than 1000 bytes/sec transferred the last 15 seconds"
      ),
      undefined,
      2_000
    )
    expect(gitFetchBackoffError(key, 2_000)).not.toBeNull()
  })
})

describe('git fetch environment guards', () => {
  it('disables credential prompts and bounds stalled HTTP and SSH transfers', () => {
    const env = nonInteractiveGitEnv({ WSLENV: '' }, 'linux')
    expect(env.GIT_TERMINAL_PROMPT).toBe('0')
    expect(env.GCM_INTERACTIVE).toBe('never')
    expect(env.GIT_HTTP_LOW_SPEED_LIMIT).toBe(GIT_HTTP_STALL_GUARD_ENV.GIT_HTTP_LOW_SPEED_LIMIT)
    expect(env.GIT_HTTP_LOW_SPEED_TIME).toBe(GIT_HTTP_STALL_GUARD_ENV.GIT_HTTP_LOW_SPEED_TIME)
    expect(env.GIT_SSH_COMMAND).toContain('BatchMode=yes')
    expect(env.GIT_SSH_COMMAND).toContain('ConnectTimeout=15')
    expect(env.GIT_SSH_COMMAND).toContain('ServerAliveInterval=15')
    expect(env.GIT_SSH_COMMAND).toContain('ServerAliveCountMax=3')
  })

  it('preserves explicit SSH and low-speed overrides and forwards guards into WSL', () => {
    const explicit = nonInteractiveGitEnv(
      { WSLENV: '', GIT_SSH_COMMAND: 'ssh -i custom', GIT_HTTP_LOW_SPEED_TIME: '60' },
      'linux'
    )
    expect(explicit.GIT_SSH_COMMAND).toBe('ssh -i custom')
    expect(explicit.GIT_HTTP_LOW_SPEED_TIME).toBe('60')

    const winEnv = nonInteractiveGitEnv({ WSLENV: '' }, 'win32')
    expect(winEnv.WSLENV).toContain('GIT_HTTP_LOW_SPEED_LIMIT')
    expect(winEnv.WSLENV).toContain('GIT_HTTP_LOW_SPEED_TIME')
    expect(winEnv.WSLENV).toContain('GIT_SSH_COMMAND')
  })

  it('adds OpenSSH timeouts to a configured core.sshCommand without duplicating user options', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mio-fetch-ssh-policy-'))
    try {
      const repo = join(root, 'repo')
      execFileSync('git', ['init', '--quiet', repo], { stdio: 'ignore' })
      execFileSync(
        'git',
        ['-C', repo, 'config', 'core.sshCommand', 'ssh -i custom-key -o ConnectTimeout=30'],
        { stdio: 'ignore' }
      )
      const policy = await buildNetworkSshPolicyEnv(
        {
          cwd: repo,
          env: {
            WSLENV: '',
            GIT_CONFIG_NOSYSTEM: '1',
            GIT_CONFIG_GLOBAL: join(root, 'no-global-gitconfig')
          }
        },
        ['fetch', 'origin']
      )
      expect(policy.mode).toBe('configured-openssh')
      expect(policy.env.GIT_SSH_COMMAND).toBe(
        'ssh -o BatchMode=yes -i custom-key -o ConnectTimeout=30 -o ServerAliveInterval=15 -o ServerAliveCountMax=3'
      )
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  })
})
