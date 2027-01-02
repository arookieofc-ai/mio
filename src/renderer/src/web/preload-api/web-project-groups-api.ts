import type { PreloadApi } from '../../../../shared/desktop-api/api-types'
import type { NestedRepoScanResult } from '../../../../shared/project/groups/project-group-types'
import { callRuntimeResult } from '../runtime/client/web-runtime-calls'
import { callRuntimeResultField } from '../runtime/client/web-runtime-result-field'
import { noopUnsubscribe } from './web-storage'

/** Project groups are runtime-owned in Tauri; this keeps the renderer API Electron-compatible. */
export function createWebProjectGroupsApi(): NonNullable<Partial<PreloadApi>['projectGroups']> {
  return {
    list: () => callRuntimeResultField('groups', 'projectGroup.list'),
    create: (args) => callRuntimeResultField('group', 'projectGroup.create', args),
    update: (args) => callRuntimeResultField('group', 'projectGroup.update', args),
    delete: (args) => callRuntimeResult<boolean>('projectGroup.delete', args),
    moveProject: (args) =>
      callRuntimeResultField('repo', 'projectGroup.moveProject', {
        repo: args.projectId,
        groupId: args.groupId,
        order: args.order
      }),
    scanNested: (args) =>
      callRuntimeResult<NestedRepoScanResult>('projectGroup.scanNested', { path: args.path }),
    // The runtime scan is request/response based. Keep the Electron event surface harmless until
    // the runtime gains a progress stream for nested scans.
    cancelNestedScan: () => Promise.resolve(false),
    onNestedScanProgress: () => noopUnsubscribe,
    importNested: (args) =>
      callRuntimeResult('projectGroup.importNested', {
        parentPath: args.parentPath,
        groupName: args.groupName,
        projectPaths: args.projectPaths,
        mode: args.mode
      }),
    checkHooks: (args) =>
      callRuntimeResult('projectGroup.checkHooks', {
        groupId: args.groupId,
        ...(args.background !== undefined ? { background: args.background } : {})
      }),
    updateMany: (args) =>
      callRuntimeResultField('groups', 'projectGroup.updateMany', {
        mutations: args.mutations
      })
  }
}
