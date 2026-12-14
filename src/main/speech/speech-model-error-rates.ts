import type { SpeechModelErrorRate } from '../../shared/speech/speech-types'

type Measured = readonly [language: string, percent: number, measuredOn: string]

const LIBRISPEECH_CLIPS = 73
const FLEURS_CLIPS = 5
const CHARACTER_SCORED = new Set(['ja', 'ko', 'zh'])

// Mio's speech bench: transcribe-cpp 0.4.1 with Metal on an M4 Max, the catalog's pinned GGUF
// files, one run per clip. English is LibriSpeech (73 clips); other languages are FLEURS dev
// (5 clips each, so rough). Each clip's language was sent the way Mio sends it; Parakeet ignores it.
const NOVEMBER_9_COLUMNS = {
  whisperTiny: 1,
  whisperLargeV3Turbo: 2,
  nemotronStreaming: 3
} as const

const NOVEMBER_9_MULTILINGUAL = [
  ['en', 13, 4.5, 5.3],
  ['de', 10, 1.1, 5.6],
  ['es', 13.6, 1.7, 2.5],
  ['fr', 52.3, 5.3, 9.8],
  ['ja', 69.3, 7.4, 17.2],
  ['ko', 24.9, 2.6, 11.8],
  ['pt', 31.1, 8.5, 13.2],
  ['ru', 38.2, 3.4, 14.6],
  ['tr', 49.5, 7.7, 14.3],
  ['zh', 47.5, 9.4, 17.3]
] satisfies readonly [language: string, number, number, number][]

function november9Rates(model: keyof typeof NOVEMBER_9_COLUMNS): [...Measured][] {
  const column = NOVEMBER_9_COLUMNS[model]
  return NOVEMBER_9_MULTILINGUAL.map((row) => [row[0], row[column], '2026-11-09'])
}

const MEASURED = {
  'parakeet-tdt-0.6b-v3-int8': [
    ['en', 3.7, '2026-11-06'],
    ['de', 2.2, '2026-11-06'],
    ['es', 1.7, '2026-11-06'],
    ['fr', 8.3, '2026-11-09'],
    ['pt', 11.3, '2026-11-09'],
    ['ru', 3.4, '2026-11-06']
  ],
  // Streamed, as dictation decodes it; one whole-clip decode scores 2.35.
  'parakeet-unified-en-0.6b': [['en', 2.8, '2026-11-12']],
  'parakeet-tdt-0.6b-v2-int8': [['en', 2.8, '2026-11-06']],
  'whisper-tiny': november9Rates('whisperTiny'),
  'whisper-large-v3-turbo': november9Rates('whisperLargeV3Turbo'),
  'sense-voice-zh-en-ja-ko-yue': [
    ['en', 6.9, '2026-11-09'],
    ['ja', 10.7, '2026-11-09'],
    ['ko', 10, '2026-11-09'],
    ['zh', 12.9, '2026-11-09']
  ],
  'nemotron-3.5-asr-streaming-0.6b': november9Rates('nemotronStreaming')
} satisfies Record<string, readonly Measured[]>

export function getSpeechModelErrorRates(modelId: keyof typeof MEASURED): {
  errorRates: SpeechModelErrorRate[]
} {
  return {
    errorRates: MEASURED[modelId].map(([language, percent, measuredOn]) => ({
      language,
      percent,
      metric: CHARACTER_SCORED.has(language) ? 'cer' : 'wer',
      test: language === 'en' ? 'librispeech' : 'fleurs',
      clips: language === 'en' ? LIBRISPEECH_CLIPS : FLEURS_CLIPS,
      measuredOn
    }))
  }
}
