import { NativeChatExpandable } from '../../messages/disclosure/NativeChatExpandable'
import { useNativeChatLinkClick } from '../../links/actions/native-chat-link-click-context'
import { createNativeChatFileHref } from '../../../../../../shared/native-chat/file-access/native-chat-href-routing'
import { useLayoutEffect, useMemo, useRef } from 'react'
import { useNativeChatDisclosure } from '../../messages/disclosure/native-chat-disclosure-store'
import { ChevronRight, FilePlus2, FileMinus2, FilePen } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { DiffLineCounts } from '../../../right-sidebar/source-control/listing/diff-line-counts'
import { NativeChatCopyButton } from '../../messages/actions/NativeChatCopyButton'
import { NativeChatToolFileTarget } from '../lines/NativeChatToolFileTarget'
import { nativeChatToolRowVerb } from '../lines/native-chat-tool-line-label'
import { nativeChatEditFilePatchText } from '../../../../../../shared/native-chat/tools/native-chat-edit-cards'
import {
  nativeChatEditFileBaseName,
  nativeChatEditGutterChars,
  nativeChatEditTargetLine,
  unifiedLineNumber,
  type NativeChatEditFile,
  type NativeChatEditLine
} from '../../../../../../shared/native-chat/tools/native-chat-edit-model'
import { TextTooltip } from '@/components/ui/tooltip'
import { useHighlightedSyntax } from '@/lib/syntax-highlighting/use-highlighted-syntax'
import type { SyntaxToken } from '@/lib/syntax-highlighting/syntax-highlighter'
import { detectLanguage } from '../../../../../../shared/editor-language/editor-language-detect'
import {
  markChangedDiffWords,
  nativeChatDiffWordRanges,
  type NativeChatDiffWordRange
} from '../../../../../../shared/native-chat/tools/native-chat-diff-words'
import { renderNativeChatSyntaxToken } from '../../markdown/code/NativeChatHighlightedCode'

function VerbIcon({ kind }: { kind: NativeChatEditFile['changeKind'] }): React.JSX.Element {
  const className = 'size-3.5 shrink-0 text-chat-foreground-faint'
  if (kind === 'added') {
    return <FilePlus2 className={className} />
  }
  if (kind === 'deleted') {
    return <FileMinus2 className={className} />
  }
  return <FilePen className={className} />
}

/** Mark omitted file regions so gutter line jumps do not resemble missing rendered content. */
function DiffGapRow(): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="separator"
      aria-label={t('components.native-chat.tool.diffGap', 'Lines not shown')}
      className="select-none border-y border-chat-code-border bg-chat-code-surface py-0.5 text-center text-chat-foreground-faint"
    >
      ⋯
    </div>
  )
}

function diffLineContent(
  line: NativeChatEditLine,
  tokens: readonly SyntaxToken[] | undefined,
  words: readonly NativeChatDiffWordRange[] | undefined
): React.ReactNode {
  if (!words?.length) {
    return tokens
      ? tokens.map((token) => renderNativeChatSyntaxToken(token, token.offset))
      : line.text
  }
  const emphasis =
    line.kind === 'add' ? 'bg-[var(--diff-added-emphasis)]' : 'bg-[var(--diff-removed-emphasis)]'
  const segments: { text: string; token: SyntaxToken | undefined }[] = tokens?.map((token) => ({
    text: token.content,
    token
  })) ?? [{ text: line.text, token: undefined }]
  let offset = 0
  return markChangedDiffWords(segments, words).map(({ text, token, changed }) => {
    const key = offset
    offset += text.length
    if (token) {
      return renderNativeChatSyntaxToken(
        { ...token, content: text },
        key,
        changed ? emphasis : undefined
      )
    }
    return changed ? (
      <span key={key} className={emphasis}>
        {text}
      </span>
    ) : (
      text
    )
  })
}

type DiffLink = {
  href: string
  file: NativeChatEditFile
  open: NonNullable<ReturnType<typeof useNativeChatLinkClick>>
}

