import {
  MOBILE_PROJECT_ADMISSION_RUNTIME_CAPABILITY,
  MOBILE_CLONE_CANCEL_RUNTIME_CAPABILITY
} from '../../../../shared/remote-runtime/protocol/mobile-runtime-capabilities'

/** Projects, groups and folder workspaces on the host the phone names; spread into the execution-host routes. */
export const MOBILE_PROJECT_ADMISSION_RPC_METHODS = [
  'repo.add',
  'repo.checkCloneTarget',
  'repo.clone',
  'repo.cloneCancellable',
  'repo.cloneCancel',
  'repo.create',
  'repo.defaultCreateParent',
  'folderWorkspace.create'
] as const

export const MOBILE_PROJECT_RPC_METHODS = [
  // A folder row's Delete removes the Mio workspace on its host, as desktop's Remove Workspace does.
  'folderWorkspace.delete',
  'folderWorkspace.list',
  'projectGroup.list',
  'project.list',
  'project.architecture.knowledgeGraphStatus',
  'project.architecture.knowledgeGraphCompare',
  'project.architecture.knowledgeGraphFreshness',
  'project.architecture.knowledgeGraphSearch',
  'project.architecture.knowledgeGraphNode',
  // Ask and generate remain desktop-only until mobile has lifecycle-aware UI for long-running jobs.
  // Keep cancellation available for jobs started by existing clients.
  'project.architecture.knowledgeGraphCancel',
  'projectHostSetup.list',
  'repo.baseRefDefault',
  'repo.gitAvailable',
  'repo.hooks',
  'repo.list',
  'repo.saveSparsePreset',
  'repo.searchRefs',
  'repo.sparsePresets',
  'repo.update',
  // Add project from the phone (mobile.project-admission.v1): the host's own add, clone and create rules.
  ...MOBILE_PROJECT_ADMISSION_RPC_METHODS
] as const

const MOBILE_PROJECT_ADMISSION_RPC_METHOD_SET = new Set<string>(
  MOBILE_PROJECT_ADMISSION_RPC_METHODS
)

export function denyMobileProjectAdmission(
  methodName: string,
  hostCapabilities: readonly string[] | undefined
): string | null {
  if (!MOBILE_PROJECT_ADMISSION_RPC_METHOD_SET.has(methodName)) {
    return null
  }
  const required =
    methodName === 'repo.cloneCancellable' || methodName === 'repo.cloneCancel'
      ? [MOBILE_PROJECT_ADMISSION_RUNTIME_CAPABILITY, MOBILE_CLONE_CANCEL_RUNTIME_CAPABILITY]
      : [MOBILE_PROJECT_ADMISSION_RUNTIME_CAPABILITY]
  const missing = required.find((capability) => !hostCapabilities?.includes(capability))
  return missing ? `Method '${methodName}' requires the '${missing}' runtime capability` : null
}
