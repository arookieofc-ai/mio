import { describe, expect, it, vi } from 'vitest'
import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentChildWorkView } from '../../../../shared/agent-status/child-work/agent-status-child-work-view'
import type { JournalOutgrownChild } from '../../agent-session-journal/journal-lifecycle-reads'
import { retireOutgrownStructuredAgentSessionChild } from './structured-agent-session-outgrown-child'
import { childRecord } from './testing/structured-agent-session-restart-resume.test-fixture'

type Session = NonNullable<Parameters<typeof retireOutgrownStructuredAgentSessionChild>[1]>
type Deps = Parameters<typeof retireOutgrownStructuredAgentSessionChild>[2]

const NOW = 1_000
const home = (path: string) => ({ variable: 'CLAUDE_CONFIG_DIR', path })

function submission(
  origin: 'client' | 'host',
  fromPerson = origin === 'client'
): AgentJournalSubmission {
  return {
    clientMessageId: 'send-1',
    fence: 1,
    payloadFingerprint: 'fingerprint',
    dispatchState: 'pending',
    providerItemId: null,
    reason: null,
    submittedAt: NOW,
    resolvedAt: null,
    origin,
    ...(fromPerson ? { source: { kind: 'user' } } : {})
  }
}

function spentSession(facts: Partial<JournalOutgrownChild>, accountKey = 'acct-a'): Session {
  const cursor = { epoch: 'epoch-1', sequence: 0 }
  const reads: Session['journal']['reads'] = {
    outgrownChild: async (): Promise<JournalOutgrownChild> => ({
      signedOut: false,
      usageLimited: false,
      newestTurnCompletedAt: undefined,
      nextMessage: null,
      ...facts
    })
  }
  return {
    operationalRevision: 0,
    child: {
      generation: 'gen-1',
      fence: 1,
      phase: 'ready',
      accountHome: home('/homes/a'),
      accountKey
    },
    journal: { reads, cursor: () => cursor, physicalCursor: () => cursor }
  }
}

/** Whether the retirement stopped the child; the reads are the account and work evidence it weighs. */
async function retire(
  session: Session,
  race: {
    launchAccountKey?: string
    next?: AgentJournalSubmission
    childWorkOpen?: boolean
    nonAgentChildWorkOpen?: boolean
    activeTurn?: boolean
    providerHoldsDispatch?: boolean
    childWork?: readonly AgentChildWorkView[]
  } = {}
): Promise<boolean> {
  let stopped = false
  await retireOutgrownStructuredAgentSessionChild('session-1', session, {
    next: race.next,
    work: {
      currentWork: async () => ({
        kind: 'child-work',
        working: race.activeTurn === true,
        activeTurn: race.activeTurn === true,
        actionablePrompt: false,
        newestTurnCompletedAt: undefined
      }),
      childWork: () => race.childWork,
      childWorkOpen: () => race.childWorkOpen === true,
      ...(race.nonAgentChildWorkOpen !== undefined
        ? { nonAgentChildWorkOpen: () => race.nonAgentChildWorkOpen === true }
        : {}),
      hasOpenDispatch: () => false,
      providerHoldsDispatch: () => race.providerHoldsDispatch === true
    },
    launchAccountHome: async () => home('/homes/a'),
    launchAccountKey: () => race.launchAccountKey ?? 'acct-a',
    stopAgent: async () => {
      stopped = true
    },
    logger: { warn: vi.fn(), error: vi.fn() }
  } satisfies Deps)
  return stopped
}

describe('retireOutgrownStructuredAgentSessionChild on a spent account', () => {
  it('keeps open child work on the account the child launched under', async () => {
    const limited = spentSession({ usageLimited: true })
    expect(
      await retire(limited, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: true,
        next: submission('client')
      })
    ).toBe(false)
  })

  it('retires over stalled subagents once the chat switched accounts, on both automatic and person sends', async () => {
    const limited = spentSession({ usageLimited: true })
    expect(
      await retire(limited, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: false,
        launchAccountKey: 'acct-b',
        next: submission('host', false)
      })
    ).toBe(true)
    expect(
      await retire(limited, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: false,
        launchAccountKey: 'acct-b',
        next: submission('client')
      })
    ).toBe(true)
    // A running turn and held dispatch still outrank replacement.
    expect(
      await retire(limited, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: false,
        launchAccountKey: 'acct-b',
        next: submission('client'),
        activeTurn: true
      })
    ).toBe(false)
    expect(
      await retire(limited, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: false,
        launchAccountKey: 'acct-b',
        next: submission('client'),
        providerHoldsDispatch: true
      })
    ).toBe(false)
  })

  it('retires over background commands only for a person send, including host-routed messages', async () => {
    const signedOut = spentSession({ signedOut: true })
    expect(
      await retire(signedOut, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: true,
        launchAccountKey: 'acct-b',
        next: submission('host', false)
      })
    ).toBe(false)
    expect(
      await retire(signedOut, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: true,
        launchAccountKey: 'acct-b',
        next: submission('client')
      })
    ).toBe(true)
    // Slack and mail arrive from the host on a person's behalf.
    expect(
      await retire(signedOut, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: true,
        launchAccountKey: 'acct-b',
        next: submission('host', true)
      })
    ).toBe(true)
  })

  it('stops a signed-out child on the same account over a settled subagent, but keeps it when a subagent is open', async () => {
    const settled = spentSession({ signedOut: true })
    expect(
      await retire(settled, {
        next: submission('client'),
        childWork: [
          childRecord({ id: 'task-a', kind: 'agent', state: 'done', settledAt: NOW + 10 })
        ]
      })
    ).toBe(true)
    expect(
      await retire(settled, {
        next: submission('client'),
        childWorkOpen: true,
        nonAgentChildWorkOpen: false
      })
    ).toBe(false)
  })

  it('keeps a healthy child and its open work when the account merely changed', async () => {
    const healthy = spentSession({}, 'acct-a')
    expect(
      await retire(healthy, {
        childWorkOpen: true,
        nonAgentChildWorkOpen: false,
        launchAccountKey: 'acct-b',
        next: submission('client')
      })
    ).toBe(false)
  })
})
