import type { TextStyle } from 'react-native'
import { codeFontFamily } from './mobile-code-font'

// Desktop's main.css tokens per scheme; keep mobile on these instead of introducing inline colors.

export type MobileColorScheme = 'light' | 'dark'

function buildPalettes<Key extends string>(tokens: Record<Key, [dark: string, light: string]>) {
  const entries = Object.entries<[string, string]>(tokens)
  function select(index: 0 | 1): Readonly<Record<Key, string>> {
    const projected = Object.fromEntries(entries.map(([key, pair]) => [key, pair[index]]))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: Every input key appears once.
    return projected as Record<Key, string>
  }
  return { dark: select(0), light: select(1) }
}

const palettes = buildPalettes({
  // --background, --sidebar, --secondary, --border
  bgBase: ['#0a0a0a', '#ffffff'],
  bgPanel: ['#171717', '#fafafa'],
  bgRaised: ['#262626', '#f5f5f5'],
  separator: ['rgba(255, 255, 255, 0.07)', '#d4d4d4'],
  borderSubtle: ['rgba(255, 255, 255, 0.07)', '#e5e5e5'],
  editorSurface: ['#1e1e1e', '#ffffff'],
  // Sheets sit a step above the screen, their groups a step above the sheet (the desktop's sidebar and secondary).
  // Light inverts it: a grey sheet under white groups, as iOS does.
  sheetSurface: ['#171717', '#f5f5f5'],
  sheetGroup: ['#262626', '#ffffff'],
  // A page of grouped rows (Settings): the screen's own black in dark.
  // Grey under white groups, as iOS does; on white the groups vanish.
  groupedPage: ['#0a0a0a', '#f5f5f5'],
  // A translucent grey that reads on any surface: off switches, and chips or picked segments on a sheet group.
  translucentFill: ['rgba(120, 120, 128, 0.36)', 'rgba(120, 120, 128, 0.16)'],
  // --chat-composer-surface painted over --chat-canvas, and --chat-composer-border.
  composerSurface: ['#1f1f1f', '#ffffff'],
  composerBorder: ['rgba(250, 250, 250, 0.09)', 'rgba(10, 10, 10, 0.11)'],
  composerControl: ['#262626', '#f5f5f5'],
  // A floating card's hairline edge (the answer card), a step stronger than the composer's.
  floatingCardBorder: ['rgba(250, 250, 250, 0.16)', 'rgba(10, 10, 10, 0.14)'],
  // An unfilled choice's edge on a card, 3:1 against it (WCAG 1.4.11), and the faint fill of the picked one.
  choiceBorder: ['rgba(255, 255, 255, 0.34)', 'rgba(0, 0, 0, 0.44)'],
  choiceSelectedFill: ['rgba(134, 239, 172, 0.08)', 'rgba(20, 118, 56, 0.06)'],
  // A small filled pill on a card (a queued row's Steer): light needs more than bgRaised to read on white.
  cardPillFill: ['#262626', 'rgba(120, 120, 128, 0.16)'],
  // A text field's edge, 3:1 on the screen, a sheet and a sheet group (WCAG 1.4.11): desktop's dark --ring.
  // Desktop's light --ring (#a1a1a1) is under 3:1 on white, so both schemes share the dark one.
  inputBorder: ['#737373', '#737373'],
  // A command or skill in chat text: desktop's --chat-invocation.
  skillToken: ['#d2a8ff', '#6639ba'],
  accentBlueSurface: ['rgba(59, 130, 246, 0.2)', 'rgba(59, 130, 246, 0.12)'],
  // Your own message: --chat-user-surface and --chat-user-border over --chat-canvas, text in --chat-foreground-strong.
  chatUserSurface: ['#262626', '#f5f5f5'],
  chatUserBorder: ['rgba(250, 250, 250, 0.06)', 'rgba(10, 10, 10, 0.07)'],
  chatForegroundStrong: ['#e3e3e3', '#1e1e1e'],
  // --chat-canvas: the chat's one ground, under its header, tabs, transcript and composer.
  chatCanvas: ['#161616', '#ffffff'],
  // A box inside a chat or rendered Markdown: bgPanel would vanish on chatCanvas, so dark lifts it to bgRaised.
  chatPanel: ['#262626', '#fafafa'],
  // Markdown's own marks: inline code's tint, a code block's ground, and the bar a quote or a table header draws.
  markdownCodeFill: ['rgba(255, 255, 255, 0.075)', 'rgba(0, 0, 0, 0.055)'],
  markdownCodeBlock: ['rgba(255, 255, 255, 0.045)', '#f6f6f6'],
  // That ground laid on chatCanvas, opaque, for the fade where a code block's lines scroll on.
  markdownCodeBlockOnChat: ['#202020', '#f6f6f6'],
  markdownRule: ['rgba(255, 255, 255, 0.18)', 'rgba(0, 0, 0, 0.16)'],

  // --foreground, --muted-foreground, --chat-foreground-faint
  textPrimary: ['#fafafa', '#0a0a0a'],
  answerCardTextSecondary: ['#cdcdcd', '#404040'],
  textSecondary: ['#acacac', '#696969'],
  textMuted: ['#898989', '#696969'],

  // --primary: the filled primary-action surface.
  surfaceBright: ['#e5e5e5', '#171717'],
  // A list screen's floating create (+) button: the accent, as on Home, since a pale disc glares on the dark page.
  createActionFill: ['#3276f2', '#171717'],
  onCreateActionFill: ['#ffffff', '#ffffff'],

  accentBlue: ['#3276f2', '#225be3'],
  // White text preserves contrast on saturated accent fills.
  onAccent: ['#ffffff', '#ffffff'],

  // --status-success, --status-warning, --destructive
  statusGreen: ['#86efac', '#147638'],
  statusAmberText: ['#eab308', '#a16207'],
  statusAmber: ['#eab308', '#ca8a04'],
  // Desktop's --agent-question: something waits on the owner (an item that needs you).
  agentQuestion: ['#f97316', '#ea580c'],
  // Desktop's --agent-question-text and bg-agent-question/12: the Needs you tag's words and fill.
  agentQuestionText: ['#fdba74', '#c2410c'],
  agentQuestionTint: ['rgba(249, 115, 22, 0.12)', 'rgba(234, 88, 12, 0.12)'],
  // Paper's Badge status label, danger tone: a soft fill with its own ink.
  failedLabelFill: ['#3B1219', '#FEEBEC'],
  failedLabelText: ['#FF9592', '#CE2C31'],
  // The faint line from a parent workspace down its children.
  lineageRail: ['#3a3a3a', '#cfcfcf'],
  // A needs-you count: the HIG tab badge's red pill, white figures at 4.5:1.
  countBadge: ['#e12d33', '#e12d33'],
  onCountBadge: ['#ffffff', '#ffffff'],
  // A working agent's arc over its faint track, and a finished one's dot: desktop's amber and green.
  agentWorking: ['#eab308', '#a16207'],
  agentWorkingTrack: ['rgba(234, 179, 8, 0.25)', 'rgba(161, 98, 7, 0.25)'],
  agentDone: ['#10b981', '#147638'],
  statusRed: ['#ff6568', '#e40014'],
  // Desktop's --destructive-foreground: dark ink on the light-red dark fill.
  onStatusRed: ['#450a0a', '#ffffff'],
  // Match desktop’s merge CTA fill and text.
  mergeGreen: ['#16a34a', '#16a34a'],
  onMergeGreen: ['#ffffff', '#ffffff'],
  // Desktop's merged-PR purple (`dark:text-purple-300`).
  statusPurple: ['#d8b4fe', '#9333ea'],
  gitDecorationAdded: ['#81b88b', '#587c0c'],
  gitDecorationDeleted: ['#c74e39', '#ad0707'],
  gitDecorationModified: ['#e2c08d', '#895503'],
  // GitHub's (Primer) diff colours, Kelvin's choice for every phone diff: row ground, line-number cell over it,
  // the +/− sign, unchanged line numbers, and the blue "unchanged lines" fold band.
  diffAddedBg: ['rgba(46, 160, 67, 0.15)', '#dafbe1'],
  diffDeletedBg: ['rgba(248, 81, 73, 0.13)', '#ffebe9'],
  diffAddedGutter: ['rgba(63, 185, 80, 0.3)', '#aceebb'],
  diffDeletedGutter: ['rgba(248, 81, 73, 0.3)', '#ffcecb'],
  diffAddedSign: ['#3fb950', '#1a7f37'],
  diffDeletedSign: ['#f85149', '#cf222e'],
  diffLineNumber: ['#6e7681', '#6e7781'],
  diffFoldBg: ['rgba(56, 139, 253, 0.1)', '#ddf4ff'],
  diffFoldGutter: ['rgba(56, 139, 253, 0.22)', 'rgba(84, 174, 255, 0.4)'],
  diffFoldText: ['#4493f8', '#0969da'],
  // Desktop's `--chat-diff-*`: decoration mixed toward foreground for tinted rows.
  chatDiffAdded: ['#a5ccac', '#415a0b'],
  chatDiffRemoved: ['#d68273', '#7c0808'],

  // GitHub's Primer dark syntax palette (prettylights); type is its built-in orange, tag covers keys and tag names.
  // GitHub's Primer light syntax palette (prettylights).
  syntaxComment: ['#8b949e', '#59636e'],
  syntaxKeyword: ['#ff7b72', '#cf222e'],
  syntaxString: ['#a5d6ff', '#0a3069'],
  syntaxNumber: ['#79c0ff', '#0550ae'],
  syntaxType: ['#ffa657', '#953800'],
  syntaxFunction: ['#d2a8ff', '#8250df'],
  syntaxVariable: ['#ffa657', '#953800'],
  syntaxMeta: ['#79c0ff', '#0550ae'],
  syntaxTag: ['#7ee787', '#116329'],

  // Terminal WebView background (Tokyonight) — separate from app chrome
  terminalBg: ['#1a1b26', '#1a1b26']
})

