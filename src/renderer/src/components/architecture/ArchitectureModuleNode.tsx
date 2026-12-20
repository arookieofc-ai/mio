import { Handle, Position, type Node, type NodeProps } from '@xyflow/react'
import { Box, FilePenLine, GitFork, Minus, Plus, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { ProjectModule } from '../../../../shared/architecture/project-graph'
import type { ModuleImpact } from '../../../../shared/architecture/change-impact'
import type { Marker } from './snapshot-difference-model'
export type ArchitectureNode = Node<{
  module: ProjectModule
  marker?: Marker
  impact?: ModuleImpact
  active: boolean
  onChoose: (id: string) => void
}>

export function ModuleNode({ data }: NodeProps<ArchitectureNode>) {
  const t = useTranslate()
  const { module, impact, active, onChoose, marker } = data
  const direct = impact?.files.length
  const delta = marker
    ? {
        added: {
          icon: Plus,
          border: 'border-status-success',
          text: 'text-status-success',
          label: t('architecture.onlyTarget', 'Target only')
        },
        removed: {
          icon: Minus,
          border: 'border-dashed border-muted-foreground',
          text: 'text-muted-foreground',
          label: t('architecture.onlyBase', 'Baseline only')
        },
        changed: {
          icon: RefreshCw,
          border: 'border-chart-1',
          text: 'text-chart-1',
          label: t('architecture.modified', 'Changed')
        }
      }[marker]
    : undefined
  const Glyph = delta?.icon ?? (direct ? FilePenLine : impact ? GitFork : Box)
  return (
    <>
      <Handle position={Position.Left} type="target" className="opacity-0" />
      <button
        type="button"
        onClick={() => onChoose(module.id)}
        aria-pressed={active}
        className={cn(
          'pointer-events-auto flex size-full cursor-pointer flex-col items-stretch justify-center gap-2 rounded-lg border bg-card px-3 text-left shadow-xs transition-colors outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring',
          delta?.border ??
            (direct ? 'border-chart-1' : impact ? 'border-dashed border-chart-5' : 'border-border'),
          active && 'ring-2 ring-foreground/60 ring-offset-2 ring-offset-background'
        )}
      >
        <span className="flex items-center gap-2">
          <Glyph
            className={cn(
              'size-4 shrink-0',
              delta
                ? delta.text
                : direct
                  ? 'text-chart-1'
                  : impact
                    ? 'text-status-warning-text'
                    : 'text-muted-foreground'
            )}
          />
          <span className="truncate text-sm font-semibold" title={module.label}>
            {module.label}
          </span>
        </span>
        <span
          className="truncate font-mono text-2xs text-muted-foreground"
          dir="ltr"
          title={module.source.path}
        >
          {module.source.path.split('/').slice(-2).join('/')}
          {module.paths.length > 1 ? ` +${module.paths.length - 1}` : ''}
        </span>
        <span
          className={cn(
            'flex items-center gap-1.5 text-xs font-medium',
            delta
              ? delta.text
              : direct
                ? 'text-chart-1'
                : impact
                  ? 'text-status-warning-text'
                  : 'text-muted-foreground'
          )}
        >
          {delta
            ? delta.label
            : direct
              ? t('architecture.filesChanged', '{{count}} files changed', { count: direct })
              : impact
                ? t('architecture.possible', 'Potential impact')
                : t('architecture.module', 'Module')}
        </span>
      </button>
      <Handle position={Position.Right} type="source" className="opacity-0" />
    </>
  )
}
