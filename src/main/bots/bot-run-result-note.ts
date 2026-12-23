// An automation run's result as a note in its bot's Chat: the person sees it, the bot reads it later.

import { cloudConversation } from '../../shared/connectors/connector-cloud-schemas'
import { localReplyAccount } from '../external-conversations/local-connector-replies'
import { enqueueLocalConversationPost } from '../local-connectors/post-to-owner'
import type { ConnectorTurnFor } from '../../shared/connectors/connector-cloud-contract'
import type { ConnectorResult } from '../connector-cloud/connector-cloud-request'
import type { ConversationKey } from '../external-conversations/external-conversation-types'
import type { AgentMessageSource } from '../../shared/agent-session/journal/agent-session-message-source'
import {
  formatMioSessionAddress,
  isMioSessionId
} from '../../shared/agent-session/identity/mio-session-address'
import type { MioRuntimeService } from '../runtime/mio-runtime'
import type { AutomationBotTarget } from '../../shared/automations/automation-definition'
import { hasAutomationSchedule } from '../../shared/automation-event-triggers'
import {
  automationResultNoteBody,
  automationResultNoteClientMessageId,
  makeAutomationResultNote,
  type AutomationResultNote
} from '../../shared/bots/bot-automation-result-note'
import { writeStructuredAgentSessionMioNote } from '../native-chat/agent-session-wire/structured-agent-session-mio-note'
import { requireStructuredHost, type runtimeBotChats } from './bot-chat-session'
import type { Bot } from '../../shared/bot-types'
import type { BotRunResult } from './bot-run-results'

export type BotRunNoteDependencies = {
  /** An Mio note in the bot's Chat: the agent reads it only with the person's next message. */
  noteToChat(bot: Bot, note: AutomationResultNote): Promise<unknown>
}

/** A run in its own conversation leaves a note in the Chat, unless the bot is to react to it. */
export function takesNote(
  target: Pick<AutomationBotTarget, 'runsIn' | 'resultsTo' | 'letBotReact'>
): boolean {
  return target.resultsTo === 'chat' && target.runsIn === 'new' && !target.letBotReact
}

/** Finished notes go only where the target takes a note; couldn't-finish notes go to Home Chat for
 *  every run in its own conversation (runsIn 'chat' is already there). Writing can fail; the run
 *  still ended, so its history records only the miss. */
export async function leave(
  deps: BotRunNoteDependencies,
  result: BotRunResult,
  outcome: AutomationResultNote['outcome'],
  text: string
): Promise<{ error?: string }> {
  const shouldLeave =
    outcome === 'couldNotFinish' ? result.target.runsIn === 'new' : takesNote(result.target)
  if (!shouldLeave) {
    return {}
  }
  try {
    await deps.noteToChat(result.bot, botRunResultNote(result, outcome, text))
    return {}
  } catch (error) {
    console.warn('[bots] could not add a run result note to the Chat', error)
    return { error: "The result couldn't be added to the bot's Chat." }
  }
}

function botRunResultNote(
  { automation, bot, run, sessionId }: BotRunResult,
  outcome: AutomationResultNote['outcome'],
  result: string
): AutomationResultNote {
  return makeAutomationResultNote({
    automationId: automation.id,
    automationName: automation.name,
    botName: bot.name,
    runId: run.id,
    sessionId,
    trigger: hasAutomationSchedule(automation) ? 'schedule' : 'event',
    outcome,
    result,
    at: Date.now()
  })
}

export function runtimeNoteToChat(
  runtime: MioRuntimeService,
  chats: ReturnType<typeof runtimeBotChats>
): BotRunNoteDependencies['noteToChat'] {
  return async (bot, note) =>
    writeStructuredAgentSessionMioNote(
      await requireStructuredHost(runtime),
      await chats.ensure(bot.id),
      automationResultNoteClientMessageId(note.runId),
      automationResultNoteBody(note)
    )
}

/** The run's conversation as the Chat shows the sender of its result. */
export function runtimeReplyInThread(
  runtime: MioRuntimeService
): (
  conversation: ConversationKey,
  replyId: string,
  text: string,
  turnFor: ConnectorTurnFor
) => Promise<ConnectorResult<{ notices?: string[] }>> | null {
  return (conversation, replyId, text, turnFor) => {
    if (localReplyAccount(conversation)) {
      return enqueueLocalConversationPost(runtime, {
        conversation,
        postId: replyId,
        text
      }).then((saved) =>
        saved
          ? { ok: true, value: {} }
          : { ok: false, status: 503, error: 'local_delivery_failed', retryAfterMs: null }
      )
    }
    const cloud = cloudConversation(conversation)
    return cloud
      ? (runtime
          .getConnectorCloud()
          ?.reply({ replyId, conversation: cloud, turnId: Date.now(), text, turnFor }) ?? null)
      : null
  }
}

/** The run's conversation as the Chat shows the sender of its result. */
export function runSender(sessionId: string, name: string): AgentMessageSource {
  return {
    kind: 'agent',
    senders: isMioSessionId(sessionId)
      ? [
          {
            party: {
              address: formatMioSessionAddress(sessionId),
              terminalHandle: null,
              mioSessionId: sessionId
            },
            name
          }
        ]
      : [],
    orchestration: null
  }
}

/** Why the result can't wake an Mio bot it mentions, said in the run where it shows. */
export async function noteNotices(
  noteToRun: (sessionId: string, noteId: string, text: string) => Promise<unknown>,
  result: Pick<BotRunResult, 'sessionId' | 'run'>,
  notices: readonly string[] | undefined
): Promise<void> {
  if (!notices?.length) {
    return
  }
  await noteToRun(result.sessionId, `result-notices:${result.run.id}`, notices.join('\n')).catch(
    (noteError: unknown) =>
      console.warn('[bots] could not note a result’s notices in its run', noteError)
  )
}
