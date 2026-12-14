/** Visits each NUL-terminated name in `names`; returns true when `visit` asks to stop. */
export function readListingFilenameChunk(
  names: string,
  checkUnicode: boolean,
  visit: (rawLine: string, chunkIsLowercase: boolean, chunkIsComposed: boolean) => boolean
): boolean {
  let start = 0
  let delimiter = names.indexOf('\0')
  if (delimiter === -1) {
    return false
  }
  const loweredChunk = checkUnicode ? names.toLowerCase() : ''
  const isLowercase = loweredChunk === names
  const isComposed = loweredChunk !== '' && loweredChunk.normalize('NFC') === loweredChunk
  while (delimiter !== -1) {
    if (visit(names.substring(start, delimiter), isLowercase, isComposed)) {
      return true
    }
    start = delimiter + 1
    delimiter = names.indexOf('\0', start)
  }
  return false
}
