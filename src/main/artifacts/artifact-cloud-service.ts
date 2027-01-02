import type {
  ArtifactCloudOperation,
  ArtifactCloudOptions,
  ArtifactListOptions,
  ArtifactListPage,
  ArtifactListItem,
  ArtifactPublishedLink,
  ArtifactPublishResult,
  ArtifactWriteRequest
} from '../../shared/artifacts/artifacts'

/** The host must check team and device sharing policy on share, publish and update, while allowing revocation. */
export type ArtifactCloudService = {
  list(options: ArtifactListOptions): Promise<ArtifactCloudOperation<ArtifactListPage>>
  getPublishedLink(
    request: ArtifactCloudOptions & { sourceKey: string }
  ): Promise<ArtifactCloudOperation<ArtifactPublishedLink | null>>
  share(request: ArtifactWriteRequest): Promise<ArtifactCloudOperation<ArtifactListItem>>
  publish(request: ArtifactWriteRequest): Promise<ArtifactCloudOperation<ArtifactPublishResult>>
  update(request: ArtifactWriteRequest): Promise<ArtifactCloudOperation<ArtifactListItem>>
  unshare(
    request: ArtifactCloudOptions & { sourceKey: string }
  ): Promise<ArtifactCloudOperation<void>>
  delete(id: string, options: ArtifactCloudOptions): Promise<ArtifactCloudOperation<void>>
}
