// Windows caps a command line near 32K characters; leave space for flags, executable paths, and quoting.
const MAX_PATH_ARGUMENT_CHARS = 24_000

export function fitsCommandLine(files) {
  return files.reduce((total, file) => total + file.length + 3, 0) <= MAX_PATH_ARGUMENT_CHARS
}

export function chunkForCommandLine(files) {
  const chunks = [[]]
  let length = 0
  for (const file of files) {
    if (length + file.length + 3 > MAX_PATH_ARGUMENT_CHARS && chunks.at(-1).length > 0) {
      chunks.push([])
      length = 0
    }
    chunks.at(-1).push(file)
    length += file.length + 3
  }
  return chunks
}
