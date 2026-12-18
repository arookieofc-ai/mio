import { trailingInlineMarkerCut } from './bot-quiet-inline-marker'
import {
  createMarkdownFenceTracker,
  findMarkdownLineEnd,
  skipMarkdownLineBreak
} from './markdown/markdown-fence-scanner'
import { isTextBlock, type NativeChatBlock } from './native-chat/native-chat-types'

/** A bot's final message ending with this has nothing worth reporting, so nobody is told. */
export const BOT_QUIET_MARKER = 'NO_REPLY'

// The marker as the message's last word, however the model dressed it: `NO_REPLY`, **NO_REPLY**,
// NO_REPLY., **NO_REPLY.** A word that only contains it (XNO_REPLY) doesn't count.
const QUIET_ENDING = new RegExp(`(?:^|\\s)[\`*_]*${BOT_QUIET_MARKER}[\`*_.!]*\\s*$`)
const MARKER_CHARACTERS_ONLY = new RegExp(`^[\`*_.!${BOT_QUIET_MARKER}]+$`)
// One marker line, however dressed or with a short glued token (`NO_REPLYgm`, `NO_REPLY志`).
const MARKER_TAIL = '(?:[`*_.!]*|[^\\s_]\\S{0,15})'
// The tail is checked in a lookahead (atomic in JS) so a stack followed by prose cannot backtrack exponentially.
const MARKER_LINE = `[\`*_]*${BOT_QUIET_MARKER}(?=${MARKER_TAIL}(?!\\S))\\S*`
const ONLY_MARKER_LINES = new RegExp(
  `^\\s*${MARKER_LINE}(?:[^\\S\\n]*\\n\\s*${MARKER_LINE})*\\s*$`,
  'u'
)
const MARKER_ONLY_LINE = new RegExp(`^[ \\t]*${MARKER_LINE}[ \\t]*$`, 'u')
const MARKER_TAIL_LENGTH = 64

const MARKER_DRESSING = /^[`*_]*/
const MARKER_TRAILING_DRESSING = /^[`*_.!]*$/

function markerTail(trimmed: string): string {
  if (trimmed.length <= MARKER_TAIL_LENGTH) {
    return trimmed
  }
  const tail = trimmed.slice(-MARKER_TAIL_LENGTH)
  return MARKER_CHARACTERS_ONLY.test(tail) ? trimmed : tail
}

function matchesQuietMarkerToken(text: string): boolean {
  return ONLY_MARKER_LINES.test(text) || QUIET_ENDING.test(text)
}

function matchesGrowingQuietMarkerToken(text: string): boolean {
  const bare = text.replace(MARKER_DRESSING, '')
  return (
    bare.length > 0 &&
    (BOT_QUIET_MARKER.startsWith(bare) ||
      matchesQuietMarkerToken(bare) ||
      (bare.startsWith(BOT_QUIET_MARKER) &&
        MARKER_TRAILING_DRESSING.test(bare.slice(BOT_QUIET_MARKER.length))))
  )
}

function isIndentedCodeLine(line: string): boolean {
  let col = 0
  for (let i = 0; i < line.length; i += 1) {
    const code = line.charCodeAt(i)
    if (code === 32) {
      col += 1
    } else if (code === 9) {
      col += 4 - (col % 4)
    } else {
      return false
    }
    if (col >= 4) {
      return true
    }
  }
  return false
}

// Indented code cannot interrupt a paragraph: require start of message or a blank line above the run.
function isIndentedCodeBlock(message: string, start: number, line: string): boolean {
  if (!isIndentedCodeLine(line)) {
    return false
  }
  let pos = start
  while (pos > 0) {
    const prevEnd = pos - 1
    const prevStart = message.lastIndexOf('\n', prevEnd - 1) + 1
    const prev = message.slice(prevStart, prevEnd).trimEnd()
    if (!prev) {
      return true
    }
    if (!isIndentedCodeLine(prev)) {
      return false
    }
    pos = prevStart
  }
  return true
}

