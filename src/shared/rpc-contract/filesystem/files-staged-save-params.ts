import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { STAGED_FILE_SAVE_LIMITS } from '../../file-write/staged-file-save'
import {
  FileMutationOpen,
  FileWriteDiskPreconditionParam,
  isValidRuntimeFileBase64
} from './files-mutation-params'

const SaveId = lazyZodSchema(() => z.string().uuid())

export const FileSaveBegin = lazyZodSchema(() =>
  FileMutationOpen.extend({
    totalBytes: z.number().int().nonnegative().max(STAGED_FILE_SAVE_LIMITS.maxBytesPerSave)
  })
)

export const FileSaveChunk = lazyZodObject(() => ({
  saveId: SaveId,
  offset: z.number().int().nonnegative(),
  contentBase64: z
    .unknown()
    .refine((v): v is string => typeof v === 'string', { message: 'Missing file content' })
    .refine(isValidRuntimeFileBase64, 'File content must be base64')
}))

export const FileSaveCommit = lazyZodObject(() => ({
  saveId: SaveId,
  diskPrecondition: FileWriteDiskPreconditionParam.optional()
}))

export const FileSaveAbort = lazyZodObject(() => ({ saveId: SaveId }))

export const FileUploadCommit = lazyZodObject(() => ({ saveId: SaveId }))
