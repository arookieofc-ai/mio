import { describe, expect, it } from 'vitest'
import type { StructuredAgentId } from '../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'
import type { StructuredProviderSessionOwnership } from '../../native-chat/agent-session-wire/host/structured-provider-session-ownership'
import { parseResumeInvocations, resumesOwnedSession } from './history-row-ownership-lookup'

const targets = (command: string) =>
  parseResumeInvocations(command).map(({ provider, target }) => ({ provider, target }))

function ownedSession(
  provider: StructuredAgentId,
  providerSessionId: string
): StructuredProviderSessionOwnership {
  return {
    sessionId: 'chat-1',
    workspaceId: 'wt-1',
    provider,
    providerSessionId,
    wslDistro: null,
    ownerObservation: {
      claimStatus: 'released',
      handoffStage: null,
      handoffOperationId: null,
      ownerProcess: null,
      reservedSpawnToken: null,
      provenHandleLinkId: null,
      leaseDeadlineAt: 0,
      lastRenewedAt: 0,
      deathEvidence: null,
      unreconciled: false
    },
    role: 'head',
    key: { family: provider, id: providerSessionId, home: null }
  }
}

const resumesOwned = (command: string, owned: StructuredProviderSessionOwnership) =>
  parseResumeInvocations(command).some((invocation) => resumesOwnedSession(invocation, owned))

describe('parseResumeInvocations for Auggie', () => {
  it.each([
    ['auggie --session sess-1', [{ provider: 'aug', target: 'sess-1' }]],
    ['auggie --session=sess-1', [{ provider: 'aug', target: 'sess-1' }]],
    ['auggie --resume', [{ provider: 'aug', target: null }]],
    ['auggie -r', [{ provider: 'aug', target: null }]],
    ['auggie --continue', [{ provider: 'aug', target: null }]],
    ['auggie -c', [{ provider: 'aug', target: null }]],
    ['auggie --fork sess-1', []],
    ['auggie --acp', []]
  ])('reads `%s`', (command, expected) => {
    expect(targets(command)).toEqual(expected)
  })

  const uuid = '0b6f3c1e-2d4a-4f8b-9c7e-1a2b3c4d5e6f'

  it.each([
    [`auggie --session ${uuid}`, true],
    ['auggie --session 0b6f3c1e', true],
    [`auggie --session /home/u/.augment/sessions-v2/2026-12-13T10-15-00_${uuid}.jsonl`, true],
    [
      `auggie --session ${String.fromCharCode(39)}C:\\Users\\u\\.augment\\sessions-v2\\x_${uuid}.jsonl${String.fromCharCode(39)}`,
      true
    ],
    ['auggie --session 1a2b3c4d', false]
  ])('guards `%s` against an owned session: %s', (command, expected) => {
    expect(resumesOwned(command, ownedSession('aug', uuid))).toBe(expected)
  })
})

describe('parseResumeInvocations for Goose', () => {
  it.each([
    [
      'goose session --resume --session-id 20251213_101500_abcd',
      [{ provider: 'goose', target: '20251213_101500_abcd' }]
    ],
    [
      'goose run --resume --session-id=20251213_101500_abcd',
      [{ provider: 'goose', target: '20251213_101500_abcd' }]
    ],
    ['goose session --resume --id sess-1', [{ provider: 'goose', target: 'sess-1' }]],
    ['goose session -r -n sess-1', [{ provider: 'goose', target: 'sess-1' }]],
    ['goose session --resume --name sess-1', [{ provider: 'goose', target: 'sess-1' }]],
    [
      'goose session --resume --path /a/20251213_101500_abcd.jsonl',
      [{ provider: 'goose', target: '/a/20251213_101500_abcd.jsonl' }]
    ],
    ['goose session --resume', []],
    ['goose session -r', []],
    ['goose session --name sess-1', []],
    ['goose session --resume --fork --session-id 20251213_101500_abcd', []],
    ['goose acp', []]
  ])('reads `%s`', (command, expected) => {
    expect(targets(command)).toEqual(expected)
  })

  it.each([
    ['goose session --resume --session-id 20261213_12', true],
    ['goose session --resume --path /a/20261213_12.jsonl', true],
    ['goose session --resume --session-id 20261213_1', false],
    ['goose session --resume --path /a/20261213_1.jsonl', false],
    ['goose session --resume --fork --session-id 20261213_12', false]
  ])('guards `%s` against owned session 20261213_12: %s', (command, expected) => {
    expect(resumesOwned(command, ownedSession('goose', '20261213_12'))).toBe(expected)
  })
})
