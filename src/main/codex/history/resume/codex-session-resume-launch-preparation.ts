import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import {
  trustedCodexResumeHomes,
  type CodexSessionResumePreparation
} from './codex-session-resume-home'
import { prepareCodexSessionResume } from './codex-session-resume-preparation'
import {
  prepareCodexAccountRestartResume,
  prepareLegacySharedCodexSessionResume,
  settleLegacySessionCopyBeforeResume
} from './codex-legacy-session-resume'
import { ManagedCodexHomeTemporarilyUnavailableError } from '../../../codex-accounts/managed-homes/host-codex-managed-home-ownership'
import { codexHookService } from '../../hooks/installation/hook-service'
import { reconcileCodexHooksForLaunch } from '../../hooks/reconciliation/codex-hook-reconcile'
import { ensureCodexDaemonSocketGuard } from '../../configuration/settings/codex-config-mirror'
import { isAgentStatusHooksEnabledForAgent } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import {
  getMioManagedCodexHomePath,
  getSystemCodexHomePath,
  resolveMioManagedCodexHomePath
} from '../../configuration/homes/codex-home-paths'
import { normalizeRuntimePathForComparison } from '../../../../shared/file-access/cross-platform-path'
import { assertApiProviderReady } from '../../../providers/accounts/native-api-provider'
import type { CodexRuntimeHomeService } from '../../../codex-accounts/runtime-home-service'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { isCodexHistorySharedAcrossAccounts } from '../../../codex-accounts/runtime-home/routing/codex-history-sharing'
import { CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE } from '../../../ipc/pty/host-env/codex-home'

