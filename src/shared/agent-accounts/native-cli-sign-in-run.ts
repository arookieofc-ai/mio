import type { RpcSendParams } from '../rpc-contract/rpc-send-params'
import { HostAccountSignInRun } from './host-account-sign-in-run'
import type { NativeCliAccountProvider } from './managed-account-types'
import {
  isNativeCliLabel,
  isNativeCliPrompt,
  nativeCliSignInErrorCode,
  type NativeCliSignInStatus
} from './native-cli-sign-in'

const CALL_TIMEOUT_MS = 20_000

type NativeCliSignInMethod =
  | 'accounts.nativeCliSignInStart'
  | 'accounts.nativeCliSignInWait'
  | 'accounts.nativeCliSignInCancel'

export type NativeCliSignInRequest = {
  [Method in NativeCliSignInMethod]: [
    method: Method,
    params: RpcSendParams<Method>,
    timeoutMs: number
  ]
}[NativeCliSignInMethod]

export function nativeCliSignInRun(options: {
  provider: NativeCliAccountProvider
  accountId?: string
  wslDistro?: string
  call: (...request: NativeCliSignInRequest) => Promise<NativeCliSignInStatus>
  isLostAnswer: (error: unknown) => boolean
  onChange: (status: NativeCliSignInStatus) => void
}) {
  const { provider, wslDistro } = options
  const target = wslDistro ? { runtime: 'wsl' as const, wslDistro } : undefined
  const call = async (...request: NativeCliSignInRequest) => {
    const status = await options.call(...request)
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
      options.accountId,
      {
        start: () =>
          call(
            'accounts.nativeCliSignInStart',
            { provider, target, accountId: options.accountId },
            CALL_TIMEOUT_MS
          ),
        wait: (params, timeout) => call('accounts.nativeCliSignInWait', params, timeout),
        cancel: (params) => call('accounts.nativeCliSignInCancel', params, CALL_TIMEOUT_MS),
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
