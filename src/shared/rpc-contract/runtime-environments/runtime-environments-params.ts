import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import {
  OptionalBoolean,
  OptionalFiniteNumber,
  OptionalPositiveInt,
  OptionalString,
  requiredString
} from '../rpc-param-primitives'
import type { RuntimeRpcResponse } from '../../remote-runtime/rpc/runtime-rpc-envelope'

const Selector = requiredString('selector')

export const RuntimeEnvironmentsSelectorParams = lazyZodObject(() => ({
  selector: Selector
}))

export const RuntimeEnvironmentsAddFromPairingCodeParams = lazyZodObject(() => ({
  name: requiredString('name'),
  pairingCode: requiredString('pairingCode')
}))

export const RuntimeEnvironmentsVerifyAndAddParams = lazyZodObject(() => ({
  name: requiredString('name'),
  pairingCode: requiredString('pairingCode'),
  allowLoopback: OptionalBoolean,
  allowReversePeer: OptionalBoolean
}))

export const RuntimeEnvironmentsSetReverseAccessParams = lazyZodObject(() => ({
  selector: Selector,
  allowReversePeer: z.boolean()
}))

export const RuntimeEnvironmentsRepairFromPairingCodeParams = lazyZodObject(() => ({
  selector: Selector,
  pairingCode: requiredString('pairingCode')
}))

export const RuntimeEnvironmentsConnectParams = lazyZodObject(() => ({
  selector: Selector,
  timeoutMs: OptionalPositiveInt
}))

export const RuntimeEnvironmentsGetStatusParams = lazyZodObject(() => ({
  selector: Selector,
  timeoutMs: OptionalPositiveInt,
  observeOnly: z.literal(true).optional(),
  force: z.literal(true).optional()
}))

export const RuntimeEnvironmentsCallParams = lazyZodObject(() => ({
  selector: Selector,
  method: requiredString('method'),
  params: z.unknown().optional(),
  timeoutMs: OptionalPositiveInt,
  responseTimeoutMs: OptionalPositiveInt,
  expectedEnvironmentPairingRevision: OptionalFiniteNumber,
  expectedEnvironmentRuntimeId: OptionalString,
  background: OptionalBoolean,
  wake: OptionalBoolean,
  personAsked: OptionalBoolean
}))

export const RuntimeEnvironmentsSubscribeParams = lazyZodObject(() => ({
  selector: Selector,
  method: requiredString('method'),
  params: z.unknown().optional(),
  timeoutMs: OptionalPositiveInt,
  expectedEnvironmentPairingRevision: OptionalFiniteNumber,
  expectedEnvironmentRuntimeId: OptionalString,
  background: OptionalBoolean,
  wake: OptionalBoolean,
  personAsked: OptionalBoolean
}))

export type RuntimeEnvironmentsSubscribeEvent =
  | { kind: 'ready' }
  | { kind: 'response'; response: RuntimeRpcResponse<unknown> }
  | { kind: 'binary'; base64: string }
  | { kind: 'error'; error: { code: string; message: string } }
  | { kind: 'close' }
