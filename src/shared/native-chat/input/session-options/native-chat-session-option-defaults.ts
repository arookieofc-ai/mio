import { resolveAgentChoiceLayers } from '../../../agent-launch/choices/agent-choice-layers'
import { isTuiAgent } from '../../../agent-launch/catalog/tui-agent-config'
import type { AgentType } from '../../../agent-status/contracts/agent-status-types'
import {
  configuredChatPermissionMode,
  type NewChatPermissionSettings
} from '../../../agent-launch/permissions/agent-chat-permission-mode'
import { AGENT_CHAT_PERMISSION_MODE_OPTION_ID } from '../../../agent-launch/permissions/agent-chat-permission-mode-option-id'
import type { GlobalSettings } from '../../../settings/global-settings-types'
import {
  findCatalogModel,
  getAgentSessionOptionCatalog,
  sessionOptionValueIsValid
} from '../../../agent-session/options/agent-session-option-catalog'
import type {
  NativeChatSessionOptionSettingsMutation,
  PersistedNativeChatSessionOptions,
  SessionOptionValue
} from '../native-chat-session-options'
import {
  narrowStructuredLaunchSeedOptions,
  parseStructuredLaunchSeedOptions
} from './structured-launch-seed-options'
import { ANTIGRAVITY_LEVEL_SUFFIX } from '../../../agent-session/options/catalog-providers/agent-session-option-catalog-antigravity'
import { confirmsListedEffortAtSend } from '../../../agent-session/options/model-catalog/agent-model-catalog-ownership'

export {
  STRUCTURED_LAUNCH_OPTION_IDS,
  STRUCTURED_LAUNCH_SEED_OPTION_IDS,
  narrowStructuredLaunchSeedOptions,
  parseStructuredLaunchSeedOptions
} from './structured-launch-seed-options'

export function resolveNativeChatSessionOptionDefaults(
  persisted: PersistedNativeChatSessionOptions | null | undefined,
  agent: AgentType,
  modelOverride?: string
): Record<string, SessionOptionValue> | undefined {
  const entry = persisted?.[agent]
  // Preserve CLI-configured defaults until the user explicitly selects a model that authorizes launch flags.
  const candidate = modelOverride ?? entry?.model
  const modelId = typeof candidate === 'string' && candidate.trim() ? candidate : undefined
  if (!modelId) {
    return undefined
  }
  const values: Record<string, SessionOptionValue> = { model: modelId }
  const storedValues = entry?.valuesByModel?.[modelId]
  if (storedValues && typeof storedValues === 'object') {
    for (const [id, value] of Object.entries(storedValues)) {
      // A send may refuse a saved level for this agent, so each chat picks its own.
      if (
        sessionOptionValueIsValid(value) &&
        !(id === 'effort' && confirmsListedEffortAtSend(agent))
      ) {
        values[id] = value
      }
    }
  }
  return values
}

/** The saved selection a structured create seeds into its string-valued reservation. */
export function resolveStructuredLaunchSeedOptions(
  persisted: PersistedNativeChatSessionOptions | null | undefined,
  agent: AgentType
): Record<string, string> | undefined {
  return narrowStructuredLaunchSeedOptions(resolveNativeChatSessionOptionDefaults(persisted, agent))
}

