import { lstat } from 'node:fs/promises'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { consoleIdentity } from '../../managed-data-accounts/account-identity'
import SyncDatabase from '../../sqlite/sync-database'
import { tableExists } from '../../opencode-usage/schema-helpers'
import {
  captureErrors,
  failedAccountCapture,
  type OpenCodeAccountCapture,
  type OpenCodeAccountCaptureResult
} from '../opencode-account-credentials-result'

class InvalidLogin extends Error {
  constructor(readonly reason: keyof typeof captureErrors) {
    super(captureErrors[reason])
  }
}

const credential = lazyZodSchema(() =>
  z.discriminatedUnion('type', [
    z.object({ type: z.literal('key'), key: z.string().min(1) }),
    z.object({ type: z.literal('api'), key: z.string().min(1) }),
    z.object({
      type: z.literal('oauth'),
      access: z.string().min(1),
      refresh: z.string(),
      expires: z.number().nonnegative()
    }),
    z.object({ type: z.literal('wellknown'), key: z.string().min(1), token: z.string().min(1) })
  ])
)

async function requireRegularFile(path: string): Promise<void> {
  const stat = await lstat(path)
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 16 * 1024 * 1024) {
    throw new InvalidLogin('database')
  }
}

type ExpectedLogin = NonNullable<OpenCodeAccountCapture['expected']>

function requireConsoleIdentity(expected: ExpectedLogin, email: unknown, identity?: string): void {
  const matches = expected.nativeIdentity
    ? identity === expected.nativeIdentity
    : typeof email === 'string' && email.trim().toLowerCase() === expected.label.toLowerCase()
  if (!matches) {
    throw new InvalidLogin('identity')
  }
}

function auditOpenCodeCredentials(database: SyncDatabase, expected?: ExpectedLogin) {
  database.pragma('query_only = ON')
  const sessionTables = ['session', 'session_v2'].filter((name) => tableExists(database, name))
  if (sessionTables.length === 0) {
    throw new InvalidLogin('database')
  }
  // Deleted sessions may leave orphan content outside the session tables.
  const conversationTables = [
    ...sessionTables,
    'message',
    'part',
    'todo',
    'session_message',
    'session_pending',
    'session_inbox',
    'session_input',
    'session_context_epoch',
    'instruction_blob',
    'instruction_entry',
    'instruction_state',
    'event'
  ]
  for (const table of conversationTables) {
    if (!tableExists(database, table)) {
      continue
    }
    if (database.prepare(`SELECT 1 FROM ${table} LIMIT 1`).get()) {
      throw new InvalidLogin('conversations')
    }
  }
  const hasCredentials = tableExists(database, 'credential')
  const rows = hasCredentials
    ? database.prepare('SELECT integration_id, value FROM credential LIMIT 65').all()
    : []
  if (tableExists(database, 'account')) {
    const accounts = database
      .prepare(
        'SELECT id, email, length(access_token) AS access, length(refresh_token) AS refresh FROM account LIMIT 2'
      )
      .all()
    if (accounts.length) {
      const active =
        tableExists(database, 'account_state') &&
        database.prepare('SELECT active_account_id FROM account_state LIMIT 1').get()
      const account = accounts[0]
      if (
        rows.length ||
        accounts.length !== 1 ||
        !active ||
        account.id !== active.active_account_id ||
        !account.access ||
        !account.refresh
      ) {
        throw new InvalidLogin('multiple')
      }
      if (expected) {
        const info = expected.nativeIdentity
          ? database
              .prepare(
                'SELECT url, active_org_id FROM account, account_state WHERE account.id = active_account_id LIMIT 1'
              )
              .get()
          : undefined
        requireConsoleIdentity(
          expected,
          account.email,
          consoleIdentity(info?.url, account.id, info?.active_org_id)
        )
      }
      return { integrations: ['opencode'], credentialKind: 'oauth' as const }
    }
  }
  if (rows.length === 0 || rows.length > 64) {
    throw new InvalidLogin('missing')
  }
  let hasLogin = false
  const integrations = rows.map((row) => {
    if (typeof row.integration_id !== 'string' || typeof row.value !== 'string') {
      throw new InvalidLogin('database')
    }
    let value: unknown
    try {
      value = JSON.parse(row.value)
    } catch {
      throw new InvalidLogin('format')
    }
    const parsed = credential.safeParse(value)
    if (!parsed.success) {
      throw new InvalidLogin('format')
    }
    if (expected) {
      if (rows.length !== 1 || row.integration_id !== 'opencode' || parsed.data.type !== 'oauth') {
        throw new InvalidLogin('console')
      }
      const identity = z
        .object({
          email: z.string().optional(),
          metadata: z
            .object({
              email: z.string().optional(),
              server: z.string().optional(),
              accountID: z.string().optional(),
              orgID: z.string().optional()
            })
            .optional()
        })
        .safeParse(value)
      const metadata = identity.data?.metadata
      requireConsoleIdentity(
        expected,
        metadata?.email ?? identity.data?.email,
        consoleIdentity(metadata?.server, metadata?.accountID, metadata?.orgID)
      )
    }
    if (parsed.data.type === 'oauth' || parsed.data.type === 'wellknown') {
      hasLogin = true
    }
    return row.integration_id
  })
  return { integrations, credentialKind: hasLogin ? ('oauth' as const) : ('api' as const) }
}

export async function captureOpenCodeCredentials({
  dbPath,
  destination,
  expected
}: OpenCodeAccountCapture): Promise<OpenCodeAccountCaptureResult> {
  try {
    await requireRegularFile(dbPath)
    const options = { readonly: true, fileMustExist: true, timeout: 1500 }
    const database = new SyncDatabase(dbPath, options)
    try {
      auditOpenCodeCredentials(database, expected)
      await requireRegularFile(destination)
      await database.backup(destination)
    } finally {
      database.close()
    }
    // Source writes can race the backup, so only publish a verified snapshot.
    await requireRegularFile(destination)
    const snapshot = new SyncDatabase(destination, options)
    try {
      return auditOpenCodeCredentials(snapshot, expected)
    } finally {
      snapshot.close()
    }
  } catch (error) {
    return error instanceof InvalidLogin
      ? { error: captureErrors[error.reason] }
      : failedAccountCapture()
  }
}
