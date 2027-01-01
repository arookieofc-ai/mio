import { settingsWriteMethod, workspaceMethod } from '../method-by-permission'
import {
  DictationChunk,
  DictationHandle,
  DictationSetup,
  DictationStart,
  OpenAiSpeechKeySet,
  SpeechModelAction,
  SpeechModelDelete,
  SpeechSetupRead
} from '../../../../../shared/rpc-contract/speech/speech-params'

export const SPEECH_METHODS = [
  workspaceMethod('speech.models.list', SpeechSetupRead, async (params, { runtime }) =>
    runtime.listMobileSpeechModels(params ?? {})
  ),
  workspaceMethod('speech.models.download', SpeechModelAction, async (params, { runtime }) =>
    runtime.downloadMobileSpeechModel(params.modelId)
  ),
  workspaceMethod('speech.models.delete', SpeechModelDelete, async (params, { runtime }) =>
    runtime.deleteMobileSpeechModel(params.modelId, params.locale)
  ),
  workspaceMethod('speech.dictation.setup', DictationSetup, async (params, { runtime }) =>
    runtime.configureMobileDictation({
      ...(params.enabled !== undefined ? { enabled: params.enabled } : {}),
      ...(params.modelId !== undefined ? { modelId: params.modelId } : {}),
      ...(params.dictationMode !== undefined ? { dictationMode: params.dictationMode } : {}),
      ...(params.dictationHoldToRecord !== undefined
        ? { dictationHoldToRecord: params.dictationHoldToRecord }
        : {}),
      locale: params.locale
    })
  ),
  workspaceMethod('speech.dictation.start', DictationStart, async (params, { runtime, clientId }) =>
    runtime.startMobileDictation({ ...params, clientId })
  ),
  workspaceMethod('speech.dictation.chunk', DictationChunk, (params, { runtime, clientId }) =>
    runtime.feedMobileDictation({ ...params, clientId })
  ),
  workspaceMethod(
    'speech.dictation.finish',
    DictationHandle,
    async (params, { runtime, clientId }) => runtime.finishMobileDictation({ ...params, clientId })
  ),
  workspaceMethod(
    'speech.dictation.cancel',
    DictationHandle,
    async (params, { runtime, clientId }) => runtime.cancelMobileDictation({ ...params, clientId })
  ),
  workspaceMethod('speech.openAiKey.status', null, async (_params, { runtime }) =>
    runtime.getOpenAiSpeechKeyStatus()
  ),
  settingsWriteMethod('speech.openAiKey.set', OpenAiSpeechKeySet, async (params, { runtime }) =>
    runtime.setOpenAiSpeechKey(params.apiKey)
  ),
  settingsWriteMethod('speech.openAiKey.clear', null, async (_params, { runtime }) =>
    runtime.clearOpenAiSpeechKey()
  )
]
