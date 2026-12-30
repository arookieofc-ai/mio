import type { NativeCliAccountProvider } from '../../../../../shared/agent-accounts/managed-account-types'
import {
  isNativeCliPrompt,
  nativeCliSignInErrorCode,
  type NativeCliPrompt
} from '../../../../../shared/agent-accounts/native-cli-sign-in'
import { signInNativeCli } from '../../../../managed-data-accounts/native-cli-sign-in'
import { getManagedDataAccountService } from '../../../../managed-data-accounts/service'
import { appendManagedAgentDirsToChildPath } from '../../../../managed-agent-cli/managed-agent-cli-registry'
import { signInWslNativeCli } from '../../../../providers/accounts/magpie-wsl-accounts'
import { resolveHostStructuredAgentLaunchEnvironment } from '../../../agent-session/launch/structured-agent-launch-support'
import { CallerOwnedSignInFlows } from '../../../caller-owned-sign-in-flows'
import type { MioRuntimeService } from '../../../mio-runtime'
import { expireAccountModels } from './opencode-provider-methods'

type LoginTarget = { distro?: string; accountId?: string }

type NativeFlows = CallerOwnedSignInFlows<
  NativeCliAccountProvider,
  NativeCliPrompt,
  never,
  { label: string },
  LoginTarget
>
const flows = new WeakMap<MioRuntimeService, NativeFlows>()

export function nativeCliSignInFlows(runtime: MioRuntimeService): NativeFlows {
  const existing = flows.get(runtime)
  if (existing) {
    return existing
  }
  const created: NativeFlows = new CallerOwnedSignInFlows<
    NativeCliAccountProvider,
    NativeCliPrompt,
    never,
    { label: string },
    LoginTarget
  >(
    async (provider, channel, target) => {
      const { distro, accountId } = target ?? {}
      if (distro) {
        const login = await signInWslNativeCli(distro, provider, { ...channel, accountId })
        expireAccountModels(provider)
        return login
      }
      const env = await resolveHostStructuredAgentLaunchEnvironment(
        provider,
        runtime.requireStore().getSettings()
      )
      appendManagedAgentDirsToChildPath(env)
      const login = await signInNativeCli(getManagedDataAccountService(), provider, env, {
        ...channel,
        accountId
      })
      expireAccountModels(provider, runtime)
      return login
    },
    {
      startKey: (target) => JSON.stringify([target?.distro, target?.accountId]),
      acceptsPrompt: isNativeCliPrompt,
      canUpdatePrompt: (previous, next) =>
        previous.url === next.url && !previous.userCode && !!next.userCode,
      acceptsCode: () => false,
      promptDeadlineMs: 60_000,
      busyMessage: 'Finish or cancel the current CLI sign-in first.',
      describeFailure: (message) => ({
        errorCode: nativeCliSignInErrorCode(message),
        error: 'CLI sign-in failed. Try again.'
      })
    }
  )
  flows.set(runtime, created)
  return created
}
