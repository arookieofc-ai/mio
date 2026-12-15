import type { BugfixRegression } from '../../../../shared/automations/bugfix-regression'
export { useWorkflowSelectionStore } from './workflow-selection-store'

export type WorkflowNodeKind = 'analyze' | 'implement' | 'verify' | 'accept' | 'commit' | 'cli'
export type WorkflowCliShell = 'auto' | 'powershell' | 'pwsh' | 'cmd' | 'bash' | 'sh' | 'wsl'

export type WorkflowNodeDef = {
  id: string
  kind: WorkflowNodeKind
  labelKey?: string
  defaultLabel: string
  descriptionKey?: string
  defaultDescription: string
  instruction?: string
  repairFor?: string
  shell?: WorkflowCliShell
  agent?: string
  model?: string
}

export type WorkflowPreset = {
  configurationError?: string
  regression?: BugfixRegression
  projectVerify?: string
  id: string
  custom?: boolean
  filePath?: string
  nameKey?: string
  defaultName: string
  descriptionKey?: string
  defaultDescription: string
  nodes: readonly WorkflowNodeDef[]
}

export function resolvePresetLabel(
  p: WorkflowPreset,
  t: (key: string, defaultValue: string) => string
): string {
  return p.nameKey ? t(p.nameKey, p.defaultName) : p.defaultName
}

export function resolvePresetDescription(
  p: WorkflowPreset,
  t: (key: string, defaultValue: string) => string
): string {
  return p.descriptionKey ? t(p.descriptionKey, p.defaultDescription) : p.defaultDescription
}

export function resolveNodeLabel(
  n: WorkflowNodeDef,
  t: (key: string, defaultValue: string) => string
): string {
  return n.labelKey ? t(n.labelKey, n.defaultLabel) : n.defaultLabel
}
