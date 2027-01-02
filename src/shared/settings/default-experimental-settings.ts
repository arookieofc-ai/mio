import type { GlobalSettings } from './global-settings-types'

export const DEFAULT_EXPERIMENTAL_SETTINGS = {
  experimentalTerminalAttention: false,
  experimentalAgentHibernation: false,
  experimentalSharedCodexServers: false,
  agentHibernationIdleMs: 30 * 60 * 1000,
  experimentalNewWorktreeCardStyle: true,
  experimentalAppRail: true,
  experimentalEphemeralVms: false,
  experimentalWslHosts: false
} satisfies Partial<GlobalSettings>
