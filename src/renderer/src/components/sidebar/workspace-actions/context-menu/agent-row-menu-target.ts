import { createContext, useContext, type HTMLAttributes } from 'react'
import type { DashboardAgentRow } from '@/components/dashboard/rows/dashboard-agent-row'

/** The agent row a workspace card's menu opened on. */
export type AgentRowMenuTarget = {
  event: Event
  agent: DashboardAgentRow
}

export const AgentRowMenuTargetContext = createContext<
  ((target: AgentRowMenuTarget) => void) | null
>(null)

/** Reports a row's context menu in the same event pass that opens the workspace menu. */
export function useAgentRowMenuTrigger(
  agent: DashboardAgentRow,
  sendTargetStatus: string | undefined
): HTMLAttributes<HTMLElement> | undefined {
  const report = useContext(AgentRowMenuTargetContext)
  if (!report || sendTargetStatus !== undefined) {
    return undefined
  }
  return {
    onContextMenuCapture: (event) => report({ event: event.nativeEvent, agent })
  }
}
