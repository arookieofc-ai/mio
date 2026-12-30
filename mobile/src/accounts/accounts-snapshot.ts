import * as z from 'zod'
import { isConcreteAccountTarget } from '../../../src/shared/agent-accounts/runtime-selection'
import { translate } from '../i18n/mobile-i18n'

type IssuePath = (string | number)[]

function invalidSnapshotMessage(): string {
  return translate(
    'components.accountsSnapshot.invalidSnapshot',
    'Invalid accounts snapshot from host'
  )
}

function addInvalidSnapshotIssue(context: z.core.$RefinementCtx, path: IssuePath): void {
  context.addIssue({ code: 'custom', message: invalidSnapshotMessage(), path })
}

function addInvalidRuntimeIssue(
  context: z.core.$RefinementCtx,
  runtime: 'host' | 'wsl',
  wslDistro: string | null | undefined,
  apiAccount?: true
): void {
  if (runtime === 'host' && wslDistro != null) {
    addInvalidSnapshotIssue(context, ['wslDistro'])
    return
  }
  if (
    runtime === 'wsl' &&
    ((wslDistro != null && wslDistro.trim() !== wslDistro) ||
      (apiAccount && !isConcreteAccountTarget({ runtime, wslDistro })))
  ) {
    addInvalidSnapshotIssue(context, ['wslDistro'])
  }
}

const TimestampSchema = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER)
const AccountIdSchema = z.string().min(1)

const RateLimitWindowSchema = z
  .object({
    usedPercent: z.number().finite().min(0).max(100),
    // A window of unknown length arrives as 0; rejecting it would fail the whole snapshot.
    windowMinutes: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    resetsAt: TimestampSchema.nullable(),
    resetDescription: z.string().nullable()
  })
  .passthrough()

const RateLimitResetCreditSchema = z
  .object({
    status: z.string().min(1),
    expiresAt: TimestampSchema.nullable(),
    grantedAt: TimestampSchema.nullable()
  })
  .passthrough()

const RateLimitResetCreditsSchema = z
  .object({
    availableCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    totalEarnedCount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional(),
    nextExpiresAt: TimestampSchema.nullable().optional(),
    credits: z.array(RateLimitResetCreditSchema).optional()
  })
  .passthrough()

const PrepaidBalanceEntrySchema = z
  .object({
    currencyCode: z.string().min(1),
    total: z.number().finite(),
    granted: z.number().finite(),
    toppedUp: z.number().finite()
  })
  .passthrough()

const PrepaidAccountBalanceSchema = z
  .object({
    available: z.boolean(),
    entries: z.array(PrepaidBalanceEntrySchema)
  })
  .passthrough()

export const ProviderRateLimitsSchema = z
  .object({
    // Any provider the host polls, so a provider added on desktop decodes here too.
    provider: z.string().min(1),
    session: RateLimitWindowSchema.nullable(),
    weekly: RateLimitWindowSchema.nullable(),
    fableWeekly: RateLimitWindowSchema.nullable().optional(),
    monthly: RateLimitWindowSchema.nullable().optional(),
    buckets: z
      .array(RateLimitWindowSchema.extend({ name: z.string().min(1) }).passthrough())
      .optional(),
    rateLimitResetCredits: RateLimitResetCreditsSchema.nullable().optional(),
    prepaidBalance: PrepaidAccountBalanceSchema.nullable().optional(),
    updatedAt: TimestampSchema,
    error: z.string().nullable(),
    status: z.enum(['idle', 'fetching', 'ok', 'error', 'unavailable'])
  })
  .passthrough()

// The slots that carry accounts; their exact identity is checked against the slot below.
const AccountProviderRateLimitsSchema = ProviderRateLimitsSchema.extend({
  provider: z.enum(['claude', 'codex'])
})

const InactiveAccountUsageSchema = z
  .object({
    accountId: AccountIdSchema,
    rateLimits: AccountProviderRateLimitsSchema.nullable(),
    updatedAt: TimestampSchema,
    isFetching: z.boolean()
  })
  .passthrough()

const RuntimeSelectionSchema = z
  .object({
    host: AccountIdSchema.nullable(),
    wsl: z.record(z.string().min(1), AccountIdSchema.nullable())
  })
  .passthrough()

export const RateLimitRuntimeTargetSchema = z
  .object({
    runtime: z.enum(['host', 'wsl']),
    wslDistro: z.string().min(1).nullable()
  })
  .passthrough()
  .superRefine((target, context) => {
    addInvalidRuntimeIssue(context, target.runtime, target.wslDistro)
  })

const HostRateLimitRuntimeTarget = {
  runtime: 'host' as const,
  wslDistro: null
}

const ClaudeAccountSummarySchema = z
  .object({
    id: AccountIdSchema,
    email: z.string().min(1),
    displayName: z.string().optional(),
    managedAuthRuntime: z.enum(['host', 'wsl']).optional(),
    wslDistro: z.string().nullable().optional(),
    apiAccount: z.literal(true).optional(),
    authMethod: z.enum(['subscription-oauth', 'api-key', 'unknown']).optional(),
    organizationUuid: z.string().nullable().optional(),
    organizationName: z.string().nullable().optional(),
    createdAt: TimestampSchema.optional(),
    updatedAt: TimestampSchema.optional(),
    lastAuthenticatedAt: TimestampSchema.optional(),
    // Its folder holds no login yet: Accounts offers Sign in.
    needsSignIn: z.literal(true).optional()
  })
  .passthrough()
  .superRefine((account, context) => {
    const runtime = account.managedAuthRuntime ?? 'host'
    addInvalidRuntimeIssue(context, runtime, account.wslDistro, account.apiAccount)
  })

