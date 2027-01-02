// The [Image #N] tokens a prompt's attached photos answer to; the field copy draws each as a pill.
import { sentImagePromptMarkers } from '../../../../../../src/shared/native-chat/transcript/images/native-chat-sent-image-prompt-markers'

export const imageMarker = (number: unknown): string => `[Image #${String(number)}]`

export type ImageMarkerSpan = { number: number; start: number; end: number }

/** Each `[Image #N]` in `text` that names one of the `imageCount` attached photos, outside code. */
export const imageMarkersAt = (text: string, imageCount: number): ImageMarkerSpan[] => {
  if (imageCount <= 0) {
    return []
  }
  const found: ImageMarkerSpan[] = []
  for (const marker of sentImagePromptMarkers(text)) {
    const { number, start, end } = marker
    if (number >= 1 && number <= imageCount && text.slice(start, end) === imageMarker(number)) {
      found.push(marker)
    }
  }
  return found
}
