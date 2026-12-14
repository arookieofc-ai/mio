const LONE_CR_RE = /\r(?!\n)/
const MAX_SCANNED_LINE_BREAKS = 500_000

/** Map an LF-only search position to CodeMirror's line and column when it breaks at lone CRs. */
export function mapLfPosition(
  content: string,
  line: number,
  column: number,
  lfPosition?: boolean
): { line: number; column: number } {
  if (
    !lfPosition ||
    line > MAX_SCANNED_LINE_BREAKS ||
    !content.includes('\r') ||
    !LONE_CR_RE.test(content)
  ) {
    return { line, column }
  }

  let lineStart = content.charCodeAt(0) === 0xfeff ? 1 : 0
  for (let lineNumber = 1; lineNumber < line; lineNumber++) {
    const lineFeed = content.indexOf('\n', lineStart)
    if (lineFeed === -1) {
      return { line, column }
    }
    lineStart = lineFeed + 1
  }

  const offset = lineStart + column - 1
  let loneLineReturns = 0
  let modelLineStart = lineStart
  let scannedLineBreaks = line
  for (
    let lineReturn = content.indexOf('\r');
    lineReturn !== -1 && lineReturn < offset;
    lineReturn = content.indexOf('\r', lineReturn + 1)
  ) {
    if (++scannedLineBreaks > MAX_SCANNED_LINE_BREAKS) {
      return { line, column }
    }
    if (content.charCodeAt(lineReturn + 1) !== 10) {
      loneLineReturns++
      modelLineStart = Math.max(modelLineStart, lineReturn + 1)
    }
  }

  return {
    line: line + loneLineReturns,
    column: offset - modelLineStart + 1
  }
}
