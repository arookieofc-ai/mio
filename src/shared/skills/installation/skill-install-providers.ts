import type { TuiAgent } from '../../agent-launch/catalog/tui-agent'

/** Null segments use canonical .agents/skills without a separate placement; IDs match detected Mio agents. */
type SkillInstallProviderEntry = {
  id: TuiAgent
  displayName: string
  globalSegments: readonly string[] | null
  workspaceSegments: readonly string[] | null
  /** Env var relocating the agent's home (skills in `<home>/skills`). */
  homeEnv?: string
}

function canonicalProvider<Id extends TuiAgent>(
  id: Id,
  displayName: string
): {
  id: Id
  displayName: string
  globalSegments: null
  workspaceSegments: null
  homeEnv?: never
} {
  return { id, displayName, globalSegments: null, workspaceSegments: null }
}

export const SKILL_INSTALL_PROVIDERS = Object.freeze([
  canonicalProvider('codex', 'Codex'),
  {
    id: 'claude',
    displayName: 'Claude Code',
    globalSegments: ['.claude', 'skills'],
    workspaceSegments: ['.claude', 'skills'],
    homeEnv: 'CLAUDE_CONFIG_DIR'
  },
  // Project skills use the canonical root; only global scope needs separate placement.
  {
    id: 'cursor',
    displayName: 'Cursor',
    globalSegments: ['.cursor', 'skills'],
    workspaceSegments: null
  },
  // Droid also reads .agents/skills and warns when .factory/skills repeats a name.
  {
    id: 'droid',
    displayName: 'Droid',
    globalSegments: null,
    workspaceSegments: null
  },
  {
    id: 'continue',
    displayName: 'Continue',
    globalSegments: ['.continue', 'skills'],
    workspaceSegments: ['.continue', 'skills']
  },
  {
    id: 'trae',
    displayName: 'Trae',
    globalSegments: ['.trae-cn', 'skills'],
    workspaceSegments: ['.trae', 'skills']
  },
  {
    id: 'grok',
    displayName: 'Grok',
    globalSegments: ['.grok', 'skills'],
    workspaceSegments: ['.grok', 'skills'],
    homeEnv: 'GROK_HOME'
  },
  {
    id: 'aug',
    displayName: 'Augment',
    globalSegments: ['.augment', 'skills'],
    workspaceSegments: ['.augment', 'skills']
  },
  canonicalProvider('muse', 'Muse'),
  {
    id: 'zcode',
    displayName: 'ZCode',
    globalSegments: ['.zcode', 'skills'],
    workspaceSegments: null
  },
  {
    id: 'codebuddy',
    displayName: 'CodeBuddy',
    globalSegments: ['.codebuddy', 'skills'],
    workspaceSegments: ['.codebuddy', 'skills']
  },
  {
    id: 'kiro',
    displayName: 'Kiro',
    globalSegments: ['.kiro', 'skills'],
    workspaceSegments: ['.kiro', 'skills'],
    homeEnv: 'KIRO_HOME'
  },
  {
    id: 'antigravity',
    displayName: 'Antigravity',
    globalSegments: ['.gemini', 'config', 'skills'],
    workspaceSegments: null
  },
  // Install into OpenClaude’s own roots; native-chat skillSourceOwner uses a separate mapping.
  {
    id: 'openclaude',
    displayName: 'OpenClaude',
    globalSegments: ['.openclaude', 'skills'],
    workspaceSegments: ['.openclaude', 'skills'],
    homeEnv: 'OPENCLAUDE_CONFIG_DIR'
  },
  canonicalProvider('autohand', 'Autohand Code'),
  canonicalProvider('goose', 'Goose'),
  canonicalProvider('crush', 'Crush'),
  canonicalProvider('command-code', 'Command Code'),
  canonicalProvider('mistral-vibe', 'Mistral Vibe'),
  canonicalProvider('qwen-code', 'Qwen Code'),
  canonicalProvider('rovo', 'Rovo Dev'),
  canonicalProvider('openclaw', 'OpenClaw'),
  canonicalProvider('devin', 'Devin'),
  canonicalProvider('opencode', 'OpenCode'),
  canonicalProvider('pi', 'Pi'),
  canonicalProvider('amp', 'Amp'),
  canonicalProvider('kilo', 'Kilo Code'),
  canonicalProvider('cline', 'Cline'),
  canonicalProvider('kimi', 'Kimi'),
  canonicalProvider('copilot', 'GitHub Copilot'),
  canonicalProvider('opencode2', 'OpenCode 2'),
  canonicalProvider('mimo-code', 'MiMo Code'),
  canonicalProvider('omp', 'OMP'),
  canonicalProvider('prime-agent', 'Prime Agent'),
  canonicalProvider('qoder', 'Qoder'),
  canonicalProvider('qoder-cn', 'Qoder CN'),
  canonicalProvider('codebuff', 'Codebuff'),
  canonicalProvider('freebuff', 'Freebuff'),
  canonicalProvider('ante', 'Ante'),
  canonicalProvider('jcode', 'Jcode'),
  canonicalProvider('dsh', 'DeepSeek Harness')
] satisfies SkillInstallProviderEntry[])

export type SkillInstallProviderDefinition = (typeof SKILL_INSTALL_PROVIDERS)[number]
export type SkillInstallProviderId = SkillInstallProviderDefinition['id']

export function isSkillInstallProviderId(value: string): value is SkillInstallProviderId {
  return SKILL_INSTALL_PROVIDERS.some((provider) => provider.id === value)
}

/** Explicit choices include agents installed later; removal omits choices to clean every previously used root. */
export function selectedOrDetectedSkillProviders(
  detectedProviders: readonly string[],
  selectedProviders: readonly string[] | undefined
): readonly string[] {
  return selectedProviders ?? detectedProviders
}
