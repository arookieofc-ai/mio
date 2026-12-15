import { useState } from 'react'
import { BookMarked, Check, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { useAppStore } from '@/store/index'
import type { PipelineRuntimeTarget } from '../../../../../shared/automations/pipeline-runtime'
import type {
  CodeReviewFinding,
  CodeReviewSummary
} from '../../../../../shared/code-review/builtin-review-types'
import { createNonSecureContextUuid } from '../../../../../shared/identifiers/non-secure-context-uuid'
import {
  appendIntentLedgerEntry,
  parseIntentLedgerJson,
  serializeIntentLedgerJson
} from '../../../../../shared/intent-ledger/intent-ledger'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

const REPO_INTENT_LEDGER_REL_PATH = '.mio/intent-ledger.json'

type AsyncResult<T> = { ok: true; value: T } | { ok: false; error: string }

function findingKey(finding: CodeReviewFinding): string {
  return `${finding.path}:${finding.line}:${finding.severity}:${finding.message}`
}

function languageFromFilePath(filePath: string): string {
  const ext = filePath.split('.').pop()?.toLowerCase() ?? ''
  switch (ext) {
    case 'ts':
    case 'tsx':
    case 'mts':
    case 'cts':
      return 'typescript'
    case 'js':
    case 'jsx':
    case 'mjs':
    case 'cjs':
      return 'javascript'
    case 'json':
      return 'json'
    case 'md':
    case 'mdx':
      return 'markdown'
    case 'css':
    case 'scss':
      return 'css'
    case 'rs':
      return 'rust'
    case 'py':
      return 'python'
    case 'go':
      return 'go'
    case 'yml':
    case 'yaml':
      return 'yaml'
    case 'sql':
      return 'sql'
    default:
      return 'plaintext'
  }
}

export function openWorkspaceFileAtLine(
  runtimeTarget: PipelineRuntimeTarget,
  relativePath: string,
  line?: number
): void {
  const cleanRel = relativePath.replace(/\\/g, '/').replace(/^\.\//, '').replace(/^\/+/, '')
  const filePath = `${runtimeTarget.cwd.replace(/[\\/]+$/, '')}/${cleanRel}`
  const state = useAppStore.getState()
  state.openFile({
    filePath,
    relativePath: cleanRel,
    worktreeId: runtimeTarget.workspaceId ?? '',
    language: languageFromFilePath(cleanRel),
    mode: 'edit'
  })
  if (line && line >= 1) {
    state.setPendingEditorReveal(null)
    queueMicrotask(() => {
      useAppStore.getState().setPendingEditorReveal({ filePath, line, column: 1, matchLength: 0 })
    })
  }
  state.setActiveView('terminal')
}

async function settleAsync<T>(work: () => Promise<T>): Promise<AsyncResult<T>> {
  try {
    return { ok: true, value: await work() }
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) }
  }
}

async function persistDismissedFindingIntent(args: {
  runtimeTarget: PipelineRuntimeTarget
  rpcTarget?: RuntimeClientTarget
  finding: CodeReviewFinding
  decision: string
  why: string
}): Promise<void> {
  const { runtimeTarget, rpcTarget, finding, decision, why } = args
  if (runtimeTarget.connectionId) {
    const filePath = `${runtimeTarget.cwd.replace(/[\\/]+$/, '')}/${REPO_INTENT_LEDGER_REL_PATH}`
    const existing = await window.api.fs
      .readFile({ filePath, connectionId: runtimeTarget.connectionId })
      .then((file) =>
        !file.isBinary && file.content.trim() ? parseIntentLedgerJson(file.content) : []
      )
      .catch(() => [])
    const next = appendIntentLedgerEntry(existing, {
      id: createNonSecureContextUuid(),
      createdAt: Date.now(),
      source: 'manual',
      paths: [finding.path],
      decision,
      why
    })
    await window.api.fs.writeFile({
      filePath,
      content: serializeIntentLedgerJson(next),
      connectionId: runtimeTarget.connectionId
    })
    return
  }
  if (!rpcTarget) {
    throw new Error('Runtime target unavailable.')
  }
  await callRuntimeRpc(rpcTarget, 'pipeline.intent.add', {
    workdir: runtimeTarget.cwd,
    decision,
    why,
    paths: [finding.path]
  })
}

