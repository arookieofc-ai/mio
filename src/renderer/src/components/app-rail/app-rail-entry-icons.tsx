import {
  Blocks,
  BookOpen,
  Bot,
  CalendarCheck2,
  CalendarClock,
  Files,
  Layers,
  LayoutDashboard,
  List,
  MessageSquare,
  Network,
  Smartphone,
  Workflow
} from 'lucide-react'
import type { AppRailDestinationId } from './app-rail-layout'

export type RailEntry =
  | AppRailDestinationId
  | 'workspaces'
  | 'agents'
  | 'chat'
  | 'bots'
  | 'workbench'

const entryIcons = {
  workspaces: Layers,
  chat: MessageSquare,
  workbench: Workflow,
  agents: LayoutDashboard,
  agenda: CalendarCheck2,
  architecture: Network,
  bots: Bot,
  tasks: List,
  automations: CalendarClock,
  artifacts: Files,
  skills: BookOpen,
  plugins: Blocks,
  mobile: Smartphone
} satisfies Record<RailEntry, typeof Workflow>

export function renderRailEntryIcon(
  id: RailEntry,
  size: number,
  strokeWidth?: number,
  className?: string
): React.JSX.Element {
  const Icon = entryIcons[id]
  return <Icon size={size} strokeWidth={strokeWidth} className={className} aria-hidden />
}
