import { Suspense, useRef, useState } from 'react'
import { DropdownMenu } from '@/components/ui/dropdown-menu'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { AppRailMenuButton } from './AppRailMenuButton'
import { useAppRailCustomizeLabel, type AppRailCustomizeRow } from './app-rail-menu-focus'

export type { AppRailCustomizeRow }

const LazyAppRailCustomizeMenuContent = lazyWithRetry(
  () =>
    import('./AppRailCustomizeMenuContent').then((module) => ({
      default: module.AppRailCustomizeMenuContent
    })),
  { reloadKey: 'app-rail-customize-menu-content' }
)

/** The rail's "…": which pages the rail shows, in rail order. Becomes More's Customize submenu when the rail folds. */
export function AppRailCustomizeMenu({
  rows,
  tabStop
}: {
  rows: readonly AppRailCustomizeRow[]
  tabStop: boolean
}): React.JSX.Element {
  const label = useAppRailCustomizeLabel()
  const triggerRef = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const hasOpened = useLatchedOpen(open)
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <AppRailMenuButton
        ref={triggerRef}
        itemId="customize"
        label={label}
        tabStop={tabStop}
        open={open}
        onOpenChange={setOpen}
      />
      {hasOpened ? (
        <Suspense fallback={null}>
          <LazyAppRailCustomizeMenuContent open={open} rows={rows} triggerRef={triggerRef} />
        </Suspense>
      ) : null}
    </DropdownMenu>
  )
}
