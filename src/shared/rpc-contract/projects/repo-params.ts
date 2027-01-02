import { WorkspaceHookSettingsSchema } from '../../workspace-setup/hooks/workspace-hook-settings-schema'
import { z } from 'zod'
import { lazyZodExtender, lazyZodObject, lazyZodSchema } from '../../schema/lazy-zod-schema'

// Opt-in: a caller holding afterSnapshotId's repos gets `unchanged`; older hosts take no params and ignore it.
export const RepoList = lazyZodObject(() => ({
  afterSnapshotId: z.string().min(1).max(128).nullable().optional()
}))
import {
  OptionalBoolean,
  OptionalFiniteNumber,
  OptionalString,
  requiredString
} from '../rpc-param-primitives'
import { createRepoUpdateSchema } from './repo-update-params'
import { RepoSelector, RepoShow } from '../github/github-repo-target-params'

export const RepoPath = lazyZodObject(() => ({
  path: requiredString('Missing repo path'),
  kind: z.enum(['git', 'folder']).optional(),
  displayName: OptionalString
}))

export const RepoCreate = lazyZodObject(() => ({
  parentPath: requiredString('Missing parent path'),
  name: requiredString('Missing repo name'),
  kind: z.enum(['git', 'folder']).optional()
}))

export const RepoClone = lazyZodObject(() => ({
  url: requiredString('Missing clone URL'),
  destination: requiredString('Missing clone destination'),
  folderName: z.string().optional()
}))

export const RepoCloneCancel = lazyZodObject(() => ({ operationId: z.uuid() }))
export const RepoCloneCancellable = lazyZodSchema(() => RepoClone.extend(RepoCloneCancel.shape))

export const RepoSetBaseRef = lazyZodObject(() => ({
  repo: requiredString('Missing repo selector'),
  // A padded ref never resolves, so create would silently fall back to the default branch.
  ref: requiredString('Missing base ref').pipe(z.string().trim().min(1, 'Missing base ref'))
}))

export const RepoUpdate = createRepoUpdateSchema(RepoSelector.shape)

/** `repo.setHidden`: sidebar-only; `repoHostId` picks one host's copy of a repo id set up on several. */
export const RepoSetHidden = lazyZodSchema(() =>
  RepoShow.extend({
    hidden: z.boolean()
  })
)

// Older hosts strip this and read the project checkout, as before.
const SetupHooksCreateSourceParam = lazyZodSchema(() =>
  z
    .union([
      z.object({ kind: z.literal('base'), baseBranch: z.string().optional() }),
      z.object({
        kind: z.literal('branch'),
        ref: z.string().min(1),
        baseBranch: z.string().optional()
      })
    ])
    .optional()
)

const extendRepoSelector = lazyZodExtender(() => RepoSelector)

/** See `repoHooksCheckIsBackground`: only `wakeWslDistro` may open a stopped WSL distro (E9). */
export const RepoHooksCheck = extendRepoSelector(() => ({
  background: z.boolean().optional(),
  wakeWslDistro: OptionalBoolean,
  createSource: SetupHooksCreateSourceParam
}))

/** `repo.hooks`: `createSource` reports the setup a create from that ref would run. */
export const RepoHooksRead = extendRepoSelector(() => ({
  createSource: SetupHooksCreateSourceParam
}))

export const RepoSearchRefs = lazyZodObject(() => ({
  namespace: z.literal('remote').optional(),
  repo: requiredString('Missing repo selector'),
  query: z
    .unknown()
    .transform((v) => (typeof v === 'string' ? v : undefined))
    .pipe(z.string({ message: 'Missing query' })),
  limit: OptionalFiniteNumber
}))

export const RepoReorder = lazyZodObject(() => ({
  orderedIds: z.array(z.string())
}))

export const ProjectGroupCreate = lazyZodObject(() => ({
  name: requiredString('Missing group name'),
  parentPath: OptionalString,
  connectionId: OptionalString.nullable().optional(),
  parentGroupId: OptionalString.nullable().optional(),
  createdFrom: z.enum(['manual', 'folder-scan', 'migration']).optional()
}))

export const ProjectGroupUpdate = lazyZodObject(() => ({
  groupId: requiredString('Missing group id'),
  updates: z.object({
    hookSettings: WorkspaceHookSettingsSchema.optional(),
    name: OptionalString,
    isCollapsed: z.boolean().optional(),
    tabOrder: OptionalFiniteNumber,
    rootProjectOrder: z.number().finite().nullable().optional(),
    color: OptionalString.nullable().optional()
  })
}))

export const ProjectGroupSelector = lazyZodObject(() => ({
  groupId: requiredString('Missing group id')
}))

export const ProjectGroupHooksCheck = lazyZodSchema(() =>
  ProjectGroupSelector.extend({
    background: z.boolean().optional()
  })
)

export const ProjectGroupUpdateMany = lazyZodObject(() => ({
  mutations: z.array(ProjectGroupUpdate)
}))

// Why `connectionId` is optional: older clients omit it, and older hosts strip it (bare selector).
export const ProjectGroupMoveProject = lazyZodObject(() => ({
  repo: requiredString('Missing repo selector'),
  groupId: OptionalString.nullable(),
  order: OptionalFiniteNumber,
  connectionId: z.string().nullable().optional()
}))

export const ProjectGroupScanNested = lazyZodObject(() => ({
  path: requiredString('Missing folder path')
}))

export const ProjectGroupImportNested = lazyZodSchema(() =>
  z.discriminatedUnion('mode', [
    z.object({
      parentPath: requiredString('Missing parent path'),
      groupName: z.string().optional().default(''),
      projectPaths: z.array(z.string()),
      mode: z.literal('group')
    }),
    z.object({
      parentPath: requiredString('Missing parent path'),
      // Blank group names use the scanned folder basename; separate imports share the payload but create no group.
      groupName: z.string().optional().default(''),
      projectPaths: z.array(z.string()),
      mode: z.literal('separate')
    })
  ])
)

/** `wakeWslDistro`: the user saving their own edit, which may start a stopped WSL distro; older hosts drop it. */
export const RepoIssueCommandWrite = extendRepoSelector(() => ({
  content: z.string(),
  wakeWslDistro: OptionalBoolean
}))

export const RepoSparsePresetSave = extendRepoSelector(() => ({
  id: OptionalString,
  name: requiredString('Missing preset name'),
  directories: z.array(z.string())
}))

export const RepoSparsePresetRemove = extendRepoSelector(() => ({
  presetId: requiredString('Missing preset id')
}))
