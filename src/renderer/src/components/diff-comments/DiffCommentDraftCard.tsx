import { useGitHubTextareaImages } from '@/components/github/use-github-textarea-images'
import { useGitHubImagePending } from '@/components/github/use-github-image-uploads'
import type { GitHubImageIntake } from '@/components/github/use-github-image-uploads'
import { ImeTextarea } from '@/lib/text-input/ime/ime-text-field'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { CornerDownLeft } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import {
  getCommentBodySubmitState,
  hasBoundedCommentBodyText
} from '@/lib/source-control/review/comments/comment-body-submit-state'
import { toast } from 'sonner'
import { installOpenDraftAddReviewNoteGuard } from '../editor/commands/editor-shortcuts'
import { cn } from '@/lib/class-names'

type SubmitAction = 'single' | 'stage'

export type DraftCommentEditorProps = {
  imageUploadAddress?: GitHubImageIntake['address']
  placeholder?: string
  submitLabel?: string
  submittingLabel?: string
  initialBody?: string
  onBodyChange?: (body: string) => void
  onCancel: () => void
  onSubmit: (body: string) => Promise<boolean>
  onStage?: (body: string) => Promise<boolean>
  hasPendingReview?: boolean
}

export type DiffCommentDraftCardProps = DraftCommentEditorProps & {
  lineNumber: number
  startLine?: number
  onContentResize?: () => void
}

function resizeDraftTextarea(textarea: HTMLTextAreaElement): boolean {
  const previousHeight = textarea.style.height
  textarea.style.height = 'auto'
  textarea.style.height = `${Math.min(Math.max(textarea.scrollHeight, 60), 240)}px`
  return textarea.style.height !== previousHeight
}

