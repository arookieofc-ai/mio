import type {
  SkillCloudDownloadGrant,
  SkillCloudInstallTarget,
  SkillCloudOwnedShare,
  SkillCloudOperation,
  SkillCloudOptions,
  SkillCloudPackageDetails,
  SkillCloudPublishRequest,
  SkillCloudPublishResult,
  SkillCloudShare,
  SkillCloudVersion
} from '../../../shared/skills/sharing/skill-cloud-contract'

/** The host must enforce team sharing policy at each publication and share write. */
export type SkillCloudService = {
  publish(request: SkillCloudPublishRequest): Promise<SkillCloudOperation<SkillCloudPublishResult>>
  publishVersion(request: SkillCloudPublishRequest): Promise<SkillCloudOperation<SkillCloudVersion>>
  createShare(
    packageId: string,
    request: SkillCloudOptions & {
      pinnedVersionId?: string
      idempotencyKey?: string
      signal?: AbortSignal
    }
  ): Promise<SkillCloudOperation<SkillCloudShare>>
  resolveShare(
    shareId: string,
    options: SkillCloudOptions
  ): Promise<SkillCloudOperation<{ id: string; version: SkillCloudVersion }>>
  createDownloadGrant(
    shareId: string,
    options: SkillCloudOptions & { versionId?: string; installTarget?: SkillCloudInstallTarget }
  ): Promise<SkillCloudOperation<SkillCloudDownloadGrant>>
  createPackageVersionDownloadGrant(
    packageId: string,
    versionId: string,
    options: SkillCloudOptions & { installTarget?: SkillCloudInstallTarget }
  ): Promise<SkillCloudOperation<SkillCloudDownloadGrant>>
  getPackage(
    packageId: string,
    options: SkillCloudOptions
  ): Promise<SkillCloudOperation<SkillCloudPackageDetails>>
  /** ID of the caller's live package with this name, or null when the name is free. */
  findOwnedPackageId(
    name: string,
    options: SkillCloudOptions
  ): Promise<SkillCloudOperation<string | null>>
  listOwnedShares(options: SkillCloudOptions): Promise<SkillCloudOperation<SkillCloudOwnedShare[]>>
  revokeShare(shareId: string, options: SkillCloudOptions): Promise<SkillCloudOperation<void>>
  deletePackage(packageId: string, options: SkillCloudOptions): Promise<SkillCloudOperation<void>>
}
