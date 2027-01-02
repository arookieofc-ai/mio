import { expiredAttachmentsSentence } from '../../../../../src/shared/agent-session/failures/agent-session-attachment-failure-words'
import { promptAnswerProblemSentence } from '../../../../../src/shared/agent-session/failures/agent-session-prompt-answer-words'
import { agentSessionFailureSentence } from '../../../../../src/shared/agent-session/failures/agent-session-failure-words'
import type {
  AgentSessionWriteNoticePart,
  AgentSessionWriteNoticeSentence
} from '../../../../../src/shared/agent-session/failures/agent-session-write-notice-copy'
import { joinSentences, sentenceStop } from '../../../../../src/shared/text/sentence-joining'
import type { Translate } from '../../../i18n/mobile-i18n'
import { mobileAgentSessionFailureSay } from './agent-session-failure-copy'

function noticeSentenceKeys(value: string): AgentSessionWriteNoticeSentence[] {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the literal contains every shared notice key.
  return value.split(' ') as AgentSessionWriteNoticeSentence[]
}

const WRITE_NOTICE_SENTENCE_KEYS = noticeSentenceKeys(
  'notDoneReadHistory notDoneSend tryAgainComposerSend messageNotSaved notDoneStop notDoneStopTask notDoneStopTasks notDoneAnswer notDoneOption notDoneCommand notDoneGoalChangeIncomplete notDoneQueuedEdit restartFailed capacity outcomeUnknown sendOutcomeLost continuationSuperseded questionChanged cancelNotSaved historyUnreadable historyUnusable historyUnavailable diskFull freeDiskSpace savedInOtherFolder savedByNewerMio updateMioToKeepUsing chatSavedByNewerMio updateMioToOpenChat unsupported notAvailable cannotRunHere unreachable recordFailed attachmentExpired reattachFile reattachFiles conversationCleared openCurrentConversation clearUnfinished commandRunning waitForCommand agentStarting waitForStart turnActive waitForTurn promptPending answerFirst backgroundTasksRunning waitForBackgroundTasks messagesUnsettled settleEarlierMessage agentStillWorking runClearWhenDone clearAfterAnswer runCompactWhenDone compactAfterAnswer clearAfterRetry compactAfterRetry clearAfterSending compactAfterSending pendingWork queueTooLarge shrinkQueue messageTooLarge shortenMessage promptAnswerInvalid optionRejected goalsUnsupported agentRefused ownerUnproven reopenChat terminalAgentHoldsChat quitTerminalAgent hostReconciling waitMoment recordUnreadable mailOwnerUnconfirmed chatNotFound startNewChat tryAgain'
)

// The one list of sentences saying the chat's computer needs a newer Mio: with its shared update line
// ("Needs a newer Mio on <computer>") they name it, and a notice holding one offers its Update.
const HOST_UPDATE_SENTENCES: Partial<
  Record<AgentSessionWriteNoticeSentence, (t: Translate, update: string) => string>
> = {
  capacity: (t, update) =>
    joinSentences([t('session.writeNotice.requestLimit', 'Mio hit a request limit.'), update]),
  unsupported: (_t, update) => update,
  updateMioToKeepUsing: (_t, update) => update,
  updateMioToOpenChat: (_t, update) => update
}

/** A notice only a newer Mio on the chat's computer fixes, so it offers the shared notice's Update. */
export function agentSessionWriteNoticeNeedsHostUpdate(
  parts: readonly AgentSessionWriteNoticePart[]
): boolean {
  return parts.some((part) => typeof part === 'string' && part in HOST_UPDATE_SENTENCES)
}

function writeNoticeSentences(
  t: Translate,
  hostUpdate: string | undefined
): (sentence: AgentSessionWriteNoticeSentence) => string {
  const sentences = mobileWriteNoticeSentences(t)
  const update = hostUpdate ? `${hostUpdate}${sentenceStop(hostUpdate)}` : null
  return (sentence) => {
    const named = HOST_UPDATE_SENTENCES[sentence]
    return update && named ? named(t, update) : sentences[sentence]()
  }
}

// Built once per translator: a formatter call per returned card must not rebuild every sentence.
const baseSentencesByTranslator = new WeakMap<
  Translate,
  Record<AgentSessionWriteNoticeSentence, () => string>
>()

/** Every write-notice sentence for this translator, built on first use. */
export function mobileWriteNoticeSentences(
  t: Translate
): Record<AgentSessionWriteNoticeSentence, () => string> {
  let sentences = baseSentencesByTranslator.get(t)
  if (!sentences) {
    sentences = baseWriteNoticeSentences(t)
    baseSentencesByTranslator.set(t, sentences)
  }
  return sentences
}

function baseWriteNoticeSentences(
  t: Translate
): Record<AgentSessionWriteNoticeSentence, () => string> {
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: every key above is assigned before return.
  const sentences = {} as Record<AgentSessionWriteNoticeSentence, () => string>
  for (const sentence of WRITE_NOTICE_SENTENCE_KEYS) {
    sentences[sentence] = () => t(`session.writeNotice.${sentence}`, '')
  }
  return sentences
}

/** `hostUpdate`: the chat's computer's shared update line, from a caller that can name it. */
export function mobileAgentSessionWriteNoticeText(
  parts: readonly AgentSessionWriteNoticePart[],
  t: Translate,
  hostUpdate?: string
): string {
  const sentences = writeNoticeSentences(t, hostUpdate)
  const say = mobileAgentSessionFailureSay(t)
  return joinSentences(
    parts.map((part) =>
      typeof part === 'string'
        ? sentences(part)
        : 'text' in part
          ? part.text
          : 'expiredAttachmentNames' in part
            ? expiredAttachmentsSentence(part.expiredAttachmentNames, say)
            : 'answerProblem' in part
              ? promptAnswerProblemSentence(part.answerProblem, say)
              : agentSessionFailureSentence(part.failure, part.surface, part.context, say)
    )
  )
}
