import { z } from 'zod'
import {
  managedDataAccountProviders,
  nativeCliAccountProviders
} from '../../agent-accounts/managed-account-types'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  ApiProvider,
  OpenCodeProviderSaveParams,
  ProviderModelRequest
} from './opencode-provider-params'
import { ApiServiceAction } from './api-service'
import { MagpieSelection } from './magpie-account-import'

export {
  ApiProvider,
  ApiProviderGetParams,
  OpenCodeProviderReadParams,
  OpenCodeProviderSaveParams,
  type OpenCodeProviderSave,
  type OpenCodeProviderSettings
} from './opencode-provider-params'

export const ManagedDataAccountProviderParams = lazyZodSchema(() =>
  z.object({
    provider: z.enum(managedDataAccountProviders)
  })
)
export const AddDataAccountParams = lazyZodSchema(() =>
  z.strictObject({
    provider: z.enum(['opencode', 'devin', 'gemini']),
    accountId: z.uuid().optional(),
    sourceDataHome: z.string().min(1),
    label: z.string().trim().min(1).max(120)
  })
)
export const SelectDataAccountParams = lazyZodSchema(() =>
  ManagedDataAccountProviderParams.extend({
    accountId: z.uuid().nullable()
  })
)
export const RemoveDataAccountParams = lazyZodSchema(() =>
  ManagedDataAccountProviderParams.extend({
    accountId: z.uuid()
  })
)

const WslAccountTarget = lazyZodSchema(() =>
  z.strictObject({
    runtime: z.literal('wsl'),
    wslDistro: z
      .string()
      .trim()
      .min(1)
      .max(255)
      .refine(
        (name) =>
          !/[\\/\p{Cc}]/u.test(name) && !['.', '..', '__default__'].includes(name.toLowerCase())
      )
  })
)

const ConcreteAccountTarget = lazyZodSchema(() =>
  z.discriminatedUnion('runtime', [
    z.object({ runtime: z.literal('host'), wslDistro: z.null() }).strict(),
    WslAccountTarget
  ])
)

export const CodexResetTarget = ConcreteAccountTarget

export const ApiServiceParams = lazyZodSchema(() =>
  z.strictObject({ target: ConcreteAccountTarget, request: ApiServiceAction })
)
export type ApiServiceParams = z.infer<typeof ApiServiceParams>

export const ApiProviderModelsParams = lazyZodSchema(() =>
  z.strictObject({ target: ConcreteAccountTarget, request: ProviderModelRequest })
)

export const ApiProviderSaveParams = lazyZodSchema(() =>
  z
    .strictObject({
      provider: ApiProvider,
      settings: OpenCodeProviderSaveParams,
      target: ConcreteAccountTarget.optional(),
      movesRunningSessions: z.literal(true).optional(),
      runningSessions: z.enum(['ask', 'restart', 'keep']).optional()
    })
    .refine((input) => !input.target || !('accountId' in input.settings))
)

export type ApiProviderSaveParams = z.infer<typeof ApiProviderSaveParams>

export const MagpieApiProviderImportParams = lazyZodSchema(() =>
  z.strictObject({
    provider: ApiProvider,
    selection: MagpieSelection.optional(),
    target: ConcreteAccountTarget.optional()
  })
)

export type MagpieApiProviderImportParams = z.infer<typeof MagpieApiProviderImportParams>

export const MagpieCodexAccountImportParams = lazyZodSchema(() =>
  z.strictObject({ target: ConcreteAccountTarget.optional() })
)

export type MagpieCodexAccountImportParams = z.infer<typeof MagpieCodexAccountImportParams>

export const MagpieAccountImportParams = lazyZodSchema(() =>
  z.strictObject({
    target: ConcreteAccountTarget,
    review: z
      .strictObject({
        category: z.enum(['login', 'api']),
        selection: MagpieSelection
      })
      .optional()
  })
)
export type MagpieAccountImportParams = z.infer<typeof MagpieAccountImportParams>

export const NativeCliSignInParams = lazyZodSchema(() =>
  z.strictObject({
    provider: z.enum(nativeCliAccountProviders),
    accountId: z.uuid().optional(),
    target: WslAccountTarget.optional()
  })
)

export const WslDataAccountParams = lazyZodSchema(() =>
  z.strictObject({
    target: WslAccountTarget,
    request: z.discriminatedUnion('action', [
      ManagedDataAccountProviderParams.extend({
        action: z.literal('list'),
        background: z.boolean().optional()
      }),
      SelectDataAccountParams.extend({ action: z.literal('select') }),
      RemoveDataAccountParams.extend({ action: z.literal('remove') }),
      z.strictObject({ action: z.literal('getOpenCodeProvider'), accountId: z.uuid() }),
      z.strictObject({
        action: z.literal('saveOpenCodeProvider'),
        settings: OpenCodeProviderSaveParams
      })
    ])
  })
)
export type WslDataAccountParams = z.infer<typeof WslDataAccountParams>

export const AccountSelectionTarget = lazyZodSchema(() =>
  z.discriminatedUnion('runtime', [
    z.object({ runtime: z.literal('host'), wslDistro: z.null() }).strict(),
    z
      .object({
        runtime: z.literal('wsl'),
        // A null distro intentionally means all WSL selection slots.
        wslDistro: z.string().trim().min(1).max(255).nullable()
      })
      .strict()
  ])
)

