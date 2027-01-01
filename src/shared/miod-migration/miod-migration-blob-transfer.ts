/** Opaque migration blobs travel beside the signed catalog. Gate each kind by its destination capability:
 * older destinations drop unknown kinds, so clients must refuse before staging. */
import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../schema/lazy-zod-schema'
import {
  MIOD_MIGRATION_SCROLLBACK_CHUNK_BYTES,
  MiodMigrationChunkBase64Schema,
  MiodMigrationDigestSchema,
  MiodMigrationIdentitySchema,
  decodeMiodMigrationChunk
} from './miod-migration-scrollback'
import { assertUniqueKeys } from './miod-migration-manifest-fields'
import { MIOD_MIGRATION_BLOB_CHANNEL_RUNTIME_CAPABILITY } from '../remote-runtime/protocol/miod-runtime-capabilities'

export const MIOD_MIGRATION_BLOB_KINDS = [
  'terminal-restore-hints',
  'shell-history',
  'agent-session-records',
  'terminal-history',
  'automation-run-history'
] as const

export type MiodMigrationBlobKind = (typeof MIOD_MIGRATION_BLOB_KINDS)[number]

type MiodMigrationBlobKindContract = {
  /** Filename-safe, dot-free and lowercase, so a key is one path segment on any filesystem. */
  key: RegExp
  maxBytes: number
  capability: string
}

const MIB = 1024 * 1024

export const MIOD_MIGRATION_BLOB_KIND_CONTRACTS: Record<
  MiodMigrationBlobKind,
  MiodMigrationBlobKindContract
> = {
  // One JSON document per migration; the received directory already scopes it to the migration.
  'terminal-restore-hints': {
    key: /^migration$/,
    maxBytes: 4 * MIB,
    capability: 'miod.migration-blob.terminal-restore-hints.v1'
  },
  // `hashWorktreeId` (16 hex) plus the shell whose history file it is.
  'shell-history': {
    key: /^[a-f0-9]{16}-(?:zsh|bash|fish)$/,
    maxBytes: 64 * MIB,
    capability: 'miod.migration-blob.shell-history.v1'
  },
  // The agent session id; agent CLIs mint lowercase UUID-like ids.
  'agent-session-records': {
    key: /^[a-z0-9][a-z0-9_-]{0,127}$/,
    maxBytes: 64 * MIB,
    capability: 'miod.migration-blob.agent-session-records.v1'
  },
  // 16 hex of the pane key's sha256; the session id it restores as travels inside.
  'terminal-history': {
    key: /^[a-f0-9]{16}$/,
    maxBytes: 16 * MIB,
    capability: 'miod.migration-blob.terminal-history.v1'
  },
  // One document per migration; the signed manifest names its digest, and commit imports it.
  'automation-run-history': {
    key: /^migration$/,
    maxBytes: 64 * MIB,
    capability: 'miod.migration-blob.automation-run-history.v1'
  }
}

// The same bound the shared chunk decoder enforces for both channels.
export const MIOD_MIGRATION_BLOB_CHUNK_BYTES = MIOD_MIGRATION_SCROLLBACK_CHUNK_BYTES
export const MAX_MIOD_MIGRATION_BLOBS = 1024
export const MAX_MIOD_MIGRATION_BLOB_TOTAL_BYTES = 256 * MIB

/** Byte-for-byte what the destination must hold; empty content is sent as no blob at all. */
export type MiodMigrationBlobDescriptor = {
  blobKind: MiodMigrationBlobKind
  key: string
  sha256: string
  byteLength: number
}

export type MiodMigrationBlobUploadState = MiodMigrationBlobDescriptor & {
  receivedBytes: number
}

export const MIOD_MIGRATION_DESTINATION_BLOB_KIND_UNSUPPORTED =
  'miod_migration_destination_blob_kind_unsupported'

// Windows refuses these as file names whatever the extension, so a key must never be one.
const WINDOWS_RESERVED_FILE_NAME = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i

export const MiodMigrationBlobDescriptorSchema = lazyZodSchema(() =>
  z
    .object({
      blobKind: z.enum(MIOD_MIGRATION_BLOB_KINDS),
      key: z.string().max(256),
      sha256: MiodMigrationDigestSchema,
      byteLength: z.number().int().min(1)
    })
    .superRefine((value, context) => {
      const contract = MIOD_MIGRATION_BLOB_KIND_CONTRACTS[value.blobKind]
      if (!contract.key.test(value.key) || WINDOWS_RESERVED_FILE_NAME.test(value.key)) {
        context.addIssue({
          code: 'custom',
          message: 'miod_migration_blob_key_invalid'
        })
      }
      if (value.byteLength > contract.maxBytes) {
        context.addIssue({ code: 'custom', message: 'miod_migration_blob_too_large' })
      }
    })
)

