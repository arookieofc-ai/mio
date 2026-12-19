import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { GraphGuide } from '../../../../shared/architecture/knowledge-graph-guide'

export function KnowledgeGraphGuide({
  guide,
  domain,
  selected,
  onChange,
  onSelect
}: {
  guide: GraphGuide
  domain: boolean
  selected?: string
  onChange: (index: number) => void
  onSelect: (id: string) => void
}) {
  const t = useTranslate()
  const { index, count, choices, nodes, flow, description, languageLesson } = guide
  if (!count) {
    return (
      <p className="mb-3 text-muted-foreground">
        {domain
          ? t(
              'architecture.knowledgeDomainMissing',
              'Generate a domain graph or run /understand-domain in this project.'
            )
          : t(
              'architecture.knowledgeNoTour',
              'This graph has no guided tour. Rebuild the graph to generate one.'
            )}
      </p>
    )
  }
  const label = domain
    ? t('architecture.knowledgeDomain', 'Business domains')
    : t('architecture.knowledgeTour', 'Guided tour')
  return (
    <section className="mb-3 space-y-2 leading-relaxed wrap-anywhere">
      <div className="flex min-w-0 items-center gap-1.5">
        <Button
          size="icon-xs"
          variant="outline"
          disabled={index === 0}
          onClick={() => onChange(index - 1)}
          aria-label={t('architecture.knowledgeGuideBack', 'Previous item')}
        >
          <ChevronLeft />
        </Button>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {index + 1} / {count}
        </span>
        <Button
          size="icon-xs"
          variant="outline"
          disabled={index + 1 === count}
          onClick={() => onChange(index + 1)}
          aria-label={t('architecture.knowledgeGuideNext', 'Next item')}
        >
          <ChevronRight />
        </Button>
        <Select value={String(index)} onValueChange={(value) => onChange(Number(value))}>
          <SelectTrigger
            size="xs"
            className="h-auto min-h-7 min-w-0 max-w-full flex-1 @3xl/arch:max-w-xl"
            aria-label={label}
          >
            <SelectValue>
              <span className="min-w-0 py-1 text-left whitespace-normal">
                {index + 1}. {choices.find((choice) => choice.index === index)?.title}
              </span>
            </SelectValue>
          </SelectTrigger>
          <SelectContent className="max-w-[90vw]">
            {choices.map((choice) => (
              <SelectItem key={choice.index} value={String(choice.index)}>
                {choice.index + 1}. {choice.title}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {description && <p className="whitespace-pre-wrap">{description}</p>}
      {languageLesson && (
        <p className="whitespace-pre-wrap text-muted-foreground">
          {t('architecture.knowledgeNotes', 'Language notes')} · {languageLesson}
        </p>
      )}
      <div className="scrollbar-sleek flex max-h-28 flex-wrap items-baseline gap-x-3 gap-y-1 overflow-y-auto">
        {nodes.map((node, i) => (
          <Button
            key={node.id}
            size="inlineText"
            variant={selected === node.id ? 'link' : 'link-muted'}
            className="max-w-full text-left whitespace-normal"
            aria-current={selected === node.id ? 'step' : undefined}
            onClick={() => onSelect(node.id)}
          >
            {flow && i >= 2 ? `${i - 1}. ` : ''}
            {node.name}
          </Button>
        ))}
        {guide.truncated && (
          <span className="text-muted-foreground">
            {t('architecture.knowledgeGuideLimited', 'Showing the first {{count}} nodes.', {
              count: nodes.length
            })}
          </span>
        )}
      </div>
    </section>
  )
}
