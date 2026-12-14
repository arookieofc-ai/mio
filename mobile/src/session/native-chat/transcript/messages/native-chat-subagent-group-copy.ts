import {
  NATIVE_CHAT_SUBAGENT_GROUP_COPY as EN,
  type NativeChatSubagentGroupCopyId,
  type NativeChatSubagentGroupSay
} from '../../../../../../src/shared/native-chat/transcript/subagents/native-chat-subagent-group-header'
import type { Translate } from '../../../../i18n/mobile-i18n'
import {
  hasMobileCountedKey,
  translateMobileCountedCopy,
  type MobileCountedCopyId
} from '../../../../i18n/mobile-counted-copy'

type CountedId = MobileCountedCopyId<typeof EN>

const COUNTED_KEYS: Record<CountedId, string> = {
  stateWorkingCount: 'chat.subagentGroup.stateWorkingCount',
  stateIdleCount: 'chat.subagentGroup.stateIdleCount',
  stateFailedCount: 'chat.subagentGroup.stateFailedCount',
  stateStoppedCount: 'chat.subagentGroup.stateStoppedCount',
  stateUnverifiableCount: 'chat.subagentGroup.stateUnverifiableCount',
  started: 'chat.subagentGroup.started',
  ran: 'chat.subagentGroup.ran'
}

export function mobileNativeChatSubagentGroupSay(t: Translate): NativeChatSubagentGroupSay {
  return (id, values) => {
    const count = values?.count
    if (hasMobileCountedKey(COUNTED_KEYS, id)) {
      return translateMobileCountedCopy(t, COUNTED_KEYS[id], EN[id], count, { count })
    }
    const copy = {
      stateCompleted: () => t('chat.subagentGroup.stateCompleted', 'completed'),
      stateWorking: () => t('chat.subagentGroup.stateWorking', 'working'),
      stateIdle: () => t('chat.subagentGroup.stateIdle', 'idle'),
      stateFailed: () => t('chat.subagentGroup.stateFailed', 'failed'),
      stateStopped: () => t('chat.subagentGroup.stateStopped', 'stopped'),
      stateUnverifiable: () => t('chat.subagentGroup.stateUnverifiable', 'status unavailable'),
      tokens: () => t('chat.subagentGroup.tokens', '{{value0}} tokens', values)
    } satisfies Record<Exclude<NativeChatSubagentGroupCopyId, CountedId>, () => string>
    return copy[id]()
  }
}
