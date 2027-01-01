// Per-app encrypted credential store for local Feishu/Lark Custom Apps.
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import * as z from 'zod'
import {
  LarkGroupMsgStatusSchema,
  LarkRegionSchema,
  type LarkGroupMsgStatus,
  type LarkRegion
} from '../../shared/connector-bot-lark-contract'
import { lazyZodObject } from '../../shared/schema/lazy-zod-schema'
import { connectorStateFolder } from '../bots/profile-state-root'
import { EncryptedConnectorCredentialStore } from '../local-connectors/encrypted-credential-store'

const LarkAppCredentialSchema = lazyZodObject(() => ({
  appId: z.string().min(1),
  appSecret: z.string().min(1),
  region: LarkRegionSchema,
  botId: z.string().min(1),
  ownerOpenId: z.string().min(1).optional(),
  ownerName: z.string().optional(),
  tenantName: z.string().optional(),
  botOpenId: z.string().min(1).optional(),
  botName: z.string().optional(),
  groupMsgStatus: LarkGroupMsgStatusSchema.optional(),
  appEnabled: z.boolean().optional(),
  canSendReplies: z.boolean().optional(),
  installationId: z.string().min(1).optional(),
  updatedAt: z.string().min(1)
}))

const LarkAppsFileSchema = lazyZodObject(() => ({
  version: z.literal(1),
  apps: z.record(z.string().min(1), LarkAppCredentialSchema)
}))

export type LarkAppCredential = {
  appId: string
  appSecret: string
  region: LarkRegion
  botId: string
  ownerOpenId?: string
  ownerName?: string
  tenantName?: string
  botOpenId?: string
  botName?: string
  groupMsgStatus?: LarkGroupMsgStatus
  appEnabled?: boolean
  canSendReplies?: boolean
  installationId?: string
  updatedAt: string
}

export type LarkAppCredentialInput = Omit<LarkAppCredential, 'updatedAt' | 'installationId'> & {
  installationId?: string
  updatedAt?: string
}

export type LarkAppCredentialPatch = Partial<Omit<LarkAppCredential, 'appId' | 'installationId'>>

export function defaultLarkCredentialStorePath(userDataPath?: string): string {
  return join(connectorStateFolder('lark', userDataPath), 'apps.enc')
}

export class LarkCredentialStore {
  private readonly store: EncryptedConnectorCredentialStore<LarkAppCredential, 'apps'>

  constructor(filePath: string = defaultLarkCredentialStorePath()) {
    this.store = new EncryptedConnectorCredentialStore({
      service: 'Lark',
      collectionKey: 'apps',
      filePath,
      parseRecord: (raw) => LarkAppCredentialSchema.parse(raw),
      parseCollection: (raw) => {
        const parsed = LarkAppsFileSchema.safeParse(raw)
        return parsed.success ? parsed.data.apps : null
      }
    })
  }

  get path(): string {
    return this.store.path
  }

  listApps = (): Promise<LarkAppCredential[]> => this.store.list()
  getApp = (appId: string): Promise<LarkAppCredential | null> => this.store.get(appId)
  getAppsForBot = (botId: string): Promise<LarkAppCredential[]> => this.store.listForBot(botId)

  saveApp(input: LarkAppCredentialInput): Promise<LarkAppCredential> {
    return this.store.save(input.appId, (current) => {
      const preservedSend =
        input.canSendReplies === undefined &&
        current?.botId === input.botId &&
        current.region === input.region &&
        current.canSendReplies !== undefined
          ? { canSendReplies: current.canSendReplies }
          : {}
      return {
        ...preservedSend,
        ...input,
        installationId:
          input.installationId && current?.installationId === input.installationId
            ? input.installationId
            : randomUUID(),
        updatedAt: input.updatedAt ?? new Date().toISOString()
      }
    })
  }

  /** Atomically overwrites an unreadable store with a single validated app entry. */
  overwriteWithApp(input: LarkAppCredentialInput): Promise<LarkAppCredential> {
    return this.store.overwriteWith(input.appId, {
      ...input,
      installationId: input.installationId ?? randomUUID(),
      updatedAt: input.updatedAt ?? new Date().toISOString()
    })
  }

  updateApp(
    appId: string,
    patch: LarkAppCredentialPatch,
    expected?: (existing: LarkAppCredential) => boolean
  ): Promise<LarkAppCredential | null> {
    return this.store.update(
      appId,
      (existing) => ({
        ...existing,
        ...patch,
        appId,
        installationId: existing.installationId,
        updatedAt: patch.updatedAt ?? new Date().toISOString()
      }),
      expected
    )
  }

  deleteApp = (appId: string): Promise<boolean> => this.store.delete(appId)
  deleteAppsForBot = (botId: string): Promise<string[]> => this.store.deleteForBot(botId)
}
