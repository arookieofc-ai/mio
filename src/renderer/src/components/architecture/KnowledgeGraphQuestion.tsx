import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import {
  MAX_GRAPH_QUESTION_LENGTH,
  type KnowledgeGraphDetail
} from '../../../../shared/architecture/understand-anything-graph'
import type { GraphAnswer } from '../../../../shared/architecture/knowledge-graph-question'
import type { useKnowledgeGraph } from './use-knowledge-graph'
import { SourceEvidence, type OpenSource } from './SourceEvidence'
import type { knowledgeGraphChanges } from './knowledge-graph-changes'

export function KnowledgeGraphQuestion({
  state,
  digest,
  agent,
  context,
  sourceScope,
  onSelect,
  onOpen
}: {
  state: ReturnType<typeof useKnowledgeGraph>
  digest: string
  agent: 'claude' | 'codex'
  context?: KnowledgeGraphDetail | null
  sourceScope: ReturnType<typeof knowledgeGraphChanges>
  onSelect: (id: string) => void
  onOpen: OpenSource
}) {
  const t = useTranslate()
  const { call, language, pending, running } = state
  const inputId = useId()
  const errorId = useId()
  const retryRef = useRef<HTMLButtonElement>(null)
  const [text, setText] = useState('')
  const [answer, setAnswer] = useState<GraphAnswer>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string>()
  const [retryable, setRetryable] = useState(true)
  const active = useRef<{ runId: string; controller: AbortController } | null>(null)
  const cancel = useCallback(async () => {
    const job = active.current
    if (!job) {
      return
    }
    active.current = null
    job.controller.abort()
    await call('project.architecture.knowledgeGraphCancel', { runId: job.runId }, undefined, 10_000)
  }, [call])
  useEffect(
    () => () => {
      void cancel().catch(() => undefined)
    },
    [cancel]
  )
  useEffect(() => {
    if (error && retryable) {
      retryRef.current?.focus()
    }
  }, [error, retryable])
  async function submit() {
    if (!text.trim() || busy || active.current) {
      return
    }
    const job = { runId: createNonSecureContextUuid(), controller: new AbortController() }
    active.current = job
    setBusy(true)
    setError(undefined)
    setRetryable(true)
    setAnswer(undefined)
    try {
      const result = await call<GraphAnswer>(
        'project.architecture.knowledgeGraphAsk',
        {
          agent,
          language,
          question: text.trim(),
          digest,
          runId: job.runId,
          nodeId: context?.id
        },
        job.controller.signal,
        315_000
      )
      if (active.current === job) {
        setAnswer(result)
      }
    } catch {
      if (active.current === job) {
        setError(
          t(
            'architecture.knowledgeAskFailed',
            'Could not verify an answer. Check the analysis agent and reload the graph before trying again.'
          )
        )
      }
    }
    if (active.current === job) {
      active.current = null
      setBusy(false)
    }
  }
  const label = t('architecture.knowledgeQuestion', 'Ask about this project using the graph')
  return (
    <section className="mb-3 space-y-2" aria-busy={busy}>
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {busy ? t('architecture.knowledgeAsking', 'Searching the knowledge graph…') : null}
      </span>
      <form
        className="flex min-w-0 items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          void submit()
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {label}
        </label>
        <Input
          id={inputId}
          value={text}
          disabled={busy}
          onChange={(event) => {
            setText(event.target.value)
            setAnswer(undefined)
            setError(undefined)
          }}
          maxLength={MAX_GRAPH_QUESTION_LENGTH}
          density="compact"
          className="min-w-0 flex-1"
          aria-label={label}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          placeholder={label}
        />
        {busy ? (
          <Button
            type="button"
            size="toolbar"
            variant="ghost"
            onClick={() => {
              void cancel()
                .catch(() => {
                  setRetryable(true)
                  setError(
                    t(
                      'architecture.knowledgeAskCancelFailed',
                      'Could not confirm cancellation on the host.'
                    )
                  )
                })
                .finally(() => setBusy(false))
            }}
          >
            <LoadingSpinner className="size-3.5" />
            {t('architecture.knowledgeCancel', 'Cancel')}
          </Button>
        ) : (
          <Button type="submit" size="toolbar" disabled={!text.trim() || pending || running}>
            {t('architecture.knowledgeAsk', 'Ask')}
          </Button>
        )}
      </form>
      {context && (
        <p className="wrap-anywhere text-muted-foreground">
          {t('architecture.knowledgeFocusNode', 'Selected context · {{name}}', {
            name: context.name
          })}
        </p>
      )}
      <div className="leading-relaxed wrap-anywhere">
        {error && (
          <div className="flex flex-wrap items-center gap-2" role="alert">
            <p id={errorId} className="text-status-warning-text">
              {error}
            </p>
            {retryable && (
              <Button
                ref={retryRef}
                type="button"
                size="xs"
                variant="outline"
                disabled={busy || !text.trim()}
                onClick={() => void submit()}
              >
                {t('architecture.knowledgeRetry', 'Retry')}
              </Button>
            )}
          </div>
        )}
        {answer &&
          (answer.answer ? (
            <>
              <p className="whitespace-pre-wrap">{answer.answer}</p>
              <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {answer.sources.map((node) => {
                  const changed = node.filePath ? sourceScope.sourceFile(node.filePath) : undefined
                  const source = changed ? { ...node, filePath: changed.path } : node
                  return (
                    <li key={node.id} className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                      <Button
                        size="inlineText"
                        variant="link"
                        className="max-w-full whitespace-normal"
                        onClick={() => onSelect(node.id)}
                      >
                        {node.name}
                      </Button>
                      {source.filePath && (
                        <SourceEvidence
                          source={{ path: source.filePath, line: source.lineRange?.[0] ?? 1 }}
                          onOpen={changed?.status === 'deleted' ? undefined : onOpen}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            </>
          ) : (
            <p>
              {t(
                'architecture.knowledgeNoEvidence',
                'Insufficient graph evidence. Select a relevant node or ask a more specific question.'
              )}
            </p>
          ))}
      </div>
    </section>
  )
}
