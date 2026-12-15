import { describe, expect, it, vi } from 'vitest'
import {
  continueStructuredAgentSessionsAtLaunch,
  StructuredAgentSessionLaunchContinuationOnce,
  type StructuredAgentSessionLaunchContinuationDeps
} from './structured-agent-session-launch-continuation'
import type { StructuredAgentSessionResumeCandidate } from '../../../native-chat/agent-session-wire/recovery/structured-agent-session-restart-resume-set'

// What the last run cut and this start left is the same set the restart offer shows, whether or not
// this start continues on its own; only `automatic` says which.
function deps(resumeWorkOnRestart: boolean) {
  const continueAfterRestart = vi.fn(async () => ({ resumed: [], continued: [] }))
  const launch: StructuredAgentSessionLaunchContinuationDeps = {
    restartResume: {
      adoptCrashCuts: async () => 1,
      continueAfterRestart,
      passOverAutomatic: async () => {},
      list: async () => [],
      listFailures: async () => []
    },
    store: {
      listHeldSessionIds: () => ['cut-chat'],
      replacedRuntime: () => ({ runtime: 'last-run', fence: 1, runtimeEnd: 'crash' })
    },
    startedAt: 2_000,
    previousRunStartedAt: async () => 1_000,
    resumeWorkOnRestart: () => resumeWorkOnRestart
  }
  return { launch, continueAfterRestart }
}

describe('continueStructuredAgentSessionsAtLaunch', () => {
  it('names the chats the last run cut with the setting off, continuing none', async () => {
    const { launch, continueAfterRestart } = deps(false)
    const settled = await continueStructuredAgentSessionsAtLaunch(launch)
    expect(settled.automatic).toBe(false)
    expect([...settled.cutByLastRun]).toEqual(['cut-chat'])
    expect(continueAfterRestart).not.toHaveBeenCalled()
  })

  it('names the same chats with the setting on when it continued none of them', async () => {
    const settled = await continueStructuredAgentSessionsAtLaunch(deps(true).launch)
    expect(settled.automatic).toBe(true)
    expect([...settled.cutByLastRun]).toEqual(['cut-chat'])
  })
})

it('answers each paired client once without taking the run from the window or another client', async () => {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the row's identity is compared.
  const row = { sessionId: 'cut-chat' } as StructuredAgentSessionResumeCandidate
  const { launch, continueAfterRestart } = deps(true)
  continueAfterRestart.mockImplementation(async (...args: unknown[]) => {
    const options = args[3]
    if (options && typeof options === 'object' && 'onReserved' in options) {
      if (typeof options.onReserved === 'function') {
        options.onReserved([row])
      }
    }
    return { resumed: [], continued: [] }
  })
  const once = new StructuredAgentSessionLaunchContinuationOnce()
  once.start(launch)
  await once.done
  once.markAnsweredFor('paired-device-a')

  expect(await once.takenBy('paired-device-a')).toEqual([])
  expect(await once.takenBy('paired-device-b')).toEqual([row])
  expect(await once.taken).toEqual([row])
  once.markAnswered()
  expect(await once.taken).toEqual([])
  expect(await once.takenBy('paired-device-b')).toEqual([row])
})
