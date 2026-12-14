import type { SpeechModelManifest } from '../../shared/speech/speech-types'
import {
  DICTATION_LANGUAGES,
  NEMOTRON_DICTATION_LANGUAGES,
  PARAKEET_V3_LANGUAGES,
  SENSE_VOICE_DICTATION_LANGUAGES,
  WHISPER_LANGUAGES
} from '../../shared/speech/models/dictation-language'
import { getSpeechModelDownloadMetadata } from './model-download-catalog'
import { getGgufSpeechModelDownload } from './speech-model-gguf-downloads'
import { getSpeechModelErrorRates } from './speech-model-error-rates'

const legacy = (id: Parameters<typeof getSpeechModelDownloadMetadata>[0]) => ({
  legacyDownloadFiles: getSpeechModelDownloadMetadata(id).downloadFiles
})

function cloudSpeechModel(
  id: string,
  label: string,
  provider: 'openai' | 'openai-compatible' = 'openai',
  replacedBy?: string
): SpeechModelManifest {
  return {
    id,
    label,
    type: 'openai',
    provider,
    language: 'multilingual',
    dictationLanguages: DICTATION_LANGUAGES,
    languages: DICTATION_LANGUAGES,
    sampleRate: 16000,
    streaming: false,
    ...(replacedBy === undefined ? {} : { replacedBy })
  }
}

function localSpeechModel(
  id: string,
  label: string,
  type: SpeechModelManifest['type'],
  {
    streaming,
    recommended,
    replacedBy,
    ...details
  }: Omit<SpeechModelManifest, 'id' | 'label' | 'type' | 'provider' | 'sampleRate'>
): SpeechModelManifest {
  return {
    id,
    label,
    type,
    provider: 'local',
    ...details,
    sampleRate: 16000,
    streaming,
    ...(recommended === undefined ? {} : { recommended }),
    ...(replacedBy === undefined ? {} : { replacedBy })
  }
}

