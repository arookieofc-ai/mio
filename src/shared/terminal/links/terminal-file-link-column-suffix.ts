import { isPositiveSafeInteger } from '../../validation/positive-safe-integer'
import type { ParsedTerminalFileLink } from './terminal-links'

// Haxe prints `path:12: characters 5-10` (or `character 5`) and PowerShell `path:12 char:5`; Agda prints
// `path:12.5-10` (before 2.8, `path:12,5-10`), Vala, Bison and SML/NJ only `path:12.5-14`. All count from 1; the
// path scanner already read the line. Why the comma is Agda's alone: elsewhere `a.ts:12,15` names two lines.
const TRAILING_COLUMN_SUFFIX_REGEX = /(?:: characters? | char:)(\d+)(?!\w)/y
// Simplified Chinese Windows PowerShell prints `所在位置 path:12 字符: 5`. Match both labels to avoid prose.
const ZH_CN_POWERSHELL_COLUMN_SUFFIX_REGEX = / \u5b57\u7b26: (\d+)(?=\s|$)/y
const AGDA_COLUMN_SUFFIX_REGEX = /[.,](\d+)(?!\w)/y
const AGDA_PATH_REGEX = /\.(?:agda|lagda(?:\.(?:md|tex|rst|org|tree|typ))?)$/
const DOT_COLUMN_SUFFIX_REGEX = /\.(\d+)(?!\w)/y
const DOT_COLUMN_PATH_REGEX = /\.(?:vala|ypp|yy|y|sml|sig|fun)$/

// Dart Sass ends with `path 12:3  root stylesheet`; its column counts from 1, unlike webpack's 0-based range.
const STYLESHEET_PATH_REGEX = /\.(?:s[ac]ss|css)$/
const STYLESHEET_COLUMN_SUFFIX_REGEX = / \d+:(\d+)(?=  +\S)/y

// gfortran before 5.0 prints `path:12.4:` (a second locus on the line adds `-15`) with the column counted
// from 0, and no column at the first character; later versions use the colon form the path scanner already reads.
export const FORTRAN_PATH_REGEX = /\.(?:f|for|f90|f95|f03|f08|fpp|ftn)$/i
const FORTRAN_COLUMN_SUFFIX_REGEX = /\.(\d+)(?:-\d+)?:/y

function readColumnSuffix(regex: RegExp, lineText: string, index: number): number | null {
  regex.lastIndex = index
  const column = Number(regex.exec(lineText)?.[1])
  return isPositiveSafeInteger(column) ? column : null
}

export function readFortranColumnSuffix(
  pathText: string,
  lineText: string,
  index: number
): number | null {
  if (!FORTRAN_PATH_REGEX.test(pathText)) {
    return null
  }
  const zeroBasedColumn = readColumnSuffix(FORTRAN_COLUMN_SUFFIX_REGEX, lineText, index)
  return zeroBasedColumn === null ? null : zeroBasedColumn + 1
}

function readPathColumnSuffix(pathText: string, lineText: string, index: number): number | null {
  const fortranColumn = readFortranColumnSuffix(pathText, lineText, index)
  if (fortranColumn !== null) {
    return fortranColumn
  }
  const columnRegex = AGDA_PATH_REGEX.test(pathText)
    ? AGDA_COLUMN_SUFFIX_REGEX
    : STYLESHEET_PATH_REGEX.test(pathText)
      ? STYLESHEET_COLUMN_SUFFIX_REGEX
      : DOT_COLUMN_PATH_REGEX.test(pathText)
        ? DOT_COLUMN_SUFFIX_REGEX
        : null
  return (
    (columnRegex && readColumnSuffix(columnRegex, lineText, index)) ??
    readColumnSuffix(TRAILING_COLUMN_SUFFIX_REGEX, lineText, index)
  )
}

export function withTrailingColumnSuffix(
  link: ParsedTerminalFileLink,
  lineText: string
): ParsedTerminalFileLink {
  if (link.line === null || link.column !== null) {
    return link
  }
  const column =
    readPathColumnSuffix(link.pathText, lineText, link.endIndex) ??
    (lineText.endsWith('所在位置 ', link.startIndex)
      ? readColumnSuffix(ZH_CN_POWERSHELL_COLUMN_SUFFIX_REGEX, lineText, link.endIndex)
      : null)
  return column === null ? link : { ...link, column }
}
