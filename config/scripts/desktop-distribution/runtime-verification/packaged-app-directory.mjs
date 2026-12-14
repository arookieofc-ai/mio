export function readAppDirArg(argv, platform = process.platform) {
  const explicit = argv.find((arg) => arg.startsWith('--app-dir='))
  if (explicit) {
    return explicit.slice('--app-dir='.length)
  }
  if (platform === 'darwin') {
    return 'dist/mac-arm64/Mio.app'
  }
  if (platform === 'win32') {
    return 'dist/win-unpacked'
  }
  return 'dist/linux-unpacked'
}
