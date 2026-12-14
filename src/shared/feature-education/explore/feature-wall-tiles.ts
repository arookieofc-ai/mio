import type { CopyTranslate } from '../../i18n/english-translate'

export type FeatureWallTileId =
  | 'tile-01'
  | 'tile-02'
  | 'tile-03'
  | 'tile-04'
  | 'tile-05'
  | 'tile-06'
  | 'tile-07'
  | 'tile-08'
  | 'tile-09'
  | 'tile-10'
  | 'tile-11'
  | 'tile-12'

type FeatureWallTileBase = {
  id: FeatureWallTileId
  title: string
  caption: string
  owner: string
  docsUrl: string
}

export type FeatureWallTile =
  | (FeatureWallTileBase & {
      kind: 'media'
      gifPath: string
      posterPath: string
      recordedAtPath: string
    })
  | (FeatureWallTileBase & {
      kind: 'agent-status-mockup'
    })

export const FEATURE_WALL_MEDIA_TILE_IDS = [
  'tile-01',
  'tile-02',
  'tile-03',
  'tile-04',
  'tile-05',
  'tile-06',
  'tile-07',
  'tile-08',
  'tile-09',
  'tile-10',
  'tile-11',
  'tile-12'
] as const satisfies readonly FeatureWallTileId[]

export type FeatureWallMediaTileId = (typeof FEATURE_WALL_MEDIA_TILE_IDS)[number]

export type FeatureWallMediaTile = Extract<FeatureWallTile, { kind: 'media' }>

export function isFeatureWallMediaTile(tile: FeatureWallTile): tile is FeatureWallMediaTile {
  return tile.kind === 'media'
}

type FeatureWallMediaTileInput = Omit<FeatureWallTileBase, 'title'> & {
  title: (t: CopyTranslate) => string
  gifExtension?: 'gif'
}

const featureWallMediaTileInputs: readonly FeatureWallMediaTileInput[] = [
  {
    id: 'tile-01',
    title: (t) => t('featureWall.tiles.tile01.title', 'Parallel workspace orchestration'),
    caption:
      'Give each task its own workspace - no stashing, no branch juggling. Fan work across agents, compare, and continue with the best result.',
    owner: 'worktree-orchestration',
    docsUrl: 'https://orca.dev/docs/model/worktrees'
  },
  {
    id: 'tile-02',
    title: (t) => t('featureWall.tiles.tile02.title', 'Ghostty-class terminal'),
    caption:
      'WebGL rendering, infinite splits, scrollback restored on restart, full scrollback search.',
    owner: 'terminal',
    docsUrl: 'https://orca.dev/docs/terminal'
  },
  {
    id: 'tile-03',
    title: (t) => t('featureWall.tiles.tile03.title', 'GitHub & Linear, native'),
    caption:
      'Find connected GitHub or Linear work in Tasks, open its context, and start workspaces without switching tools.',
    owner: 'task-integrations',
    docsUrl: 'https://orca.dev/docs/review/linear'
  },
  {
    id: 'tile-04',
    title: (t) => t('featureWall.tiles.tile04.title', 'Supported CLI agents'),
    caption:
      'Claude Code, Codex, Cursor CLI, Antigravity, Copilot, OpenCode, and Pi are preconfigured.',
    owner: 'agent-integrations',
    docsUrl: 'https://orca.dev/docs/agents/supported'
  },
  {
    id: 'tile-05',
    title: (t) => t('featureWall.tiles.tile05.title', 'Embedded browser + Design Mode'),
    caption:
      'A real Chromium window per workspace. Click any UI element to send its HTML, CSS, and a cropped screenshot into your agent.',
    owner: 'browser-experience',
    docsUrl: 'https://orca.dev/docs/browser/design-mode'
  },
  {
    id: 'tile-06',
    title: (t) => t('featureWall.tiles.tile06.title', 'Remote workspaces'),
    caption:
      'Run agents on a remote machine with the same Mio editing, git, and terminal workflow.',
    owner: 'ssh-workspaces',
    docsUrl: 'https://orca.dev/docs/ssh'
  },
  {
    id: 'tile-07',
    title: (t) => t('featureWall.tiles.tile07.title', 'Monaco editor, drag-to-agent'),
    caption:
      "VS Code's editor, autosave everywhere, quick-open with hidden files, drag-drop files or Finder images into an agent prompt.",
    // gif2webp changes this recording's 10 ms frame delays.
    gifExtension: 'gif',
    owner: 'editor',
    docsUrl: 'https://orca.dev/docs/editing/file-explorer'
  },
  {
    id: 'tile-08',
    title: (t) => t('featureWall.tiles.tile08.title', 'Inline review, back to the agent'),
    caption:
      'Drop markdown comments on any diff line, batch them, ship them back to the agent. Inspect CI, resolve conflicts, open PRs - all in-app.',
    owner: 'diff-review',
    docsUrl: 'https://orca.dev/docs/review/annotate-ai-diff'
  },
  {
    id: 'tile-09',
    title: (t) => t('featureWall.tiles.tile09.title', 'Mio CLI'),
    caption: 'Agents can drive Mio too: create workspaces, snapshot screens, click, and fill.',
    owner: 'mio-cli',
    docsUrl: 'https://orca.dev/docs/cli/overview'
  },
  {
    id: 'tile-10',
    title: (t) => t('featureWall.tiles.tile10.title', 'Keyboard-native'),
    caption:
      'Jump across workspaces, open files, and remap every shortcut. Move at the speed of your fingers.',
    owner: 'keyboard-ux',
    docsUrl: 'https://orca.dev/docs/model/quick-open'
  },
  {
    id: 'tile-11',
    title: (t) => t('featureWall.tiles.tile11.title', 'Usage & rate-limit aware'),
    caption:
      'See Claude and Codex usage, rate-limit resets, and hot-swap Codex accounts without re-logging in.',
    owner: 'usage-rate-limits',
    docsUrl: 'https://orca.dev/docs/agents/usage-tracking'
  },
  {
    id: 'tile-12',
    title: (t) => t('featureWall.tiles.tile12.title', 'PDFs, images, CSV, Markdown'),
    caption:
      'Preview everything your repo carries: PDFs, image diff modes, CSV tables, wiki-linked Markdown with search.',
    owner: 'file-preview',
    docsUrl: 'https://orca.dev/docs/editing/viewers'
  }
]

export function buildFeatureWallTileTitles(t: CopyTranslate): Record<string, string> {
  return Object.fromEntries(featureWallMediaTileInputs.map(({ id, title }) => [id, title(t)]))
}

export const FEATURE_WALL_TILES: readonly FeatureWallTile[] = featureWallMediaTileInputs.map(
  ({ id, title, caption, gifExtension = 'webp', owner, docsUrl }): FeatureWallMediaTile => ({
    id,
    kind: 'media',
    title: title((_key, fallback) => fallback),
    caption,
    gifPath: `${id}.${gifExtension}`,
    posterPath: `${id}.poster.jpg`,
    recordedAtPath: `${id}.recorded-at.json`,
    owner,
    docsUrl
  })
)
