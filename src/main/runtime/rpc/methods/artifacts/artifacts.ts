import { workspaceMethod } from '../method-by-permission'
import {
  ArtifactsDeleteParams,
  ListOptions,
  SourceRequest,
  WriteRequest
} from '../../../../../shared/rpc-contract/artifacts/artifacts-params'

export const ARTIFACT_METHODS = [
  workspaceMethod('artifacts.list', ListOptions, (params, { runtime }) =>
    runtime.listArtifacts(params)
  ),
  workspaceMethod('artifacts.getPublishedLink', SourceRequest, (params, { runtime }) =>
    runtime.getPublishedArtifactLink(params)
  ),
  workspaceMethod('artifacts.share', WriteRequest, (params, { runtime }) =>
    runtime.shareArtifact(params)
  ),
  workspaceMethod('artifacts.publish', WriteRequest, (params, { runtime }) =>
    runtime.publishArtifact(params)
  ),
  workspaceMethod('artifacts.update', WriteRequest, (params, { runtime }) =>
    runtime.updateArtifact(params)
  ),
  workspaceMethod('artifacts.unshare', SourceRequest, (params, { runtime }) =>
    runtime.unshareArtifact(params)
  ),
  workspaceMethod('artifacts.delete', ArtifactsDeleteParams, (params, { runtime }) =>
    runtime.deleteArtifact(params.id, params)
  )
]