function DiffRow({
  link,
  line,
  gutterWidth,
  tokens,
  words
}: {
  line: NativeChatEditLine
  link?: DiffLink
  gutterWidth: number
  tokens?: readonly SyntaxToken[]
  words?: readonly NativeChatDiffWordRange[]
}) {
  if (line.kind === 'gap') {
    return <DiffGapRow />
  }
  const number = unifiedLineNumber(line)
  const target = link && nativeChatEditTargetLine(link.file, line) !== null ? link : undefined
  return (
    <div
      className={cn(
        'flex items-start',
        line.kind === 'add' && 'bg-[var(--diff-added-background)]',
        line.kind === 'del' && 'bg-[var(--diff-removed-background)]'
      )}
    >
      {gutterWidth > 0 ? (
        <span
          // Give gutter numbers their own background to keep them legible on tinted diff rows.
          className={cn(
            'shrink-0 select-none pr-1.5 text-right tabular-nums text-chat-foreground-faint',
            line.kind === 'add' && 'bg-[var(--diff-added-gutter)]',
            line.kind === 'del' && 'bg-[var(--diff-removed-gutter)]',
            line.kind === 'context' && 'bg-chat-code-surface'
          )}
          style={{ width: `${gutterWidth}ch` }}
          aria-hidden={target ? undefined : true}
        >
          {target ? (
            <button
              type="button"
              className="w-full cursor-pointer text-right hover:underline focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              aria-label={`${target.file.path}:${number}`}
              onClick={(event) => target.open(event, `${target.href}#L${number}`)}
            >
              {number}
            </button>
          ) : (
            (number ?? '')
          )}
        </span>
      ) : null}
      <span
        className={cn(
          'w-3 shrink-0 select-none text-center',
          line.kind === 'add' && 'text-chat-diff-added',
          line.kind === 'del' && 'text-chat-diff-removed'
        )}
        aria-hidden
      >
        {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
      </span>
      <span className="min-w-0 whitespace-pre-wrap break-words pr-2 text-chat-foreground">
        {diffLineContent(line, tokens, words)}
      </span>
    </div>
  )
}

const MAX_SYNTAX_REGIONS = 8
const MAX_SYNTAX_CHARS_PER_SIDE = 2_000
const MAX_SYNTAX_TOKENS_PER_SIDE = 400

function useDiffSideSyntax(lines: readonly NativeChatEditLine[], old: boolean, language: string) {
  const { source, rowOffsets } = useMemo(() => {
    const rowOffsets = new Map<number, number>()
    let source = ''
    if (old && !lines.some((line) => line.kind === 'del')) {
      return { source, rowOffsets }
    }
    for (const [row, line] of lines.entries()) {
      if (line.kind === 'gap' || line.kind === (old ? 'add' : 'del')) {
        continue
      }
      if (source.length + line.text.length + 1 > MAX_SYNTAX_CHARS_PER_SIDE) {
        break
      }
      rowOffsets.set(row, source.length)
      source += `${line.text}\n`
    }
    return { source, rowOffsets }
  }, [lines, old])
  const progress = useHighlightedSyntax(source, source ? language : 'plaintext')
  return useMemo(() => {
    const byStart = new Map(progress?.lines.map(({ start, tokens }) => [start, tokens]))
    const byRow = new Map<number, readonly SyntaxToken[]>()
    let remaining = MAX_SYNTAX_TOKENS_PER_SIDE
    for (const [row, start] of rowOffsets) {
      const tokens = byStart.get(start)
      if ((!old || lines[row]?.kind === 'del') && tokens && tokens.length <= remaining) {
        if (
          tokens.reduce((length, token) => length + token.content.length, 0) !==
          lines[row]!.text.length
        ) {
          continue
        }
        byRow.set(row, tokens)
        remaining -= tokens.length
      }
    }
    return byRow
  }, [lines, old, progress, rowOffsets])
}

function DiffRegion({
  link,
  lines,
  start,
  gutterWidth,
  language,
  oldLanguage,
  words,
  highlight
}: {
  lines: readonly NativeChatEditLine[]
  start: number
  link?: DiffLink
  gutterWidth: number
  language: string
  oldLanguage: string
  words: ReadonlyMap<number, NativeChatDiffWordRange[]>
  highlight: boolean
}) {
  const syntaxLines = highlight ? lines : NO_DIFF_LINES
  const before = useDiffSideSyntax(syntaxLines, true, oldLanguage)
  const after = useDiffSideSyntax(syntaxLines, false, language)
  return lines.map((line, index) => (
    <DiffRow
      key={start + index}
      link={link}
      line={line}
      gutterWidth={gutterWidth}
      tokens={(line.kind === 'del' ? before : after).get(index)}
      words={words.get(start + index)}
    />
  ))
}

const NO_DIFF_LINES: readonly NativeChatEditLine[] = []

function diffRegions(lines: NativeChatEditFile['lines']) {
  const regions: { start: number; lines: NativeChatEditFile['lines'] }[] = []
  let start = 0
  for (const [index, line] of lines.entries()) {
    if (line.kind === 'gap') {
      regions.push({ start, lines: lines.slice(start, index + 1) })
      start = index + 1
    }
    if (regions.length === MAX_SYNTAX_REGIONS) {
      break
    }
  }
  if (start < lines.length) {
    regions.push({ start, lines: lines.slice(start) })
  }
  return regions
}

/** Mount rows separately so collapsed cards do not build their DOM. */
function DiffCardRows({
  file,
  gutterWidth
}: {
  file: NativeChatEditFile
  gutterWidth: number
}): React.JSX.Element {
  const { lines, path, oldPath } = file
  const open = useNativeChatLinkClick()
  const link = open ? { file, href: createNativeChatFileHref(path, 'literal'), open } : undefined
  const regions = useMemo(() => diffRegions(lines), [lines])
  const words = useMemo(() => nativeChatDiffWordRanges(lines), [lines])
  const language = detectLanguage(path)
  const oldLanguage = oldPath ? detectLanguage(oldPath) : language
  return (
    // Focusable so the rows can be scrolled from the keyboard.
    <div
      data-native-chat-code-content
      tabIndex={0}
      className="ml-6 mt-1 max-h-72 overflow-auto rounded-lg border border-chat-code-border bg-chat-code-surface py-1 font-mono text-chat-code leading-relaxed text-chat-foreground scrollbar-sleek focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      {regions.map((region, index) => (
        <DiffRegion
          key={region.start}
          link={link}
          {...region}
          gutterWidth={gutterWidth}
          language={language}
          oldLanguage={oldLanguage}
          words={words}
          highlight={index < MAX_SYNTAX_REGIONS}
        />
      ))}
    </div>
  )
}

