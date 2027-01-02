import type { Translate } from '@/i18n/use-translate'

const CATEGORY_LABELS = new Map<string, (t: Translate) => string>([
  [
    'system_prompt',
    (t) => t('components.native-chat.contextUsage.categories.systemPrompt', 'System prompt')
  ],
  [
    'system_tools',
    (t) => t('components.native-chat.contextUsage.categories.systemTools', 'System tools')
  ],
  [
    'system_tools_deferred',
    (t) => t('components.native-chat.contextUsage.categories.systemTools', 'System tools')
  ],
  ['mcp_tools', (t) => t('components.native-chat.contextUsage.categories.mcpTools', 'MCP tools')],
  [
    'mcp_tools_deferred',
    (t) => t('components.native-chat.contextUsage.categories.mcpTools', 'MCP tools')
  ],
  [
    'mcp_instructions',
    (t) => t('components.native-chat.contextUsage.categories.mcpInstructions', 'MCP instructions')
  ],
  [
    'custom_agents',
    (t) => t('components.native-chat.contextUsage.categories.customAgents', 'Custom agents')
  ],
  [
    'memory_files',
    (t) => t('components.native-chat.contextUsage.categories.memoryFiles', 'Memory files')
  ],
  ['skills', (t) => t('components.native-chat.contextUsage.categories.skills', 'Skills')],
  ['messages', (t) => t('components.native-chat.contextUsage.categories.messages', 'Messages')],
  [
    'autocompact_buffer',
    (t) =>
      t('components.native-chat.contextUsage.categories.autocompactBuffer', 'Autocompact buffer')
  ],
  [
    'compact_buffer',
    (t) => t('components.native-chat.contextUsage.categories.compactBuffer', 'Compact buffer')
  ],
  ['free_space', (t) => t('components.native-chat.contextUsage.categories.freeSpace', 'Free space')]
])

const CATEGORY_COLORS = new Map<string, { hue: string; dotClass: string }>([
  ['messages', { hue: 'var(--context-usage-1)', dotClass: 'bg-context-usage-1' }],
  ['system_tools', { hue: 'var(--context-usage-2)', dotClass: 'bg-context-usage-2' }],
  ['skills', { hue: 'var(--context-usage-3)', dotClass: 'bg-context-usage-3' }],
  ['memory_files', { hue: 'var(--context-usage-4)', dotClass: 'bg-context-usage-4' }],
  ['custom_agents', { hue: 'var(--context-usage-5)', dotClass: 'bg-context-usage-5' }],
  ['system_prompt', { hue: 'var(--context-usage-6)', dotClass: 'bg-context-usage-6' }],
  ['mcp_tools', { hue: 'var(--context-usage-7)', dotClass: 'bg-context-usage-7' }],
  ['mcp_instructions', { hue: 'var(--context-usage-8)', dotClass: 'bg-context-usage-8' }]
])

export const CONTEXT_USAGE_RESERVED_FILL =
  'bg-[repeating-linear-gradient(135deg,color-mix(in_srgb,var(--popover-foreground)_55%,transparent)_0_2px,transparent_2px_4px)]'

export function contextUsageCategoryLabel(
  row: { id?: string; name: string },
  t: Translate
): string {
  return (row.id ? CATEGORY_LABELS.get(row.id)?.(t) : undefined) ?? row.name
}

export function contextUsageCategoryColorClass(id?: string): string {
  return contextUsageCategoryColor(id)?.dotClass ?? 'bg-muted-foreground'
}

export function hasContextUsageCategoryColor(id?: string): boolean {
  return Boolean(id && CATEGORY_COLORS.has(id))
}

export function contextUsageCategoryColor(id?: string) {
  return id ? CATEGORY_COLORS.get(id) : undefined
}
