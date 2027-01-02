// Shared per-account encrypted JSON record store for local desktop connectors (Lark, Telegram).
import { readFile, unlink } from 'node:fs/promises'
import type { IntegrationCredentialService } from '../../shared/secure-storage/integration-credential-errors'
import { writeSealedConnectorCredentials } from '../connector-cloud/local-connector-host-lifecycle'
import { credentialFileExists, inCredentialFileOrder } from '../credentials/credential-file-io'
import {
  CredentialDecryptionError,
  readStoredCredentialToken
} from '../credentials/integration-credential-file'

function isEnoentError(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

export type EncryptedConnectorCredentialStoreConfig<
  TRecord extends { botId: string },
  TCollectionKey extends string
> = {
  service: IntegrationCredentialService
  collectionKey: TCollectionKey
  filePath: string
  parseRecord: (raw: unknown) => TRecord
  parseCollection: (raw: unknown) => Record<string, TRecord> | null
}

export class EncryptedConnectorCredentialStore<
  TRecord extends { botId: string },
  TCollectionKey extends string
> {
  constructor(
    private readonly config: EncryptedConnectorCredentialStoreConfig<TRecord, TCollectionKey>
  ) {}

  get path(): string {
    return this.config.filePath
  }

  list(): Promise<TRecord[]> {
    return this.serialized(async () => Object.values(await this.readMap()))
  }

  get(id: string): Promise<TRecord | null> {
    return this.serialized(async () => (await this.readMap())[id] ?? null)
  }

  listForBot(botId: string): Promise<TRecord[]> {
    return this.serialized(async () =>
      Object.values(await this.readMap()).filter((entry) => entry.botId === botId)
    )
  }

  save(id: string, build: (current: TRecord | undefined) => unknown): Promise<TRecord> {
    return this.serialized(async () => {
      const map = await this.readMap()
      const saved = this.config.parseRecord(build(map[id]))
      map[id] = saved
      await this.writeMap(map)
      return saved
    })
  }

  /** Atomically overwrites an unreadable store with a single validated entry. */
  overwriteWith(id: string, raw: unknown): Promise<TRecord> {
    return this.serialized(async () => {
      const saved = this.config.parseRecord(raw)
      await writeSealedConnectorCredentials(
        this.config.service,
        this.config.filePath,
        JSON.stringify({ version: 1, [this.config.collectionKey]: { [id]: saved } })
      )
      return saved
    })
  }

  update(
    id: string,
    build: (existing: TRecord) => unknown,
    expected?: (existing: TRecord) => boolean
  ): Promise<TRecord | null> {
    return this.serialized(async () => {
      const map = await this.readMap()
      const existing = map[id]
      if (!existing || (expected && !expected(existing))) {
        return null
      }
      const next = this.config.parseRecord(build(existing))
      map[id] = next
      await this.writeMap(map)
      return next
    })
  }

  delete(id: string): Promise<boolean> {
    return this.serialized(async () => {
      const map = await this.readMap()
      if (!(id in map)) {
        return false
      }
      delete map[id]
      await this.writeMap(map)
      return true
    })
  }

  deleteForBot(botId: string): Promise<string[]> {
    return this.serialized(async () => {
      const map = await this.readMap()
      const removed: string[] = []
      for (const [id, entry] of Object.entries(map)) {
        if (entry.botId === botId) {
          removed.push(id)
          delete map[id]
        }
      }
      if (removed.length > 0) {
        await this.writeMap(map)
      }
      return removed
    })
  }

  private serialized<T>(operation: () => Promise<T>): Promise<T> {
    return inCredentialFileOrder(`${this.config.filePath}.mutation`, operation)
  }

  private async readMap(): Promise<Record<string, TRecord>> {
    if (!(await credentialFileExists(this.config.filePath))) {
      return {}
    }
    const raw = await readFile(this.config.filePath)
    const token = readStoredCredentialToken(this.config.service, raw)
    if (!token) {
      return {}
    }
    let parsedJson: unknown
    try {
      parsedJson = JSON.parse(token)
    } catch {
      throw new CredentialDecryptionError(this.config.service)
    }
    const parsed = this.config.parseCollection(parsedJson)
    if (!parsed) {
      throw new CredentialDecryptionError(this.config.service)
    }
    return { ...parsed }
  }

  private async writeMap(records: Record<string, TRecord>): Promise<void> {
    if (Object.keys(records).length === 0) {
      try {
        await unlink(this.config.filePath)
      } catch (error) {
        if (!isEnoentError(error)) {
          throw error
        }
      }
      return
    }
    const payload = JSON.stringify({ version: 1, [this.config.collectionKey]: records })
    await writeSealedConnectorCredentials(this.config.service, this.config.filePath, payload)
  }
}
