import * as z from 'zod'
import type { ExecutionHostId } from '../../execution-host/execution-host'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { OptionalBoolean } from '../rpc-param-primitives'

export const EnvironmentPruneParams = lazyZodObject(() => ({
  dryRun: OptionalBoolean,
  /** Clean just this environment, right after `environment rm` removed it. */
  environmentId: z.string().min(1).optional()
}))

export type PrunedRuntimeEnvironment = {
  hostId: ExecutionHostId
  environmentId: string
}

export type EnvironmentPruneResult = {
  dryRun: boolean
  /** The saved-environment registry was unreadable, so nothing was cleaned. */
  unverifiable: boolean
  pruned: PrunedRuntimeEnvironment[]
}
