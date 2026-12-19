import { Fragment, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Box, ChevronRight, SquareFunction } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { basename } from '@/lib/path'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { TextTooltip } from '@/components/ui/tooltip'
import type { EditorBreadcrumbChannel } from '../codemirror/editor-breadcrumb-channel'
import type { EditorOutlineSymbol } from '../codemirror/editor-outline-symbols'
import { useEditorChromeSlots } from '../panel/header/EditorChromeSlots'

function SymbolChooser({
  scope,
  symbols,
  current,
  jump
}: {
  scope: string
  symbols: readonly EditorOutlineSymbol[]
  current?: EditorOutlineSymbol
  jump: (declaration: number) => boolean
}) {
  const t = useTranslate()
  const label = t('ideBreadcrumbs.choose', 'Choose a symbol in {{name}}', { name: scope })
  const jumped = useRef(false)
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <TextTooltip text={open ? null : label}>
        <DropdownMenuTrigger asChild>
          <Button type="button" aria-label={label} variant="ghost-muted" size="icon-xs">
            <ChevronRight className="size-3" />
          </Button>
        </DropdownMenuTrigger>
      </TextTooltip>
      <DropdownMenuContent
        side="top"
        align="start"
        className="max-w-xs"
        onCloseAutoFocus={(event) => {
          if (jumped.current) {
            event.preventDefault()
            jumped.current = false
          }
        }}
      >
        {symbols.map((symbol) => (
          <DropdownMenuItem
            key={`${symbol.name}:${symbol.declaration}:${symbol.to}`}
            aria-current={symbol === current ? 'true' : undefined}
            onSelect={() => {
              jumped.current = jump(symbol.declaration)
            }}
          >
            <span className="truncate font-mono">{symbol.name}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function CodeBreadcrumbs({
  channel,
  filePath
}: {
  channel: EditorBreadcrumbChannel
  filePath: string
}): React.JSX.Element | null {
  const t = useTranslate()
  const snapshot = useSyncExternalStore(channel.subscribe, channel.getSnapshot)
  const { actions, status } = useEditorChromeSlots()
  const strip = useRef<HTMLElement>(null)
  const trail = snapshot?.trail
  useLayoutEffect(() => {
    if (strip.current && !strip.current.contains(document.activeElement)) {
      strip.current.scrollLeft = strip.current.scrollWidth
    }
  }, [trail, status])

  if (!snapshot || (actions && !status)) {
    return null
  }

  const { roots, jump } = snapshot
  const file = basename(filePath)
  const breadcrumbs = (
    <nav
      ref={strip}
      aria-label={t('ideBreadcrumbs.title', 'Code breadcrumbs')}
      className={
        status
          ? 'scrollbar-none order-last flex max-w-[50%] shrink-0 items-center overflow-x-auto'
          : 'scrollbar-none flex h-7 shrink-0 items-center gap-0.5 overflow-x-auto border-t border-border bg-background px-2 text-muted-foreground'
      }
    >
      {!status && (
        <TextTooltip text={filePath}>
          <span className="max-w-36 shrink-0 truncate px-1 font-mono text-xs">{file}</span>
        </TextTooltip>
      )}
      {jump && (
        <>
          <SymbolChooser scope={file} symbols={roots} current={snapshot.trail[0]} jump={jump} />
          {snapshot.trail.map((symbol, index) => (
            <Fragment key={`${symbol.name}:${symbol.declaration}`}>
              <TextTooltip text={symbol.name}>
                <Button
                  type="button"
                  variant={index === snapshot.trail.length - 1 ? 'ghost' : 'ghost-muted'}
                  size={status ? 'inlineInherit' : 'xs'}
                  aria-current={index === snapshot.trail.length - 1 ? 'location' : undefined}
                  className="shrink-0"
                  onClick={() => jump(symbol.declaration)}
                >
                  {status &&
                    (/^(method|function|constructor)$/i.test(symbol.kind) ? (
                      <SquareFunction aria-hidden className="size-3.5" />
                    ) : (
                      <Box aria-hidden className="size-3.5" />
                    ))}
                  <span className={status ? 'max-w-36 truncate' : 'max-w-36 truncate font-mono'}>
                    {symbol.name}
                  </span>
                </Button>
              </TextTooltip>
              {symbol.children.length > 0 && (
                <SymbolChooser
                  scope={symbol.name}
                  symbols={symbol.children}
                  current={snapshot.trail[index + 1]}
                  jump={jump}
                />
              )}
            </Fragment>
          ))}
        </>
      )}
    </nav>
  )
  return status ? createPortal(breadcrumbs, status) : breadcrumbs
}
