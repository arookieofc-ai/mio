import { memo, useEffect, useMemo } from 'react'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSession } from '../native-chat/session/structured/use-structured-agent-session'
import { useNativeChatAsyncQuestions } from '../native-chat/prompts/use-native-chat-async-questions'
import { useStructuredAgentSessionAsyncQuestionSkip } from '../native-chat/prompts/use-structured-agent-session-async-question-skip'
import {
  NativeChatAsyncQuestionAnnouncement,
  structuredAsyncQuestionSource
} from '../native-chat/prompts/NativeChatStructuredAsyncQuestion'
import { chatPaneKey } from '../../../../shared/agent-session/view/structured-agent-session-projection'
import type { QueuedMessageCard } from '../../../../shared/agent-session/view/structured-agent-session-queued-cards'
import type { AskPrompt } from '../../../../shared/native-chat/input/questions/native-chat-ask-types'
import type { BotGroupTurn } from '../../../../shared/bots/bot-group'
import {
  createBotGroupSessionViewHook,
  type BotGroupSessionView
} from '../../../../shared/bots/use-bot-group-session-view'

/** The question a member asked without stopping, as its own chat would show it. */
export type BotGroupMemberAsyncQuestion = {
  prompt: AskPrompt
  dismiss: () => void
  ownerKey: string
  answerPending: boolean
}

export type BotGroupSession = BotGroupSessionView<
  ReturnType<typeof useStructuredAgentSession> & {
    asyncQuestion: BotGroupMemberAsyncQuestion | null
    /** What still queues a posted answer: the member's queue cards and the steers its host holds. */
    answerCards: readonly Pick<QueuedMessageCard, 'messageId' | 'hold'>[]
  }
>
const useSessionView = createBotGroupSessionViewHook({ useEffect, useMemo })
export const BotGroupSessionReader = memo(function BotGroupSessionReader({
  target,
  turn,
  visible,
  report
}: {
  /** The group's host, which runs its members' sessions. */
  target: RuntimeClientTarget
  turn: Pick<BotGroupTurn, 'sessionId' | 'agent'> & { operationIds: readonly string[] }
  visible: boolean
  report: (sessionId: string, session: BotGroupSession | null) => void
}): React.JSX.Element | null {
  const controller = useStructuredAgentSession({
    sessionId: turn.sessionId,
    agent: turn.agent,
    target,
    isVisible: visible,
    queueFollowUps: true
  })
  const journal = useMemo(
    () => ({ items: controller.journalItems, submissions: controller.submissions }),
    [controller.journalItems, controller.submissions]
  )
  const { readCurrent, hasOlder, loadingOlder, loadOlder } = controller
  const { asyncQuestion, answerCards, announcement } = useMemberAsyncQuestion(
    target,
    turn.sessionId,
    turn.agent,
    controller
  )
  useSessionView({
    sessionId: turn.sessionId,
    operationIds: turn.operationIds,
    journal,
    canLoadEarlier: readCurrent && hasOlder && !loadingOlder,
    loadEarlier: loadOlder,
    report,
    session: { ...controller, asyncQuestion, answerCards }
  })
  return visible ? <NativeChatAsyncQuestionAnnouncement announcement={announcement} /> : null
})

/** Reads a member's async question with the inputs its own chat pane uses. */
function useMemberAsyncQuestion(
  target: RuntimeClientTarget,
  sessionId: string,
  agent: string,
  controller: Pick<
    ReturnType<typeof useStructuredAgentSession>,
    'epoch' | 'messages' | 'prompts' | 'queuedMessages' | 'status'
  >
): Pick<BotGroupSession, 'asyncQuestion' | 'answerCards'> &
  Pick<ReturnType<typeof useNativeChatAsyncQuestions>, 'announcement'> {
  const skip = useStructuredAgentSessionAsyncQuestionSkip(target, sessionId)
  const { epoch } = controller
  const paneKey = chatPaneKey(sessionId)
  const { sourceKey, sourceScope } = useMemo(
    () => structuredAsyncQuestionSource(target, agent, sessionId, epoch),
    [target, agent, sessionId, epoch]
  )
  const queuedCards = controller.queuedMessages.cards
  const queuedTexts = useMemo(() => queuedCards.map((card) => card.text), [queuedCards])
  const { prompt, announcement, dismiss, ownerKey, answerPending, heldSteers } =
    useNativeChatAsyncQuestions({
      paneKey,
      sourceKey,
      sourceScope,
      viewKey: paneKey,
      messages: controller.messages,
      settled: controller.status === 'ready' && controller.prompts.length === 0,
      queuedTexts,
      skip
    })
  const asyncQuestion = useMemo(
    () => (prompt ? { prompt, dismiss, ownerKey, answerPending } : null),
    [prompt, dismiss, ownerKey, answerPending]
  )
  const answerCards = useMemo(
    () => (heldSteers.length > 0 ? [...queuedCards, ...heldSteers] : queuedCards),
    [queuedCards, heldSteers]
  )
  return { asyncQuestion, answerCards, announcement }
}
