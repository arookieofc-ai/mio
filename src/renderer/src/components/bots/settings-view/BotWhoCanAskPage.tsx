// Who can ask the bot, every connector at once: each Slack workspace, Linear workspace and GitHub org's own whole list.
import type { Bot, BotLinear } from '../../../../../shared/bot-types'
import { botLarkApps, botMembersFrom, botTelegramBots } from '../../../../../shared/bot-types'
import type { ConnectorGitHubInstallation } from '../../../../../shared/connector-bot-github-contract'
import { BotNoConnectors } from '../../settings/bots/BotConnectorsSection'
import { type BotConnectorEntry, useBotConnectorEntries } from '../bot-connector-entries'
import { botConnectorTitleText } from '../bot-connector-titles'
import { ACCOUNT_CONNECTORS } from '../bot-connectors'
import { BotWhoCanAskList, type BotWhoCanAskService } from '../BotWhoCanAskList'
import { useGitHubCard } from '../github/BotGitHubCard'
import { useLinearCard } from '../linear/BotLinearCard'
import { useSlackWhoCanAsk } from '../slack/use-slack-who-can-ask'
import { useLarkWhoCanAsk } from '../lark/use-lark-who-can-ask'
import { useTelegramWhoCanAsk } from '../telegram/use-telegram-who-can-ask'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { BotPairedServersWhoCanAsk } from './BotPairedServersWhoCanAsk'
import { pairedServerAsksOn } from '../paired-server-asks-on'

type PeopleEntry = Extract<
  BotConnectorEntry,
  { kind: 'slack' | 'linear' | 'github' | 'lark' | 'telegram' }
>

function ConnectorPeople({
  bot,
  kind,
  title,
  people
}: {
  bot: Bot
  kind: PeopleEntry['kind']
  title: string
  people: BotWhoCanAskService
}): React.JSX.Element {
  const connector = ACCOUNT_CONNECTORS.find((candidate) => candidate.id === kind)
  return (
    <section className="flex min-w-0 flex-col gap-2">
      <h3 className="flex items-center gap-2 px-1 text-xs font-medium text-muted-foreground">
        {connector ? <connector.Icon className="size-3.5 shrink-0" /> : null}
        <span className="min-w-0 truncate">{title}</span>
      </h3>
      <div className="rounded-[10px] bg-foreground/[0.035] p-3">
        <BotWhoCanAskList bot={bot} service={people} />
      </div>
    </section>
  )
}

function SlackPeople({
  bot,
  entry
}: {
  bot: Bot
  entry: PeopleEntry & { kind: 'slack' }
}): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="slack"
      title={botConnectorTitleText(entry.title)}
      people={useSlackWhoCanAsk(bot, entry.teamId)}
    />
  )
}

function LinearPeople({
  bot,
  entry,
  linear
}: {
  bot: Bot
  entry: PeopleEntry
  linear: BotLinear
}): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="linear"
      title={botConnectorTitleText(entry.title)}
      people={useLinearCard(bot, linear).people}
    />
  )
}

function GitHubPeople({
  bot,
  entry,
  installation
}: {
  bot: Bot
  entry: PeopleEntry
  installation: ConnectorGitHubInstallation | undefined
}): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="github"
      title={botConnectorTitleText(entry.title)}
      people={useGitHubCard(bot, installation).people}
    />
  )
}

function LarkPeople({
  bot,
  entry
}: {
  bot: Bot
  entry: PeopleEntry & { kind: 'lark' }
}): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="lark"
      title={botConnectorTitleText(entry.title)}
      people={useLarkWhoCanAsk(bot, entry.app)}
    />
  )
}

function TelegramPeople({
  bot,
  entry
}: {
  bot: Bot
  entry: PeopleEntry & { kind: 'telegram' }
}): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="telegram"
      title={botConnectorTitleText(entry.title)}
      people={useTelegramWhoCanAsk(bot, entry.telegramBot)}
    />
  )
}

/** Feishu/Lark people kept after their app was removed, so they can be removed too. */
function LarkOrphanedPeople({ bot }: { bot: Bot }): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="lark"
      title={
        ACCOUNT_CONNECTORS.find((candidate) => candidate.id === 'lark')?.label ?? 'Feishu/Lark'
      }
      people={useLarkWhoCanAsk(bot)}
    />
  )
}

/** Telegram people kept after their bot was removed, so they can be removed too. */
function TelegramOrphanedPeople({ bot }: { bot: Bot }): React.JSX.Element {
  return (
    <ConnectorPeople
      bot={bot}
      kind="telegram"
      title={
        ACCOUNT_CONNECTORS.find((candidate) => candidate.id === 'telegram')?.label ?? 'Telegram'
      }
      people={useTelegramWhoCanAsk(bot)}
    />
  )
}

export function BotWhoCanAskPage({ bot }: { bot: Bot }): React.JSX.Element {
  const entries = useBotConnectorEntries(bot).filter(
    (entry): entry is PeopleEntry =>
      entry.kind === 'slack' ||
      entry.kind === 'linear' ||
      entry.kind === 'github' ||
      entry.kind === 'lark' ||
      entry.kind === 'telegram'
  )
  // People an entry's link no longer covers: its app or bot is gone, but they stay listed until removed.
  const larkAppIds = new Set(botLarkApps(bot).map((app) => app.appId))
  const larkOrphans = botMembersFrom(bot.members, 'lark').some(
    (member) => !larkAppIds.has(member.workspaceId ?? '')
  )
  const telegramBotIds = new Set(botTelegramBots(bot).map((linked) => linked.telegramBotId))
  const telegramOrphans = botMembersFrom(bot.members, 'telegram').some(
    (member) => !telegramBotIds.has(member.workspaceId ?? '')
  )
  // Paired servers ask agents on this computer once it takes their asks: listed even with no connector.
  const pairedServers =
    bot.hostId === LOCAL_EXECUTION_HOST_ID && pairedServerAsksOn() ? (
      <BotPairedServersWhoCanAsk bot={bot} />
    ) : null
  if (entries.length === 0 && !larkOrphans && !telegramOrphans) {
    return (
      <>
        <BotNoConnectors bot={bot} />
        {pairedServers}
      </>
    )
  }
  return (
    <>
      {entries.map((entry) => {
        switch (entry.kind) {
          case 'slack':
            return <SlackPeople key={entry.key} bot={bot} entry={entry} />
          case 'linear':
            return <LinearPeople key={entry.key} bot={bot} entry={entry} linear={entry.linear} />
          case 'lark':
            return <LarkPeople key={entry.key} bot={bot} entry={entry} />
          case 'telegram':
            return <TelegramPeople key={entry.key} bot={bot} entry={entry} />
          case 'github':
            return (
              <GitHubPeople
                key={entry.key}
                bot={bot}
                entry={entry}
                installation={entry.installation}
              />
            )
        }
      })}
      {larkOrphans ? <LarkOrphanedPeople key="lark-orphans" bot={bot} /> : null}
      {telegramOrphans ? <TelegramOrphanedPeople key="telegram-orphans" bot={bot} /> : null}
      {pairedServers}
    </>
  )
}
