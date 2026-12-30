import { textLeftAfterSubmission } from '#shared/native-chat/input/drafts/submitted-draft-text'

export type ImeCompositionBase = { text: string; start: number; end: number }

function untouchedEnds(
  { text, start, end }: ImeCompositionBase,
  settled: string
): { prefix: number; suffix: number } {
  const tail = text.length - (settled === text ? start : end)
  if (
    settled.length >= start + tail &&
    settled.startsWith(text.slice(0, start)) &&
    settled.endsWith(text.slice(text.length - tail))
  ) {
    return { prefix: start, suffix: tail }
  }
  const limit = Math.min(text.length, settled.length)
  let prefix = 0
  while (prefix < limit && text[prefix] === settled[prefix]) {
    prefix += 1
  }
  let suffix = 0
  while (
    suffix < limit - prefix &&
    text[text.length - 1 - suffix] === settled[settled.length - 1 - suffix]
  ) {
    suffix += 1
  }
  return { prefix, suffix }
}

export function textLeftAfterImeClear(
  base: ImeCompositionBase,
  settled: string,
  submitted: string | null
): { value: string; caret: number } {
  const { text } = base
  const { prefix, suffix } = untouchedEnds(base, settled)
  const kept = submitted === null ? null : textLeftAfterSubmission(text, submitted)
  const { from, to } = kept ?? { from: 0, to: 0 }
  const typed =
    text.slice(from, Math.min(prefix, to)) + settled.slice(prefix, settled.length - suffix)
  return {
    value: typed + text.slice(Math.max(from, text.length - suffix), to),
    caret: typed.length
  }
}

/** After a clear suppressed by IME, preserve only the composed segment; compare both ends because the caret need not be at the end. */
export function imeComposedSegment(base: string, settled: string): string {
  const limit = Math.min(base.length, settled.length)
  let prefix = 0
  while (prefix < limit && base[prefix] === settled[prefix]) {
    prefix += 1
  }
  let suffix = 0
  while (
    suffix < limit - prefix &&
    base[base.length - 1 - suffix] === settled[settled.length - 1 - suffix]
  ) {
    suffix += 1
  }
  return settled.slice(prefix, settled.length - suffix)
}
