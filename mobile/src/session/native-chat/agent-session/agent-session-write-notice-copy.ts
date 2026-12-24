import { expiredAttachmentsSentence } from '../../../../../src/shared/agent-session/failures/agent-session-attachment-failure-words'
import { agentSessionFailureSentence } from '../../../../../src/shared/agent-session/failures/agent-session-failure-words'
import {
  AGENT_SESSION_WRITE_NOTICE_COPY,
  type AgentSessionWriteNoticePart
} from '../../../../../src/shared/agent-session/failures/agent-session-write-notice-copy'
import { joinSentences } from '../../../../../src/shared/text/sentence-joining'
import type { Translate } from '../../../i18n/mobile-i18n'
import { mobileAgentSessionFailureSay } from './agent-session-failure-copy'

export function mobileAgentSessionWriteNoticeText(
  parts: readonly AgentSessionWriteNoticePart[],
  t: Translate,
  hostUpdate?: string
): string {
  const say = mobileAgentSessionFailureSay(t)
  function notice(part: Extract<AgentSessionWriteNoticePart, string>) {
    if (hostUpdate) {
      switch (part) {
        case 'capacity':
          return joinSentences([
            t('session.writeNotice.requestLimit', 'Mio hit a request limit.'),
            hostUpdate
          ])
        case 'unsupported':
        case 'updateMioToKeepUsing':
        case 'updateMioToOpenChat':
          return hostUpdate
      }
    }
    return t(`session.writeNotice.${part}`, AGENT_SESSION_WRITE_NOTICE_COPY[part])
  }
  return joinSentences(
    parts.map((part) =>
      typeof part === 'string'
        ? notice(part)
        : 'text' in part
          ? part.text
          : 'expiredAttachmentNames' in part
            ? expiredAttachmentsSentence(part.expiredAttachmentNames, say)
            : agentSessionFailureSentence(part.failure, part.surface, part.context, say)
    )
  )
}
