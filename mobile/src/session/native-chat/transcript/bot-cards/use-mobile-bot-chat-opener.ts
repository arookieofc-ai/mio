import { useRouteHandoff } from '../../../../navigation/route-handoff'
import { botGroupRouteHref } from '../../../../bots/bot-group-room-host'
import { useMemo } from 'react'
import { chatPaneKey } from '../../../../../../src/shared/agent-session/view/structured-agent-session-projection'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../../src/shared/execution-host/execution-host'
import { botHomeWorktreeId } from '../../../../bots/host-bots-read'
import type { useOpenBotHome } from '../../../../bots/use-open-bot-home'
import type { RpcClient } from '../../../../transport/rpc/rpc-client-contract'
import type { useOpenMobileSession } from '../../../use-open-mobile-session'
import { openMobileStructuredSession } from '../../agent-session/open-mobile-structured-session'
import { botCardChatOpener } from './mobile-bot-card-chat-open'

export function useMobileBotChatOpener(
  client: RpcClient | null,
  pairedHostId: string,
  executionHost: ExecutionHostId | undefined,
  openMobileSession: ReturnType<typeof useOpenMobileSession>,
  openBotHome: ReturnType<typeof useOpenBotHome>
) {
  const router = useRouteHandoff()
  return useMemo(
    () =>
      botCardChatOpener({
        ready: async (bot, chatId, current) =>
          client
            ? openMobileStructuredSession({
                client,
                current,
                source: {
                  kind: 'history',
                  structuredSession: { sessionId: chatId, workspaceId: botHomeWorktreeId(bot) }
                }
              })
            : { kind: 'superseded' },
        room: ({ groupId, threadId }) =>
          router.push(botGroupRouteHref(pairedHostId, groupId, executionHost, threadId)),
        show: (bot, chatId, opened) =>
          openMobileSession({
            hostId: pairedHostId,
            ...(executionHost ? { executionHost } : {}),
            worktreeId: opened.worktreeId,
            paneKey: chatPaneKey(chatId),
            name: bot.name
          }),
        // Every bot a card names runs on this chat's computer, so its Home opens here, not through link lookup.
        home: (bot, current) =>
          openBotHome(
            { pairedHostId, executionHost: executionHost ?? LOCAL_EXECUTION_HOST_ID },
            bot,
            { current }
          )
      }),
    [router, client, pairedHostId, executionHost, openMobileSession, openBotHome]
  )
}
