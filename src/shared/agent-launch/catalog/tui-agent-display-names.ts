/** English names for shared/nonlocalized keybinding surfaces; keep aligned with renderer agent-catalog.tsx labels. */
const displayNames = {
  claude: 'Claude',
  'claude-agent-teams': 'Claude Agent Teams', // Claude Code Agent Teams via Mio native panes
  codebuddy: 'CodeBuddy',
  openclaude: 'OpenClaude',
  codex: 'Codex',
  devin: 'Devin',
  ante: 'Ante', // Ante (Antigma Labs)
  trae: 'Trae',
  muse: 'Muse', // Muse (Meta `muse` CLI)
  dsh: 'DeepSeek Harness', // DeepSeek Harness (`dsh`, launched through its `dsh-tui` terminal profile)
  zcode: 'ZCode', // ZCode (Z.ai `zcode` CLI)
  autohand: 'Autohand Code',
  opencode: 'OpenCode',
  opencode2: 'OpenCode 2', // OpenCode 2 beta
  'mimo-code': 'MiMo Code',
  pi: 'Pi', // Pi (pi.dev)
  omp: 'OMP', // OMP (omp.sh)
  'prime-agent': 'Prime Agent', // Prime Agent (Prime Intellect)
  qoder: 'Qoder CLI',
  'qoder-cn': 'Qoder CLI China', // Qoder CLI China
  antigravity: 'Antigravity',
  aider: 'Aider',
  goose: 'Goose',
  amp: 'Amp',
  kilo: 'Kilocode', // Kilocode
  kiro: 'Kiro',
  crush: 'Charm', // Charm/Crush
  aug: 'Auggie', // Augment/Auggie
  cline: 'Cline', // Cline
  codebuff: 'Codebuff',
  freebuff: 'Freebuff',
  'command-code': 'Command Code',
  continue: 'Continue',
  cursor: 'Cursor',
  droid: 'Droid', // Factory Droid
  kimi: 'Kimi',
  'mistral-vibe': 'Mistral Vibe',
  'qwen-code': 'Qwen Code',
  rovo: 'Rovo Dev', // Rovo Dev
  hermes: 'Hermes', // Hermes Agent
  openclaw: 'OpenClaw',
  copilot: 'GitHub Copilot',
  grok: 'Grok',
  jcode: 'Jcode'
}

export type TuiAgent = keyof typeof displayNames
export const TUI_AGENT_DISPLAY_NAMES: Record<TuiAgent, string> = displayNames

/** Derive the exhaustive list here so shared modules need no renderer import. */
export const ALL_TUI_AGENTS = Object.keys(TUI_AGENT_DISPLAY_NAMES) as readonly TuiAgent[]

/** The display name of `agent`, or null when it names no TUI agent. */
export function tuiAgentDisplayName(agent: string): string | null {
  return Object.entries(TUI_AGENT_DISPLAY_NAMES).find(([id]) => id === agent)?.[1] ?? null
}