function isLineInCodeBlock(message: string, start: number, line: string): boolean {
  if (isIndentedCodeBlock(message, start, line)) {
    return true
  }
  if (!message.includes('```') && !message.includes('~~~')) {
    return false
  }
  const fences = createMarkdownFenceTracker()
  for (let pos = 0; pos < start;) {
    const end = findMarkdownLineEnd(message, pos)
    fences.consumeRange(message, pos, Math.min(end, start))
    const next = skipMarkdownLineBreak(message, end)
    if (next <= pos) {
      break
    }
    pos = next
  }
  return fences.insideFence || fences.consume(line)
}

function inlineQuietMarkerCut(
  message: string,
  lineStart: number,
  line: string,
  streamingLine: boolean
): number {
  return trailingInlineMarkerCut(line, {
    marker: BOT_QUIET_MARKER,
    streamingLine,
    matchesMarker: streamingLine ? matchesGrowingQuietMarkerToken : matchesQuietMarkerToken,
    isCodeLine: () => isLineInCodeBlock(message, lineStart, line)
  })
}

export function isQuietBotResult(message: string): boolean {
  if (ONLY_MARKER_LINES.test(message)) {
    return true
  }
  const trimmed = message.trimEnd()
  const lineStart = trimmed.lastIndexOf('\n') + 1
  const line = trimmed.slice(lineStart)
  if (lineStart > 0 && MARKER_ONLY_LINE.test(line)) {
    return true
  }
  if (inlineQuietMarkerCut(trimmed, lineStart, line, false) !== -1) {
    return true
  }
  if (message.length <= MARKER_TAIL_LENGTH) {
    return message === BOT_QUIET_MARKER || QUIET_ENDING.test(message)
  }
  return QUIET_ENDING.test(markerTail(trimmed))
}

const TRAILING_MARKER = new RegExp(`([\`*_]*)${BOT_QUIET_MARKER}[\`*_.!]*\\s*$`)
const HAS_WORD = /[\p{L}\p{N}]/u

/** A message with only marker lines, however stacked or glued, says nothing. */
export function isOnlyQuietMarkerLines(message: string): boolean {
  return ONLY_MARKER_LINES.test(message)
}

function stripTrailingQuietMarkers(message: string): string {
  let words = message.trimEnd()
  for (;;) {
    const lineStart = words.lastIndexOf('\n') + 1
    if (
      lineStart > 0 &&
      words.slice(lineStart).trim() &&
      MARKER_ONLY_LINE.test(words.slice(lineStart))
    ) {
      words = words.slice(0, lineStart).trimEnd()
      continue
    }
    const tail = markerTail(words)
    if (!QUIET_ENDING.test(tail)) {
      const cut = inlineQuietMarkerCut(words, lineStart, words.slice(lineStart), false)
      if (cut === -1) {
        return words
      }
      words = words.slice(0, lineStart + cut).trimEnd()
      continue
    }
    const match = TRAILING_MARKER.exec(tail)
    if (!match) {
      return words
    }
    const rest = words.slice(0, words.length - tail.length + match.index)
    if (match?.[1]?.includes('`') && HAS_WORD.test(rest.slice(rest.lastIndexOf('\n') + 1))) {
      return words
    }
    const next = rest.trimEnd()
    if (next === words) {
      return words
    }
    words = next
  }
}

/** What a quiet message said before its marker; empty when it was only the marker. */
export function quietBotResultText(message: string): string {
  if (ONLY_MARKER_LINES.test(message)) {
    return ''
  }
  return stripTrailingQuietMarkers(message)
}

/** What a bot's quiet message says to someone who addressed it, or null when it says nothing. Each
 *  trailing marker goes (`Answer NO_REPLY NO_REPLY` says "Answer"), but not a quoted mention after
 *  words on its line (Use \`NO_REPLY\`), which is part of the answer. A rest with no letter or digit
 *  (`> NO_REPLY`, `- NO_REPLY`) was only the marker's dressing, so the message stays quiet. */
