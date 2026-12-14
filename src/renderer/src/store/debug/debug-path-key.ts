export function normalizeDebugPathKey(filePath: string): string {
  const slashes = filePath.replace(/\\/g, '/')
  return /^[a-zA-Z]:/.test(slashes) ? slashes.toLowerCase() : slashes
}
