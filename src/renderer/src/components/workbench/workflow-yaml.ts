import { parse as parseYaml, stringify as stringifyYaml } from 'yaml'
import {
  bugfixRegressionSchema,
  type BugfixRegression
} from '../../../../shared/automations/bugfix-regression'
import type {
  WorkflowCliShell,
  WorkflowNodeDef,
  WorkflowNodeKind,
  WorkflowPreset
} from './workflow-presets'

const REGRESSION_WORKFLOW_NODES: readonly WorkflowNodeDef[] = [
  {
    id: 'locate',
    kind: 'analyze',
    defaultLabel: 'Locate Root Cause',
    defaultDescription: 'Trace failure path and reproduce issue'
  },
  {
    id: 'fix',
    kind: 'implement',
    defaultLabel: 'Apply Fix',
    defaultDescription: 'Patch root cause with minimal diff'
  },
  {
    id: 'regression',
    kind: 'verify',
    defaultLabel: 'Regression Check',
    defaultDescription: 'Verify fix and ensure no regressions'
  },
  {
    id: 'accept',
    kind: 'accept',
    defaultLabel: 'Accept',
    defaultDescription: 'Final review and acceptance confirmation'
  }
]

type RawYamlStep = {
  id?: unknown
  name?: unknown
  kind?: unknown
  shell?: unknown
  agent?: unknown
  model?: unknown
  prompt?: unknown
  run?: unknown
  repairFor?: unknown
  description?: unknown
}

type RawYamlWorkflow = {
  regression?: unknown
  verify?: unknown
  name?: unknown
  description?: unknown
  steps?: unknown
}

function normalizeShell(raw: unknown): WorkflowCliShell | undefined {
  if (typeof raw !== 'string') {
    return undefined
  }
  const shell = raw.trim()
  switch (shell) {
    case 'auto':
    case 'powershell':
    case 'pwsh':
    case 'cmd':
    case 'bash':
    case 'sh':
    case 'wsl':
      return shell
    default:
      return undefined
  }
}

function normalizeKind(raw: unknown): WorkflowNodeKind {
  if (typeof raw !== 'string') {
    return 'implement'
  }
  switch (raw) {
    case 'analyze':
    case 'implement':
    case 'verify':
    case 'accept':
    case 'commit':
    case 'cli':
      return raw
    default:
      return 'implement'
  }
}

export function parseWorkflowYaml(
  content: string,
  fileName: string,
  filePath: string
): WorkflowPreset | null {
  try {
    const doc: RawYamlWorkflow | null = parseYaml(content)
    if (!doc || typeof doc !== 'object') {
      return null
    }
    const projectVerify =
      /^bugfix\.ya?ml$/i.test(fileName) && !doc.steps && typeof doc.verify === 'string'
        ? doc.verify.trim()
        : undefined
    if (doc.regression !== undefined || (projectVerify && projectVerify.length <= 4000)) {
      const baseName = fileName.replace(/\.(ya?ml)$/i, '')
      return {
        id: `yaml:${fileName}`,
        filePath,
        custom: true,
        defaultName: typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : baseName,
        defaultDescription:
          typeof doc.description === 'string' && doc.description.trim()
            ? doc.description.trim()
            : 'Reproduce root cause, apply minimal fix, run regression checks, and accept.',
        nodes: REGRESSION_WORKFLOW_NODES,
        ...(doc.regression !== undefined
          ? { regression: bugfixRegressionSchema.parse(doc.regression) }
          : { projectVerify })
      }
    }
    if (!Array.isArray(doc.steps)) {
      return null
    }
    const nodes: WorkflowNodeDef[] = doc.steps
      .filter((s): s is RawYamlStep => Boolean(s) && typeof s === 'object')
      .map((step, index) => {
        const label =
          typeof step.name === 'string' && step.name.trim() ? step.name.trim() : `Step ${index + 1}`
        const id =
          typeof step.id === 'string' && step.id.trim() ? step.id.trim() : `step-${index + 1}`
        const kind = normalizeKind(step.kind ?? (step.run ? 'cli' : 'implement'))
        const instruction =
          typeof step.run === 'string' && step.run.trim()
            ? step.run.trim()
            : typeof step.prompt === 'string' && step.prompt.trim()
              ? step.prompt.trim()
              : undefined
        const desc =
          typeof step.description === 'string' && step.description.trim()
            ? step.description.trim()
            : (instruction ?? label)
        const shell = normalizeShell(step.shell)
        const agent =
          typeof step.agent === 'string' && step.agent.trim() ? step.agent.trim() : undefined
        const model =
          typeof step.model === 'string' && step.model.trim() ? step.model.trim() : undefined
        return {
          id,
          kind,
          defaultLabel: label,
          defaultDescription: desc,
          ...(kind === 'implement' && typeof step.repairFor === 'string' && step.repairFor.trim()
            ? { repairFor: step.repairFor.trim() }
            : {}),
          instruction,
          shell,
          agent,
          model
        }
      })

    if (nodes.length === 0) {
      return null
    }

    const baseName = fileName.replace(/\.(ya?ml)$/i, '')
    return {
      id: `yaml:${fileName}`,
      custom: true,
      filePath,
      defaultName: typeof doc.name === 'string' && doc.name.trim() ? doc.name.trim() : baseName,
      defaultDescription:
        typeof doc.description === 'string' && doc.description.trim()
          ? doc.description.trim()
          : nodes.map((n) => n.defaultLabel).join(' → '),
      nodes
    }
  } catch {
    return null
  }
}

