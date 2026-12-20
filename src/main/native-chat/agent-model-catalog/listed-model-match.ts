import type { AgentSessionModelOption } from '../../../shared/agent-session/options/model-catalog/agent-session-model-option'
import { listedModelDescribing } from '../../../shared/agent-session/options/model-catalog/structured-agent-session-listed-model'
import { antigravityListedFamilySelection } from '../../acp/acp-dialects/antigravity-dialect'
import { CURSOR_ACP_DIALECT } from '../../acp/acp-dialects/cursor-dialect'

export type ListedModelMatch = {
  row: AgentSessionModelOption
  impliedEffort?: string
  impliedFastMode?: boolean
}

/** Matches a requested model ID against verified listed rows for a provider catalog agent. */
export function matchListedModel(
  agent: string,
  modelId: string,
  models: readonly AgentSessionModelOption[]
): ListedModelMatch | null {
  const find = (id: string | undefined) => (id ? models.find((row) => row.id === id) : undefined)
  const exact = find(modelId)
  if (exact) {
    return { row: exact }
  }
  if (agent === 'claude') {
    const row = listedModelDescribing(models, undefined, modelId)
    return row ? { row } : null
  }
  if (agent === 'antigravity') {
    const selected = antigravityListedFamilySelection({ model: modelId }, models)
    const row = find(selected?.model)
    return row ? { row, ...(selected?.effort ? { impliedEffort: selected.effort } : {}) } : null
  }
  if (agent === 'cursor') {
    const mapped = find(CURSOR_ACP_DIALECT.chatModelIds?.get(modelId))
    const res = mapped
      ? null
      : CURSOR_ACP_DIALECT.unlistedChatModel?.(
          modelId,
          models.map((row) => row.id)
        )
    const row = mapped ?? find(res?.model)
    return row
      ? {
          row,
          ...(res?.effort ? { impliedEffort: res.effort } : {}),
          ...(res?.fastMode === 'true' ? { impliedFastMode: true } : {})
        }
      : null
  }
  return null
}
