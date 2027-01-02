import { useCallback, useContext, useRef, useSyncExternalStore } from 'react'
import type { AgentMessageSource } from '../../../../../../src/shared/agent-session/journal/agent-session-message-source'
import {
  isFolderSenderWorkspace,
  isLocalBotSender,
  senderBotMark,
  resolveSameHostSenderBot
} from '../../../../../../src/shared/agent-session/view/messages/agent-message-sender-bot'
import {
  mobileBotAvatarSource,
  type MobileBotAvatarSource
} from '../../../../bots/host-bot-row-facts'
import { sameAvatarSource } from '../../../../home/bots/home-bot-row-stability'
import type { PhoneBot } from '../../../../bots/host-bots-operations'
import { readHostBotIndex, subscribeHostBots } from '../../../../bots/host-bot-store'
import {
  MobileAgentMessageContext,
  type createMobileAgentMessageSource
} from './mobile-agent-message-context'

type Sender = AgentMessageSource['senders'][number]
type MessageSource = ReturnType<typeof createMobileAgentMessageSource>
const noopSubscribe = () => () => {}

function botTarget(source: MessageSource, sender: Sender, dispatchId?: string) {
  const located = source.locatedWorktree(sender, dispatchId)
  if (!sender.bot && !isFolderSenderWorkspace(located?.worktreeId)) {
    return null
  }
  const host = located?.host ?? source.hostKey
  return host ? { host, worktreeId: located?.worktreeId } : null
}

export function useMobileAgentMessageBotAvatar(
  sender: Sender | undefined,
  dispatchId?: string
): MobileBotAvatarSource | null {
  const source = useContext(MobileAgentMessageContext)
  const candidate = isLocalBotSender(sender)
  const cached = useRef<MobileBotAvatarSource | null>(null)
  const subscribe = useCallback(
    (notify: () => void) => {
      if (!candidate || !source) {
        return noopSubscribe()
      }
      let stopBots: (() => void) | undefined
      let watchedHost: string | undefined
      const syncBotsSubscription = () => {
        const host = botTarget(source, sender, dispatchId)?.host
        if (host === watchedHost) {
          return
        }
        stopBots?.()
        watchedHost = host
        stopBots = host ? subscribeHostBots(notify, host) : undefined
      }
      syncBotsSubscription()
      const stopSender = source.subscribe(() => {
        syncBotsSubscription()
        notify()
      })
      return () => {
        stopBots?.()
        stopSender()
      }
    },
    [candidate, sender, source, dispatchId]
  )
  const read = useCallback(() => {
    const target = candidate && source ? botTarget(source, sender, dispatchId) : null
    const bot = target
      ? resolveSameHostSenderBot<PhoneBot>(sender, readHostBotIndex(target.host), target.worktreeId)
      : null
    const next = senderBotMark<MobileBotAvatarSource>(
      sender,
      bot && target ? mobileBotAvatarSource(bot, target.host) : null,
      mobileBotAvatarSource
    )
    if (!sameAvatarSource(cached.current, next)) {
      cached.current = next
    }
    return cached.current
  }, [candidate, source, sender, dispatchId])
  return useSyncExternalStore(subscribe, read, read)
}
