import type { StructuredAgentSessionResumeOutcome } from './structured-agent-session-agent-start'

type FailedStart = Extract<StructuredAgentSessionResumeOutcome, { ok: false }>

function finalAnswer(failure: FailedStart): FailedStart {
  const { replayOnce: _key, replayAccount: _account, ...answer } = failure
  return { ...answer, retry: false }
}

export function structuredAgentSessionStartReplay(startedFor: string | undefined) {
  let original: FailedStart | undefined
  return {
    accountFence: () => original?.replayAccount,
    admit(
      result: StructuredAgentSessionResumeOutcome,
      stopped: boolean
    ): StructuredAgentSessionResumeOutcome {
      if (result.ok || result.aborted || result.expired) {
        return result
      }
      if (original) {
        return finalAnswer(result.accountFenced ? original : result)
      }
      if (!result.replayOnce) {
        return result
      }
      const requiresAccount = result.replayOnce === 'codex-relay-no-spawn'
      if (!startedFor || stopped || !result.retry || (requiresAccount && !result.replayAccount)) {
        return finalAnswer(result)
      }
      original = result
      return result
    }
  }
}
