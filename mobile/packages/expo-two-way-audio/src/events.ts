import ExpoTwoWayAudioModule from './ExpoTwoWayAudioModule'
import type { SpeechDownloadProgressEvent, SpeechErrorEvent, SpeechTextEvent } from './speech'

export type MicrophoneDataEvent = {
  data: Uint8Array
}

export type VolumeLevelEvent = {
  data: number
}

export type RecordingChangeEvent = {
  data: boolean
}

export type AudioInterruptionEvent = {
  data: string
}

export type ExpoTwoWayAudioEventMap = {
  onMicrophoneData: MicrophoneDataEvent
  onInputVolumeLevelData: VolumeLevelEvent
  onRecordingChange: RecordingChangeEvent
  onAudioInterruption: AudioInterruptionEvent
  onSpeechText: SpeechTextEvent
  onSpeechError: SpeechErrorEvent
  onSpeechDownloadProgress: SpeechDownloadProgressEvent
}

export type MicrophoneDataCallback = (event: MicrophoneDataEvent) => void
export type RecordingChangeCallback = (event: RecordingChangeEvent) => void
export type AudioInterruptionCallback = (event: AudioInterruptionEvent) => void

export function addExpoTwoWayAudioEventListener<K extends keyof ExpoTwoWayAudioEventMap>(
  eventName: K,
  handler: (ev: ExpoTwoWayAudioEventMap[K]) => void
) {
  return ExpoTwoWayAudioModule.addListener(eventName, handler)
}