// Not strict: an older host must ignore optional fields a newer client adds.
export const MiodMigrationBlobChunkRequestSchema = lazyZodObject(() => ({
  migrationId: MiodMigrationIdentitySchema,
  manifestSha256: MiodMigrationDigestSchema,
  blob: MiodMigrationBlobDescriptorSchema,
  offset: z.number().int().nonnegative().max(MAX_MIOD_MIGRATION_BLOB_TOTAL_BYTES),
  bytesBase64: MiodMigrationChunkBase64Schema
}))

export type MiodMigrationBlobChunkRequest = z.infer<typeof MiodMigrationBlobChunkRequestSchema>

export type MiodMigrationBlobChunkResult = {
  migrationId: string
  manifestSha256: string
  blobKind: MiodMigrationBlobKind
  key: string
  receivedBytes: number
}

export function parseMiodMigrationBlobDescriptor(value: unknown): MiodMigrationBlobDescriptor {
  const parsed = MiodMigrationBlobDescriptorSchema.safeParse(value)
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? 'miod_migration_blob_descriptor_invalid')
  }
  return {
    blobKind: parsed.data.blobKind,
    key: parsed.data.key,
    sha256: parsed.data.sha256,
    byteLength: parsed.data.byteLength
  }
}

export function assertMiodMigrationBlobSet(
  descriptors: readonly MiodMigrationBlobDescriptor[]
): void {
  if (descriptors.length > MAX_MIOD_MIGRATION_BLOBS) {
    throw new Error('miod_migration_blobs_too_many')
  }
  assertUniqueKeys([...descriptors], miodMigrationBlobIdentity, 'miod_migration_blob_duplicate')
  const total = descriptors.reduce((sum, entry) => sum + entry.byteLength, 0)
  if (total > MAX_MIOD_MIGRATION_BLOB_TOTAL_BYTES) {
    throw new Error('miod_migration_blobs_too_large')
  }
}

export function miodMigrationBlobIdentity(
  descriptor: Pick<MiodMigrationBlobDescriptor, 'blobKind' | 'key'>
): string {
  return `${descriptor.blobKind}\0${descriptor.key}`
}

export function sameMiodMigrationBlob(
  left: MiodMigrationBlobDescriptor,
  right: MiodMigrationBlobDescriptor
): boolean {
  return (
    left.blobKind === right.blobKind &&
    left.key === right.key &&
    left.sha256 === right.sha256 &&
    left.byteLength === right.byteLength
  )
}

/** The first kind the destination cannot install, so the refusal names what would be lost. */
export function findUnsupportedMigrationBlobKind(
  descriptors: readonly Pick<MiodMigrationBlobDescriptor, 'blobKind'>[],
  capabilities: readonly string[]
): MiodMigrationBlobKind | null {
  const advertised = new Set(capabilities)
  for (const descriptor of descriptors) {
    if (
      !advertised.has(MIOD_MIGRATION_BLOB_CHANNEL_RUNTIME_CAPABILITY) ||
      !advertised.has(MIOD_MIGRATION_BLOB_KIND_CONTRACTS[descriptor.blobKind].capability)
    ) {
      return descriptor.blobKind
    }
  }
  return null
}

export function miodMigrationBlobKindUnsupportedBlocker(kind: MiodMigrationBlobKind): string {
  return `${MIOD_MIGRATION_DESTINATION_BLOB_KIND_UNSUPPORTED}:${kind}:Update Mio on this host to move this project's ${kind} to it.`
}

export function decodeMiodMigrationBlobChunk(bytesBase64: string): Buffer {
  return decodeMiodMigrationChunk(bytesBase64, 'miod_migration_blob_chunk_invalid')
}

/** Kinds this build's destination accepts: installed after commit, or imported by the commit itself. */
export const MIOD_MIGRATION_INSTALLABLE_BLOB_KINDS: readonly MiodMigrationBlobKind[] = [
  'terminal-restore-hints',
  'shell-history',
  'terminal-history',
  'automation-run-history'
]

/** Moved panes' terminal history installs only on a WSL host, the one destination a WSL move has. */
export function advertisedMiodMigrationBlobCapabilities(host: { wslHost: boolean }): string[] {
  return [
    MIOD_MIGRATION_BLOB_CHANNEL_RUNTIME_CAPABILITY,
    ...MIOD_MIGRATION_INSTALLABLE_BLOB_KINDS.filter(
      (kind) => kind !== 'terminal-history' || host.wslHost
    ).map((kind) => MIOD_MIGRATION_BLOB_KIND_CONTRACTS[kind].capability)
  ]
}
