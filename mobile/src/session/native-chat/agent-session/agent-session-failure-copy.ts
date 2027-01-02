import {
  AGENT_SESSION_FAILURE_COPY,
  type AgentSessionFailureSay
} from '../../../../../src/shared/agent-session/failures/agent-session-failure-copy'
import { translate, type Translate } from '../../../i18n/mobile-i18n'

export function mobileAgentSessionFailureSay(t: Translate): AgentSessionFailureSay {
  return (id, values = {}) => {
    if (id === 'cliTooOld') {
      return t(
        'session.failure.cliTooOld',
        '{{agent}} {{installedVersion}} is too old for chats. Update to {{minimumVersion}} or newer.',
        values
      )
    }
    if (id === 'agentCommandNotRunnable') {
      return t(
        'session.failure.agentCommandNotRunnable',
        "{{agent}}'s Command in Settings → Agents must be a program path or name Mio can find, with no arguments or variables. Change it or reset it.",
        values
      )
    }
    return t(`session.failure.${id}`, AGENT_SESSION_FAILURE_COPY[id], values)
  }
}

export const sayMobileAgentSessionFailure: AgentSessionFailureSay =
  mobileAgentSessionFailureSay(translate)