export function addressedBotWords(message: string): string | null {
  if (ONLY_MARKER_LINES.test(message)) {
    return null
  }
  const words = stripTrailingQuietMarkers(message)
  return HAS_WORD.test(words) ? words : null
}

export type QuietBotAnswerRow = {
  /** An assistant row in a bot's chat. */
  botAnswer: boolean
  /** Still streaming, so the marker may yet be followed by more. */
  streaming: boolean
  /** An automation's row opened the turn, which already says what ran. */
  inAutomationTurn: boolean
  /** The turn changed an item, posted or otherwise did something others see. */
  inActingTurn: boolean
}

/** Words without a last word that is, or may still grow into, the marker: `NO_R`, **NO_REPLY*. */
function withoutGrowingMarker(words: string): string {
  let trimmed = words.trimEnd()
  const end = trimmed.length
  let streamingLine = !words.includes('\n', end)
  for (;;) {
    const lineStart = trimmed.lastIndexOf('\n') + 1
    const line = trimmed.slice(lineStart)
    if (lineStart > 0 && line.trim() && MARKER_ONLY_LINE.test(line)) {
      trimmed = trimmed.slice(0, lineStart).trimEnd()
      streamingLine = false
      continue
    }
    const tail = markerTail(trimmed)
    const wordStart =
      Math.max(tail.lastIndexOf(' '), tail.lastIndexOf('\n'), tail.lastIndexOf('\t')) + 1
    const word = tail.slice(wordStart)
    const matches = streamingLine ? matchesGrowingQuietMarkerToken : matchesQuietMarkerToken
    if (!matches(word)) {
      const cut = inlineQuietMarkerCut(trimmed, lineStart, line, streamingLine)
      if (cut === -1) {
        return trimmed.length === end ? words : trimmed
      }
      trimmed = trimmed.slice(0, lineStart + cut).trimEnd()
    } else {
      trimmed = trimmed.slice(0, trimmed.length - tail.length + wordStart).trimEnd()
    }
    streamingLine = false
  }
}

/** A bot chat's answer never draws its marker; only a settled turn that said and did nothing reads
 *  "Nothing to report", and not under the automation row that opened it. */
export function quietBotAnswer(
  words: string,
  row: QuietBotAnswerRow
): { quiet: boolean; words: string; nothingToReport: boolean } {
  if (!row.botAnswer) {
    return { quiet: false, words, nothingToReport: false }
  }
  // Still streaming, the marker may be arriving or followed by more: hold back what could be it.
  if (row.streaming) {
    return {
      quiet: false,
      words: withoutGrowingMarker(words),
      nothingToReport: false
    }
  }
  if (!isQuietBotResult(words)) {
    return { quiet: false, words, nothingToReport: false }
  }
  const text = quietBotResultText(words)
  return {
    quiet: true,
    words: text,
    nothingToReport: !text && !row.inAutomationTurn && !row.inActingTurn
  }
}

/** `quietBotAnswer` for a row drawn block by block: the marker ends its last text block. */
export function quietBotAnswerBlocks(
  blocks: NativeChatBlock[],
  row: QuietBotAnswerRow
): { blocks: NativeChatBlock[]; nothingToReport: boolean } {
  const last = blocks.findLastIndex(isTextBlock)
  const block = blocks[last]
  const answer = block && isTextBlock(block) ? quietBotAnswer(block.text, row) : null
  if (!answer || !isTextBlock(block) || answer.words === block.text) {
    return { blocks, nothingToReport: false }
  }
  const text = answer.words
  const shown = blocks.flatMap((each, index) =>
    index !== last ? [each] : text && isTextBlock(each) ? [{ ...each, text }] : []
  )
  return {
    blocks: shown,
    nothingToReport:
      answer.nothingToReport && !shown.some((each) => isTextBlock(each) && each.text.trim())
  }
}
