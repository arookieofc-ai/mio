// The JSON header carries the unhashed worktree ID needed for history GC; raw history follows.
import { z } from 'zod'
import { lazyZodSchema } from '../../../../shared/schema/lazy-zod-schema'
import { MIOD_MIGRATION_BLOB_KIND_CONTRACTS } from '../../../../shared/miod-migration/miod-migration-blob-transfer'
import { hashWorktreeId } from '../../../pty/history/terminal-history-id'

// fish history lives outside Mio's store and cannot migrate.
export const MIOD_MIGRATION_SHELL_HISTORY_SHELLS = ['zsh', 'bash'] as const

export type MiodMigrationShellHistoryShell = (typeof MIOD_MIGRATION_SHELL_HISTORY_SHELLS)[number]

export const MIOD_MIGRATION_SHELL_HISTORY_VERSION = 1
/** Bound header scanning; worktree IDs contain a repo ID and path. */
export const MIOD_MIGRATION_SHELL_HISTORY_HEADER_SCAN_BYTES = 16 * 1024
export const MAX_MIOD_MIGRATION_SHELL_HISTORY_BYTES =
  MIOD_MIGRATION_BLOB_KIND_CONTRACTS['shell-history'].maxBytes
const NEWLINE = 0x0a

const HeaderSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(MIOD_MIGRATION_SHELL_HISTORY_VERSION),
    worktreeId: z.string().min(1),
    loginShell: z.literal(true).optional()
  })
)

export type MiodMigrationShellHistoryKey = {
  worktreeHash: string
  shell: MiodMigrationShellHistoryShell
}

export type MiodMigrationShellHistoryHeader = {
  worktreeId: string
  /** WSL bridge history uses bash_history for the distro login shell when no zsh sibling exists. */
  loginShell: boolean
  byteLength: number
}

export function miodMigrationShellHistoryKey(
  worktreeId: string,
  shell: MiodMigrationShellHistoryShell
): string {
  return `${hashWorktreeId(worktreeId)}-${shell}`
}

export function shellHistoryFileName(shell: MiodMigrationShellHistoryShell): string {
  return `${shell}_history`
}

export function parseMiodMigrationShellHistoryKey(key: string): MiodMigrationShellHistoryKey {
  if (!MIOD_MIGRATION_BLOB_KIND_CONTRACTS['shell-history'].key.test(key)) {
    throw new Error('miod_migration_shell_history_key_invalid')
  }
  const [worktreeHash, shell] = key.split('-')
  const supported = MIOD_MIGRATION_SHELL_HISTORY_SHELLS.find((entry) => entry === shell)
  if (!supported) {
    throw new Error('miod_migration_shell_history_shell_unsupported')
  }
  return { worktreeHash, shell: supported }
}

export function encodeMiodMigrationShellHistoryHeader(
  worktreeId: string,
  options: { loginShell?: boolean } = {}
): Buffer {
  const document = {
    version: MIOD_MIGRATION_SHELL_HISTORY_VERSION,
    worktreeId,
    ...(options.loginShell ? { loginShell: true } : {})
  }
  const header = Buffer.from(`${JSON.stringify(document)}\n`, 'utf8')
  if (header.length > MIOD_MIGRATION_SHELL_HISTORY_HEADER_SCAN_BYTES) {
    throw new Error('miod_migration_shell_history_worktree_id_too_long')
  }
  return header
}

/** Verify the header matches the hashed key; totalBytes includes the header and must leave history bytes. */
export function parseMiodMigrationShellHistoryHeader(
  key: string,
  head: Buffer,
  totalBytes: number
): MiodMigrationShellHistoryHeader {
  const parsedKey = parseMiodMigrationShellHistoryKey(key)
  const end = head.subarray(0, MIOD_MIGRATION_SHELL_HISTORY_HEADER_SCAN_BYTES).indexOf(NEWLINE)
  if (end === -1) {
    throw new Error('miod_migration_shell_history_header_invalid')
  }
  const { worktreeId, loginShell } = parseHeaderLine(head.subarray(0, end))
  if (hashWorktreeId(worktreeId) !== parsedKey.worktreeHash) {
    throw new Error('miod_migration_shell_history_key_mismatch')
  }
  const byteLength = end + 1
  if (totalBytes <= byteLength) {
    throw new Error('miod_migration_shell_history_empty')
  }
  return { worktreeId, loginShell, byteLength }
}

function parseHeaderLine(line: Buffer): { worktreeId: string; loginShell: boolean } {
  try {
    const parsed = HeaderSchema.safeParse(
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(line))
    )
    if (parsed.success) {
      return { worktreeId: parsed.data.worktreeId, loginShell: parsed.data.loginShell === true }
    }
  } catch {
    // Not UTF-8 JSON; refused below like any other malformed header.
  }
  throw new Error('miod_migration_shell_history_header_invalid')
}
