import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalFiniteNumber, OptionalString, requiredString } from '../rpc-param-primitives'

export const RunParams = lazyZodObject(() => ({
  spec: requiredString('Missing --spec'),
  from: OptionalString,
  pollIntervalMs: OptionalFiniteNumber,
  maxConcurrent: OptionalFiniteNumber,
  worktree: OptionalString
}))

export const RunStopParams = lazyZodSchema(() => z.object({}))

export const GateCreateParams = lazyZodObject(() => ({
  task: requiredString('Missing --task'),
  question: requiredString('Missing --question'),
  options: OptionalString,
  from: OptionalString,
  run: OptionalString
}))

export const GateResolveParams = lazyZodObject(() => ({
  id: requiredString('Missing --id'),
  resolution: requiredString('Missing --resolution'),
  from: OptionalString,
  run: OptionalString
}))

export const GateListParams = lazyZodObject(() => ({
  task: OptionalString,
  status: z.enum(['pending', 'resolved', 'timeout']).optional(),
  from: OptionalString,
  run: OptionalString
}))
