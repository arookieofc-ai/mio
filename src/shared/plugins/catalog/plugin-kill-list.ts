import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { isQualifiedPluginKey } from '../manifest/plugin-manifest'

const advisoryUrlSchema = lazyZodSchema(() =>
  z
    .string()
    .url()
    .max(2_048)
    .refine((value) => new URL(value).protocol === 'https:', 'advisory URL must use HTTPS')
)

// Why strip, not strict: old clients must keep revoking when a later list adds a field. Ignoring a
// narrowing field over-kills, which is the safe direction. Builds before this parse the list
// strictly, so `kill-list.json` v1 gains no fields while they are supported: publish new data in a
// new file instead.
export const pluginKillListEntrySchema = lazyZodObject(() => ({
  pluginKey: z.string().refine(isQualifiedPluginKey, 'invalid qualified plugin key'),
  reason: z.string().min(1).max(1_024),
  advisoryUrl: advisoryUrlSchema.optional()
}))

export type PluginKillListEntry = z.infer<typeof pluginKillListEntrySchema>
export type PluginBlockNotice = Pick<PluginKillListEntry, 'reason' | 'advisoryUrl'> & {
  team?: true
}
