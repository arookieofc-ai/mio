import * as z from 'zod'
import { deferredRpc } from '../transport/rpc/rpc-operation'
import { rpcResultVariant } from '../transport/rpc/rpc-operation-result-reader'

const AntigravityAccountStateSchema = z.looseObject({
  accounts: z.array(
    z.looseObject({
      id: z.string().min(1),
      email: z.string().nullable(),
      subject: z.string().nullable().optional()
    })
  ),
  activeAccountId: z.string().nullable(),
  // Older hosts omit `unread` and `restoresSelectionAtLaunch`.
  currentAccount: z
    .looseObject({ unread: z.literal(true).optional() })
    .nullable()
    .optional(),
  selectedAccountId: z.string().nullable(),
  restoresSelectionAtLaunch: z.literal(true).optional()
})

export type AntigravityAccountState = z.infer<typeof AntigravityAccountStateSchema>

export const ANTIGRAVITY_HOST_TARGET = { runtime: 'host' } as const

export const selectDataAccount = deferredRpc.requireResultOrThrowMessage({
  name: 'accounts.select-data',
  method: 'accounts.selectData',
  read: rpcResultVariant('selected', z.unknown())
})

export const removeDataAccount = deferredRpc.requireResultOrThrowMessage({
  name: 'accounts.remove-data',
  method: 'accounts.removeData',
  read: rpcResultVariant('removed', z.unknown())
})

export const listAntigravityAccounts = deferredRpc.requireResultOrThrowMessage({
  name: 'accounts.antigravity-list',
  method: 'accounts.antigravityList',
  read: rpcResultVariant('accounts', AntigravityAccountStateSchema)
})

export const selectAntigravityAccount = deferredRpc.requireResultOrThrowMessage({
  name: 'accounts.antigravity-select',
  method: 'accounts.antigravitySelect',
  read: rpcResultVariant('selected', AntigravityAccountStateSchema)
})
