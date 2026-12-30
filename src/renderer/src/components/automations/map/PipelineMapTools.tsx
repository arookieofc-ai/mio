import { Fragment, useState, type ReactNode } from 'react'
import { useReactFlow, useStore, type Rect } from '@xyflow/react'
import { Focus, Minus, Plus, Search, Waypoints } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList
} from '@/components/ui/command'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { TextTooltip } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import type { WorkflowMapNode } from './PipelineMapNode'
import { MAP_FIT_OPTIONS } from './pipeline-map-layout'

export function PipelineMapTools({
  nodes,
  onReset,
  toolbarStart
}: {
  nodes: WorkflowMapNode[]
  onReset: () => Rect | undefined
  toolbarStart?: ReactNode
}) {
  const t = useTranslate()
  const flow = useReactFlow<WorkflowMapNode>()
  const zoom = useStore((state) => Math.round(state.transform[2] * 100))
  const [open, setOpen] = useState(false)
  const search = t('automations.map.find', 'Find a step')
  const tools = [
    {
      label: t('auto.components.editor.PanZoomImageDialog.zoomOut', 'Zoom out'),
      icon: Minus,
      action: () => void flow.zoomOut()
    },
    {
      label: t('auto.components.editor.PanZoomImageDialog.zoomIn', 'Zoom in'),
      icon: Plus,
      action: () => void flow.zoomIn()
    },
    {
      label: t('auto.components.editor.ImageViewer.fitToView', 'Fit to view'),
      icon: Focus,
      action: () => void flow.fitView(MAP_FIT_OPTIONS)
    },
    {
      label: t('automations.map.arrange', 'Auto-arrange steps'),
      icon: Waypoints,
      action: () => {
        const bounds = onReset()
        if (bounds) {
          void flow.fitBounds(bounds, { padding: MAP_FIT_OPTIONS.padding })
        }
      }
    }
  ]
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b bg-card px-2 py-1">
      {toolbarStart}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <Button size="sm" variant="outline" disabled={!nodes.length}>
            <Search />
            {search}
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-64">
          <Command>
            <CommandInput placeholder={search} aria-label={search} />
            <CommandList>
              <CommandEmpty>{t('automations.map.noMatch', 'No matching steps')}</CommandEmpty>
              {nodes.map((node) => (
                <CommandItem
                  key={node.id}
                  value={node.id}
                  keywords={[node.data.title]}
                  onSelect={() => {
                    setOpen(false)
                    void flow.fitView({ nodes: [{ id: node.id }], maxZoom: 1 })
                  }}
                >
                  {node.data.title}
                </CommandItem>
              ))}
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      <div className="ml-auto flex items-center">
        {tools.map(({ label, icon: Icon, action }) => (
          <Fragment key={label}>
            {Icon === Plus && (
              <span className="w-11 text-center font-mono text-xs text-muted-foreground tabular-nums">
                {zoom}%
              </span>
            )}
            {Icon === Focus && <Separator orientation="vertical" className="mx-1 h-4" />}
            <TextTooltip text={label}>
              <Button
                size="icon"
                variant="ghost"
                className="size-8"
                aria-label={label}
                disabled={!nodes.length}
                onClick={action}
              >
                <Icon />
              </Button>
            </TextTooltip>
          </Fragment>
        ))}
      </div>
    </div>
  )
}
