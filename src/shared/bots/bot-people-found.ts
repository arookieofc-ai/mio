// What each chat app's people read becomes in Who can ask, on the desktop and the phone.
import type { BotMember } from '../bot-types'
import type { ConnectorLarkPeopleResult } from '../connector-bot-lark-contract'
import type { ConnectorTelegramPeopleResult } from '../connector-bot-telegram-contract'

export type BotPersonFound = {
  id: string
  name: string
  handle?: string
  avatarUrl?: string
  /** Another app's bot user. */
  app?: true
  /** A Discord role, with its 24-bit colour. */
  role?: true
  /** A Feishu/Lark group. */
  group?: true
  color?: number
}
export type BotPeopleFound = { members: BotPersonFound[]; complete: boolean }

export const telegramPeopleFound = ({ people }: ConnectorTelegramPeopleResult): BotPeopleFound => ({
  members: people.map((person) => ({
    id: person.userId,
    name: person.name,
    ...(person.username ? { handle: `@${person.username.replace(/^@+/, '')}` } : {})
  })),
  complete: true
})

export const larkPeopleFound = (found: ConnectorLarkPeopleResult): BotPeopleFound => ({
  members: [
    ...(found.groups ?? []).map((group) => ({
      id: group.chatId,
      name: group.name || group.chatId,
      group: true as const
    })),
    ...found.people.map((person) => ({
      id: person.openId,
      name: person.name || person.openId,
      ...(person.app ? { app: true as const } : {})
    }))
  ],
  complete: found.complete ?? true
})

/** A found person as the bot saves them: their picture is kept, their handle isn't. */
export const foundAsMember = (
  found: BotPersonFound,
  stamp: Pick<BotMember, 'source' | 'workspaceId'>
): BotMember => ({
  id: found.id,
  name: found.name,
  ...(found.avatarUrl ? { avatarUrl: found.avatarUrl } : {}),
  ...(found.app ? { kind: 'app' as const } : {}),
  ...(found.role ? { kind: 'role' as const } : {}),
  ...(found.group ? { kind: 'group' as const } : {}),
  ...stamp
})