export function createCodexSessionResumeLaunchPreparation(deps: {
  getRuntimeHome: () => Pick<
    CodexRuntimeHomeService,
    | 'getHostCodexHomePathsForSessionDiscovery'
    | 'isHostSystemDefaultRealHomeSelected'
    | 'prepareAccountHistoryForPinnedHome'
    | 'resolveSelectedHostAccountCodexHomePathForResume'
  > | null
  getSettings: () => GlobalSettings | undefined
}) {
  // Pinned homes bypass the selected-account preparation done by pane spawn.
  async function prepareCodexPinnedLaunchHome(
    home: string,
    systemHomePath: string = getSystemCodexHomePath()
  ): Promise<void> {
    const homeKey = normalizeRuntimePathForComparison(home)
    const isSystemHome = homeKey === normalizeRuntimePathForComparison(systemHomePath)
    if (
      !isSystemHome &&
      deps
        .getSettings()
        ?.codexManagedAccounts.some(
          (account) =>
            account.apiAccount &&
            normalizeRuntimePathForComparison(account.managedHomePath) === homeKey
        )
    ) {
      await assertApiProviderReady('codex', home)
    }
    const isHooksEnabled = (): boolean =>
      isAgentStatusHooksEnabledForAgent(deps.getSettings(), 'codex')
    try {
      if (isSystemHome) {
        await reconcileCodexHooksForLaunch()
      } else if (isHooksEnabled()) {
        await codexHookService.installForLaunchPrep(home, true, isHooksEnabled)
      } else {
        await codexHookService.refreshRuntimeUserHooksForLaunchPrep(home)
      }
    } catch (error) {
      // Hook repair must not prevent launch in the verified home.
      console.warn('[codex-hook-service] failed to prepare automatic resume home:', error)
    }
    if (!isSystemHome) {
      await deps.getRuntimeHome()?.prepareAccountHistoryForPinnedHome(home)
      // Hook repair may skip or fail before its config mirror applies the guard.
      ensureCodexDaemonSocketGuard(home)
    }
  }

  async function prepareCodexSessionResumeForLaunch(args: {
    providerSession: AgentProviderSessionMetadata
    target: CodexAccountSelectionTarget
    launchEnv?: NodeJS.ProcessEnv
    useSelectedAccount?: boolean
  }): Promise<CodexSessionResumePreparation | null> {
    const runtimeHome = deps.getRuntimeHome()
    const initialSettings = deps.getSettings()
    if (args.target.runtime === 'wsl' || !runtimeHome || !initialSettings) {
      return null
    }
    const systemHomePath = getSystemCodexHomePath()
    const trustedHomes = trustedCodexResumeHomes(runtimeHome, systemHomePath)
    const sharingEnabled = isCodexHistorySharedAcrossAccounts(initialSettings)
    const effectiveUseSelectedAccount = args.useSelectedAccount === true && sharingEnabled
    // Refuse unreadable selections before provenance matching can choose another account.
    const selectedAccountCodexHome = runtimeHome.resolveSelectedHostAccountCodexHomePathForResume()
    await settleLegacySessionCopyBeforeResume(
      args.providerSession.transcriptPath,
      resolveMioManagedCodexHomePath()
    )
    let requireCrossHomeSharing = false
    let preparedTargetHome = systemHomePath
    const preparation = await prepareCodexSessionResume({
      sessionId: args.providerSession.id,
      transcriptPath: args.providerSession.transcriptPath,
      trustedCodexHomes: trustedHomes,
      getSelectedAccountCodexHome: () => selectedAccountCodexHome,
      systemCodexHomePath: systemHomePath,
      sharedRuntimeCodexHomePath: getMioManagedCodexHomePath(),
      resolveVerifiedResumeHome: async (sessionSource) => {
        let migrated = { useRealCodexHome: false }
        try {
          migrated = await prepareLegacySharedCodexSessionResume(
            {
              agent: 'codex',
              executionHostId: 'local',
              filePath: sessionSource.transcriptPath,
              codexHome: sessionSource.homePath
            },
            {
              isHostSystemDefaultRealHomeSelected: () =>
                runtimeHome.isHostSystemDefaultRealHomeSelected(),
              systemCodexHomePath: systemHomePath,
              leaveSwapToAccountRestart: effectiveUseSelectedAccount
            }
          )
        } catch (error) {
          // A credential-read refusal must never fall back to the old account.
          if (error instanceof ManagedCodexHomeTemporarilyUnavailableError) {
            throw error
          }
          // Failed migration can still resume from the verified origin home.
          console.warn(
            '[codex-session-resume] Legacy rollout migration failed; using origin home:',
            error
          )
        }
        let resumeHome: string
        if (effectiveUseSelectedAccount) {
          const selectedHome = runtimeHome.resolveSelectedHostAccountCodexHomePathForResume()
          const targetHome = selectedHome ?? systemHomePath
          const crossesHomes =
            normalizeRuntimePathForComparison(sessionSource.homePath) !==
            normalizeRuntimePathForComparison(targetHome)
          const currentSettings = deps.getSettings()
          if (
            crossesHomes &&
            (!currentSettings || !isCodexHistorySharedAcrossAccounts(currentSettings))
          ) {
            throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
          }
          requireCrossHomeSharing = crossesHomes
          preparedTargetHome = targetHome
          resumeHome = await prepareCodexAccountRestartResume({
            sourceHome: sessionSource.homePath,
            transcriptPath: sessionSource.transcriptPath,
            targetHome,
            systemCodexHomePath: systemHomePath
          })
        } else {
          resumeHome = migrated.useRealCodexHome ? systemHomePath : sessionSource.homePath
        }
        await prepareCodexPinnedLaunchHome(resumeHome, systemHomePath)
        return resumeHome
      }
    })
    if (preparation.outcome !== 'resume') {
      return preparation
    }
    const validateDispatch = requireCrossHomeSharing
      ? (launchCodexHomePath: string | null): void => {
          const currentSettings = deps.getSettings()
          if (!currentSettings || !isCodexHistorySharedAcrossAccounts(currentSettings)) {
            throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
          }
          const currentSelected = runtimeHome.resolveSelectedHostAccountCodexHomePathForResume()
          if (
            normalizeRuntimePathForComparison(currentSelected ?? systemHomePath) !==
            normalizeRuntimePathForComparison(preparedTargetHome)
          ) {
            throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
          }
          if (
            launchCodexHomePath !== null &&
            normalizeRuntimePathForComparison(launchCodexHomePath) !==
              normalizeRuntimePathForComparison(preparedTargetHome)
          ) {
            throw new Error(CODEX_RESUME_AUTH_UNAVAILABLE_MESSAGE)
          }
        }
      : undefined
    return {
      ...preparation,
      ...(validateDispatch ? { validateDispatch } : {}),
      reconcileSharedRuntimeAuth:
        normalizeRuntimePathForComparison(preparation.codexHomePath) ===
        normalizeRuntimePathForComparison(getMioManagedCodexHomePath())
    }
  }

  return { prepareCodexSessionResumeForLaunch, prepareCodexPinnedLaunchHome }
}
