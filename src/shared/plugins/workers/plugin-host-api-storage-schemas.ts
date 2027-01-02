import { z } from 'zod'
import { lazyStrictZodObject, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

/** Params and results of the plugin-private storage, secrets and settings host methods. */

const RESERVED_STORAGE_KEYS = new Set(['__proto__', 'prototype', 'constructor'])
const storageKeySchema = lazyZodSchema(() =>
  z
    .string()
    .min(1)
    .max(256)
    .refine((key) => !RESERVED_STORAGE_KEYS.has(key), 'reserved storage key')
)
const pluginJsonValueSchema = lazyZodSchema(() => z.json())
export type PluginJsonValue = z.infer<typeof pluginJsonValueSchema>
/** Caps keep per-plugin storage an honest key-value store, not a database. */
export const PLUGIN_STORAGE_VALUE_MAX_BYTES = 256 * 1024
export const PLUGIN_STORAGE_TOTAL_MAX_BYTES = 5 * 1024 * 1024
export const PLUGIN_STORAGE_KEY_LIMIT = 1024

export const storageGetParams = lazyStrictZodObject(() => ({ key: storageKeySchema }))
export const storageGetResult = lazyZodObject(() => ({ value: pluginJsonValueSchema }))
export const storageSetParams = lazyStrictZodObject(() => ({
  key: storageKeySchema,
  value: pluginJsonValueSchema
}))
export const storageSetResult = lazyZodObject(() => ({ ok: z.literal(true) }))
export const storageDeleteParams = lazyStrictZodObject(() => ({ key: storageKeySchema }))
export const storageDeleteResult = lazyZodObject(() => ({ ok: z.literal(true) }))
export const storageKeysParams = lazyZodSchema(() => z.strictObject({}).optional())
export const storageKeysResult = lazyZodObject(() => ({
  keys: z.array(z.string()).max(PLUGIN_STORAGE_KEY_LIMIT)
}))

export const secretsGetParams = lazyStrictZodObject(() => ({ key: storageKeySchema }))
export const secretsGetResult = lazyZodObject(() => ({ value: z.string().nullable() }))
export const secretsSetParams = lazyStrictZodObject(() => ({
  key: storageKeySchema,
  value: z.string().max(64 * 1024)
}))
export const secretsSetResult = lazyZodObject(() => ({ ok: z.literal(true) }))
export const secretsDeleteParams = lazyStrictZodObject(() => ({ key: storageKeySchema }))
export const secretsDeleteResult = lazyZodObject(() => ({ ok: z.literal(true) }))
export const secretsProtectionParams = lazyZodSchema(() => z.strictObject({}).optional())
/** `os-keyring`: encrypted with an OS key store; `unavailable`: writes are refused. */
export const secretsProtectionResult = lazyZodObject(() => ({
  status: z.enum(['os-keyring', 'unavailable'])
}))

export const settingsGetParams = lazyZodSchema(() => z.strictObject({}).optional())
export const settingsGetResult = lazyZodObject(() => ({
  settings: z.record(z.string(), pluginJsonValueSchema)
}))
export const settingsSetParams = lazyStrictZodObject(() => ({
  key: storageKeySchema,
  value: pluginJsonValueSchema
}))
export const settingsSetResult = lazyZodObject(() => ({ ok: z.literal(true) }))
