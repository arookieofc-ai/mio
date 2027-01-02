import '../../../../shared/git/admission/git-admission-state'
import '../../../crash-reporting/process-exits/main-process-lifecycle-identity'
import { join } from 'node:path'
import { detectInstalledAgentsWithShellPathHydration } from '../../../preflight/installed-agent-detection'
import { skillPackageDownloadOrigins } from '../../../skills/runtime-transfer/skill-client-mediated-transfer'
import {
  executeSkillInstallRequest,
  type SkillInstallRequestDependencies
} from '../../../skills/install/skill-install-request'
import { executeSkillBundleInstallRequest } from '../../../skills/install/skill-bundle-install-request'
import { SkillUploadSessionService } from '../../../skills/runtime-upload/skill-upload-session-service'
import { SKILL_UPLOAD_STAGING_ROOT_NAME } from '../../../skills/runtime-upload/skill-upload-staging-ownership'
import type {
  SkillBundleInstallProgress,
  SkillBundleInstallRequest,
  SkillBundleInstallResult
} from '../../../../shared/skills/installation/skill-bundle-install-contract'
import type {
  SkillInstallRequest,
  SkillInstallResult
} from '../../../../shared/skills/installation/skill-install-contract'
import type { RuntimeSkillCommandHost } from './runtime-skill-command-contract'
import type {
  BundledSkillAutoUpdateRequest,
  LocalBundledSkillExecuteRequest,
  BundledSkillInstallResult,
  BundledSkillPlan,
  LocalBundledSkillPlanRequest
} from '../../../../shared/skills/bundled/bundled-skill-plan'
import {
  autoUpdateLocalBundledSkills,
  executeLocalBundledSkills,
  planLocalBundledSkills
} from './runtime-bundled-skill-install'
import {
  createSkillInstallAuthority,
  isSkillSshDestination,
  resolveSkillProviderRoots
} from './runtime-skill-install-authority'

export const SKILL_SSH_UNAVAILABLE = 'skill-install-ssh-relay-unavailable'

export class RuntimeSkillInstallCommands {
  private skillUploadSessions: SkillUploadSessionService | null = null
  private skillUploadSessionsDisposed = false
  protected readonly operations = new Map<string, AbortController>()
  protected readonly progress = new Map<string, SkillBundleInstallProgress>()

  constructor(protected readonly host: RuntimeSkillCommandHost) {}

  protected userDataPath(): string {
    return this.host.getUserDataPath()
  }
  protected requireUploads(): SkillUploadSessionService {
    if (this.skillUploadSessionsDisposed) {
      throw new Error('skill-upload-service-disposed')
    }
    this.skillUploadSessions ??= new SkillUploadSessionService(
      join(this.userDataPath(), 'skill-installs', SKILL_UPLOAD_STAGING_ROOT_NAME)
    )
    return this.skillUploadSessions
  }
  async disposeSkillUploadSessions(): Promise<void> {
    this.skillUploadSessionsDisposed = true
    const sessions = this.skillUploadSessions
    this.skillUploadSessions = null
    await sessions?.dispose()
  }
  // Why: this process serves no SSH target; a managed host installs skills as a paired runtime.
  protected async refuseSshDestination(
    destination: SkillInstallRequest['destination']
  ): Promise<void> {
    if (await isSkillSshDestination(this.host, destination)) {
      throw new Error(SKILL_SSH_UNAVAILABLE)
    }
  }
  protected roots(destination: Parameters<typeof resolveSkillProviderRoots>[1]) {
    return resolveSkillProviderRoots(this.host, destination)
  }
  protected authority() {
    return createSkillInstallAuthority(this.host)
  }
  private startInstall(
    request: SkillInstallRequest | SkillBundleInstallRequest,
    signal?: AbortSignal
  ) {
    if (this.operations.has(request.operationId)) {
      throw new Error('skill-install-operation-in-progress')
    }
    const controller = new AbortController()
    const abort = () => controller.abort()
    if (signal?.aborted) {
      abort()
    } else {
      signal?.addEventListener('abort', abort, { once: true })
    }
    this.operations.set(request.operationId, controller)
    const finish = () => {
      signal?.removeEventListener('abort', abort)
      if (this.operations.get(request.operationId) === controller) {
        this.operations.delete(request.operationId)
      }
    }
    return { controller, finish }
  }

  private installDependencies(
    signal: AbortSignal
  ): SkillInstallRequestDependencies<
    SkillInstallRequest['package'] | SkillBundleInstallRequest['package']
  > {
    const allowedDownloadOrigins = skillPackageDownloadOrigins(!this.host.isPackaged())
    return {
      authority: this.authority(),
      stateDirectory: this.userDataPath(),
      allowedDownloadOrigins,
      requireHttps: this.host.isPackaged(),
      resolveStagedUpload: (uploadId, identity) => this.requireUploads().take(uploadId, identity),
      detectProviders: detectInstalledAgentsWithShellPathHydration,
      resolveProviderRootOverrides: (destination) => this.roots(destination),
      signal
    }
  }

  private async executeInstall(
    request: SkillInstallRequest,
    signal: AbortSignal
  ): Promise<SkillInstallResult> {
    await this.refuseSshDestination(request.destination)
    await this.host.skillTransactionRecovery
    return executeSkillInstallRequest(request, this.installDependencies(signal))
  }
  async installSharedSkillRequest(
    request: SkillInstallRequest,
    signal?: AbortSignal
  ): Promise<SkillInstallResult> {
    const { controller, finish } = this.startInstall(request, signal)
    try {
      return await this.executeInstall(request, controller.signal)
    } finally {
      finish()
    }
  }
  async installSharedSkillBundleRequest(
    request: SkillBundleInstallRequest,
    signal?: AbortSignal,
    onProgress?: (progress: SkillBundleInstallProgress) => void
  ): Promise<SkillBundleInstallResult> {
    const { controller, finish } = this.startInstall(request, signal)
    const report = (value: SkillBundleInstallProgress) => {
      this.progress.set(request.operationId, value)
      try {
        onProgress?.(value)
      } catch {}
    }
    try {
      await this.refuseSshDestination(request.destination)
      await this.host.skillTransactionRecovery
      return await executeSkillBundleInstallRequest(request, {
        ...this.installDependencies(controller.signal),
        onProgress: report
      })
    } finally {
      finish()
      this.progress.delete(request.operationId)
    }
  }
  planLocalBundledSkills(request: LocalBundledSkillPlanRequest): Promise<BundledSkillPlan> {
    return planLocalBundledSkills(this.host, request)
  }
  executeLocalBundledSkills(
    request: LocalBundledSkillExecuteRequest
  ): Promise<BundledSkillInstallResult> {
    return executeLocalBundledSkills(this.host, request)
  }
  autoUpdateLocalBundledSkills(
    request: BundledSkillAutoUpdateRequest
  ): Promise<BundledSkillInstallResult> {
    return autoUpdateLocalBundledSkills(this.host, request)
  }
  getSharedSkillInstallProgress(operationId: string) {
    return this.progress.get(operationId) ?? null
  }
  cancelSharedSkillInstall(operationId: string): boolean {
    const operation = this.operations.get(operationId)
    operation?.abort()
    return Boolean(operation)
  }
}
