import { afterEach, describe, expect, it, vi } from 'vitest'
import { MIO_AGENT_SESSION_ID_ENV } from '../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { dispatch } from '../dispatch/dispatch'
import { RuntimeClient } from '../runtime/client'

const CASES = [
  [
    'cookie set',
    'path',
    ['cookie', 'set'],
    [
      ['name', 'n'],
      ['value', 'v']
    ]
  ],
  [
    'cookie set',
    'sameSite',
    ['cookie', 'set'],
    [
      ['name', 'n'],
      ['value', 'v']
    ]
  ],
  ['slack find', 'search', ['slack', 'find'], []],
  ['slack find workspace', 'workspace', ['slack', 'find'], [['search', 'deploy']]],
  ['slack read', 'before', ['slack', 'read'], [['ref', 'slack:T1:C1:1.0']]],
  ['slack read', 'download', ['slack', 'read'], [['ref', 'slack:T1:C1:1.0']]],
  [
    'slack read',
    'out',
    ['slack', 'read'],
    [
      ['ref', 'slack:T1:C1:1.0'],
      ['download', 'F1']
    ]
  ],
  [
    'automations create',
    'agent',
    ['automations', 'create'],
    [
      ['bot', 'helper'],
      ['trigger', 'daily'],
      ['name', 'Nightly'],
      ['prompt', 'x']
    ]
  ],
  ['orchestration worker-start', 'task', ['orchestration', 'worker-start'], [['spec', 'x']]],
  ['orchestration worker-start', 'deps', ['orchestration', 'worker-start'], [['spec', 'x']]],
  ['orchestration worker-start', 'run', ['orchestration', 'worker-start'], [['spec', 'x']]]
] as const

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

function clientWithCall() {
  const client = new RuntimeClient('/tmp/mio-group-41-unused', 1_000, null, null)
  const call = vi.spyOn(client, 'call').mockImplementation(async () => {
    throw new Error('Unexpected runtime call')
  })
  return { client, call }
}

describe('blank command selectors', () => {
  it.each(CASES)('%s rejects an empty --%s before acting', async (_name, flag, path, base) => {
    // Slack verbs require a bot session before they read their flags.
    if (path[0] === 'slack') {
      vi.stubEnv(MIO_AGENT_SESSION_ID_ENV, 'session-1')
    }
    const { client, call } = clientWithCall()
    const flags = new Map<string, string | boolean>([...base, [flag, '']])

    await expect(
      dispatch([...path], { flags, client, cwd: '/tmp', json: true })
    ).rejects.toMatchObject({ code: 'invalid_argument' })
    expect(call).not.toHaveBeenCalled()
  })
})
