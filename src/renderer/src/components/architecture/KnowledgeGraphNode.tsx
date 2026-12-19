import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import {
  RELATIONS_PER_PAGE,
  type KnowledgeGraphDetail,
  type KnowledgeGraphMatch
} from '../../../../shared/architecture/understand-anything-graph'
import { SourceEvidence, type OpenSource } from './SourceEvidence'

const arrows = { in: '←', out: '→', both: '↔' }

type NodeProps = {
  node: KnowledgeGraphMatch
  onOpen?: OpenSource
  onSelect: (id: string) => void
}

function Relations({ node, onSelect }: Pick<NodeProps, 'node' | 'onSelect'>) {
  return (
    <ul className="flex max-w-full flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
      {node.relations.map((relation) => (
        <li
          key={JSON.stringify([relation.nodeId, relation.type, relation.direction])}
          className="min-w-0 py-1 wrap-anywhere"
          dir="ltr"
        >
          <Button
            size="inlineText"
            variant="link-muted"
            className="max-w-full text-left whitespace-normal"
            onClick={() => onSelect(relation.nodeId)}
          >
            <span>
              {arrows[relation.direction]} {relation.type}{' '}
              <span className="font-mono text-foreground">{relation.name}</span>
            </span>
          </Button>
          {relation.description && (
            <p className="pb-1" dir="auto">
              {relation.description}
            </p>
          )}
        </li>
      ))}
    </ul>
  )
}

function NodeSource({ node, onOpen }: Pick<NodeProps, 'node' | 'onOpen'>) {
  return (
    node.filePath && (
      <SourceEvidence
        source={{ path: node.filePath, line: node.lineRange?.[0] ?? 1 }}
        onOpen={onOpen}
      />
    )
  )
}

export function GraphResult({ node, onOpen, onSelect }: NodeProps) {
  return (
    <li className="flex min-w-0 flex-col items-start gap-1 py-3 wrap-anywhere">
      <div className="flex max-w-full flex-wrap items-baseline gap-x-2">
        <h3 className="min-w-0 py-0.5 text-sm font-medium">
          <Button
            size="inlineInherit"
            variant="link"
            className="max-w-full text-left whitespace-normal"
            onClick={() => onSelect(node.id)}
          >
            <span>{node.name}</span>
            <ChevronRight />
          </Button>
        </h3>
        <span className="text-muted-foreground">{node.type}</span>
      </div>
      <NodeSource node={node} onOpen={onOpen} />
      {node.summary && <p className="line-clamp-3 leading-relaxed">{node.summary}</p>}
      {node.relations.length > 0 && <Relations node={node} onSelect={onSelect} />}
    </li>
  )
}

export function GraphNodeDetail({
  node,
  onOpen,
  onSelect,
  offset,
  onPage
}: NodeProps & {
  node: KnowledgeGraphDetail
  offset: number
  onPage: (offset: number) => void
}) {
  const t = useTranslate()
  const next = offset + RELATIONS_PER_PAGE
  return (
    <article className="mt-2 flex min-w-0 flex-col items-start gap-2 border-t py-3 leading-relaxed wrap-anywhere">
      <div className="flex max-w-full flex-wrap items-baseline gap-x-2">
        <h3 className="text-sm font-semibold">{node.name}</h3>
        <span className="text-muted-foreground">
          {[node.type, node.complexity].filter(Boolean).join(' · ')}
        </span>
      </div>
      <NodeSource node={node} onOpen={onOpen} />
      {node.summary && <p className="whitespace-pre-wrap">{node.summary}</p>}
      {node.domainMeta?.entryPoint && (
        <p>
          {t('architecture.knowledgeEntry', 'Entry point')} ·{' '}
          <code>{node.domainMeta.entryPoint}</code>
        </p>
      )}
      {!!node.domainMeta?.entities?.length && (
        <p>
          {t('architecture.knowledgeEntities', 'Entities')} · {node.domainMeta.entities.join(' / ')}
        </p>
      )}
      {!!node.domainMeta?.businessRules?.length && (
        <div>
          <h4 className="font-medium">{t('architecture.knowledgeRules', 'Business rules')}</h4>
          <ul className="list-disc pl-4">
            {Array.from(new Set(node.domainMeta.businessRules), (rule) => (
              <li key={rule}>{rule}</li>
            ))}
          </ul>
        </div>
      )}
      {!!node.domainMeta?.crossDomainInteractions?.length && (
        <p>
          {t('architecture.knowledgeCross', 'Cross-domain interactions')} ·{' '}
          {node.domainMeta.crossDomainInteractions.join(' / ')}
        </p>
      )}
      {node.tags.length > 0 && (
        <p className="text-muted-foreground">{node.tags.map((tag) => `#${tag}`).join('  ')}</p>
      )}
      {node.layers.length > 0 && (
        <p>
          {t('architecture.knowledgeLayers', 'Layers')} · {node.layers.join(' / ')}
        </p>
      )}
      {node.tour.length > 0 && (
        <div>
          <h4 className="font-medium">{t('architecture.knowledgeTour', 'Guided tour')}</h4>
          <ol>
            {node.tour.map((step) => (
              <li key={step.order}>
                {step.order}. {step.title}
              </li>
            ))}
          </ol>
        </div>
      )}
      {node.languageNotes && (
        <div>
          <h4 className="font-medium">{t('architecture.knowledgeNotes', 'Language notes')}</h4>
          <p className="whitespace-pre-wrap">{node.languageNotes}</p>
        </div>
      )}
      <div className="w-full border-t pt-3">
        <div className="flex flex-wrap items-center justify-between gap-1">
          <h4 className="font-medium">
            {t('architecture.knowledgeRelations', '{{count}} relationships', {
              count: node.relationCount
            })}
          </h4>
          {(offset > 0 || next < node.relationCount) && (
            <div className="flex items-center gap-1 tabular-nums">
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={offset === 0}
                aria-label={t('architecture.knowledgePrevious', 'Previous relationships')}
                onClick={() => onPage(Math.max(0, offset - RELATIONS_PER_PAGE))}
              >
                <ChevronLeft />
              </Button>
              {Math.min(offset + 1, node.relationCount)}–{Math.min(next, node.relationCount)}
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={next >= node.relationCount}
                aria-label={t('architecture.knowledgeNext', 'Next relationships')}
                onClick={() => onPage(next)}
              >
                <ChevronRight />
              </Button>
            </div>
          )}
        </div>
        <Relations node={node} onSelect={onSelect} />
      </div>
    </article>
  )
}
