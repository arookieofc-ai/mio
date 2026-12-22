import type { AgentProviderSessionMetadata } from '../../../../shared/agent-session/lifecycle/agent-session-resume'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import { prepareCodexPinnedLaunchHome as prepareCodexPinnedLaunchHomeWithDeps } from './codex-pinned-launch-home-preparation'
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
import { ensureCodexDaemonSocketGuard } from '../../configuration/settings/codex-config-mirror'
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
import { mkdir, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { startCodexThreadLockProbe, WRITER_LOCKS } from '../shared-store/codex-thread-writer-locks'
import { CODEX_WINDOWS_RESTART_UNAVAILABLE } from '../../../ipc/pty/host-env/codex-resume'
import { parseCodexRolloutThreadId } from '../rollouts/codex-rollout-thread-id'
import { threadIdsOf } from '../bridges/codex-legacy-session-copy-writer-locks'
import type { CodexPaneHomeRoute } from '../../../codex/configuration/homes/codex-pane-account-registry-types'

async function resolveWriterLockDirs(homes: string[], create: boolean) {
  const dirs = new Map<string, string>()
  for (const home of new Set(homes)) {
    const locks = join(home, WRITER_LOCKS)
    if (create) {
      await mkdir(locks, { recursive: true })
    }
    const physical = await realpath(locks)
    dirs.set(normalizeRuntimePathForComparison(physical), physical)
  }
  return [...dirs.values()]
}

async function probeWindowsCodexThreadWriter(
  dirs: string[],
  threadIds: string[],
  mode: 'check' | 'wait'
) {
  try {
    return (
      await startCodexThreadLockProbe(dirs, false, [], undefined, threadIds, {
        windowsWriterProbe: mode
      })
    )?.answer
  } catch {
    return undefined
  }
}

export function createCodexSessionResumeLaunchPreparation(deps: {
  getRuntimeHome: () => Pick<
    CodexRuntimeHomeService,
    | 'getHostCodexHomePathsForSessionDiscovery'
    | 'getRetainedHostCodexHookHomePaths'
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
    return prepareCodexPinnedLaunchHomeWithDeps(
      { ...deps, ensureSocketGuard: ensureCodexDaemonSocketGuard },
      home,
      systemHomePath
    )
  }

  async function prepareCodexSessionResumeForLaunch(args: {
    providerSession: AgentProviderSessionMetadata
    target: CodexAccountSelectionTarget
    launchEnv?: NodeJS.ProcessEnv
    useSelectedAccount?: boolean
    accountRestart?: {
      ptyId: string
      homeRoute?: CodexPaneHomeRoute
      allowIdlePreStopCheck?: boolean
      stop: () => Promise<void>
    }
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
    const targetHome = selectedAccountCodexHome ?? systemHomePath
    await settleLegacySessionCopyBeforeResume(
      args.providerSession.transcriptPath,
      resolveMioManagedCodexHomePath()
    )
    const checkRestartTarget = () => {
      const settings = deps.getSettings()
      const current =
        runtimeHome.resolveSelectedHostAccountCodexHomePathForResume() ?? systemHomePath
      if (
        !settings ||
        !isCodexHistorySharedAcrossAccounts(settings) ||
        normalizeRuntimePathForComparison(current) !== normalizeRuntimePathForComparison(targetHome)
      ) {
        throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
      }
    }
    let requireCrossHomeSharing = false
    let preparedTargetHome = systemHomePath
    let keptOldAccount = false
    const preparation = await prepareCodexSessionResume({
      sessionId: args.providerSession.id,
      transcriptPath: args.providerSession.transcriptPath,
      trustedCodexHomes: trustedHomes,
      getSelectedAccountCodexHome: () => selectedAccountCodexHome,
      systemCodexHomePath: systemHomePath,
      sharedRuntimeCodexHomePath: getMioManagedCodexHomePath(),
      resolveVerifiedResumeHome: async (sessionSource) => {
        if (args.accountRestart) {
          const { ptyId, homeRoute, stop } = args.accountRestart
          const rollout = parseCodexRolloutThreadId(sessionSource.transcriptPath)
          if (rollout?.threadId !== args.providerSession.id.toLowerCase()) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          const originalHomes =
            homeRoute === 'real-home'
              ? [systemHomePath]
              : homeRoute
                ? runtimeHome.getRetainedHostCodexHookHomePaths([ptyId])
                : [sessionSource.homePath]
          const oldHome = originalHomes[0] ?? sessionSource.homePath
          const threadIds = threadIdsOf(sessionSource.transcriptPath)
          const originalDirs = await resolveWriterLockDirs(originalHomes, false).catch(() => [])
          const preStopAnswer =
            originalDirs.length === 0
              ? undefined
              : await probeWindowsCodexThreadWriter(originalDirs, threadIds, 'check')
          if (
            preStopAnswer !== 'held' &&
            !(args.accountRestart.allowIdlePreStopCheck && preStopAnswer === 'idle')
          ) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          const destinationHomes = [sessionSource.homePath, targetHome]
          if (!(await resolveWriterLockDirs(destinationHomes, true).catch(() => null))) {
            throw new Error(CODEX_WINDOWS_RESTART_UNAVAILABLE)
          }
          checkRestartTarget()
          await stop()
          const writerDirs = await resolveWriterLockDirs(
            [...originalHomes, ...destinationHomes],
            false
          ).catch(() => [])
          if (
            writerDirs.length === 0 ||
            (await probeWindowsCodexThreadWriter(writerDirs, threadIds, 'wait')) !== 'idle'
          ) {
            keptOldAccount = true
            await prepareCodexPinnedLaunchHome(oldHome, systemHomePath)
            return oldHome
          }
        }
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
          if (args.accountRestart) {
            checkRestartTarget()
          }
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
    const validateDispatch =
      requireCrossHomeSharing || (args.accountRestart && !keptOldAccount)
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
      ...(keptOldAccount ? { windowsRestartKeptOldAccount: true } : {}),
      ...(validateDispatch ? { validateDispatch } : {}),
      reconcileSharedRuntimeAuth:
        normalizeRuntimePathForComparison(preparation.codexHomePath) ===
        normalizeRuntimePathForComparison(getMioManagedCodexHomePath())
    }
  }

  return { prepareCodexSessionResumeForLaunch, prepareCodexPinnedLaunchHome }
}
