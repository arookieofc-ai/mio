import { describe, expect, it } from 'vitest'
import { sendDueUsageLimitContinues } from './structured-agent-session-usage-limit-send'

describe('sendDueUsageLimitContinues restart cap', () => {
  it('holds a restart slot until the chat stays idle or has held it for ten minutes', async () => {
    const working = new Set<string>()
    const restarts = new Map<string, { at: number; idleSince?: number }>()
    const sent: string[] = []
    const cut = {
      turnItemId: 't1',
      resetsAt: 100_000,
      turnEndedAt: 100_000 - 1000,
      chain: 0,
      fence: 1
    }
    const cold = Array.from({ length: 14 }, (_, index) => `cold-${index + 1}`)
    let now = 0
    const pass = () => {
      now += 10_000
      return sendDueUsageLimitContinues({
        due: cold.filter((id) => !sent.includes(id)).map((id) => ({ id, at: 0, cut })),
        deps: { agentBusy: (id) => working.has(id), hasLiveAgent: () => false, now: () => now },
        restarts,
        send: async (id) => {
          sent.push(id)
          working.add(id)
        }
      })
    }

    for (let passes = 0; passes < 8; passes += 1) {
      await pass()
    }
    expect(sent).toEqual(cold.slice(0, 12))

    // One idle reading can fall inside a turn; the slot is kept until the next one agrees.
    working.delete('cold-3')
    await pass()
    working.add('cold-3')
    await pass()
    working.delete('cold-3')
    await pass()
    expect(sent).toEqual(cold.slice(0, 12))
    await pass()
    expect(sent).toEqual(cold.slice(0, 13))

    now += 10 * 60_000
    await pass()
    expect(sent).toEqual(cold)
  })
})
