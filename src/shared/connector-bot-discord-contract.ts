// Mirror of cloud/packages/connector-contract/src/discord-messages.ts for the desktop side.
import * as z from 'zod'
import { lazyZodObject, lazyZodSchema } from './schema/lazy-zod-schema'

/** Global workspace id for linked Discord accounts, DMs, and global default routing. */
export const DISCORD_WORKSPACE = 'discord.com' as const

/** Discord numeric snowflake id (user, server, channel, role). */
export const DISCORD_SNOWFLAKE_PATTERN = /^\d{17,20}$/

/** User id ("123...") or role id ("&123...") inside sharedAppWorkspaces[].members. */
export const DISCORD_MEMBER_PATTERN = /^&?\d{17,20}$/

/** Role entry ("&123...") inside sharedAppWorkspaces[].members and BotMember.id. */
export const DISCORD_ROLE_MEMBER_PATTERN = /^&\d{17,20}$/

/** The desktop's own code for a cloud with Discord off (every Discord route answers 404). */
export const BOT_DISCORD_OFF = 'discord_off'

/** The desktop's own code for HTTP 409 on guild disconnect: another computer on this account still uses it. */
export const BOT_DISCORD_GUILD_IN_USE = 'discord_guild_in_use'

const DiscordSnowflake = lazyZodSchema(() => z.string().regex(DISCORD_SNOWFLAKE_PATTERN))
const DiscordRoleMember = lazyZodSchema(() => z.string().regex(DISCORD_ROLE_MEMBER_PATTERN))
const EpochMs = lazyZodSchema(() => z.number().int().nonnegative())

function tolerantArray<T extends z.ZodTypeAny>(item: T) {
  return z.array(z.unknown()).transform((items): z.infer<T>[] =>
    items.flatMap((entry) => {
      const parsed = item.safeParse(entry)
      return parsed.success ? [parsed.data] : []
    })
  )
}

export const ConnectorDiscordInstallResponse = lazyZodObject(() => ({
  authorizeUrl: z.string().url(),
  expiresAt: EpochMs
}))
export type ConnectorDiscordInstallResponse = z.infer<typeof ConnectorDiscordInstallResponse>

export const ConnectorDiscordUser = lazyZodObject(() => ({
  userId: DiscordSnowflake,
  username: z.string().min(1),
  displayName: z.string(),
  defaultBotId: z.string().nullable().optional()
}))
export type ConnectorDiscordUser = z.infer<typeof ConnectorDiscordUser>

export const ConnectorDiscordGuild = lazyZodObject(() => ({
  guildId: DiscordSnowflake,
  name: z.string(),
  installed: z.boolean(),
  joined: z.boolean(),
  defaultBotId: z.string().nullable(),
  defaultBotByUserId: z.record(DiscordSnowflake, z.string().nullable()).optional(),
  connectedAt: EpochMs.nullable()
}))
export type ConnectorDiscordGuild = z.infer<typeof ConnectorDiscordGuild>

export const ConnectorDiscordState = lazyZodObject(() => ({
  allowed: z.boolean(),
  canInstall: z.boolean(),
  accounts: tolerantArray(ConnectorDiscordUser),
  defaultBotId: z.string().nullable(),
  guilds: tolerantArray(ConnectorDiscordGuild)
}))
export type ConnectorDiscordState = z.infer<typeof ConnectorDiscordState>

export const ConnectorDiscordGuildListEntry = lazyZodObject(() => ({
  guildId: DiscordSnowflake,
  name: z.string(),
  joined: z.boolean()
}))
export type ConnectorDiscordGuildListEntry = z.infer<typeof ConnectorDiscordGuildListEntry>

export const ConnectorDiscordGuildsResponse = lazyZodObject(() => ({
  guilds: tolerantArray(ConnectorDiscordGuildListEntry)
}))
export type ConnectorDiscordGuildsResponse = z.infer<typeof ConnectorDiscordGuildsResponse>

export const ConnectorDiscordJoinGuildResponse = lazyZodObject(() => ({
  guild: ConnectorDiscordGuild
}))
export type ConnectorDiscordJoinGuildResponse = z.infer<typeof ConnectorDiscordJoinGuildResponse>

export const ConnectorDiscordRole = lazyZodObject(() => ({
  id: DiscordRoleMember,
  name: z.string().min(1),
  color: z.number().int().min(0).max(0xffffff),
  position: z.number().int()
}))
export type ConnectorDiscordRole = z.infer<typeof ConnectorDiscordRole>

export const ConnectorDiscordSeenPerson = lazyZodObject(() => ({
  id: DiscordSnowflake,
  name: z.string(),
  handle: z.string(),
  avatarUrl: z.string().url().max(2048).optional(),
  lastSeenAt: EpochMs
}))
export type ConnectorDiscordSeenPerson = z.infer<typeof ConnectorDiscordSeenPerson>

export const ConnectorDiscordPeopleResponse = lazyZodObject(() => ({
  roles: tolerantArray(ConnectorDiscordRole),
  people: tolerantArray(ConnectorDiscordSeenPerson),
  complete: z.boolean()
}))
export type ConnectorDiscordPeopleResponse = z.infer<typeof ConnectorDiscordPeopleResponse>

export const ConnectorDiscordDisconnectResponse = lazyZodObject(() => ({
  leftGuild: z.boolean()
}))
export type ConnectorDiscordDisconnectResponse = z.infer<typeof ConnectorDiscordDisconnectResponse>
