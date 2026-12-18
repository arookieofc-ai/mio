import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  selectClaudeProviderAccount,
  selectCodexProviderAccount
} from './runtime-provider-account-selection'

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  localClaudeSelect: vi.fn(),
  localCodexSelect: vi.fn()
}))
vi.mock('../../rpc/calls/runtime-rpc-call', () => ({ callRuntimeRpc: mocks.rpc }))

const remote = { kind: 'environment' as const, environmentId: 'paired' }
const local = { kind: 'local' as const }

function stubLocalWindow(): void {
  vi.stubGlobal('window', {
    api: {
      claudeAccounts: { select: mocks.localClaudeSelect },
      codexAccounts: { select: mocks.localCodexSelect }
    }
  })
}

describe('remote provider account selection', () => {
  beforeEach(() => {
    mocks.rpc.mockReset()
    mocks.rpc.mockResolvedValue({ accounts: [], activeAccountId: null })
    mocks.localClaudeSelect.mockReset()
    mocks.localCodexSelect.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('keeps the concrete WSL target for Claude and Codex system default', async () => {
    await selectClaudeProviderAccount(remote, {
      accountId: null,
      runtime: 'wsl',
      wslDistro: ' Ubuntu '
    })
    await selectCodexProviderAccount(remote, {
      accountId: null,
      runtime: 'wsl',
      wslDistro: ' Ubuntu '
    })

    expect(mocks.rpc).toHaveBeenNthCalledWith(
      1,
      remote,
      'accounts.selectClaudeForTarget',
      expect.objectContaining({
        accountId: null,
        target: { runtime: 'wsl', wslDistro: 'Ubuntu' }
      }),
      expect.any(Object)
    )
    expect(mocks.rpc).toHaveBeenNthCalledWith(
      2,
      remote,
      'accounts.selectCodexForTarget',
      { accountId: null, target: { runtime: 'wsl', wslDistro: 'Ubuntu' } },
      expect.any(Object)
    )
  })

  it.each([undefined, null, '', ' '])(
    'rejects an unresolved WSL target (%j) without writing all distros',
    async (wslDistro) => {
      await expect(
        selectClaudeProviderAccount(remote, { accountId: null, runtime: 'wsl', wslDistro })
      ).rejects.toThrow(/WSL/)
      await expect(
        selectCodexProviderAccount(remote, { accountId: null, runtime: 'wsl', wslDistro })
      ).rejects.toThrow(/WSL/)
      expect(mocks.rpc).not.toHaveBeenCalled()
    }
  )

  it('rejects unresolved local WSL targets before writing', async () => {
    stubLocalWindow()
    await expect(
      selectClaudeProviderAccount(local, { accountId: null, runtime: 'wsl', wslDistro: null })
    ).rejects.toThrow(/WSL/)
    await expect(
      selectCodexProviderAccount(local, { accountId: null, runtime: 'wsl', wslDistro: ' ' })
    ).rejects.toThrow(/WSL/)
    expect(mocks.localClaudeSelect).not.toHaveBeenCalled()
    expect(mocks.localCodexSelect).not.toHaveBeenCalled()
  })

  it('forwards a concrete local WSL target after trimming', async () => {
    stubLocalWindow()
    await selectClaudeProviderAccount(local, {
      accountId: null,
      runtime: 'wsl',
      wslDistro: ' Ubuntu '
    })
    await selectCodexProviderAccount(local, {
      accountId: null,
      runtime: 'wsl',
      wslDistro: ' Ubuntu '
    })

    expect(mocks.localClaudeSelect).toHaveBeenCalledWith({
      accountId: null,
      runtime: 'wsl',
      wslDistro: 'Ubuntu'
    })
    expect(mocks.localCodexSelect).toHaveBeenCalledWith({
      accountId: null,
      runtime: 'wsl',
      wslDistro: 'Ubuntu'
    })
  })

  it('keeps concrete WSL account IDs on the plain methods for older hosts', async () => {
    await selectClaudeProviderAccount(remote, {
      accountId: 'wsl-account',
      runtime: 'wsl',
      wslDistro: 'Ubuntu'
    })
    await selectCodexProviderAccount(remote, {
      accountId: 'wsl-account',
      runtime: 'wsl',
      wslDistro: 'Ubuntu'
    })

    expect(mocks.rpc).toHaveBeenNthCalledWith(
      1,
      remote,
      'accounts.selectClaude',
      expect.objectContaining({ accountId: 'wsl-account' }),
      expect.any(Object)
    )
    expect(mocks.rpc).toHaveBeenCalledWith(
      remote,
      'accounts.selectCodex',
      { accountId: 'wsl-account' },
      expect.any(Object)
    )
  })

  it('keeps host selections on the plain methods', async () => {
    await selectClaudeProviderAccount(remote, { accountId: null, runtime: 'host' })
    await selectCodexProviderAccount(remote, { accountId: null, runtime: 'host' })

    expect(mocks.rpc).toHaveBeenNthCalledWith(
      1,
      remote,
      'accounts.selectClaude',
      expect.objectContaining({ accountId: null }),
      expect.any(Object)
    )
    expect(mocks.rpc).toHaveBeenNthCalledWith(
      2,
      remote,
      'accounts.selectCodex',
      { accountId: null },
      expect.any(Object)
    )
  })
})
