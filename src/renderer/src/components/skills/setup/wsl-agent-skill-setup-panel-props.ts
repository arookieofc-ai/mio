import type { AgentSkillSetupPanelCommonProps } from './agent-skill-setup-panel-props'
// COMPAT(wsl-bridge): removed when WSL runs as an miod host.
import type { ReactNode } from 'react'
type SkillPrerequisiteStatus = Awaited<ReturnType<typeof window.api.cli.getInstallStatus>>

export type WslAgentSkillSetupPanelProps = AgentSkillSetupPanelCommonProps & {
  command: string
  installedCommand?: string
  terminalTitle: string
  terminalAriaLabel: string
  terminalWorktreeId: string
  terminalHeightPx?: number
  terminalShellOverride?: string
  leading?: ReactNode
  preInstallNotice?: ReactNode
  getPrerequisiteStatus?: () => Promise<SkillPrerequisiteStatus>
  isPrerequisiteAvailable?: (status: SkillPrerequisiteStatus) => boolean
  onBeforeOpenTerminal?: () => void | Promise<void>
  openingHint?: ReactNode
  footer?: ReactNode
}
