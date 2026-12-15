import { describe, expect, it } from 'vitest'
import { AiVaultPendingRefresh } from './ai-vault-pending-refresh'

describe('AiVaultPendingRefresh', () => {
  it('returns nothing until a refresh is queued and clears the queue on take', () => {
    const pending = new AiVaultPendingRefresh()
    expect(pending.take()).toBeNull()
    pending.queue({ force: false, background: true, poll: true }, false)
    expect(pending.take()).toEqual({ force: false, background: true, poll: true })
    expect(pending.take()).toBeNull()
  })

  it('keeps a person’s queued refresh a wake behind an automatic poll', () => {
    const pending = new AiVaultPendingRefresh()
    pending.queue({ background: true, poll: true }, false)
    pending.queue({ force: true, poll: false }, false)
    expect(pending.take()).toEqual({ force: true, background: false, poll: false })
  })

  it('does not let a cached answer turn a person’s refresh into a poll', () => {
    const pending = new AiVaultPendingRefresh()
    pending.queue({ background: true, poll: true }, false)
    pending.queue({ force: true, reuseLoadedDepth: true, poll: false }, true)
    expect(pending.take()).toEqual({ force: true, background: true, poll: false })
  })

  it('keeps a later automatic poll from clearing a person’s wake', () => {
    const pending = new AiVaultPendingRefresh()
    pending.queue({ poll: false }, false)
    pending.queue({ background: true, poll: true }, false)
    expect(pending.take()).toEqual({ force: false, background: false, poll: false })
  })

  it('drops queued refreshes on clear', () => {
    const pending = new AiVaultPendingRefresh()
    pending.queue({ force: true, background: false, poll: false }, false)
    pending.clear()
    expect(pending.take()).toBeNull()
    pending.queue({ background: true, poll: true }, false)
    expect(pending.take()).toEqual({ force: false, background: true, poll: true })
  })
})
