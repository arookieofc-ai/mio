// Translate whole shared sentences with their English fallbacks so desktop and mobile wording agree.

import { translate } from '@/i18n/i18n'
import { expiredAttachmentsSentence } from '../../../../../../shared/agent-session/failures/agent-session-attachment-failure-words'
import { promptAnswerProblemSentence } from '../../../../../../shared/agent-session/failures/agent-session-prompt-answer-words'
import {
  agentSessionFailureSentence,
  type AgentSessionFailureWordsContext
} from '../../../../../../shared/agent-session/failures/agent-session-failure-words'
import { agentSessionWriteNoticeParts } from '../../../../../../shared/agent-session/failures/agent-session-refusal-notice'
import {
  AGENT_SESSION_WRITE_NOTICE_COPY as COPY,
  type AgentSessionWriteNoticePart,
  type AgentSessionWriteNoticeSentence
} from '../../../../../../shared/agent-session/failures/agent-session-write-notice-copy'
import type {
  AgentSessionWriteFailure,
  AgentSessionWriteKind
} from '../../../../../../shared/agent-session/failures/agent-session-write-failure'
import { joinSentences } from '../../../../../../shared/text/sentence-joining'
import { sayAgentSessionFailureTranslated } from './agent-session-failure-words-text'

function sentenceText(id: AgentSessionWriteNoticeSentence): string {
  return translate(`components.native-chat.writeNotice.${id}`, COPY[id])
}

export function agentSessionWriteNoticeText(parts: readonly AgentSessionWriteNoticePart[]): string {
  return joinSentences(
    parts.map((part) =>
      typeof part === 'string'
        ? sentenceText(part)
        : 'text' in part
          ? part.text
          : 'expiredAttachmentNames' in part
            ? expiredAttachmentsSentence(
                part.expiredAttachmentNames,
                sayAgentSessionFailureTranslated
              )
            : 'answerProblem' in part
              ? promptAnswerProblemSentence(part.answerProblem, sayAgentSessionFailureTranslated)
              : agentSessionFailureSentence(
                  part.failure,
                  part.surface,
                  part.context,
                  sayAgentSessionFailureTranslated
                )
    )
  )
}

export function agentSessionWriteFailureText(
  failure: AgentSessionWriteFailure,
  write: AgentSessionWriteKind,
  context: AgentSessionFailureWordsContext = {}
): string {
  return agentSessionWriteNoticeText(agentSessionWriteNoticeParts(failure, write, context))
}