/** Render file edits without invented line numbers; header-only changes have no empty disclosure. */
export function NativeChatDiffCard({
  file,
  revealSignal,
  onReveal,
  disclosureKey,
  initialOpen = false
}: {
  file: NativeChatEditFile
  revealSignal?: number
  onReveal?: (element: HTMLElement) => void
  /** Identity this card's open state is remembered under while it is unmounted. */
  disclosureKey?: string
  initialOpen?: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const { open: expanded, setOpen: setExpanded } = useNativeChatDisclosure(
    disclosureKey,
    initialOpen
  )
  const cardRef = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (revealSignal && cardRef.current) {
      setExpanded(true)
      // Reveal the requested file’s own card, not the enclosing turn that may contain several files.
      onReveal?.(cardRef.current)
    }
  }, [revealSignal, onReveal, setExpanded])
  const copyText = useMemo(() => nativeChatEditFilePatchText(file.lines), [file.lines])
  const hasBody = file.lines.length > 0
  const gutterWidth = nativeChatEditGutterChars(file)

  return (
    <div ref={cardRef} className="my-1 min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => hasBody && setExpanded(!expanded)}
          className={cn(
            'flex min-h-6.5 min-w-0 flex-1 items-center gap-2 rounded-md text-left font-sans text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
            hasBody ? 'cursor-pointer hover:bg-accent/20' : 'cursor-default'
          )}
          aria-expanded={hasBody ? expanded : undefined}
        >
          <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
            <VerbIcon kind={file.changeKind} />
          </span>
          <span className="shrink-0 text-chat-foreground-faint">
            {nativeChatToolRowVerb(file.changeKind, t)}
          </span>
          {file.oldPath ? (
            <>
              <TextTooltip text={file.oldPath}>
                <span
                  className="min-w-0 truncate text-chat-foreground-faint line-through"
                  aria-hidden="true"
                >
                  {nativeChatEditFileBaseName(file.oldPath)}
                </span>
              </TextTooltip>
              <span className="sr-only">{file.oldPath}</span>
              <span className="shrink-0 text-chat-foreground-faint">→</span>
            </>
          ) : null}
          <NativeChatToolFileTarget
            path={file.path}
            label={nativeChatEditFileBaseName(file.path)}
            className="min-w-0 truncate text-chat-foreground"
            // A deleted file has nothing left to open.
            openable={file.changeKind !== 'deleted'}
          />
          <DiffLineCounts added={file.added} removed={file.removed} size="sm" />
          {file.truncated ? (
            <span className="shrink-0 text-xs text-chat-foreground-faint">
              {t('components.native-chat.tool.diffTruncated', 'Diff truncated')}
            </span>
          ) : null}
          {hasBody ? (
            <ChevronRight
              className={cn(
                'size-3.5 shrink-0 text-chat-foreground-faint transition-transform motion-reduce:transition-none',
                expanded && 'rotate-90'
              )}
            />
          ) : null}
        </button>
        <NativeChatCopyButton
          text={copyText}
          label={t('components.native-chat.tool.copyDiff', 'Copy diff')}
          className="ml-auto shrink-0"
        />
      </div>
      {hasBody ? (
        <NativeChatExpandable open={expanded}>
          <DiffCardRows file={file} gutterWidth={gutterWidth} />
        </NativeChatExpandable>
      ) : null}
    </div>
  )
}
