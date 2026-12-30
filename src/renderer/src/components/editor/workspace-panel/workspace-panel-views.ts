import {
  ListChecks,
  ListTodo,
  Play,
  SearchCode,
  SquareTerminal,
  type LucideIcon
} from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'

export const WORKSPACE_PANEL_VIEW_IDS = [
  'terminal',
  'project-problems',
  'project-run',
  'references',
  'todo'
] as const
export type WorkspacePanelView = (typeof WORKSPACE_PANEL_VIEW_IDS)[number]

export const WORKSPACE_PANEL_ICONS = {
  terminal: SquareTerminal,
  'project-problems': ListChecks,
  'project-run': Play,
  references: SearchCode,
  todo: ListTodo
} satisfies Record<WorkspacePanelView, LucideIcon>

export function isWorkspacePanelView(id: string): id is WorkspacePanelView {
  return Object.hasOwn(WORKSPACE_PANEL_ICONS, id)
}

export function getWorkspacePanelLabel(view: WorkspacePanelView, t: Translate): string {
  switch (view) {
    case 'terminal':
      return t('workspacePanel.terminal', 'Terminal')
    case 'project-problems':
      return t('workspacePanel.problems', 'Problems')
    case 'project-run':
      return t('workspacePanel.output', 'Task output')
    case 'references':
      return t('ideReferences.panel', 'References')
    case 'todo':
      return t('workspaceTodo.panel', 'TODO')
  }
}
