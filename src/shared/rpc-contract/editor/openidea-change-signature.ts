import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'

export const OpenIdeaChangeSignatureInput = lazyZodObject(() => ({
  modifier: z.enum(['public', 'protected', '', 'private']),
  returnType: z.string().trim().min(1).max(1024),
  methodName: z.string().trim().min(1).max(256),
  parameters: z
    .array(
      z.object({
        type: z.string().trim().min(1).max(1024),
        name: z.string().trim().min(1).max(256),
        defaultValue: z.string().trim().max(2048),
        originalIndex: z.number().int().min(-1).max(254)
      })
    )
    .max(255),
  delegate: z.boolean()
}))

export type OpenIdeaSignatureInput = z.infer<typeof OpenIdeaChangeSignatureInput>
export type OpenIdeaSignatureParameter = OpenIdeaSignatureInput['parameters'][number]
export type OpenIdeaMethodSignature = Omit<OpenIdeaSignatureInput, 'delegate'> & {
  throwsTypes: string[]
}
