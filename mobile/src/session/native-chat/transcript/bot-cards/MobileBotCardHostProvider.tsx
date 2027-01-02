import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useContext, useMemo, useState, type ReactNode } from 'react'
import { useFocusEffect } from 'expo-router'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../../src/shared/execution-host/execution-host'
import { hostBotsKey } from '../../../../bots/host-bots-read'
import { useOpenBotHome } from '../../../../bots/use-open-bot-home'
import { useOpenMobileSession } from '../../../use-open-mobile-session'
import { useOpenMobileAutomations } from '../../../../automations/use-open-mobile-automations'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import { WorkspaceServerContext } from '../../../../worktree/execution-hosts/workspace-server-context'
import { publishHostBot, useHostBotsEntry } from '../../../../bots/host-bot-store'
import { MobileNewBotSheet } from '../../../../bots/MobileNewBotSheet'
import {
  MobileBotCardHostContext,
  type MobileBotCardHost,
  type MobileBotCardOfferEdit
} from './mobile-bot-card-host'
import { useMobileBotChatOpener } from './use-mobile-bot-chat-opener'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'

/** Gives a chat's bot cards their host, and holds New bot for an offer card's Edit: the computer is
 *  the one its proposer runs on, and the bot it makes answers that card. */
export function MobileBotCardHostProvider({
  client,
  hostId: pairedHostId,
  executionHost,
  hostTitle,
  children
}: {
  /** The chat's execution-host client. */
  client: RpcClient | null
  hostId: string
  executionHost: ExecutionHostId | undefined
  /** The paired computer's name. */
  hostTitle: string | null | undefined
  children: ReactNode
}): React.JSX.Element {
  const t = useMobileTranslation()
  const queryClient = useQueryClient()
  const server = useContext(WorkspaceServerContext)
  const [editing, setEditing] = useState<MobileBotCardOfferEdit | null>(null)
  const openMobileSession = useOpenMobileSession()
  const openMobileAutomations = useOpenMobileAutomations()
  const openBotHome = useOpenBotHome()
  const chatOpener = useMobileBotChatOpener(
    client,
    pairedHostId,
    executionHost,
    openMobileSession,
    openBotHome
  )
  // Leaving this chat drops an open still waiting on the host.
  useFocusEffect(useCallback(() => chatOpener.cancel, [chatOpener]))
  const host: MobileBotCardHost = useMemo(
    () => ({
      openBotChat: chatOpener.open,
      openBotHome: chatOpener.home,
      client,
      hostKey: hostBotsKey(pairedHostId, executionHost),
      pairedHostId,
      ...(executionHost ? { executionHost } : {}),
      hostLabel:
        (server ? server.name : hostTitle)?.trim() || t('bots.link.computer', 'your computer'),
      editOffer: setEditing,
      ...(executionHost ? {} : { openAutomations: () => openMobileAutomations(pairedHostId) })
    }),
    [client, pairedHostId, executionHost, server, hostTitle, chatOpener, openMobileAutomations, t]
  )
  const bots = useHostBotsEntry(editing ? host.hostKey : null)?.bots
  const hostId = host.executionHost ?? LOCAL_EXECUTION_HOST_ID
  return (
    <MobileBotCardHostContext.Provider value={host}>
      {children}
      {editing ? (
        <MobileNewBotSheet
          visible
          computerId={hostId}
          computers={[
            {
              id: hostId,
              hostId,
              label: host.hostLabel,
              ...(editing.templatePackages ? { templatePackages: true } : {})
            }
          ]}
          botsOn={() => bots ?? []}
          clientFor={() => host.client}
          pairedClientFor={() => host.client}
          seed={editing}
          onClose={() => setEditing(null)}
          onCreated={(bot) => {
            setEditing(null)
            publishHostBot(host.hostKey, bot, queryClient)
          }}
        />
      ) : null}
    </MobileBotCardHostContext.Provider>
  )
}
