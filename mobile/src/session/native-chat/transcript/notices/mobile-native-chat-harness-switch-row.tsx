import { harnessSwitchModelLabel } from '../../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import { getNativeChatMessageTimeFormatter } from '../../../../../../src/shared/native-chat/transcript/messages/native-chat-message-time'
import type { NativeChatNoticeLook } from '../../../../../../src/shared/native-chat/transcript/notices/native-chat-notice'
import type { Translate } from '../../../../i18n/mobile-i18n'
import { MobileNativeChatDivider } from '../MobileNativeChatDivider'

type HarnessSwitchLook = Extract<NativeChatNoticeLook, { kind: 'harness-switched' }>

export function mobileNativeChatHarnessSwitchRow(
  look: HarnessSwitchLook,
  t: Translate
): React.JSX.Element {
  const origin = look.changedBy
  const from = harnessSwitchModelLabel(look.fromAgent, look.fromModel, look.fromModelLabel)
  const to = harnessSwitchModelLabel(look.toAgent, look.toModel, look.toModelLabel)
  const text = t('chat.notice.harnessSwitched', 'Switched from {{from}} to {{to}}', { from, to })
  const source =
    origin?.via === 'cli'
      ? t('chat.notice.viaCli', 'via CLI')
      : origin?.via === 'settings'
        ? t('chat.notice.viaSettings', 'Bot settings')
        : origin?.via === 'composer'
          ? t('chat.notice.viaChat', 'In chat')
          : null
  const at = origin && new Date(origin.at)
  const time =
    at && Number.isFinite(at.getTime()) ? getNativeChatMessageTimeFormatter().format(at) : null
  return <MobileNativeChatDivider label={[text, source, time].filter(Boolean).join(' · ')} />
}