export const SPEECH_MODEL_CATALOG: SpeechModelManifest[] = [
  localSpeechModel('parakeet-tdt-0.6b-v3-int8', 'Parakeet TDT v3', 'transducer', {
    language: 'multilingual',
    ...getGgufSpeechModelDownload('parakeet-tdt-0.6b-v3-int8'),
    ...legacy('parakeet-tdt-0.6b-v3-int8'),
    languages: PARAKEET_V3_LANGUAGES,
    ...getSpeechModelErrorRates('parakeet-tdt-0.6b-v3-int8'),
    licence: 'CC-BY-4.0',
    streaming: false,
    recommended: true
  }),
  // Ahead of v2, which measures the same, so it wins the tie as the most accurate English pick.
  localSpeechModel('parakeet-unified-en-0.6b', 'Parakeet Unified EN', 'transducer', {
    language: 'en',
    ...getGgufSpeechModelDownload('parakeet-unified-en-0.6b'),
    languages: ['en'],
    ...getSpeechModelErrorRates('parakeet-unified-en-0.6b'),
    licence: 'NVIDIA Open Model License',
    streaming: true
  }),
  localSpeechModel('parakeet-tdt-0.6b-v2-int8', 'Parakeet TDT v2', 'transducer', {
    language: 'en',
    ...getGgufSpeechModelDownload('parakeet-tdt-0.6b-v2-int8'),
    ...legacy('parakeet-tdt-0.6b-v2-int8'),
    languages: ['en'],
    ...getSpeechModelErrorRates('parakeet-tdt-0.6b-v2-int8'),
    licence: 'CC-BY-4.0',
    streaming: false
  }),
  localSpeechModel('zipformer-bilingual-zh-en', 'Zipformer Bilingual', 'transducer', {
    language: 'zh-en',
    ...getSpeechModelDownloadMetadata('zipformer-bilingual-zh-en'),
    languages: ['zh', 'en'],
    streaming: true,
    // transcribe-cpp has no zipformer; SenseVoice covers Chinese and English.
    replacedBy: 'sense-voice-zh-en-ja-ko-yue'
  }),
  localSpeechModel('paraformer-bilingual-zh-en', 'Paraformer Bilingual', 'paraformer', {
    language: 'zh-en',
    ...getSpeechModelDownloadMetadata('paraformer-bilingual-zh-en'),
    languages: ['zh', 'en'],
    streaming: true,
    // transcribe-cpp has no paraformer; SenseVoice covers Chinese and English.
    replacedBy: 'sense-voice-zh-en-ja-ko-yue'
  }),
  localSpeechModel('zipformer-streaming-en-20m', 'Zipformer Streaming EN', 'transducer', {
    language: 'en',
    ...getSpeechModelDownloadMetadata('zipformer-streaming-en-20m'),
    languages: ['en'],
    streaming: true,
    // The model itself loses the first words of every utterance.
    replacedBy: 'parakeet-tdt-0.6b-v2-int8'
  }),
  localSpeechModel('zipformer-streaming-zh-14m', 'Zipformer Streaming ZH', 'transducer', {
    language: 'zh',
    ...getSpeechModelDownloadMetadata('zipformer-streaming-zh-14m'),
    languages: ['zh'],
    streaming: true,
    // transcribe-cpp has no zipformer; SenseVoice beat Nemotron 3.5 on Korean and Chinese.
    replacedBy: 'sense-voice-zh-en-ja-ko-yue'
  }),
  localSpeechModel('zipformer-streaming-korean', 'Zipformer Streaming KO', 'transducer', {
    language: 'ko',
    ...getSpeechModelDownloadMetadata('zipformer-streaming-korean'),
    languages: ['ko'],
    streaming: true,
    // transcribe-cpp has no zipformer; SenseVoice beat Nemotron 3.5 on Korean and Chinese.
    replacedBy: 'sense-voice-zh-en-ja-ko-yue'
  }),
  localSpeechModel('parakeet-tdt-ctc-0.6b-ja-int8', 'Parakeet TDT-CTC JA', 'nemo-ctc', {
    language: 'ja',
    ...getSpeechModelDownloadMetadata('parakeet-tdt-ctc-0.6b-ja-int8'),
    languages: ['ja'],
    streaming: false,
    // No GGUF conversion exists; SenseVoice covers Japanese.
    replacedBy: 'sense-voice-zh-en-ja-ko-yue'
  }),
  localSpeechModel('whisper-tiny', 'Whisper Tiny', 'whisper', {
    language: 'multilingual',
    ...getGgufSpeechModelDownload('whisper-tiny'),
    ...legacy('whisper-tiny'),
    dictationLanguages: DICTATION_LANGUAGES,
    languages: WHISPER_LANGUAGES,
    ...getSpeechModelErrorRates('whisper-tiny'),
    licence: 'Apache-2.0',
    streaming: false
  }),
  localSpeechModel('whisper-large-v3-turbo', 'Whisper Large v3 Turbo', 'whisper', {
    language: 'multilingual',
    ...getGgufSpeechModelDownload('whisper-large-v3-turbo'),
    dictationLanguages: DICTATION_LANGUAGES,
    languages: [...WHISPER_LANGUAGES, 'yue'],
    ...getSpeechModelErrorRates('whisper-large-v3-turbo'),
    licence: 'MIT',
    streaming: false
  }),
  localSpeechModel('sense-voice-zh-en-ja-ko-yue', 'SenseVoice', 'senseVoice', {
    language: 'multilingual',
    ...getGgufSpeechModelDownload('sense-voice-zh-en-ja-ko-yue'),
    ...legacy('sense-voice-zh-en-ja-ko-yue'),
    dictationLanguages: SENSE_VOICE_DICTATION_LANGUAGES,
    languages: SENSE_VOICE_DICTATION_LANGUAGES,
    ...getSpeechModelErrorRates('sense-voice-zh-en-ja-ko-yue'),
    licence: 'FunASR Model License',
    // Turbo scores better here but is 3.5x the download and takes seconds per phrase on a CPU.
    suggestedFor: ['zh', 'ja', 'ko', 'yue'],
    streaming: false
  }),
  localSpeechModel('nemotron-3.5-asr-streaming-0.6b', 'Nemotron 3.5', 'transducer', {
    language: 'multilingual',
    ...getGgufSpeechModelDownload('nemotron-3.5-asr-streaming-0.6b'),
    dictationLanguages: NEMOTRON_DICTATION_LANGUAGES,
    languages: NEMOTRON_DICTATION_LANGUAGES,
    ...getSpeechModelErrorRates('nemotron-3.5-asr-streaming-0.6b'),
    licence: 'OpenMDW-1.1',
    streaming: true
  }),
  cloudSpeechModel('openai-gpt-transcribe', 'GPT Transcribe'),
  cloudSpeechModel('openai-compatible', 'OpenAI-compatible', 'openai-compatible'),
  // OpenAI shuts the gpt-4o transcribe models down on 2027-02-26.
  cloudSpeechModel(
    'openai-gpt-4o-mini-transcribe',
    'GPT-4o mini Transcribe',
    'openai',
    'openai-gpt-transcribe'
  ),
  cloudSpeechModel(
    'openai-gpt-4o-transcribe',
    'GPT-4o Transcribe',
    'openai',
    'openai-gpt-transcribe'
  )
]

export function getCatalogModel(id: string): SpeechModelManifest | undefined {
  return SPEECH_MODEL_CATALOG.find((m) => m.id === id)
}

export function isLocalSpeechModel(manifest: SpeechModelManifest): boolean {
  return manifest.provider === 'local'
}

export function replaceRetiredSpeechModelId(id: string): string {
  return getCatalogModel(id)?.replacedBy ?? id
}