export function PipelineReviewFindingsList({
  reviewSummary,
  runtimeTarget,
  rpcTarget,
  labelClass
}: {
  reviewSummary: CodeReviewSummary
  runtimeTarget?: PipelineRuntimeTarget
  rpcTarget?: RuntimeClientTarget
  labelClass: string
}): React.JSX.Element {
  const t = useTranslate()
  const [dismissingKey, setDismissingKey] = useState<string | null>(null)
  const [decision, setDecision] = useState('')
  const [why, setWhy] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [recordedKeys, setRecordedKeys] = useState<string[]>([])

  const canOpenFiles = Boolean(runtimeTarget?.cwd)
  const canRecordIntent = Boolean(runtimeTarget?.cwd && (runtimeTarget.connectionId || rpcTarget))

  const beginDismiss = (finding: CodeReviewFinding) => {
    const key = findingKey(finding)
    setDismissingKey(key)
    setDecision(
      t('automations.evidence.dismissDefaultDecision', 'Keep {{path}}:{{line}} as designed', {
        path: finding.path,
        line: finding.line
      })
    )
    setWhy('')
    setError(null)
  }

  const submitDismiss = async (event: React.FormEvent, finding: CodeReviewFinding) => {
    event.preventDefault()
    if (!runtimeTarget || saving) {
      return
    }
    const cleanDecision = decision.trim()
    const cleanWhy = why.trim()
    if (!cleanDecision || !cleanWhy) {
      return
    }
    setSaving(true)
    setError(null)
    const result = await settleAsync(() =>
      persistDismissedFindingIntent({
        runtimeTarget,
        rpcTarget,
        finding,
        decision: cleanDecision,
        why: cleanWhy
      })
    )
    setSaving(false)
    if (!result.ok) {
      setError(result.error)
      return
    }
    const key = findingKey(finding)
    setRecordedKeys((prev) => (prev.includes(key) ? prev : [...prev, key]))
    setDismissingKey(null)
    setDecision('')
    setWhy('')
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className={labelClass}>{t('automations.evidence.reviewHeading', 'Code review')}</h4>
        <div className="flex flex-wrap items-center gap-1.5">
          {reviewSummary.model ? (
            <Badge variant="outline">
              <code className="font-mono">{reviewSummary.model}</code>
            </Badge>
          ) : null}
          {reviewSummary.heterogeneous ? (
            <Badge variant="secondary">
              {t('automations.evidence.heterogeneous', 'Heterogeneous')}
            </Badge>
          ) : null}
        </div>
      </div>

      {reviewSummary.findings.length > 0 ? (
        <ul className="space-y-1.5">
          {reviewSummary.findings.slice(0, 10).map((finding) => {
            const key = findingKey(finding)
            const isRecorded = recordedKeys.includes(key)
            const isDismissing = dismissingKey === key
            return (
              <li
                key={key}
                className="space-y-1.5 rounded-md border border-border/60 bg-muted/20 px-2.5 py-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                    <Badge
                      variant={
                        finding.severity === 'critical' || finding.severity === 'high'
                          ? 'destructive'
                          : finding.severity === 'medium'
                            ? 'warning'
                            : 'outline'
                      }
                    >
                      {finding.severity}
                    </Badge>
                    {canOpenFiles && runtimeTarget ? (
                      <Button
                        type="button"
                        size="inlineText"
                        variant="link"
                        onClick={() =>
                          openWorkspaceFileAtLine(runtimeTarget, finding.path, finding.line)
                        }
                      >
                        <code className="font-mono">
                          {finding.path}:{finding.line}
                        </code>
                      </Button>
                    ) : (
                      <code className="font-mono text-2xs text-foreground">
                        {finding.path}:{finding.line}
                      </code>
                    )}
                    <span className="text-3xs text-muted-foreground">{finding.category}</span>
                  </div>
                  {isRecorded ? (
                    <Badge variant="outline">
                      <Check aria-hidden="true" className="size-3" />
                      {t('automations.evidence.recordedInIntent', 'Recorded in Intent')}
                    </Badge>
                  ) : canRecordIntent && !isDismissing ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => beginDismiss(finding)}
                    >
                      <BookMarked aria-hidden="true" className="size-3" />
                      {t('automations.evidence.dismissToIntent', 'Dismiss to Intent')}
                    </Button>
                  ) : null}
                </div>
                <p className="text-muted-foreground">{finding.message}</p>
                {finding.suggestion ? (
                  <p className="text-2xs text-foreground/80">{finding.suggestion}</p>
                ) : null}
                {isDismissing ? (
                  <form
                    className="space-y-1.5 border-t border-border/50 pt-2"
                    onSubmit={(event) => void submitDismiss(event, finding)}
                  >
                    <Input
                      density="compact"
                      value={decision}
                      disabled={saving}
                      onChange={(event) => setDecision(event.target.value)}
                      placeholder={t(
                        'automations.evidence.dismissDecisionPlaceholder',
                        'Decision to remember'
                      )}
                    />
                    <div className="flex items-center gap-1.5">
                      <Input
                        density="compact"
                        value={why}
                        disabled={saving}
                        onChange={(event) => setWhy(event.target.value)}
                        placeholder={t(
                          'automations.evidence.dismissWhyPlaceholder',
                          'Why is this intentional? (injected into future reviews)'
                        )}
                      />
                      <Button
                        type="submit"
                        size="xs"
                        variant="default"
                        disabled={saving || !decision.trim() || !why.trim()}
                      >
                        {t('automations.evidence.saveIntent', 'Save')}
                      </Button>
                      <Button
                        type="button"
                        size="icon-xs"
                        variant="ghost"
                        disabled={saving}
                        aria-label={t('automations.evidence.cancelDismiss', 'Cancel')}
                        onClick={() => {
                          setDismissingKey(null)
                          setError(null)
                        }}
                      >
                        <X aria-hidden="true" className="size-3" />
                      </Button>
                    </div>
                    {error ? (
                      <p role="alert" className="text-2xs text-destructive">
                        {error}
                      </p>
                    ) : null}
                  </form>
                ) : null}
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="text-muted-foreground">
          {t(
            'automations.evidence.reviewClean',
            'No blocking defects across {{count}} reviewed file(s).',
            { count: reviewSummary.reviewedFiles }
          )}
        </p>
      )}
    </div>
  )
}
