import type { CodexManagedAccount } from '../../../shared/agent-accounts/managed-account-types'
import type { Store } from '../../persistence/loading-store/store'
import { CodexCredentialAbsenceGrace } from '../credentials/codex-credential-absence-grace'
import type {
  CodexHomeLaunchOptions,
  CodexMirroredHomeStatus,
  CodexRateLimitHomeResolution,
  CodexSelfContainedManagedHomeResolution,
  CodexSharedRuntimeAuthProvenance,
  CodexSharedRuntimeAuthProvenanceFile,
  CodexSharedRuntimeAuthProvenanceStatus
} from './runtime-home-service-types'
import type { CodexAccountSelectionTarget } from '../../../shared/agent-accounts/codex/codex-selection-lane'

export abstract class CodexRuntimeHomeState {
  // Mirror baseline owner; null means system default.
  protected lastSyncedAccountId: string | null = null
  // Differences from this baseline indicate an external login or Codex token refresh.
  protected lastWrittenAuthJson: string | null = null
  // Deselecting a self-contained account must not adopt stale shared-mirror credentials.
  protected lastHostAccountUsedSelfContainedHome = false
  protected sharedAuthRefreshBlockedByManagedTransition = false
  protected readonly credentialAbsenceGrace = new CodexCredentialAbsenceGrace()
  protected hostSystemDefaultSessionMigrationPending = false
  protected pendingHostSystemDefaultSessionMigrationNeedsFullScan = false
  protected pendingHostSystemDefaultSessionMigrationTarget: string | null = null

  protected constructor(protected readonly store: Store) {}

  abstract prepareForCodexLaunchAsync(
    target?: CodexAccountSelectionTarget,
    launchEnv?: NodeJS.ProcessEnv,
    options?: CodexHomeLaunchOptions
  ): Promise<string | null>
  abstract beginHostSystemDefaultSessionMigrationLaunch(
    codexHomePath: string | null,
    options?: { reattached?: boolean; launchEnv?: NodeJS.ProcessEnv }
  ): Promise<boolean | null>
  abstract isHostSystemDefaultSessionMigrationEligible(): boolean
  abstract prepareHostSystemDefaultSessionMigrationPass(
    fullScanRequired?: boolean,
    newFullScanRequest?: boolean
  ): Promise<boolean>
  abstract finishHostSystemDefaultSessionMigrationPass(): void

  abstract getHostCodexHomePathsForSessionDiscovery(): string[]
  abstract getSelectedHostAccountCodexHomePath(): string | null
  abstract resolveSelectedHostAccountCodexHomePathForResume(): string | null
  abstract resolveCodexManagedAccountHomeForInactiveFetch(
    account: CodexManagedAccount
  ): { kind: 'ready'; homePath: string } | { kind: 'skip' }
  abstract getRetainedHostCodexHookHomePaths(ptyIds: readonly string[]): string[]
  abstract isHostSystemDefaultRealHomeSelected(launchEnv?: NodeJS.ProcessEnv): boolean
  abstract reconcileLegacySharedHomeForRetainedPanes(): void
  abstract syncActiveWslSelectionsBeforeRestart(): Promise<void>

  /** `pinnedWslDistro`: the distro a background poll gated, read as launch reads its named target. */
  abstract prepareForRateLimitFetch(
    target?: CodexAccountSelectionTarget,
    pinnedWslDistro?: string
  ): CodexRateLimitHomeResolution
  abstract syncForCurrentSelection(
    target?: CodexAccountSelectionTarget,
    launchEnv?: NodeJS.ProcessEnv
  ): void
  abstract getMirroredHostHomePathForStatus(): CodexMirroredHomeStatus
  abstract clearLastWrittenAuthJson(accountId?: string | null): void
  abstract clearSystemDefaultSnapshot(): void

  // Protected declarations are needed only for calls into later subclasses.
  protected abstract getSelfContainedManagedHostAccount(): CodexManagedAccount | null
  protected abstract syncSelfContainedManagedSelection(account: CodexManagedAccount): void
  protected abstract resolveSelfContainedManagedHome(
    account: CodexManagedAccount
  ): CodexSelfContainedManagedHomeResolution
  protected resolveSelfContainedManagedHomeAsync(
    account: CodexManagedAccount
  ): Promise<CodexSelfContainedManagedHomeResolution> {
    return Promise.resolve(this.resolveSelfContainedManagedHome(account))
  }

  protected abstract getWslSystemCodexHomePath(
    target: CodexAccountSelectionTarget,
    options?: { probeHome?: boolean }
  ): string | null

  protected abstract captureSystemDefaultSnapshot(options: { force: boolean }): void
  protected abstract syncRuntimeAuthWithSystemDefault(): void
  protected abstract syncLegacySharedSystemDefaultAuthForRetainedPanes(): void
  protected abstract restoreSystemDefaultSnapshot(options: { detectExternalLogin: boolean }): void
  protected abstract writeSystemDefaultAuth(
    contents: string,
    options?: { expectedContents: string | null }
  ): boolean
  protected abstract persistSharedRuntimeAuthProvenance(
    provenance: CodexSharedRuntimeAuthProvenanceFile
  ): void
  protected abstract sharedRuntimeAuthProvenanceMatches(
    status: CodexSharedRuntimeAuthProvenanceStatus,
    expected: CodexSharedRuntimeAuthProvenance
  ): boolean
  protected abstract resolveSharedRuntimeAuthProvenanceStatus(): CodexSharedRuntimeAuthProvenanceStatus
}
