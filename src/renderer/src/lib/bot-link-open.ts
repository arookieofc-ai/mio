// "Open in Mio" and "Review in Mio" across this computer and every paired server, as the phone resolves them.
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store'
import type { Bot } from '../../../shared/bot-types'
import { BOT_ACCESS_LINK_COPY } from '../../../shared/bots/bot-access-link-copy'
import {
  redeemOnFirstHost,
  resolveAccessRequestNotHere,
  resolveBotLink,
  type BotLinkHostAnswer,
  type BotLinkResolution
} from '../../../shared/bots/bot-link-resolution'
import type { BotAccessRedeemOutcome } from '../../../shared/connector-bot-access-contract'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../shared/execution-host/execution-host'
import { reviewAccessRequest } from './bot-access-requests'
import {
  readBotHostIds,
  readBotHostState,
  readHostBots,
  readLiveBotHostIds,
  readUpdateNeededBotHosts
} from './bot-catalog-snapshot'
import { openBotHome, openBotHomeTab, refreshBots } from './bot-catalog'
import { botHostTarget, botTarget } from './bot-hosts'
import {
  activateAiVaultStructuredSession,
  structuredSessionOpenFeedback
} from './agent-session/open/activate-ai-vault-structured-session'
import { pairedBotThreadOpenDeps } from './agent-session/open/open-existing-structured-session'
import { activateStructuredAgentSessionById } from './agent-session/structured-agent-session-tab-activation'
import { isHome } from '../../../shared/bots/bot-homes'
import type { BotDeepLink } from '../../../shared/bot-deep-link'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { selectFolderWorkspaces } from '@/store/workspaces/catalog/workspace-record-fields'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { getRuntimeEnvironmentRegistration } from '@/runtime/rpc/environment-revisions/runtime-environment-revision'
import { getRuntimeEnvironmentConnectionGeneration } from '@/store/slices/runtime-status/runtime-status-connection-generation'
import {
  bindPendingBotThreadChat,
  bindPendingBotThreadHost,
  cancelPendingBotThreadOpen,
  runBotThreadOpen
} from './agent-session/open/bot-thread-open-lifecycle'
import {
  withBotThreadOpenNavigation,
  type BotThreadNavigate
} from './agent-session/open/bot-thread-open-navigation'
import {
  logBotDeepLinkOutcome,
  sayNotOpened,
  sayThreadMissing,
  sayUnreachable,
  type BotDeepLinkOutcomeLog
} from './bot-link-open-feedback'

type LinkConversation = NonNullable<BotDeepLink['conversation']>

async function resolveBotLinkCachedOrRefresh(
  botId: string,
  signal?: AbortSignal
): Promise<BotLinkResolution<Bot, ExecutionHostId> | null> {
  const cached = resolveBotLink(botId, botLinkHostAnswers())
  if (cached.kind === 'open') {
    return cached
  }
  await refreshBots()
  return signal?.aborted ? null : resolveBotLink(botId, botLinkHostAnswers())
}

/** Every bot host's answer from the catalog: a disconnected server can't say, an older one can't list. */
function botLinkHostAnswers(): BotLinkHostAnswer<Bot, ExecutionHostId>[] {
  return [
    ...readBotHostIds().map((hostId): BotLinkHostAnswer<Bot, ExecutionHostId> => ({
      hostId,
      answer:
        readBotHostState(hostId) === 'live'
          ? { kind: 'bots', bots: readHostBots(hostId) }
          : { kind: 'unreachable' }
    })),
    ...readUpdateNeededBotHosts().map((hostId): BotLinkHostAnswer<Bot, ExecutionHostId> => ({
      hostId,
      answer: { kind: 'no-capability' }
    }))
  ]
}

/** The chat a server bot's home linked to the thread, read fresh from the server's folders. */
async function serverThreadSession(
  bot: Bot,
  conversation: LinkConversation
): Promise<string | null> {
  const store = useAppStore.getState()
  await store.fetchFolderWorkspaces({
    runtimeEnvironmentId: runtimeTargetEnvironmentId(botTarget(bot))
  })
  const home = selectFolderWorkspaces(useAppStore.getState()).find((workspace) =>
    isHome(workspace, [bot])
  )
  const link = home?.externalConversations?.find(
    (entry) => entry.source === conversation.source && entry.externalId === conversation.externalId
  )
  return link?.sessionId ?? null
}

/**
 * Opens the bot on whichever computer lists it. `conversation`: this computer had no chat for the
 * link's thread, so a server's bot opens the server's chat for it. A thread no computer has a chat
 * for (its message never arrived, or the chat is gone) only says so: its Home is a different chat.
 */
