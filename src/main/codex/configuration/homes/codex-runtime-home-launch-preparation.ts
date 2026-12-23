import { agentHookHostSettings } from '../../../agent-hooks/installation/agent-hook-host-settings'
import {
  isHookStartupQuitting,
  pendingAgentHookBirthProof
} from '../../../agent-hooks/installation/agent-hook-birth-proof'
import { readAgentHookAdmissionPhase } from '../../../../shared/agent-hook-listener/configuration/agent-hook-consent'
import type { CodexHomeLaunchContext } from '../../../ipc/pty/host-env/types'
import type { CodexAccountSelectionTarget } from '../../../../shared/agent-accounts/codex/codex-selection-lane'
import type { CodexRuntimeHomeService } from '../../../codex-accounts/runtime-home-service'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import type { TargetAccount } from '../../../runtime/agent-session/launch/structured-agent-account-route'
import type { NamedLaunchOptions } from '../../../codex-accounts/runtime-home/routing/named-codex-launch-home'
import { launchAccountFencedError } from '../../../native-chat/agent-session-wire/providers/structured-agent-session-adapter-errors'
import { codexHookService } from '../../hooks/installation/hook-service'
import { getDefaultWslDistro } from '../../../wsl/discovery/distro-catalog'
import { isAgentStatusHooksEnabledForAgent } from '../../../../shared/agent-hook-listener/configuration/agent-status-hooks-setting'
import { reconcileCodexHooksForLaunch } from '../../hooks/reconciliation/codex-hook-reconcile'
import { grantCodexSandboxReadOnManagedHome } from './codex-windows-sandbox-read-grant'
import type { CodexLaunchConfigPreparation } from '../../hooks/installation/codex-hook-launch-preparation'
import type { CodexSettingsPromotionHomes } from '../settings/config-settings-promotion'
import { syncSystemConfigIntoManagedCodexHome } from '../settings/codex-config-mirror'

export function createCodexLaunchConfigPreparation(
  readHomes: () => CodexSettingsPromotionHomes | undefined,
  requireWorker = false
): CodexLaunchConfigPreparation & {
  readonly completed: boolean
  readonly result: { value: boolean } | { error: unknown } | undefined
} {
  let configComplete = false
  let configResult: { value: boolean } | { error: unknown } | undefined
  return {
    get completed() {
      return configComplete
    },
    get result() {
      return configResult
    },
    pendingMirror: () => {
      return configResult ? null : (readHomes() ?? null)
    },
    settle: (result) => {
      configResult ??= result
    },
    run: () => {
      const mirrorHomes = readHomes()
      if (!mirrorHomes) {
        return true
      }
      if (!configResult) {
        if (requireWorker) {
          throw launchAccountFencedError()
        }
        try {
          configResult = { value: syncSystemConfigIntoManagedCodexHome(mirrorHomes) }
        } catch (error) {
          configResult = { error }
        }
      }
      if ('error' in configResult) {
        throw configResult.error
      }
      configComplete = true
      return configResult.value
    },
    complete: () => {
      configComplete = true
    }
  }
}

