import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

export const AgentStatusPaneKeyParams = lazyZodObject(() => ({
  paneKey: z.string().min(1).max(512)
}))

export const AgentStatusRetirePaneAuthorityParams = lazyZodObject(() => ({
  paneKey: z.string().min(1).max(512),
  retirementId: z.string().min(1).max(256).optional()
}))

export const AgentStatusDropByTabPrefixParams = lazyZodObject(() => ({
  tabId: z.string().min(1).max(512)
}))

export const AgentStatusCacheIdentitySchema = lazyZodObject(() => ({
  paneKey: z.string().min(1).max(512),
  receivedAt: z.number(),
  stateStartedAt: z.number()
}))

export const AgentStatusDropPersistedBatchParams = lazyZodObject(() => ({
  identities: z.array(AgentStatusCacheIdentitySchema).max(512)
}))

export const AgentStatusTransferPaneAuthorityParams = lazyZodObject(() => ({
  fromPaneKey: z.string().min(1).max(512),
  toPaneKey: z.string().min(1).max(512),
  ptyId: z.string().min(1).max(512).optional()
}))

export const AgentStatusInferInterruptParams = lazyZodObject(() => ({
  paneKey: z.string().min(1).max(512),
  baselineUpdatedAt: z.number(),
  baselineStateStartedAt: z.number(),
  baselinePrompt: z.string(),
  baselineAgentType: z.string().optional(),
  intent: z.enum(['plain-escape', 'ctrl-c']),
  inputCount: z.number().int().positive().optional()
}))

export const AgentStatusInferQuestionAnsweredParams = lazyZodObject(() => ({
  paneKey: z.string().min(1).max(512),
  baselineUpdatedAt: z.number(),
  baselineStateStartedAt: z.number(),
  baselinePrompt: z.string(),
  baselineAgentType: z.string().optional(),
  codexSkip: z.literal(true).optional()
}))

export const AgentStatusPublishListVerdictsParams = lazyZodSchema(() =>
  z.object({ update: z.unknown().nullable() })
)
