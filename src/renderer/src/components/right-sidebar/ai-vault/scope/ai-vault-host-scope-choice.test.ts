import { afterEach, describe, expect, it, vi } from 'vitest'
import { toRuntimeExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

const gestureFor = vi.hoisted(() => new Set<string>())

vi.mock('@/runtime/rpc/calls/runtime-rpc-background-read', () => ({
  hasRecentUserGestureFor: (environmentId: string) => gestureFor.has(environmentId)
}))

import {
  isAiVaultScopeListAskedByPerson,
  noteAiVaultHostScopeChosen,
  resetAiVaultHostScopeChoiceForTests
} from './ai-vault-host-scope-choice'

const WSL_ENVIRONMENT_ID = 'relayed-wsl:windows:wsl%3Aubuntu'
const WSL_SCOPE = toRuntimeExecutionHostId(WSL_ENVIRONMENT_ID)

describe('isAiVaultScopeListAskedByPerson', () => {
  afterEach(() => {
    gestureFor.clear()
    resetAiVaultHostScopeChoiceForTests()
  })

  it('treats a host pick in the host menu as the person’s list for five seconds', () => {
    noteAiVaultHostScopeChosen(WSL_SCOPE, 1_000)
    expect(isAiVaultScopeListAskedByPerson(WSL_SCOPE, 1_000)).toBe(true)
    expect(isAiVaultScopeListAskedByPerson(WSL_SCOPE, 5_999)).toBe(true)
    expect(isAiVaultScopeListAskedByPerson(WSL_SCOPE, 6_000)).toBe(false)
    expect(isAiVaultScopeListAskedByPerson(toRuntimeExecutionHostId('other-host'), 1_000)).toBe(
      false
    )
  })

  it('treats a recent gesture on a runtime host as the person’s list', () => {
    gestureFor.add(WSL_ENVIRONMENT_ID)
    expect(isAiVaultScopeListAskedByPerson(WSL_SCOPE, 1_000)).toBe(true)
    expect(isAiVaultScopeListAskedByPerson('local', 1_000)).toBe(false)
    gestureFor.delete(WSL_ENVIRONMENT_ID)
    expect(isAiVaultScopeListAskedByPerson(WSL_SCOPE, 1_000)).toBe(false)
  })

  it('forgets a host pick when reset for tests', () => {
    noteAiVaultHostScopeChosen(WSL_SCOPE, 1_000)
    resetAiVaultHostScopeChoiceForTests()
    expect(isAiVaultScopeListAskedByPerson(WSL_SCOPE, 1_000)).toBe(false)
  })
})
