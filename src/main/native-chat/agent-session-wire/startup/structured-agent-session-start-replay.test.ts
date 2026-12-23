import { describe, expect, it } from 'vitest'
import { structuredAgentSessionStartReplay } from './structured-agent-session-start-replay'
import { AgentSessionAcquisitionExitProvenError } from '../acquisition/structured-agent-session-acquisition-errors'
import {
  provenAgentSessionStartFailure,
  retryableAgentSessionAcquisition
} from './structured-agent-session-start-failure'
import { ProviderRelayNoSpawnError } from '../../../provider-relay/provider-relay-no-spawn'
import { codexUnsentAcquireFailure } from '../../../codex/app-server/codex-startup-outcome'
import { refuseUnclassified } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'

const home = { variable: 'CODEX_HOME', path: '/a' }
const unsent = {
  ok: false,
  refusal: refuseUnclassified('agent_session_owner_restart_failed', 'nothing ran'),
  retry: true,
  replayOnce: 'codex-relay-no-spawn',
  replayAccount: home
} as const

describe('a send whose provider launch was proven unsent', () => {
  it('requires proof for this chat and an exit-proven cleanup', () => {
    const absent = new ProviderRelayNoSpawnError('a', 'no-control-socket')
    const failure = codexUnsentAcquireFailure(absent, home, 'a')
    expect(retryableAgentSessionAcquisition(failure)).toBe(false)
    const settled = new AgentSessionAcquisitionExitProvenError(failure)
    expect(retryableAgentSessionAcquisition(settled)).toBe(true)
    expect(provenAgentSessionStartFailure(settled)?.replayAccount).toBe(home)
    for (const error of [
      new Error('reply lost'),
      new ProviderRelayNoSpawnError('b', 'no-control-socket')
    ]) {
      const refusal = new AgentSessionAcquisitionExitProvenError(
        codexUnsentAcquireFailure(error, home, 'a')
      )
      expect(retryableAgentSessionAcquisition(refusal)).toBe(false)
    }
  })

  it('keeps the original account and permits just one more launch for that send', () => {
    const flight = structuredAgentSessionStartReplay('send')
    expect(flight.admit(unsent, false)).toBe(unsent)
    expect(flight.accountFence()).toBe(home)
    expect(flight.admit(unsent, false)).toMatchObject({ retry: false })
    expect(flight.admit({ ...unsent, accountFenced: true }, false)).toEqual({
      ok: false,
      refusal: unsent.refusal,
      retry: false
    })
  })

  it('refuses a stopped or non-send start and leaves ordinary retry decisions alone', () => {
    const flight = structuredAgentSessionStartReplay('send')
    expect(flight.admit(unsent, true)).toMatchObject({ retry: false })
    expect(structuredAgentSessionStartReplay(undefined).admit(unsent, false)).toMatchObject({
      retry: false
    })
    const temporary = { ok: false, refusal: unsent.refusal, retry: true } as const
    expect(flight.admit(temporary, false)).toBe(temporary)
    expect(flight.accountFence()).toBeUndefined()
  })
})
