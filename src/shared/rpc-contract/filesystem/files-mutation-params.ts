import { z } from 'zod'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { FileOpen, WorktreeSelector } from './files-target-params'
import { requiredString } from '../rpc-param-primitives'

export const RUNTIME_FILE_BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/

export function isValidRuntimeFileBase64(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length % 4 !== 1 &&
    (!value.includes('=') || value.length % 4 === 0) &&
    RUNTIME_FILE_BASE64_PATTERN.test(value)
  )
}

export const FileMutationOpen = lazyZodSchema(() =>
  FileOpen.extend({
    expectedExecutionHostId: z.string().min(1).optional(),
    expectedSshTargetId: z.string().min(1).optional(),
    expectedSshConnectionGeneration: z.number().int().nonnegative().optional()
  })
)

const extendFileMutationOpen = lazyZodExtender(() => FileMutationOpen)

// Reject missing/non-string content instead of coercing to empty and truncating the file; explicit empty remains valid.
export const FileWrite = extendFileMutationOpen(() => ({
  content: z
    .unknown()
    .refine((v): v is string => typeof v === 'string', { message: 'Missing file content' })
}))

export const FileFormatText = extendFileMutationOpen(() => ({
  content: z.string().max(2 * 1024 * 1024)
}))

// Why a separate method: a host too old to honor the precondition answers method_not_found
// instead of silently dropping the field and writing over newer disk content.
export const FileWriteDiskPreconditionParam = lazyZodObject(() => ({
  expectedSignature: z.string().min(1).max(64),
  allowMissing: z.boolean().optional(),
  requireLosslessUtf8: z.boolean().optional()
}))

export const FileWriteIfUnchanged = lazyZodSchema(() =>
  FileWrite.extend({
    diskPrecondition: FileWriteDiskPreconditionParam
  })
)

export const FileWriteBase64 = extendFileMutationOpen(() => ({
  contentBase64: z
    .unknown()
    .refine((v): v is string => typeof v === 'string', { message: 'Missing file content' })
    // Buffer.from tolerates malformed base64 and may silently create empty or corrupt files.
    .refine(isValidRuntimeFileBase64, 'File content must be base64')
}))

export const FileWriteBase64Chunk = lazyZodSchema(() =>
  FileWriteBase64.extend({
    append: z.boolean().optional()
  })
)

const extendWorktreeSelector = lazyZodExtender(() => WorktreeSelector)

export const FileRename = extendWorktreeSelector(() => ({
  expectedExecutionHostId: z.string().min(1).optional(),
  expectedSshTargetId: z.string().min(1).optional(),
  expectedSshConnectionGeneration: z.number().int().nonnegative().optional(),
  oldRelativePath: requiredString('Missing source path'),
  newRelativePath: requiredString('Missing destination path')
}))

export const FileCopy = extendWorktreeSelector(() => ({
  expectedExecutionHostId: z.string().min(1).optional(),
  expectedSshTargetId: z.string().min(1).optional(),
  expectedSshConnectionGeneration: z.number().int().nonnegative().optional(),
  sourceRelativePath: requiredString('Missing source path'),
  destinationRelativePath: requiredString('Missing destination path')
}))

export const FileCommitUpload = extendWorktreeSelector(() => ({
  expectedExecutionHostId: z.string().min(1).optional(),
  expectedSshTargetId: z.string().min(1).optional(),
  expectedSshConnectionGeneration: z.number().int().nonnegative().optional(),
  tempRelativePath: requiredString('Missing temporary path'),
  finalRelativePath: requiredString('Missing final path')
}))

export const FileReplaceWithUpload = lazyZodSchema(() =>
  FileCommitUpload.extend({
    bytesPrecondition: z.object({
      expectedSha256: z
        .string()
        .regex(/^[0-9a-f]{64}$/)
        .optional(),
      allowMissing: z.boolean().optional()
    })
  })
)

export const FileCopyEntry = lazyZodSchema(() =>
  FileCopy.extend({
    expectedExecutionHostId: z.string().min(1),
    expectedRoot: z.string().min(1),
    sourceKind: z.enum(['file', 'directory'])
  })
)

export const FileDelete = extendFileMutationOpen(() => ({
  recursive: z.boolean().optional()
}))
