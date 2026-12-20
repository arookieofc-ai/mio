import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Sparkles, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SegmentedControl, type SegmentedControlOption } from '@/components/ui/segmented-control'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'
import {
  KNOWLEDGE_GRAPH_PATH,
  DOMAIN_GRAPH_PATH,
  type KnowledgeGraphGenerationProgress,
  type KnowledgeGraphResponse
} from '../../../../shared/architecture/understand-anything-graph'
import type { ArchitectureWorkspace } from './architecture-snapshot'
import type { ArchitectureChanges } from './use-architecture-changes'
import { useKnowledgeGraph, type GraphMode } from './use-knowledge-graph'
import { KnowledgeGraphFreshness } from './KnowledgeGraphFreshness'
import { KnowledgeGraphExplorer } from './KnowledgeGraphExplorer'
import type { OpenSource } from './SourceEvidence'

type Graph = Extract<KnowledgeGraphResponse, { status: 'ready' }>

function GraphInfo({ info }: { info: Graph['info'] }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { gitCommitHash, analyzedAt, name } = info.project
  const hash = gitCommitHash?.trim().toLowerCase()
  const analyzed = analyzedAt && Date.parse(analyzedAt)
  return (
    <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1 text-muted-foreground">
      <span className="wrap-anywhere">{name}</span>
      <span>
        {t(
          'architecture.knowledgeStats',
          '{{nodes}} nodes · {{edges}} relationships · {{layers}} layers',
          {
            nodes: info.nodeCount,
            edges: info.edgeCount,
            layers: info.layerCount
          }
        )}
      </span>
      {hash && <code title={hash}>{hash.slice(0, 8)}</code>}
      {typeof analyzed === 'number' && Number.isFinite(analyzed) && (
        <time dateTime={analyzedAt}>
          {t('architecture.knowledgeAnalyzed', 'Analyzed {{time}}', {
            time: new Date(analyzed).toLocaleString(locale, {
              dateStyle: 'medium',
              timeStyle: 'short'
            })
          })}
        </time>
      )}
      {info.partial && (
        <span className="text-status-warning-text">
          {t(
            'architecture.truncated',
            'Coverage is partial. Some files or relationships may be missing.'
          )}
        </span>
      )}
    </div>
  )
}

function GenerationStatus({ progress }: { progress?: KnowledgeGraphGenerationProgress }) {
  const t = useTranslate()
  return (
    <div role="status" className="mt-3 flex flex-wrap items-center gap-2 text-muted-foreground">
      <LoadingSpinner className="size-3.5" />
      {progress?.phase !== undefined && progress.phaseCount
        ? t('architecture.knowledgePhase', 'Phase {{phase}} of {{total}}', {
            phase: progress.phase,
            total: progress.phaseCount
          })
        : t(
            'architecture.knowledgeGenerating',
            'Understand Anything is analyzing the project. This can take several minutes.'
          )}
      {progress?.batch !== undefined && progress.batchCount && (
        <span>
          {t('architecture.knowledgeBatch', 'Batch {{batch}} of {{total}}', {
            batch: progress.batch,
            total: progress.batchCount
          })}
        </span>
      )}
    </div>
  )
}