export function openBotLinkHome(
  botId: string,
  conversation: LinkConversation | null
): Promise<void> {
  const run = (link?: Parameters<typeof resolveBotLinkHome>[1]): Promise<void> =>
    resolveBotLinkHome(botId, link).then(
      (outcome) => logBotDeepLinkOutcome('home', outcome, { botId }),
      (error: unknown) => logBotDeepLinkOutcome('home', 'failed', { botId }, error)
    )
  if (!conversation) {
    cancelPendingBotThreadOpen()
    return run()
  }
  return runBotThreadOpen(
    JSON.stringify([botId, conversation.source, conversation.externalId]),
    (signal) =>
      withBotThreadOpenNavigation(signal, (navigate) => run({ conversation, signal, navigate })),
    { supersede: true }
  )
}

async function resolveBotLinkHome(
  botId: string,
  link?: { conversation: LinkConversation; signal: AbortSignal; navigate: BotThreadNavigate }
): Promise<BotDeepLinkOutcomeLog | null> {
  const resolution = await resolveBotLinkCachedOrRefresh(botId, link?.signal)
  if (!resolution || link?.signal.aborted) {
    return 'cancelled'
  }
  switch (resolution.kind) {
    case 'open': {
      const { hostId, bot } = resolution.match
      if (!link) {
        return (await openBotHomeTab(bot)) ? 'opened' : 'failed'
      }
      const { conversation, signal, navigate } = link
      const target = botTarget(bot)
      const environmentId = runtimeTargetEnvironmentId(target)
      const registration = environmentId
        ? getRuntimeEnvironmentRegistration(environmentId)
        : undefined
      const currentPairing = (): boolean =>
        !environmentId || getRuntimeEnvironmentRegistration(environmentId) === registration
      if (environmentId) {
        const connection = getRuntimeEnvironmentConnectionGeneration(environmentId)
        bindPendingBotThreadHost(
          signal,
          () =>
            currentPairing() &&
            getRuntimeEnvironmentConnectionGeneration(environmentId) === connection
        )
      }
      const sessionId =
        hostId === LOCAL_EXECUTION_HOST_ID ? null : await serverThreadSession(bot, conversation)
      if (signal.aborted || !currentPairing()) {
        return 'cancelled'
      }
      if (!sessionId) {
        sayThreadMissing()
        return 'missing'
      }
      const workspaceId = folderWorkspaceKey(bot.folderWorkspaceId)
      bindPendingBotThreadChat(signal, {
        executionHostId: hostId,
        worktreeId: workspaceId,
        sessionId
      })
      // Home selects the paired workspace and starts its ordinary tab subscription.
      if (!navigate(() => openBotHome(bot))) {
        return signal.aborted ? 'cancelled' : 'failed'
      }
      const current = (): boolean => {
        const { activeWorktreeId, activeWorkspaceExecutionHostId, activeView } =
          useAppStore.getState()
        return (
          !signal.aborted &&
          currentPairing() &&
          activeWorktreeId === workspaceId &&
          activeWorkspaceExecutionHostId === hostId &&
          activeView === 'terminal'
        )
      }
      const opened = await activateAiVaultStructuredSession(
        { structuredSession: { workspaceId, sessionId } },
        {
          deps: {
            ...structuredSessionOpenFeedback,
            ...pairedBotThreadOpenDeps(workspaceId, sessionId, target, signal, current, (args) =>
              navigate(() => activateStructuredAgentSessionById(args))
            )
          },
          retry: () => openBotLinkHome(botId, conversation)
        },
        target
      )
      return signal.aborted ? 'cancelled' : opened ? 'opened' : 'failed'
    }
    case 'missing':
      // An unknown or deleted bot opens nothing, as before bare links were read.
      if (link) {
        sayThreadMissing()
      }
      return 'missing'
    case 'pick':
    case 'unreachable':
    case 'update-needed':
      sayNotOpened(resolution)
      return 'failed'
  }
}

/** The owner's "Review in Mio": each connected computer in turn, until the one with the request's bot takes it. */
export async function openAccessRequestLink(token: string): Promise<void> {
  const outcome = await redeemOnFirstHost(readLiveBotHostIds(), (hostId) =>
    callRuntimeRpc<BotAccessRedeemOutcome>(botHostTarget(hostId), 'bots.access.redeem', {
      token
    }).catch((): BotAccessRedeemOutcome => ({ kind: 'failed' }))
  )
  if (outcome.kind === 'redeemed') {
    reviewAccessRequest({ ...outcome.request, hostId: outcome.hostId })
    return
  }
  if (outcome.kind === 'not-here') {
    const notHere = resolveAccessRequestNotHere(botLinkHostAnswers())
    if (notHere.kind === 'unreachable') {
      sayUnreachable(notHere.hostIds)
      return
    }
  }
  toast.error(
    outcome.kind === 'not-owner'
      ? translate('bots.accessRequest.notOwner', BOT_ACCESS_LINK_COPY.notOwner)
      : outcome.kind === 'expired'
        ? translate('bots.accessRequest.expired', BOT_ACCESS_LINK_COPY.expired)
        : outcome.kind === 'not-here'
          ? translate('bots.accessRequest.notHere', BOT_ACCESS_LINK_COPY.notHere)
          : translate('bots.accessRequest.failed', BOT_ACCESS_LINK_COPY.failed)
  )
}
