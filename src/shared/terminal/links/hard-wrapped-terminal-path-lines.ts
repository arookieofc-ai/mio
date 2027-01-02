import { TERMINAL_LINE_HASH_FRAGMENT } from './terminal-file-url-target'
import { detectQuotedSpacedPathRanges } from './terminal-spaced-path-candidates'
import {
  canStartHardWrappedPath,
  getHardWrappedPathPrefix,
  getHardWrappedPathSuffix,
  hardWrappedFragmentText,
  isClosedPathWrapper,
  isFileListing,
  isHardWrappedPathContinuation,
  isHardWrappedPathFragment,
  isIncompleteHardWrappedPathStart,
  sliceHardWrappedPathFragmentRow,
  type HardWrappedPathFragmentRow
} from './hard-wrapped-terminal-path-fragments'
import type { TerminalLinkBuffer, TerminalLinkBufferLine } from './terminal-link-buffer'
import {
  toWrappedLogicalLine,
  translateLineWithColumns,
  type WrappedLogicalLine,
  type WrappedLogicalRow
} from './wrapped-terminal-link-ranges'

const NOT_A_LINE_AFTER_PATH_PATTERN = /^(?:["']:\d|\]?[([])/
const WHOLE_LINE_HASH_PATTERN = new RegExp(`^(?:${TERMINAL_LINE_HASH_FRAGMENT})$`, 'u')
const PATH_OPEN_QUOTE_PATTERN = /["'“‘]/

function toPathFragmentRow(line: TerminalLinkBufferLine): HardWrappedPathFragmentRow {
  const { text, columns } = translateLineWithColumns(line)
  return { text, sourceText: text, columns, isWrapped: line.isWrapped, lineLength: line.length }
}

function trimHardWrappedPathRow(line: TerminalLinkBufferLine): HardWrappedPathFragmentRow | null {
  const row = toPathFragmentRow(line)
  const startIndex = row.text.search(/\S/)
  return startIndex === -1
    ? null
    : sliceHardWrappedPathFragmentRow(row, startIndex, row.text.trimEnd().length)
}

function printedEndColumn(row: HardWrappedPathFragmentRow): number {
  return row.columns[row.text.trimEnd().length]
}

/** A joined path's closing row with the text after the path, where tools print the line (`", line 12`, `#L10`). */
function closingRowsWithLine(
  buffer: TerminalLinkBuffer,
  closing: { row: HardWrappedPathFragmentRow; y: number },
  prefix: HardWrappedPathFragmentRow,
  previousRow: HardWrappedPathFragmentRow
): HardWrappedPathFragmentRow[] {
  const line = buffer.getLine(closing.y)
  const softWrappedLine = buffer.getLine(closing.y + 1)
  let rows = [closing.row]
  if (line && softWrappedLine?.isWrapped) {
    // Why: a soft wrap can split the line text at a space (`", line ` + `339`), so keep the row's end.
    const row = toPathFragmentRow(line)
    rows = [
      sliceHardWrappedPathFragmentRow(row, row.text.search(/\S/), row.text.length),
      toPathFragmentRow(softWrappedLine)
    ]
  }
  const text = rows.map((row) => row.text).join('')
  const textAfterPath = text.slice(prefix.text.length)
  // Why: a compact JSON value (`{"src/a.ts":95}`), a Markdown target (`[src/a.ts](url)`) or a tag (`src/a.ts[error]`) would read as a line or more path.
  if (NOT_A_LINE_AFTER_PATH_PATTERN.test(textAfterPath)) {
    return [prefix]
  }
  const nextLine = buffer.getLine(closing.y + rows.length)
  const [lastRow] = rows.slice(-1)
  let remaining = text.length
  if (nextLine?.isWrapped) {
    remaining = text.search(/\d*$/)
  } else if (
    // Why: a hard wrap may cut the last number (`line 33` + `9`), but not a whole `#L10` or a row that ends before the path's rows.
    nextLine &&
    !WHOLE_LINE_HASH_PATTERN.test(textAfterPath.trimEnd()) &&
    (lastRow.isWrapped || printedEndColumn(lastRow) >= printedEndColumn(previousRow)) &&
    /^\s*\d/.test(nextLine.translateToString(true))
  ) {
    remaining = text.trimEnd().search(/\d*$/)
  }
  const kept: HardWrappedPathFragmentRow[] = []
  for (const row of rows) {
    if (remaining > 0) {
      kept.push(sliceHardWrappedPathFragmentRow(row, 0, Math.min(remaining, row.text.length)))
    }
    remaining -= row.text.length
  }
  return kept
}

function toWrappedLogicalRow(
  row: HardWrappedPathFragmentRow,
  y: number,
  startIndex: number
): WrappedLogicalRow {
  return { ...row, y, startIndex }
}

function hasQuoteAndOnePrintedTrailingSpace(
  line: TerminalLinkBufferLine | undefined,
  row: HardWrappedPathFragmentRow
): boolean {
  const spaceColumn = row.columns[row.text.length]
  return (
    PATH_OPEN_QUOTE_PATTERN.test(row.text) &&
    line?.getCell?.(spaceColumn)?.getChars?.() === ' ' &&
    line.getCell(spaceColumn + 1)?.getChars?.() !== ' '
  )
}

/** The first two rows joined by the space printed at the break, when a quoted path spans it. */
function joinQuotedPathAtPrintedSpace(
  sourceRows: { row: HardWrappedPathFragmentRow; y: number }[]
): WrappedLogicalLine | null {
  const [start, next] = sourceRows
  if (!next || next.row.isWrapped) {
    return null
  }
  const firstText = `${start.row.text} `
  const text = firstText + next.row.text
  const spansBreak = detectQuotedSpacedPathRanges(text).some(
    ({ startIndex, endIndex }) => startIndex < start.row.text.length && endIndex > firstText.length
  )
  if (!spansBreak) {
    return null
  }
  const spaceColumn = start.row.columns[start.row.text.length]
  const first = {
    ...start.row,
    text: firstText,
    columns: [...start.row.columns, spaceColumn + 1]
  }
  return toWrappedLogicalLine(
    [
      toWrappedLogicalRow(first, start.y, 0),
      toWrappedLogicalRow(next.row, next.y, firstText.length)
    ],
    text
  )
}

export function buildHardWrappedPathLogicalLineCandidates(
  buffer: TerminalLinkBuffer,
  bufferLineNumber: number,
  maxRows = 20
): WrappedLogicalLine[] {
  // Why: agent TUIs may hard-wrap long paths into separate terminal rows, so
  // xterm's isWrapped metadata is absent even though the visible path continues.
  const currentY = bufferLineNumber - 1
  if (!buffer.getLine(currentY)) {
    return []
  }

  const minY = Math.max(0, currentY - maxRows + 1)
  const candidates: WrappedLogicalLine[] = []
  for (let startY = currentY; startY >= minY; startY--) {
    const startLine = buffer.getLine(startY)
    const start = startLine ? trimHardWrappedPathRow(startLine) : null
    if (!start || isClosedPathWrapper(start.text)) {
      continue
    }
    const canStartWholeRow = canStartHardWrappedPath(start.text)
    const startSuffix = getHardWrappedPathSuffix(start)
    const canStartSpacedPath =
      startY >= currentY - 1 && hasQuoteAndOnePrintedTrailingSpace(startLine, start)
    // Why: hover calls this for every terminal row; reject non-path starts
    // before translating their possible continuation rows.
    if (!canStartWholeRow && !startSuffix && !canStartSpacedPath) {
      continue
    }

    const sourceRows = [{ row: start, y: startY, fragmentText: start.text }]
    const rowLimit = canStartWholeRow || startSuffix ? maxRows : Math.min(maxRows, 2)
    let previous = start.text
    for (let rowY = startY + 1; rowY < startY + rowLimit && !isFileListing(sourceRows); rowY++) {
      const line = buffer.getLine(rowY)
      const row = line ? trimHardWrappedPathRow(line) : null
      if (!row) {
        break
      }
      const fragmentText = hardWrappedFragmentText(previous, row.text)
      previous = row.text
      sourceRows.push({ row, y: rowY, fragmentText })
      if (!isHardWrappedPathContinuation(fragmentText)) {
        break
      }
    }

    const spacedPath = canStartSpacedPath && joinQuotedPathAtPrintedSpace(sourceRows)
    // Keep the existing join too, since TUIs can print padding after a path fragment.
    if (spacedPath) {
      candidates.push({ ...spacedPath, linkRangeRow: bufferLineNumber })
    }

    let lastWholeCandidateText: string | null = null
    if (canStartWholeRow) {
      let text = ''
      const rows: WrappedLogicalRow[] = []
      for (const sourceRow of sourceRows) {
        if (sourceRow.y > startY && !isHardWrappedPathFragment(sourceRow.fragmentText)) {
          break
        }
        rows.push(toWrappedLogicalRow(sourceRow.row, sourceRow.y, text.length))
        text += sourceRow.row.text
        if (sourceRow.y >= currentY) {
          candidates.push(toWrappedLogicalLine(rows, text))
          lastWholeCandidateText = text
        }
        if (isClosedPathWrapper(text)) {
          break
        }
      }
    }

    if (!startSuffix) {
      continue
    }
    let boundaryText = startSuffix.text
    const boundaryRows = [toWrappedLogicalRow(startSuffix, startY, 0)]
    let reachedMixedContinuation = false
    for (let rowIndex = 1; rowIndex < sourceRows.length; rowIndex++) {
      const sourceRow = sourceRows[rowIndex]
      if (isHardWrappedPathContinuation(sourceRow.fragmentText)) {
        boundaryRows.push(toWrappedLogicalRow(sourceRow.row, sourceRow.y, boundaryText.length))
        boundaryText += sourceRow.row.text
        if (isClosedPathWrapper(boundaryText)) {
          break
        }
        continue
      }

      reachedMixedContinuation = true
      const finalPrefix = getHardWrappedPathPrefix(sourceRow.row, sourceRow.fragmentText)
      if (finalPrefix && finalPrefix.text.length < sourceRow.row.text.length) {
        const joinedPath = boundaryText + finalPrefix.text
        // Why: `#` ends a wrapped path's rows (`on.tsx#anchor`), but the text after it can still name the path's line.
        const closingRows = closingRowsWithLine(
          buffer,
          sourceRow,
          finalPrefix,
          sourceRows[rowIndex - 1].row
        )
        for (const [offset, row] of closingRows.entries()) {
          boundaryRows.push(toWrappedLogicalRow(row, sourceRow.y + offset, boundaryText.length))
          boundaryText += row.text
        }
        if (sourceRow.y >= currentY && canStartHardWrappedPath(joinedPath)) {
          // Why: only the first mixed continuation can close a hard-wrapped path;
          // emitting more boundary combinations can merge sibling links.
          const closed = toWrappedLogicalLine(boundaryRows, boundaryText)
          candidates.push({
            ...closed,
            joinedPathEnd: joinedPath.length,
            // A soft-wrapped line of the same rows also offers the links after the path.
            fingerprint: `${closed.fingerprint}\0${joinedPath.length}`
          })
        }
      }
      break
    }

    // oxlint-disable-next-line unicorn/prefer-at -- the phone's terminal WebView (Chrome 74) has no Array#at
    const lastBoundaryRow = boundaryRows[boundaryRows.length - 1]
    if (
      !reachedMixedContinuation &&
      isIncompleteHardWrappedPathStart(startSuffix.text) &&
      boundaryRows.length >= 2 &&
      lastBoundaryRow.y >= currentY &&
      canStartHardWrappedPath(boundaryText) &&
      lastWholeCandidateText !== boundaryText
    ) {
      candidates.push(toWrappedLogicalLine(boundaryRows, boundaryText))
    }
  }

  return candidates.sort((left, right) => right.rows.length - left.rows.length)
}
