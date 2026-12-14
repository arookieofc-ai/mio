import { afterEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  isMagpieAccountAuthorityActive,
  refreshMagpieAccountAuthority,
  resetMagpieAccountAuthorityForTests,
  setMagpieAccountAuthority
} from './magpie-account-precedence'
import { ClaudeProfileRouter } from '../claude-accounts/profiles/routing/claude-profile-router'
import { CodexRuntimeHomeLaunch } from '../codex-accounts/runtime-home/routing/runtime-home-service-launch'
import { applyManagedDataAccountEnvironment } from '../managed-data-accounts/launch-environment'
import { MANAGED_DATA_ACCOUNT_RESUME_ENV } from '../../shared/agent-launch/environment/managed-data-account-resume'
import { prepareAntigravityAccountForLaunch } from '../antigravity/native-account-launch'
import { AGY_HOST_SELECTION, AgyAccountSelection } from '../antigravity/agy-account-selection'
import * as magpieCli from './magpie-cli-runner'
import { applyMagpieAccountSwitch } from './magpie-service'
import { parseMagpieAccountsJson } from './magpie-accounts'

const tempDirs: string[] = []

function makeTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  resetMagpieAccountAuthorityForTests()
  vi.restoreAllMocks()
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!
    rmSync(dir, { recursive: true, force: true })
  }
})

