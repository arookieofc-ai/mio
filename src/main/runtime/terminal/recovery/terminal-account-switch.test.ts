import { describe, expect, it, vi } from 'vitest'
import { TerminalAccountSwitch } from './terminal-account-switch'

describe('TerminalAccountSwitch', () => {
  it('coalesces panes on one outgoing account into one selection', async () => {
    let selected = 'a'
    let now = 100
    const select = vi.fn(async (_provider, target, current) => {
      expect(current()).toBe(true)
      await Promise.resolve()
      selected = target
    })
    const switching = new TerminalAccountSwitch({
      now: () => now,
      selected: () => selected,
      roster: async () => ({
        selected: 'a',
        accounts: [
          { id: 'a', identity: 'a@example.com', unavailable: false },
          { id: 'b', identity: 'b@example.com', unavailable: false }
        ]
      }),
      select
    })

    const first = switching.resolve('codex', 'a', 1_000, () => true)
    const second = switching.resolve('codex', 'a', 1_000, () => true)
    await expect(Promise.all([first, second])).resolves.toEqual(['b', 'b'])
    expect(select).toHaveBeenCalledTimes(1)

    now = 1_001
    await expect(switching.resolve('codex', 'b', 2_000, () => true)).resolves.toBeUndefined()
  })

  it('does not select after a pane loses its current proof', async () => {
    let selected = 'a'
    let current = true
    let releaseRoster: (() => void) | undefined
    const select = vi.fn(async (_provider, target) => {
      selected = target
    })
    const switching = new TerminalAccountSwitch({
      now: () => 100,
      selected: () => selected,
      roster: () =>
        new Promise((resolve) => {
          releaseRoster = () =>
            resolve({
              selected: 'a',
              accounts: [
                { id: 'a', identity: 'a@example.com', unavailable: false },
                { id: 'b', identity: 'b@example.com', unavailable: false }
              ]
            })
        }),
      select
    })
    const result = switching.resolve('claude', 'a', 1_000, () => current)
    current = false
    releaseRoster?.()
    await expect(result).resolves.toBeUndefined()
    expect(select).not.toHaveBeenCalled()
  })
})
