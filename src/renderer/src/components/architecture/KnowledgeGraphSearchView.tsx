import { useState } from 'react'
import { RefreshCw, Sparkles, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
  type KnowledgeGraphGenerationProgress,
  type KnowledgeGraphResponse
} from '../../../../shared/architecture/understand-anything-graph'
import type { ArchitectureWorkspace } from './architecture-snapshot'
import type { ArchitectureChanges } from './use-architecture-changes'
import { useKnowledgeGraph } from './use-knowledge-graph'
import { KnowledgeGraphExplorer } from './KnowledgeGraphExplorer'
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
  changes: ArchitectureChanges
  onOpen: OpenSource
}) {
  const t = useTranslate()
  const [agent, setAgent] = useState<'claude' | 'codex'>('claude')
  const state = useKnowledgeGraph(workspace, changes)
  const { response, pending, running, result, canceling, cancel, reload, generate } = state
  const graph = response?.status === 'ready' ? response : undefined
  const progress = response?.generation
  const refresh = t('architecture.knowledgeRefresh', 'Reload knowledge graph')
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
    <section className="flex min-h-0 w-full flex-1 flex-col px-4 py-3 text-xs">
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
            size="icon-xs"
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
      {graph ? (
        <KnowledgeGraphExplorer state={state} graph={graph} changes={changes} onOpen={onOpen} />
      ) : (
        <div role="status" className="mt-3 flex items-center gap-2 text-muted-foreground">
          {pending ? (
            <>
              <LoadingSpinner className="size-3.5" />
              {t('architecture.knowledgeLoading', 'Reading knowledge graph…')}
            </>
          ) : response &&
            response.status !== 'ready' &&
            !(running && response.status === 'missing') ? (
            messages[response.status]
          ) : null}
        </div>
      )}
    </section>
  )
}