export type MobilePalette = (typeof palettes)[MobileColorScheme]

export function paletteForScheme(scheme: MobileColorScheme): MobilePalette {
  return palettes[scheme]
}

let currentScheme: MobileColorScheme = 'dark'
const schemeListeners = new Set<() => void>()

export function getMobileColorScheme(): MobileColorScheme {
  return currentScheme
}

// For event handlers and effects; render code reads useMobileColors() so React Compiler sees the dependency.
export function getMobilePalette(): MobilePalette {
  return palettes[currentScheme]
}

export function applyMobileColorScheme(scheme: MobileColorScheme): void {
  if (scheme === currentScheme) {
    return
  }
  currentScheme = scheme
  for (const listener of schemeListeners) {
    listener()
  }
}

export function subscribeMobileColorScheme(listener: () => void): () => void {
  schemeListeners.add(listener)
  return () => {
    schemeListeners.delete(listener)
  }
}

export const spacing = {
  /** Between quiet lines that read as one list (item lines in a chat). */
  xxs: 2,
  xs: 4,
  sm: 8,
  md: 12,
  /** Half the gap between 8 pt steps; pairs a 10 pt inset with a 6 pt sum. */
  xsm: 6,
  lg: 16,
  xl: 24,
  /** A 32 pt icon button's box, and the chat's dense-row height. */
  xxl: 32
} as const