export function KnowledgeGraphSearchView({
  workspace,
  changes,
  onOpen
}: {
  workspace: ArchitectureWorkspace
  changes: ArchitectureChanges
  onOpen: OpenSource
}) {
  const t = useTranslate()
  const [agent, setAgent] = useState<'claude' | 'codex'>('claude')
  const retryRef = useRef<HTMLButtonElement>(null)
  const lastGeneration = useRef<{ agent: 'claude' | 'codex'; full: boolean }>({
    agent: 'claude',
    full: false
  })
  const state = useKnowledgeGraph(workspace, changes)
  const { response, pending, running, result, canceling, cancel, reload, generate } = state
  const graph = response?.status === 'ready' ? response : undefined
  const domain = state.mode === 'domain'
  useEffect(() => {
    if (result && !running) {
      retryRef.current?.focus()
    }
  }, [result, running])
  function startGeneration(nextAgent: 'claude' | 'codex', full: boolean) {
    lastGeneration.current = { agent: nextAgent, full }
    generate(nextAgent, full)
  }
  function retryGeneration() {
    const next = lastGeneration.current
    startGeneration(next.agent, next.full)
  }
  function requestReload() {
    reload()
  }
  const modes: SegmentedControlOption<GraphMode>[] = [
    { value: 'explore', label: t('architecture.knowledgeExplore', 'Explore') },
    { value: 'ask', label: t('architecture.knowledgeAsk', 'Ask') },
    { value: 'domain', label: t('architecture.knowledgeDomain', 'Business domains') },
    { value: 'tour', label: t('architecture.knowledgeTour', 'Guided tour') }
  ]
  if (changes.scopes.length > 1) {
    modes.push({ value: 'impact', label: t('architecture.knowledgeImpact', 'Change impact') })
  }
  modes.push({ value: 'compare', label: t('architecture.knowledgeCompare', 'Compare versions') })
  const progress = response?.generation
  const refresh = t('architecture.knowledgeRefresh', 'Reload knowledge graph')
  const messages = {
    missing: domain
      ? t(
          'architecture.knowledgeDomainMissing',
          'Generate a domain graph or run /understand-domain in this project.'
        )
      : t(
          'architecture.knowledgeMissing',
          'Graph not found. Run /understand in this project, then reload the graph.'
        ),
    invalid: t(
      'architecture.knowledgeInvalid',
      'Invalid knowledge graph. Check the JSON, node paths and relationships.'
    ),
    'too-large': t('architecture.knowledgeTooLarge', 'This graph exceeds the 32 MiB file limit.'),
    unsupported: t(
      'architecture.knowledgeUnsupported',
      'Update the Mio host to search this knowledge graph.'
    ),
    failed: t(
      'architecture.knowledgeFailed',
      'Could not read the graph. Check workspace access and try again.'
    )
  }
  const outcomes = {
    'write-permission-required': t(
      'architecture.knowledgeWritePermission',
      'Codex needs workspace write access for background analysis. Choose Approve for me in agent permissions or run /understand interactively.'
    ),
    'skill-missing': t(
      'architecture.knowledgeSkillMissing',
      'Install Understand Anything for the selected agent on the project host.'
    ),
    failed: t(
      'architecture.knowledgeGenerateFailed',
      'Analysis failed. Check the agent installation, sign-in and workspace write permissions.'
    ),
    invalid: t(
      'architecture.knowledgeNoOutput',
      'Analysis ended without a valid graph. Check the agent and its write permissions.'
    ),
    'cancel-failed': t(
      'architecture.knowledgeCancelFailed',
      'Could not cancel analysis. Check the host connection and try again.'
    ),
    unchanged: t(
      'architecture.knowledgeUnchanged',
      'The graph was unchanged. Rebuild it to analyze all files.'
    ),
    generated: null,
    canceled: null
  }
  const canRetryGeneration =
    result !== undefined &&
    result !== 'generated' &&
    result !== 'unchanged' &&
    result !== 'canceled'
  return (
    <section
      className="flex min-h-0 w-full flex-1 flex-col px-4 py-3 text-xs"
      aria-busy={pending || running}
    >
      <span className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {pending ? t('architecture.knowledgeReloading', 'Reloading knowledge graph…') : null}
      </span>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold">
            {t('architecture.knowledgeProvider', 'Understand Anything')}
          </h2>
          <code className="break-all text-muted-foreground" dir="ltr">
            {domain && !graph?.embeddedDomain ? DOMAIN_GRAPH_PATH : KNOWLEDGE_GRAPH_PATH}
          </code>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {(response?.canGenerate || running) && (
            <>
              <Select
                disabled={running}
                value={progress?.agent ?? agent}
                onValueChange={(value) => setAgent(value === 'codex' ? 'codex' : 'claude')}
              >
                <SelectTrigger
                  size="xs"
                  className="w-24"
                  aria-label={t('architecture.knowledgeAgent', 'Analysis agent')}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="claude">{formatAgentTypeLabel('claude')}</SelectItem>
                  <SelectItem value="codex">{formatAgentTypeLabel('codex')}</SelectItem>
                </SelectContent>
              </Select>
              {running ? (
                <Button
                  size="toolbar"
                  variant="outline"
                  disabled={canceling || !progress}
                  aria-busy={canceling}
                  onClick={() => progress && void cancel(progress.runId)}
                >
                  {canceling ? <LoadingSpinner /> : <Square />}
                  {canceling
                    ? t('architecture.knowledgeCanceling', 'Canceling…')
                    : t('architecture.knowledgeCancel', 'Cancel')}
                </Button>
              ) : (
                <>
                  <Button
                    size="toolbar"
                    disabled={pending}
                    aria-busy={pending}
                    onClick={() => startGeneration(agent, false)}
                  >
                    <Sparkles />
                    {domain
                      ? t('architecture.knowledgeExtract', 'Analyze domains')
                      : graph
                        ? t('architecture.knowledgeUpdate', 'Update graph')
                        : t('architecture.knowledgeGenerate', 'Generate graph')}
                  </Button>
                  {graph && !domain && (
                    <Button
                      size="toolbar"
                      variant="outline"
                      disabled={pending}
                      aria-busy={pending}
                      onClick={() => startGeneration(agent, true)}
                    >
                      {t('architecture.knowledgeFull', 'Rebuild graph')}
                    </Button>
                  )}
                </>
              )}
            </>
          )}
          <Button
            size="icon-xs"
            variant="ghost-muted"
            disabled={pending}
            aria-busy={pending}
            aria-label={
              pending ? t('architecture.knowledgeReloading', 'Reloading knowledge graph…') : refresh
            }
            title={refresh}
            onClick={requestReload}
          >
            <RefreshCw />
          </Button>
        </div>
      </div>
      {graph && <GraphInfo info={graph.info} />}
      {graph && !workspace.isFolder && (
        <KnowledgeGraphFreshness
          changes={changes}
          commit={graph.info.project.gitCommitHash}
          call={state.call}
        />
      )}
      {running && <GenerationStatus progress={progress} />}
      {result && outcomes[result] && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-3 border bg-status-warning-background px-3 py-2 text-status-warning-text"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span>{outcomes[result]}</span>
            {canRetryGeneration && (
              <Button
                ref={retryRef}
                type="button"
                size="xs"
                variant="outline"
                disabled={pending || running}
                onClick={retryGeneration}
              >
                {t('architecture.knowledgeRetryGeneration', 'Retry analysis')}
              </Button>
            )}
          </div>
        </div>
      )}
      <SegmentedControl<GraphMode>
        size="xs"
        wrap
        className="mt-3 mb-2 max-w-full"
        ariaLabel={t('architecture.knowledgeTab', 'Knowledge graph')}
        value={state.mode}
        options={modes}
        onValueChange={(mode) => {
          const nodeId = state.request.trail?.at(-1)?.nodeId
          const trail =
            mode === 'ask' && !domain && nodeId
              ? [{ nodeId, rootId: nodeId, offset: 0 }]
              : undefined
          state.setRequest({ mode, text: '', trail })
        }}
      />
      {graph ? (
        <KnowledgeGraphExplorer
          state={state}
          graph={graph}
          changes={changes}
          onOpen={onOpen}
          agent={agent}
        />
      ) : (
        <div
          role={response?.status === 'failed' ? 'alert' : 'status'}
          aria-live={response?.status === 'failed' ? 'assertive' : 'polite'}
          className="mt-3 flex flex-wrap items-center gap-2 text-muted-foreground"
        >
          {pending ? (
            <>
              <LoadingSpinner className="size-3.5" />
              {t('architecture.knowledgeLoading', 'Reading knowledge graph…')}
            </>
          ) : response &&
            response.status !== 'ready' &&
            !(running && response.status === 'missing') ? (
            <>
              <span>{messages[response.status]}</span>
              {response.status === 'failed' && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={pending}
                  onClick={requestReload}
                >
                  {t('architecture.knowledgeReloadRetry', 'Reload')}
                </Button>
              )}
            </>
          ) : null}
        </div>
      )}
    </section>
  )
}
