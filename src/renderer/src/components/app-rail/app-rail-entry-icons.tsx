import {
  Blocks,
  BookOpen,
  Bot,
  CalendarCheck2,
  Files,
  Layers,
  List,
  MessageSquare,
  Network,
  Smartphone,
  Workflow
} from 'lucide-react'
import { WORKSPACE_PANEL_ICONS } from '@/components/editor/workspace-panel/workspace-panel-views'
import type { AppRailOrderableId } from './app-rail-order'

export type RailEntry = AppRailOrderableId

const entryIcons = {
  ...WORKSPACE_PANEL_ICONS,
  workspaces: Layers,
  chat: MessageSquare,
  workbench: Workflow,
  agenda: CalendarCheck2,
  architecture: Network,
  bots: Bot,
  tasks: List,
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
