import { isAbsoluteQuickOpenRgLine, type RgOutputMode } from './quick-open-filter'

export function getQuickOpenRgOutputMode(
  rawLine: string,
  translatedLine: string,
  rootPath: string
): RgOutputMode {
  return isAbsoluteQuickOpenRgLine(rawLine, translatedLine)
    ? { kind: 'absolute', rootPath }
    : { kind: 'cwd-relative' }
}
