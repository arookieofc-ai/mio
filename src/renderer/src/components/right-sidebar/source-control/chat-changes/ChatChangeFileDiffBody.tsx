import { Button } from '@/components/ui/button'
import { memo, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Check, Copy, CornerDownLeft, ExternalLink } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { nativeChatEditFilePatchText } from '../../../../../../shared/native-chat/tools/native-chat-edit-cards'
import {
  nativeChatEditGutterChars,
  unifiedLineNumber,
  type NativeChatEditFile,
  type NativeChatEditLine
} from '../../../../../../shared/native-chat/tools/native-chat-edit-model'
import {
  nativeChatTurnDiffEditFile,
  type NativeChatDiffTarget,
  type NativeChatTurnDiffFile
} from '../../../../../../shared/native-chat/tools/native-chat-turn-diffs'
import type { NativeChatFileLinkContext } from '@/components/native-chat/links/actions/native-chat-file-link-context'
import { ActionButton } from '../listing/action-button'

const DIFF_ROW_HEIGHT = 16

function diffEditVerb(kind: NativeChatEditFile['changeKind'], t: ReturnType<typeof useTranslate>) {
  switch (kind) {
    case 'added':
      return t('components.rightSidebar.chatChanges.editAdded', 'Added')
    case 'deleted':
      return t('components.rightSidebar.chatChanges.editDeleted', 'Deleted')
    case 'renamed':
      return t('components.rightSidebar.chatChanges.editRenamed', 'Renamed')
    case 'edited':
      return t('components.rightSidebar.chatChanges.editModified', 'Edited')
  }
}

function CompactDiffLine({
  line,
  gutterWidth,
  gapLabel
}: {
  line: NativeChatEditLine
  gutterWidth: number
  gapLabel: string
}): React.JSX.Element {
  if (line.kind === 'gap') {
    return (
      <div
        role="separator"
        aria-label={gapLabel}
        className="select-none border-y border-border/60 bg-muted/40 py-0.5 text-center text-muted-foreground"
      >
        ⋯
      </div>
    )
  }
  return (
    <div
      className={cn(
        'flex min-w-max items-start',
        line.kind === 'add' && 'bg-[var(--diff-added-background)]',
        line.kind === 'del' && 'bg-[var(--diff-removed-background)]'
      )}
    >
      {gutterWidth > 0 ? (
        <span
          className={cn(
            'shrink-0 select-none pr-1.5 text-right tabular-nums text-muted-foreground',
            line.kind === 'add' && 'bg-[var(--diff-added-gutter)]',
            line.kind === 'del' && 'bg-[var(--diff-removed-gutter)]'
          )}
          style={{ width: `${gutterWidth}ch` }}
          aria-hidden="true"
        >
          {unifiedLineNumber(line) ?? ''}
        </span>
      ) : null}
      <span
        className={cn(
          'w-3.5 shrink-0 select-none text-center',
          line.kind === 'add' && 'text-chat-diff-added',
          line.kind === 'del' && 'text-chat-diff-removed'
        )}
        aria-hidden="true"
      >
        {line.kind === 'add' ? '+' : line.kind === 'del' ? '-' : ' '}
      </span>
      <span className="whitespace-pre pr-2 text-foreground">{line.text}</span>
    </div>
  )
}

