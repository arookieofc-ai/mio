import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { requiredString } from '../rpc-param-primitives'

/** A checkout path on the host. The RPC never re-runs setup: that executes repo code. */
export const EnvironmentDoctorParams = lazyZodObject(() => ({
  path: requiredString('Missing required path')
}))