export function createCodexRuntimeHomeLaunchPreparation(deps: {
  getRuntimeHome: () =>
    | (Pick<CodexRuntimeHomeService, 'prepareForCodexLaunchAsync'> &
        Partial<Pick<CodexRuntimeHomeService, 'prepareNamedCodexLaunch'>>)
    | null
  getSettings: () => GlobalSettings | undefined
}) {
  const deferredHomes = new Set<string>()
  return async (
    target?: CodexAccountSelectionTarget,
    launchEnv?: NodeJS.ProcessEnv,
    launchContext?: CodexHomeLaunchContext & Pick<NamedLaunchOptions, 'onVerified'>,
    targetAccount?: TargetAccount
  ): Promise<string | null> => {
    const runtimeHome = deps.getRuntimeHome()
    if (!runtimeHome) {
      throw new Error('Codex runtime home service is not initialized')
    }
    const verification: { check?: () => Promise<void> } = {}
    let mirrorHomes: CodexSettingsPromotionHomes | undefined
    const configPreparation = createCodexLaunchConfigPreparation(() => mirrorHomes, !!targetAccount)
    try {
      const options: NamedLaunchOptions = {
        unavailableManagedHomePath: launchContext?.unavailableManagedHomePath,
        assertHome: launchContext?.assertHome,
        reusePreparedLaunch: launchContext?.reusePreparedLaunch,
        deferConfigSync: (homes) => {
          mirrorHomes = homes
        }
      }
      let runtimeHomePath: string | null
      if (targetAccount) {
        if (target?.runtime === 'wsl' || !runtimeHome.prepareNamedCodexLaunch) {
          throw launchAccountFencedError()
        }
        options.onVerified = (check, guard) => {
          configPreparation.guard = guard
          verification.check = () => check(runtimeHomePath)
          configPreparation.check = verification.check
          launchContext?.onVerified?.(check)
        }
        runtimeHomePath = await runtimeHome.prepareNamedCodexLaunch(
          targetAccount,
          launchEnv,
          options
        )
        if (!verification.check) {
          throw launchAccountFencedError()
        }
        await verification.check()
      } else {
        runtimeHomePath = await runtimeHome.prepareForCodexLaunchAsync(target, launchEnv, options)
      }
      const launchesCodex = launchContext?.launchesCodex === true
      if (launchContext?.reusePreparedLaunch) {
        configPreparation.complete()
        return runtimeHomePath
      }
      const birthProof = target?.runtime !== 'wsl' && pendingAgentHookBirthProof()
      if (launchesCodex && birthProof) {
        await birthProof
        await verification.check?.()
      }
      if (runtimeHomePath === null && target?.runtime !== 'wsl') {
        if (launchesCodex) {
          await reconcileCodexHooksForLaunch()
        }
        if (verification.check) {
          await verification.check()
        }
        return null
      }
      const hookTarget =
        target?.runtime === 'wsl'
          ? {
              runtime: 'wsl' as const,
              wslDistro: target.wslDistro?.trim() || getDefaultWslDistro()
            }
          : target
      const getSettings = () =>
        agentHookHostSettings(deps.getSettings(), hookTarget?.runtime === 'wsl')
      const isHooksEnabled = (): boolean =>
        isAgentStatusHooksEnabledForAgent(getSettings(), 'codex')
      if (birthProof && !launchesCodex && runtimeHomePath && !deferredHomes.has(runtimeHomePath)) {
        // A saved decision owns managed repair. Only legacy homes missed their hook pass.
        const home = runtimeHomePath
        deferredHomes.add(home)
        const eligible = () =>
          !isHookStartupQuitting() &&
          readAgentHookAdmissionPhase(getSettings()) === null &&
          isHooksEnabled()
        void birthProof
          .then(async () => {
            deferredHomes.delete(home)
            if (eligible()) {
              await codexHookService.prepareRuntimeHomeForLaunch(home, hookTarget, eligible, false)
            }
          })
          .catch((error) =>
            console.warn('[codex-hook-service] deferred runtime hooks failed', error)
          )
      }
      const prepareHooks = () => {
        const settings = getSettings()
        return codexHookService.prepareRuntimeHomeForLaunch(
          runtimeHomePath,
          hookTarget,
          isHooksEnabled,
          launchesCodex,
          mirrorHomes ? configPreparation : undefined,
          !isAgentStatusHooksEnabledForAgent(settings, 'codex') &&
            (!!birthProof || readAgentHookAdmissionPhase(settings) !== null)
        )
      }
      try {
        const status = await prepareHooks()
        if (status.state === 'error') {
          console.warn(
            '[codex-hook-service] failed to prepare runtime hooks before launch',
            status.detail
          )
        }
      } catch (error) {
        if (verification.check) {
          await verification.check()
        }
        const result = configPreparation.result
        if (result && 'error' in result && error === result.error) {
          throw error
        }
        console.warn('[codex-hook-service] failed to prepare runtime hooks before launch', error)
      }
      if (verification.check) {
        await verification.check()
      }
      if (!configPreparation.completed) {
        if (targetAccount && runtimeHomePath && !configPreparation.result) {
          await prepareHooks()
        }
        if (!configPreparation.completed) {
          configPreparation.run()
        }
        if (verification.check) {
          await verification.check()
        }
      }
      if (runtimeHomePath !== null && target?.runtime !== 'wsl') {
        await grantCodexSandboxReadOnManagedHome(runtimeHomePath)
      }
      if (verification.check) {
        await verification.check()
      }
      return runtimeHomePath
    } finally {
      if (!targetAccount && !configPreparation.completed) {
        configPreparation.run()
      }
    }
  }
}
