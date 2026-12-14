import type { BundledSkillPlan } from '../../../../../shared/skills/bundled/bundled-skill-plan'
import type { BundledSkillTarget } from '@/lib/skills/runtime/bundled-skill-target'
import type { ComponentProps, ReactNode } from 'react'
import type { LocalAgentRuntime } from '../../../lib/skills/runtime/skill-runtime-command'
import type { Button } from '../../ui/button'

type AgentSkillSetupPanelVariant = 'card' | 'inline' | 'row'

export type AgentSkillSetupPanelCommonProps = {
  title: string
  description: ReactNode
  // COMPAT(wsl-bridge): removed when WSL runs as an miod host.
  terminalRuntime?: LocalAgentRuntime
  installed: boolean
  loading: boolean
  error: string | null
  installDisabled?: boolean
  icon?: ReactNode
  variant?: AgentSkillSetupPanelVariant
  className?: string
  // Enclosing modals can own the title and status.
  hideHeader?: boolean
  showInstallWhenInstalled?: boolean
  showRecheckWhenInstalled?: boolean
  installLabel?: string
  installedInstallLabel?: string
  // Modal footers can promote Install to the primary action.
  installVariant?: ComponentProps<typeof Button>['variant']
  actionHint?: ReactNode
  onRecheck: () => void | Promise<unknown>
  // Freshness inventory is local-host-only.
  freshnessSkillName?: string
}

export type AgentSkillSetupPanelProps = AgentSkillSetupPanelCommonProps & {
  skillNames: readonly string[]
  target?: BundledSkillTarget | null
  // An installed copy may use another name (the legacy Linear skill).
  installedSkillNames?: readonly string[]
  leading?: ReactNode | ((complete: boolean) => ReactNode)
  onBeforeInstall?: () => void | Promise<void>
  footer?: ReactNode | ((plan: BundledSkillPlan | undefined) => ReactNode)
}
