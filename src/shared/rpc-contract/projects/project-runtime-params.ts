import { z } from 'zod'
import { MAX_EXPANSIONS, MAX_IMPACT_FILES } from '../../architecture/knowledge-graph-canvas'
import { isArchitecturePath } from '../../architecture/project-graph'
import {
  MAX_GRAPH_QUERY_LENGTH,
  MAX_GRAPH_QUESTION_LENGTH,
  MAX_GRAPH_RESULTS
} from '../../architecture/understand-anything-graph'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'
import { OptionalString, requiredString } from '../rpc-param-primitives'
import { WorktreeSelector } from '../filesystem/files-target-params'
import {
  LOCAL_EXECUTION_HOST_ID,
  normalizeExecutionHostId,
  parseExecutionHostId
} from '../../execution-host/execution-host'

export const AnalyzeArchitecture = lazyZodSchema(() =>
  WorktreeSelector.extend({
    agent: z.enum(['codex', 'claude']),
    language: z.enum(['zh', 'en']),
    subpath: OptionalString
  })
)

const GraphTarget = lazyZodSchema(() =>
  WorktreeSelector.extend({ scanRoot: z.string().min(1).max(4096).optional() })
)

export const KnowledgeGraphStatus = lazyZodSchema(() => {
  const id = z.string().min(1).max(1024)
  const file = z.array(z.string().refine(isArchitecturePath)).min(1).max(2)
  return GraphTarget.extend({
    domain: z.boolean().optional(),
    guideIndex: z.number().int().min(0).max(49_999).optional(),
    canvas: z
      .object({
        rootId: id.optional(),
        expanded: z.array(id).max(MAX_EXPANSIONS).optional(),
        files: z.array(file).max(MAX_IMPACT_FILES).optional()
      })
      .optional()
  })
})

export const KnowledgeGraphSearch = lazyZodSchema(() =>
  GraphTarget.extend({
    domain: z.boolean().optional(),
    query: z.string().max(MAX_GRAPH_QUERY_LENGTH).trim().min(1),
    limit: z.number().int().min(1).max(MAX_GRAPH_RESULTS).optional()
  })
)

export const KnowledgeGraphNode = lazyZodSchema(() =>
  KnowledgeGraphStatus.extend({
    nodeId: z.string().min(1).max(1024),
    offset: z.number().int().min(0).max(150_000).optional()
  })
)

export const KnowledgeGraphGenerate = lazyZodSchema(() =>
  GraphTarget.extend({
    agent: AnalyzeArchitecture.shape.agent,
    language: AnalyzeArchitecture.shape.language,
    domain: z.boolean().optional(),
    full: z.boolean().optional()
  })
)
export type UnderstandAnythingAgent = z.infer<typeof KnowledgeGraphGenerate>['agent']

export const KnowledgeGraphCancel = lazyZodSchema(() => GraphTarget.extend({ runId: z.uuid() }))

export const KnowledgeGraphAsk = lazyZodSchema(() =>
  KnowledgeGraphCancel.extend({
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    agent: AnalyzeArchitecture.shape.agent,
    language: AnalyzeArchitecture.shape.language,
    question: z.string().trim().min(1).max(MAX_GRAPH_QUESTION_LENGTH),
    nodeId: z.string().min(1).max(1024).optional()
  })
)

export const KnowledgeGraphCompare = lazyZodSchema(() =>
  GraphTarget.extend({
    digest: KnowledgeGraphAsk.shape.digest,
    save: z.boolean().optional(),
    offset: z.number().int().min(0).max(400_000).optional()
  })
)

export const KnowledgeGraphFreshness = lazyZodSchema(() =>
  GraphTarget.extend({
    commit: z.string().regex(/^[0-9a-f]{7,64}$/i),
    head: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i)
  })
)

export const ProjectProviderIdentity = lazyZodSchema(() =>
  z.object({
    provider: z.literal('github'),
    owner: requiredString('Missing project owner'),
    repo: requiredString('Missing project repository'),
    host: OptionalString
  })
)

// Client-minted runtime IDs address this machine, never a proxy. Persist local so clients share host identity
// and project/host deduplication works; readers project local back to each client’s own runtime ID.
// Legacy rows keep their existing stamps.
export const RequestedHostId = requiredString('Missing host ID').transform((value, ctx) => {
  const hostId = normalizeExecutionHostId(value)
  if (!hostId) {
    ctx.addIssue({ code: 'custom', message: 'Invalid host ID' })
    return z.NEVER
  }
  return parseExecutionHostId(hostId)?.kind === 'runtime' ? LOCAL_EXECUTION_HOST_ID : hostId
})

export const ProjectHostSetupExistingFolder = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    projectProviderIdentity: ProjectProviderIdentity.optional(),
    hostId: RequestedHostId,
    path: requiredString('Missing project path'),
    kind: z.enum(['git', 'folder']).optional(),
    displayName: OptionalString,
    setupMethod: z.enum(['imported-existing-folder', 'cloned']).optional()
  })
)

export const ProjectHostSetupClone = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    projectProviderIdentity: ProjectProviderIdentity.optional(),
    hostId: RequestedHostId,
    url: requiredString('Missing clone URL'),
    destination: requiredString('Missing clone destination'),
    folderName: OptionalString,
    displayName: OptionalString
  })
)

export const LocalWindowsRuntimePreference = lazyZodSchema(() =>
  z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('inherit-global') }),
    z.object({ kind: z.literal('windows-host') }),
    z.object({
      kind: z.literal('wsl'),
      distro: requiredString('Missing WSL distro'),
      git: z.literal('windows-host').optional()
    })
  ])
)

export const ProjectUpdate = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    updates: z.object({
      localWindowsRuntimePreference: LocalWindowsRuntimePreference.optional()
    })
  })
)

export const ProjectHostSetupCreate = lazyZodSchema(() =>
  z.object({
    projectId: requiredString('Missing project ID'),
    hostId: RequestedHostId,
    setupId: OptionalString,
    path: OptionalString,
    kind: z.enum(['git', 'folder']).optional(),
    displayName: OptionalString,
    worktreeBasePath: OptionalString,
    gitUsername: OptionalString,
    setupState: z.enum(['ready', 'not-set-up', 'setting-up', 'error', 'unsupported']).optional(),
    setupMethod: z.enum(['imported-existing-folder', 'cloned', 'provisioned']).optional()
  })
)

// Why `hostId` is optional: older clients omit it, and older hosts strip it (first match by id).
export const ProjectHostSetupUpdate = lazyZodSchema(() =>
  z.object({
    setupId: requiredString('Missing setup ID'),
    hostId: RequestedHostId.optional(),
    updates: z.object({
      displayName: OptionalString,
      path: OptionalString,
      worktreeBasePath: OptionalString,
      setupState: z.enum(['ready', 'not-set-up', 'setting-up', 'error', 'unsupported']).optional(),
      setupMethod: z
        .enum(['legacy-repo', 'imported-existing-folder', 'cloned', 'provisioned'])
        .optional(),
      gitUsername: OptionalString,
      kind: z.enum(['git', 'folder']).optional()
    })
  })
)

export const ProjectHostSetupDelete = lazyZodSchema(() =>
  z.object({
    setupId: requiredString('Missing setup ID'),
    hostId: RequestedHostId.optional(),
    force: z.boolean().optional()
  })
)
