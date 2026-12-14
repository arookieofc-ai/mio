import { useAgentStatusSelector } from '@/runtime/agent-status/use-agent-status'
import { useMemo } from 'react'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import type { NativeChatSettledTurns } from '../../../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import {
  nativeChatHookLatestTurnWorkedSeconds,
  nativeChatHookTurnStartedAt,
  nativeChatTerminalTranscriptTiming,
  nativeChatTerminalSettledTurns
} from '../../../../../../shared/native-chat/transcript/turns/native-chat-terminal-turn'
import { resolveNativeChatHookState } from '../../../../../../shared/native-chat/transcript/streaming/native-chat-live-status'

/** Keep host live/latest-turn timing and historical transcript durations across pane remounts. */
export function useNativeChatTerminalTurnTiming(
  paneKey: string,
  messages: readonly NativeChatMessage[],
  turnActive: boolean
): { workingStartedAt: number | null; settledTurns: NativeChatSettledTurns } {
  const turnStartedAt = useAgentStatusSelector(paneKey, nativeChatHookTurnStartedAt)
  const latestWorkedSeconds = useAgentStatusSelector(paneKey, (entry) =>
    nativeChatHookLatestTurnWorkedSeconds(entry, resolveNativeChatHookState(entry) === null)
  )
  const transcript = useMemo(() => nativeChatTerminalTranscriptTiming(messages), [messages])
  const settledTurns = useMemo(
    () =>
      nativeChatTerminalSettledTurns({
        transcriptSettled: transcript.transcriptSettled,
        latestTurnId: transcript.latestTurnId,
        latestWorkedSeconds,
        turnStartedAt,
        turnActive
      }),
    [transcript, latestWorkedSeconds, turnStartedAt, turnActive]
  )
  return { workingStartedAt: turnActive ? turnStartedAt : null, settledTurns }
}
