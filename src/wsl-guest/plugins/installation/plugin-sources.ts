export type PluginSources = {
  claudeAgentViewSource?: string
  opencodeStartupPromptSource?: string
  /** Empty string revokes future installs; omission preserves the cached source. */
  opencodePluginSource?: string
  /** Source body of OpenCode 2's status plugin. */
  opencode2PluginSource?: string
  /** Source body of Pi's `mio-agent-status.ts` to drop into <overlay>/extensions/. */
  piExtensionSource?: string
  /** Source body of OMP's `mio-agent-status.ts` to drop into <overlay>/extensions/. */
  ompExtensionSource?: string
  /** Source body of Prime Agent's `mio-agent-status.ts` to install in its real agent dir. */
  primeAgentExtensionSource?: string
}
export type MaterializePiResult = {
  sourceAgentDir: string
  statusExtensionPath: string
}
