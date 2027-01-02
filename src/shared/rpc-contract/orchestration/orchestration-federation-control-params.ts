import { z } from 'zod'
import { lazyZodExtender, lazyZodObject } from '../../schema/lazy-zod-schema'
import { OptionalFiniteNumber, requiredString } from '../rpc-param-primitives'
import { ORCHESTRATION_WORKER_READ_SOURCES } from '../../orchestration/workers/orchestration-worker-output'

export const FederationDispatchParams = lazyZodObject(() => ({
  dispatchId: requiredString('Missing Dispatch ID')
}))

const extendFederationDispatchParams = lazyZodExtender(() => FederationDispatchParams)

export const FederationReadParams = extendFederationDispatchParams(() => ({
  cursor: OptionalFiniteNumber,
  limit: OptionalFiniteNumber
}))

export const FederationOutputReadParams = extendFederationDispatchParams(() => ({
  cursor: z.union([z.number().int().nonnegative(), z.string().min(1).max(2_048)]).optional(),
  limit: OptionalFiniteNumber,
  source: z.enum(ORCHESTRATION_WORKER_READ_SOURCES).optional()
}))

export const FederationFleetSnapshotParams = lazyZodObject(() => ({
  dispatchIds: z.array(requiredString('Missing Dispatch ID')).min(1).max(100)
}))
