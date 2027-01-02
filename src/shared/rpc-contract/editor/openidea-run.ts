import type {
  ProjectCoverageFile,
  ProjectCoverageSource,
  ProjectCoverageSummary
} from './openidea-coverage'
import type { WorkspaceDebugPreset } from './openidea-debug'
import { z } from 'zod'
import { lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'
import { WorktreeSelector } from '../filesystem/files-target-params'

export const OpenIdeaSourceTest = lazyZodObject(() => ({
  relativePath: z.string().min(1).max(32768),
  line: z.number().int().positive().max(1_000_000),
  name: z.string().min(1).max(512)
}))
export type OpenIdeaSourceTest = z.infer<typeof OpenIdeaSourceTest>

export const OpenIdeaRunParams = lazyZodSchema(() => {
  const handle = z.uuid()
  return WorktreeSelector.extend({
    operation: z.discriminatedUnion('kind', [
      z.object({ kind: z.literal('catalog') }),
      z.object({
        kind: z.literal('debugPresets'),
        activeFile: z.string().min(1).max(32768),
        taskProtocol: z.literal(1).optional()
      }),
      z.object({
        kind: z.literal('start'),
        handle,
        configId: z.string().min(1).max(4096),
        activeFile: z.string().min(1).max(32768).optional(),
        revision: z.string().length(64)
      }),
      z.object({
        kind: z.literal('startCoverage'),
        handle,
        configId: z.string().min(1).max(4096),
        revision: z.string().length(64)
      }),
      z.object({
        kind: z.literal('importCoverage'),
        handle,
        report: z.object({
          relativePath: z.string().trim().min(1).max(4096),
          sourcePrefix: z.string().trim().min(1).max(4096).optional(),
          commit: z
            .string()
            .trim()
            .regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/iu)
            .optional()
        })
      }),
      z.object({
        kind: z.literal('coverageFiles'),
        handle,
        offset: z.number().int().nonnegative().max(1000)
      }),
      z.object({
        kind: z.literal('coverageSource'),
        handle,
        relativePath: z.string().min(1).max(32768)
      }),
      z.object({ kind: z.literal('startTest'), handle, test: OpenIdeaSourceTest }),
      z.object({ kind: z.literal('rerunFailed'), handle, previousHandle: handle }),
      z.object({
        kind: z.literal('read'),
        handle,
        offset: z.number().int().nonnegative(),
        revision: z.string().max(100).optional()
      }),
      z.object({ kind: z.literal('stop'), handle }),
      z.object({ kind: z.literal('source'), handle, index: z.number().int().nonnegative() })
    ])
  })
})
export const OpenIdeaTrustRunProject = lazyZodSchema(() =>
  WorktreeSelector.extend({ expectedRoot: z.string().min(1) })
)

export type OpenIdeaRunOperation = z.infer<typeof OpenIdeaRunParams>['operation']
export type ProjectRunConfig = {
  id: string
  name: string
  isTest: boolean
  revision: string
  canCollectCoverage?: boolean
}
export type ProjectRunSummary = {
  handle: string
  name: string
  importedCoverage?: boolean
  startedAt: number
  state: 'starting' | 'running' | 'stopping' | 'collecting' | 'finished' | 'stopped' | 'error'
}
export type ProjectTestCase = {
  index: number
  className: string
  name: string
  status: 'passed' | 'failed' | 'skipped'
  durationMs: number | null
  detail: string
  hasSource?: boolean
}
export type ProjectRunSnapshot = ProjectRunSummary & {
  revision: string
  exitCode: number | null
  error: string
  output: string
  debugReady?: boolean
  taskProblemCount?: number
  outputEnd?: number
  omitted: boolean
  tests: ProjectTestCase[]
  total: number
  failed: number
  canRerunFailed?: boolean
  coverage?: ProjectCoverageSummary
  coverageError?: string
  offset: number
}
export type OpenIdeaRunResult =
  | {
      kind: 'restricted'
      root: string
      coverageImportProtocol?: 1
      coverageReports?: ProjectRunSummary[]
    }
  | {
      kind: 'catalog'
      configs: ProjectRunConfig[]
      runs: ProjectRunSummary[]
      sourceTestProtocol?: 1
      javascriptSourceTestProtocol?: 1
      coverageProtocol?: 1
      coverageImportProtocol?: 1
    }
  | { kind: 'debugPresets'; presets: WorkspaceDebugPreset[] }
  | { kind: 'coverageFiles'; files: ProjectCoverageFile[] }
  | { kind: 'coverageSource'; source: ProjectCoverageSource | null }
  | { kind: 'unchanged' }
  | { kind: 'run'; run: ProjectRunSnapshot }
  | { kind: 'source'; location: { relativePath: string; line: number; column: number } | null }
