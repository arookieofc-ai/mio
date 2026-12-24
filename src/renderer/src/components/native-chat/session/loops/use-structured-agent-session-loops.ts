import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { translate } from '@/i18n/i18n'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import { subscribeStructuredAgentSessionLoops } from '@/runtime/native-chat/requests/structured-agent-session-subscriptions'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type {
  AgentSessionLoopDescriptor,
  AgentSessionLoopOperation,
  AgentSessionLoopResult
} from '../../../../../../shared/agent-session/session-loops/agent-session-loop-types'
import { parseAgentSessionLoopArgument } from '../../../../../../shared/agent-session/session-loops/agent-session-loop-parser'
import type { StructuredAgentSessionCommandOutcome } from '../../../../../../shared/agent-session/view/structured-agent-session-composer'

export type NativeChatSessionLoopsState = {
  loops: readonly AgentSessionLoopDescriptor[]
  expanded: boolean
  setExpanded: (expanded: boolean) => void
  execute: (operation: AgentSessionLoopOperation) => Promise<AgentSessionLoopResult>
  runSlashCommand: (
    argument: string
  ) => Promise<Omit<StructuredAgentSessionCommandOutcome, 'handled'>>
}

const EMPTY_LOOPS: readonly AgentSessionLoopDescriptor[] = []

function formatParseError(
  reason: 'missingPrompt' | 'tooShort' | 'tooLong' | 'invalidInterval'
): string {
  switch (reason) {
    case 'missingPrompt':
      return translate(
        'components.native-chat.loop.missingPrompt',
        'Include a prompt after the interval, e.g. /loop 5m check build status.'
      )
    case 'tooShort':
      return translate('components.native-chat.loop.tooShort', 'Loop interval must be at least 1s.')
    case 'tooLong':
      return translate('components.native-chat.loop.tooLong', 'Loop interval cannot exceed 7d.')
    case 'invalidInterval':
      return translate(
        'components.native-chat.loop.invalidInterval',
        'Invalid interval. Use s, m, h, or d (e.g. 30s, 5m, 2h, 1d).'
      )
  }
}

export function useStructuredAgentSessionLoops(args: {
  sessionId: string
  target: RuntimeClientTarget
  enabled: boolean
}): NativeChatSessionLoopsState | undefined {
  const { sessionId, target, enabled } = args
  const [loops, setLoops] = useState<readonly AgentSessionLoopDescriptor[]>(EMPTY_LOOPS)
  const [expanded, setExpanded] = useState(false)
  const streamRevision = useRef(0)

  useEffect(() => {
    streamRevision.current++
    setLoops(EMPTY_LOOPS)
    setExpanded(false)
    if (!enabled) {
      return
    }
    let disposed = false
    let unsubscribe = (): void => {}
    void subscribeStructuredAgentSessionLoops(
      target,
      sessionId,
      (event) => {
        if (disposed || event.sessionId !== sessionId) {
          return
        }
        streamRevision.current++
        setLoops(event.loops)
        if (event.loops.length === 0) {
          setExpanded(false)
        }
      },
      () => {},
      () => {}
    ).then((handle) => {
      if (disposed) {
        handle.unsubscribe()
      } else {
        unsubscribe = handle.unsubscribe
      }
    })
    return () => {
      disposed = true
      unsubscribe()
    }
  }, [enabled, sessionId, target])

  const execute = useCallback(
    async (operation: AgentSessionLoopOperation): Promise<AgentSessionLoopResult> => {
      const revision = streamRevision.current
      const result = await callStructuredAgentSession<AgentSessionLoopResult>(
        target,
        'agentSession.loop',
        { sessionId, operation }
      )
      // The immediate first run can publish a newer snapshot before creation returns.
      if (revision !== streamRevision.current) {
        return result
      }
      setLoops(result.loops)
      if (result.loops.length === 0) {
        setExpanded(false)
      }
      return result
    },
    [sessionId, target]
  )

  const runSlashCommand = useCallback(
    async (argument: string): Promise<Omit<StructuredAgentSessionCommandOutcome, 'handled'>> => {
      const parsed = parseAgentSessionLoopArgument(argument)
      if (parsed.kind === 'error') {
        return { accepted: false, error: formatParseError(parsed.reason) }
      }
      try {
        if (parsed.kind === 'list') {
          const result = await execute({ action: 'list' })
          if (result.loops.length === 0) {
            return {
              accepted: true,
              error: translate(
                'components.native-chat.loop.noneActive',
                'No active loops in this chat. Run /loop [interval] <prompt> (e.g. /loop 5m check build).'
              )
            }
          }
          setExpanded(true)
          return { accepted: true, error: null }
        }
        const operation: AgentSessionLoopOperation =
          parsed.kind === 'create'
            ? { action: 'create', intervalMs: parsed.intervalMs, prompt: parsed.prompt }
            : parsed.kind === 'pause'
              ? { action: 'pause', ...(parsed.loopId ? { loopId: parsed.loopId } : {}) }
              : parsed.kind === 'resume'
                ? { action: 'resume', ...(parsed.loopId ? { loopId: parsed.loopId } : {}) }
                : { action: 'stop', ...(parsed.loopId ? { loopId: parsed.loopId } : {}) }
        const result = await execute(operation)
        if (!result.ok) {
          return { accepted: false, error: result.error }
        }
        if (parsed.kind === 'create' && result.loops.length > 1) {
          setExpanded(true)
        }
        return { accepted: true, error: null }
      } catch (error) {
        return {
          accepted: false,
          error:
            error instanceof Error && error.message
              ? error.message
              : translate('components.native-chat.loop.failed', 'Could not update session loop.')
        }
      }
    },
    [execute]
  )

  return useMemo(
    () => (enabled ? { loops, expanded, setExpanded, execute, runSlashCommand } : undefined),
    [enabled, execute, expanded, loops, runSlashCommand]
  )
}
