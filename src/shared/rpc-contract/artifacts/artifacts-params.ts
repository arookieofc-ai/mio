import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import {
  ARTIFACT_MAX_CONTENT_BYTES,
  ARTIFACT_MAX_REQUEST_BYTES,
  artifactContentByteLength,
  artifactWriteRequestByteLength
} from '../../artifacts/artifacts'

export const CloudOptions = {
  apiUrl: lazyZodSchema(() => z.string().max(2_048).optional()),
  authToken: lazyZodSchema(() => z.string().max(16_384).optional())
}

export const ListOptions = lazyZodObject(() => ({
  ...CloudOptions,
  cursor: z.string().min(1).max(2_048).optional()
}))

export const SourceRequest = lazyZodObject(() => ({
  sourceKey: z.string().min(1).max(32_768),
  ...CloudOptions
}))

export const WriteRequest = lazyZodSchema(() =>
  z
    .object({
      sourceKey: z.string().min(1).max(32_768),
      content: z
        .string()
        .min(1)
        .max(ARTIFACT_MAX_CONTENT_BYTES)
        .refine((content) => artifactContentByteLength(content) <= ARTIFACT_MAX_CONTENT_BYTES, {
          message: 'Artifact content exceeds the 10 MiB limit.'
        }),
      contentType: z.enum(['text/html', 'text/markdown']),
      fileName: z.string().min(1).max(512),
      title: z.string().max(512).optional(),
      ...CloudOptions
    })
    .refine((request) => artifactWriteRequestByteLength(request) <= ARTIFACT_MAX_REQUEST_BYTES, {
      message: 'Artifact request exceeds the supported size.'
    })
)

export const ArtifactsDeleteParams = lazyZodObject(() => ({
  id: z.string().min(1),
  ...CloudOptions
}))