export const layout = {
  screenInset: spacing.lg,
  groupInset: spacing.lg
} as const

// Three shape types: one radius for what you tap, one for what holds content, and concentric nesting.
export const radii = {
  /** Everything you tap: buttons, icon buttons, text fields, pickers, segmented controls, key caps. */
  control: 12,
  /** Labels and round buttons: badges, chips, status pills, dots, avatars, and the composer's own buttons. */
  pill: 999,
  /** Everything that holds content: cards, groups, sheets, banners, code boxes, multi-line boxes, menus. */
  surface: 16,
  /** Layers floating over content: the composer box and dialogs. */
  floating: 24,
  /** Square icon tiles. */
  tile: 10,
  /** Inline code, check squares and tiny icons. */
  mark: 4
} as const

/** A shape inside another keeps its curve parallel to the parent's: the parent radius minus the gap between them. */
export function concentricRadius(parentRadius: number, inset: number): number {
  return Math.max(radii.mark, parentRadius - inset)
}

export const type = {
  pageTitle: { fontSize: 25, lineHeight: 31, fontWeight: '700', letterSpacing: -0.3 },
  homeTabTitle: { fontSize: 23, lineHeight: 27, fontWeight: '600', letterSpacing: -0.35 },
  detailTitle: { fontSize: 19, lineHeight: 25, fontWeight: '600', letterSpacing: -0.2 },
  navTitle: { fontSize: 17, lineHeight: 21, fontWeight: '600' },
  navSubtitle: { fontSize: 13, lineHeight: 17, fontWeight: '400' },
  /** Done takes fontWeight 600. */
  navAction: { fontSize: 17, lineHeight: 21, fontWeight: '400' },
  sectionHeader: { fontSize: 14, lineHeight: 19, fontWeight: '500' },
  sectionHeaderProminent: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  rowTitle: { fontSize: 16, lineHeight: 21 },
  rowSubtitle: { fontSize: 14, lineHeight: 19, fontWeight: '400' },
  rowValue: { fontSize: 16, lineHeight: 21, fontWeight: '400' },
  meta: { fontSize: 13, lineHeight: 17, fontWeight: '400', fontVariant: ['tabular-nums'] },
  body: { fontSize: 16, lineHeight: 23, fontWeight: '400' },
  chatBody: { fontSize: 17, lineHeight: 24, fontWeight: '400' },
  /** Update, mail, tool and working rows in a chat. */
  chatRow: { fontSize: 15, lineHeight: 21, fontWeight: '400' },
  chatMeta: { fontSize: 14, lineHeight: 19, fontWeight: '400' },
  /** Chat Markdown headings; `##` is detailTitle. */
  chatHeading1: { fontSize: 21, lineHeight: 27, fontWeight: '600', letterSpacing: -0.2 },
  chatHeading3: { fontSize: 17, lineHeight: 23, fontWeight: '600' },
  /** Who spoke, on a turn's header line; the status beside it is chatMeta. */
  chatAuthor: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  footnote: { fontSize: 14, lineHeight: 19, fontWeight: '400' },
  badge: { fontSize: 11, lineHeight: 13, fontWeight: '600', letterSpacing: 0.1 },
  countBadge: { fontSize: 12, lineHeight: 16, fontWeight: '500', fontVariant: ['tabular-nums'] },
  tabLabel: { fontSize: 11, lineHeight: 13, fontWeight: '500' },
  button: { fontSize: 16, lineHeight: 21, fontWeight: '600' },
  buttonCompact: { fontSize: 14, lineHeight: 19, fontWeight: '600' },
  /** Placeholders take the same role. */
  field: { fontSize: 17, lineHeight: 23, fontWeight: '400' },
  code: { fontSize: 15, lineHeight: 21, fontFamily: codeFontFamily },
  codeDense: { fontSize: 13, lineHeight: 19, fontFamily: codeFontFamily },
  emptyTitle: { fontSize: 18, lineHeight: 23, fontWeight: '600', letterSpacing: -0.2 },
  emptyBody: { fontSize: 16, lineHeight: 21, fontWeight: '400' }
} as const satisfies Record<string, TextStyle>

export const typography = {
  titleSize: 18,
  bodySize: 14,
  metaSize: 12,
  monoFamily: codeFontFamily
} as const

// One press and one disabled look for every control; fills on press use colors.translucentFill.
export const feedback = {
  pressedOpacity: 0.7,
  disabledOpacity: 0.4
} as const

/** The pressed look for a button: `style={({ pressed }) => [styles.button, pressed && pressedStyle]}`. */
export const pressedStyle = { opacity: feedback.pressedOpacity } as const
