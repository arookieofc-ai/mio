import { expect, it } from 'vitest'
import {
  normalizeClaudeRuntimeSelection,
  setSelectedClaudeAccountIdForTarget
} from '../../claude-accounts/selection/runtime-selection'
import {
  normalizeCodexRuntimeSelection,
  setSelectedCodexAccountIdForTarget
} from '../../codex-accounts/account-management/runtime-selection'

it('persists Claude host pick provenance while WSL changes preserve it', () => {
  let selection = normalizeClaudeRuntimeSelection({
    activeClaudeManagedAccountId: null,
    activeClaudeManagedAccountIdsByRuntime: { host: null, wsl: {} }
  })
  selection = setSelectedClaudeAccountIdForTarget(selection, 'work', { runtime: 'host' }, 'person')
  expect(selection.hostPick).toEqual({ id: 'work', by: 'person' })

  selection = setSelectedClaudeAccountIdForTarget(
    selection,
    'automatic-work',
    { runtime: 'host' },
    'automatic'
  )
  expect(selection.hostPick).toEqual({ id: 'automatic-work', by: 'automatic' })

  const withWsl = setSelectedClaudeAccountIdForTarget(
    selection,
    'wsl-work',
    { runtime: 'wsl', wslDistro: 'Ubuntu' },
    'person'
  )
  expect(withWsl.hostPick).toEqual({ id: 'automatic-work', by: 'automatic' })
  expect(
    normalizeClaudeRuntimeSelection({
      activeClaudeManagedAccountId: withWsl.host,
      activeClaudeManagedAccountIdsByRuntime: withWsl
    })
  ).toEqual(withWsl)
})

it('persists Codex host pick provenance and drops it after a host mismatch', () => {
  let selection = normalizeCodexRuntimeSelection({
    activeCodexManagedAccountId: null,
    activeCodexManagedAccountIdsByRuntime: { host: null, wsl: {} }
  })
  selection = setSelectedCodexAccountIdForTarget(selection, 'work', { runtime: 'host' }, 'person')
  expect(selection.hostPick).toEqual({ id: 'work', by: 'person' })

  selection = setSelectedCodexAccountIdForTarget(
    selection,
    'automatic-work',
    { runtime: 'host' },
    'automatic'
  )
  expect(selection.hostPick).toEqual({ id: 'automatic-work', by: 'automatic' })

  const changedHost = setSelectedCodexAccountIdForTarget(selection, 'different-work', {
    runtime: 'host'
  })
  expect(changedHost).toEqual({ host: 'different-work', wsl: {} })
  expect(
    normalizeCodexRuntimeSelection({
      activeCodexManagedAccountId: changedHost.host,
      activeCodexManagedAccountIdsByRuntime: {
        ...changedHost,
        hostPick: { id: 'automatic-work', by: 'automatic' }
      }
    })
  ).toEqual(changedHost)
})
