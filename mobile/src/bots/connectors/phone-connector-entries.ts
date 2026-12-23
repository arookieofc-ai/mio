// The shared connector entries built from the phone's reads; Connectors draws them and Needs you
// lists the ones waiting on the owner.
import {
  botConnectorEntries,
  type BotConnectorEntry
} from '../../../../src/shared/bots/bot-connector-entries'
import type { BotToolProblem } from '../../../../src/shared/bot-tools'
import type { ConnectorGitHubState } from '../../../../src/shared/connector-bot-github-contract'
import type { Translate } from '../../i18n/mobile-i18n'
import type { MobileComposio } from '../../session/native-chat/transcript/bot-cards/mobile-composio-store'
import type { PhoneBot } from '../host-bots-operations'
import type { PhoneOwnTool } from '../tools/bot-tool-operations'
import { larkRowFace, telegramRowFace } from './mobile-lark-telegram-copy'
import { slackRowFace } from './mobile-slack-copy'
import type { PhoneSlackView } from './use-phone-bot-slack'
import type {
  PhoneLarkView,
  PhoneLinearView,
  PhoneTelegramView
} from './use-phone-connector-account'

type PhoneSignIn = NonNullable<MobileComposio['connections']>['connections'][number]

export type PhoneConnectorEntry = BotConnectorEntry<PhoneSignIn, PhoneOwnTool>

export type PhoneConnectorSources = {
  bot: PhoneBot
  slack: PhoneSlackView
  linear: PhoneLinearView
  lark: PhoneLarkView
  telegram: PhoneTelegramView
  githubState: ConnectorGitHubState | null
  /** The emails of the host's Google accounts read so far. */
  googleEmails: readonly string[]
  composio: MobileComposio
  /** The bot's tools and their check; null until read. */
  tools: { own: readonly PhoneOwnTool[]; problems: Record<string, BotToolProblem> | null } | null
  hostName: string
  t: Translate
}

/** The orgs the bot answers in: installed where the host is linked, less the ones removed from it. */
export function githubOrgsOf(
  bot: PhoneBot,
  state: ConnectorGitHubState | null
): ConnectorGitHubState['installations'] {
  return (state?.account ? state.installations : []).filter(
    (entry) => !(bot.github?.removedInstallationIds ?? []).includes(entry.installationId)
  )
}

/** The shared list from the phone's reads; Connectors draws it, Needs you lists what needs the owner. */
export function phoneConnectorEntries(input: PhoneConnectorSources): PhoneConnectorEntry[] {
  const { bot, t } = input
  const linear = input.linear.status === 'ready' ? input.linear.value : null
  return botConnectorEntries(bot, {
    slack: (teamId) => {
      const face = slackRowFace(input.slack, teamId, input.hostName, t)
      return {
        workspace: face.workspace,
        needsOwner: face.next !== null && face.next !== 'retry',
        updateNeeded: face.next === 'update'
      }
    },
    linearNeedsOwner: (workspace) => linearStatus(linear, workspace.workspaceId, t) !== undefined,
    // As Slack's: a failed read ('retry') is not the owner's to fix; an unfinished or troubled
    // link is, on the desktop where its setup lives.
    larkNeedsOwner: (app) => {
      const next = larkRowFace(input.lark, app, input.hostName, t).next
      return next !== null && next !== 'retry'
    },
    telegramNeedsOwner: (telegramBot) => {
      const next = telegramRowFace(input.telegram, telegramBot, input.hostName, t).next
      return next !== null && next !== 'retry'
    },
    github: {
      installations: input.githubState?.account ? input.githubState.installations : [],
      needsOwner: githubStatus(input.githubState, [], t) !== undefined
    },
    // Listed before Google is read, as the phone always has: its page says what's wrong.
    google: { emails: input.googleEmails },
    composio: {
      key: input.composio.status?.key,
      added: input.composio.status?.added === true,
      unread: input.composio.unread,
      connections: input.composio.connections?.connections ?? []
    },
    tools: input.tools ? { own: input.tools.own, problems: input.tools.problems ?? {} } : null,
    words: {
      webhooks: t('bots.webhooks.name', 'Webhooks'),
      viaComposio: t('bots.composio.viaComposio', 'via Composio'),
      composioApps: t('bots.composio.toolName', 'Composio apps'),
      titleSeparator: t('bots.connector.titleSeparator', ' · ')
    }
  })
}

export function linearStatus(
  state: Extract<PhoneLinearView, { status: 'ready' }>['value'] | null,
  workspaceId: string,
  t: Translate
): string | undefined {
  const linked = state?.workspaces.find((entry) => entry.workspaceId === workspaceId)
  return !state
    ? undefined
    : !linked
      ? t('settings.bots.linearStatus.unlinked', 'Not linked')
      : linked.installed
        ? undefined
        : t('settings.bots.linearStatus.notInstalled', 'Mio not installed')
}

export function githubStatus(
  state: ConnectorGitHubState | null,
  orgs: ConnectorGitHubState['installations'],
  t: Translate
): string | undefined {
  return !state || orgs.length > 0
    ? undefined
    : state.account
      ? t('settings.bots.githubStatus.notInstalled', 'Mio not installed')
      : t('settings.bots.githubStatus.unlinked', 'Not linked')
}
