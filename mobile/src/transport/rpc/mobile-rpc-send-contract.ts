import type { RpcMethodName as LocalHostMethodName } from '../../../../src/shared/rpc-contract/rpc-params-catalog.generated'
import type { RpcSendParams as LocalHostSendParams } from '../../../../src/shared/rpc-contract/rpc-send-params'

/** These methods can exist on a paired host independently of the bundled server's catalog. */
type PairedHostSendParams = {
  'browser.stop': LocalHostSendParams<'browser.reload'>
  'browser.pagePromptAnswer': { requestId: string; answer: unknown }
  'updater.restartImpact': void
  'speech.models.list': { worktreeId?: string; locale?: string } | null | undefined
  'speech.models.download': { modelId: string }
  'speech.models.delete': { modelId: string; locale?: string }
  'speech.dictation.setup': {
    enabled?: boolean
    modelId?: string
    dictationMode?: 'toggle' | 'hold'
    dictationHoldToRecord?: boolean
    locale?: string
  }
  'speech.dictation.start': { dictationId: string; modelId?: string; worktreeId?: string }
  'speech.dictation.chunk': {
    dictationId: string
    audioBase64: string
    sampleRate: number
    seq?: number
  }
  'speech.dictation.finish': { dictationId: string }
  'speech.dictation.cancel': { dictationId: string }
  'stats.summary': void
}

export type MobileRpcMethodName = LocalHostMethodName | keyof PairedHostSendParams

export type MobileRpcSendParams<Method extends MobileRpcMethodName> =
  Method extends LocalHostMethodName
    ? LocalHostSendParams<Method>
    : Method extends keyof PairedHostSendParams
      ? PairedHostSendParams[Method]
      : never
