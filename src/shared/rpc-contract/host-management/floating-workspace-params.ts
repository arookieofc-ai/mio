import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const HostFloatingGetTerminalCwdParams = lazyZodObject(() => ({
  path: z.string().max(4096).optional(),
  requireTrusted: z.boolean().optional()
}))

export const HostFloatingResolveMarkdownDocumentParams = lazyZodObject(() => ({
  filePath: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => !value.includes('\0'), 'Invalid markdown file path'),
  directory: z
    .string()
    .max(4096)
    .refine((value) => !value.includes('\0'), 'Invalid markdown directory path')
    .optional()
}))

export const HostFloatingTrustDirectoryParams = lazyZodObject(() => ({
  dirPath: z
    .string()
    .min(1)
    .max(4096)
    .refine((value) => !value.includes('\0'), 'Invalid directory path')
}))