const CodexAccountSummarySchema = z
  .object({
    id: AccountIdSchema,
    email: z.string().min(1),
    displayName: z.string().optional(),
    managedHomeRuntime: z.enum(['host', 'wsl']).optional(),
    apiAccount: z.literal(true).optional(),
    wslDistro: z.string().nullable().optional(),
    providerAccountId: z.string().nullable().optional(),
    workspaceLabel: z.string().nullable().optional(),
    workspaceAccountId: z.string().nullable().optional(),
    createdAt: TimestampSchema.optional(),
    updatedAt: TimestampSchema,
    lastAuthenticatedAt: TimestampSchema.optional()
  })
  .passthrough()
  .superRefine((account, context) => {
    const runtime = account.managedHomeRuntime ?? 'host'
    addInvalidRuntimeIssue(context, runtime, account.wslDistro, account.apiAccount)
  })

const ManagedDataAccountsStateSchema = z
  .object({
    accounts: z.array(
      z
        .object({
          id: AccountIdSchema,
          label: z.string().min(1),
          integrations: z.array(z.string()),
          openCodeProvider: z.literal(true).optional(),
          credentialKind: z.enum(['api', 'oauth', 'session']).optional(),
          needsSignIn: z.literal(true).optional(),
          createdAt: TimestampSchema
        })
        .passthrough()
    ),
    activeAccountId: AccountIdSchema.nullable()
  })
  .passthrough()

export const AccountsSnapshotSchema = z
  .object({
    // Older hosts omit managed OpenCode and Devin profiles.
    opencode: ManagedDataAccountsStateSchema.optional(),
    devin: ManagedDataAccountsStateSchema.optional(),
    copilot: ManagedDataAccountsStateSchema.optional(),
    grok: ManagedDataAccountsStateSchema.optional(),
    gemini: ManagedDataAccountsStateSchema.optional(),
    claude: z
      .object({
        accounts: z.array(ClaudeAccountSummarySchema),
        activeAccountId: AccountIdSchema.nullable(),
        activeAccountIdsByRuntime: RuntimeSelectionSchema.optional()
      })
      .passthrough(),
    codex: z
      .object({
        accounts: z.array(CodexAccountSummarySchema),
        activeAccountId: AccountIdSchema.nullable(),
        activeAccountIdsByRuntime: RuntimeSelectionSchema.optional()
      })
      .passthrough(),
    rateLimits: z
      .object({
        claude: AccountProviderRateLimitsSchema.nullable(),
        codex: AccountProviderRateLimitsSchema.nullable(),
        // Older compatible hosts omit runtime target fields and retain host-only selection semantics.
        claudeTarget: RateLimitRuntimeTargetSchema.default(HostRateLimitRuntimeTarget),
        codexTarget: RateLimitRuntimeTargetSchema.default(HostRateLimitRuntimeTarget),
        inactiveClaudeAccounts: z.array(InactiveAccountUsageSchema),
        inactiveCodexAccounts: z.array(InactiveAccountUsageSchema)
      })
      .passthrough()
  })
  .passthrough()
  .superRefine((snapshot, context) => {
    if (snapshot.rateLimits.claude && snapshot.rateLimits.claude.provider !== 'claude') {
      addInvalidSnapshotIssue(context, ['rateLimits', 'claude', 'provider'])
    }
    if (snapshot.rateLimits.codex && snapshot.rateLimits.codex.provider !== 'codex') {
      addInvalidSnapshotIssue(context, ['rateLimits', 'codex', 'provider'])
    }
    for (const [index, entry] of snapshot.rateLimits.inactiveClaudeAccounts.entries()) {
      if (entry.rateLimits && entry.rateLimits.provider !== 'claude') {
        addInvalidSnapshotIssue(context, [
          'rateLimits',
          'inactiveClaudeAccounts',
          index,
          'rateLimits',
          'provider'
        ])
      }
    }
    for (const [index, entry] of snapshot.rateLimits.inactiveCodexAccounts.entries()) {
      if (entry.rateLimits && entry.rateLimits.provider !== 'codex') {
        addInvalidSnapshotIssue(context, [
          'rateLimits',
          'inactiveCodexAccounts',
          index,
          'rateLimits',
          'provider'
        ])
      }
    }
  })

export type RateLimitWindow = z.infer<typeof RateLimitWindowSchema>
export type PrepaidAccountBalance = z.infer<typeof PrepaidAccountBalanceSchema>
export type ProviderRateLimits = z.infer<typeof ProviderRateLimitsSchema>
export type AccountProviderRateLimits = z.infer<typeof AccountProviderRateLimitsSchema>
export type InactiveAccountUsage = z.infer<typeof InactiveAccountUsageSchema>
export type RateLimitRuntimeTarget = z.infer<typeof RateLimitRuntimeTargetSchema>
export type ClaudeAccountSummary = z.infer<typeof ClaudeAccountSummarySchema>
export type CodexAccountSummary = z.infer<typeof CodexAccountSummarySchema>
export type ManagedDataAccountsState = z.infer<typeof ManagedDataAccountsStateSchema>
export type AccountsSnapshot = z.infer<typeof AccountsSnapshotSchema>

export class AccountsSnapshotError extends Error {
  constructor() {
    super(invalidSnapshotMessage())
    this.name = 'AccountsSnapshotError'
  }
}

export function decodeAccountsSnapshot(value: unknown): AccountsSnapshot {
  const result = AccountsSnapshotSchema.safeParse(value)
  if (!result.success) {
    throw new AccountsSnapshotError()
  }
  return result.data
}
