import { useEffect, useRef, useState } from 'react'
import { Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { useTranslate } from '@/i18n/use-translate'
import type { OpenIdeaMarkup } from '../../../../../shared/rpc-contract/editor/openidea-params'
import { sliceAtCodeUnitLimit } from '../../../../../shared/text/surrogate-safe-text-slice'
import type { EditorDocumentationRequest } from '@/store/code-intelligence/code-intelligence-types'
import { useCodeIntelligenceStore } from '@/store/code-intelligence/use-code-intelligence-store'
import { EditorDocumentationMarkdown } from './EditorDocumentationMarkdown'

const MAX_DOCUMENTATION_LENGTH = 48_000

export function EditorDocumentationPopover({ request }: { request: EditorDocumentationRequest }) {
  const t = useTranslate()
  const close = useCodeIntelligenceStore((s) => s.closeDocumentation)
  const [markup, setMarkup] = useState<OpenIdeaMarkup | null | undefined>(undefined)
  const viewport = useRef<HTMLDivElement>(null)
  const anchor = useRef({
    getBoundingClientRect: () => new DOMRect(request.anchor.x, request.anchor.y, 1, 1)
  })

  useEffect(() => {
    if (!request.isCurrent()) {
      close(request)
      return
    }
    let current = true
    void request
      .load()
      .catch(() => null)
      .then((result) => {
        if (!current) {
          return
        }
        if (!request.isCurrent()) {
          close(request)
          return
        }
        setMarkup(result?.value.trim() ? result : null)
      })
    return () => {
      current = false
    }
  }, [close, request])

  function dismiss(restoreFocus = false) {
    close(request)
    if (restoreFocus && request.isCurrent()) {
      request.restoreFocus()
    }
  }

  const title = t('ideQuickDocumentation.title', 'Quick Documentation')
  const truncated = !!markup && markup.value.length > MAX_DOCUMENTATION_LENGTH
  return (
    <Popover open onOpenChange={(open) => !open && dismiss()}>
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        align="start"
        collisionPadding={12}
        aria-label={title}
        className="flex max-h-[var(--radix-popover-content-available-height)] w-[34rem] max-w-[calc(100vw-1.5rem)] flex-col"
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          viewport.current?.focus({ preventScroll: true })
        }}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          event.preventDefault()
          dismiss(true)
        }}
        onKeyDown={(event) => {
          if (event.key === 'F1') {
            event.preventDefault()
          }
        }}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3 py-1.5">
          <span className="shrink-0 text-xs font-semibold">{title}</span>
          {request.symbol && (
            <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
              {request.symbol}
            </span>
          )}
          {request.openSource && (
            <Button
              variant="ghost"
              size="xs"
              className="ml-auto"
              onClick={() => {
                if (request.isCurrent()) {
                  dismiss(true)
                  request.openSource?.()
                } else {
                  dismiss()
                }
              }}
            >
              {t('ideReferences.openSource', 'Open source')}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon-xs"
            className={request.openSource ? undefined : 'ml-auto'}
            aria-label={t('auto.components.editor.codeIntelligence.close', 'Close')}
            onClick={() => dismiss(true)}
          >
            <X />
          </Button>
        </div>
        <div
          ref={viewport}
          tabIndex={0}
          role="region"
          aria-label={t('ideQuickDocumentation.content', 'Documentation')}
          className="scrollbar-editor min-h-0 overflow-auto px-3 py-2 text-xs leading-relaxed focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-ring"
        >
          {markup ? (
            <>
              <EditorDocumentationMarkdown
                markup={{
                  ...markup,
                  value: sliceAtCodeUnitLimit(markup.value, MAX_DOCUMENTATION_LENGTH)
                }}
              />
              {truncated && (
                <p className="mt-2 text-muted-foreground">
                  {t('ideQuickDocumentation.truncated', 'Documentation preview was shortened.')}
                </p>
              )}
            </>
          ) : (
            <p role="status" className="flex items-center gap-2 text-muted-foreground">
              {markup === undefined && (
                <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              )}
              {markup === undefined
                ? t('ideQuickDocumentation.loading', 'Loading documentation…')
                : t('ideQuickDocumentation.empty', 'No documentation available.')}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
