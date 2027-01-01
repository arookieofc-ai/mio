import { workspaceMethod } from '../method-by-permission'
import {
  ReferenceFind,
  ReferenceList
} from '../../../../../shared/rpc-contract/references/reference-params'

export const REFERENCE_METHODS = [
  workspaceMethod('reference.list', ReferenceList, (params, { runtime }) =>
    runtime.listWorkspaceReferences(params.worktree, params.cwd)
  ),
  workspaceMethod('reference.find', ReferenceFind, (params, { runtime }) =>
    runtime.findWorkspaceReferences(params)
  )
]
