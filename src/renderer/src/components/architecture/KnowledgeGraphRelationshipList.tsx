import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { KnowledgeCanvas } from '../../../../shared/architecture/knowledge-graph-canvas'

export function KnowledgeGraphRelationshipList({
  canvas,
  onSelect
}: {
  canvas: KnowledgeCanvas | undefined
  onSelect: (id: string) => void
}) {
  const t = useTranslate()
  const headingId = useId()
  if (!canvas) {
    return null
  }
  const nodes = new Map(canvas.nodes.map((node) => [node.id, node]))
  const label = t('architecture.knowledgeRelationshipList', 'Visible relationships')
  return (
    <section className="mt-3 border-t pt-3" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-sm font-medium">
        {label}
      </h3>
      {canvas.edges.length > 0 ? (
        <ul className="scrollbar-sleek mt-2 max-h-48 space-y-1 overflow-y-auto text-muted-foreground">
          {canvas.edges.map((edge) => {
            const from = nodes.get(edge.from)
            const to = nodes.get(edge.to)
            const fromName = from?.name ?? edge.from
            const toName = to?.name ?? edge.to
            const direction = edge.both ? '↔' : '→'
            return (
              <li
                key={`${edge.from}-${edge.to}-${edge.type}-${edge.both ? 'both' : 'direct'}`}
                className="flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-1 wrap-anywhere"
              >
                <Button
                  size="inlineText"
                  variant="link-muted"
                  className="max-w-full text-left whitespace-normal"
                  aria-label={t(
                    'architecture.knowledgeSelectRelationshipSource',
                    'Select {{name}}',
                    { name: fromName }
                  )}
                  onClick={() => onSelect(edge.from)}
                >
                  {fromName}
                </Button>
                <span aria-hidden className="text-muted-foreground">
                  {direction}
                </span>
                <span className="font-mono text-foreground">{edge.type}</span>
                <Button
                  size="inlineText"
                  variant="link-muted"
                  className="max-w-full text-left whitespace-normal"
                  aria-label={t(
                    'architecture.knowledgeSelectRelationshipTarget',
                    'Select {{name}}',
                    { name: toName }
                  )}
                  onClick={() => onSelect(edge.to)}
                >
                  {toName}
                </Button>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="mt-2 text-muted-foreground">
          {t(
            'architecture.knowledgeNoRelationships',
            'No visible relationships for this graph view.'
          )}
        </p>
      )}
    </section>
  )
}
