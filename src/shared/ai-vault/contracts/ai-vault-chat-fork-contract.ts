import { z } from 'zod'
import { lazyZodObject } from '../../schema/lazy-zod-schema'
import { AI_VAULT_AGENTS } from './ai-vault-types'

export const AiVaultChatForkSourceSchema = lazyZodObject(() => ({
  agent: z.enum(AI_VAULT_AGENTS),
  sourceAgent: z.enum(AI_VAULT_AGENTS),
  sessionId: z.string().min(1),
  filePath: z.string(),
  cwd: z.string().min(1).nullable(),
  codexHome: z.string().min(1).nullable(),
  executionHostPlatform: z.enum([
    'aix',
    'android',
    'darwin',
    'freebsd',
    'haiku',
    'linux',
    'openbsd',
    'sunos',
    'win32',
    'cygwin',
    'netbsd'
  ])
}))