export const SelectAccountParams = lazyZodSchema(() =>
  z.object({
    accountId: z
      .union([z.string().min(1, 'Missing accountId'), z.null()])
      .transform((v) => (v === null ? null : v))
  })
)

export const SelectClaudeAccountParams = lazyZodSchema(() =>
  SelectAccountParams.extend({
    // The web client moves running sessions in its own window; older hosts strip this.
    movesRunningSessions: z.literal(true).optional(),
    // The switching client's own choice for the host's running terminals; older hosts strip this.
    runningSessions: z.enum(['ask', 'restart', 'keep']).optional(),
    // Answers the Ask an earlier switch to this account left open; never switches accounts itself.
    answersAsk: z.literal(true).optional(),
    // Identifies the Ask being answered so an older toast cannot stop a later switch's sessions.
    answersAskId: z.string().min(1).optional()
  })
)

export const SelectClaudeAccountForTargetParams = lazyZodSchema(() =>
  SelectClaudeAccountParams.extend({ target: AccountSelectionTarget })
)

export const SelectCodexAccountForTargetParams = lazyZodSchema(() =>
  SelectAccountParams.extend({ target: AccountSelectionTarget })
)

export const RemoveAccountParams = lazyZodSchema(() =>
  z.object({
    accountId: z.string().min(1, 'Missing accountId')
  })
)

// Blank clears the name; the service enforces the length limit with a readable error.
export const RenameAccountParams = lazyZodSchema(() =>
  z.object({
    accountId: z.string().min(1, 'Missing accountId'),
    displayName: z.string().nullable()
  })
)

export const CodexResetExpectedScope = lazyZodSchema(() =>
  z
    .object({
      target: CodexResetTarget,
      accountId: z.string().min(1, 'Missing accountId').max(512),
      accountRevision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      offerRevision: z.string().startsWith('v1:', 'Invalid offerRevision').max(4_096)
    })
    .strict()
)

export const ConsumeCodexResetCreditParams = lazyZodSchema(() =>
  z
    .object({
      // Retries share a host-ledger attempt so the same offer/account never spends a credit twice.
      idempotencyKey: z.uuid('Invalid idempotencyKey'),
      expectedScope: CodexResetExpectedScope
    })
    .strict()
)

export const AddClaudeFromConfigDirParams = lazyZodSchema(() =>
  z.object({
    configDir: z.string().min(1, 'Missing configDir'),
    runtime: z.enum(['host', 'wsl']).optional(),
    wslDistro: z.string().nullish(),
    previousLegacyCredentialsSha256: z
      .string()
      .regex(/^[a-f0-9]{64}$/, 'Invalid legacy credential digest')
      .nullable()
      .optional()
  })
)

export const AddCodexFromHomeParams = lazyZodSchema(() =>
  z.object({
    sourceHome: z.string().min(1, 'Missing sourceHome'),
    runtime: z.enum(['host', 'wsl']).optional(),
    wslDistro: z.string().nullish()
  })
)

// Account list opts out: forced usage refresh bypasses throttle/Retry-After and costs a serial round trip per account.
export const ListAccountsParams = lazyZodSchema(() =>
  z.object({
    refreshUsage: z.boolean().default(true),
    // Older hosts strip this and skip the refresh, which matches their prior behavior.
    refreshStaleUsage: z.boolean().optional()
  })
)

export const AccountsUnsubscribeParams = lazyZodSchema(() =>
  z.object({
    subscriptionId: z
      .unknown()
      .transform((value) => (typeof value === 'string' && value.length > 0 ? value : ''))
      .pipe(z.string().min(1, 'Missing subscriptionId'))
  })
)

const claudeSignInTarget = () => ({
  runtime: z.enum(['host', 'wsl']).optional(),
  wslDistro: z.string().nullish()
})

export const BeginClaudeSignInParams = lazyZodSchema(() =>
  z.object({ accountId: z.string().min(1).optional(), ...claudeSignInTarget() }).strict()
)

export const FinishClaudeSignInParams = lazyZodSchema(() =>
  z.object({ accountId: z.string().min(1), ...claudeSignInTarget() }).strict()
)

export const HostAccountSignInStartParams = lazyZodSchema(() =>
  z.object({
    provider: z.enum(['claude', 'codex']),
    /** Re-authenticates this saved account instead of adding one; send only to hosts with the reauth capability. */
    accountId: z.string().min(1).max(128).optional()
  })
)

export const HostAccountSignInWaitParams = lazyZodSchema(() =>
  z.object({
    flowId: z.string().min(1).max(64),
    afterRevision: z.number().int().nonnegative().default(0)
  })
)

export const HostAccountSignInFlowParams = lazyZodSchema(() =>
  z.object({ flowId: z.string().min(1).max(64) })
)

export const HostAccountSignInCodeParams = lazyZodSchema(() =>
  HostAccountSignInFlowParams.extend({
    code: z
      .string()
      .trim()
      .min(1, 'Paste the code from the sign-in page.')
      .max(4_096)
      // Why: the code becomes one line on the login's stdin; a newline inside it would answer twice.
      .regex(/^[^\s\p{Cc}]+$/u, 'That code has spaces or line breaks in it. Copy it again.')
  })
)

export * from './accounts-login-params'
