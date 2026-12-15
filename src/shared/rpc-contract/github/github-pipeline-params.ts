import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { z } from 'zod'
import { requiredString } from '../rpc-param-primitives'
import {
  Identifier,
  SessionId
} from '../structured-agent-session/structured-agent-session-identifiers'

export const ReadPipelineAgentResult = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({
      kind: z.literal('structured'),
      sessionId: SessionId,
      messageId: Identifier('Missing message id')
    }),
    z.object({ kind: z.literal('terminal'), terminal: requiredString('Missing terminal handle') })
  ])
)
export type ReadPipelineAgentResult = z.infer<typeof ReadPipelineAgentResult>

export type PipelineAgentResult =
  | { state: 'running' }
  | { state: 'completed' | 'failed'; output: string }

export const GetPipelineConfig = lazyZodSchema(() =>
  z.object({
    workspaceRoot: requiredString('Missing workspaceRoot')
  })
)
export type GetPipelineConfig = z.infer<typeof GetPipelineConfig>

export const RunPipelineCheckGate = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    base: z.string().optional()
  })
)
export type RunPipelineCheckGate = z.infer<typeof RunPipelineCheckGate>

export const RunPipelineReview = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    mode: z.enum(['delegate', 'native']).optional(),
    base: z.string().optional()
  })
)
export type RunPipelineReview = z.infer<typeof RunPipelineReview>

export const RunPipelineCiWatch = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    prNumber: z.number().int().positive().optional(),
    runId: z.number().int().positive().optional()
  })
)
export type RunPipelineCiWatch = z.infer<typeof RunPipelineCiWatch>

export const RunPipelineMerge = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    prNumber: z.number().int().positive(),
    method: z.enum(['squash', 'merge', 'rebase']).optional(),
    confirmedByHuman: z.boolean().optional()
  })
)
export type RunPipelineMerge = z.infer<typeof RunPipelineMerge>

export const ListPipelineIntentLedger = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir')
  })
)
export type ListPipelineIntentLedger = z.infer<typeof ListPipelineIntentLedger>

export const AddPipelineIntentEntry = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    decision: requiredString('Missing decision'),
    why: requiredString('Missing why'),
    paths: z.array(z.string()).optional()
  })
)
export type AddPipelineIntentEntry = z.infer<typeof AddPipelineIntentEntry>

export const DeletePipelineIntentEntry = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    id: requiredString('Missing entry id')
  })
)
export type DeletePipelineIntentEntry = z.infer<typeof DeletePipelineIntentEntry>

export const ExportPipelineIntentLedger = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir')
  })
)
export type ExportPipelineIntentLedger = z.infer<typeof ExportPipelineIntentLedger>

export const RunParallelMergePreflight = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir'),
    branches: z.array(z.string().min(1)).max(8).optional(),
    ownedPathClaims: z
      .array(
        z.object({
          workerId: requiredString('Missing workerId'),
          paths: z.array(z.string())
        })
      )
      .max(16)
      .optional()
  })
)
export type RunParallelMergePreflight = z.infer<typeof RunParallelMergePreflight>

export const RunFactoryReflect = lazyZodSchema(() =>
  z.object({
    workdir: requiredString('Missing workdir')
  })
)
export type RunFactoryReflect = z.infer<typeof RunFactoryReflect>