export function DiffCommentDraftCard({
  lineNumber,
  startLine,
  imageUploadAddress,
  placeholder,
  submitLabel,
  submittingLabel,
  onCancel,
  onSubmit,
  onStage,
  hasPendingReview,
  onContentResize,
  initialBody = '',
  onBodyChange
}: DiffCommentDraftCardProps): React.JSX.Element {
  const t = useTranslate()
  const [body, setBody] = useState(initialBody)
  const bodyRef = useRef(body)
  const [submitting, setSubmitting] = useState<SubmitAction | null>(null)
  const submittingRef = useRef(false)
  const imagePending = useGitHubImagePending()
  const mountedRef = useMountedRef()
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const images = useGitHubTextareaImages(
    textareaRef,
    body,
    (next) => {
      setBody(next)
      onBodyChange?.(next)
    },
    {
      address: imageUploadAddress,
      onPending: imagePending.onPending,
      enabled: !!imageUploadAddress && !submitting
    }
  )
  const cardRef = useRef<HTMLFormElement | null>(null)
  const onContentResizeRef = useRef(onContentResize)

  useEffect(() => {
    bodyRef.current = body
  }, [body])

  useEffect(() => {
    onContentResizeRef.current = onContentResize
  }, [onContentResize])

  const labelId = useId()
  const headerLabel =
    startLine && startLine !== lineNumber
      ? t(
          'auto.components.diff.comments.DiffCommentPopover.c845170b3b',
          'Lines {{value0}}-{{value1}}',
          { value0: startLine, value1: lineNumber }
        )
      : t('auto.components.diff.comments.DiffCommentPopover.e05063cfc1', 'Line {{value0}}', {
          value0: lineNumber
        })
  const primaryLabel = onStage
    ? t('auto.components.diff.comments.DiffCommentDraftCard.addSingleComment', 'Add single comment')
    : (submitLabel ?? t('auto.components.diff.comments.DiffCommentPopover.5fa4bfebaa', 'Add note'))

  const { attachDrop } = images
  const hasImageUpload = !!imageUploadAddress
  const focusTextareaRef = useCallback(
    (textarea: HTMLTextAreaElement | null): void => {
      if (hasImageUpload) {
        attachDrop(textarea)
      } else {
        textareaRef.current = textarea
      }
      textarea?.focus()
    },
    [attachDrop, hasImageUpload]
  )

  useEffect(() => {
    const focusTextarea = (): void => textareaRef.current?.focus()
    focusTextarea()
    if (typeof requestAnimationFrame !== 'function') {
      return
    }
    const frame = requestAnimationFrame(focusTextarea)
    return () => cancelAnimationFrame(frame)
  }, [])

  useLayoutEffect(() => {
    const card = cardRef.current
    if (!card || !onContentResizeRef.current) {
      return
    }
    const textarea = textareaRef.current
    if (textarea) {
      resizeDraftTextarea(textarea)
    }
    onContentResizeRef.current()
    if (typeof ResizeObserver === 'undefined') {
      return
    }
    const observer = new ResizeObserver(() => {
      onContentResizeRef.current?.()
    })
    observer.observe(card)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const card = cardRef.current
    if (!card) {
      return
    }
    return installOpenDraftAddReviewNoteGuard(card)
  }, [])

  useEffect(() => {
    const onDocumentMouseDown = (event: MouseEvent): void => {
      const card = cardRef.current
      const target = event.target
      if (!card || (target instanceof Node && card.contains(target))) {
        return
      }
      // Keep a non-empty draft alive when the user clicks another line's add button.
      if (/\S/u.test(bodyRef.current)) {
        return
      }
      onCancel()
    }
    document.addEventListener('mousedown', onDocumentMouseDown)
    return () => document.removeEventListener('mousedown', onDocumentMouseDown)
  }, [onCancel])

  const handleSubmit = async (action: SubmitAction): Promise<void> => {
    const submit = action === 'stage' ? onStage : onSubmit
    if (!submit || submittingRef.current || imagePending.pendingRef.current) {
      return
    }
    const bodyState = getCommentBodySubmitState(body)
    if (bodyState.status === 'empty') {
      return
    }
    if (bodyState.status === 'too-large-leading-whitespace') {
      toast.error(
        t(
          'auto.components.diff.comments.DiffCommentPopover.commentTooLarge',
          'Comment is too large to submit safely.'
        )
      )
      return
    }
    // Park focus before disabling the button; the zone restores Monaco focus only while its card owns focus.
    submittingRef.current = true
    textareaRef.current?.focus()
    setSubmitting(action)
    let saved = false
    try {
      saved = await submit(bodyState.body)
    } catch (err) {
      console.error('Failed to submit diff comment draft:', err)
      // A rejected save never reaches the caller's own failure toast, so report it here.
      toast.error(t('auto.components.editor.diffCommentSaveFailed', 'Failed to save comment'))
    }
    if (!saved) {
      submittingRef.current = false
      if (mountedRef.current) {
        setSubmitting(null)
      }
    }
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>): void => {
    e.stopPropagation()

    if (e.key === 'Escape') {
      e.preventDefault()
      if (submitting) {
        return
      }
      onCancel()
      return
    }

    const isEnter = e.key === 'Enter' && !e.nativeEvent.isComposing
    const isCmdOrCtrl = e.metaKey || e.ctrlKey
    // Plain Shift+Enter inserts a newline; Cmd/Ctrl+Enter submits even with Shift.
    if (isEnter && (isCmdOrCtrl || !e.shiftKey)) {
      e.preventDefault()
      if (submitting) {
        return
      }
      void handleSubmit('single')
    }
  }

  const canSubmit = !imagePending.pending && !submitting && hasBoundedCommentBodyText(body)

  return (
    <form
      ref={cardRef}
      className="mio-diff-comment-popover mio-diff-comment-draft-card"
      aria-labelledby={labelId}
      onSubmit={(event) => {
        event.preventDefault()
        void handleSubmit('single')
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !event.nativeEvent.isComposing && !submitting) {
          event.preventDefault()
          event.stopPropagation()
          onCancel()
        }
      }}
      onMouseDown={(ev) => ev.stopPropagation()}
      onClick={(ev) => ev.stopPropagation()}
    >
      <div className="mio-diff-comment-content-col gap-2">
        <div id={labelId} className="mio-diff-comment-popover-label">
          {headerLabel}
        </div>

        {/* Textarea */}
        <ImeTextarea
          ref={focusTextareaRef}
          aria-labelledby={labelId}
          className="mio-diff-comment-popover-textarea"
          placeholder={
            placeholder ??
            t('auto.components.diff.comments.DiffCommentPopover.f6c449191e', 'Add note for the AI')
          }
          value={images.value}
          onPaste={images.onPaste}
          onBeforeInput={images.onBeforeInput}
          rows={3}
          onChange={(e) => {
            images.change(e.target.value)
            if (resizeDraftTextarea(e.currentTarget)) {
              onContentResizeRef.current?.()
            }
          }}
          onKeyDown={handleKeyDown}
        />

        {/* Footer */}
        <div className={cn('mio-diff-comment-popover-footer', onStage && 'flex-wrap')}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onCancel}
            disabled={!!submitting}
          >
            {t('auto.components.diff.comments.DiffCommentPopover.2b3ce6d394', 'Cancel')}
          </Button>
          {onStage && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="h-auto min-h-8 max-w-full whitespace-normal"
              onClick={() => void handleSubmit('stage')}
              disabled={!canSubmit}
            >
              {hasPendingReview
                ? t(
                    'auto.components.diff.comments.DiffCommentDraftCard.addToPendingReview',
                    'Add to pending review'
                  )
                : t(
                    'auto.components.diff.comments.DiffCommentDraftCard.startReview',
                    'Start a review'
                  )}
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            className={onStage ? 'h-auto min-h-8 max-w-full whitespace-normal' : undefined}
            aria-label={primaryLabel}
            onClick={() => void handleSubmit('single')}
            disabled={!canSubmit}
          >
            {submitting === 'single'
              ? (submittingLabel ??
                t('auto.components.diff.comments.DiffCommentPopover.5e9b3d0c2e', 'Adding...'))
              : primaryLabel}
            {submitting !== 'single' && <CornerDownLeft className="ml-1 size-3 opacity-70" />}
          </Button>
        </div>
      </div>
    </form>
  )
}
