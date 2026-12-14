import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { CornerDownLeft, Pencil, Trash } from 'lucide-react'
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { getDiffCommentLineMetaLabel } from './diff-comment-line-meta-label'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { TextTooltip } from '@/components/ui/tooltip'
import { DiffCommentContextDisclosure } from './DiffCommentContextDisclosure'
import { InlineDiffSuggestionBlock } from './InlineDiffSuggestionBlock'
import { parseInlineDiffSuggestions, suggestionBeforeLines } from './inline-diff-suggestion-parser'

// Render note cards in per-zone React roots; keep persisted DiffComment names while UI says Note to distinguish PR review comments.

type Props = {
  lineNumber: number
  startLine?: number
  label?: string | null
  quote?: string
  body: string
  sentAt?: number
  author?: string
  status?: 'pending'
  createdAtLabel?: string
  url?: string
  onDelete?: () => void
  // Monaco zones do not auto-measure; notify the decorator when wrapping/growth needs a new heightInPx.
  onContentResize?: () => void
  observeRenderedSize?: boolean
  onSubmitEdit?: (body: string) => Promise<boolean>
  headerActions?: ReactNode
}

function resizeDiffCommentTextarea(textarea: HTMLTextAreaElement): boolean {
  const previousHeight = textarea.style.height
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(textarea.scrollHeight, 240)}px`
  return textarea.style.height !== previousHeight
}

export function DiffCommentCard({
  lineNumber,
  startLine,
  label,
  quote,
  body,
  sentAt,
  author,
  status,
  createdAtLabel,
  url,
  onDelete,
  onContentResize,
  observeRenderedSize,
  onSubmitEdit,
  headerActions
}: Props): React.JSX.Element {
  const t = useTranslate()
  // Zone cards live in separate React roots, so subscribe directly to language changes.
  useUiLanguageRevision()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(body)
  const [submitting, setSubmitting] = useState(false)
  const mountedRef = useMountedRef()
  const cardRef = useRef<HTMLDivElement | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const resizeAfterCloseRef = useRef(false)
  const observesRenderedSize = observeRenderedSize === true && onContentResize !== undefined

  // Read the latest resize callback without rerunning edit layout; fresh parent arrows would move the caret to the end mid-edit.
  const onContentResizeRef = useRef(onContentResize)
  onContentResizeRef.current = onContentResize

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !observesRenderedSize) {
      return
    }
    onContentResizeRef.current?.()
    let frameId: number | null = null
    const notifyResize = (): void => {
      if (frameId !== null) {
        return
      }
      frameId = requestAnimationFrame(() => {
        frameId = null
        onContentResizeRef.current?.()
      })
    }
    if (typeof ResizeObserver === 'undefined') {
      return () => {
        if (frameId !== null) {
          cancelAnimationFrame(frameId)
        }
      }
    }
    // Initial Monaco estimates miss narrow-pane wrapping; observe actual card height in both diff layouts.
    const observer = new ResizeObserver(() => notifyResize())
    observer.observe(card)
    return () => {
      observer.disconnect()
      if (frameId !== null) {
        cancelAnimationFrame(frameId)
      }
    }
  }, [observesRenderedSize])

  // Measure the newly edited textarea before paint so its view zone cannot jump on the next frame.
  useLayoutEffect(() => {
    if (!editing) {
      if (resizeAfterCloseRef.current) {
        resizeAfterCloseRef.current = false
        onContentResizeRef.current?.()
      }
      return
    }
    const el = textareaRef.current
    if (!el) {
      return
    }
    resizeDiffCommentTextarea(el)
    el.focus()
    el.setSelectionRange(el.value.length, el.value.length)
    onContentResizeRef.current?.()
  }, [editing])

  const scheduleContentResizeAfterClose = (): void => {
    // Measure after the body-only commit; async saves must not retain the textarea/footer height.
    resizeAfterCloseRef.current = true
  }

  const handleStartEdit = (): void => {
    setDraft(body)
    setEditing(true)
  }

  const handleCancel = (): void => {
    scheduleContentResizeAfterClose()
    setEditing(false)
    setDraft(body)
  }

  const trimmedDraft = draft.trim()
  const canSubmit = !submitting && trimmedDraft.length > 0 && trimmedDraft !== body
  const lineLabel =
    label === undefined ? getDiffCommentLineMetaLabel({ lineNumber, startLine }, t) : label
  const bodySegments = parseInlineDiffSuggestions(body)
  const suggestionBefore = suggestionBeforeLines(quote)
  const metaText = [
    status === 'pending'
      ? t('auto.components.PullRequestPage.reviewerStatusPending', 'Pending')
      : author || t('auto.components.diff.comments.DiffCommentCard.noteAuthorFallback', 'Note'),
    lineLabel,
    createdAtLabel ||
      (sentAt ? t('auto.components.diff.comments.DiffCommentCard.sentMeta', 'sent') : null)
  ]
    .filter(Boolean)
    .join(' ')

  const handleSubmit = async (): Promise<void> => {
    if (!canSubmit || !onSubmitEdit) {
      return
    }
    setSubmitting(true)
    try {
      const ok = await onSubmitEdit(trimmedDraft)
      if (ok && mountedRef.current) {
        scheduleContentResizeAfterClose()
        setEditing(false)
      }
    } catch (err) {
      // Catch rejected saves and retain the draft for retry; fire-and-forget callers cannot handle this rejection.
      console.error('Failed to submit diff comment edit:', err)
    } finally {
      if (mountedRef.current) {
        setSubmitting(false)
      }
    }
  }

  return (
    <div ref={cardRef} className="mio-diff-comment-card">
      <div className="mio-diff-comment-content-col">
        {/* Header Row */}
        <div className="mio-diff-comment-header">
          <div className="mio-diff-comment-meta-group">{metaText}</div>

          {/* Action buttons pill (only shown if not editing) */}
          {!editing && (
            <div
              className="mio-diff-comment-actions-pill"
              onMouseDown={(ev) => ev.stopPropagation()}
            >
              {headerActions}
              {headerActions && (url || onSubmitEdit || onDelete) && (
                <span className="mio-diff-comment-pill-divider" />
              )}
              {url && (
                <>
                  <TextTooltip
                    text={t(
                      'auto.components.diff.comments.DiffCommentCard.508ee678a5',
                      'Open in browser'
                    )}
                  >
                    <button
                      type="button"
                      className="mio-diff-comment-pill-btn"
                      aria-label={t(
                        'auto.components.diff.comments.DiffCommentCard.508ee678a5',
                        'Open in browser'
                      )}
                      onClick={(ev) => {
                        ev.preventDefault()
                        ev.stopPropagation()
                        openAppHttpLink(url, { event: ev })
                      }}
                    >
                      {t('auto.components.diff.comments.DiffCommentCard.6978871a3d', 'Open')}
                    </button>
                  </TextTooltip>
                  {(onSubmitEdit || onDelete) && <span className="mio-diff-comment-pill-divider" />}
                </>
              )}
              {onSubmitEdit && (
                <>
                  <TextTooltip
                    text={t(
                      'auto.components.diff.comments.DiffCommentCard.cad3384faa',
                      'Edit note'
                    )}
                  >
                    <button
                      type="button"
                      className="mio-diff-comment-pill-btn"
                      aria-label={t(
                        'auto.components.diff.comments.DiffCommentCard.cad3384faa',
                        'Edit note'
                      )}
                      onClick={(ev) => {
                        ev.preventDefault()
                        ev.stopPropagation()
                        handleStartEdit()
                      }}
                    >
                      <Pencil className="size-3" />
                    </button>
                  </TextTooltip>
                  {onDelete && <span className="mio-diff-comment-pill-divider" />}
                </>
              )}
              {onDelete && (
                <TextTooltip
                  text={t(
                    'auto.components.diff.comments.DiffCommentCard.cce596969e',
                    'Delete note'
                  )}
                >
                  <button
                    type="button"
                    className="mio-diff-comment-pill-btn mio-diff-comment-pill-btn-danger"
                    aria-label={t(
                      'auto.components.diff.comments.DiffCommentCard.cce596969e',
                      'Delete note'
                    )}
                    onClick={(ev) => {
                      ev.preventDefault()
                      ev.stopPropagation()
                      onDelete()
                    }}
                  >
                    <Trash className="size-3" />
                  </button>
                </TextTooltip>
              )}
            </div>
          )}
        </div>

        {/* Code context */}
        {quote ? (
          <DiffCommentContextDisclosure
            context={quote}
            label={t('diffComments.context.commentedCode', 'Commented code')}
            onOpenChange={() => onContentResizeRef.current?.()}
          />
        ) : null}

        {/* Body or Edit Mode */}
        {editing ? (
          <div className="flex flex-col gap-2 mt-1">
            <ImeTextarea
              ref={textareaRef}
              className="mio-diff-comment-popover-textarea"
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                // Why: rich-review layout measures every note; skip it when this card stayed put.
                if (resizeDiffCommentTextarea(e.currentTarget)) {
                  onContentResizeRef.current?.()
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault()
                  handleCancel()
                  return
                }
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && !e.shiftKey && !e.altKey) {
                  e.preventDefault()
                  if (!canSubmit) {
                    return
                  }
                  void handleSubmit()
                }
              }}
              rows={3}
            />
            <div className="mio-diff-comment-popover-footer">
              <Button variant="ghost" size="sm" onClick={handleCancel} disabled={submitting}>
                {t('auto.components.diff.comments.DiffCommentCard.0203bed775', 'Cancel')}
              </Button>
              <Button
                size="sm"
                onClick={() => void handleSubmit()}
                disabled={!canSubmit}
                title={
                  submitting
                    ? t('auto.components.diff.comments.DiffCommentCard.bb0a55f856', 'Saving…')
                    : undefined
                }
              >
                {t('auto.components.diff.comments.DiffCommentCard.109a791e7b', 'Save')}
                <CornerDownLeft className="ml-1 size-3 opacity-70" />
              </Button>
            </div>
          </div>
        ) : (
          <div className="mio-diff-comment-body">
            {bodySegments.map((segment) =>
              segment.kind === 'markdown' ? (
                <span key={segment.id}>{segment.text}</span>
              ) : (
                <InlineDiffSuggestionBlock
                  key={segment.id}
                  suggestion={segment.suggestion}
                  before={suggestionBefore}
                  onLayoutChange={() => onContentResizeRef.current?.()}
                />
              )
            )}
          </div>
        )}
      </div>
    </div>
  )
}
