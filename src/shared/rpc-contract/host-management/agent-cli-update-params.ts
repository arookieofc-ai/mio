import { z } from 'zod'
import { lazyStrictZodObject, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { AGENT_CLI_UPDATE_AGENTS } from '../../agent-launch/installation/agent-cli-update'

// Not strict, and unknown names are dropped, so a newer client's list never fails an older host.
export const AgentCliUpdateCheckParams = lazyZodObject(() => ({
  agents: z.array(z.string()).max(64).optional()
}))

export const AgentCliUpdateRunParams = lazyStrictZodObject(() => ({
  agent: z.enum(AGENT_CLI_UPDATE_AGENTS)
}))

const requestId = lazyZodSchema(() => z.string().trim().min(1).max(128))

export const AgentCliAutoRunParams = lazyStrictZodObject(() => ({
  agent: z.enum(AGENT_CLI_UPDATE_AGENTS),
  requestId,
  retryOfRequestId: requestId.optional(),
  targetVersion: z
    .string()
    .max(64)
    .regex(/^\d+\.\d+\.\d+$/)
}))
export type AutoRunRequest = z.infer<typeof AgentCliAutoRunParams>

export const AgentCliAutoUpdateAnswerParams = lazyStrictZodObject(() => ({
  mode: z.enum(['auto', 'remind'])
}))
