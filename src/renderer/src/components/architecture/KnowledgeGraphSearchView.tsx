import { useState } from 'react'
import { ArrowLeft, RefreshCw, Search, Sparkles, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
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
  MAX_GRAPH_QUERY_LENGTH,
  MAX_GRAPH_RESULTS,
  type KnowledgeGraphGenerationProgress,
  type KnowledgeGraphResponse
} from '../../../../shared/architecture/understand-anything-graph'
import type { ArchitectureWorkspace } from './architecture-snapshot'
import type { ArchitectureChanges } from './use-architecture-changes'
import { useKnowledgeGraph } from './use-knowledge-graph'
import { GraphNodeDetail, GraphResult } from './KnowledgeGraphNode'
import type { OpenSource } from './SourceEvidence'

type GitState = Pick<ArchitectureChanges, 'head' | 'dirty' | 'refresh'>
type Graph = Extract<KnowledgeGraphResponse, { status: 'ready' }>

function GraphInfo({ info, changes }: { info: Graph['info']; changes: GitState }) {
  const t = useTranslate()
  const locale = useIntlLocale()
  const { gitCommitHash, analyzedAt, name } = info.project
  const hash = gitCommitHash?.trim().toLowerCase()
  const head = changes.head?.toLowerCase()
  const stale =
    hash &&
    head &&
    /^[0-9a-f]{7,64}$/.test(hash) &&
    !head.startsWith(hash) &&
    !hash.startsWith(head)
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
      {stale && (
        <span className="text-status-warning-text">
          {t(
            'architecture.knowledgeStale',
            'HEAD has changed since analysis. Regenerate the graph.'
          )}
        </span>
      )}
      {changes.dirty && (
        <span className="text-status-warning-text">
          {t('architecture.knowledgeDirty', 'The graph may omit uncommitted changes.')}
        </span>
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
  changes: GitState
  onOpen: OpenSource
}) {
  const t = useTranslate()
  const [agent, setAgent] = useState<'claude' | 'codex'>('claude')
  const {
    request,
    setRequest,
    response,
    pending,
    running,
    result,
    canceling,
    cancel,
    reload,
    generate
  } = useKnowledgeGraph(workspace, changes.refresh)
  const graph = response?.status === 'ready' ? response : undefined
  const progress = response?.generation
  const refresh = t('architecture.knowledgeRefresh', 'Reload knowledge graph')
  const search = t('architecture.knowledgeSearch', 'Search names, paths, tags and summaries')
  const trail = request.trail ?? []
  const location = trail.at(-1)
  function select(id: string) {
    setRequest({ ...request, trail: [...trail, { nodeId: id, offset: 0 }] })
  }
  const messages = {
    missing: t(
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
  return (
    <section className="mx-auto w-full max-w-4xl px-4 py-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold">
            {t('architecture.knowledgeProvider', 'Understand Anything')}
          </h2>
          <code className="break-all text-muted-foreground" dir="ltr">
            {KNOWLEDGE_GRAPH_PATH}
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
                  className="w-28"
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
                  onClick={() => progress && void cancel(progress.runId)}
                >
                  <Square />
                  {t('architecture.knowledgeCancel', 'Cancel')}
                </Button>
              ) : (
                <>
                  <Button size="toolbar" onClick={() => generate(agent, false)}>
                    <Sparkles />
                    {graph
                      ? t('architecture.knowledgeUpdate', 'Update graph')
                      : t('architecture.knowledgeGenerate', 'Generate graph')}
                  </Button>
                  {graph && (
                    <Button size="toolbar" variant="outline" onClick={() => generate(agent, true)}>
                      {t('architecture.knowledgeFull', 'Rebuild graph')}
                    </Button>
                  )}
                </>
              )}
            </>
          )}
          <Button
            size="icon-sm"
            variant="ghost-muted"
            disabled={pending}
            aria-label={refresh}
            title={refresh}
            onClick={reload}
          >
            <RefreshCw />
          </Button>
        </div>
      </div>
      {graph && <GraphInfo info={graph.info} changes={changes} />}
      {running && <GenerationStatus progress={progress} />}
      {result && outcomes[result] && (
        <div
          role="status"
          className="mt-3 border bg-status-warning-background px-3 py-2 text-status-warning-text"
        >
          {outcomes[result]}
        </div>
      )}
      <div className="relative my-3">
        <Search
          aria-hidden
          className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          density="compact"
          inset="leadingIcon"
          aria-label={search}
          placeholder={search}
          maxLength={MAX_GRAPH_QUERY_LENGTH}
          disabled={!graph && !request.text}
          value={request.text}
          onChange={(event) => setRequest({ text: event.target.value })}
        />
      </div>
      {location && (
        <Button
          size="xs"
          variant="ghost-muted"
          onClick={() => setRequest({ ...request, trail: trail.slice(0, -1) })}
        >
          <ArrowLeft />
          {trail.length === 1
            ? t('architecture.knowledgeBackResults', 'Back to results')
            : t('architecture.knowledgeBackNode', 'Previous node')}
        </Button>
      )}
      <div role="status" className="flex items-center gap-2 text-muted-foreground">
        {pending ? (
          <>
            <LoadingSpinner className="size-3.5" />
            {t('architecture.knowledgeLoading', 'Reading knowledge graph…')}
          </>
        ) : response && response.status !== 'ready' ? (
          running && response.status === 'missing' ? null : (
            messages[response.status]
          )
        ) : location ? (
          graph &&
          !graph.detail &&
          t('architecture.knowledgeNodeMissing', 'This node is no longer in the graph.')
        ) : graph && request.text.trim() ? (
          graph.total === 0 ? (
            t(
              'architecture.knowledgeEmpty',
              'No matching nodes. Try a different name, path or tag.'
            )
          ) : (
            t('architecture.knowledgeCount', 'Showing {{shown}} of {{total}} matches', {
              shown: graph.results.length,
              total: graph.total
            })
          )
        ) : null}
      </div>
      {!pending && location && graph?.detail && (
        <GraphNodeDetail
          node={graph.detail}
          onOpen={onOpen}
          onSelect={select}
          offset={location.offset}
          onPage={(offset) =>
            setRequest({ ...request, trail: [...trail.slice(0, -1), { ...location, offset }] })
          }
        />
      )}
      {!pending && graph && graph.results.length > 0 && (
        <>
          <ul className="mt-2 divide-y border-t">
            {graph.results.map((node) => (
              <GraphResult key={node.id} node={node} onOpen={onOpen} onSelect={select} />
            ))}
          </ul>
          {graph.results.length < graph.total && graph.results.length < MAX_GRAPH_RESULTS && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRequest({ ...request, limit: MAX_GRAPH_RESULTS })}
            >
              {t('architecture.knowledgeMore', 'Show first {{count}} matches', {
                count: Math.min(graph.total, MAX_GRAPH_RESULTS)
              })}
            </Button>
          )}
        </>
      )}
    </section>
  )
}
