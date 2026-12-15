import { parseClaudeModelList } from '../../../agent-session/options/model-catalog/claude-model-list-probe'
import { scanTextFields } from '../../../text/scan-text-fields'
import { labelFromModelId } from '../../../agent-session/options/model-catalog/model-id-label'
import type { CommitMessageModel, ThinkingLevel } from './commit-message-agent-spec'
import { iterateTextLines as iterateModelOutputLines } from '../../../text/text-lines'

export const BASIC_THINKING_LEVELS: ThinkingLevel[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' }
]

export const OPENAI_THINKING_LEVELS: ThinkingLevel[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'Extra High' }
]

export const CLAUDE_THINKING_LEVELS: ThinkingLevel[] = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'xhigh', label: 'Extra High' },
  { id: 'max', label: 'Max' }
]

export function modelsWithThinkingLevels(
  models: readonly (readonly [id: string, label: string])[],
  thinkingLevels: ThinkingLevel[]
): CommitMessageModel[] {
  return models.map(([id, label]) => ({ id, label, thinkingLevels, defaultThinkingLevel: 'low' }))
}

function uniqueModels(models: CommitMessageModel[]): CommitMessageModel[] {
  const seen = new Set<string>()
  return models.filter((model) => {
    if (!model.id || seen.has(model.id)) {
      return false
    }
    seen.add(model.id)
    return true
  })
}

export function withOpenAiThinking(
  id: string
): Pick<CommitMessageModel, 'thinkingLevels' | 'defaultThinkingLevel'> {
  return /(?:gpt-5|codex)/i.test(id)
    ? { thinkingLevels: OPENAI_THINKING_LEVELS, defaultThinkingLevel: 'low' }
    : {}
}

export function parseClaudeModels(stdout: string): CommitMessageModel[] {
  return uniqueModels(
    parseClaudeModelList(stdout).map((model) => {
      const thinkingLevels = CLAUDE_THINKING_LEVELS.filter((level) =>
        model.effortLevels.includes(level.id)
      )
      return {
        id: model.id,
        label: model.label,
        ...(model.description ? { description: model.description } : {}),
        ...(thinkingLevels.length > 0
          ? {
              thinkingLevels,
              defaultThinkingLevel: thinkingLevels.some((level) => level.id === 'low')
                ? 'low'
                : thinkingLevels[0].id
            }
          : {}),
        ...(model.supportsFastMode ? { supportsFastMode: true } : {}),
        ...(model.supportsAutoMode !== undefined
          ? { supportsAutoMode: model.supportsAutoMode }
          : {}),
        ...(model.resolvedModel ? { resolvedModel: model.resolvedModel } : {}),
        ...(model.isDefault ? { isDefault: true } : {})
      }
    })
  )
}

export function parseLineModels(stdout: string): CommitMessageModel[] {
  const models: CommitMessageModel[] = []
  for (const rawLine of iterateModelOutputLines(stdout)) {
    const id = rawLine.trim()
    if (id.length === 0 || id.includes(' ')) {
      continue
    }
    models.push({
      id,
      label: labelFromModelId(id),
      ...withOpenAiThinking(id)
    })
  }
  return uniqueModels(models)
}

export function parsePiModels(stdout: string): CommitMessageModel[] {
  const models: CommitMessageModel[] = []
  for (const rawLine of iterateModelOutputLines(stdout)) {
    const parts = scanTextFields(rawLine, 6)
    if (parts.length < 6 || parts[0] === 'provider') {
      continue
    }

    const [provider, model, , , thinking] = parts
    const id = `${provider}/${model}`
    models.push({
      id,
      label: `${labelFromModelId(provider)} ${labelFromModelId(model)}`,
      ...(thinking === 'yes'
        ? {
            thinkingLevels: [
              { id: 'off', label: 'Off' },
              { id: 'low', label: 'Low' },
              { id: 'medium', label: 'Medium' },
              { id: 'high', label: 'High' },
              { id: 'xhigh', label: 'Extra High' }
            ],
            defaultThinkingLevel: 'low'
          }
        : {})
    })
  }
  return uniqueModels(models)
}

export function parseCursorModels(stdout: string): CommitMessageModel[] {
  const models: CommitMessageModel[] = []
  for (const rawLine of iterateModelOutputLines(stdout)) {
    // Rows read `id - Name`, or a bare `id` when the model has no name, optionally ending in
    // `(current)`, `(default)` or `(current, default)`.
    const match =
      /^(\S+)(?:\s+-\s+(.+?))?(?:\s+\(((?:current|default)(?:,\s*(?:current|default))?)\))?$/i.exec(
        rawLine.trim()
      )
    if (!match || (!match[2] && !/^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/i.test(match[1]))) {
      continue
    }
    models.push({
      id: match[1],
      label: match[2] ?? match[1],
      ...(/default/i.test(match[3] ?? '') ? { isDefault: true } : {}),
      ...withOpenAiThinking(match[1])
    })
  }
  return uniqueModels(models)
}
