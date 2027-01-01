import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { requiredString } from '../rpc-param-primitives'

export const WorkerDispatchParams = lazyZodObject(() => ({
  dispatch: requiredString('Missing --dispatch')
}))