function EditPatchBlock({
  patch,
  index,
  total,
  onOpenFile,
  onReveal
}: {
  patch: NativeChatEditFile
  index: number
  total: number
  onOpenFile?: (path: string) => void
  onReveal?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [scrollRow, setScrollRow] = useState(0)
  const firstRow = Math.max(0, scrollRow - 4)
  // The 16rem viewport fits 16 rows, with extra rows on both sides of a scroll.
  const visibleLines = patch.lines.slice(firstRow, scrollRow + 24)

  const [copied, setCopied] = useState(false)
  const gutterWidth = nativeChatEditGutterChars(patch)
  const gapLabel = t('components.native-chat.tool.diffGap', 'Lines not shown')

  const handleCopy = (): void => {
    void navigator.clipboard?.writeText(nativeChatEditFilePatchText(patch.lines)).then(
      () => setCopied(true),
      () => {}
    )
  }

  return (
    <div className="space-y-1">
      <div className="flex min-w-0 items-center justify-between gap-1 text-2xs text-muted-foreground">
        <span className="min-w-0 truncate">
          {diffEditVerb(patch.changeKind, t)}
          {total > 1 ? ` (${index + 1}/${total})` : ''}
          {patch.truncated
            ? ` · ${t('components.native-chat.tool.diffTruncated', 'Diff truncated')}`
            : ''}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {patch.lines.length > 0 ? (
            <ActionButton
              icon={copied ? Check : Copy}
              title={
                copied
                  ? t('components.rightSidebar.chatChanges.copiedDiff', 'Copied')
                  : t('components.native-chat.tool.copyDiff', 'Copy diff')
              }
              onClick={handleCopy}
            />
          ) : null}
          {onReveal && (
            <ActionButton
              icon={CornerDownLeft}
              title={t('components.rightSidebar.chatChanges.revealInChat', 'Reveal in chat')}
              onClick={onReveal}
            />
          )}
          {onOpenFile && patch.changeKind !== 'deleted' ? (
            <ActionButton
              icon={ExternalLink}
              title={t('components.rightSidebar.chatChanges.openFile', 'Open file')}
              onClick={() => onOpenFile(patch.path)}
            />
          ) : null}
        </div>
      </div>
      {patch.lines.length > 0 ? (
        <div
          onScroll={(event) =>
            setScrollRow(Math.floor(event.currentTarget.scrollTop / DIFF_ROW_HEIGHT))
          }
          data-testid="chat-change-diff-lines"
          className="max-h-64 overflow-auto rounded-md border border-border bg-chat-code-surface font-mono text-2xs leading-4 scrollbar-sleek"
        >
          <div
            style={{ height: patch.lines.length * DIFF_ROW_HEIGHT }}
            className="relative min-w-full"
          >
            {visibleLines.map((line, offset) => (
              <div
                key={firstRow + offset}
                className="absolute left-0 top-0 min-w-full"
                style={{
                  height: DIFF_ROW_HEIGHT,
                  transform: `translateY(${(firstRow + offset) * DIFF_ROW_HEIGHT}px)`
                }}
              >
                <CompactDiffLine line={line} gutterWidth={gutterWidth} gapLabel={gapLabel} />
              </div>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  )
}

type ChatChangeProps = {
  file: NativeChatTurnDiffFile
  fileLinkContext: NativeChatFileLinkContext | null
  onOpenFile?: (path: string) => void
  onReveal: (target: NativeChatDiffTarget) => void
}

export const ChatChangeFileDiffBody = memo(function ChatChangeFileDiffBody(
  props: ChatChangeProps | { patches: NativeChatEditFile[] }
): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const [selected, setIndex] = useState(0)
  const total = 'file' in props ? props.file.edits.length : props.patches.length
  const index = Math.min(selected, total - 1)
  const edit = 'file' in props ? props.file.edits[index] : undefined
  const live = useMemo(() => edit && nativeChatTurnDiffEditFile(edit), [edit])
  const patch = 'patches' in props ? props.patches[index] : live
  if (!patch) {
    return (
      <div className="ml-5 mr-3 mb-1.5 flex items-center justify-between gap-1 rounded-md border border-border bg-muted/30 px-2 py-1.5 text-2xs text-muted-foreground">
        {t('components.rightSidebar.chatChanges.noInlinePatch', 'No inline patch preview')}
        {'file' in props && edit && (
          <ActionButton
            icon={CornerDownLeft}
            title={t('components.rightSidebar.chatChanges.revealInChat', 'Reveal in chat')}
            onClick={() => props.onReveal(edit.target)}
          />
        )}
      </div>
    )
  }

  return (
    <div className="ml-5 mr-3 mb-1.5 mt-0.5 space-y-2 border-l border-border pl-2">
      {total > 1 && (
        <div className="flex items-center justify-between">
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={index === 0}
            aria-label={t('components.rightSidebar.chatChanges.previousEdit', 'Previous edit')}
            onClick={() => setIndex(index - 1)}
          >
            <ChevronLeft />
          </Button>
          <span className="text-2xs text-muted-foreground">
            {index + 1}/{total}
          </span>
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={index >= total - 1}
            aria-label={t('components.rightSidebar.chatChanges.nextEdit', 'Next edit')}
            onClick={() => setIndex(index + 1)}
          >
            <ChevronRight />
          </Button>
        </div>
      )}
      <EditPatchBlock
        key={edit ? edit.target.messageId + edit.target.editKey : index}
        patch={patch}
        index={index}
        total={total}
        onOpenFile={'file' in props && props.fileLinkContext ? props.onOpenFile : undefined}
        onReveal={'file' in props && edit ? () => props.onReveal(edit.target) : undefined}
      />
    </div>
  )
})
