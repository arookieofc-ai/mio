import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { OptionalBoolean, OptionalString, requiredString } from '../rpc-param-primitives'
import { ORCHESTRATION_RUN_PAGE_LIMIT } from '../../orchestration/orchestration-run-pagination'

export const RunCreateParams = lazyZodObject(() => ({
  objective: requiredString('Missing --objective'),
  from: requiredString('Missing coordinator terminal')
}))

export const RunUseParams = lazyZodObject(() => ({
  id: requiredString('Missing --id'),
  from: requiredString('Missing coordinator terminal'),
  takeoverLegacy: OptionalBoolean
}))

export const RunCurrentParams = lazyZodObject(() => ({
  from: requiredString('Missing coordinator terminal')
}))

export const RunListParams = lazyZodObject(() => ({
  limit: z.number().int().min(1).max(ORCHESTRATION_RUN_PAGE_LIMIT).optional(),
  cursor: z.string().min(1).optional()
}))

export const RunShowParams = lazyZodObject(() => ({
  id: requiredString('Missing --id'),
  from: OptionalString,
  // Lists removed work 200 entries per page; older hosts strip both and return no removedWork.
  removed: OptionalBoolean,
  cursor: z.string().min(1).optional()
}))