/** Only interactive Codex chats fall back to a remembered pair when Settings leaves the model open. */
export function structuredLaunchSeedOptions(
  settings:
    | (Pick<
        GlobalSettings,
        'nativeChatSessionOptions' | 'nativeChatPermissionMode' | 'agentLaunchChoices'
      > &
        NewChatPermissionSettings)
    | null
    | undefined,
  agent: AgentType,
  source: 'chat' | 'configured' = 'configured'
): Record<string, string> | undefined {
  const remembered =
    source === 'chat' && agent === 'codex' && !settings?.agentLaunchChoices?.codex?.model
      ? resolveStructuredLaunchSeedOptions(
          { codex: settings?.nativeChatSessionOptions?.codex?.interactive },
          agent
        )
      : undefined
  const choices = isTuiAgent(agent)
    ? resolveAgentChoiceLayers({
        agent,
        argumentOwner: 'defaults',
        defaults: settings?.agentLaunchChoices?.[agent],
        ...(remembered?.model
          ? {
              remembered: {
                model: remembered.model,
                options: remembered.effort ? { effort: remembered.effort } : {}
              }
            }
          : {})
      })
    : undefined
  const selection = choices
    ? parseStructuredLaunchSeedOptions({ ...choices.options, model: choices.model })
    : remembered
  const permissionMode = configuredChatPermissionMode(agent, undefined, settings)
  return permissionMode
    ? { ...selection, [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permissionMode }
    : selection
}

/** What a new chat seeds when picked onto `requested.model`: that model's saved `valuesByModel`
 *  entry and any Settings > Agents defaults that apply to it, with explicit overrides on top. */
export function structuredLaunchModelSeedOptions(
  settings: Parameters<typeof structuredLaunchSeedOptions>[0],
  agent: AgentType,
  requested: Readonly<Record<string, string>> & { model: string }
): Record<string, string> {
  // A leveled Antigravity id names its effort, so saved or default effort must not override it (#45701).
  if (agent === 'antigravity' && ANTIGRAVITY_LEVEL_SUFFIX.test(requested.model)) {
    return { ...requested }
  }
  const remembered = narrowStructuredLaunchSeedOptions(
    resolveNativeChatSessionOptionDefaults(
      settings?.nativeChatSessionOptions,
      agent,
      requested.model
    )
  )
  const agentDefaults = isTuiAgent(agent) ? settings?.agentLaunchChoices?.[agent] : undefined
  const defaults =
    agentDefaults && (agentDefaults.model === undefined || agentDefaults.model === requested.model)
      ? agentDefaults
      : undefined
  const choices = isTuiAgent(agent)
    ? resolveAgentChoiceLayers({
        agent,
        argumentOwner: 'defaults',
        defaults,
        remembered: {
          model: remembered?.model,
          options: Object.fromEntries(
            Object.entries(remembered ?? {}).filter(([key]) => key !== 'model')
          )
        },
        explicit: {
          model: requested.model,
          options: Object.fromEntries(Object.entries(requested).filter(([key]) => key !== 'model'))
        }
      })
    : undefined
  const selection = choices
    ? parseStructuredLaunchSeedOptions({ ...choices.options, model: choices.model })
    : { ...remembered, ...requested }
  return selection ?? { ...requested }
}

/** The owner's explicit new-chat choice for `agent` (Settings > Agents), without the selection
 *  remembered from their last chat pick or the permission default. Unattended work starts on this, so
 *  a model the owner happened to pick in some chat never decides what a background run uses. */
export function explicitStructuredLaunchSeedOptions(
  settings: Parameters<typeof structuredLaunchSeedOptions>[0],
  agent: AgentType
): Record<string, string> | undefined {
  const { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: _permission, ...seed } =
    structuredLaunchSeedOptions(
      settings ? { ...settings, nativeChatSessionOptions: undefined } : settings,
      agent
    ) ?? {}
  return Object.keys(seed).length > 0 ? seed : undefined
}

/** Apply settled picks in one pass for surfaces replacing the whole record, so later picks cannot drop earlier ones. */
export function applyNativeChatSessionOptionPicks(args: {
  persisted: PersistedNativeChatSessionOptions | null | undefined
  agent: AgentType
  picks: Extract<NativeChatSessionOptionSettingsMutation, { type: 'apply-picks' }>['picks']
}): PersistedNativeChatSessionOptions {
  let persisted = args.persisted ?? {}
  for (const pick of args.picks) {
    persisted = updateNativeChatSessionOptionDefaults({ persisted, agent: args.agent, ...pick })
  }
  return persisted
}

/** Applies user picks; null means the saved selection stays unchanged. */
export function applyNativeChatSessionOptionSettingsMutation(
  persisted: PersistedNativeChatSessionOptions | null | undefined,
  mutation: NativeChatSessionOptionSettingsMutation
): PersistedNativeChatSessionOptions | null {
  if (mutation.type === 'apply-picks') {
    if (mutation.agent !== 'codex') {
      return applyNativeChatSessionOptionPicks({
        persisted,
        agent: mutation.agent,
        picks: mutation.picks
      })
    }
    const picks = mutation.picks.filter(
      ({ optionId }) => optionId === 'model' || optionId === 'effort'
    )
    if (!picks.length) {
      return null
    }
    const codex = persisted?.codex
    const next = applyNativeChatSessionOptionPicks({
      persisted: { codex: codex?.interactive },
      agent: 'codex',
      picks
    })
    return { ...persisted, codex: { ...codex, interactive: next.codex } }
  }
  // Older clients still send catalog-based clearing; observations cannot change a saved pick.
  return null
}

export function updateNativeChatSessionOptionDefaults(args: {
  persisted: PersistedNativeChatSessionOptions | null | undefined
  agent: AgentType
  modelId: string
  optionId: string
  value: SessionOptionValue
  /** Adopt by default or no launch can use the option. Picker withholds unconfirmed CLI-default guesses:
   * adopting one would emit -m on later launches and can fail on accounts lacking that model. */
  adoptModelAsLaunchDefault?: boolean
}): PersistedNativeChatSessionOptions {
  const currentAgent = args.persisted?.[args.agent]
  const currentModelValues = currentAgent?.valuesByModel?.[args.modelId] ?? {}
  const valuesByModel = {
    ...currentAgent?.valuesByModel,
    ...(args.optionId === 'model'
      ? {}
      : {
          [args.modelId]: { ...currentModelValues, [args.optionId]: args.value }
        })
  }
  return {
    ...args.persisted,
    [args.agent]: {
      ...currentAgent,
      ...(args.adoptModelAsLaunchDefault === false
        ? {}
        : { model: args.optionId === 'model' ? String(args.value) : args.modelId }),
      valuesByModel
    }
  }
}

/** A different model drops the prior model’s options, keeping the chat’s permission choice. Without
 *  a requested `model` the result only overlays the shown selection. */
export function structuredLaunchRequestedOptions(selection: {
  explicit?: Readonly<Record<string, string>>
  held: Readonly<Record<string, string>>
  seed?: Readonly<Record<string, string>>
}): Readonly<Record<string, string>> | undefined {
  const { explicit, held, seed } = selection
  if (!explicit) {
    return undefined
  }
  const changed = held.model !== undefined && held.model !== explicit.model
  const permissionMode =
    explicit[AGENT_CHAT_PERMISSION_MODE_OPTION_ID] ?? seed?.[AGENT_CHAT_PERMISSION_MODE_OPTION_ID]
  return {
    ...(permissionMode ? { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: permissionMode } : {}),
    ...(explicit.interactionMode ? { interactionMode: explicit.interactionMode } : {}),
    ...(changed ? {} : explicit),
    ...held
  }
}

/** A create without model replacement overlays the remembered effort onto a named Claude/Codex
 *  model; the catalog default approximates omission there. */
export function structuredLaunchCompatibleOptions(
  agent: AgentType,
  requested: Readonly<Record<string, string>>
): Readonly<Record<string, string>> {
  if (
    (agent !== 'claude' && agent !== 'codex') ||
    !requested.model ||
    requested.effort !== undefined
  ) {
    return requested
  }
  const catalog = getAgentSessionOptionCatalog(agent)
  const options =
    catalog && (findCatalogModel(catalog, requested.model)?.options ?? catalog.unknownModelOptions)
  const effort = options?.find((option) => option.id === 'effort')
  return effort?.kind.type === 'select' && effort.kind.defaultValue
    ? { ...requested, effort: effort.kind.defaultValue }
    : requested
}

export function seededPermissionMode(
  options: Readonly<Record<string, string>> | undefined
): Record<string, string> {
  const mode = options?.[AGENT_CHAT_PERMISSION_MODE_OPTION_ID]
  return mode ? { [AGENT_CHAT_PERMISSION_MODE_OPTION_ID]: mode } : {}
}
