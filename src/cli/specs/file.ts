import type { CommandSpec } from '../discovery/command-spec'
import { CLI_GLOBAL_FLAGS as GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'

export const FILE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['file', 'context'],
    summary: 'Ask the active editor for one approved snapshot',
    usage: 'mio file context <selection|files|diagnostics> [--worktree <selector>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'scope', 'worktree'],
    positionalArgs: ['scope'],
    notes: [
      'Enable context requests in the Mio source editor. Each request shows a preview and needs approval within 45 seconds.',
      'Selection includes unsaved text. Files lists workspace-relative paths without file content. Diagnostics apply to the current file.',
      'Remote calls require --worktree. For an MCP client, use mio mcp editor.'
    ],
    examples: [
      'mio file context selection --json',
      'mio file context files',
      'mio file context diagnostics --worktree active'
    ]
  },
  {
    path: ['file', 'semantic'],
    summary: 'Rank local project paths by meaning and optionally select source excerpts',
    usage:
      'mio file semantic <query> [--worktree <selector>] [--path <directory>] [--limit <n>] [--context-chars <n>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'query', 'worktree', 'path', 'limit', 'context-chars'],
    positionalArgs: ['query'],
    notes: [
      'Requires a local workspace. Sends the query and sampled file paths to a trusted local Ollama server on 127.0.0.1:11434 running bge-m3:latest. No automatic model download. Falls back to Quick Open path matches without excerpts when unavailable.',
      'Large inventories are sampled. Use --path to narrow the search to a project-relative directory. Omit --context-chars to search paths only.',
      'With a positive context budget, up to 20 candidate source files contribute their first 4096 bytes to the same local model. Review returned excerpts before sharing them.'
    ],
    examples: [
      'mio file semantic "terminal graphics" --limit 5',
      'mio file semantic "media preview" --path mobile/src --context-chars 1200 --json'
    ]
  },
  {
    path: ['file', 'open'],
    summary:
      'Open a file as a tab in its worktree without changing your view; --focus brings you to it',
    usage:
      'mio file open <path> [--line <n> [--column <n>]] [--worktree <selector>] [--focus] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'path', 'line', 'column', 'worktree', 'focus'],
    positionalArgs: ['path'],
    notes: [
      '--line and --column use 1-based positions; --column requires --line. Without --focus, the position is applied when you select the file. Markdown opens in source view for positioning. Older hosts open the file without positioning.',
      'The file opens as a tab in that worktree without changing what you are looking at, even in the worktree on screen. --focus brings you to it; agents should pass --focus only when the user asked to see the file.',
      'The path may be relative to the selected worktree or an absolute path inside that worktree. A leading ./ or ../ resolves from the current directory locally. When --worktree is omitted, local CLI calls infer the current Mio worktree from cwd.',
      'A server with no app window (`mio serve`, miod) cannot open tabs, so this fails with renderer_unavailable and opens nothing.'
    ],
    examples: [
      'mio file open src/App.tsx',
      'mio file open src/App.tsx --line 42 --column 7 --focus',
      'mio file open --path docs/readme.md --worktree active --focus'
    ]
  },
  {
    path: ['file', 'diff'],
    summary:
      'Open a file diff as a tab in its worktree without changing your view; --focus brings you to it',
    usage: 'mio file diff <path> [--staged] [--worktree <selector>] [--focus] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'path', 'staged', 'worktree', 'focus'],
    positionalArgs: ['path'],
    notes: [
      'The file opens as a tab in that worktree without changing what you are looking at, even in the worktree on screen. --focus brings you to it; agents should pass --focus only when the user asked to see the file.',
      'Diffs default to unstaged changes. Pass --staged to open the staged source-control diff.',
      'The path may be relative to the selected worktree or an absolute path inside that worktree. A leading ./ or ../ resolves from the current directory locally.'
    ],
    examples: [
      'mio file diff src/App.tsx',
      'mio file diff --path package.json --staged --worktree branch:feature'
    ]
  },
  {
    path: ['file', 'open-changed'],
    summary:
      'Open all git-changed files as tabs without changing your view; --focus brings you to them',
    usage:
      'mio file open-changed [--mode edit|diff|both] [--worktree <selector>] [--focus] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'mode', 'worktree', 'focus'],
    notes: [
      'The files open as tabs in that worktree without changing what you are looking at, even in the worktree on screen. --focus brings you to them; agents should pass --focus only when the user asked to see the files.',
      'For v1, changed files come from git status for the selected worktree.',
      'The default mode is diff. Edit mode skips deleted files because there is no file to open.'
    ],
    examples: [
      'mio file open-changed',
      'mio file open-changed --mode both',
      'mio file open-changed --mode diff --worktree active'
    ]
  }
]
