// Per-bot encrypted credential store for local Telegram bots.
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import * as z from 'zod'
import {
  extractTelegramBotIdFromToken,
  TELEGRAM_BOT_TOKEN_PATTERN,
  TELEGRAM_NUMERIC_ID_PATTERN
} from '../../shared/connector-bot-telegram-contract'
import { lazyZodObject, lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { connectorStateFolder } from '../bots/profile-state-root'
import { EncryptedConnectorCredentialStore } from '../local-connectors/encrypted-credential-store'

const TelegramBotCredentialSchema = lazyZodSchema(() =>
  z
    .object({
      telegramBotId: z.string().regex(TELEGRAM_NUMERIC_ID_PATTERN),
      botToken: z.string().regex(TELEGRAM_BOT_TOKEN_PATTERN),
      botUsername: z.string().min(1),
      botName: z.string().optional(),
      botId: z.string().min(1),
      ownerUserId: z.string().min(1).optional(),
      ownerName: z.string().optional(),
      ownerUsername: z.string().optional(),
      canReadAllGroupMessages: z.boolean().optional(),
      canJoinGroups: z.boolean().optional(),
      hasTopicsEnabled: z.boolean().optional(),
      installationId: z.string().min(1).optional(),
      updatedAt: z.string().min(1)
    })
    .refine((entry) => extractTelegramBotIdFromToken(entry.botToken) === entry.telegramBotId, {
      message: 'Telegram bot token numeric prefix must match telegramBotId'
    })
)

const TelegramBotsFileSchema = lazyZodObject(() => ({
  version: z.literal(1),
  bots: z.record(z.string().min(1), TelegramBotCredentialSchema)
}))

export type TelegramBotCredential = {
  telegramBotId: string
  botToken: string
  botUsername: string
  botName?: string
  botId: string
  ownerUserId?: string
  ownerName?: string
  ownerUsername?: string
  canReadAllGroupMessages?: boolean
  canJoinGroups?: boolean
  hasTopicsEnabled?: boolean
  installationId?: string
  updatedAt: string
}

export type TelegramBotCredentialInput = Omit<
  TelegramBotCredential,
  'updatedAt' | 'installationId'
> & {
  installationId?: string
  updatedAt?: string
}

export type TelegramBotCredentialPatch = Partial<
  Omit<TelegramBotCredential, 'telegramBotId' | 'installationId'>
>

export function defaultTelegramCredentialStorePath(userDataPath?: string): string {
  return join(connectorStateFolder('telegram', userDataPath), 'bots.enc')
}

export class TelegramCredentialStore {
  private readonly store: EncryptedConnectorCredentialStore<TelegramBotCredential, 'bots'>

  constructor(filePath: string = defaultTelegramCredentialStorePath()) {
    this.store = new EncryptedConnectorCredentialStore({
      service: 'Telegram',
      collectionKey: 'bots',
      filePath,
      parseRecord: (raw) => TelegramBotCredentialSchema.parse(raw),
      parseCollection: (raw) => {
        const parsed = TelegramBotsFileSchema.safeParse(raw)
        return parsed.success ? parsed.data.bots : null
      }
    })
  }

  get path(): string {
    return this.store.path
  }

  listBots = (): Promise<TelegramBotCredential[]> => this.store.list()
  getBot = (telegramBotId: string): Promise<TelegramBotCredential | null> =>
    this.store.get(telegramBotId)
  getBotsForBot = (botId: string): Promise<TelegramBotCredential[]> => this.store.listForBot(botId)

  saveBot(input: TelegramBotCredentialInput): Promise<TelegramBotCredential> {
    return this.store.save(input.telegramBotId, (current) => ({
      ...input,
      installationId:
        input.installationId ??
        (current?.botId === input.botId ? current.installationId : undefined) ??
        randomUUID(),
      updatedAt: input.updatedAt ?? new Date().toISOString()
    }))
  }

  /** Atomically overwrites an unreadable store with a single validated bot entry. */
  overwriteWithBot(input: TelegramBotCredentialInput): Promise<TelegramBotCredential> {
    return this.store.overwriteWith(input.telegramBotId, {
      ...input,
      installationId: input.installationId ?? randomUUID(),
      updatedAt: input.updatedAt ?? new Date().toISOString()
    })
  }

  updateBot(
    telegramBotId: string,
    patch: TelegramBotCredentialPatch
  ): Promise<TelegramBotCredential | null> {
    return this.store.update(telegramBotId, (existing) => ({
      ...existing,
      ...patch,
      telegramBotId,
      installationId: existing.installationId,
      updatedAt: patch.updatedAt ?? new Date().toISOString()
    }))
  }

  deleteBot = (telegramBotId: string): Promise<boolean> => this.store.delete(telegramBotId)
  deleteBotsForBot = (botId: string): Promise<string[]> => this.store.deleteForBot(botId)
}
