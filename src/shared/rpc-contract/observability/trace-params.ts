import { z } from 'zod'
import { TRACE_EVENT_KINDS } from '../../observability/trace-records'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { requiredString } from '../rpc-param-primitives'

const TraceEventKindSchema = z.enum(TRACE_EVENT_KINDS)

export const TraceShowParams = lazyZodSchema(() =>
  z.object({
    query: requiredString('Missing trace query (issue key, PR number/URL, or commit SHA)'),
    workdir: z.string().trim().min(1).optional(),
    repo: z.string().trim().min(1).optional()
  })
)
export type TraceShowParams = z.infer<typeof TraceShowParams>

export const TraceLogsParams = lazyZodSchema(() =>
  z.object({
    query: requiredString('Missing trace query (issue key, PR number/URL, or commit SHA)'),
    kind: TraceEventKindSchema.optional(),
    limit: z.number().int().min(1).max(200).optional(),
    beforeId: z.number().int().positive().optional(),
    workdir: z.string().trim().min(1).optional(),
    repo: z.string().trim().min(1).optional()
  })
)
export type TraceLogsParams = z.infer<typeof TraceLogsParams>

export const TraceListParams = lazyZodSchema(() =>
  z
    .object({
      limit: z.number().int().min(1).max(100).optional()
    })
    .optional()
)
export type TraceListParams = z.infer<typeof TraceListParams>
