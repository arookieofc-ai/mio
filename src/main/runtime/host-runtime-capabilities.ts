/** Whether this host may install Claude updates on its own: native installs on macOS/Linux only. */
export function supportsAgentCliAutoUpdate(platform = process.platform): boolean {
  return platform === 'darwin' || platform === 'linux'
}