describe('magpie-account-precedence', () => {
  it('defaults to inactive and updates from real binary discovery', async () => {
    expect(isMagpieAccountAuthorityActive()).toBe(false)

    const emptyRoot = makeTempDir('mio-no-magpie-')
    expect(
      await refreshMagpieAccountAuthority({
        platform: 'linux',
        env: { PATH: emptyRoot, HOME: emptyRoot },
        homeDir: emptyRoot
      })
    ).toBe(false)
    expect(isMagpieAccountAuthorityActive()).toBe(false)

    const binRoot = makeTempDir('mio-with-magpie-')
    const binName = process.platform === 'win32' ? 'magpie.com' : 'magpie'
    writeFileSync(join(binRoot, binName), 'echo ok\n', { mode: 0o755 })
    expect(
      await refreshMagpieAccountAuthority({
        platform: process.platform,
        env: {
          PATH: binRoot,
          Path: binRoot,
          PATHEXT: '.COM;.EXE',
          HOME: binRoot,
          USERPROFILE: binRoot
        },
        homeDir: binRoot
      })
    ).toBe(true)
    expect(isMagpieAccountAuthorityActive()).toBe(true)
  })

  it('suppresses legacy ClaudeProfileRouter selection on host when Magpie is active', () => {
    const root = makeTempDir('mio-claude-router-')
    const profileDir = join(root, 'claude-profiles', 'acc-1')
    mkdirSync(profileDir, { recursive: true })
    const router = new ClaudeProfileRouter({
      dataRoot: root,
      userHome: root,
      env: {},
      getSettings: () => ({
        claudeManagedAccounts: [
          {
            id: 'acc-1',
            email: 'a@example.com',
            managedAuthPath: profileDir,
            authMethod: 'subscription-oauth',
            createdAt: 1,
            updatedAt: 1,
            lastAuthenticatedAt: 1
          }
        ],
        activeClaudeManagedAccountId: 'acc-1',
        activeClaudeManagedAccountIdsByRuntime: undefined,
        agentStatusHooksEnabled: false,
        disabledTuiAgents: []
      })
    })

    expect(router.selectedProfile()?.accountId).toBe('acc-1')
    setMagpieAccountAuthority(true)
    expect(router.selectedProfile()).toBeNull()
  })

  it('returns null host Codex home when Magpie is active while preserving WSL launches', () => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test binds prototype methods without instantiating full Store.
    const codexLaunch = Object.create(CodexRuntimeHomeLaunch.prototype) as CodexRuntimeHomeLaunch
    Object.assign(codexLaunch, {
      resolveWslDefaultTarget: () => ({ runtime: 'wsl', wslDistro: 'Ubuntu' }),
      getWslCodexHomePathForSelection: () => '\\\\wsl.localhost\\Ubuntu\\home\\u\\.codex-mio',
      startLegacyWslAuthDrain: () => {},
      syncWslConfigAndGlobalInstructionsForLaunch: () => Promise.resolve(),
      prepareWslAccountHistory: () => Promise.resolve(),
      getSelfContainedManagedHostAccount: () => ({ id: 'legacy-codex' }),
      prepareSelfContainedManagedHomeForLaunch: () => 'C:\\legacy-codex-home',
      resolveSelfContainedManagedHome: () => ({
        kind: 'owned',
        homePath: 'C:\\legacy-codex-home'
      })
    })

    expect(codexLaunch.prepareForCodexLaunch({ runtime: 'host' })).toBe('C:\\legacy-codex-home')
    expect(codexLaunch.resolveHostCodexHomePathForLaunchReadOnly()).toContain('codex-home')

    setMagpieAccountAuthority(true)
    expect(codexLaunch.prepareForCodexLaunch({ runtime: 'host' })).toBeNull()
    expect(codexLaunch.resolveHostCodexHomePathForLaunchReadOnly()).toBeNull()
    expect(codexLaunch.prepareForCodexLaunch({ runtime: 'wsl', wslDistro: 'Ubuntu' })).toBe(
      '\\\\wsl.localhost\\Ubuntu\\home\\u\\.codex-mio'
    )
  })

  it('skips fresh managed-data injection under Magpie while keeping explicit resume IDs', async () => {
    const root = makeTempDir('mio-managed-data-')
    const accountDataHome = join(root, 'opencode', 'acc-1', 'data')
    mkdirSync(accountDataHome, { recursive: true })
    const serviceMod = await import('../managed-data-accounts/service')
    const fakeService = {
      restoreOriginalEnvironment: vi.fn(),
      captureOriginalEnvironment: vi.fn(),
      environmentForAccount: vi.fn(() => ({
        XDG_DATA_HOME: accountDataHome,
        XDG_STATE_HOME: join(root, 'opencode', 'acc-1', 'state')
      })),
      launchEnvironment: vi.fn(() => ({
        XDG_DATA_HOME: accountDataHome,
        XDG_STATE_HOME: join(root, 'opencode', 'acc-1', 'state')
      }))
    }
    vi.spyOn(serviceMod, 'getManagedDataAccountService').mockReturnValue(
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test double provides the ManagedDataAccountService methods used here.
      fakeService as unknown as ReturnType<typeof serviceMod.getManagedDataAccountService>
    )

    setMagpieAccountAuthority(true)
    const freshEnv: Record<string, string> = {}
    applyManagedDataAccountEnvironment(freshEnv, { launchAgent: 'opencode' })
    expect(freshEnv.XDG_DATA_HOME).toBeUndefined()
    expect(fakeService.launchEnvironment).not.toHaveBeenCalled()

    const resumeEnv: Record<string, string> = {
      [MANAGED_DATA_ACCOUNT_RESUME_ENV]: 'acc-1'
    }
    applyManagedDataAccountEnvironment(resumeEnv, { launchAgent: 'opencode' })
    expect(resumeEnv.XDG_DATA_HOME).toBe(accountDataHome)
    expect(fakeService.environmentForAccount).toHaveBeenCalledWith('opencode', 'acc-1')
  })

  it('keeps native vault changes out of a Magpie launch until native routing resumes', async () => {
    const selection = new AgyAccountSelection()
    selection.note({ selectedAccountId: 'a', accounts: [] })
    setMagpieAccountAuthority(true)
    selection.seedMagpieAccount(
      parseMagpieAccountsJson('[{"agent":"agy-cli","user":"work","active":true}]')
    )
    const key = await selection.atLaunch()
    expect(key).toBeTruthy()
    selection.note({ selectedAccountId: 'b', accounts: [] })
    expect(selection.target()).toBe(key)

    setMagpieAccountAuthority(false)
    expect(selection.target()).toBe('b')
  })

  it('moves existing agy chats only on a committed Magpie switch, even with a stale listing', async () => {
    const oldList = '[{"agent":"agy-acp","user":"first@example.com · Pro","active":true}]'
    const cli = vi.spyOn(magpieCli, 'runMagpieCli').mockResolvedValue(oldList)
    setMagpieAccountAuthority(true)
    const selection = AGY_HOST_SELECTION
    const launch = () =>
      prepareAntigravityAccountForLaunch({ launchAgent: 'antigravity', envIsComplete: true })
    const first = await selection.atLaunch()
    expect(first).toBeTruthy()
    expect(await launch()).toBe(first)
    const changes: (() => boolean)[] = []
    const unsubscribe = selection.onChanged((committed) => changes.push(committed))
    try {
      const next = { agent: 'agy-cli', target: 'second@example.com' }
      cli.mockRejectedValueOnce(new Error('switch failed'))
      await expect(applyMagpieAccountSwitch(next)).rejects.toThrow('switch failed')
      expect(selection.target()).toBe(first)
      await applyMagpieAccountSwitch(next)
      const second = selection.target()
      expect(second).toBeTruthy()
      expect(second).not.toBe(first)
      expect(await launch()).toBe(second)
      await applyMagpieAccountSwitch({ agent: 'antigravity', target: next.target })
      expect(changes).toHaveLength(1)
      await applyMagpieAccountSwitch({ agent: 'agy-acp', target: 'first@example.com' })
      expect(selection.target()).toBe(first)
      expect(changes.map((committed) => committed())).toEqual([false, true])
    } finally {
      unsubscribe()
    }
  })
})
