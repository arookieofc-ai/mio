import { z } from 'zod'
import { lazyZodExtender, lazyZodObject } from '../../schema/lazy-zod-schema'
import { requiredString } from '../rpc-param-primitives'

/** A managed Mio server on this host, by environment name or id. */
export const ManagedServerSelector = lazyZodObject(() => ({
  selector: requiredString('Missing required --environment')
}))

const extendManagedServerSelector = lazyZodExtender(() => ManagedServerSelector)

export const ManagedServerRecover = extendManagedServerSelector(() => ({
  // Restores the prelaunch snapshot over state a rejected build changed.
  acceptChangedState: z.boolean().optional()
}))

export const ManagedServerUpdate = extendManagedServerSelector(() => ({
  // Restarts over live terminals when the update would otherwise defer.
  force: z.boolean().optional(),
  // With force: the confirmed `--yes` that terminals miod runs itself end when they cannot be counted.
  endInProcessTerminals: z.boolean().optional()
}))
