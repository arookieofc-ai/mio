import {
  Blocks,
  BookOpen,
  Bot,
  CalendarClock,
  Files,
  LayoutDashboard,
  List,
  MessageSquare,
  Network,
  Smartphone,
  Workflow
} from 'lucide-react'
import type { AppRailDestinationId } from './app-rail-layout'

export type RailEntry = AppRailDestinationId | 'agents' | 'chat' | 'bots' | 'workbench'

const entryIcons = {
  chat: MessageSquare,
  workbench: Workflow,
  agents: LayoutDashboard,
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
