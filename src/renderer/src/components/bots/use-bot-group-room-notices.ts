import { useEffect, useMemo, useState } from 'react'
import { botTarget } from '@/lib/bot-hosts'
import { subscribeRuntimeHostContactRegained } from '@/runtime/hosts/connections/runtime-host-contact-regained'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { NativeChatComposerNotice } from '../native-chat/composer/controls/native-chat-composer-notice'
import { useNativeChatHostOutage } from '../native-chat/host-access/use-native-chat-host-outage'
import { useNativeChatHostOutageNotice } from '../native-chat/host-access/use-native-chat-host-outage-notice'

const NO_NOTICES: readonly NativeChatComposerNotice[] = []

/** The room composer's one line per cause: the host's outage, else the room's last error, which a regained host clears. */
export function useBotGroupRoomNotices(group: BotGroup | undefined): {
  notices: readonly NativeChatComposerNotice[]
  setError: (error: string | null) => void
} {
  const [error, setError] = useState<string | null>(null)
  const target = group ? botTarget(group) : null
  const outageNotice = useNativeChatHostOutageNotice(useNativeChatHostOutage(target))
  const environmentId = target ? runtimeTargetEnvironmentId(target) : null
  useEffect(
    () =>
      environmentId === null
        ? undefined
        : subscribeRuntimeHostContactRegained(environmentId, () => setError(null)),
    [environmentId]
  )
  const notices = useMemo(
    (): readonly NativeChatComposerNotice[] =>
      outageNotice
        ? [outageNotice]
        : error
          ? [{ key: 'bot-group-error', kind: 'error', text: error }]
          : NO_NOTICES,
    [error, outageNotice]
  )
  return { notices, setError }
}
