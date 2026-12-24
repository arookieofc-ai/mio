import { HostAccountSignInRun } from './host-account-sign-in-run'
import type { NativeCliAccountProvider } from './managed-account-types'
import {
  isNativeCliLabel,
  isNativeCliPrompt,
  nativeCliSignInErrorCode,
  type NativeCliSignInStatus
} from './native-cli-sign-in'

export function nativeCliSignInRun(options: {
  provider: NativeCliAccountProvider
  accountId?: string
  wslDistro?: string
  call: (method: string, params: unknown, timeoutMs: number) => Promise<NativeCliSignInStatus>
  isLostAnswer: (error: unknown) => boolean
  onChange: (status: NativeCliSignInStatus) => void
}) {
  const { provider, wslDistro } = options
  const target = wslDistro ? { runtime: 'wsl', wslDistro } : undefined
  const call = async (method: string, params: unknown, timeoutMs = 20_000) => {
    const status = await options.call(method, params, timeoutMs)
    const prompt = status.prompt
    if (
      status.provider !== provider ||
      (prompt !== undefined && !isNativeCliPrompt(provider, prompt)) ||
      (status.phase === 'waiting' && !prompt) ||
      (status.phase === 'signedIn' && !isNativeCliLabel(status.label))
    ) {
      throw new Error('Invalid CLI sign-in response.')
    }
    return status
  }
  const run: HostAccountSignInRun<NativeCliSignInStatus> =
    new HostAccountSignInRun<NativeCliSignInStatus>(
      provider,
      undefined,
      {
        start: () =>
          call('accounts.nativeCliSignInStart', { provider, target, accountId: options.accountId }),
        wait: (params, timeout) => call('accounts.nativeCliSignInWait', params, timeout),
        cancel: (params) => call('accounts.nativeCliSignInCancel', params),
        isLostAnswer: options.isLostAnswer,
        failureText: (status) => nativeCliSignInErrorCode(status.errorCode),
        cancelledText: 'cancelled'
      },
      () => {
        if (run.status && !run.cancelRequested) {
          options.onChange(run.status)
        }
      }
    )
  return run
}