export async function loadRepoYamlWorkflows(
  rootPath: string,
  connectionId?: string,
  reader?: {
    list: (dir: string) => Promise<{ name: string; isDirectory: boolean }[]>
    read: (file: string) => Promise<{ content: string; isBinary: boolean }>
  }
): Promise<WorkflowPreset[]> {
  const workflowsDir = `${rootPath.replace(/[\\/]+$/, '')}/.mio/workflows`
  try {
    const entries = await (reader
      ? reader.list(workflowsDir)
      : window.api.fs.readDir({ dirPath: workflowsDir, connectionId }))
    const yamlFiles = entries.filter(
      (entry) => !entry.isDirectory && /\.(ya?ml)$/i.test(entry.name)
    )
    const results = await Promise.all(
      yamlFiles.map(async (entry) => {
        const filePath = `${workflowsDir}/${entry.name}`
        try {
          const file = await (reader
            ? reader.read(filePath)
            : window.api.fs.readFile({ filePath, connectionId }))
          if (file.isBinary) {
            return null
          }
          const workflow = parseWorkflowYaml(file.content, entry.name, filePath)
          if (!workflow && /^bugfix\.ya?ml$/i.test(entry.name)) {
            const configurationError = `Check the workflow configuration in ${filePath}. Supply valid regression settings or workflow steps.`
            return {
              id: `yaml:${entry.name}`,
              defaultName: entry.name,
              defaultDescription: configurationError,
              configurationError,
              filePath,
              custom: true,
              nodes: []
            } satisfies WorkflowPreset
          }
          return workflow
        } catch {
          return null
        }
      })
    )
    return results.filter((item): item is WorkflowPreset => item !== null)
  } catch {
    return []
  }
}

export function serializeWorkflowYaml(
  name: string,
  description: string,
  nodes: readonly WorkflowNodeDef[],
  regression?: BugfixRegression
): string {
  if (regression) {
    return stringifyYaml({ name, description, regression })
  }
  const doc = {
    name,
    description,
    steps: nodes.map((n) => ({
      id: n.id,
      name: n.defaultLabel,
      kind: n.kind,
      ...(n.repairFor ? { repairFor: n.repairFor } : {}),
      ...(n.shell && n.shell !== 'auto' ? { shell: n.shell } : {}),
      ...(n.agent ? { agent: n.agent } : {}),
      ...(n.model ? { model: n.model } : {}),
      ...(n.kind === 'verify' || n.kind === 'cli'
        ? n.instruction
          ? { run: n.instruction }
          : {}
        : n.instruction
          ? { prompt: n.instruction }
          : {})
    }))
  }
  return stringifyYaml(doc)
}

export function buildSampleWorkflowYaml(name: string): string {
  return `# Mio Workflow YAML 配置 (存放于 .mio/workflows/*.yml)
# kind 可选值: analyze | implement | verify | accept | commit | cli
# - AI 节点使用 prompt，可选指定 agent / model
# - cli / verify 节点可使用 run 执行本地命令（不调用大模型）
name: ${name}
description: Analyze requirement, implement changes, verify checks, and accept
steps:
  - id: analyze
    name: Analyze
    kind: analyze
    prompt: Break down the requirement and locate target files
  - id: implement
    name: Implement
    kind: implement
    prompt: Implement changes cleanly in the isolated worktree
  - id: verify
    name: Verify
    kind: verify
    run: pnpm tc
  - id: accept
    name: Accept
    kind: accept
    prompt: Review diff and confirm acceptance
`
}
