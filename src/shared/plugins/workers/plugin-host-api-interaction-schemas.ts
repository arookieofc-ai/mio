// Params/result schemas of the interactive host methods: terminal writes, notifications,
// shell.openExternal and files.saveAs, which a frame's click or key press activates.
import { z } from 'zod'
import { lazyStrictZodObject, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { PLUGIN_TERMINAL_ID_MAX_LENGTH } from './plugin-host-api-workspace-context'
export const PANEL_ACTION_TEXT_MAX_LENGTH = 4096
export const PLUGIN_EXTERNAL_URL_MAX_LENGTH = 8192
export const PLUGIN_EXTERNAL_URL_PROTOCOLS: readonly string[] = ['http:', 'https:', 'mailto:']
export const PLUGIN_SAVE_AS_MAX_BYTES = 64 * 1024 * 1024

export function isPluginExternalUrl(url: string): boolean {
  try {
    return PLUGIN_EXTERNAL_URL_PROTOCOLS.includes(new URL(url).protocol)
  } catch {
    return false
  }
}

export const workspaceReadContextParams = lazyZodSchema(() => z.strictObject({}).optional())

export const terminalSendTextParams = lazyStrictZodObject(() => ({
  /** Explicit target prevents delayed writes following focus changes into another pane. */
  terminalId: z.string().min(1).max(PLUGIN_TERMINAL_ID_MAX_LENGTH),
  text: z.string().min(1).max(PANEL_ACTION_TEXT_MAX_LENGTH),
  enter: z.boolean().default(false)
}))
export const terminalSendTextResult = lazyZodObject(() => ({ accepted: z.boolean() }))

export const notificationsShowParams = lazyStrictZodObject(() => ({
  title: z.string().min(1).max(120),
  body: z.string().max(1000).optional()
}))
export const notificationsShowResult = lazyZodObject(() => ({ delivered: z.boolean() }))

export const shellOpenExternalParams = lazyStrictZodObject(() => ({
  url: z
    .string()
    .min(1)
    .max(PLUGIN_EXTERNAL_URL_MAX_LENGTH)
    .refine(isPluginExternalUrl, 'url must be an http:, https: or mailto: URL')
}))
/** `reason`, when not opened: the person said no, or nobody could be asked (Mio's window hidden). */
export const shellOpenExternalResult = lazyZodObject(() => ({
  opened: z.boolean(),
  reason: z.enum(['cancelled', 'consent-unavailable']).optional()
}))

const saveAsDataSchema = lazyZodSchema(() =>
  z.union([
    z.string().max(PLUGIN_SAVE_AS_MAX_BYTES),
    // Why Uint8Array too: IPC between Mio's own processes may hand bytes over as a view.
    z
      .custom<ArrayBuffer | Uint8Array>(
        (value) => value instanceof ArrayBuffer || value instanceof Uint8Array,
        'data must be a string or ArrayBuffer'
      )
      .refine((value) => value.byteLength <= PLUGIN_SAVE_AS_MAX_BYTES, 'data exceeds 64 MiB')
      // Names the type in the generated reference, which otherwise prints unrepresentable as JSON.
      .meta({ type: 'ArrayBuffer' })
  ])
)
export const filesSaveAsParams = lazyStrictZodObject(() => ({
  suggestedName: z.string().min(1).max(255).optional(),
  mimeType: z.string().min(1).max(255).optional(),
  data: saveAsDataSchema
}))
/** The chosen path never reaches the plugin; a cancelled dialog is a result, not an error. */
export const filesSaveAsResult = lazyZodObject(() => ({ status: z.enum(['saved', 'cancelled']) }))
